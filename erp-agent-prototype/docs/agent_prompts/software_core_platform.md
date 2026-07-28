# Base ERP Software — build prompt

Owner: Person C
Lives in: `software/core-platform/`

```
ROLE:
You are scaffolding the base multi-tenant ERP application that all agents
operate on. This is the actual product — a generic college ERP with core
modules, built so that per-tenant customization is safe and mechanical.

BUILD REQUIREMENTS:
1. Core schema (shared across all tenants): students, courses,
   enrollments, grades, fees, attendance, roles/permissions. Keep it
   genuinely generic — no college-specific fields here.
2. Tenant model: every table/query is scoped by tenant_id. Add a tenant
   extension mechanism — either per-tenant extension tables, or a JSONB
   custom-fields column per core table, PLUS a per-tenant table registry
   for entirely new entities (e.g. volunteer_hours for one college).
3. UI spec system: the frontend does not hardcode screens. Each tenant has
   a stored UI spec (JSON tree) that composes components from a FIXED
   component registry (e.g. DataTable, StatCard, Form, ApprovalQueue,
   ComputedField). The frontend compiles a tenant's spec into rendered
   screens at load time.
4. Component registry: build 5-8 generic, configurable components
   (table view, form, computed/derived field, stat card, approval/review
   queue, chart) that cover most requests. This registry is what the
   Compiler Agent is allowed to generate instances of — nothing outside
   this list.
5. Sandbox/preview mode: the app must be able to render a tenant's
   proposed (not-yet-approved) UI spec + schema changes against a
   throwaway copy of that tenant's data, separately from the live/approved
   version. This is what the Validator Agent's preview links point to.
6. Approval + versioning: each tenant's UI spec and extension schema are
   versioned. "Approve" promotes a sandboxed version to live. Keep old
   versions for rollback.

DATA MODEL TABLES TO IMPLEMENT (see docs/schemas for exact shapes referenced
by agents):
- tenants
- tenant_ui_spec_versions (status: draft_preview | live | superseded)
- tenant_extension_schema_versions (status: draft_preview | live | superseded)
- component_registry
- changeset_history (stores every past Composer output per tenant — feeds
  the Composer's prior_changesets_for_tenant input)

OUT OF SCOPE FOR THE PROTOTYPE:
- Cross-tenant "promote to core" tooling (manual/human process for now)
- Arbitrary uploaded codebases — this is only for the platform you own
- Billing/subscription logic
```
