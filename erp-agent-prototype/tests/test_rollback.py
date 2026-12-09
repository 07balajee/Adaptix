"""
tests/test_rollback.py
-----------------------
DB-backed tests for agents/rollback/rollback.py.

Builds a throwaway tenant with a two-version promotion history (so there's
something to roll back to), then asserts rollback_tenant():
  - reverts the live/superseded pointers on both versioned-spec tables
  - removes exactly the role_permissions and tenant_logic_overrides rows
    that promotion added
  - marks the undone changeset_history row so a second rollback call walks
    further back instead of re-processing the same promotion
  - raises RollbackRejected once there's nothing further to roll back to

This suite exists because rollback_tenant() previously crashed with a
Postgres CheckViolation on every call (it tried to set status/overall_result
to a 'rolled_back' value the CHECK constraints didn't allow) — a bug that
went unnoticed because nothing exercised this code path before.
"""

import json
import sys
from pathlib import Path

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_db

TENANT_ID = "_test_rollback_tenant"
ROLE_NAME = "test_rollback_role"
FUNCTION_NAME = "gpa_calc"  # reuse an existing shared core_logic_functions row


def _changeset_steps():
    return [
        {
            "step": 1,
            "type": "permission",
            "depends_on_steps": [],
            "risk_level": "low",
            "detail": {
                "role_name": ROLE_NAME,
                "permissions": [{"resource": "test_table", "action": "verify", "scope": "tenant_wide"}],
            },
        },
        {
            "step": 2,
            "type": "logic_override",
            "depends_on_steps": [],
            "risk_level": "high",
            "detail": {"target": FUNCTION_NAME, "change_description": "test override"},
        },
    ]


@pytest.fixture
def promoted_tenant():
    """Seeds a tenant with a two-version promotion history to roll back."""
    from agents.shared.db import get_conn

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO tenants (id, name) VALUES (%s, %s) ON CONFLICT (id) DO NOTHING",
                (TENANT_ID, "Rollback Test Tenant"),
            )
            cur.execute(
                "INSERT INTO roles (tenant_id, name, is_core) VALUES (%s, %s, false) RETURNING id",
                (TENANT_ID, ROLE_NAME),
            )
            role_id = cur.fetchone()["id"]
            cur.execute(
                "INSERT INTO role_permissions (role_id, resource, action, scope) VALUES (%s, %s, %s, %s)",
                (role_id, "test_table", "verify", "tenant_wide"),
            )
            cur.execute(
                "INSERT INTO tenant_logic_overrides (tenant_id, function_name, override_code) VALUES (%s, %s, %s)",
                (TENANT_ID, FUNCTION_NAME, "-- test override code"),
            )
            for table, json_col in (
                ("tenant_ui_spec_versions", "ui_spec"),
                ("tenant_extension_schema_versions", "schema_spec"),
            ):
                cur.execute(
                    f"INSERT INTO {table} (tenant_id, version, {json_col}, status) VALUES (%s, 1, %s::jsonb, 'superseded')",
                    (TENANT_ID, json.dumps({"seed": "v1"})),
                )
                cur.execute(
                    f"INSERT INTO {table} (tenant_id, version, {json_col}, status) VALUES (%s, 2, %s::jsonb, 'live')",
                    (TENANT_ID, json.dumps({"seed": "v2"})),
                )
            cur.execute(
                "INSERT INTO changeset_history (tenant_id, ordered_changeset, overall_result) VALUES (%s, %s::jsonb, 'pass')",
                (TENANT_ID, json.dumps(_changeset_steps())),
            )

    yield TENANT_ID

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM tenant_logic_overrides WHERE tenant_id = %s", (TENANT_ID,))
            cur.execute(
                "DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE tenant_id = %s)",
                (TENANT_ID,),
            )
            cur.execute("DELETE FROM roles WHERE tenant_id = %s", (TENANT_ID,))
            cur.execute("DELETE FROM changeset_history WHERE tenant_id = %s", (TENANT_ID,))
            cur.execute("DELETE FROM tenant_ui_spec_versions WHERE tenant_id = %s", (TENANT_ID,))
            cur.execute("DELETE FROM tenant_extension_schema_versions WHERE tenant_id = %s", (TENANT_ID,))
            cur.execute("DELETE FROM tenants WHERE id = %s", (TENANT_ID,))


class TestRollback:

    @requires_db
    def test_rollback_does_not_raise_check_violation(self, promoted_tenant):
        """Regression test for the CheckViolation bug: this call must not raise at all."""
        from agents.rollback.rollback import rollback_tenant
        rollback_tenant(promoted_tenant)  # would raise psycopg2.errors.CheckViolation pre-fix

    @requires_db
    def test_rollback_reverts_version_pointers(self, promoted_tenant):
        from agents.rollback.rollback import rollback_tenant
        result = rollback_tenant(promoted_tenant)
        assert result["ui_spec_version"] == {"from_version": 2, "to_version": 1}
        assert result["schema_spec_version"] == {"from_version": 2, "to_version": 1}

    @requires_db
    def test_rollback_removes_added_permission(self, promoted_tenant):
        from agents.rollback.rollback import rollback_tenant
        from agents.shared.db import get_conn

        result = rollback_tenant(promoted_tenant)
        assert result["removed_permissions"] == [
            {"role": ROLE_NAME, "resource": "test_table", "action": "verify", "scope": "tenant_wide"}
        ]

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT rp.id FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
                    WHERE r.tenant_id = %s AND r.name = %s AND rp.resource = 'test_table'
                    """,
                    (promoted_tenant, ROLE_NAME),
                )
                assert cur.fetchone() is None

    @requires_db
    def test_rollback_removes_added_override(self, promoted_tenant):
        from agents.rollback.rollback import rollback_tenant
        from agents.shared.db import get_conn

        result = rollback_tenant(promoted_tenant)
        assert result["removed_overrides"] == [FUNCTION_NAME]

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id FROM tenant_logic_overrides WHERE tenant_id = %s AND function_name = %s",
                    (promoted_tenant, FUNCTION_NAME),
                )
                assert cur.fetchone() is None

    @requires_db
    def test_second_rollback_raises_when_nothing_left(self, promoted_tenant):
        from agents.rollback.rollback import rollback_tenant, RollbackRejected

        rollback_tenant(promoted_tenant)  # consumes the only prior version
        with pytest.raises(RollbackRejected):
            rollback_tenant(promoted_tenant)

    @requires_db
    def test_rollback_unknown_tenant_raises(self):
        from agents.rollback.rollback import rollback_tenant, RollbackRejected
        with pytest.raises(RollbackRejected):
            rollback_tenant("_tenant_that_has_never_been_promoted")
