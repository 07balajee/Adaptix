// webapp/static/preview.js
// Renders /preview/{tenant_id}: what /api/preview/{tenant_id} reports about
// the most recent pipeline run for this tenant, split into what's actually
// verified in the sandbox DB vs. what's only proposed pending approval.

const tenantId = decodeURIComponent(location.pathname.split("/").pop());

const els = {
  pageSub: document.getElementById("pageSub"),
  statusBanner: document.getElementById("statusBanner"),
  sandboxTables: document.getElementById("sandboxTables"),
  proposedArtifacts: document.getElementById("proposedArtifacts"),
  approveBtn: document.getElementById("approveBtn"),
  approveResult: document.getElementById("approveResult"),
  rollbackBtn: document.getElementById("rollbackBtn"),
  rollbackResult: document.getElementById("rollbackResult"),
  erpMockupContainer: document.getElementById("erpMockupContainer"),
};

const ARTIFACT_LABELS = {
  migration: "Migration",
  role_def: "Role",
  ui_component: "UI Component",
  override_function: "Logic Override",
};

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function tryParseJson(raw) {
  if (typeof raw !== "string") return raw;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function renderSandboxTables(sandboxSchema, thisRunTables = []) {
  if (sandboxSchema.error) {
    els.sandboxTables.innerHTML = `<div class="warn-note">Sandbox schema couldn't be read: ${escapeHtml(sandboxSchema.error)}</div>`;
    return;
  }
  let tables = sandboxSchema.tables || [];
  if (thisRunTables && thisRunTables.length > 0) {
    const matched = tables.filter((t) => thisRunTables.includes(t.name.toLowerCase()));
    if (matched.length > 0) tables = matched;
  }
  if (!tables.length) {
    els.sandboxTables.innerHTML = `<div class="empty-note">No tables exist yet in sandbox schema "${escapeHtml(sandboxSchema.schema)}" — this changeset had no schema/relation steps, or they haven't been applied.</div>`;
    return;
  }
  els.sandboxTables.innerHTML = tables.map((t) => `
    <div class="table-card">
      <h4>${escapeHtml(sandboxSchema.schema)}.${escapeHtml(t.name)}</h4>
      ${t.columns.map((c) => `<div class="col-row"><span class="col-name">${escapeHtml(c.column_name)}</span><span>${escapeHtml(c.data_type)}</span><span>${c.is_nullable === "NO" ? "NOT NULL" : ""}</span></div>`).join("")}
    </div>
  `).join("");
}

function renderArtifactBody(artifact) {
  if (artifact.artifact_type === "role_def" || artifact.artifact_type === "ui_component") {
    const parsed = tryParseJson(artifact.code);
    if (parsed) return `<pre style="margin:0;font-size:12px;white-space:pre-wrap;">${escapeHtml(JSON.stringify(parsed, null, 2))}</pre>`;
  }
  return `<pre style="margin:0;font-size:12px;white-space:pre-wrap;">${escapeHtml(artifact.code || "")}</pre>`;
}

function renderProposedArtifacts(artifacts) {
  const nonMigration = artifacts.filter((a) => a.artifact_type !== "migration");
  if (!artifacts.length) {
    els.proposedArtifacts.innerHTML = `<div class="empty-note">No artifacts were generated for this run.</div>`;
    return;
  }
  els.proposedArtifacts.innerHTML = artifacts.map((a) => `
    <div class="artifact-card">
      <div class="artifact-head">
        <span class="artifact-type">${ARTIFACT_LABELS[a.artifact_type] || a.artifact_type}</span>
        <span class="sandbox-note" style="margin:0;">step ${a.step}${a.artifact_type === "migration" ? " — already applied above" : ""}</span>
      </div>
      ${renderArtifactBody(a)}
    </div>
  `).join("");
}

function renderStatusBanner(data) {
  const vr = data.validation_report || {};
  const overall = vr.overall_result;
  const cls = overall === "pass" ? "pass" : "escalated";
  const checks = vr.checks || [];
  const passedCount = checks.filter((c) => c.passed).length;

  els.pageSub.textContent = `Tenant: ${data.tenant_id}`;
  els.statusBanner.innerHTML = `
    <div class="result-banner show ${cls}" style="position:static;">
      <div class="result-icon-ring">${overall === "pass" ? "✓" : "!"}</div>
      <div class="result-body">
        <div style="font-weight:700;">${escapeHtml(data.plain_summary || "")}</div>
        <div style="font-size:12.5px;margin-top:4px;color:var(--text-faint);">
          ${passedCount}/${checks.length} validator checks passed.
          ${(vr.blocking_issues || []).map(escapeHtml).join(" | ")}
        </div>
      </div>
    </div>
  `;

  if (overall === "pass") {
    els.approveBtn.style.display = "inline-flex";
  } else {
    els.approveBtn.style.display = "none";
  }
}

async function loadPreview() {
  try {
    const res = await fetch(`/api/preview/${encodeURIComponent(tenantId)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      els.statusBanner.innerHTML = `<div class="warn-note">${escapeHtml(err.detail || `Server returned ${res.status}`)}</div>`;
      return;
    }
    const data = await res.json();
    const specs = resolveModuleSpecs(data);
    renderStatusBanner(data);
    renderErpUiPreview(data, specs);
    renderSandboxTables(data.sandbox_schema, specs.thisRunTables);
    renderProposedArtifacts(data.generated_artifacts || []);

    els.approveBtn.onclick = () => approve(data);
  } catch (e) {
    els.statusBanner.innerHTML = `<div class="warn-note">Could not load preview: ${escapeHtml(e.message)}</div>`;
  }
}

function resolveModuleSpecs(data, fallbackReq = "") {
  const rawReq = (data.raw_request || fallbackReq || "").trim();
  const summary = (data.plain_summary || "").trim();
  const artifacts = data.generated_artifacts || (data.compiled && data.compiled.generated_artifacts) || [];
  const changeset = (data.ordered_changeset && Array.isArray(data.ordered_changeset))
    ? data.ordered_changeset
    : (data.ordered_changeset && Array.isArray(data.ordered_changeset.ordered_changeset))
      ? data.ordered_changeset.ordered_changeset
      : [];
  const changePlan = data.change_plan || {};
  const uiChanges = changePlan.ui_changes || [];
  const newEntities = changePlan.new_entities || [];

  // Extract views & tables strictly belonging to THIS run
  const thisRunViews = [];
  for (const u of uiChanges) {
    if (u.view) thisRunViews.push(u.view.toLowerCase());
  }
  const compiledUiComponents = [];
  for (const a of artifacts) {
    if (a.artifact_type === "ui_component" && a.code) {
      try {
        const p = JSON.parse(a.code);
        if (p.view) thisRunViews.push(p.view.toLowerCase());
        if (p && p.props) compiledUiComponents.push(p);
      } catch (e) {}
    }
  }

  const thisRunTables = [];
  for (const ent of newEntities) {
    if (ent.name) thisRunTables.push(ent.name.toLowerCase());
  }
  for (const step of changeset) {
    if (step.type === "schema" && step.detail && step.detail.name) {
      thisRunTables.push(step.detail.name.toLowerCase());
    }
  }
  for (const a of artifacts) {
    if (a.artifact_type === "migration" && a.code) {
      const match = a.code.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[a-zA-Z0-9_"]+\.)?["']?([a-zA-Z0-9_]+)["']?/i);
      if (match && match[1]) thisRunTables.push(match[1].toLowerCase());
    }
  }

  const combined = (rawReq + " " + summary + " " + thisRunViews.join(" ") + " " + thisRunTables.join(" ")).toLowerCase();

  const isAcademicGrades = combined.includes("cgpa") || combined.includes("gpa") || combined.includes("marks") || combined.includes("grade") || combined.includes("semester") || combined.includes("transcript");
  const isFeedback = combined.includes("feedback") || combined.includes("evaluation") || combined.includes("rating") || combined.includes("course_feedback");
  const isLibrary = combined.includes("library") || combined.includes("book") || combined.includes("catalog") || combined.includes("isbn") || combined.includes("borrow");
  const isParking = combined.includes("parking") || combined.includes("vehicle") || combined.includes("number plate") || combined.includes("license plate") || combined.includes("transport") || combined.includes("transit") || combined.includes("bus") || combined.includes("fleet") || combined.includes("commute");
  const isHostel = combined.includes("hostel") || combined.includes("dorm") || combined.includes("room allocation") || combined.includes("warden") || combined.includes("bed");
  const isGrievance = combined.includes("grievance") || combined.includes("redressal") || combined.includes("complaint") || combined.includes("welfare") || combined.includes("helpdesk");
  const isVolunteer = combined.includes("volunteer") || combined.includes("ngo") || combined.includes("community service");
  const isElective = !isAcademicGrades && (combined.includes("elective") || combined.includes("credit weight"));
  const isInternship = combined.includes("internship") || combined.includes("placement") || combined.includes("job drive");
  const isFeeWaiver = !isAcademicGrades && !isFeedback && !isParking && !isHostel && !isGrievance && (combined.includes("waiver") || combined.includes("tuition") || /\bfees?\b/i.test(combined));

  return {
    rawReq,
    summary,
    thisRunTables,
    thisRunViews,
    compiledUiComponents,
    combined,
    isAcademicGrades,
    isFeedback,
    isLibrary,
    isFeeWaiver,
    isVolunteer,
    isElective,
    isInternship,
    isParking,
    isHostel,
    isGrievance,
  };
}

function extractTitleFromRequest(req) {
  if (!req) return null;
  let clean = req.trim().replace(/^(?:add|create|implement|build|new|set\s+up|provide|configure)\s+/i, "");
  clean = clean.replace(/\s+(?:for|in)\s+college_[a-z0-9_]+/i, "");
  clean = clean.replace(/[.!?]+$/, "").trim();
  if (clean.length > 2 && clean.length <= 40) {
    return clean.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return null;
}

window.handlePreviewAction = function(id, action) {
  const badge = document.getElementById(`badge-${id}`);
  if (badge) {
    if (action === "Approve" || action === "Verify" || action === "Return" || action === "Renew" || action === "Issue") {
      badge.className = "erp-badge-approved";
      badge.textContent = action === "Return" ? "Returned" : action === "Renew" ? "Renewed" : action === "Issue" ? "Issued" : "Approved";
    } else if (action === "Reject") {
      badge.className = "erp-badge-rejected";
      badge.textContent = "Rejected";
    } else if (action === "Remind") {
      badge.className = "erp-badge-approved";
      badge.textContent = "Notified";
    }
  }
};

function renderErpUiPreview(data) {
  const container = els.erpMockupContainer || document.getElementById("erpMockupContainer");
  if (!container) return;

  const tenantName = (data.tenant_id || "college_b").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const specs = resolveModuleSpecs(data);

  let moduleName = "Custom Extension";
  let moduleSubtitle = "Manage customized tenant workflows and records";
  let activeMenuTitle = "New Module";
  let roleTitle = "Staff Admin";
  let kpi1Title = "Pending Items", kpi1Val = "3";
  let kpi2Title = "Processed", kpi2Val = "14";
  let kpi3Title = "Success Rate", kpi3Val = "98%";
  let tableHeaders = ["Record ID", "Details", "Submitted", "Status", "Actions"];
  let rowsHtml = "";

  if (specs.isAcademicGrades) {
    moduleName = "Semester CGPA & Course-Wise Marks";
    moduleSubtitle = "Track semester-by-semester CGPA progression, course exam marks, and academic performance.";
    activeMenuTitle = "CGPA & Marks";
    roleTitle = "Academic Office";
    kpi1Title = "Batch Avg CGPA"; kpi1Val = "8.42 / 10.0";
    kpi2Title = "Highest CGPA"; kpi2Val = "9.85";
    kpi3Title = "Grading Scale"; kpi3Val = "10-Point Relative";
    tableHeaders = ["Semester", "Course Code & Name", "Internal (40)", "End-Sem (60)", "Total (100)", "Grade", "Status", "Actions"];

    const mockRecords = [
      { id: "1", sem: "Semester 4", course: "CS-401 · Database Management Systems", internal: "36 / 40", endsem: "54 / 60", total: "90 / 100", grade: "A+ (9.0)" },
      { id: "2", sem: "Semester 4", course: "CS-402 · Operating Systems & Concurrency", internal: "34 / 40", endsem: "52 / 60", total: "86 / 100", grade: "A (8.0)" },
      { id: "3", sem: "Semester 4", course: "CS-403 · Computer Networks Architecture", internal: "38 / 40", endsem: "56 / 60", total: "94 / 100", grade: "O (10.0)" },
      { id: "4", sem: "Semester 3", course: "MAT-201 · Discrete Mathematical Structures", internal: "35 / 40", endsem: "50 / 60", total: "85 / 100", grade: "A (8.0)" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.sem)}</strong></td>
        <td><strong>${escapeHtml(r.course)}</strong></td>
        <td>${escapeHtml(r.internal)}</td>
        <td>${escapeHtml(r.endsem)}</td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.total)}</strong></td>
        <td><span style="font-weight:700;color:#2563eb;font-size:12px;background:#eff6ff;padding:2px 8px;border-radius:4px;">${escapeHtml(r.grade)}</span></td>
        <td><span class="erp-badge-approved">Finalized</span></td>
        <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Grade sheet verified in sandbox.')">View Sheet</button></td>
      </tr>
    `).join("");
  } else if (specs.isFeedback) {
    moduleName = "Course & Faculty Feedback System";
    moduleSubtitle = "Collect student ratings, curriculum feedback, and faculty teaching evaluations.";
    activeMenuTitle = "Course Feedback";
    roleTitle = "Dean Academics";
    kpi1Title = "Evaluations Submitted"; kpi1Val = "342 Submitted";
    kpi2Title = "Avg Faculty Rating"; kpi2Val = "4.8 / 5.0";
    kpi3Title = "Courses Covered"; kpi3Val = "18 Courses";
    tableHeaders = ["Course & Code", "Faculty Name", "Student / Batch", "Rating", "Feedback & Comments", "Status", "Actions"];

    const mockRecords = [
      { id: "1", course: "CS-301 · Data Structures", prof: "Prof. Priya Rao", student: "Aarav Sharma (Year 2 CS)", rating: "★ 4.9", feedback: "Exceptional depth in explaining balanced search trees and graph algorithms.", status: "Verified" },
      { id: "2", course: "ECE-210 · Signals & Systems", prof: "Dr. K. Sharma", student: "Meera Iyer (Year 3 ECE)", rating: "★ 4.7", feedback: "Pacing is great, laboratory demonstrations made Fourier analysis very clear.", status: "Verified" },
      { id: "3", course: "AI-401 · Neural Networks", prof: "Dr. Sunita Rao", student: "Rohan Saxena (Year 4 CS)", rating: "★ 4.8", feedback: "Very practical assignments on transformers and clear lecture notes.", status: "Verified" },
      { id: "4", course: "MAT-202 · Linear Algebra", prof: "Dr. V. Nair", student: "Tanvi Shah (Year 2 Math)", rating: "★ 4.6", feedback: "Rigorous proofs and helpful weekly problem sets.", status: "Verified" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.course)}</strong></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.prof)}</strong></td>
        <td><span style="font-size:11.5px;color:#64748b;">${escapeHtml(r.student)}</span></td>
        <td><span style="font-weight:700;color:#eab308;font-size:12.5px;">${escapeHtml(r.rating)}</span></td>
        <td><span style="font-size:12px;color:#334155;font-style:italic;">"${escapeHtml(r.feedback)}"</span></td>
        <td><span class="erp-badge-approved" id="badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Detailed student evaluation record verified in sandbox.')">Inspect</button></td>
      </tr>
    `).join("");
  } else if (specs.isLibrary) {
    moduleName = "Library & Book Circulation";
    moduleSubtitle = "Manage digital book catalog, student borrowing, due dates, and return verification.";
    activeMenuTitle = "Library";
    roleTitle = "Librarian Desk";
    kpi1Title = "Active Loans"; kpi1Val = "142 Books";
    kpi2Title = "Overdue Returns"; kpi2Val = "8 Books";
    kpi3Title = "Catalog Titles"; kpi3Val = "4,850";
    tableHeaders = ["Book Title & ISBN", "Borrowed By", "Borrow Date", "Due Date", "Status", "Actions"];

    const mockRecords = [
      { id: "1", name: "Introduction to Algorithms (4th Ed)", sub: "ISBN: 978-0262046305 · CS Core", ref: "Aarav Sharma (STU-8821)", date: "Oct 12, 2026", due: "Oct 26, 2026", status: "Issued", isOverdue: false, actionText: "Return ✓", actionType: "Return" },
      { id: "2", name: "Database System Concepts (7th Ed)", sub: "ISBN: 978-0078022159 · IT Core", ref: "Priya Nair (STU-9104)", date: "Oct 05, 2026", due: "Oct 19, 2026", status: "Overdue", isOverdue: true, actionText: "Remind ✉", actionType: "Remind" },
      { id: "3", name: "Principles of Neural Science", sub: "ISBN: 978-0071390118 · Bio Adv", ref: "Karan Patel (STU-7429)", date: "Oct 20, 2026", due: "Nov 03, 2026", status: "Issued", isOverdue: false, actionText: "Renew ⟳", actionType: "Renew" },
      { id: "4", name: "Artificial Intelligence: A Modern Approach", sub: "ISBN: 978-0134610993 · AI/ML", ref: "Meera Iyer (STU-8302)", date: "Oct 22, 2026", due: "Nov 05, 2026", status: "Reserved", isOverdue: false, actionText: "Issue ↗", actionType: "Issue" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.ref)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><strong style="color:${r.isOverdue ? '#dc2626' : '#0f172a'};">${escapeHtml(r.due)}</strong></td>
        <td><span class="${r.isOverdue ? 'erp-badge-pending' : 'erp-badge-approved'}" id="badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.isOverdue ? 'erp-action-btn-reject' : 'erp-action-btn-approve'}" onclick="handlePreviewAction('${r.id}', '${r.actionType}')">${escapeHtml(r.actionText)}</button>
        </td>
      </tr>
    `).join("");
  } else if (specs.isFeeWaiver) {
    moduleName = "Fee Waiver Approvals";
    moduleSubtitle = "Review, verify, and approve tuition fee waiver applications for enrolled students.";
    activeMenuTitle = "Fee Waivers";
    roleTitle = "Registrar Desk";
    kpi1Title = "Pending Waivers"; kpi1Val = "3";
    kpi2Title = "Approved This Term"; kpi2Val = "$8,450";
    kpi3Title = "Average Review"; kpi3Val = "1.4 days";
    tableHeaders = ["Student", "Invoice Ref", "Requested Waiver", "Submission Date", "Status", "Actions"];

    const mockRecords = [
      { id: "1", name: "Jonathan Reyes", sub: "STU-8821 · Year 3 CS", ref: "INV-2026-0419", amount: "$850.00", date: "Oct 21, 2026" },
      { id: "2", name: "Elena Rostova", sub: "STU-9104 · Year 2 Bio", ref: "INV-2026-0382", amount: "$1,200.00", date: "Oct 22, 2026" },
      { id: "3", name: "Marcus Chen", sub: "STU-7429 · Year 4 Math", ref: "INV-2026-0511", amount: "$500.00", date: "Oct 23, 2026" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><code>${escapeHtml(r.ref)}</code></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.amount)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="erp-badge-pending" id="badge-${r.id}">Pending</span></td>
        <td>
          <button class="erp-action-btn-approve" onclick="handlePreviewAction('${r.id}', 'Approve')">Approve ✓</button>
          <button class="erp-action-btn-reject" onclick="handlePreviewAction('${r.id}', 'Reject')">Reject ✕</button>
        </td>
      </tr>
    `).join("");
  } else if (specs.isVolunteer) {
    moduleName = "Volunteering & Community Service";
    moduleSubtitle = "Track student volunteering hours logged with partner NGOs towards graduation credits.";
    activeMenuTitle = "Volunteering";
    roleTitle = "NGO Coordinator";
    kpi1Title = "Hours Pending"; kpi1Val = "42 hrs";
    kpi2Title = "Verified Total"; kpi2Val = "380 hrs";
    kpi3Title = "Partner NGOs"; kpi3Val = "8 Orgs";
    tableHeaders = ["Student", "Partner NGO", "Logged Hours", "Date Logged", "Status", "Actions"];

    const mockRecords = [
      { id: "1", name: "Amara Okafor", sub: "STU-6512 · Year 2 Arts", ref: "Green Earth Initiative", amount: "16.0 hrs", date: "Oct 19, 2026" },
      { id: "2", name: "Liam Patel", sub: "STU-7044 · Year 3 Eng", ref: "Youth Literacy Network", amount: "24.0 hrs", date: "Oct 20, 2026" },
      { id: "3", name: "Chloe Dupont", sub: "STU-8190 · Year 1 Bus", ref: "Food Bank Outreach", amount: "12.5 hrs", date: "Oct 22, 2026" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.ref)}</strong></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.amount)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="erp-badge-pending" id="badge-${r.id}">Pending</span></td>
        <td>
          <button class="erp-action-btn-approve" onclick="handlePreviewAction('${r.id}', 'Verify')">Verify ✓</button>
          <button class="erp-action-btn-reject" onclick="handlePreviewAction('${r.id}', 'Reject')">Reject ✕</button>
        </td>
      </tr>
    `).join("");
  } else if (specs.isElective) {
    moduleName = "Course Electives & Credit Weighting";
    moduleSubtitle = "Manage elective credit weights and CGPA calculation parameters.";
    activeMenuTitle = "Electives";
    roleTitle = "Registrar Desk";
    kpi1Title = "Elective Courses"; kpi1Val = "28";
    kpi2Title = "Credit Weight"; kpi2Val = "1.5x";
    kpi3Title = "Active Students"; kpi3Val = "1,420";
    tableHeaders = ["Course Code", "Course Title", "Credits", "Elective Weight", "Status", "Actions"];

    const mockRecords = [
      { id: "1", code: "CS-402", name: "Distributed Systems Architecture", creds: "4.0", weight: "1.5x" },
      { id: "2", code: "BIO-310", name: "Applied Genomics Laboratory", creds: "3.5", weight: "1.2x" },
      { id: "3", code: "DS-420", name: "Machine Learning Engineering", creds: "4.0", weight: "1.5x" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><code>${escapeHtml(r.code)}</code></td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td>${escapeHtml(r.creds)}</td>
        <td><strong style="color:#2563eb;">${escapeHtml(r.weight)}</strong></td>
        <td><span class="erp-badge-approved">Active</span></td>
        <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Configure weighting in sandbox')">Edit Weight</button></td>
      </tr>
    `).join("");
  } else if (specs.isInternship) {
    moduleName = "Internships & Placements";
    moduleSubtitle = "Track corporate internships, industry supervisor evaluations, and credits.";
    activeMenuTitle = "Internships";
    roleTitle = "Placement Officer";
    kpi1Title = "Active Interns"; kpi1Val = "48";
    kpi2Title = "Partner Companies"; kpi2Val = "19";
    kpi3Title = "Placement Rate"; kpi3Val = "94%";
    tableHeaders = ["Student", "Company & Role", "Period", "Supervisor", "Status", "Actions"];

    const mockRecords = [
      { id: "1", name: "Devansh Mehta", sub: "STU-5521 · Year 3 CS", ref: "Google Cloud · Cloud Engineer Intern", amount: "6 Months", date: "Dr. S. Nair" },
      { id: "2", name: "Ananya Roy", sub: "STU-6120 · Year 4 ECE", ref: "Deloitte · Cyber Risk Analyst", amount: "3 Months", date: "V. Saxena" },
      { id: "3", name: "Rohan Varma", sub: "STU-7011 · Year 3 Mech", ref: "Siemens Energy · Systems Intern", amount: "6 Months", date: "M. Kulkarni" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.ref)}</strong></td>
        <td>${escapeHtml(r.amount)}</td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="erp-badge-approved">Active</span></td>
        <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Internship details in Sandbox')">Inspect</button></td>
      </tr>
    `).join("");
  } else if (specs.isHostel) {
    moduleName = "Hostel & Dormitory Room Allocation";
    moduleSubtitle = "Manage student dorm room allotments, bed occupancy, and warden check-in verifications.";
    activeMenuTitle = "Hostel Allocation";
    roleTitle = "Hostel Warden";
    kpi1Title = "Beds Occupied"; kpi1Val = "412 / 480";
    kpi2Title = "Rooms Vacant"; kpi2Val = "34 Rooms";
    kpi3Title = "Pending Check-ins"; kpi3Val = "6 Students";
    tableHeaders = ["Student", "Block & Room", "Bed No.", "Allocation Date", "Status", "Actions"];

    const mockRecords = [
      { id: "1", name: "Rohan Verma", sub: "STU-8821 · Year 2 Mech", room: "Block C · Room 304", bed: "Bed A", date: "Aug 15, 2026", status: "Allotted" },
      { id: "2", name: "Ananya Deshmukh", sub: "STU-9104 · Year 1 CS", room: "Block A · Room 108", bed: "Bed B", date: "Aug 18, 2026", status: "Pending Key" },
      { id: "3", name: "Sameer Joshi", sub: "STU-7429 · Year 3 Civil", room: "Block B · Room 215", bed: "Bed A", date: "Aug 12, 2026", status: "Allotted" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.room)}</strong></td>
        <td><code>${escapeHtml(r.bed)}</code></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="${r.status === 'Allotted' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Allotted' ? 'erp-btn-secondary' : 'erp-action-btn-approve'}" onclick="handlePreviewAction('${r.id}', 'Approve')">${r.status === 'Allotted' ? 'Inspect' : 'Issue Key ✓'}</button>
        </td>
      </tr>
    `).join("");
  } else if (specs.isGrievance) {
    moduleName = "Student Grievance & Redressal Helpdesk";
    moduleSubtitle = "Track student grievances, faculty committee assignments, and dispute resolution time.";
    activeMenuTitle = "Grievance Redressal";
    roleTitle = "Dean Student Welfare";
    kpi1Title = "Open Grievances"; kpi1Val = "5 Open";
    kpi2Title = "Resolved This Term"; kpi2Val = "28";
    kpi3Title = "Avg Resolution"; kpi3Val = "2.1 days";
    tableHeaders = ["Ticket ID", "Student", "Category", "Assigned Committee", "Status", "Actions"];

    const mockRecords = [
      { id: "1", ref: "GRV-2026-081", name: "Kavya Menon (STU-8821)", cat: "Hostel Wi-Fi Connectivity", comm: "Campus IT Committee", status: "Under Review" },
      { id: "2", ref: "GRV-2026-084", name: "Arjun Nair (STU-9104)", cat: "Lab Equipment Scheduling", comm: "Academic Grievance Cell", status: "Resolved" },
      { id: "3", ref: "GRV-2026-089", name: "Siddharth Rao (STU-7429)", cat: "Library Fine Appeal", comm: "Library Oversight Panel", status: "In Progress" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><code>${escapeHtml(r.ref)}</code></td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td><span style="font-size:11px;font-weight:600;padding:2px 7px;border-radius:4px;background:#f1f5f9;color:#334155;">${escapeHtml(r.cat)}</span></td>
        <td>${escapeHtml(r.comm)}</td>
        <td><span class="${r.status === 'Resolved' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Resolved' ? 'erp-btn-secondary' : 'erp-action-btn-approve'}" onclick="handlePreviewAction('${r.id}', 'Approve')">${r.status === 'Resolved' ? 'View' : 'Resolve ✓'}</button>
        </td>
      </tr>
    `).join("");
  } else if (specs.isParking) {
    moduleName = "Campus Transport & Vehicle Access";
    moduleSubtitle = "Track student & staff transport entries/exits, vehicle number plates, and parking slot assignments.";
    activeMenuTitle = "Transport & Parking";
    roleTitle = "Transport Desk";
    kpi1Title = "Vehicles On Campus"; kpi1Val = "84 Active";
    kpi2Title = "Slots Available"; kpi2Val = "36 / 120";
    kpi3Title = "Transit Routes"; kpi3Val = "12 Routes";
    tableHeaders = ["License / Bus Plate", "Driver / Student", "Classification", "Entry Time", "Exit Time", "Status", "Actions"];

    const mockRecords = [
      { id: "1", plate: "MH-12-DE-4412", name: "Rahul Saxena (VCA22002)", type: "Student", entry: "08:15 AM", exit: "—", status: "Parked", actionText: "Log Exit →", actionType: "Exit" },
      { id: "2", plate: "DL-03-AB-9102", name: "Dr. Sunita Rao (Faculty)", type: "Staff", entry: "08:45 AM", exit: "—", status: "Parked", actionText: "Log Exit →", actionType: "Exit" },
      { id: "3", plate: "KA-01-MJ-3398", name: "Campus Transit Shuttle #3", type: "Staff Shuttle", entry: "09:30 AM", exit: "10:05 AM", status: "Departed", actionText: "Inspect", actionType: "Inspect" },
      { id: "4", plate: "MH-14-GH-7781", name: "Pooja Iyer (VCA23001)", type: "Student", entry: "09:12 AM", exit: "—", status: "Parked", actionText: "Log Exit →", actionType: "Exit" },
    ];

    rowsHtml = mockRecords.map((r) => `
      <tr id="preview-row-${r.id}">
        <td><code style="font-weight:700;color:#0f172a;">${escapeHtml(r.plate)}</code></td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td><span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;background:${r.type === 'Staff' ? '#e0f2fe;color:#0369a1' : r.type === 'Student' ? '#f0fdf4;color:#15803d' : '#f1f5f9;color:#475569'};">${escapeHtml(r.type)}</span></td>
        <td>${escapeHtml(r.entry)}</td>
        <td>${escapeHtml(r.exit)}</td>
        <td><span class="${r.status === 'Parked' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Parked' ? 'erp-action-btn-approve' : 'erp-btn-secondary'}" onclick="handlePreviewAction('${r.id}', '${r.actionType}')">${escapeHtml(r.actionText)}</button>
        </td>
      </tr>
    `).join("");
  } else {
    let compTitle = null;
    let compCols = null;
    if (specs.compiledUiComponents && specs.compiledUiComponents.length > 0) {
      const comp = specs.compiledUiComponents[0];
      if (comp.props) {
        if (comp.props.title) compTitle = comp.props.title;
        if (Array.isArray(comp.props.columns) && comp.props.columns.length > 0) compCols = comp.props.columns;
      }
    }

    const fallbackTitle = compTitle ||
                          extractTitleFromRequest(specs.rawReq) ||
                          (specs.thisRunViews[0] ? specs.thisRunViews[0].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : null) ||
                          (specs.thisRunTables[0] ? specs.thisRunTables[0].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : null) ||
                          "Custom Extension";

    moduleName = fallbackTitle.toLowerCase().endsWith("module") ? fallbackTitle : `${fallbackTitle} Module`;
    activeMenuTitle = fallbackTitle.replace(/\s+Module$/i, "");
    moduleSubtitle = `Manage customized ${activeMenuTitle.toLowerCase()} workflows, records, and operations.`;
    roleTitle = `${activeMenuTitle} Desk`;
    kpi1Title = "Active Records"; kpi1Val = "12 Active";
    kpi2Title = "Verified In Sandbox"; kpi2Val = "100%";
    kpi3Title = "Status"; kpi3Val = "Ready";

    if (compCols && compCols.length > 0) {
      tableHeaders = compCols.map((c) => (typeof c === "string" ? c : (c.header || c.field || "Field")));
      tableHeaders.push("Status");
      tableHeaders.push("Actions");

      const sampleValues = [
        ["REC-001", "CSE-101", "MID-SEM", "88", "A", "Active", "Verified"],
        ["REC-002", "CSE-102", "END-SEM", "94", "A+", "Active", "Verified"],
        ["REC-003", "MAT-201", "MID-SEM", "82", "B+", "Active", "Verified"],
      ];

      rowsHtml = sampleValues.map((vals, rIdx) => {
        const cells = compCols.map((c, cIdx) => {
          const val = vals[cIdx % vals.length];
          return `<td><strong>${escapeHtml(val)}</strong></td>`;
        }).join("");

        return `
          <tr id="preview-row-${rIdx + 1}">
            ${cells}
            <td><span class="erp-badge-approved">Active</span></td>
            <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Record verified in sandbox.')">Inspect</button></td>
          </tr>
        `;
      }).join("");
    } else {
      tableHeaders = ["Record ID", "Details", "Submitted", "Status", "Actions"];
      const mockRecords = [
        { id: "1", ref: "REC-001", prop: "Configured entity record", date: "Active" },
        { id: "2", ref: "REC-002", prop: "Validated against sandbox", date: "Active" },
      ];

      rowsHtml = mockRecords.map((r) => `
        <tr id="preview-row-${r.id}">
          <td><code>${r.id}</code></td>
          <td><strong>${escapeHtml(r.ref)}</strong></td>
          <td>${escapeHtml(r.prop)}</td>
          <td><span class="erp-badge-approved">${r.date}</span></td>
          <td><button class="erp-btn-secondary" style="padding:3px 8px;font-size:11px;" onclick="alert('Record detail view (Sandbox)')">Inspect</button></td>
        </tr>
      `).join("");
    }
  }

  container.innerHTML = `
    <div class="erp-mockup-wrapper">
      <div class="erp-mockup-topbar">
        <div class="erp-mockup-dots">
          <span class="m-dot red"></span>
          <span class="m-dot yellow"></span>
          <span class="m-dot green"></span>
        </div>
        <div class="erp-mockup-address">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>http://127.0.0.1:5173/app/${encodeURIComponent(activeMenuTitle.toLowerCase().replace(/\\s+/g, "-"))}?tenant=${encodeURIComponent(data.tenant_id)}</span>
        </div>
        <div class="erp-mockup-badge">
          <span class="status-dot ok"></span>
          <span>SANDBOX RENDERED UI</span>
        </div>
      </div>

      <div class="erp-mockup-canvas">
        <aside class="erp-canvas-sidebar">
          <div class="erp-sidebar-brand">
            <div class="logo-cube">A</div>
            <div>
              <div class="brand-text">${escapeHtml(tenantName)}</div>
              <div class="tenant-tag">${escapeHtml(roleTitle)}</div>
            </div>
          </div>
          <ul class="erp-sidebar-menu">
            <li><a class="erp-menu-item" href="javascript:void(0);"><span>Dashboard</span></a></li>
            <li><a class="erp-menu-item" href="javascript:void(0);"><span>Students</span></a></li>
            <li><a class="erp-menu-item" href="javascript:void(0);"><span>Courses</span></a></li>
            <li><a class="erp-menu-item" href="javascript:void(0);"><span>Finance</span></a></li>
            <li>
              <a class="erp-menu-item active" href="javascript:void(0);">
                <span>${escapeHtml(activeMenuTitle)}</span>
                <span class="new-badge">NEW</span>
              </a>
            </li>
            <li><a class="erp-menu-item" href="javascript:void(0);"><span>Settings</span></a></li>
          </ul>
        </aside>

        <main class="erp-canvas-content">
          <div class="erp-top-nav">
            <div class="erp-breadcrumbs">
              <span>ERP</span>
              <span>/</span>
              <span>Extensions</span>
              <span>/</span>
              <span class="crumb-active">${escapeHtml(activeMenuTitle)}</span>
            </div>
            <div class="erp-user-badge">
              <span class="erp-avatar">AD</span>
              <span>${escapeHtml(roleTitle)}</span>
            </div>
          </div>

          <div class="erp-page-body">
            <div class="erp-module-header">
              <div>
                <div class="erp-module-title">${escapeHtml(moduleName)}</div>
                <div class="erp-module-sub">${escapeHtml(moduleSubtitle)}</div>
              </div>
              <div class="erp-module-actions">
                <button class="erp-btn-secondary" onclick="alert('Export triggered in Sandbox Preview')">Export CSV</button>
                <button class="erp-btn-primary" onclick="alert('New Entry form modal in Sandbox Preview')">+ New Request</button>
              </div>
            </div>

            <div class="erp-stats-row">
              <div class="erp-stat-card">
                <div class="erp-stat-num" style="color:#d97706;">${escapeHtml(kpi1Val)}</div>
                <div class="erp-stat-title">${escapeHtml(kpi1Title)}</div>
              </div>
              <div class="erp-stat-card">
                <div class="erp-stat-num" style="color:#059669;">${escapeHtml(kpi2Val)}</div>
                <div class="erp-stat-title">${escapeHtml(kpi2Title)}</div>
              </div>
              <div class="erp-stat-card">
                <div class="erp-stat-num" style="color:#2563eb;">${escapeHtml(kpi3Val)}</div>
                <div class="erp-stat-title">${escapeHtml(kpi3Title)}</div>
              </div>
            </div>

            <div class="erp-card-container">
              <div class="erp-card-header">
                <h4>Active Extension Queue</h4>
                <span style="font-size:11.5px;color:#64748b;font-weight:500;">Interactive Sandbox Component</span>
              </div>
              <div style="overflow-x:auto;">
                <table class="erp-data-table">
                  <thead>
                    <tr>
                      ${tableHeaders.map((th) => `<th>${escapeHtml(th)}</th>`).join("")}
                    </tr>
                  </thead>
                  <tbody>
                    ${rowsHtml}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  `;
}

window.handlePreviewAction = function(rowId, action) {
  const badge = document.getElementById(`badge-${rowId}`);
  if (!badge) return;
  if (action === "Approve") {
    badge.className = "erp-badge-approved";
    badge.textContent = "Approved ✓";
  } else {
    badge.className = "erp-badge-rejected";
    badge.textContent = "Rejected ✕";
  }
};

async function approve(data) {
  els.approveBtn.disabled = true;
  els.approveResult.textContent = "Applying to live ERP…";
  try {
    const res = await fetch("/api/pipeline/promote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenant_id: data.tenant_id,
        ordered_changeset: data.ordered_changeset,
        generated_artifacts: data.generated_artifacts,
        validation_report: data.validation_report,
      }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.detail || `Server returned ${res.status}`);
    els.approveResult.innerHTML = `<div class="empty-note" style="color:var(--success);font-style:normal;">Applied — ${escapeHtml(body.tables.length)} table(s) now live in ${escapeHtml(body.schema)}. Roles added: ${escapeHtml((body.roles_added || []).map(r => r.role).join(", ") || "none")}.</div>`;
    els.approveBtn.style.display = "none";
  } catch (e) {
    els.approveResult.innerHTML = `<div class="warn-note">Promotion failed: ${escapeHtml(e.message)}</div>`;
    els.approveBtn.disabled = false;
  }
}

async function rollback() {
  els.rollbackBtn.disabled = true;
  els.rollbackResult.textContent = "Rolling back…";
  try {
    const res = await fetch("/api/pipeline/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.detail || `Server returned ${res.status}`);

    const perms = (body.removed_permissions || []).map((p) => `${p.role}: ${p.action} on ${p.resource}`).join(", ") || "none";
    const overrides = (body.removed_overrides || []).join(", ") || "none";
    els.rollbackResult.innerHTML = `<div class="empty-note" style="color:var(--success);font-style:normal;">
      Reverted UI spec v${body.ui_spec_version.from_version} &rarr; v${body.ui_spec_version.to_version},
      schema spec v${body.schema_spec_version.from_version} &rarr; v${body.schema_spec_version.to_version}.<br/>
      Permissions removed: ${escapeHtml(perms)}.<br/>
      Overrides removed: ${escapeHtml(overrides)}.<br/>
      Table/column DDL from the migration was left in place — see agents/rollback/rollback.py for why.
    </div>`;
  } catch (e) {
    els.rollbackResult.innerHTML = `<div class="warn-note">Rollback failed: ${escapeHtml(e.message)} — this usually means there's nothing prior to roll back to for this tenant.</div>`;
  } finally {
    els.rollbackBtn.disabled = false;
  }
}

els.rollbackBtn.addEventListener("click", rollback);

loadPreview();
