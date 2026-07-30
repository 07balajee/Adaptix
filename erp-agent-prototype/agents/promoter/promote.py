"""
agents/promoter/promote.py
---------------------------
Applies an approved (Validator overall_result == "pass") changeset to the
LIVE core_erp database. This is the missing link between the pipeline's
sandbox-tested preview and an actual college's running ERP — deterministic,
no LLM involved, mirroring the Compiler's mechanical style.

Usage:
    from agents.promoter.promote import promote_changeset, PromotionRejected

    result = promote_changeset(tenant_id, ordered_changeset, generated_artifacts, validation_report)
"""

from __future__ import annotations

import json

from agents.shared.db import get_conn, list_tables, list_columns
from agents.shared.migrations import apply_migration_artifacts, tenant_schema


class PromotionRejected(Exception):
    """Raised when promotion is attempted on a changeset that hasn't passed validation."""


def _step_details(ordered_changeset: list[dict]) -> dict:
    return {c["step"]: c for c in ordered_changeset if "step" in c}


def _parse_json_code(artifact: dict) -> dict:
    code = artifact.get("code", {})
    return json.loads(code) if isinstance(code, str) else code


def _apply_role_defs(cur, tenant_id: str, artifacts: list[dict]) -> list[dict]:
    applied = []
    for artifact in artifacts:
        if artifact.get("artifact_type") != "role_def":
            continue
        role_def = _parse_json_code(artifact)
        role_name = role_def.get("role")
        if not role_name:
            continue

        cur.execute(
            """
            INSERT INTO roles (tenant_id, name, is_core)
            SELECT %s, %s, false
            WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id = %s AND name = %s)
            RETURNING id
            """,
            (tenant_id, role_name, tenant_id, role_name),
        )
        row = cur.fetchone()
        if row is None:
            cur.execute("SELECT id FROM roles WHERE tenant_id = %s AND name = %s", (tenant_id, role_name))
            row = cur.fetchone()
        role_id = row["id"]

        # role_permissions has no unique constraint, so guard duplicates by
        # hand instead of relying on ON CONFLICT (there's nothing for it to
        # key off of).
        for perm in role_def.get("permissions", []):
            cur.execute(
                """
                INSERT INTO role_permissions (role_id, resource, action, scope)
                SELECT %s, %s, %s, %s
                WHERE NOT EXISTS (
                    SELECT 1 FROM role_permissions
                    WHERE role_id = %s AND resource = %s AND action = %s AND scope = %s
                )
                """,
                (
                    role_id, perm["resource"], perm["action"], perm["scope"],
                    role_id, perm["resource"], perm["action"], perm["scope"],
                ),
            )
        applied.append({"role": role_name, "permissions": role_def.get("permissions", [])})
    return applied


def _apply_override_functions(cur, artifacts: list[dict], tenant_id: str, step_details: dict) -> list[str]:
    """
    Store override_function artifacts in tenant_logic_overrides. Stored only
    — nothing in this codebase executes tenant-authored override code; doing
    that safely is a separate sandboxing decision, not part of this build.
    """
    applied = []
    for artifact in artifacts:
        if artifact.get("artifact_type") != "override_function":
            continue
        detail = step_details.get(artifact.get("step"), {}).get("detail", {})
        function_name = detail.get("target")
        if not function_name:
            continue
        cur.execute(
            """
            INSERT INTO tenant_logic_overrides (tenant_id, function_name, override_code)
            VALUES (%s, %s, %s)
            ON CONFLICT (tenant_id, function_name) DO UPDATE SET override_code = EXCLUDED.override_code
            """,
            (tenant_id, function_name, artifact.get("code", "")),
        )
        applied.append(function_name)
    return applied


def _merge_ui_spec(existing_spec: dict, artifacts: list[dict]) -> dict:
    spec = json.loads(json.dumps(existing_spec)) if existing_spec else {"views": []}
    views_by_name = {v["name"]: v for v in spec.setdefault("views", [])}

    for artifact in artifacts:
        if artifact.get("artifact_type") != "ui_component":
            continue
        component = _parse_json_code(artifact)
        view_name = component.pop("view", None)
        if not view_name:
            continue
        view = views_by_name.get(view_name)
        if view is None:
            view = {"name": view_name, "components": []}
            spec["views"].append(view)
            views_by_name[view_name] = view
        view.setdefault("components", []).append(component)

    return spec


def _bump_version(cur, table: str, json_col: str, tenant_id: str, new_value) -> int:
    cur.execute(
        f"SELECT version FROM {table} WHERE tenant_id = %s ORDER BY version DESC LIMIT 1",
        (tenant_id,),
    )
    row = cur.fetchone()
    next_version = (row["version"] + 1) if row else 1

    cur.execute(
        f"UPDATE {table} SET status = 'superseded' WHERE tenant_id = %s AND status = 'live'",
        (tenant_id,),
    )
    cur.execute(
        f"INSERT INTO {table} (tenant_id, version, {json_col}, status) VALUES (%s, %s, %s::jsonb, 'live')",
        (tenant_id, next_version, json.dumps(new_value)),
    )
    return next_version


def promote_changeset(
    tenant_id: str,
    ordered_changeset: list[dict],
    generated_artifacts: list[dict],
    validation_report: dict,
) -> dict:
    """
    Apply an approved changeset to the live core_erp database.

    Raises PromotionRejected if validation_report.overall_result != "pass"
    (no DB connection is opened in that case). All writes happen in one
    transaction (agents.shared.db.get_conn commits on success / rolls back
    on any exception) — a failure partway through never leaves a
    half-applied customization live.
    """
    if validation_report.get("overall_result") != "pass":
        raise PromotionRejected(
            f"Refusing to promote: validation overall_result is "
            f"{validation_report.get('overall_result')!r}, not 'pass'"
        )

    step_details = _step_details(ordered_changeset)
    schema = tenant_schema(tenant_id)

    with get_conn() as conn:
        apply_migration_artifacts(conn, tenant_id, generated_artifacts)

        with conn.cursor() as cur:
            applied_roles = _apply_role_defs(cur, tenant_id, generated_artifacts)
            applied_overrides = _apply_override_functions(cur, generated_artifacts, tenant_id, step_details)

            cur.execute(
                "SELECT ui_spec FROM tenant_ui_spec_versions WHERE tenant_id = %s ORDER BY version DESC LIMIT 1",
                (tenant_id,),
            )
            row = cur.fetchone()
            existing_ui_spec = row["ui_spec"] if row else {"views": []}
            merged_ui_spec = _merge_ui_spec(existing_ui_spec, generated_artifacts)
            ui_spec_version = _bump_version(cur, "tenant_ui_spec_versions", "ui_spec", tenant_id, merged_ui_spec)

            tables = list_tables(conn, schema=schema)
            schema_spec = {
                "schema": schema,
                "tables": [{"name": t, "columns": list_columns(conn, schema, t)} for t in tables],
            }
            schema_version = _bump_version(
                cur, "tenant_extension_schema_versions", "schema_spec", tenant_id, schema_spec
            )

            cur.execute(
                "INSERT INTO changeset_history (tenant_id, ordered_changeset, overall_result) VALUES (%s, %s::jsonb, 'pass')",
                (tenant_id, json.dumps(ordered_changeset)),
            )
            cur.execute(
                """
                INSERT INTO applied_tenant_schemas (tenant_id, schema_name, is_sandbox)
                VALUES (%s, %s, false)
                ON CONFLICT (tenant_id, schema_name, is_sandbox)
                DO UPDATE SET applied_at = now()
                """,
                (tenant_id, schema),
            )

    return {
        "tenant_id": tenant_id,
        "schema": schema,
        "tables": tables,
        "roles_added": applied_roles,
        "overrides_stored": applied_overrides,
        "ui_spec_version": ui_spec_version,
        "schema_spec_version": schema_version,
    }
