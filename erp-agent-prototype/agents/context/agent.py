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

from agents.shared.core_tables import CORE_TABLE_NAMES
from agents.shared.db import get_conn
from agents.shared.schema_validator import assert_valid
from agents.context.scoping import scope_report


# ---------------------------------------------------------------------------
# Field type mapping: Postgres data_type → schema FieldDef type
# ---------------------------------------------------------------------------
_PG_TYPE_MAP = {
    "uuid":                        "uuid_ref",
    "text":                        "text",
    "character varying":           "string",
    "varchar":                     "string",
    "char":                        "string",
    "character":                   "string",
    "integer":                     "int",
    "int":                         "int",
    "int4":                        "int",
    "int8":                        "int",
    "int2":                        "int",
    "bigint":                      "int",
    "smallint":                    "int",
    "serial":                      "int",
    "bigserial":                   "int",
    "double precision":            "float",
    "float":                       "float",
    "float4":                      "float",
    "float8":                      "float",
    "real":                        "float",
    "numeric":                     "float",
    "decimal":                     "float",
    "boolean":                     "boolean",
    "bool":                        "boolean",
    "date":                        "date",
    "timestamp with time zone":    "timestamp",
    "timestamp without time zone": "timestamp",
    "timestamptz":                 "timestamp",
    "timestamp":                   "timestamp",
    "time":                        "string",
    "time with time zone":         "string",
    "time without time zone":      "string",
    "json":                        "json",
    "jsonb":                       "json",
    "bytea":                       "string",
    "user-defined":                "string",
}

# core-erp's real application tables (erp-agent-prototype now reads and
# customizes the actual running core-erp Postgres database, not a
# standalone fixture schema) — see agents/shared/core_tables.py, shared
# with the Validator so the two can't drift apart.
_CORE_TABLES = CORE_TABLE_NAMES


def _pg_type(pg: str) -> str:
    return _PG_TYPE_MAP.get(str(pg or "").strip().lower(), "string")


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


def _tenant_field_def(column: dict) -> dict:
    """
    Normalize one stored column entry into the same FieldDef shape
    _get_fields() produces for core tables — agents/promoter/promote.py
    stores raw information_schema.columns rows (column_name/data_type/
    is_nullable) in schema_spec, not the FieldDef shape (name/type/
    nullable) the rest of the pipeline expects, so this has to translate
    between the two rather than pass the stored dict through as-is.
    """
    if "column_name" in column or "data_type" in column:
        return {
            "name": column.get("column_name"),
            "type": _pg_type(column.get("data_type", "")),
            "nullable": column.get("is_nullable") == "YES",
        }
    return column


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
        try:
            spec = json.loads(spec)
        except Exception:
            spec = {}

    # promote.py stores schema_spec as {"schema": "<tenant>_ext", "tables":
    # [{"name": ..., "columns": [...]}]} — a dict wrapping the table list,
    # not the table list itself. Unwrapping it here (rather than changing
    # what promote.py writes) keeps this the one place that has to know
    # about that storage format.
    raw_tables = spec.get("tables", []) if isinstance(spec, dict) else (spec or [])
    if not isinstance(raw_tables, list):
        raw_tables = []

    tables = [
        {
            "name": t.get("name") or t.get("table_name", "unnamed_table"),
            "scope": "tenant_extension",
            "fields": [
                _tenant_field_def(c)
                for c in t.get("columns", t.get("fields", []))
                if isinstance(c, dict)
            ],
        }
        for t in raw_tables
        if isinstance(t, dict) and (t.get("name") or t.get("table_name"))
    ]

    return {"tables": tables, "fields_added_to_core_tables": []}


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
        try:
            spec = json.loads(spec)
        except Exception:
            spec = {"views": []}

    if not isinstance(spec, dict):
        spec = {"views": []}

    views = spec.setdefault("views", [])
    if not isinstance(views, list):
        spec["views"] = []
        views = spec["views"]

    for v in views:
        if isinstance(v, dict):
            v.setdefault("name", "main")
            comps = v.setdefault("components", [])
            if not isinstance(comps, list):
                v["components"] = []
                comps = v["components"]
            view_name = v.get("name", "main")
            for c in comps:
                if isinstance(c, dict):
                    c.setdefault("view", view_name)
                    c.setdefault("bindings", [])
                    c.setdefault("component_type", "DataTable")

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


def run(tenant_id: str, request_type: str, raw_request: str = "") -> dict:
    """
    Main entry point for the Context Agent.
    Returns a validated context_report dict.

    raw_request, when given, scopes the report down to the neighborhood of
    tables/roles the request actually touches (see agents/context/scoping.py)
    instead of the tenant's full accumulated schema — this is what keeps the
    Planner's input payload from outgrowing the LLM provider's per-request
    token limit as a tenant's extension schema grows over time. Omitting it
    (or passing "") returns the full, unscoped report, e.g. for callers doing
    introspection rather than feeding a Planner run.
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

    if raw_request:
        report = scope_report(report, raw_request)

    assert_valid(report, "context")
    return report
