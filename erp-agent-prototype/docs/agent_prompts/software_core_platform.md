# Base ERP Software — superseded

This build prompt originally asked for a base multi-tenant ERP app to be
scaffolded at `software/core-platform/`. That never happened — instead the
real base app was built at `../core-erp` (Postgres + Express + React) and is
what every agent actually reads and customizes. See `../core-erp/README.md`
("Why this is separate") for the full explanation.

The one artifact from the original plan that is still real and live-loaded
by the agents is the component registry, now at
`../registries/component_registry.json` (loaded by `agents/compiler/agent.py`
and `agents/validator/agent.py`). `../core-erp/backend/db/schema.sql` also
defines a DB-backed `component_registry` table seeded with the same 7
components — the two are not yet reconciled into a single source of truth;
that is a known follow-up, not something either side depends on today.
