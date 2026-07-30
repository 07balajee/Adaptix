"""
agents/rollback/rollback.py
----------------------------
Reverts a tenant's live UI spec and schema-spec pointers to the version that
was live immediately before the current one. Deterministic, no LLM — this is
the inverse operation to the Promoter (agents/promoter/promote.py) and
mirrors its mechanical style: on-demand, invoked by a human when a promoted
change needs to be undone.

Standalone / on-demand: not wired into the Orchestrator's sequential graph.
It is only ever called explicitly, after promotion, never as part of a
normal pipeline run.

Scope note (read before relying on this for anything beyond UI/behavior
regressions): this only flips the `status` pointer on
tenant_ui_spec_versions and tenant_extension_schema_versions rows that
already exist — it does not undo the actual DDL a "migration" artifact ran
against a tenant's <tenant>_ext schema (no down-migration SQL is generated
anywhere in this codebase, so there is nothing to replay), and it does not
delete role_permissions or tenant_logic_overrides rows added by the
promotion being rolled back (those are additive and harmless to leave in
place). Reverting actual table/column DDL requires a human to write and run
the inverse SQL by hand.

Usage:
    from agents.rollback.rollback import rollback_tenant, RollbackRejected

    report = rollback_tenant(tenant_id="college_b")
"""

from __future__ import annotations

import json

from agents.shared.db import get_conn

_VERSIONED_TABLES = {
    "ui_spec_version":     ("tenant_ui_spec_versions", "ui_spec"),
    "schema_spec_version": ("tenant_extension_schema_versions", "schema_spec"),
}


class RollbackRejected(Exception):
    """Raised when there is no prior version to roll back to for this tenant."""


def _rollback_one(cur, tenant_id: str, table: str, json_col: str) -> dict | None:
    cur.execute(
        f"SELECT id, version FROM {table} WHERE tenant_id = %s AND status = 'live'",
        (tenant_id,),
    )
    live = cur.fetchone()
    if live is None:
        return None

    cur.execute(
        f"""
        SELECT id, version FROM {table}
        WHERE tenant_id = %s AND status = 'superseded' AND version < %s
        ORDER BY version DESC LIMIT 1
        """,
        (tenant_id, live["version"]),
    )
    prior = cur.fetchone()
    if prior is None:
        return None

    cur.execute(f"UPDATE {table} SET status = 'rolled_back' WHERE id = %s", (live["id"],))
    cur.execute(f"UPDATE {table} SET status = 'live' WHERE id = %s", (prior["id"],))

    return {"from_version": live["version"], "to_version": prior["version"]}


def rollback_tenant(tenant_id: str) -> dict:
    """
    Roll a tenant's live UI spec and schema spec back to the version
    immediately before the current one.

    Raises RollbackRejected if either table has no 'live' row, or no prior
    'superseded' row to restore (i.e. this tenant has never been promoted,
    or is already on its first version).
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            results = {}
            for key, (table, json_col) in _VERSIONED_TABLES.items():
                outcome = _rollback_one(cur, tenant_id, table, json_col)
                if outcome is None:
                    raise RollbackRejected(
                        f"No prior version to roll back to for tenant "
                        f"'{tenant_id}' in {table}. Either nothing has been "
                        f"promoted yet, or this is already the first version."
                    )
                results[key] = outcome

            cur.execute(
                "INSERT INTO changeset_history (tenant_id, ordered_changeset, overall_result) "
                "VALUES (%s, %s::jsonb, 'rolled_back')",
                (tenant_id, json.dumps({"action": "rollback", **results})),
            )

    return {
        "tenant_id": tenant_id,
        **results,
        "note": (
            "UI spec and schema-spec pointers were reverted. Table/column DDL "
            "and any roles or logic overrides added by the rolled-back "
            "promotion were left in place — undo those manually if needed."
        ),
    }
