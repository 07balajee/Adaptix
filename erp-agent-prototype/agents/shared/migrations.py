"""
agents/shared/migrations.py
----------------------------
Shared "run migration artifacts inside a tenant's extension schema" logic,
used by both the Validator's sandbox (agents/validator/sandbox.py, against
SANDBOX_DATABASE_URL) and the Promoter (agents/promoter/promote.py, against
the live DATABASE_URL). Kept in one place so sandbox testing and live
promotion can never silently drift apart.
"""

from __future__ import annotations


import re

def tenant_schema(tenant_id: str) -> str:
    """Return the extension schema name for a tenant."""
    return f"{tenant_id}_ext"


def apply_migration_artifacts(conn, tenant_id: str, artifacts: list[dict]) -> None:
    """
    Create the tenant's extension schema (if missing) and run every
    artifact_type == "migration" artifact's SQL inside it, in step order.

    Raises on the first failing statement — callers own transaction
    semantics (commit/rollback) via their own connection context manager.
    """
    schema = tenant_schema(tenant_id)
    migration_artifacts = sorted(
        (a for a in artifacts if a.get("artifact_type") == "migration"),
        key=lambda a: a.get("step", 0),
    )

    with conn.cursor() as cur:
        cur.execute(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')
        for artifact in migration_artifacts:
            sql = artifact.get("code", "")
            # Check if there is actual executable SQL after stripping comments,
            # semicolons, and whitespace
            cleaned_sql = re.sub(r'--.*?$', '', sql, flags=re.MULTILINE)
            cleaned_sql = re.sub(r'/\*.*?\*/', '', cleaned_sql, flags=re.DOTALL)
            if cleaned_sql.strip('; \t\n\r'):
                try:
                    cur.execute(sql)
                except Exception as e:
                    raise RuntimeError(
                        f"Migration failed for step {artifact.get('step')}: {e}"
                    ) from e
