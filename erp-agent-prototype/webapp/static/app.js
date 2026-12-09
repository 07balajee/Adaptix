// webapp/static/app.js
// Adaptix ERP Mission Control — AI Agent Dashboard Controller
// Drives real-time multi-agent execution, state transfer conduits, 4-tab live inspector,
// diagnostic engine, and contextual recovery flows.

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
  node_classify: {
    color: "#2583FF",
    shortName: "Orchestrator",
    subName: "Classify & Route",
    caption: "Classify request & determine scope",
    handoffToNext: "Request & Scope",
  },
  run_context: {
    color: "#00D5FF",
    shortName: "Context Agent",
    subName: "Schema Discovery",
    caption: "Introspect core & extension schemas",
    handoffToNext: "Schema Context",
  },
  run_planner: {
    color: "#FFB547",
    shortName: "Planner Agent",
    subName: "Change Architecture",
    caption: "Synthesize target schema & UI plan",
    handoffToNext: "Change Plan",
  },
  run_composer: {
    color: "#8057FF",
    shortName: "Composer Agent",
    subName: "Conflict Resolution",
    caption: "Sequence ordered steps & detect conflicts",
    handoffToNext: "Ordered Changeset",
  },
  run_compiler: {
    color: "#38BDF8",
    shortName: "Compiler Agent",
    subName: "Artifact Generation",
    caption: "Generate DDL migrations & UI specs",
    handoffToNext: "Generated Files",
  },
  run_validator: {
    color: "#19D3A2",
    shortName: "Validator Agent",
    subName: "Sandbox Testing",
    caption: "Verify isolation & test changes in sandbox",
    handoffToNext: "Validation Report",
  },
  node_format_result: {
    color: "#2583FF",
    shortName: "Orchestrator",
    subName: "Final Verdict",
    caption: "Deliver validated customization summary",
    handoffToNext: null,
  },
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

const CORE_ERP_URL = "http://127.0.0.1:5173";

const EXAMPLES = [
  "Show CGPA weighted by elective credits on the student dashboard",
  "Add a volunteering module that tracks hours students log with local NGOs",
  "Add a fee-waiver approval workflow for the registrar role",
];

// DOM references
const els = {
  // Telemetry HUD
  dotKey: document.getElementById("dotKey"),
  labelKey: document.getElementById("labelKey"),
  chipModel: document.getElementById("chipModel"),
  labelModel: document.getElementById("labelModel"),
  dotDb: document.getElementById("dotDb"),
  dotSandbox: document.getElementById("dotSandbox"),
  tenantSelect: document.getElementById("tenantSelect"),
  visitErpBtn: document.getElementById("visitErpBtn"),
  missionStatusPill: document.getElementById("missionStatusPill"),
  timerHud: document.getElementById("timerHud"),
  runBtn: document.getElementById("runBtn"),
  stopBtn: document.getElementById("stopBtn"),

  // Request Console
  requestText: document.getElementById("requestText"),
  examples: document.getElementById("examples"),
  previewPageLink: document.getElementById("previewPageLink"),

  // Pipeline
  pipeline: document.getElementById("pipeline"),

  // Metrics Telemetry
  rsDuration: document.getElementById("rsDuration"),
  rsSteps: document.getElementById("rsSteps"),
  rsArtifacts: document.getElementById("rsArtifacts"),
  rsChecks: document.getElementById("rsChecks"),
  rsStatus: document.getElementById("rsStatus"),

  // Inspector
  inspectorPanel: document.getElementById("inspectorPanel"),
  inspectorSwatch: document.getElementById("inspectorSwatch"),
  inspectorTitle: document.getElementById("inspectorTitle"),
  inspectorStage: document.getElementById("inspectorStage"),
  inspectorStatusBadge: document.getElementById("inspectorStatusBadge"),
  inspectorEmpty: document.getElementById("inspectorEmpty"),
  tabInputBtn: document.getElementById("tabInputBtn"),
  tabProcessingBtn: document.getElementById("tabProcessingBtn"),
  tabOutputBtn: document.getElementById("tabOutputBtn"),
  tabJsonBtn: document.getElementById("tabJsonBtn"),
  badgeInput: document.getElementById("badgeInput"),
  badgeOutput: document.getElementById("badgeOutput"),
  inputSummary: document.getElementById("inputSummary"),
  inputFactsGrid: document.getElementById("inputFactsGrid"),
  processingSummary: document.getElementById("processingSummary"),
  processingFactsGrid: document.getElementById("processingFactsGrid"),
  outputSummary: document.getElementById("outputSummary"),
  outputFactsGrid: document.getElementById("outputFactsGrid"),
  rawJsonView: document.getElementById("rawJsonView"),
  copyJsonBtn: document.getElementById("copyJsonBtn"),
  jsonPayloadLabel: document.getElementById("jsonPayloadLabel"),

  // Live Activity Stream
  activityPanel: document.getElementById("activityPanel"),
  timelineStream: document.getElementById("timelineStream"),
  eventCountBadge: document.getElementById("eventCountBadge"),

  // Final Outcome Panel
  outcomePanel: document.getElementById("outcomePanel"),
  outcomeIcon: document.getElementById("outcomeIcon"),
  outcomeHeading: document.getElementById("outcomeHeading"),
  outcomeSummary: document.getElementById("outcomeSummary"),
  outcomePreviewBtn: document.getElementById("outcomePreviewBtn"),
  missionControlErpPreview: document.getElementById("missionControlErpPreview"),
  outcomeErpMockupContainer: document.getElementById("outcomeErpMockupContainer"),

  // Structured Diagnostic
  diagnosticBox: document.getElementById("diagnosticBox"),
  diagStatusBadge: document.getElementById("diagStatusBadge"),
  diagAgent: document.getElementById("diagAgent"),
  diagStage: document.getElementById("diagStage"),
  diagProblem: document.getElementById("diagProblem"),
  diagLocation: document.getElementById("diagLocation"),
  diagStatusText: document.getElementById("diagStatusText"),
  diagNextAction: document.getElementById("diagNextAction"),
  techDetailsToggle: document.getElementById("techDetailsToggle"),
  techDetailsContent: document.getElementById("techDetailsContent"),

  // Recovery Controls
  conflictResolveBox: document.getElementById("conflictResolveBox"),
  resolveConflictBtn: document.getElementById("resolveConflictBtn"),
  resolveConflictResult: document.getElementById("resolveConflictResult"),
  replyBox: document.getElementById("replyBox"),
  replyText: document.getElementById("replyText"),
  replyBtn: document.getElementById("replyBtn"),
  rollbackTriggerBtn: document.getElementById("rollbackTriggerBtn"),
  rollbackStatusMsg: document.getElementById("rollbackStatusMsg"),

  // Handoff Modal
  handoffModal: document.getElementById("handoffModal"),
  closeHandoffModal: document.getElementById("closeHandoffModal"),
  handoffModalTitle: document.getElementById("handoffModalTitle"),
  handoffDescription: document.getElementById("handoffDescription"),
  handoffJsonView: document.getElementById("handoffJsonView"),
  copyHandoffBtn: document.getElementById("copyHandoffBtn"),
};

// Global Execution State
let nodeOrder = [];
let nodeStates = {}; // node -> { status, state, label, startedAt, finishedAt, error }
let handoffPayloads = {}; // "nodeA->nodeB" -> payload object
let mergedState = {};
let selectedNode = null;
let runStartedAt = null;
let timerInterval = null;
let activeAbortController = null;
let eventCounter = 0;

// ---------------------------------------------------------------------------
// Health, Tenant, and Environment Initialization
// ---------------------------------------------------------------------------

async function loadHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    const keySet = data.key_set !== undefined ? data.key_set : data.groq_key_set;
    const providerLabels = { anthropic: "Anthropic", openai: "OpenAI", groq: "Groq" };
    const providerName = providerLabels[data.provider] || data.provider || "LLM";

    const backupKeySet = Boolean(data.backup_key_set);
    els.dotKey.className = "status-dot " + (keySet ? "ok" : "bad");
    const statusSuffix = keySet ? (backupKeySet ? "Active (+Backup)" : "Active") : "Missing";
    els.labelKey.textContent = `${providerName} Key: ${statusSuffix}`;

    els.chipModel.title = `Configured model: ${data.model}`;
    els.labelModel.textContent = data.model;

    els.dotDb.className = "status-dot " + (data.database_connected ? "ok" : "bad");
    els.dotSandbox.className = "status-dot " + (data.sandbox_connected ? "ok" : "bad");
  } catch (err) {
    els.labelKey.textContent = "Server offline";
    els.dotKey.className = "status-dot bad";
    els.dotDb.className = "status-dot bad";
    els.dotSandbox.className = "status-dot bad";
  }
}

async function loadTenants() {
  try {
    const res = await fetch("/api/tenants");
    const data = await res.json();
    els.tenantSelect.innerHTML = "";
    for (const t of data.tenants) {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = `${t.name} ERP (${t.id})`;
      els.tenantSelect.appendChild(opt);
    }
  } catch (err) {
    els.tenantSelect.innerHTML = `<option value="college_b">College B ERP (college_b)</option>`;
  }
  updateTenantLinks();
}

function updateTenantLinks() {
  const tenantId = els.tenantSelect.value || "college_b";
  els.visitErpBtn.href = `${CORE_ERP_URL}/login?tenant=${encodeURIComponent(tenantId)}`;
  els.previewPageLink.href = `/preview/${encodeURIComponent(tenantId)}`;
}

function renderExamples() {
  els.examples.innerHTML = "";
  for (const ex of EXAMPLES) {
    const tag = document.createElement("span");
    tag.className = "example-tag";
    tag.textContent = ex;
    tag.onclick = () => {
      els.requestText.value = ex;
      els.requestText.focus();
    };
    els.examples.appendChild(tag);
  }
}

// ---------------------------------------------------------------------------
// Pipeline Layout & Node Construction
// ---------------------------------------------------------------------------

function buildPipeline(nodes) {
  nodeOrder = nodes.map((n) => n.node);
  nodeStates = {};
  handoffPayloads = {};

  nodes.forEach((n) => {
    nodeStates[n.node] = {
      status: "idle",
      label: n.label,
      state: null,
      startedAt: null,
      finishedAt: null,
      error: null,
    };
  });

  els.pipeline.innerHTML = "";

  nodes.forEach((n, idx) => {
    const meta = AGENT_META[n.node] || { color: "#2583FF", shortName: n.label, subName: "", caption: "" };
    const card = document.createElement("div");
    card.className = "agent-node idle";
    card.dataset.node = n.node;
    card.id = `node-${n.node}`;

    card.innerHTML = `
      <div class="node-top-bar">
        <span class="node-idx">${String(idx + 1).padStart(2, "0")}</span>
        <span class="node-status-pill">Idle</span>
      </div>
      <div class="node-identity">
        <div class="node-icon-box" style="--node-accent:${meta.color};">
          ${ICONS[n.node] || ""}
        </div>
        <div class="node-title-group">
          <div class="node-name" title="${meta.shortName}">${meta.shortName}</div>
          <div class="node-caption">${meta.subName}</div>
        </div>
      </div>
      <div class="node-micro-preview" id="micro-${n.node}">
        <span style="color:var(--text-muted);font-size:10px;">Standby</span>
        <div class="micro-progress-track">
          <div class="micro-progress-bar"></div>
        </div>
      </div>
      <div class="node-footer">
        <span class="node-duration" id="dur-${n.node}">—</span>
        <span class="node-io-indicator" id="io-${n.node}">0 in / 0 out</span>
      </div>
    `;

    card.onclick = () => selectNode(n.node);
    els.pipeline.appendChild(card);

    // Connector between adjacent nodes
    if (idx < nodes.length - 1) {
      const nextNode = nodes[idx + 1].node;
      const conn = document.createElement("div");
      conn.className = "pipeline-connector";
      conn.dataset.from = n.node;
      conn.dataset.to = nextNode;
      conn.title = `Click to inspect state handoff from ${meta.shortName} to ${AGENT_META[nextNode].shortName}`;

      const label = meta.handoffToNext || "Handoff";
      conn.innerHTML = `
        <span class="connector-badge">${label}</span>
        <div class="connector-line-track">
          <div class="connector-arrow"></div>
          <div class="state-packet"></div>
        </div>
      `;

      conn.onclick = (e) => {
        e.stopPropagation();
        openHandoffModal(n.node, nextNode, label);
      };

      els.pipeline.appendChild(conn);
    }
  });
}

function setNodeStatus(node, status, durationSec = null) {
  if (!nodeStates[node]) return;
  nodeStates[node].status = status;

  const card = document.getElementById(`node-${node}`);
  if (!card) return;

  card.className = `agent-node ${status}` + (selectedNode === node ? " selected" : "");

  const pill = card.querySelector(".node-status-pill");
  const statusLabels = {
    idle: "Idle",
    active: "Running…",
    pass: "Done ✓",
    escalated: "Escalated",
    fail: "Failed ✕",
    skipped: "Skipped",
  };
  pill.textContent = statusLabels[status] || status;

  // Duration
  const durEl = document.getElementById(`dur-${node}`);
  if (status === "active") {
    if (!nodeStates[node].startedAt) nodeStates[node].startedAt = Date.now();
    durEl.textContent = "…";
  } else if (["pass", "escalated", "fail"].includes(status)) {
    if (nodeStates[node].startedAt && !nodeStates[node].finishedAt) {
      nodeStates[node].finishedAt = Date.now();
      const secs = ((nodeStates[node].finishedAt - nodeStates[node].startedAt) / 1000).toFixed(1);
      durEl.textContent = `${secs}s`;
    } else if (durationSec !== null) {
      durEl.textContent = `${durationSec}s`;
    }
  }

  // Update micro-preview inside node card
  updateNodeMicroPreview(node);

  // Update connectors
  const idx = nodeOrder.indexOf(node);
  if (idx > 0) {
    const prevNode = nodeOrder[idx - 1];
    const inConn = els.pipeline.querySelector(`.pipeline-connector[data-from="${prevNode}"][data-to="${node}"]`);
    if (inConn) {
      if (status === "active") {
        inConn.classList.add("flowing");
      } else {
        inConn.classList.remove("flowing");
        inConn.className = "pipeline-connector " + (nodeStates[prevNode].status === "pass" ? "filled-pass" : "filled-warn");
      }
    }
  }
}

function updateNodeMicroPreview(node) {
  const microEl = document.getElementById(`micro-${node}`);
  const ioEl = document.getElementById(`io-${node}`);
  if (!microEl) return;

  const st = nodeStates[node];
  const payload = st.state;

  if (st.status === "idle") {
    microEl.innerHTML = `<span style="color:var(--text-muted);font-size:10.5px;">Awaiting trigger</span><div class="micro-progress-track"><div class="micro-progress-bar"></div></div>`;
    if (ioEl) ioEl.textContent = "0 in / 0 out";
    return;
  }

  if (st.status === "active") {
    microEl.innerHTML = `
      <div class="micro-stat-row">
        <span class="micro-stat-label">Action</span>
        <span class="micro-stat-val" style="color:var(--active-cyan);">Processing</span>
      </div>
      <div class="micro-progress-track">
        <div class="micro-progress-bar"></div>
      </div>
    `;
    return;
  }

  if (!payload) return;

  // Render specific live metrics for completed nodes
  switch (node) {
    case "node_classify": {
      const rt = payload.request_type || "classified";
      microEl.innerHTML = `
        <div class="micro-stat-row"><span class="micro-stat-label">Type</span><span class="micro-stat-val" style="color:var(--primary-blue);">${rt}</span></div>
        <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
      `;
      if (ioEl) ioEl.textContent = "1 req → 1 scope";
      break;
    }
    case "run_context": {
      const cr = payload.context_report;
      if (cr) {
        const ct = (cr.core_schema && cr.core_schema.tables ? cr.core_schema.tables.length : 0);
        const tt = (cr.tenant_extensions && cr.tenant_extensions.tables ? cr.tenant_extensions.tables.length : 0);
        microEl.innerHTML = `
          <div class="micro-stat-row"><span class="micro-stat-label">Core/Ext</span><span class="micro-stat-val">${ct} / ${tt} tbls</span></div>
          <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
        `;
        if (ioEl) ioEl.textContent = `In: Scope → Out: ${ct + tt} tbls`;
      }
      break;
    }
    case "run_planner": {
      const cp = payload.change_plan;
      if (cp) {
        const ent = (cp.new_entities || []).length;
        const ui = (cp.ui_changes || []).length;
        microEl.innerHTML = `
          <div class="micro-stat-row"><span class="micro-stat-label">Planned</span><span class="micro-stat-val">${ent} ent · ${ui} UI</span></div>
          <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
        `;
        if (ioEl) ioEl.textContent = `In: Schema → Out: ${ent + ui} changes`;
      }
      break;
    }
    case "run_composer": {
      const cs = payload.ordered_changeset;
      if (cs) {
        const steps = (cs.ordered_changeset || []).length;
        const conf = (cs.conflicts_found || []).length;
        microEl.innerHTML = `
          <div class="micro-stat-row"><span class="micro-stat-label">Steps</span><span class="micro-stat-val">${steps} (${conf} conf)</span></div>
          <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
        `;
        if (ioEl) ioEl.textContent = `In: Plan → Out: ${steps} steps`;
      }
      break;
    }
    case "run_compiler": {
      const cmp = payload.compiled;
      if (cmp) {
        const arts = (cmp.generated_artifacts || []).length;
        const errs = (cmp.errors || []).length;
        microEl.innerHTML = `
          <div class="micro-stat-row"><span class="micro-stat-label">Artifacts</span><span class="micro-stat-val" style="color:var(--success-green);">${arts} generated</span></div>
          <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
        `;
        if (ioEl) ioEl.textContent = `In: Changeset → Out: ${arts} files`;
      }
      break;
    }
    case "run_validator": {
      const vr = payload.validation_report;
      if (vr) {
        const passed = (vr.checks || []).filter((c) => c.passed).length;
        const total = (vr.checks || []).length;
        microEl.innerHTML = `
          <div class="micro-stat-row"><span class="micro-stat-label">Checks</span><span class="micro-stat-val" style="color:${passed === total ? "var(--success-green)" : "var(--error-red)"};">${passed}/${total} pass</span></div>
          <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
        `;
        if (ioEl) ioEl.textContent = `In: Artifacts → Out: ${vr.overall_result}`;
      }
      break;
    }
    case "node_format_result": {
      microEl.innerHTML = `
        <div class="micro-stat-row"><span class="micro-stat-label">Verdict</span><span class="micro-stat-val" style="color:var(--active-cyan);">${payload.status || "ready"}</span></div>
        <div class="micro-progress-track"><div class="micro-progress-bar"></div></div>
      `;
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Live Agent Inspector (4 Tabs)
// ---------------------------------------------------------------------------

function selectNode(node) {
  selectedNode = node;
  els.pipeline.querySelectorAll(".agent-node").forEach((c) => c.classList.remove("selected"));

  const card = document.getElementById(`node-${node}`);
  if (card) card.classList.add("selected");

  const meta = AGENT_META[node] || { color: "#2583FF", shortName: node, subName: "" };
  els.inspectorSwatch.style.background = meta.color;
  els.inspectorTitle.textContent = `${meta.shortName} — ${meta.subName}`;

  const entry = nodeStates[node];
  if (!entry || !entry.state) {
    els.inspectorEmpty.style.display = "block";
    els.inspectorStage.textContent = "Agent has not completed execution yet";
    els.inspectorStatusBadge.textContent = (entry ? entry.status : "IDLE").toUpperCase();
    els.inspectorStatusBadge.className = "fact-badge neutral";
    els.inputSummary.textContent = "No input state recorded yet.";
    els.inputFactsGrid.innerHTML = "";
    els.processingSummary.textContent = "Agent is currently waiting or has not been reached.";
    els.processingFactsGrid.innerHTML = "";
    els.outputSummary.textContent = "No structured output produced yet.";
    els.outputFactsGrid.innerHTML = "";
    els.rawJsonView.textContent = "{}";
    els.badgeInput.textContent = "0";
    els.badgeOutput.textContent = "0";
    return;
  }

  els.inspectorEmpty.style.display = "none";
  els.inspectorStatusBadge.textContent = entry.status.toUpperCase();
  els.inspectorStatusBadge.className = `fact-badge ${entry.status === "pass" ? "ok" : entry.status === "escalated" ? "warn" : "bad"}`;

  renderInspectorTabInput(node, entry.state);
  renderInspectorTabProcessing(node, entry.state);
  renderInspectorTabOutput(node, entry.state);
  renderInspectorTabRawJson(node, entry.state);
}

// Tab 1: Input State
function renderInspectorTabInput(node, state) {
  const prevNode = getPreviousNode(node);
  const prevState = prevNode && nodeStates[prevNode] ? nodeStates[prevNode].state : null;

  let inputSummaryText = "";
  const factItems = [];

  switch (node) {
    case "node_classify":
      inputSummaryText = `Received user directive from Tenant '${mergedState.tenant_id || els.tenantSelect.value}'.`;
      factItems.push(factCard("Tenant ID", mergedState.tenant_id || els.tenantSelect.value, "Scope", "neutral"));
      factItems.push(factCard("User Request", mergedState.raw_request || els.requestText.value, "Directive", "neutral"));
      break;
    case "run_context":
      inputSummaryText = `Received classified request type '${mergedState.request_type}' from Orchestrator.`;
      factItems.push(factCard("Request Type", mergedState.request_type || "unspecified", "Intent", "ok"));
      factItems.push(factCard("Clarifying Question", mergedState.clarifying_question || "None required", "Status", "neutral"));
      break;
    case "run_planner":
      inputSummaryText = "Received live introspected schema context and component boundaries from Context Agent.";
      if (mergedState.context_report) {
        const cr = mergedState.context_report;
        factItems.push(factCard("Core Schema Tables", `${(cr.core_schema.tables || []).length} tables visible`, "Live DB", "neutral"));
        factItems.push(factCard("Tenant Extensions", `${(cr.tenant_extensions.tables || []).length} tables found`, "Extensions", "neutral"));
        factItems.push(factCard("Existing Roles", `${(cr.existing_roles || []).length} roles configured`, "RBAC", "neutral"));
      }
      break;
    case "run_composer":
      inputSummaryText = "Received structured Change Plan specifying target entities, fields, and UI widgets from Planner Agent.";
      if (mergedState.change_plan) {
        const cp = mergedState.change_plan;
        factItems.push(factCard("Target Entities", `${(cp.new_entities || []).length} new entities`, "Schema", "neutral"));
        factItems.push(factCard("Field Additions", `${(cp.field_additions || []).length} fields to add`, "Columns", "neutral"));
        factItems.push(factCard("UI Changes", `${(cp.ui_changes || []).length} view widgets`, "UI Spec", "neutral"));
      }
      break;
    case "run_compiler":
      inputSummaryText = "Received conflict-checked, topologically ordered changeset from Composer Agent.";
      if (mergedState.ordered_changeset) {
        const cs = mergedState.ordered_changeset;
        factItems.push(factCard("Ordered Steps", `${(cs.ordered_changeset || []).length} sequence steps`, "Order", "neutral"));
        factItems.push(factCard("Detected Conflicts", `${(cs.conflicts_found || []).length} conflicts`, "Safety", (cs.conflicts_found || []).length ? "warn" : "ok"));
      }
      break;
    case "run_validator":
      inputSummaryText = "Received compiled code artifacts, SQL migrations, and UI spec entries from Compiler Agent.";
      if (mergedState.compiled) {
        const cmp = mergedState.compiled;
        factItems.push(factCard("Code Artifacts", `${(cmp.generated_artifacts || []).length} generated artifacts`, "Compiled", "ok"));
        factItems.push(factCard("Compiler Errors", `${(cmp.errors || []).length} compiler errors`, "Compile", (cmp.errors || []).length ? "bad" : "ok"));
      }
      break;
    case "node_format_result":
      inputSummaryText = "Received sandbox validation report and safety test verdicts from Validator Agent.";
      if (mergedState.validation_report) {
        const vr = mergedState.validation_report;
        factItems.push(factCard("Overall Result", vr.overall_result || "unknown", "Sandbox", vr.overall_result === "pass" ? "ok" : "bad"));
        factItems.push(factCard("Safety Checks", `${(vr.checks || []).filter(c=>c.passed).length}/${(vr.checks || []).length} passed`, "Audit", "neutral"));
      }
      break;
    default:
      inputSummaryText = "Input state derived from prior upstream agents.";
  }

  els.inputSummary.textContent = inputSummaryText;
  els.inputFactsGrid.innerHTML = factItems.join("");
  els.badgeInput.textContent = String(factItems.length);
}

// Tab 2: Processing Narrative & Decisions
function renderInspectorTabProcessing(node, state) {
  let narrative = "";
  const factItems = [];

  switch (node) {
    case "node_classify":
      narrative = "Evaluated user intent against ERP modification capabilities (field_or_view_change vs new_module).";
      factItems.push(factCard("Classification Rule", "Deterministic LLM routing prompt with temperature 0.0", "Heuristic", "neutral"));
      factItems.push(factCard("Decision Verdict", `Routed as '${state.request_type || "unclear"}'`, "Outcome", "ok"));
      break;
    case "run_context":
      narrative = "Direct read-only schema introspection across PostgreSQL public and tenant-extension tables.";
      factItems.push(factCard("Safety Constraint", "Zero LLM hallucinations — 100% queried from live database", "Integrity", "ok"));
      factItems.push(factCard("Scoping Engine", "Extracted relevant core tables matching request context", "Filter", "neutral"));
      break;
    case "run_planner":
      narrative = "Synthesized multi-dimensional change architecture covering relational models, role permissions, and UI specs.";
      factItems.push(factCard("Tenant Isolation Guard", "Checked that all schema changes target tenant-extension namespaces", "Rule", "ok"));
      factItems.push(factCard("Component Registry", "Mapped requested widgets against known UI spec component catalogue", "Registry", "neutral"));
      break;
    case "run_composer":
      narrative = "Sequenced steps into an acyclic dependency graph and performed conflict checks against prior changesets.";
      factItems.push(factCard("Risk Assessment", "Flagged medium/high risk steps requiring tenant override logic", "Analysis", "neutral"));
      factItems.push(factCard("Topological Sorting", "Computed prerequisite step ordering for schema -> UI -> logic", "Graph", "ok"));
      break;
    case "run_compiler":
      narrative = "Mechanically generated PostgreSQL DDL migrations, JSON UI spec components, and role permissions.";
      factItems.push(factCard("Component Registry Enforcement", "Validated component types strictly against component_registry.json", "Enforce", "ok"));
      factItems.push(factCard("SQL Dialect Verification", "Compiled standard PostgreSQL transactional DDL statements", "CodeGen", "neutral"));
      break;
    case "run_validator":
      narrative = "Executed 8 comprehensive sandbox safety assertions against a clean isolated database clone.";
      factItems.push(factCard("Sandbox DB Apply", "Applied compiled SQL migrations against SANDBOX_DATABASE_URL", "Execution", "ok"));
      factItems.push(factCard("Cross-Tenant Assertion", "Verified zero reads or writes to foreign tenant tables", "Isolation", "ok"));
      break;
    case "node_format_result":
      narrative = "Formulated executive summary and human-readable deployment package.";
      factItems.push(factCard("Promotion Gate", state.status === "pass" ? "Passed all tests — staged for human approval" : "Blocked — issues require review", "Gate", state.status === "pass" ? "ok" : "warn"));
      break;
  }

  els.processingSummary.textContent = narrative;
  els.processingFactsGrid.innerHTML = factItems.join("");
}

// Tab 3: Output State
function renderInspectorTabOutput(node, state) {
  let summary = summarize(node, state);
  const factItems = [];

  switch (node) {
    case "node_classify":
      factItems.push(factCard("request_type", state.request_type || "unclear", "Type", "ok"));
      if (state.clarifying_question) {
        factItems.push(factCard("clarifying_question", state.clarifying_question, "Query", "warn"));
      }
      break;
    case "run_context": {
      const cr = state.context_report;
      if (cr) {
        (cr.core_schema.tables || []).slice(0, 6).forEach((t) => {
          factItems.push(factCard(`core_table: ${t.name}`, `${(t.fields || []).length} columns`, "Core", "neutral"));
        });
        (cr.tenant_extensions.tables || []).forEach((t) => {
          factItems.push(factCard(`extension_table: ${t.name}`, `${(t.fields || []).length} columns`, "Tenant", "ok"));
        });
      }
      break;
    }
    case "run_planner": {
      const cp = state.change_plan;
      if (cp) {
        (cp.new_entities || []).forEach((e) => {
          factItems.push(factCard(`new_entity: ${e.name}`, `${(e.fields || []).length} fields`, "Table", "ok"));
        });
        (cp.field_additions || []).forEach((f) => {
          factItems.push(factCard(`add_field: ${f.table}.${f.field.name}`, f.field.type, "Field", "neutral"));
        });
        (cp.ui_changes || []).forEach((u) => {
          factItems.push(factCard(`ui_widget: ${u.view}`, `${u.action} · ${u.component_description}`, "UI", "neutral"));
        });
      }
      break;
    }
    case "run_composer": {
      const cs = state.ordered_changeset;
      if (cs) {
        (cs.ordered_changeset || []).slice(0, 8).forEach((s) => {
          factItems.push(factCard(`Step ${s.step}: ${s.type}`, s.risk_reason || `depends on [${(s.depends_on_steps || []).join(", ")}]`, `${s.risk_level} risk`, s.risk_level === "high" ? "bad" : s.risk_level === "medium" ? "warn" : "ok"));
        });
      }
      break;
    }
    case "run_compiler": {
      const cmp = state.compiled;
      if (cmp) {
        (cmp.generated_artifacts || []).slice(0, 8).forEach((a) => {
          factItems.push(factCard(`Artifact: ${a.artifact_type}`, `Step ${a.step} · ${a.target_scope}`, "Generated", "ok"));
        });
        (cmp.errors || []).forEach((e) => {
          factItems.push(factCard("Compiler Error", e.reason || e.message || String(e), "Error", "bad"));
        });
      }
      break;
    }
    case "run_validator": {
      const vr = state.validation_report;
      if (vr) {
        (vr.checks || []).forEach((c) => {
          factItems.push(factCard(c.name || "check", c.detail || (c.passed ? "Check verified" : "Failed"), c.passed ? "Pass" : "Fail", c.passed ? "ok" : "bad"));
        });
      }
      break;
    }
    case "node_format_result":
      factItems.push(factCard("Final Status", state.status || "pass", "Verdict", state.status === "pass" ? "ok" : "warn"));
      break;
  }

  els.outputSummary.textContent = summary;
  els.outputFactsGrid.innerHTML = factItems.join("");
  els.badgeOutput.textContent = String(factItems.length);
}

// Tab 4: Raw JSON View
function renderInspectorTabRawJson(node, state) {
  els.jsonPayloadLabel.textContent = `Payload from ${AGENT_META[node]?.shortName || node}`;
  els.rawJsonView.innerHTML = renderJson(state);
}

function factCard(title, description, badgeText, badgeTone = "neutral") {
  return `
    <div class="fact-item-card">
      <div class="fact-item-head">
        <span class="fact-item-title">${escapeHtml(title)}</span>
        ${badgeText ? `<span class="fact-badge ${badgeTone}">${escapeHtml(badgeText)}</span>` : ""}
      </div>
      <div class="fact-item-desc">${escapeHtml(description || "—")}</div>
    </div>
  `;
}

function getPreviousNode(node) {
  const idx = nodeOrder.indexOf(node);
  return idx > 0 ? nodeOrder[idx - 1] : null;
}

function summarize(node, state) {
  if (state.status === "escalated") {
    const reason = (state.escalation && state.escalation.reason) || state.plain_summary || "Escalated";
    return `Escalation triggered: ${reason}`;
  }
  switch (node) {
    case "node_classify":
      if (state.status === "unclear") return `Clarification requested: "${state.clarifying_question}"`;
      return `Classified request as "${state.request_type}" — routing to Context Agent.`;
    case "run_context": {
      const r = state.context_report;
      if (!r) return "Context Agent finished.";
      return `Introspected schema: ${r.core_schema.tables.length} core tables, ${r.tenant_extensions.tables.length} extension tables, ${r.existing_roles.length} existing roles.`;
    }
    case "run_planner": {
      const p = state.change_plan;
      if (!p) return "Planner finished.";
      return `Synthesized architecture: ${p.new_entities.length} new entities, ${p.field_additions.length} field additions, ${p.ui_changes.length} UI widgets.`;
    }
    case "run_composer": {
      const c = state.ordered_changeset;
      if (!c) return "Composer finished.";
      return `Sequenced ${c.ordered_changeset.length} dependency-ordered steps, ${c.conflicts_found.length} conflicts flagged.`;
    }
    case "run_compiler": {
      const c = state.compiled;
      if (!c) return "Compiler finished.";
      return `Generated ${c.generated_artifacts.length} safe code/migration artifacts, ${c.errors.length} compile errors.`;
    }
    case "run_validator": {
      const v = state.validation_report;
      if (!v) return "Validator finished.";
      const pass = v.checks.filter((c) => c.passed).length;
      return `${pass}/${v.checks.length} sandbox safety checks passed — overall result: ${v.overall_result.toUpperCase()}.`;
    }
    case "node_format_result":
      return state.plain_summary || "Pipeline customization package assembled.";
    default:
      return "Execution state updated.";
  }
}

// ---------------------------------------------------------------------------
// Syntax Highlighter & Escape Utility
// ---------------------------------------------------------------------------

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderJson(obj) {
  const json = JSON.stringify(obj, null, 2);
  const escaped = escapeHtml(json);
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
// Handoff Packet Modal
// ---------------------------------------------------------------------------

function openHandoffModal(fromNode, toNode, packetLabel) {
  const key = `${fromNode}->${toNode}`;
  const payload = handoffPayloads[key] || nodeStates[fromNode]?.state || { note: "State handoff packet not yet recorded." };

  const fromMeta = AGENT_META[fromNode] || { shortName: fromNode };
  const toMeta = AGENT_META[toNode] || { shortName: toNode };

  els.handoffModalTitle.textContent = `${fromMeta.shortName} → ${toMeta.shortName}: ${packetLabel}`;
  els.handoffDescription.textContent = `Exact state transfer packet passed along the conduit from ${fromMeta.shortName} to ${toMeta.shortName}. Validated against docs/schemas before intake.`;
  els.handoffJsonView.innerHTML = renderJson(payload);
  els.handoffModal.classList.add("open");
}

function closeHandoffModal() {
  els.handoffModal.classList.remove("open");
}

// ---------------------------------------------------------------------------
// Structured Diagnostic Engine (Section 4 Requirement)
// ---------------------------------------------------------------------------

function formatStructuredDiagnostic(errorString, failedNode = null) {
  // Check for the canonical context agent failure pattern:
  // "tenant_ui_spec → views → 0 → components → 0: 'view' is a required property"
  // or "at tenant_ui_spec -> views -> 0 -> components -> 0: 'view' is a required property"
  const err = String(errorString || "");

  let agentName = "Pipeline Agent";
  let stageName = "Schema validation";
  let problemText = err;
  let locationText = "payload";
  let statusText = "Pipeline blocked.";
  let nextActionText = "Inspect the schema and produce a corrected payload or request clarification if required.";

  if (err.includes("tenant_ui_spec") && err.includes("'view' is a required property")) {
    agentName = "Context Agent";
    stageName = "Schema validation";
    problemText = "A component is missing its required 'view' property.";
    locationText = "tenant_ui_spec.views[0].components[0]";
    statusText = "Pipeline blocked.";
    nextActionText = "Inspect the schema and produce a corrected payload or request clarification if required.";
  } else if (err.includes("is a required property")) {
    const match = err.match(/(?:at\s+)?([a-zA-Z0-9_.\s->→]+):\s*('[a-zA-Z0-9_]+'\s+is a required property)/);
    if (match) {
      locationText = match[1].replace(/->|→/g, ".").replace(/\s+/g, "").trim();
      problemText = match[2];
    }
    agentName = failedNode ? (AGENT_META[failedNode]?.shortName || failedNode) : "Context Agent";
    stageName = "Schema validation";
    statusText = "Pipeline blocked.";
    nextActionText = "Verify schema compliance and supply missing properties.";
  } else if (failedNode === "run_composer" || err.includes("conflict")) {
    agentName = "Composer Agent";
    stageName = "Conflict detection";
    problemText = err;
    locationText = "ordered_changeset.conflicts_found";
    statusText = "Escalated for human or automatic resolution.";
    nextActionText = "Execute automatic conflict resolution or add clarifying constraints.";
  } else if (failedNode === "run_compiler" || err.includes("Compiler")) {
    agentName = "Compiler Agent";
    stageName = "Artifact generation";
    problemText = err;
    locationText = "compiled.errors";
    statusText = "Compilation failed.";
    nextActionText = "Check component registry and SQL syntax specifications.";
  } else if (failedNode === "run_validator" || err.includes("Validation failed")) {
    agentName = "Validator Agent";
    stageName = "Sandbox testing";
    problemText = err;
    locationText = "validation_report.blocking_issues";
    statusText = "Sandbox validation rejected.";
    nextActionText = "Inspect blocking safety check issues.";
  }

  els.diagAgent.textContent = agentName;
  els.diagStage.textContent = stageName;
  els.diagProblem.textContent = problemText;
  els.diagLocation.textContent = locationText;
  els.diagStatusText.textContent = statusText;
  els.diagNextAction.textContent = nextActionText;
  els.techDetailsContent.textContent = err;

  els.diagnosticBox.style.display = "block";
}

// ---------------------------------------------------------------------------
// Live Activity Event Stream
// ---------------------------------------------------------------------------

function addEventEntry(agentTag, message, tone = "info") {
  const t = new Date();
  const stamp = t.toTimeString().slice(0, 8);
  eventCounter++;
  els.eventCountBadge.textContent = `${eventCounter} events`;

  const item = document.createElement("div");
  item.className = `timeline-event-item ${tone}`;
  item.innerHTML = `
    <span class="event-stamp">${stamp}</span>
    <div class="event-body">
      <span class="event-agent-tag">${escapeHtml(agentTag)}:</span>
      <span class="event-msg">${escapeHtml(message)}</span>
    </div>
  `;

  els.timelineStream.appendChild(item);
  els.timelineStream.scrollTop = els.timelineStream.scrollHeight;
}

// ---------------------------------------------------------------------------
// Execution Timer HUD
// ---------------------------------------------------------------------------

function startTimer() {
  runStartedAt = Date.now();
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const elapsed = Date.now() - runStartedAt;
    const mins = Math.floor(elapsed / 60000);
    const secs = Math.floor((elapsed % 60000) / 1000);
    const tenths = Math.floor((elapsed % 1000) / 100);
    els.timerHud.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }, 100);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

// ---------------------------------------------------------------------------
// Final Outcome Display & Recovery Handlers
// ---------------------------------------------------------------------------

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
  for (const a of artifacts) {
    if (a.artifact_type === "ui_component" && a.code) {
      try {
        const p = JSON.parse(a.code);
        if (p.view) thisRunViews.push(p.view.toLowerCase());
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

  const compiledUiComponents = [];
  for (const a of artifacts) {
    if (a.artifact_type === "ui_component" && a.code) {
      try {
        const p = JSON.parse(a.code);
        if (p && p.props) compiledUiComponents.push(p);
      } catch (e) {}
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

window.handleOutcomePreviewAction = function(id, action) {
  const badge = document.getElementById(`mc-badge-${id}`);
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

function renderMissionControlErpPreview(data) {
  const container = els.outcomeErpMockupContainer || document.getElementById("outcomeErpMockupContainer");
  if (!container) return;

  const tenantId = data.tenant_id || els.tenantSelect.value || "college_b";
  const tenantName = tenantId.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const fallbackReq = (els.requestText && els.requestText.value) || "";
  const specs = resolveModuleSpecs(data, fallbackReq);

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
      <tr id="mc-preview-row-${r.id}">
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
      <tr id="mc-preview-row-${r.id}">
        <td><strong>${escapeHtml(r.course)}</strong></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.prof)}</strong></td>
        <td><span style="font-size:11.5px;color:#64748b;">${escapeHtml(r.student)}</span></td>
        <td><span style="font-weight:700;color:#eab308;font-size:12.5px;">${escapeHtml(r.rating)}</span></td>
        <td><span style="font-size:12px;color:#334155;font-style:italic;">"${escapeHtml(r.feedback)}"</span></td>
        <td><span class="erp-badge-approved" id="mc-badge-${r.id}">${escapeHtml(r.status)}</span></td>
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
      <tr id="mc-preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.ref)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><strong style="color:${r.isOverdue ? '#dc2626' : '#0f172a'};">${escapeHtml(r.due)}</strong></td>
        <td><span class="${r.isOverdue ? 'erp-badge-pending' : 'erp-badge-approved'}" id="mc-badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.isOverdue ? 'erp-action-btn-reject' : 'erp-action-btn-approve'}" onclick="handleOutcomePreviewAction('${r.id}', '${r.actionType}')">${escapeHtml(r.actionText)}</button>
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
      <tr id="mc-preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><code>${escapeHtml(r.ref)}</code></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.amount)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="erp-badge-pending" id="mc-badge-${r.id}">Pending</span></td>
        <td>
          <button class="erp-action-btn-approve" onclick="handleOutcomePreviewAction('${r.id}', 'Approve')">Approve ✓</button>
          <button class="erp-action-btn-reject" onclick="handleOutcomePreviewAction('${r.id}', 'Reject')">Reject ✕</button>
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
      <tr id="mc-preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.ref)}</strong></td>
        <td><strong style="color:#0f172a;">${escapeHtml(r.amount)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="erp-badge-pending" id="mc-badge-${r.id}">Pending</span></td>
        <td>
          <button class="erp-action-btn-approve" onclick="handleOutcomePreviewAction('${r.id}', 'Verify')">Verify ✓</button>
          <button class="erp-action-btn-reject" onclick="handleOutcomePreviewAction('${r.id}', 'Reject')">Reject ✕</button>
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
      <tr id="mc-preview-row-${r.id}">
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
      <tr id="mc-preview-row-${r.id}">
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
      <tr id="mc-preview-row-${r.id}">
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(r.sub)}</span></td>
        <td><strong>${escapeHtml(r.room)}</strong></td>
        <td><code>${escapeHtml(r.bed)}</code></td>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="${r.status === 'Allotted' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="mc-badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Allotted' ? 'erp-btn-secondary' : 'erp-action-btn-approve'}" onclick="handleOutcomePreviewAction('${r.id}', 'Approve')">${r.status === 'Allotted' ? 'Inspect' : 'Issue Key ✓'}</button>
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
      <tr id="mc-preview-row-${r.id}">
        <td><code>${escapeHtml(r.ref)}</code></td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td><span style="font-size:11px;font-weight:600;padding:2px 7px;border-radius:4px;background:#f1f5f9;color:#334155;">${escapeHtml(r.cat)}</span></td>
        <td>${escapeHtml(r.comm)}</td>
        <td><span class="${r.status === 'Resolved' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="mc-badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Resolved' ? 'erp-btn-secondary' : 'erp-action-btn-approve'}" onclick="handleOutcomePreviewAction('${r.id}', 'Approve')">${r.status === 'Resolved' ? 'View' : 'Resolve ✓'}</button>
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
      <tr id="mc-preview-row-${r.id}">
        <td><code style="font-weight:700;color:#0f172a;">${escapeHtml(r.plate)}</code></td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td><span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;background:${r.type === 'Staff' ? '#e0f2fe;color:#0369a1' : r.type === 'Student' ? '#f0fdf4;color:#15803d' : '#f1f5f9;color:#475569'};">${escapeHtml(r.type)}</span></td>
        <td>${escapeHtml(r.entry)}</td>
        <td>${escapeHtml(r.exit)}</td>
        <td><span class="${r.status === 'Parked' ? 'erp-badge-approved' : 'erp-badge-pending'}" id="mc-badge-${r.id}">${escapeHtml(r.status)}</span></td>
        <td>
          <button class="${r.status === 'Parked' ? 'erp-action-btn-approve' : 'erp-btn-secondary'}" onclick="handleOutcomePreviewAction('${r.id}', '${r.actionType}')">${escapeHtml(r.actionText)}</button>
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
          <tr id="mc-preview-row-${rIdx + 1}">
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
        <tr id="mc-preview-row-${r.id}">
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
          <span>http://127.0.0.1:5173/app/${encodeURIComponent(activeMenuTitle.toLowerCase().replace(/\\s+/g, "-"))}?tenant=${encodeURIComponent(tenantId)}</span>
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

window.handleOutcomePreviewAction = function(rowId, action) {
  const badge = document.getElementById(`mc-badge-${rowId}`);
  if (!badge) return;
  if (action === "Approve") {
    badge.className = "erp-badge-approved";
    badge.textContent = "Approved ✓";
  } else {
    badge.className = "erp-badge-rejected";
    badge.textContent = "Rejected ✕";
  }
};

function showTerminalOutcome() {
  stopTimer();
  els.outcomePanel.classList.add("show");

  const status = mergedState.status;
  const isPass = status === "pass";
  const isEscalated = status === "escalated" || status === "unclear";

  els.outcomePanel.className = `outcome-panel show ${isPass ? "pass" : isEscalated ? "escalated" : "fail"}`;
  els.missionStatusPill.className = `mission-status-pill ${isPass ? "pass" : isEscalated ? "escalated" : "fail"}`;
  els.missionStatusPill.textContent = isPass ? "VALIDATED" : isEscalated ? "ESCALATED" : "BLOCKED";
  els.rsStatus.textContent = isPass ? "READY" : isEscalated ? "ESCALATED" : "FAILED";

  if (isPass) {
    els.outcomeIcon.textContent = "✓";
    els.outcomeHeading.textContent = "Customization Verified & Sandboxed";
    els.outcomeSummary.textContent = mergedState.plain_summary || "The pipeline produced safe, sandboxed changes ready for promotion.";
    els.diagnosticBox.style.display = "none";

    // Render the live ERP UI preview directly inside the outcome panel
    renderMissionControlErpPreview(mergedState);
    if (els.missionControlErpPreview) els.missionControlErpPreview.style.display = "block";

    const vr = mergedState.validation_report;
    const previewUrl = vr && vr.preview_url_or_ref ? vr.preview_url_or_ref : `/preview/${encodeURIComponent(els.tenantSelect.value)}`;
    els.outcomePreviewBtn.href = previewUrl;
    els.outcomePreviewBtn.style.display = "inline-flex";

    els.conflictResolveBox.style.display = "none";
    els.replyBox.style.display = "none";
    els.rollbackTriggerBtn.style.display = "inline-flex";
  } else if (isEscalated) {
    if (els.missionControlErpPreview) els.missionControlErpPreview.style.display = "none";
    els.outcomeIcon.textContent = "!";
    els.outcomeHeading.textContent = "Pipeline Escalation: Human Review Required";
    els.outcomeSummary.textContent = mergedState.plain_summary || "A decision or conflict requires human alignment.";
    els.outcomePreviewBtn.style.display = "none";

    const composerEscalated = nodeStates.run_composer && nodeStates.run_composer.status === "escalated";
    els.conflictResolveBox.style.display = composerEscalated ? "block" : "none";
    els.replyBox.style.display = "block";
    els.rollbackTriggerBtn.style.display = "inline-flex";

    // If escalation contains a structured failure reason, format it
    const reason = (mergedState.escalation && mergedState.escalation.reason) || mergedState.plain_summary || "";
    formatStructuredDiagnostic(reason, composerEscalated ? "run_composer" : "node_classify");
  } else {
    if (els.missionControlErpPreview) els.missionControlErpPreview.style.display = "none";
    els.outcomeIcon.textContent = "✕";
    els.outcomeHeading.textContent = "Pipeline Blocked by Safety Assertion";
    els.outcomeSummary.textContent = mergedState.plain_summary || "Validation or schema check halted the pipeline.";
    els.outcomePreviewBtn.style.display = "none";
    els.conflictResolveBox.style.display = "none";
    els.replyBox.style.display = "block";
    els.rollbackTriggerBtn.style.display = "inline-flex";

    const err = mergedState.plain_summary || (mergedState.escalation && mergedState.escalation.reason) || "Validation failed";
    formatStructuredDiagnostic(err, "run_validator");
  }

  updateMetricsSummary();
}

function updateMetricsSummary() {
  const stepsDone = nodeOrder.filter((n) => ["pass", "escalated", "fail"].includes(nodeStates[n].status)).length;
  const artifacts = (mergedState.compiled && mergedState.compiled.generated_artifacts) || [];
  const checks = (mergedState.validation_report && mergedState.validation_report.checks) || null;

  if (runStartedAt) {
    const elapsed = Date.now() - runStartedAt;
    els.rsDuration.textContent = `${(elapsed / 1000).toFixed(1)}s`;
  }
  els.rsSteps.textContent = `${stepsDone} / ${nodeOrder.length}`;
  els.rsArtifacts.textContent = String(artifacts.length);
  els.rsChecks.textContent = checks ? `${checks.filter((c) => c.passed).length} / ${checks.length}` : "—";
}

// ---------------------------------------------------------------------------
// Pipeline Execution via SSE Stream
// ---------------------------------------------------------------------------

function resetRun() {
  mergedState = {};
  handoffPayloads = {};
  selectedNode = null;
  runStartedAt = null;
  eventCounter = 0;
  stopTimer();

  els.timerHud.textContent = "00:00.0";
  els.missionStatusPill.className = "mission-status-pill running";
  els.missionStatusPill.textContent = "PROCESSING";
  els.rsStatus.textContent = "RUNNING";

  els.outcomePanel.classList.remove("show");
  if (els.missionControlErpPreview) els.missionControlErpPreview.style.display = "none";
  els.diagnosticBox.style.display = "none";
  els.conflictResolveBox.style.display = "none";
  els.replyBox.style.display = "none";
  els.rollbackTriggerBtn.style.display = "none";
  els.rollbackStatusMsg.textContent = "";

  els.timelineStream.innerHTML = "";
  els.eventCountBadge.textContent = "0 events";

  buildPipeline(STATIC_NODES);
  selectNode(STATIC_NODES[0].node);
}

async function runPipeline() {
  const tenant_id = els.tenantSelect.value;
  const raw_request = els.requestText.value.trim();

  if (!raw_request) {
    els.requestText.focus();
    return;
  }

  resetRun();
  mergedState.raw_request = raw_request;
  mergedState.tenant_id = tenant_id;
  startTimer();

  els.runBtn.disabled = true;
  els.runBtn.classList.add("loading");
  els.stopBtn.style.display = "inline-flex";

  activeAbortController = new AbortController();

  addEventEntry("System", `Starting pipeline execution for tenant "${tenant_id}".`, "info");
  addEventEntry("Directive", `"${raw_request}"`, "info");

  try {
    const res = await fetch("/api/pipeline/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id, raw_request }),
      signal: activeAbortController.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(`Server returned HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

        let sep;
        while ((sep = buffer.search(/\r?\n\r?\n/)) !== -1) {
          const rawEvent = buffer.slice(0, sep);
          const separatorLength = buffer.slice(sep).startsWith("\r\n") ? 4 : 2;
          buffer = buffer.slice(sep + separatorLength);
          if (rawEvent.trim()) handleSseEvent(rawEvent);
        }
    }
  } catch (err) {
    if (err.name === "AbortError") {
      addEventEntry("System", "Pipeline execution aborted by user.", "warn");
      els.missionStatusPill.className = "mission-status-pill escalated";
      els.missionStatusPill.textContent = "ABORTED";
    } else {
      const message = err instanceof TypeError
        ? `Cannot reach the pipeline server at ${window.location.origin}. Start the FastAPI server (uvicorn webapp.server:app --host 127.0.0.1 --port 8000) and retry.`
        : `Stream connection error: ${err.message}`;
      addEventEntry("Network", message, "error");
      els.missionStatusPill.className = "mission-status-pill escalated";
      els.missionStatusPill.textContent = "OFFLINE";
      els.rsStatus.textContent = "OFFLINE";
      stopTimer();
      formatStructuredDiagnostic(message, selectedNode);
      showTerminalOutcome();
    }
  } finally {
    els.runBtn.disabled = false;
    els.runBtn.classList.remove("loading");
    els.stopBtn.style.display = "none";
    activeAbortController = null;
  }
}

function handleSseEvent(raw) {
  let eventType = "message";
  let dataLine = "";

  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) eventType = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
  }

  let data = {};
  try {
    data = JSON.parse(dataLine || "{}");
  } catch (e) {
    /* ignore json parse error */
  }

  if (eventType === "plan") {
    buildPipeline(data.nodes);
    if (nodeOrder.length) setNodeStatus(nodeOrder[0], "active");
    addEventEntry("Plan", `Topology loaded with ${data.nodes.length} sequential nodes.`, "info");
    return;
  }

  if (eventType === "node") {
    const { node, label, state } = data;
    Object.assign(mergedState, state);
    nodeStates[node].state = state;

    const idx = nodeOrder.indexOf(node);
    const prevNode = idx > 0 ? nodeOrder[idx - 1] : null;

    // Cache handoff payload between previous and this node
    if (prevNode) {
      handoffPayloads[`${prevNode}->${node}`] = state;
    }

    const escalated = state.status === "escalated" || state.status === "unclear";
    const finalStatus = escalated ? "escalated" : "pass";
    setNodeStatus(node, finalStatus);

    // If an error / escalation occurred, format it into structured diagnostic
    if (escalated) {
      const reason = (state.escalation && state.escalation.reason) || state.plain_summary || "";
      formatStructuredDiagnostic(reason, node);
      addEventEntry(label, `Escalation: ${reason}`, "warn");
    } else {
      addEventEntry(label, summarize(node, state), "pass");
    }

    // Advance to next node if not blocked
    const nextNode = idx < nodeOrder.length - 1 ? nodeOrder[idx + 1] : null;
    if (nextNode && !escalated && nodeStates[nextNode].status === "idle") {
      setNodeStatus(nextNode, "active");
    }

    // Auto-select node to keep inspector live
    selectNode(node);
    updateMetricsSummary();
    return;
  }

  if (eventType === "done") {
    // Mark any unreached nodes as skipped
    for (const n of nodeOrder) {
      if (nodeStates[n].status === "idle") setNodeStatus(n, "skipped");
    }
    addEventEntry("System", "Pipeline run reached terminal state.", "info");
    showTerminalOutcome();
    return;
  }

  if (eventType === "error") {
    addEventEntry("Error", data.message || "Unknown error encountered", "error");
    formatStructuredDiagnostic(data.message, selectedNode);
    showTerminalOutcome();
  }
}

// ---------------------------------------------------------------------------
// Contextual Recovery Actions
// ---------------------------------------------------------------------------

async function tryResolveConflict() {
  els.resolveConflictBtn.disabled = true;
  els.resolveConflictBtn.innerHTML = `<span>Resolving…</span>`;
  els.resolveConflictResult.textContent = "";

  addEventEntry("Conflict Resolver", "Invoking automatic conflict resolution agent...", "info");

  try {
    const res = await fetch("/api/pipeline/resolve-conflict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenant_id: els.tenantSelect.value,
        change_plan: mergedState.change_plan,
        context_report: mergedState.context_report,
        conflicting_changeset: mergedState.ordered_changeset,
        prior_changesets: [],
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || `Server returned ${res.status}`);

    if (!data.resolved) {
      els.resolveConflictResult.innerHTML = `<span style="color:var(--warning-amber);">Automatic resolution unsuccessful: ${escapeHtml(data.resolution_notes || "Still requires manual review.")}</span>`;
      els.resolveConflictBtn.disabled = false;
      els.resolveConflictBtn.innerHTML = `<span>Retry Resolution</span>`;
      addEventEntry("Conflict Resolver", "Automatic resolution could not resolve conflicting steps.", "warn");
      return;
    }

    addEventEntry("Conflict Resolver", `Conflict resolved: ${data.resolution_notes || "changeset updated"}`, "pass");

    Object.assign(mergedState, {
      ordered_changeset: data.ordered_changeset,
      compiled: data.compiled,
      validation_report: data.validation_report,
      status: data.status,
      plain_summary: data.plain_summary,
    });

    nodeStates.run_composer.state = mergedState;
    setNodeStatus("run_composer", "pass");

    if (data.compiled) {
      nodeStates.run_compiler.state = mergedState;
      setNodeStatus("run_compiler", "pass");
    }
    if (data.validation_report) {
      nodeStates.run_validator.state = mergedState;
      setNodeStatus("run_validator", data.status === "pass" ? "pass" : "fail");
    }

    showTerminalOutcome();
    selectNode(selectedNode || "run_composer");
  } catch (err) {
    els.resolveConflictResult.innerHTML = `<span style="color:var(--error-red);">Resolution error: ${escapeHtml(err.message)}</span>`;
    els.resolveConflictBtn.disabled = false;
    els.resolveConflictBtn.innerHTML = `<span>Try Again</span>`;
    addEventEntry("Conflict Resolver", `Resolution failed: ${err.message}`, "error");
  }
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

async function triggerRollback() {
  const tenantId = els.tenantSelect.value;
  els.rollbackTriggerBtn.disabled = true;
  els.rollbackStatusMsg.textContent = "Rolling back tenant configuration...";

  try {
    const res = await fetch("/api/pipeline/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.detail || `Server returned ${res.status}`);

    els.rollbackStatusMsg.innerHTML = `<span style="color:var(--success-green);">✓ Reverted UI spec to v${body.ui_spec_version.to_version} and schema spec to v${body.schema_spec_version.to_version}.</span>`;
    addEventEntry("Rollback", `Tenant ${tenantId} reverted to prior safe version.`, "pass");
  } catch (err) {
    els.rollbackStatusMsg.innerHTML = `<span style="color:var(--error-red);">Rollback failed: ${escapeHtml(err.message)}</span>`;
    addEventEntry("Rollback", `Rollback failed: ${err.message}`, "error");
  } finally {
    els.rollbackTriggerBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Event Listeners & Tab Switching
// ---------------------------------------------------------------------------

els.runBtn.addEventListener("click", runPipeline);
els.stopBtn.addEventListener("click", () => {
  if (activeAbortController) activeAbortController.abort();
});
els.tenantSelect.addEventListener("change", updateTenantLinks);
els.resolveConflictBtn.addEventListener("click", tryResolveConflict);
els.replyBtn.addEventListener("click", retryWithGuidance);
els.rollbackTriggerBtn.addEventListener("click", triggerRollback);

// Tab button switching
const tabButtons = [els.tabInputBtn, els.tabProcessingBtn, els.tabOutputBtn, els.tabJsonBtn];
tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabButtons.forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));

    btn.classList.add("active");
    const targetTabId = btn.dataset.tab;
    const targetPane = document.getElementById(targetTabId);
    if (targetPane) targetPane.classList.add("active");
  });
});

// Copy Raw JSON
els.copyJsonBtn.addEventListener("click", async () => {
  const payload = els.rawJsonView.textContent;
  try {
    await navigator.clipboard.writeText(payload);
    const orig = els.copyJsonBtn.textContent;
    els.copyJsonBtn.textContent = "Copied ✓";
    setTimeout(() => (els.copyJsonBtn.textContent = orig), 1500);
  } catch (e) {
    /* clipboard fallback */
  }
});

// Copy Handoff Payload
els.copyHandoffBtn.addEventListener("click", async () => {
  const payload = els.handoffJsonView.textContent;
  try {
    await navigator.clipboard.writeText(payload);
    const orig = els.copyHandoffBtn.textContent;
    els.copyHandoffBtn.textContent = "Copied ✓";
    setTimeout(() => (els.copyHandoffBtn.textContent = orig), 1500);
  } catch (e) {
    /* clipboard fallback */
  }
});

// Toggle Technical Details in Diagnostic Box
els.techDetailsToggle.addEventListener("click", () => {
  const isOpen = els.techDetailsContent.classList.toggle("open");
  els.techDetailsToggle.innerHTML = `<span>${isOpen ? "▾ Hide raw technical details" : "▸ View raw technical details"}</span>`;
});

// Modal close
els.closeHandoffModal.addEventListener("click", closeHandoffModal);
els.handoffModal.addEventListener("click", (e) => {
  if (e.target === els.handoffModal) closeHandoffModal();
});

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
renderExamples();
loadHealth();
loadTenants();
buildPipeline(STATIC_NODES);
selectNode(STATIC_NODES[0].node);
