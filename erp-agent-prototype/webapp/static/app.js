// webapp/static/app.js
// Drives the pipeline visualization: fetches health/tenants, POSTs a run
// request, reads the SSE response by hand (POST bodies can't use EventSource),
// and renders each agent's progress + the JSON it produced.

const ICONS = {
  node_classify: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/><path d="M12 7.2v4.3M12 11.5 6.3 17M12 11.5 17.7 17"/></svg>`,
  run_context: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>`,
  run_planner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2"/><path d="M9 12l2 2 4-4"/></svg>`,
  run_composer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7l9 5 9-5-9-5Z"/><path d="M3 12l9 5 9-5"/><path d="M3 17l9 5 9-5"/></svg>`,
  run_compiler: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="8 6 2 12 8 18"/><polyline points="16 6 22 12 16 18"/></svg>`,
  run_validator: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4 5v6c0 5 3.4 8.4 8 11 4.6-2.6 8-6 8-11V5l-8-3Z"/><path d="M9 12l2 2 4-4"/></svg>`,
  node_format_result: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>`,
};

const AGENT_META = {
  node_classify:       { acc: "indigo",  color: "#4f46e5", caption: "Routes & classifies the request" },
  run_context:         { acc: "teal",    color: "#0d9488", caption: "Reads the live schema — read only" },
  run_planner:         { acc: "amber",   color: "#d97706", caption: "Decides what needs to change" },
  run_composer:        { acc: "violet",  color: "#7c3aed", caption: "Sequences steps & checks conflicts" },
  run_compiler:        { acc: "sky",     color: "#0284c7", caption: "Generates code, migrations & UI" },
  run_validator:       { acc: "emerald", color: "#059669", caption: "Tests the change in a sandbox" },
  node_format_result:  { acc: "slate",   color: "#475569", caption: "Delivers the verdict to the user" },
};

const STATIC_NODES = [
  { node: "node_classify", label: "Orchestrator — classify" },
  { node: "run_context", label: "Context Agent" },
  { node: "run_planner", label: "Planner Agent" },
  { node: "run_composer", label: "Composer Agent" },
  { node: "run_compiler", label: "Compiler Agent" },
  { node: "run_validator", label: "Validator Agent" },
  { node: "node_format_result", label: "Orchestrator — result" },
];

// Where the real, running core-erp app lives — see ../../core-erp
const CORE_ERP_URL = "http://127.0.0.1:5173";

const EXAMPLES = [
  "Add a volunteering module that tracks hours students log with local NGOs",
  "Show CGPA weighted by elective credits on the student dashboard",
  "Add a fee-waiver approval workflow for the registrar role",
];

const els = {
  dotKey: document.getElementById("dotKey"),
  dotDb: document.getElementById("dotDb"),
  chipModel: document.getElementById("chipModel"),
  tenantSelect: document.getElementById("tenantSelect"),
  visitErpBtn: document.getElementById("visitErpBtn"),
  requestText: document.getElementById("requestText"),
  examples: document.getElementById("examples"),
  runBtn: document.getElementById("runBtn"),
  pipeline: document.getElementById("pipeline"),
  detailEmpty: document.getElementById("detailEmpty"),
  detailContent: document.getElementById("detailContent"),
  detailSummary: document.getElementById("detailSummary"),
  detailSub: document.getElementById("detailSub"),
  detailJson: document.getElementById("detailJson"),
  detailSwatch: document.getElementById("detailSwatch"),
  copyBtn: document.getElementById("copyBtn"),
  resultBanner: document.getElementById("resultBanner"),
  resultIcon: document.getElementById("resultIcon"),
  resultText: document.getElementById("resultText"),
  resultPreview: document.getElementById("resultPreview"),
  replyBox: document.getElementById("replyBox"),
  replyText: document.getElementById("replyText"),
  replyBtn: document.getElementById("replyBtn"),
  timelinePanel: document.getElementById("timelinePanel"),
  timeline: document.getElementById("timeline"),
};

let nodeOrder = [];
let nodeStates = {}; // node -> {status: idle|active|pass|escalated|skipped, state, label}
let mergedState = {};
let selectedNode = null;

// ---------------------------------------------------------------------------
// Bootstrap: health + tenants + example chips
// ---------------------------------------------------------------------------

async function loadHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    els.dotKey.className = "dot " + (data.groq_key_set ? "ok" : "bad");
    els.dotKey.parentElement.title = data.groq_key_set
      ? "GROQ_API_KEY is set"
      : "GROQ_API_KEY missing — add it to .env and restart the server";
    els.dotDb.className = "dot " + (data.database_connected ? "ok" : "bad");
    els.dotDb.parentElement.title = data.database_connected
      ? "DATABASE_URL reachable"
      : "DATABASE_URL unreachable — Context Agent will fail";
    els.chipModel.innerHTML = `<span class="dot ok"></span> model: ${data.model}`;
  } catch (e) {
    els.chipModel.innerHTML = `<span class="dot bad"></span> server unreachable`;
  }
}

function updateVisitErpLink() {
  const tenantId = els.tenantSelect.value;
  if (!tenantId) return;
  els.visitErpBtn.href = `${CORE_ERP_URL}/login?tenant=${encodeURIComponent(tenantId)}`;
}

async function loadTenants() {
  try {
    const res = await fetch("/api/tenants");
    const data = await res.json();
    els.tenantSelect.innerHTML = "";
    for (const t of data.tenants) {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = `${t.name} ERP`;
      els.tenantSelect.appendChild(opt);
    }
  } catch (e) {
    els.tenantSelect.innerHTML = `<option value="college_b">College B ERP</option>`;
  }
  updateVisitErpLink();
}

function renderExamples() {
  els.examples.innerHTML = "";
  for (const ex of EXAMPLES) {
    const chip = document.createElement("span");
    chip.className = "example-chip";
    chip.textContent = ex;
    chip.onclick = () => (els.requestText.value = ex);
    els.examples.appendChild(chip);
  }
}

// ---------------------------------------------------------------------------
// Pipeline rendering
// ---------------------------------------------------------------------------

function buildPipeline(nodes) {
  nodeOrder = nodes.map((n) => n.node);
  nodeStates = {};
  for (const n of nodes) nodeStates[n.node] = { status: "idle", label: n.label, state: null };

  els.pipeline.innerHTML = "";
  nodes.forEach((n, i) => {
    const meta = AGENT_META[n.node] || { acc: "slate", caption: "" };
    const card = document.createElement("div");
    card.className = "node idle";
    card.dataset.node = n.node;
    card.dataset.acc = meta.acc;
    card.innerHTML = `
      <div class="node-icon-ring">${ICONS[n.node] || ""}</div>
      <div class="node-label">${n.label}</div>
      <div class="node-caption">${meta.caption}</div>
      <div class="node-status-pill">Pending</div>
    `;
    card.onclick = () => selectNode(n.node);
    els.pipeline.appendChild(card);

    if (i < nodes.length - 1) {
      const conn = document.createElement("div");
      conn.className = "connector";
      conn.dataset.after = n.node;
      els.pipeline.appendChild(conn);
    }
  });
}

function setNodeStatus(node, status) {
  if (!nodeStates[node]) return;
  nodeStates[node].status = status;
  const card = els.pipeline.querySelector(`.node[data-node="${node}"]`);
  if (!card) return;
  card.className = `node ${status}` + (selectedNode === node ? " selected" : "");
  const statusEl = card.querySelector(".node-status-pill");
  const labels = { idle: "Pending", active: "Running…", pass: "Done", escalated: "Escalated", fail: "Failed", skipped: "Skipped" };
  statusEl.textContent = labels[status] || status;

  const ring = card.querySelector(".node-icon-ring");
  ring.querySelectorAll(".badge-check,.badge-warn").forEach((b) => b.remove());
  if (status === "pass") {
    const badge = document.createElement("span");
    badge.className = "badge-check";
    badge.textContent = "✓";
    ring.appendChild(badge);
  } else if (status === "escalated" || status === "fail") {
    const badge = document.createElement("span");
    badge.className = "badge-warn";
    badge.textContent = "!";
    ring.appendChild(badge);
  }

  // fill the connector leading into the next node once this one finishes
  const idx = nodeOrder.indexOf(node);
  if (idx >= 0 && status !== "idle" && status !== "active") {
    const conn = els.pipeline.querySelector(`.connector[data-after="${node}"]`);
    if (conn) conn.className = "connector " + (status === "pass" ? "filled-pass" : "filled");
  }
}

function selectNode(node) {
  selectedNode = node;
  els.pipeline.querySelectorAll(".node").forEach((c) => c.classList.remove("selected"));
  const card = els.pipeline.querySelector(`.node[data-node="${node}"]`);
  if (card) card.classList.add("selected");

  const entry = nodeStates[node];
  const meta = AGENT_META[node] || {};
  els.detailSwatch.style.background = meta.color || "#94a3b8";

  if (!entry || !entry.state) {
    els.detailEmpty.style.display = "block";
    els.detailContent.style.display = "none";
    els.detailEmpty.textContent = `${entry ? entry.label : node} hasn't produced output yet.`;
    return;
  }
  els.detailEmpty.style.display = "none";
  els.detailContent.style.display = "block";
  els.detailSummary.textContent = summarize(node, entry.state);
  els.detailSub.textContent = `Raw structured output from ${entry.label}, merged into the pipeline state and validated against docs/schemas/ before the next agent runs.`;
  els.detailJson.innerHTML = renderJson(entry.state);
  els.copyBtn.dataset.payload = JSON.stringify(entry.state, null, 2);
}

// ---------------------------------------------------------------------------
// Human-readable summaries per agent (judge-friendly)
// ---------------------------------------------------------------------------

function summarize(node, state) {
  if (node !== "node_classify" && state.status === "escalated") {
    const reason = (state.escalation && state.escalation.reason) || state.plain_summary || "escalated";
    return `Escalated: ${reason}`;
  }
  switch (node) {
    case "node_classify":
      if (state.status === "unclear" || state.status === "escalated") {
        return `Needs clarification: "${state.clarifying_question || state.plain_summary}"`;
      }
      return `Classified as "${state.request_type}" — routing to the Context Agent.`;
    case "run_context": {
      const r = state.context_report;
      if (!r) return "Context Agent did not return a report.";
      return `Read the live schema: ${r.core_schema.tables.length} core tables, ${r.tenant_extensions.tables.length} tenant tables, ${r.existing_roles.length} existing roles, ${r.not_found.length} gaps flagged for the Planner.`;
    }
    case "run_planner": {
      const p = state.change_plan;
      if (!p) return "Planner Agent did not return a plan.";
      return `Planned ${p.new_entities.length} new entities, ${p.field_additions.length} field additions, ${p.logic_changes.length} logic changes, ${p.role_changes.length} role changes, ${p.ui_changes.length} UI changes.`;
    }
    case "run_composer": {
      const c = state.ordered_changeset;
      if (!c) return "Composer Agent did not return a changeset.";
      return `Sequenced ${c.ordered_changeset.length} ordered steps, ${c.conflicts_found.length} conflicts found.`;
    }
    case "run_compiler": {
      const c = state.compiled;
      if (!c) return "Compiler Agent did not return artifacts.";
      return `Generated ${c.generated_artifacts.length} code artifacts (migrations, overrides, UI components), ${c.errors.length} errors.`;
    }
    case "run_validator": {
      const v = state.validation_report;
      if (!v) return "Validator Agent did not return a report.";
      const passed = v.checks.filter((c) => c.passed).length;
      return `${passed}/${v.checks.length} safety checks passed — overall result: ${v.overall_result}.`;
    }
    case "node_format_result":
      return state.plain_summary || "Pipeline finished.";
    default:
      return "Updated.";
  }
}

// ---------------------------------------------------------------------------
// Minimal JSON syntax highlighter (no external deps)
// ---------------------------------------------------------------------------

function renderJson(obj) {
  const json = JSON.stringify(obj, null, 2);
  const escaped = json.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(\.\d+)?([eE][+-]?\d+)?)/g,
    (match) => {
      let cls = "jn";
      if (/^"/.test(match)) cls = /:$/.test(match) ? "jk" : "js";
      else if (/true|false/.test(match)) cls = "jb";
      else if (/null/.test(match)) cls = "jnull";
      return `<span class="${cls}">${match}</span>`;
    }
  );
}

// ---------------------------------------------------------------------------
// Timeline + result banner
// ---------------------------------------------------------------------------

function addTimelineEntry(text) {
  els.timelinePanel.style.display = "block";
  const li = document.createElement("li");
  const t = new Date();
  const stamp = t.toTimeString().slice(0, 8);
  li.innerHTML = `<time>${stamp}</time><span>${text}</span>`;
  els.timeline.appendChild(li);
  els.timeline.scrollTop = els.timeline.scrollHeight;
}

function showResultBanner() {
  const status = mergedState.status;
  let cls = "escalated";
  let icon = "!";
  if (status === "pass") { cls = "pass"; icon = "✓"; }
  else if (status === "fail") { cls = "fail"; icon = "✕"; }

  els.resultBanner.className = `result-banner show ${cls}`;
  els.resultIcon.textContent = icon;
  els.resultText.textContent = mergedState.plain_summary || "Pipeline finished.";

  const preview = mergedState.validation_report && mergedState.validation_report.preview_url_or_ref;
  els.resultPreview.innerHTML = preview ? `<a href="${preview}" target="_blank" rel="noopener">Open sandbox preview →</a>` : "";

  const needsGuidance = status === "escalated" || status === "unclear";
  els.replyBox.style.display = needsGuidance ? "block" : "none";
  if (needsGuidance) els.replyText.value = "";
}

function retryWithGuidance() {
  const guidance = els.replyText.value.trim();
  if (!guidance) {
    els.replyText.focus();
    return;
  }
  const base = els.requestText.value.trim();
  els.requestText.value = `${base}\n\nClarification: ${guidance}`;
  runPipeline();
}

// ---------------------------------------------------------------------------
// Run button + SSE reader
// ---------------------------------------------------------------------------

function resetRun() {
  mergedState = {};
  selectedNode = null;
  els.resultBanner.className = "result-banner";
  els.replyBox.style.display = "none";
  els.replyText.value = "";
  els.timeline.innerHTML = "";
  els.timelinePanel.style.display = "none";
  els.detailEmpty.style.display = "block";
  els.detailContent.style.display = "none";
  els.detailEmpty.textContent = "Run a request, then click any agent above to see exactly what it received and produced.";
}

async function runPipeline() {
  const tenant_id = els.tenantSelect.value;
  const raw_request = els.requestText.value.trim();
  if (!raw_request) {
    els.requestText.focus();
    return;
  }

  resetRun();
  els.runBtn.disabled = true;
  els.runBtn.classList.add("loading");

  try {
    const res = await fetch("/api/pipeline/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id, raw_request }),
    });
    if (!res.ok || !res.body) throw new Error(`Server returned ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sep;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const rawEvent = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        handleSseEvent(rawEvent);
      }
    }
  } catch (err) {
    addTimelineEntry(`Connection error: ${err.message}`);
  } finally {
    els.runBtn.disabled = false;
    els.runBtn.classList.remove("loading");
  }
}

function handleSseEvent(raw) {
  let event = "message";
  let dataLine = "";
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
  }
  let data = {};
  try { data = JSON.parse(dataLine || "{}"); } catch (e) { /* ignore */ }

  if (event === "plan") {
    buildPipeline(data.nodes);
    if (nodeOrder.length) setNodeStatus(nodeOrder[0], "active"); // first node starts immediately
    return;
  }
  if (event === "node") {
    const { node, label, state } = data;
    Object.assign(mergedState, state);
    nodeStates[node].state = state;

    // the connector feeding INTO this node was "flowing" while it computed —
    // stop that animation now that data has arrived.
    const idx = nodeOrder.indexOf(node);
    const prev = nodeOrder[idx - 1];
    if (prev) {
      const inConn = els.pipeline.querySelector(`.connector[data-after="${prev}"]`);
      if (inConn) inConn.classList.remove("flowing");
    }

    const escalated = state.status === "escalated" || state.status === "unclear";
    const finalStatus = escalated ? "escalated" : "pass";
    setNodeStatus(node, finalStatus);

    // The next node in the pipeline starts as soon as this one resolves —
    // mark it "active" and animate the connector between them so the flow
    // of data through the pipeline is visible while its (synchronous,
    // potentially slow) LLM call is in flight.
    const next = nodeOrder[idx + 1];
    if (next && !escalated && nodeStates[next].status === "idle") {
      setNodeStatus(next, "active");
      const outConn = els.pipeline.querySelector(`.connector[data-after="${node}"]`);
      if (outConn) outConn.classList.add("flowing");
    }

    if (!selectedNode) selectNode(node);
    else if (selectedNode === node) selectNode(node);

    addTimelineEntry(`${label} completed — ${summarize(node, state)}`);
    return;
  }
  if (event === "done") {
    // any node that never received an update was skipped (pipeline ended early)
    for (const n of nodeOrder) {
      if (nodeStates[n].status === "idle") setNodeStatus(n, "skipped");
    }
    showResultBanner();
    addTimelineEntry("Pipeline finished.");
    return;
  }
  if (event === "error") {
    addTimelineEntry(`Error: ${data.message}`);
  }
}

els.runBtn.addEventListener("click", runPipeline);
els.replyBtn.addEventListener("click", retryWithGuidance);
els.tenantSelect.addEventListener("change", updateVisitErpLink);
els.copyBtn.addEventListener("click", async () => {
  const payload = els.copyBtn.dataset.payload || "";
  try {
    await navigator.clipboard.writeText(payload);
    const original = els.copyBtn.textContent;
    els.copyBtn.textContent = "Copied ✓";
    setTimeout(() => (els.copyBtn.textContent = original), 1200);
  } catch (e) { /* clipboard unavailable — silently ignore */ }
});

renderExamples();
loadHealth();
loadTenants();
buildPipeline(STATIC_NODES); // show the agent lineup at rest, before any run
