"""
tests/test_conflict_resolver.py
--------------------------------
Tests for agents/conflict_resolver/agent.py — the on-demand, LLM-based
attempt to auto-fix a Composer-flagged conflict, standalone from the main
orchestrator graph (see the agent's own module docstring).

Individual (fixture-based — no LLM, no DB):
  - Sample fixture validates against docs/schemas/conflict_resolver.schema.json

Mock LLM tests:
  - resolved=true response validates and round-trips ordered_changeset
  - resolved=false response requires escalations, not ordered_changeset
  - missing 'resolved' key raises loudly instead of guessing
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


class TestConflictResolverSampleFixture:

    def test_sample_validates_against_schema(self, conflict_resolver_sample):
        errors = validate_output(conflict_resolver_sample, "conflict_resolver")
        assert errors == [], "\n".join(errors)

    def test_sample_is_resolved_with_changeset(self, conflict_resolver_sample):
        assert conflict_resolver_sample["resolved"] is True
        assert len(conflict_resolver_sample["ordered_changeset"]) >= 1


class TestConflictResolverAgent:

    def test_resolved_true_returns_valid_changeset(self):
        from agents.conflict_resolver.agent import run

        mocked = {
            "tenant_id": "college_b",
            "resolved": True,
            "resolution_notes": "Narrowed the overlapping permission scope.",
            "ordered_changeset": [
                {
                    "step": 1, "type": "permission", "depends_on_steps": [],
                    "risk_level": "low", "detail": {"role_name": "registrar", "permissions": []},
                }
            ],
        }
        with patch("agents.conflict_resolver.agent.call_llm", return_value=mocked):
            result = run(
                tenant_id="college_b",
                change_plan={"tenant_id": "college_b"},
                context_report={"tenant_id": "college_b"},
                conflicting_changeset={"tenant_id": "college_b", "escalations": [{"reason": "x", "blocking": True}]},
            )

        errors = validate_output(result, "conflict_resolver")
        assert errors == [], "\n".join(errors)
        assert result["resolved"] is True
        assert result["ordered_changeset"] == mocked["ordered_changeset"]

    def test_resolved_false_returns_escalations(self):
        from agents.conflict_resolver.agent import run

        mocked = {
            "tenant_id": "college_b",
            "resolved": False,
            "resolution_notes": "Cannot resolve without narrowing the request's scope — needs human input.",
            "escalations": [{"reason": "Ambiguous role ownership", "blocking": True}],
        }
        with patch("agents.conflict_resolver.agent.call_llm", return_value=mocked):
            result = run(
                tenant_id="college_b",
                change_plan={"tenant_id": "college_b"},
                context_report={"tenant_id": "college_b"},
                conflicting_changeset={"tenant_id": "college_b", "escalations": [{"reason": "x", "blocking": True}]},
            )

        errors = validate_output(result, "conflict_resolver")
        assert errors == [], "\n".join(errors)
        assert result["resolved"] is False
        assert result["escalations"] == mocked["escalations"]

    def test_resolution_notes_list_is_normalized_to_string(self):
        """Regression test: seen live on a real Groq call — the model returned
        one resolution_notes list item per conflict instead of a single
        string, which failed schema validation before this normalization."""
        from agents.conflict_resolver.agent import run

        mocked = {
            "tenant_id": "college_b",
            "resolved": False,
            "resolution_notes": ["First conflict note.", "Second conflict note."],
            "escalations": [{"reason": "Needs human input", "blocking": True}],
        }
        with patch("agents.conflict_resolver.agent.call_llm", return_value=mocked):
            result = run(tenant_id="college_b", change_plan={}, context_report={}, conflicting_changeset={})

        errors = validate_output(result, "conflict_resolver")
        assert errors == [], "\n".join(errors)
        assert isinstance(result["resolution_notes"], str)
        assert "First conflict note." in result["resolution_notes"]
        assert "Second conflict note." in result["resolution_notes"]

    def test_missing_resolved_key_raises(self):
        from agents.conflict_resolver.agent import run

        mocked = {"tenant_id": "college_b", "resolution_notes": "no 'resolved' key at all"}
        with patch("agents.conflict_resolver.agent.call_llm", return_value=mocked):
            with pytest.raises(ValueError, match="resolved"):
                run(
                    tenant_id="college_b",
                    change_plan={},
                    context_report={},
                    conflicting_changeset={},
                )

    def test_prior_changesets_default_empty(self):
        """prior_changesets is optional — must not blow up when omitted."""
        from agents.conflict_resolver.agent import run

        mocked = {"tenant_id": "college_b", "resolved": False, "resolution_notes": "n/a",
                  "escalations": [{"reason": "x", "blocking": True}]}
        with patch("agents.conflict_resolver.agent.call_llm", return_value=mocked) as mock_call:
            run(tenant_id="college_b", change_plan={}, context_report={}, conflicting_changeset={})

        sent = mock_call.call_args.kwargs["user_message"]
        assert '"prior_changesets_for_tenant": []' in sent
