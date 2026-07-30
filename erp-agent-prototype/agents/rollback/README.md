# rollback agent

Implementation lives here.

Deterministic, no LLM — the inverse of `agents/promoter/promote.py`.
Standalone / on-demand: not part of the Orchestrator's LangGraph pipeline,
called directly by a human after a promotion needs to be undone.

- Entry point: `rollback_tenant(tenant_id)` in `rollback.py`
- Reverts `tenant_ui_spec_versions` and `tenant_extension_schema_versions`
  to the previously-live version; records the action in `changeset_history`
  with `overall_result = 'rolled_back'`.
- Raises `RollbackRejected` if there is no prior version to restore.
- Does NOT undo table/column DDL applied by a "migration" artifact (no
  down-migration SQL exists anywhere in this codebase to replay) and does
  NOT remove roles/logic-overrides added by the promotion being rolled
  back — see the module docstring for why that's an explicit non-goal
  rather than an oversight.
