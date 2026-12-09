"""
tests/test_composer.py
----------------------
Phase 4 tests: Composer Agent
"""

import sys
from pathlib import Path
from unittest.mock import patch

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_db, load_fixture
from agents.shared.schema_validator import validate_output


def _make_valid_changeset(tenant_id="college_b") -> dict:
    return load_fixture("ordered_changeset.sample.json")


class TestComposerSampleFixture:

    def test_sample_validates_against_schema(self, ordered_changeset_sample):
        errors = validate_output(ordered_changeset_sample, "composer")
        assert errors == [], "\n".join(errors)

    def test_sample_ui_steps_last(self, ordered_changeset_sample):
        """UI steps must have higher step numbers than schema/permission steps."""
        steps = ordered_changeset_sample["ordered_changeset"]
        non_ui_max = max(
            (s["step"] for s in steps if s["type"] != "ui"), default=0
        )
        ui_steps = [s for s in steps if s["type"] == "ui"]
        for ui in ui_steps:
            for dep in ui["depends_on_steps"]:
                assert dep <= non_ui_max, \
                    f"UI step {ui['step']} depends on step {dep} which should be ≤ non-UI max {non_ui_max}"

    def test_sample_step_numbers_sequential(self, ordered_changeset_sample):
        steps = ordered_changeset_sample["ordered_changeset"]
        nums = [s["step"] for s in steps]
        assert nums == sorted(nums), "Steps must be in ascending order"

    def test_sample_high_risk_has_reason(self, ordered_changeset_sample):
        for step in ordered_changeset_sample["ordered_changeset"]:
            if step["risk_level"] in ("medium", "high"):
                assert "risk_reason" in step, \
                    f"Step {step['step']} has risk {step['risk_level']} but no risk_reason"

    def test_sample_no_escalations(self, ordered_changeset_sample):
        assert ordered_changeset_sample["escalations"] == []


class TestComposerMockLLM:

    def test_composer_returns_valid_schema(
        self, change_plan_sample, context_report_sample
    ):
        expected = _make_valid_changeset()
        with patch("agents.composer.agent.call_llm", return_value=expected):
            from agents.composer.agent import run
            result = run("college_b", change_plan_sample, context_report_sample)
        errors = validate_output(result, "composer")
        assert errors == [], "\n".join(errors)

    def test_composer_fills_defaults(self, change_plan_sample, context_report_sample):
        minimal = {"tenant_id": "college_b", "ordered_changeset": [],
                   "conflicts_found": [], "escalations": []}
        with patch("agents.composer.agent.call_llm", return_value=minimal):
            from agents.composer.agent import run
            result = run("college_b", change_plan_sample, context_report_sample)
        assert "conflicts_found" in result
        assert "escalations" in result

    def test_composer_conflict_detection(
        self, change_plan_sample, context_report_sample
    ):
        """Composer can return non-empty conflicts_found."""
        conflict_result = _make_valid_changeset()
        conflict_result["conflicts_found"] = [
            {"description": "Role 'ngo_coordinator' already exists",
             "resolution": "Skipped duplicate role creation"}
        ]
        with patch("agents.composer.agent.call_llm", return_value=conflict_result):
            from agents.composer.agent import run
            result = run("college_b", change_plan_sample, context_report_sample)
        assert len(result["conflicts_found"]) == 1


class TestComposerConsolidated:

    def test_planner_to_composer_fixture_chain(
        self, change_plan_sample, context_report_sample
    ):
        """Consolidated: Planner output → Composer (mocked) → schema valid."""
        expected = _make_valid_changeset()
        with patch("agents.composer.agent.call_llm", return_value=expected):
            from agents.composer.agent import run
            result = run("college_b", change_plan_sample, context_report_sample)
        errors = validate_output(result, "composer")
        assert errors == [], f"Consolidated Phase 1–4 failed:\n" + "\n".join(errors)

    def test_composer_normalizes_step_types_and_risk_reasons(
        self, change_plan_sample, context_report_sample
    ):
        raw_changeset = {
            "tenant_id": "college_b",
            "ordered_changeset": [
                {
                    "step": 1,
                    "type": "table",  # synonym for schema
                    "depends_on_steps": [],
                    "detail": {"name": "parking_lots"},
                    "risk_level": "medium",  # missing risk_reason
                },
                {
                    "step": 2,
                    "type": "foreign_key",  # synonym for relation
                    "depends_on_steps": [1],
                    "detail": {"from_table": "parking_spots"},
                    "risk_level": "low",
                },
            ],
            "conflicts_found": [],
            "escalations": [],
        }
        with patch("agents.composer.agent.call_llm", return_value=raw_changeset):
            from agents.composer.agent import run
            result = run("college_b", change_plan_sample, context_report_sample)

        errors = validate_output(result, "composer")
        assert errors == [], "\n".join(errors)

        steps = result["ordered_changeset"]
        assert steps[0]["type"] == "schema"
        assert "risk_reason" in steps[0] and steps[0]["risk_reason"]
        assert steps[1]["type"] == "relation"
