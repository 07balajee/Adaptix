# ERP Agent Prototype

A multi-tenant college ERP where customization requests ("add a volunteering
module", "show CGPA weighted by elective credits") are handled by a six-agent
pipeline instead of an on-site engineer — an AI Forward Deployed Engineer.

## Platform model

- **One core schema**, shared by every college (tenant): students, courses,
  enrollments, grades, fees, attendance, roles.
- **One extension layer per tenant**: tenant-scoped tables, fields, logic
  overrides, and a tenant-scoped UI spec.
- Customization never edits core. It writes to a tenant's extension layer.
  Anything that *would* touch shared logic becomes a tenant-scoped override
  instead.
- Nothing goes live without the tenant's admin approving a sandboxed preview
  first.

## The pipeline

```
User request
   -> Orchestrator   (routes, talks to the user)
   -> Context Agent   (reports what exists — read-only)
   -> Planner Agent    (decides what needs to change)
   -> Composer Agent    (sequences it, checks for conflicts)
   -> Compiler Agent     (generates the actual code/migrations/UI)
   -> Validator Agent     (tests it in a sandbox, produces a preview)
   -> back to Orchestrator (user approves -> persisted)
```

Full role descriptions: `docs/agent_prompts/`
Data contracts between every stage: `docs/schemas/`
Example valid payloads: `fixtures/`

**Read `docs/schemas/` before writing any agent code.** Every agent's
output must validate against its schema before being passed downstream —
that's what lets three people build six agents independently and still have
them snap together.

## Team split

| Owner | Components |
|---|---|
| Person A | Orchestrator, Planner, Composer |
| Person B | Context Agent, Compiler Agent |
| Person C | Validator Agent, base software (superseded by `../core-erp`) |

## Repo layout

```
docs/
  master_prompt.md          shared preamble prepended to every agent's prompt
  agent_prompts/            one prompt per agent
  schemas/                  JSON Schema contracts (input/output) per agent
fixtures/                   sample valid payloads for every handoff point
agents/<name>/              each agent's implementation
registries/                 shared platform registries (e.g. component_registry.json)
scripts/validate_schema.py  run this against your agent's output before opening a PR
```

The base ERP app all agents operate on lives at `../core-erp` (real Postgres +
Express + React app), not in this repo — see `../core-erp/README.md` for why.

## Branching model — see `CONTRIBUTING.md`

Short version: `main` (always demoable) <- `dev` (integration) <- one branch
per agent, e.g. `agent/planner`. Nobody changes a schema in `docs/schemas/`
unilaterally — flag it to the other two first.

## Web UI

`webapp/` is a small FastAPI app that visualizes the pipeline live — each
agent lights up as it finishes, and you can click any node to see the exact
JSON it handed to the next agent.

```
.venv\Scripts\Activate.ps1
uvicorn webapp.server:app --reload
```

Then open http://127.0.0.1:8000. The status chips at the top show whether
`GROQ_API_KEY` and the database are reachable before you run anything.

## Getting started

1. `cp .env.example .env` and fill in your API key.s
2. Read `docs/master_prompt.md`, then your agent's file under
   `docs/agent_prompts/`.
3. Look at the matching sample(s) in `fixtures/` to see real input/output.
4. Build against the schema in `docs/schemas/`, not against your own guess
   of the shape.
5. Before opening a PR into `dev`, run:
   `python scripts/validate_schema.py <your_output.json> <schema_name>`
