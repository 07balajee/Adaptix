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
regressions): this flips the `status` pointer on tenant_ui_spec_versions
and tenant_extension_schema_versions rows that already exist, and removes
the role_permissions / tenant_logic_overrides rows the promotion being
rolled back added (both are safe, non-destructive deletes — no data loss
risk, unlike dropping a table). It does NOT undo the actual DDL a
"migration" artifact ran against a tenant's <tenant>_ext schema — no
down-migration SQL is generated anywhere in this codebase, so there is
nothing to replay, and a table that already has real rows in it can't be
safely auto-dropped. Reverting actual table/column DDL requires a human to
write and run the inverse SQL by hand.

One further limitation on the override cleanup: tenant_logic_overrides
stores exactly one row per (tenant, function) — there is no version
history for override code itself. If this promotion overwrote an OLDER
override for the same function (rather than creating a new one), rolling
back deletes it outright rather than restoring the prior override_code,
since that prior code was never retained anywhere.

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


def _find_changeset_to_undo(cur, tenant_id: str) -> dict | None:
    """
    The most recent successfully-promoted changeset for this tenant that
    hasn't already been rolled back. Marking it 'rolled_back' here (instead
    of just reading it) is what makes repeated rollback calls walk further
    back through history each time, rather than re-processing the same
    promotion's permissions/overrides on every call.
    """
    cur.execute(
        """
        SELECT id, ordered_changeset FROM changeset_history
        WHERE tenant_id = %s AND overall_result = 'pass'
        ORDER BY created_at DESC LIMIT 1
        """,
        (tenant_id,),
    )
    row = cur.fetchone()
    if row is None:
        return None
    cur.execute(
        "UPDATE changeset_history SET overall_result = 'rolled_back' WHERE id = %s",
        (row["id"],),
    )
    steps = row["ordered_changeset"]
    return json.loads(steps) if isinstance(steps, str) else steps


def _undo_permissions_and_overrides(cur, tenant_id: str, steps: list[dict]) -> dict:
    """Remove exactly the role_permissions/tenant_logic_overrides rows this
    changeset's steps added — safe, non-destructive deletes (see module
    docstring for what this can't do: table/column DDL, or restoring an
    override that existed before this promotion overwrote it)."""
    removed_permissions = []
    removed_overrides = []

    for step in steps:
        detail = step.get("detail", {})
        if step.get("type") == "permission":
            role_name = detail.get("role_name") or detail.get("role")
            for perm in detail.get("permissions", []):
                cur.execute(
                    """
                    DELETE FROM role_permissions rp USING roles r
                    WHERE rp.role_id = r.id AND r.tenant_id = %s AND r.name = %s
                      AND rp.resource = %s AND rp.action = %s AND rp.scope = %s
                    """,
                    (tenant_id, role_name, perm.get("resource"), perm.get("action"), perm.get("scope")),
                )
                if cur.rowcount:
                    removed_permissions.append({"role": role_name, **perm})
        elif step.get("type") == "logic_override":
            function_name = detail.get("target")
            if function_name:
                cur.execute(
                    "DELETE FROM tenant_logic_overrides WHERE tenant_id = %s AND function_name = %s",
                    (tenant_id, function_name),
                )
                if cur.rowcount:
                    removed_overrides.append(function_name)

    return {"removed_permissions": removed_permissions, "removed_overrides": removed_overrides}


def rollback_tenant(tenant_id: str) -> dict:
    """
    Roll a tenant's live UI spec and schema spec back to the version
    immediately before the current one, and remove the role_permissions /
    tenant_logic_overrides rows that promotion added.

    Raises RollbackRejected if either versioned table has no 'live' row, or
    no prior 'superseded' row to restore (i.e. this tenant has never been
    promoted, or is already on its first version).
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

            steps = _find_changeset_to_undo(cur, tenant_id)
            undone = _undo_permissions_and_overrides(cur, tenant_id, steps) if steps else {
                "removed_permissions": [], "removed_overrides": [],
            }

    return {
        "tenant_id": tenant_id,
        **results,
        **undone,
        "note": (
            "UI spec and schema-spec pointers were reverted, and the roles/"
            "overrides that promotion added were removed. Table/column DDL "
            "from the migration was left in place — see this module's "
            "docstring for why, and undo that manually if needed."
        ),
    }
