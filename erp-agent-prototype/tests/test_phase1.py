"""
tests/test_phase1.py
--------------------
Phase 1 tests: Core Platform infrastructure.

Covers:
  - DB connectivity (skipped if DB unavailable)
  - Core tables exist in live DB
  - Component registry JSON is valid and complete
  - Schema validator works against all sample fixtures
  - Master prompt loads correctly
  - LLM helper raises cleanly without API key (mock test)
"""

import json
import os
import sys
from pathlib import Path

import pytest

# Ensure repo root is on sys.path
_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_db, requires_sandbox, DB_AVAILABLE

# ---------------------------------------------------------------------------
# 1. DB Connectivity
# ---------------------------------------------------------------------------

class TestDBConnectivity:

    @requires_db
    def test_live_db_connects(self):
        from agents.shared.db import get_conn
        with get_conn() as conn:
            assert conn is not None

    @requires_sandbox
    def test_sandbox_db_connects(self):
        from agents.shared.db import get_sandbox_conn
        with get_sandbox_conn() as conn:
            assert conn is not None

    @requires_db
    def test_core_tables_exist(self):
        from agents.shared.db import get_conn, list_tables
        expected = {
            # core-erp's real application tables (erp-agent-prototype now
            # points DATABASE_URL at the actual running core-erp database)
            "tenants", "users", "students", "faculty", "courses", "enrollments",
            "attendance", "exams", "exam_results", "fee_invoices",
            "library_books", "library_issues",
            "roles", "role_permissions",
            "core_logic_functions", "tenant_logic_overrides",
            "tenant_extension_schema_versions", "tenant_ui_spec_versions",
            "component_registry", "changeset_history", "applied_tenant_schemas"
        }
        with get_conn() as conn:
            tables = set(list_tables(conn, schema="public"))
        missing = expected - tables
        assert not missing, f"Missing tables: {missing}"

    @requires_db
    def test_college_b_tenant_seeded(self):
        from agents.shared.db import get_conn
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM tenants WHERE id = 'college_b'")
                row = cur.fetchone()
        assert row is not None, "college_b tenant not found in DB"

    @requires_db
    def test_component_registry_seeded(self):
        from agents.shared.db import get_conn
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT component_type FROM component_registry")
                types = {r["component_type"] for r in cur.fetchall()}
        expected = {"DataTable", "StatCard", "Form", "ApprovalQueue",
                    "ComputedField", "Chart", "KanbanView"}
        assert expected == types


# ---------------------------------------------------------------------------
# 2. Component Registry JSON
# ---------------------------------------------------------------------------

class TestComponentRegistry:

    def test_registry_loads(self, component_registry):
        assert isinstance(component_registry, list)
        assert len(component_registry) == 7

    def test_registry_required_fields(self, component_registry):
        for comp in component_registry:
            assert "component_type" in comp
            assert "required_props" in comp
            assert "allowed_bindings_shape" in comp

    def test_registry_expected_types(self, component_registry):
        types = {c["component_type"] for c in component_registry}
        expected = {"DataTable", "StatCard", "Form", "ApprovalQueue",
                    "ComputedField", "Chart", "KanbanView"}
        assert types == expected


# ---------------------------------------------------------------------------
# 3. Schema Validator against all sample fixtures
# ---------------------------------------------------------------------------

class TestSchemaValidator:

    def test_context_report_sample_valid(self, context_report_sample):
        from agents.shared.schema_validator import validate_output
        errors = validate_output(context_report_sample, "context")
        assert errors == [], f"context schema errors:\n" + "\n".join(errors)

    def test_change_plan_sample_valid(self, change_plan_sample):
        from agents.shared.schema_validator import validate_output
        errors = validate_output(change_plan_sample, "planner")
        assert errors == [], f"planner schema errors:\n" + "\n".join(errors)

    def test_ordered_changeset_sample_valid(self, ordered_changeset_sample):
        from agents.shared.schema_validator import validate_output
        errors = validate_output(ordered_changeset_sample, "composer")
        assert errors == [], f"composer schema errors:\n" + "\n".join(errors)

    def test_generated_artifacts_sample_valid(self, generated_artifacts_sample):
        from agents.shared.schema_validator import validate_output
        errors = validate_output(generated_artifacts_sample, "compiler")
        assert errors == [], f"compiler schema errors:\n" + "\n".join(errors)

    def test_validation_report_sample_valid(self, validation_report_sample):
        from agents.shared.schema_validator import validate_output
        errors = validate_output(validation_report_sample, "validator")
        assert errors == [], f"validator schema errors:\n" + "\n".join(errors)

    def test_unknown_agent_returns_error(self):
        from agents.shared.schema_validator import validate_output
        errors = validate_output({}, "nonexistent_agent")
        assert any("Unknown agent" in e for e in errors)

    def test_invalid_payload_catches_errors(self):
        from agents.shared.schema_validator import validate_output
        # Missing required fields for validator output
        bad = {"tenant_id": "college_b"}
        errors = validate_output(bad, "validator")
        assert len(errors) > 0


# ---------------------------------------------------------------------------
# 4. Master Prompt Loading
# ---------------------------------------------------------------------------

class TestMasterPrompt:

    def test_master_prompt_loads(self):
        from agents.shared.llm import _MASTER_PROMPT
        assert len(_MASTER_PROMPT) > 100, "Master prompt should be non-trivial"
        assert "PLATFORM MODEL" in _MASTER_PROMPT
        assert "SAFETY RULES" in _MASTER_PROMPT

    def test_master_prompt_no_markdown_fences(self):
        from agents.shared.llm import _MASTER_PROMPT
        assert "```" not in _MASTER_PROMPT


# ---------------------------------------------------------------------------
# 5. LLM Helper — no API key guard (no actual API call)
# ---------------------------------------------------------------------------

class TestLLMHelper:

    def test_llm_raises_without_api_key(self, monkeypatch):
        monkeypatch.setenv("GROQ_API_KEY", "")
        # Re-import to pick up patched env
        import importlib
        import agents.shared.llm as llm_mod
        importlib.reload(llm_mod)
        with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
            llm_mod.call_llm("sys", "user", "test")
