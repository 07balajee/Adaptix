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


def _tenant_schema(tenant_id: str) -> str:
    """Return the extension schema name for a tenant."""
    return f"{tenant_id}_ext"


def apply_migrations(tenant_id: str, artifacts: list[dict]) -> str:
    """
    Apply migration artifacts to the sandbox DB.

    Returns a preview reference string (e.g. 'sandbox://college_b/draft').
    """
    schema = _tenant_schema(tenant_id)
    migration_artifacts = [
        a for a in artifacts if a.get("artifact_type") == "migration"
    ]

    with get_sandbox_conn() as conn:
        with conn.cursor() as cur:
            # Create tenant extension schema if not exists
            cur.execute(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')

            for artifact in migration_artifacts:
                sql = artifact.get("code", "")
                if sql.strip():
                    try:
                        cur.execute(sql)
                    except Exception as e:
                        # Roll back this statement but continue (sandbox is throwaway)
                        conn.rollback()
                        raise RuntimeError(
                            f"Migration failed for step {artifact.get('step')}: {e}"
                        ) from e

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
