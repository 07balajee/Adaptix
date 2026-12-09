# Adaptix — Project Memory

Full context from the conversation that shaped this project. Use this as the
seed document when setting up the Claude Project — paste it into project
knowledge/instructions so every new chat in the project starts with this
context already loaded.

---

## 1. Origin idea

Started from a broader concept: **"dynamic software interfaces"** — letting
users become their own Forward Deployed Engineer (FDE) by asking software
into existence with coding agents, instead of interfaces being fixed at
ship-time. The FDE analogy: Palantir-style engineers who customize one
shared platform on-site per customer, rather than software being one-size-
fits-all or a fully bespoke rebuild per client.

Narrowed deliberately from "customize any software" (too broad, research-lab
scale) to **one specific, owned platform, customized repeatedly** — because
that's what actually makes the FDE model work as a business: judgment
compounds because the FDE always operates against the same core system.

## 2. Product definition

**Adaptix**: a multi-tenant college ERP where customization requests ("add a
volunteering module," "show CGPA weighted by elective credits") are handled
by an AI agent pipeline instead of a human engineer — an **AI-FDE**.

Business model: colleges get an account on one shared platform, not a copy
of custom-built software. They type requests in plain English; agents
generate a safe, working change; they see a live preview; only after
approval does it go live. No engineer, no site visit, no ticket queue.

**Core thesis, stated precisely:** a human FDE's value was never typing
speed — it was judgment (what's safe to touch in a shared codebase),
sequencing, accountability, and giving a non-technical client a way to
verify the work themselves. This system's entire value proposition depends
on making that judgment *explicit and automated*, not just generating code
faster. If any agent in the pipeline isn't doing one of those judgment jobs,
it's not earning its place — it would just be "a code assistant with extra
steps," which does not justify the system's existence.

Worked example used throughout: **College B wants a volunteering/social
service module** — students log hours with an NGO, a coordinator verifies
them, verified hours count toward graduation credit, with a running total on
the student dashboard. This scenario surfaces a hidden new role
(`ngo_coordinator`), a hidden logic change (`graduation_credit_calc`), and
new UI — not just a data field — which is why it became the canonical test
case for the whole pipeline.

## 3. Architecture — non-negotiable rules

1. One core schema/codebase, shared by every college. Never edited by
   agents.
2. Every tenant has its own **extension layer** — tenant-scoped tables,
   fields, logic overrides, UI spec.
3. **Customization is data, not code.** Agents write structured data
   (schema definitions, UI spec entries, role definitions) that an
   already-built, generic rendering/rule engine interprets per tenant. The
   engine's own source code never changes as a result of a customization
   request. (This is the resolution to "if we're not changing code, what
   are we doing?" — the UI *does* reflect data changes, because the
   renderer recompiles from the spec on every load; nothing is inert.)
4. If a request implies changing shared logic, the fix is a **tenant-scoped
   override**, never an edit to the shared function.
5. UI changes must compose from a **fixed component registry** — agents
   never invent new component types.
6. One tenant's change must never read/write another tenant's data.
7. Nothing reaches production without human approval of a live, clickable
   preview first.
8. Agents never need filesystem/repo access — they operate through a
   **management API** / structured DB writes, never by editing source
   files. This is what makes the "agents are centrally hosted, tenant
   instances are separately deployed" split possible without shipping the
   agent system's IP to customers.

## 4. The six-agent pipeline

| Agent | Job |
|---|---|
| Orchestrator | Only agent that talks to the user. Routes, classifies, presents results, gets approval. |
| Context | Read-only introspection — reports what exists (schema, extensions, roles, UI, logic functions). Never proposes changes. |
| Planner | Turns the request + context into a structured change plan — every *implied* change, not just the literal ask. |
| Composer | Sequences the plan into an ordered, conflict-checked changeset; forces core-touching logic into tenant-scoped overrides; flags risk level per step. |
| Compiler | Mechanically generates migrations/override functions/UI components — only from the existing component registry. |
| Validator | Tests everything in a sandbox (no core writes, no cross-tenant access, permission scoping, functional correctness); produces the human-facing preview; blocks on any failure. |

**Baton-passing mechanics:** Phase 1 (the automated run) is synchronous,
in-process — a single growing `state` object passed function-call to
function-call, matching each agent's JSON Schema input/output. Any
agent's `open_questions`/`escalations`/`errors` field is what triggers a
short-circuit back to the Orchestrator instead of advancing forward. Phase 2
(human approval) is *not* a function call — it's persisted state (a
`pending_approval` row) plus a later, separate request when the human acts;
nothing blocks waiting on a person mid-process.

Full prompts, JSON Schemas (with shared `$ref`-able definitions), and sample
fixtures (the College B volunteering scenario, end to end) were built out as
concrete deliverables — see the actual repo (`erp-agent-prototype/docs/`,
`erp-agent-prototype/fixtures/`).

## 5. Team & repo structure

Three-person build. Split: Person A (you) — Orchestrator, Planner, Composer
(the judgment-heavy "brain" agents). Person B — Context, Compiler
(introspection + codegen, more mechanical). Person C — Validator + the base
`core-erp` software.

Git model: `main` (demoable) ← `dev` (integration) ← one branch per
component (`agent/planner`, `software/core-platform`, etc.). Schemas in
`docs/schemas/` are the shared contract between independently-built agents —
changing one unilaterally breaks other people's branches, so changes get
flagged before merging, not after.

Repo root was seeded with: `docs/master_prompt.md`, `docs/agent_prompts/*`,
`docs/schemas/*.schema.json`, `fixtures/*.sample.json`,
`scripts/validate_schema.py` (validated all fixtures pass), and placeholder
`agents/<name>/` + `software/core-platform/` folders — all committed before
anyone forked, so all three people could build in parallel against mocked
fixtures instead of blocking on each other.

## 6. Deployment / tenancy — decision made, with reasoning

Considered: single shared DB with logical (`tenant_id` column) separation,
vs. fully separate deployed instances per college.

**Landed on a middle ground** (also what actually got built): one shared
`core-erp` app instance, `tenant_id`-scoped core tables, but **separate
Postgres schema per tenant for extension data** (`<tenant_id>_ext`). This
gives near-physical isolation for anything customized, without the
infrastructure overhead of fully separate deployments — reasonable for
prototype stage, revisit toward full separate instances (with a management
API boundary) if colleges ever self-host or physical isolation becomes a
sales requirement.

Key reasoning point: agents reaching a tenant's data was never a "shipping
source code" problem, because customization never touches source files —
it's data written through a DB connection / API, so the earlier worry about
"if we ship agents with the codebase" dissolves once the data-not-code
architecture is taken seriously.

## 7. Current build status (as of last status check)

Two integrated projects in one repo, directly wired (not just conceptually
related):

- **`core-erp/`** — real, runnable PERN app (Postgres + Express + React/
  Vite, plain JS). Domains: Student Records, Academics, Attendance, Exams,
  Fees, Library. Two roles only (student/faculty). Multi-tenant via JWT +
  `tenant_id`. Real schema.sql + seed scripts, documented setup. **No
  automated tests.**
- **`erp-agent-prototype/`** — the six-agent pipeline, Python, LLM calls via
  **Groq's API** (OpenAI-compatible), default model
  `llama-3.3-70b-versatile` / `openai/gpt-oss-120b`. Hand-rolled state
  machine orchestrator (not full LangGraph despite it being in
  requirements). FastAPI live pipeline visualizer. **111/111 tests pass.**
  Schema-contract discipline enforced via `scripts/validate_schema.py`.
- Directly wired: agent `.env` points at `core-erp`'s real Postgres DBs;
  migrations land in `<tenant_id>_ext` schemas, never touching core.
- Dead weight: `erp-agent-prototype/software/core-platform/` — an earlier
  planned deliverable superseded by the real `core-erp`, should be deleted.
- Security note: a live-looking Groq key was found on disk in `.env`
  (correctly gitignored, not committed) — flagged for rotation.

## 8. Known gaps / priorities (as last assessed, roughly in order)

0. **Planner hitting Groq's 8,000 TPM rate limit** — active bug, hit live
   during testing on tenant "Northbridge Institute of Tech" with the
   volunteering-module request (8,079 tokens requested vs. 8,000 limit).
   Root cause: full Context Agent report sent every time, not scoped to the
   request. **Real fix in progress:** don't build a new graph database —
   the existing Postgres foreign keys already form a graph. Extract seed
   entities from the request (cheap keyword/embedding match, no LLM call),
   traverse 1-2 hops via existing FK relationships, and scope the Context
   Agent's report to that subset before it reaches the Planner. Immediate
   unblock in the meantime: switch to a model with a higher TPM ceiling
   (`llama-3.3-70b-versatile` or `llama-3.1-8b-instant`).
   A genuine dedicated knowledge-graph layer is worth building later for a
   *different* problem — cross-tenant pattern reuse across
   `changeset_history` — not for this per-request scoping issue. Don't
   conflate the two.
1. Rotate the exposed Groq API key.
2. Delete the dead `software/core-platform/` stub.
3. Add automated tests to `core-erp`, especially auth/tenant-scoping — the
   Validator's isolation checks are only as trustworthy as the app they run
   against, and that app is currently unverified.
4. Close the RBAC gap: `core-erp` hardcodes two roles, but the agent
   pipeline already proposes creating new roles at runtime
   (`ngo_coordinator`). Confirm `middleware/auth.js` can actually enforce
   an agent-created role before demoing any role-creation scenario.
5. Minor: investigate placeholder comments in `Library.jsx` and
   `webapp/server.py` line 122 — cosmetic, low priority.

## 9. Model/provider decisions

- System is built against the **OpenAI-compatible chat completions
  format** — Groq, Hugging Face's router (`router.huggingface.co/v1`),
  OpenAI, and most compatible providers plug in via config change, not
  rewrite. A genuinely different API shape (e.g. raw Anthropic Messages
  API) would need a small adapter.
- Hard requirement regardless of provider: **reliable structured/JSON
  output**, since every agent handoff is schema-validated — rules out weak
  small models even if API-compatible.
- Hugging Face access tokens work the same bearer-auth pattern as Groq;
  doesn't by itself fix rate-limit issues, still need context-scoping.
- **Fine-tuning verdict: not needed now, possibly never for most of the
  pipeline.** Quality comes from prompts + schema validation + right
  context, not base model knowledge. Fine-tuning only becomes worth
  considering if there's a *consistent* judgment failure pattern that
  better prompting/context/few-shot doesn't fix, and only once there's
  enough real usage data to fine-tune on (not the case yet). Order of
  escalation: better prompts → better context scoping → few-shot examples →
  fine-tuning last.

## 10. Jury/pitch stress-test — condensed takeaways

Full Q&A available in conversation history; the throughline worth
remembering: **the strongest answers were the ones admitting a specific,
named gap and its fix-in-progress — not claims that everything is solved.**
Weakest flanks identified: no `core-erp` tests, no paying customers yet, the
RBAC gap, unproven cross-tenant pattern reuse (designed, not built), and
unmodeled unit economics at real scale.

## 11. Patent vs. product verdict

**Product, not patent, at this stage.** Reasoning:
- Core architecture (multi-tenant core/extension split, agent pipelines,
  schema-validated handoffs) has real prior art in low-code platforms and
  multi-agent systems — not strong standalone patent material, and abstract
  software/business-method claims are hard to defend post-*Alice v. CLS
  Bank*.
- The one piece with plausible novelty: the specific token-scoping
  mechanism (FK-graph traversal for context reduction, tied to tenant
  isolation guarantees) — narrow, technical, but also easy to design
  around.
- Patent filing is expensive, slow, and requires public disclosure of the
  method — bad trade at prototype stage with no paying customers.
- Cheap optionality if desired: a provisional patent application (~$300,
  buys 12 months) without committing to full filing — worth a real patent
  attorney conversation, not a decision made here.
- **Recommended next steps, in order:** (1) get one real institution to
  pilot a real, low-stakes customization end to end; (2) close the gaps
  that would actually break a pilot (core-erp tests, RBAC gap, token-limit
  fix) before someone real depends on it; (3) only then revisit patent
  conversation for the narrow technical pieces, and start real go-to-market
  conversations.

---

## How to use this document

Paste this into the Claude Project's knowledge/instructions when you set it
up, alongside (or in place of) `adaptix_master_context.md` — that file is
the technical build brief for a coding agent; this one is the fuller
narrative/decision record for you and anyone else (investors, teammates,
future you) who needs the "why," not just the "what to build next."
