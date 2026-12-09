"""
agents/validator/sandbox.py
----------------------------
Sandbox management for the Validator Agent.

Applies generated SQL migrations to SANDBOX_DATABASE_URL (never to the live DB).
Creates a per-tenant schema in the sandbox (e.g. college_b_ext) and runs
migrations inside it.

Usage:
    from agents.validator.sandbox import apply_migrations, teardown_sandbox

    preview_ref = apply_migrations("college_b", artifacts)
"""

from __future__ import annotations

import re

from agents.shared.db import get_sandbox_conn
from agents.shared.migrations import apply_migration_artifacts, tenant_schema as _tenant_schema


def apply_migrations(tenant_id: str, artifacts: list[dict]) -> str:
    """
    Apply migration artifacts to the sandbox DB.

    Returns a preview reference string (e.g. 'sandbox://college_b/draft').
    """
    schema = _tenant_schema(tenant_id)
    with get_sandbox_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')
            for a in artifacts:
                if a.get("artifact_type") == "migration":
                    code = a.get("code", "")
                    for match in re.finditer(r'CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["\w]+\.)?["\']?(\w+)["\']?', code, re.IGNORECASE):
                        tbl = match.group(1)
                        cur.execute(f'DROP TABLE IF EXISTS "{schema}"."{tbl}" CASCADE')
        apply_migration_artifacts(conn, tenant_id, artifacts)

    return f"sandbox://{tenant_id}/draft"


def teardown_sandbox(tenant_id: str) -> None:
    """Drop the tenant's sandbox extension schema (cleanup after preview)."""
    schema = _tenant_schema(tenant_id)
    with get_sandbox_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')


def list_sandbox_tables(tenant_id: str) -> list[str]:
    """List tables in the sandbox tenant schema."""
    schema = _tenant_schema(tenant_id)
    with get_sandbox_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = %s ORDER BY table_name
                """,
                (schema,)
            )
            return [row["table_name"] for row in cur.fetchall()]
