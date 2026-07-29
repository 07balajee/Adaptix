"""
agents/context/agent.py
-----------------------
Context Agent — read-only source of truth.

Introspects the live database and returns a structured context_report
matching docs/schemas/context.schema.json.

No LLM call needed: this agent queries the DB directly.

Usage:
    from agents.context.agent import run

    report = run(tenant_id="college_b", request_type="new_module")
"""

from __future__ import annotations

import json
from typing import Any

from agents.shared.db import get_conn
from agents.shared.schema_validator import assert_valid


# ---------------------------------------------------------------------------
# Field type mapping: Postgres data_type → schema FieldDef type
# ---------------------------------------------------------------------------
_PG_TYPE_MAP = {
    "uuid":                  "uuid_ref",
    "text":                  "text",
    "character varying":     "string",
    "varchar":               "string",
    "integer":               "int",
    "bigint":                "int",
    "smallint":              "int",
    "double precision":      "float",
    "real":                  "float",
    "numeric":               "float",
    "boolean":               "boolean",
    "date":                  "date",
    "timestamp with time zone":    "timestamp",
    "timestamp without time zone": "timestamp",
}

_CORE_TABLES = {
    # core-erp's real application tables (erp-agent-prototype now reads and
    # customizes the actual running core-erp Postgres database, not a
    # standalone fixture schema)
    "users", "students", "faculty", "courses", "enrollments", "attendance",
    "exams", "exam_results", "fee_invoices", "library_books", "library_issues",
    # agent-facing registries — never customized themselves, but excluded
    # from "core_schema.tables" reporting since they aren't app data tables
}


def _pg_type(pg: str) -> str:
    return _PG_TYPE_MAP.get(pg, "string")


def _get_core_schema(conn) -> dict:
    """Query core tables and their columns."""
    tables = []
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = ANY(%s)
            ORDER BY table_name
            """,
            (list(_CORE_TABLES),)
        )
        core_table_names = [row["table_name"] for row in cur.fetchall()]

    for tname in core_table_names:
        fields = _get_fields(conn, "public", tname)
        tables.append({"name": tname, "scope": "core", "fields": fields})

    return {"tables": tables}


def _get_fields(conn, schema: str, table: str) -> list[dict]:
    """Return FieldDef list for a given table."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT column_name, data_type, is_nullable
            FROM information_schema.columns
            WHERE table_schema = %s AND table_name = %s
            ORDER BY ordinal_position
            """,
            (schema, table)
        )
        rows = cur.fetchall()

    fields = []
    for row in rows:
        fd: dict[str, Any] = {
            "name": row["column_name"],
            "type": _pg_type(row["data_type"]),
            "nullable": row["is_nullable"] == "YES",
        }
        fields.append(fd)
    return fields


def _get_tenant_extensions(conn, tenant_id: str) -> dict:
    """Get the live tenant extension schema spec."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT schema_spec FROM tenant_extension_schema_versions
            WHERE tenant_id = %s AND status = 'live'
            ORDER BY version DESC LIMIT 1
            """,
            (tenant_id,)
        )
        row = cur.fetchone()

    if not row:
        return {"tables": [], "fields_added_to_core_tables": []}

    spec = row["schema_spec"]
    if isinstance(spec, str):
        spec = json.loads(spec)

    return {"tables": spec, "fields_added_to_core_tables": []}


def _get_tenant_ui_spec(conn, tenant_id: str) -> dict:
    """Get the live tenant UI spec."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT ui_spec FROM tenant_ui_spec_versions
            WHERE tenant_id = %s AND status = 'live'
            ORDER BY version DESC LIMIT 1
            """,
            (tenant_id,)
        )
        row = cur.fetchone()

    if not row:
        return {"views": []}

    spec = row["ui_spec"]
    if isinstance(spec, str):
        spec = json.loads(spec)
    return spec


def _get_existing_roles(conn, tenant_id: str) -> list[dict]:
    """Get all roles for this tenant with their permissions."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, name FROM roles WHERE tenant_id = %s",
            (tenant_id,)
        )
        roles = cur.fetchall()

    result = []
    for role in roles:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT resource, action, scope
                FROM role_permissions WHERE role_id = %s
                """,
                (role["id"],)
            )
            perms = [dict(p) for p in cur.fetchall()]
        result.append({
            "name": role["name"],
            "permissions": perms,
            "is_new": False
        })
    return result


def _get_core_logic_functions(conn, tenant_id: str) -> list[dict]:
    """List core logic functions and whether this tenant has overridden them."""
    with conn.cursor() as cur:
        cur.execute("SELECT name FROM core_logic_functions WHERE is_shared = true")
        functions = cur.fetchall()

    result = []
    for fn in functions:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT 1 FROM tenant_logic_overrides
                WHERE tenant_id = %s AND function_name = %s
                """,
                (tenant_id, fn["name"])
            )
            override_exists = cur.fetchone() is not None

        result.append({
            "name": fn["name"],
            "shared": True,
            "tenant_override_exists": override_exists,
        })
    return result


def _infer_not_found(
    tenant_extensions: dict,
    existing_roles: list[dict],
    request_type: str,
) -> list[str]:
    """
    Report structural gaps the Planner needs to know about before deciding
    what to build — driven by what's actually in this tenant's live schema,
    not a hardcoded example. Every tenant starts on the unmodified core
    schema, so a fresh tenant reports having no extensions yet; anything
    else surfaces as extension tables/roles accumulate.
    """
    not_found = []
    if not tenant_extensions.get("tables"):
        not_found.append(
            "no tenant-specific tables exist yet - this tenant is still "
            "running the unmodified core schema"
        )
    if not tenant_extensions.get("fields_added_to_core_tables"):
        not_found.append("no fields have been added to core tables for this tenant yet")
    return not_found


def run(tenant_id: str, request_type: str) -> dict:
    """
    Main entry point for the Context Agent.
    Returns a validated context_report dict.
    """
    with get_conn() as conn:
        core_schema      = _get_core_schema(conn)
        tenant_ext       = _get_tenant_extensions(conn, tenant_id)
        tenant_ui        = _get_tenant_ui_spec(conn, tenant_id)
        existing_roles   = _get_existing_roles(conn, tenant_id)
        core_logic_fns   = _get_core_logic_functions(conn, tenant_id)

    not_found = _infer_not_found(tenant_ext, existing_roles, request_type)

    report = {
        "tenant_id":            tenant_id,
        "core_schema":          core_schema,
        "tenant_extensions":    tenant_ext,
        "tenant_ui_spec":       tenant_ui,
        "existing_roles":       existing_roles,
        "core_logic_functions": core_logic_fns,
        "not_found":            not_found,
    }

    assert_valid(report, "context")
    return report
