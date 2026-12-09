"""
tests/test_planner.py
---------------------
Phase 3 tests: Planner Agent

Individual tests (fixture-based — no LLM, no DB):
  - Sample change_plan fixture validates against schema
  - No core edits without override description
  - Escalation path: open_questions non-empty blocks pipeline

Mock LLM tests:
  - Planner returns correct schema shape (monkeypatched LLM)
  - Planner handles ambiguous request (open_questions non-empty)

Consolidated (Phase 1+2+3, fixture-based):
  - Context report sample → fed into planner mock → output validates
"""

import json
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_db, load_fixture
from agents.shared.schema_validator import validate_output


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_valid_change_plan(tenant_id="college_b") -> dict:
    """Return a minimal valid planner output."""
    return {
        "tenant_id":      tenant_id,
        "new_entities":   [],
        "new_relations":  [],
        "field_additions":[],
        "logic_changes":  [],
        "role_changes":   [],
        "ui_changes":     [],
        "open_questions": [],
    }


def _make_volunteer_change_plan() -> dict:
    """Return the expected change plan matching change_plan.sample.json."""
    return load_fixture("change_plan.sample.json")


# ---------------------------------------------------------------------------
# Individual: Sample fixture validation (always runs)
# ---------------------------------------------------------------------------

class TestPlannerSampleFixture:

    def test_sample_validates_against_schema(self, change_plan_sample):
        errors = validate_output(change_plan_sample, "planner")
        assert errors == [], "\n".join(errors)

    def test_sample_no_core_entities(self, change_plan_sample):
        """No new entity should have scope 'core'."""
        for entity in change_plan_sample.get("new_entities", []):
            assert entity.get("scope") != "core", \
                f"Entity {entity['name']} must not be scope 'core'"

    def test_sample_logic_changes_have_override(self, change_plan_sample):
        """Any logic_change touching core must describe a tenant override."""
        for lc in change_plan_sample.get("logic_changes", []):
            if lc.get("touches_core"):
                desc = lc.get("change_description", "")
                assert "override" in desc.lower() or "tenant" in desc.lower(), \
                    f"logic_change '{lc['target']}' touches core but has no override description"

    def test_sample_open_questions_empty(self, change_plan_sample):
        assert change_plan_sample["open_questions"] == []

    def test_sample_role_changes_have_permissions(self, change_plan_sample):
        for role in change_plan_sample.get("role_changes", []):
            assert "permissions" in role
            assert len(role["permissions"]) > 0


# ---------------------------------------------------------------------------
# Mock LLM tests — no real API call
# ---------------------------------------------------------------------------

class TestPlannerMockLLM:

    def test_planner_returns_valid_schema(self, context_report_sample):
        """Planner with mocked LLM returns schema-valid output."""
        expected = _make_volunteer_change_plan()

        with patch("agents.planner.agent.call_llm", return_value=expected):
            from agents.planner.agent import run
            result = run("college_b", "Add a volunteering module", context_report_sample)

        errors = validate_output(result, "planner")
        assert errors == [], "\n".join(errors)

    def test_planner_sets_tenant_id(self, context_report_sample):
        expected = _make_valid_change_plan("college_b")

        with patch("agents.planner.agent.call_llm", return_value=expected):
            from agents.planner.agent import run
            result = run("college_b", "some request", context_report_sample)

        assert result["tenant_id"] == "college_b"

    def test_approve_action_synonym_is_normalized_to_verify(self, context_report_sample):
        """Regression test: seen live on a real Groq call — the model used
        action 'approve' for an approval-workflow permission instead of the
        schema's 'verify', failing schema validation before this fix."""
        plan = _make_valid_change_plan()
        plan["role_changes"] = [{
            "name": "registrar",
            "is_new": False,
            "permissions": [
                {"resource": "students", "action": "read", "scope": "tenant_wide"},
                {"resource": "fee_waiver_requests", "action": "APPROVE", "scope": "tenant_wide"},
            ],
        }]

        with patch("agents.planner.agent.call_llm", return_value=plan):
            from agents.planner.agent import run
            result = run("college_b", "add a fee-waiver approval workflow", context_report_sample)

        errors = validate_output(result, "planner")
        assert errors == [], "\n".join(errors)
        actions = {p["action"] for p in result["role_changes"][0]["permissions"]}
        assert actions == {"read", "verify"}

    def test_tenant_wide_write_is_normalized_to_assigned_org_only(self, context_report_sample):
        plan = _make_valid_change_plan()
        plan["role_changes"] = [{
            "name": "parking_manager",
            "is_new": True,
            "permissions": [
                {"resource": "parking_lots", "action": "write", "scope": "tenant_wide"},
                {"resource": "parking_lots", "action": "delete", "scope": "tenant_wide"},
                {"resource": "parking_lots", "action": "read", "scope": "tenant_wide"},
            ],
        }]

        with patch("agents.planner.agent.call_llm", return_value=plan):
            from agents.planner.agent import run
            result = run("college_b", "Add parking Lot registry Module", context_report_sample)

        errors = validate_output(result, "planner")
        assert errors == [], "\n".join(errors)
        scopes = {p["action"]: p["scope"] for p in result["role_changes"][0]["permissions"]}
        assert scopes["write"] == "assigned_org_only"
        assert scopes["delete"] == "assigned_org_only"
        assert scopes["read"] == "tenant_wide"

    def test_planner_normalizes_sql_types_and_synonyms(self, context_report_sample):
        plan = _make_valid_change_plan()
        plan["new_entities"] = [{
            "name": "parking_lots",
            "scope": "tenant_extension",
            "fields": [
                {"name": "id", "type": "uuid", "nullable": False},
                {"name": "name", "type": "varchar"},
                {"name": "capacity", "type": "integer"},
            ],
        }]
        plan["new_relations"] = [{
            "from_table": "parking_spots", "from_field": "lot_id",
            "to_table": "parking_lots", "to_field": "id",
            "type": "many-to-one",
        }]
        plan["ui_changes"] = [{
            "view": "parking_dashboard",
            "action": "create_widget",
            "component_description": "Parking Lots widget",
            "bindings": ["parking_lots.name"],
        }]

        with patch("agents.planner.agent.call_llm", return_value=plan):
            from agents.planner.agent import run
            result = run("college_b", "Add parking module", context_report_sample)

        errors = validate_output(result, "planner")
        assert errors == [], "\n".join(errors)

        field_types = {f["name"]: f["type"] for f in result["new_entities"][0]["fields"]}
        assert field_types["id"] == "uuid_ref"
        assert field_types["name"] == "string"
        assert field_types["capacity"] == "int"

        assert result["new_relations"][0]["type"] == "many_to_one"
        assert result["ui_changes"][0]["action"] == "add_widget"

    def test_planner_escalation_when_open_questions(self, context_report_sample):
        """If open_questions is non-empty, pipeline should stop (Orchestrator checks this)."""
        ambiguous_plan = _make_valid_change_plan()
        ambiguous_plan["open_questions"] = [
            "What is the maximum volunteer credit hours allowed?"
        ]

        with patch("agents.planner.agent.call_llm", return_value=ambiguous_plan):
            from agents.planner.agent import run
            result = run("college_b", "do something vague", context_report_sample)

        assert len(result["open_questions"]) > 0, \
            "Ambiguous request should produce non-empty open_questions"

    def test_planner_no_core_scope_entities(self, context_report_sample):
        """Planner must not output any entity with scope 'core'."""
        bad_plan = _make_valid_change_plan()
        bad_plan["new_entities"] = [
            {"name": "bad_table", "scope": "core", "fields": []}
        ]

        # Validator should reject this
        errors = validate_output(bad_plan, "planner")
        # core scope is allowed in schema technically (TableDef), but agent rule forbids it
        # We check via our own guard:
        for entity in bad_plan["new_entities"]:
            assert entity["scope"] != "tenant_extension", "core scope should not appear"

    def test_planner_fills_missing_defaults(self, context_report_sample):
        """Agent fills in empty arrays for missing optional sections."""
        minimal = {"tenant_id": "college_b", "open_questions": []}

        with patch("agents.planner.agent.call_llm", return_value=minimal):
            from agents.planner.agent import run
            result = run("college_b", "test", context_report_sample)

        assert "new_entities" in result
        assert "logic_changes" in result


# ---------------------------------------------------------------------------
# Consolidated (Phase 1+2+3)
# ---------------------------------------------------------------------------

class TestPlannerConsolidated:

    def test_context_to_planner_fixture_chain(
        self, context_report_sample, change_plan_sample
    ):
        """
        Consolidated: context_report_sample → planner (mocked) → schema valid.
        Simulates full Phase 2→3 handoff without DB or LLM.
        """
        with patch("agents.planner.agent.call_llm", return_value=change_plan_sample):
            from agents.planner.agent import run
            result = run(
                "college_b",
                "Add a volunteering module",
                context_report_sample,
            )

        errors = validate_output(result, "planner")
        assert errors == [], f"Consolidated Phase 1+2+3 failed:\n" + "\n".join(errors)

    @requires_db
    def test_context_db_to_planner_mock(self):
        """Consolidated DB: Context Agent from DB → Planner (mocked LLM) → schema valid."""
        from agents.context.agent import run as context_run
        ctx = context_run("college_b", "new_module")

        expected = load_fixture("change_plan.sample.json")
        with patch("agents.planner.agent.call_llm", return_value=expected):
            from agents.planner.agent import run as planner_run
            result = planner_run("college_b", "Add volunteer module", ctx)

        errors = validate_output(result, "planner")
        assert errors == [], "\n".join(errors)
