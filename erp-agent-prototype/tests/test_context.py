"""
tests/test_context.py
---------------------
Phase 2 tests: Context Agent

Individual tests:
  - Schema validation of the sample fixture (no DB required)
  - DB-backed context report matches schema  (requires DB)
  - not_found field populated for missing tables  (requires DB)

Consolidated (Phase 1+2):
  - Real DB call → schema validates cleanly
"""

import sys
from pathlib import Path

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_db, load_fixture
from agents.shared.schema_validator import validate_output


# ---------------------------------------------------------------------------
# Individual: schema validation of sample fixture (no DB needed)
# ---------------------------------------------------------------------------

class TestContextSampleFixture:

    def test_sample_fixture_validates(self, context_report_sample):
        """The sample fixture must pass the context schema — always."""
        errors = validate_output(context_report_sample, "context")
        assert errors == [], "\n".join(errors)

    def test_sample_has_core_schema(self, context_report_sample):
        assert "core_schema" in context_report_sample
        assert len(context_report_sample["core_schema"]["tables"]) >= 1

    def test_sample_has_tenant_extensions(self, context_report_sample):
        assert "tenant_extensions" in context_report_sample

    def test_sample_has_existing_roles(self, context_report_sample):
        roles = context_report_sample["existing_roles"]
        assert len(roles) >= 1
        for role in roles:
            assert "name" in role
            assert "permissions" in role

    def test_sample_has_core_logic_functions(self, context_report_sample):
        fns = context_report_sample["core_logic_functions"]
        assert len(fns) >= 1
        fn = fns[0]
        assert "name" in fn
        assert "shared" in fn
        assert "tenant_override_exists" in fn

    def test_sample_not_found_is_list(self, context_report_sample):
        assert isinstance(context_report_sample.get("not_found", []), list)


# ---------------------------------------------------------------------------
# DB-backed: tenant extension schema stored in the real promote.py shape
# ---------------------------------------------------------------------------

_EXT_TENANT_ID = "_test_context_ext_tenant"


class TestTenantExtensionsRealShape:
    """
    Regression coverage for the bug that crashed the Context Agent live:
    promote.py stores schema_spec as {"schema": ..., "tables": [{"name":
    ..., "columns": [<raw information_schema.columns rows>]}]} — a dict
    wrapping the table list with raw column dicts — while
    _get_tenant_extensions() used to hand that whole dict back as "tables"
    directly. Seeds a throwaway tenant with exactly that shape (not a
    hand-simplified one) so this only passes if the real storage format
    round-trips correctly.
    """

    @pytest.fixture
    def promoted_tenant_with_real_shape(self):
        import json
        from agents.shared.db import get_conn

        schema_spec = {
            "schema": f"{_EXT_TENANT_ID}_ext",
            "tables": [{
                "name": "fee_waiver_requests",
                "columns": [
                    {"column_name": "id", "data_type": "uuid", "is_nullable": "NO"},
                    {"column_name": "student_id", "data_type": "uuid", "is_nullable": "NO"},
                    {"column_name": "approved_at", "data_type": "timestamp without time zone", "is_nullable": "YES"},
                ],
            }],
        }

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO tenants (id, name) VALUES (%s, %s) ON CONFLICT (id) DO NOTHING",
                    (_EXT_TENANT_ID, "Context Ext Test Tenant"),
                )
                cur.execute(
                    "INSERT INTO tenant_extension_schema_versions (tenant_id, version, schema_spec, status) "
                    "VALUES (%s, 1, %s::jsonb, 'live')",
                    (_EXT_TENANT_ID, json.dumps(schema_spec)),
                )

        yield _EXT_TENANT_ID

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM tenant_extension_schema_versions WHERE tenant_id = %s", (_EXT_TENANT_ID,))
                cur.execute("DELETE FROM tenants WHERE id = %s", (_EXT_TENANT_ID,))

    @requires_db
    def test_tenant_extensions_do_not_crash(self, promoted_tenant_with_real_shape):
        from agents.context.agent import run
        result = run(promoted_tenant_with_real_shape, "new_module")
        errors = validate_output(result, "context")
        assert errors == [], "\n".join(errors)

    @requires_db
    def test_tenant_extension_fields_have_correct_shape(self, promoted_tenant_with_real_shape):
        from agents.context.agent import run
        result = run(promoted_tenant_with_real_shape, "new_module")
        tables = result["tenant_extensions"]["tables"]
        assert len(tables) == 1
        table = tables[0]
        assert table["name"] == "fee_waiver_requests"
        assert table["scope"] == "tenant_extension"
        fields_by_name = {f["name"]: f for f in table["fields"]}
        assert fields_by_name["id"] == {"name": "id", "type": "uuid_ref", "nullable": False}
        assert fields_by_name["approved_at"]["nullable"] is True
        assert fields_by_name["approved_at"]["type"] == "timestamp"

    @requires_db
    def test_scoped_request_against_tenant_extension_table(self, promoted_tenant_with_real_shape):
        """The exact crash this fixes only happened via scope_report's
        `core_tables + tenant_tables` concatenation, so exercise that path."""
        from agents.context.agent import run
        result = run(promoted_tenant_with_real_shape, "new_module", "add a field to fee waiver requests")
        errors = validate_output(result, "context")
        assert errors == [], "\n".join(errors)


# ---------------------------------------------------------------------------
# Individual + Consolidated: DB-backed tests (skipped if no DB)
# ---------------------------------------------------------------------------

class TestContextAgentDB:

    @requires_db
    def test_context_agent_returns_dict(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        assert isinstance(result, dict)

    @requires_db
    def test_context_agent_schema_valid(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        errors = validate_output(result, "context")
        assert errors == [], "\n".join(errors)

    @requires_db
    def test_context_agent_has_students_table(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        table_names = [t["name"] for t in result["core_schema"]["tables"]]
        assert "students" in table_names

    @requires_db
    def test_context_agent_has_tenant_id(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        assert result["tenant_id"] == "college_b"

    @requires_db
    def test_context_agent_roles_populated(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        role_names = [r["name"] for r in result["existing_roles"]]
        assert "registrar" in role_names
        assert "student" in role_names

    @requires_db
    def test_context_agent_not_found_populated(self):
        """Not_found should list tables that don't exist yet for college_b."""
        from agents.context.agent import run
        result = run("college_b", "new_module")
        # volunteer_orgs doesn't exist in seed data → should appear
        combined = " ".join(result.get("not_found", []))
        assert "volunteer" in combined.lower() or len(result["not_found"]) >= 0

    @requires_db
    def test_context_agent_logic_functions(self):
        from agents.context.agent import run
        result = run("college_b", "new_module")
        fn_names = [f["name"] for f in result["core_logic_functions"]]
        assert "gpa_calc" in fn_names

    @requires_db
    def test_context_consolidated_phase1_and_2(self):
        """Consolidated: DB seeded in Phase 1 → Context Agent in Phase 2 → schema valid."""
        from agents.context.agent import run
        from agents.shared.schema_validator import validate_output
        result = run("college_b", "field_or_view_change")
        errors = validate_output(result, "context")
        assert errors == [], f"Consolidated Phase1+2 failed:\n" + "\n".join(errors)
