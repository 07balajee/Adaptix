# core-platform

The base multi-tenant ERP application every agent operates on.

Build prompt: see docs/agent_prompts.md section 7 in the original spec, or
ask Person A/B for the "Base ERP Software — build prompt" text if it's not
yet copied in here as its own file.

Must implement:
- core schema (students, courses, enrollments, grades, fees, attendance,
  roles) — generic, no tenant-specific fields
- tenant extension mechanism (per-tenant tables/fields)
- UI spec system: tenant screens compiled from a stored JSON spec, not
  hardcoded
- fixed component registry (DataTable, Form, StatCard, ComputedField,
  ApprovalQueue, Chart at minimum)
- sandbox/preview mode, separate from live tenant data
- versioning + approval promotion for both schema and UI spec
