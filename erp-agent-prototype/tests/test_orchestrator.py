"""
tests/test_orchestrator.py
--------------------------
Phase 7 tests: Orchestrator Agent (LangGraph-backed)

Section 1: Backward-compatible tests — same assertions as before,
           all existing behaviour preserved.

Section 2: LangGraph-specific tests — graph structure, node names,
           streaming, state accumulation.
"""

import sys
import json
from pathlib import Path
from unittest.mock import patch, MagicMock

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import load_fixture
from agents.shared.schema_validator import validate_output


# ---------------------------------------------------------------------------
# Shared mock agent functions
# ---------------------------------------------------------------------------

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

def _mock_planner_escalating(tenant_id, raw_request, context_report):
    plan = load_fixture("change_plan.sample.json")
    plan["open_questions"] = ["What is the maximum volunteer credit hours?"]
    return plan

def _mock_composer_escalating(tenant_id, change_plan, context_report, prior_changesets=None):
    cs = load_fixture("ordered_changeset.sample.json")
    cs["escalations"] = [{"reason": "Role conflict detected", "blocking": True}]
    return cs

def _mock_validator_failing(tenant_id, artifacts):
    report = load_fixture("validation_report.sample.json")
    report["overall_result"] = "fail"
    report["checks"][0]["passed"] = False
    report["blocking_issues"] = ["Step 1 has target_scope='core'"]
    return report

# Classify mock — returns (request_type, clarifying_question) dict
def _mock_classify_unclear(raw_request, tenant_id):
    return {"request_type": "unclear",
            "clarifying_question": "What tables should be involved?"}

def _mock_classify_new_module(raw_request, tenant_id):
    return {"request_type": "new_module", "clarifying_question": None}

def _mock_classify_raises(raw_request, tenant_id):
    raise RuntimeError("LLM unavailable")


# ---------------------------------------------------------------------------
# Section 1: Backward-compatible tests (same assertions as before)
# ---------------------------------------------------------------------------

class TestOrchestratorClassification:

    def test_unclear_returns_clarifying_question(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "do something vague",
            _classify_fn=_mock_classify_unclear,
        )
        assert result["status"] == "unclear"
        assert result["clarifying_question"] is not None

    def test_new_module_runs_full_pipeline(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "Add volunteer module",
            _classify_fn=_mock_classify_new_module,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )
        assert result["status"] == "pass"

    def test_classification_failure_escalates(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "Add volunteer module",
            _classify_fn=_mock_classify_raises,
        )
        assert result["status"] == "escalated"


class TestOrchestratorPipelineFlow:

    def test_planner_escalation_stops_pipeline(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "do something",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner_escalating,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )
        assert result["status"] == "escalated"
        assert result["escalation"]["blocking"] is True
        assert len(result["escalation"].get("needs_human_input_on", [])) > 0

    def test_composer_escalation_stops_pipeline(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "do something",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer_escalating,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        )
        assert result["status"] == "escalated"

    def test_validator_fail_stops_pipeline(self):
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "do something",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator_failing,
        )
        assert result["status"] == "fail"
        assert result["validation_report"] is not None

    def test_pipeline_pass_has_preview_url(self):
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
        assert result["status"] == "pass"
        report = result["validation_report"]
        assert "preview_url_or_ref" in report

    def test_pipeline_plain_summary_is_human_readable(self):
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
        summary = result["plain_summary"]
        assert isinstance(summary, str)
        assert len(summary) > 10
        for jargon in ["migration", "schema", "JSON"]:
            assert jargon.lower() not in summary.lower(), \
                f"Summary contains jargon: '{jargon}'"

    def test_context_agent_failure_escalates(self):
        from agents.orchestrator.agent import run_pipeline
        def failing_context(tid, rt):
            raise RuntimeError("DB connection refused")
        result = run_pipeline(
            "college_b", "Add volunteer module",
            skip_classification=True,
            _context_fn=failing_context,
        )
        assert result["status"] == "escalated"
        assert "Context Agent" in result["plain_summary"]


# ---------------------------------------------------------------------------
# Section 2: LangGraph-specific tests
# ---------------------------------------------------------------------------

class TestLangGraphStructure:
    """Verify the graph topology itself — nodes, edges, node names."""

    def test_graph_builds_without_error(self):
        from agents.orchestrator.agent import build_graph
        graph = build_graph()
        assert graph is not None

    def test_graph_has_expected_nodes(self):
        from agents.orchestrator.agent import build_graph
        graph = build_graph()
        node_names = set(graph.get_graph().nodes.keys())
        expected = {
            "__start__", "node_classify", "run_context", "run_planner",
            "run_composer", "run_compiler", "run_validator",
            "node_format_result", "__end__",
        }
        assert expected == node_names, \
            f"Unexpected nodes: {node_names.symmetric_difference(expected)}"

    def test_graph_has_conditional_edges(self):
        """Graph must have conditional edges (routing depends on state)."""
        from agents.orchestrator.agent import build_graph
        graph = build_graph()
        # draw_ascii / mermaid both confirm conditional routing exists
        mermaid = graph.get_graph().draw_mermaid()
        # A conditional edge is represented as a branch in the mermaid output
        assert "node_classify" in mermaid
        assert "run_context" in mermaid
        # The graph must have more than one outgoing path from node_classify
        nodes_graph = graph.get_graph()
        classify_edges = [
            e for e in nodes_graph.edges
            if e[0] == "node_classify"
        ]
        assert len(classify_edges) >= 2, \
            "node_classify must have at least 2 outgoing edges (ok vs escalated/unclear)"

    def test_graph_mermaid_renders(self):
        """Graph should produce a valid mermaid diagram string."""
        from agents.orchestrator.agent import build_graph
        mermaid = build_graph().get_graph().draw_mermaid()
        assert "node_classify" in mermaid
        assert "run_validator" in mermaid
        assert "node_format_result" in mermaid

    def test_state_schema_has_required_fields(self):
        from agents.orchestrator.state import initial_state
        state = initial_state("college_b", "test request")
        required = {
            "tenant_id", "raw_request", "request_type",
            "status", "plain_summary",
        }
        for field in required:
            assert field in state, f"Missing field: {field}"


class TestLangGraphStateAccumulation:
    """Verify that each node updates the state correctly."""

    def test_state_accumulates_through_full_run(self):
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
        # All intermediate fields must be populated in the final state
        assert result.get("context_report") is not None, "context_report missing from final state"
        assert result.get("change_plan") is not None, "change_plan missing from final state"
        assert result.get("ordered_changeset") is not None, "ordered_changeset missing from final state"
        assert result.get("compiled") is not None, "compiled missing from final state"
        assert result.get("validation_report") is not None, "validation_report missing from final state"

    def test_state_stops_at_context_failure(self):
        """When context fails, subsequent state fields remain None."""
        from agents.orchestrator.agent import run_pipeline
        def fail_context(tid, rt):
            raise RuntimeError("no DB")
        result = run_pipeline(
            "college_b", "test",
            skip_classification=True,
            _context_fn=fail_context,
        )
        assert result["status"] == "escalated"
        # Planner and beyond must not have been populated
        assert result.get("change_plan") is None
        assert result.get("ordered_changeset") is None
        assert result.get("compiled") is None
        assert result.get("validation_report") is None

    def test_state_stops_at_planner_escalation(self):
        """When planner escalates, composer/compiler/validator state remain None."""
        from agents.orchestrator.agent import run_pipeline
        result = run_pipeline(
            "college_b", "ambiguous request",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner_escalating,
        )
        assert result["status"] == "escalated"
        assert result.get("ordered_changeset") is None
        assert result.get("compiled") is None
        assert result.get("validation_report") is None

    def test_tenant_id_preserved_in_final_state(self):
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
        assert result["tenant_id"] == "college_b"


class TestLangGraphStreaming:
    """Verify stream_pipeline() yields correct per-node chunks."""

    def test_stream_yields_chunks(self):
        from agents.orchestrator.agent import stream_pipeline
        chunks = list(stream_pipeline(
            "college_b", "Add volunteer module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        ))
        assert len(chunks) > 0, "stream_pipeline yielded no chunks"

    def test_stream_chunk_has_node_and_state_keys(self):
        from agents.orchestrator.agent import stream_pipeline
        chunks = list(stream_pipeline(
            "college_b", "Add volunteer module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        ))
        for chunk in chunks:
            assert "node" in chunk, f"chunk missing 'node' key: {chunk}"
            assert "state" in chunk, f"chunk missing 'state' key: {chunk}"

    def test_stream_node_sequence_is_correct(self):
        """Nodes must fire in the correct pipeline order."""
        from agents.orchestrator.agent import stream_pipeline
        chunks = list(stream_pipeline(
            "college_b", "Add volunteer module",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner,
            _composer_fn=_mock_composer,
            _compiler_fn=_mock_compiler,
            _validator_fn=_mock_validator,
        ))
        node_sequence = [c["node"] for c in chunks]
        # Must contain these nodes in this order
        expected_order = [
            "node_classify", "run_context", "run_planner",
            "run_composer", "run_compiler", "run_validator",
            "node_format_result",
        ]
        filtered = [n for n in node_sequence if n in expected_order]
        assert filtered == expected_order, \
            f"Wrong node order: {filtered}"

    def test_stream_stops_early_on_escalation(self):
        """Streaming must stop before compiler/validator when planner escalates."""
        from agents.orchestrator.agent import stream_pipeline
        chunks = list(stream_pipeline(
            "college_b", "ambiguous",
            skip_classification=True,
            _context_fn=_mock_context,
            _planner_fn=_mock_planner_escalating,
        ))
        node_names = [c["node"] for c in chunks]
        assert "run_compiler" not in node_names, \
            "Compiler ran despite planner escalation"
        assert "run_validator" not in node_names, \
            "Validator ran despite planner escalation"

    def test_classify_request_normalizes_synonyms(self):
        from agents.orchestrator.agent import classify_request
        with patch("agents.orchestrator.agent.call_llm", return_value={"request_type": "new_feature"}):
            res = classify_request("Add parking module", "college_b")
            assert res["request_type"] == "new_module"

        with patch("agents.orchestrator.agent.call_llm", return_value={"request_type": "view_change"}):
            res = classify_request("Add widget to dashboard", "college_b")
            assert res["request_type"] == "field_or_view_change"
