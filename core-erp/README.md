# Core ERP

The common base ERP application every college or company starts from —
plain student/faculty accounts, one shared schema, six standard modules,
nothing tenant-specific baked in. **This is the real, live database the
Adaptix AI Forward Deployed Engineer (`../erp-agent-prototype`) reads and
customizes** — not a mock. Agents never edit the core tables; every
customization is generated as a migration and applied inside a separate
Postgres schema named `<tenant_id>_ext`, so one tenant's changes can never
touch another tenant's data or the core schema.

Stack: **Postgres + Express + React** (PERN — Mongo was swapped for
Postgres so this shares a database engine with the agent prototype).
Everything runs locally; no cloud services required.

## Multi-tenancy

Four tenants are seeded, each fully isolated (own users, own data, own
future customizations):

| Tenant ID | Name |
|---|---|
| `college_a` | Northbridge Institute of Technology |
| `college_b` | College B |
| `college_c` | Silverlake Business College |
| `college_d` | Vantage Corporate Academy |

Isolation is enforced two ways:
- **Core data** — every table carries a `tenant_id` column; every backend
  query filters by the logged-in user's tenant (from their JWT). A user from
  one tenant cannot log into another, and every query is tenant-scoped —
  verified directly against the API, not just assumed.
- **Customizations** — the agent pipeline never adds columns/tables to the
  shared core tables. Each tenant's additions live in their own Postgres
  schema (`college_a_ext`, `college_b_ext`, ...), created on demand. A
  migration for `college_a` cannot even reference `college_b`'s schema — the
  Validator agent checks for this — and physically can't affect it either
  way, since Postgres schemas are separate namespaces.

The agent pipeline also runs everything in a **sandbox first**
(`core_erp_sandbox`, a full clone of this database) before anything is
promoted to live. Nothing goes live without that review step.

## Modules

| Module | Submodules |
|---|---|
| Student Records | My Profile · Student Directory (faculty) |
| Academics | Course Catalog · My Enrollments / My Courses |
| Attendance | My Attendance · Mark Attendance (faculty) |
| Examinations | Exam Schedule · Grades & Results |
| Fees & Finance | My Invoices · Fees Overview (faculty) |
| Library | Book Catalog · My Books / Issue & Returns (faculty) |

Two roles only: **student** and **faculty**. Faculty additionally get the
directory/roster/grading/overview/circulation views; students get their
own data plus self-service actions (pay a fee, view results).

## First-time setup

Requires Node 18+ and a local Postgres server (this machine already has
Postgres 18 running with `core_erp` and `core_erp_sandbox` created).

```powershell
# Backend
cd backend
npm install
npm run db:init    # applies db/schema.sql (idempotent)
npm run db:seed    # loads all 4 tenants — safe to re-run (skips if already seeded)
npm start          # http://127.0.0.1:4000

# Frontend (separate terminal)
cd frontend
npm install
npm run dev         # http://127.0.0.1:5173
```

To reseed from scratch: drop and recreate the `core_erp` database, then run
`db:init` + `db:seed` again. To refresh the sandbox clone after a schema
change:
```
pg_dump -U erp_app -h 127.0.0.1 -d core_erp | psql -U erp_app -h 127.0.0.1 -d core_erp_sandbox
```

## Tests

`backend/tests/` covers auth (login, JWT claims, `requireAuth`/`requireRole`)
and tenant isolation across `students`, `fees`, and `library` — including a
regression test for a fixed bug where a faculty member could issue a book to
another tenant's student. Tests run against a dedicated `core_erp_test`
database (never the real `core_erp`/`core_erp_sandbox`), created once with:

```powershell
psql -U postgres -h 127.0.0.1 -c "CREATE DATABASE core_erp_test OWNER erp_app"
```

Then, from `backend/`:

```powershell
npm test    # applies schema.sql to core_erp_test, then runs node's test runner
```

## Demo accounts

All demo accounts share the password `password123`. The login page has a
tenant dropdown plus a Student/Faculty toggle that fills in a working demo
account for whichever tenant you pick.

| Tenant | Faculty | Students |
|---|---|---|
| college_a | `priya.rao@college-a.edu` | `riya.kapoor@college-a.edu` (+4 more) |
| college_b | `dr.sharma@core-erp.edu` | `alice@core-erp.edu` (+4 more) |
| college_c | `meera.nair@college-c.edu` | `tanvi.shah@college-c.edu` (+4 more) |
| college_d | `sunita.rao@vantage-corp.edu` | `neha.bhatt@vantage-corp.edu` (+4 more) |

## Why this is separate from `erp-agent-prototype`

`erp-agent-prototype/software/core-platform` was originally planned to hold
the same concept, as a placeholder owned by a teammate on that project's
branching model. It was never built out and has since been removed — this
app lives at the Adaptix root instead so it doesn't collide with that repo
layout or its tests. The one artifact from that plan that's still real and
in active use, `component_registry.json`, now lives at
`erp-agent-prototype/registries/component_registry.json`.
`erp-agent-prototype/.env` points `DATABASE_URL` and `SANDBOX_DATABASE_URL`
directly at `core_erp` / `core_erp_sandbox` — the two projects share one
real database, not just a compatible shape.
