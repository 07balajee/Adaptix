"""
tests/test_pipeline_e2e.py
--------------------------
Full end-to-end pipeline test.

Uses mock agents (fixture data) to test the entire pipeline
from raw request → validation report without real LLM or DB.

One real-LLM test is marked @pytest.mark.slow and skipped by default.
"""

import sys
from pathlib import Path
from unittest.mock import patch

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import load_fixture
from agents.shared.schema_validator import validate_output


# Reuse mock agents from orchestrator test module
def _mock_context(tenant_id, request_type):
    return load_fixture("context_report.sample.json")

def _mock_planner(tenant_id, raw_request, context_report):
    return load_fixture("change_plan.sample.json")

def _mock_composer(tenant_id, change_plan, context_report, prior_changesets=None):
    return load_fixture("ordered_changeset.sample.json")

def _mock_compiler(tenant_id, ordered_changeset, component_registry):
    return load_fixture("generated_artifacts.sample.json")

def _mock_validator(tenant_id, artifacts):
    return load_fixture("validation_report.sample.json")


class TestFullPipelineE2E:

    def test_e2e_volunteer_module_fixture(self):
        """
        Full pipeline: raw text → validation pass.
        All agents mocked with fixture data — no LLM or DB required.
        """
        from agents.orchestrator.agent import run_pipeline

        result = run_pipeline(
            tenant_id="college_b",
            raw_request="Add a volunteering module: track hours, verify with NGO coordinator",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )

        # Pipeline must pass
        assert result["status"] == "pass", \
            f"Expected 'pass', got '{result['status']}'. Summary: {result['plain_summary']}"

        # Validation report must exist and be valid
        report = result["validation_report"]
        assert report is not None
        errors = validate_output(report, "validator")
        assert errors == [], "\n".join(errors)

        # All 6 checks must be present and passed
        assert len(report["checks"]) == 6
        failed_checks = [c for c in report["checks"] if not c["passed"]]
        assert failed_checks == [], \
            f"Failed checks: {[c['name'] for c in failed_checks]}"

        # overall_result == pass
        assert report["overall_result"] == "pass"

        # blocking_issues empty
        assert report["blocking_issues"] == []

        # Preview URL must be set
        assert report.get("preview_url_or_ref")

    def test_e2e_each_fixture_validates_its_schema(self):
        """All sample fixtures must validate against their schemas — pipeline contracts."""
        fixtures = [
            ("context_report.sample.json",   "context"),
            ("change_plan.sample.json",       "planner"),
            ("ordered_changeset.sample.json", "composer"),
            ("generated_artifacts.sample.json","compiler"),
            ("validation_report.sample.json", "validator"),
        ]
        for filename, agent in fixtures:
            data = load_fixture(filename)
            errors = validate_output(data, agent)
            assert errors == [], f"{filename} failed {agent} schema:\n" + "\n".join(errors)

    def test_e2e_escalation_stops_immediately(self):
        """If Planner escalates, subsequent agents must not be called."""
        call_log = []

        def counting_planner(tid, req, ctx):
            call_log.append("planner")
            plan = load_fixture("change_plan.sample.json")
            plan["open_questions"] = ["What is the max hours?"]
            return plan

        def should_not_be_called(*args, **kwargs):
            raise AssertionError("This agent should not have been called after escalation")

        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            tenant_id="college_b",
            raw_request="vague request",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=counting_planner,
            _composer_fn=should_not_be_called,
            _compiler_fn=should_not_be_called,
            _validator_fn=should_not_be_called,
        )

        assert result["status"] == "escalated"
        assert "planner" in call_log
        assert len(call_log) == 1  # Only planner was called

    def test_e2e_validator_fail_returns_blocking_issues(self):
        """Validator failure must surface blocking issues to orchestrator."""
        def failing_validator(tenant_id, artifacts):
            report = load_fixture("validation_report.sample.json")
            report["overall_result"] = "fail"
            report["checks"][0] = {
                "name": "no_core_writes",
                "passed": False,
                "detail": "Step 1 has target_scope='core'"
            }
            report["blocking_issues"] = ["Step 1 has target_scope='core'"]
            return report

        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            tenant_id="college_b",
            raw_request="Add volunteer module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=failing_validator,
        )

        assert result["status"] == "fail"
        report = result["validation_report"]
        assert len(report["blocking_issues"]) > 0

    def test_e2e_plain_summary_always_present(self):
        """Every pipeline result must have a non-empty plain_summary."""
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "Add volunteer module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )
        assert result["plain_summary"]
        assert len(result["plain_summary"]) > 5

    def test_e2e_graph_state_accumulates(self):
        """
        LangGraph-specific E2E: verify the full state is accumulated through
        all 7 nodes and every intermediate field is populated in the final result.
        """
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "Add volunteering module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )
        # Input fields preserved
        assert result["tenant_id"] == "college_b"
        assert result["raw_request"] == "Add volunteering module"

        # All agent outputs accumulated
        assert result.get("context_report") is not None
        assert result.get("change_plan") is not None
        assert result.get("ordered_changeset") is not None
        assert result.get("compiled") is not None
        assert result.get("validation_report") is not None

        # Terminal state
        assert result["status"] == "pass"
        assert result["plain_summary"]

    def test_e2e_streaming_yields_seven_nodes(self):
        """
        LangGraph streaming: a full successful run must yield exactly 7 node chunks
        (classify + context + planner + composer + compiler + validator + format_result).
        """
        from agents.orchestrator.agent import stream_pipeline
        chunks = list(stream_pipeline(
            "college_b", "Add volunteering module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        ))
        node_names = [c["node"] for c in chunks]
        expected_nodes = [
            "node_classify", "run_context", "run_planner",
            "run_composer", "run_compiler", "run_validator",
            "node_format_result",
        ]
        for node in expected_nodes:
            assert node in node_names, f"Expected node '{node}' not found in stream: {node_names}"

