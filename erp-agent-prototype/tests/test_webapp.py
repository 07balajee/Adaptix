"""
tests/test_webapp.py
---------------------
Tests for webapp/server.py's pipeline-continuation endpoints — specifically
POST /api/pipeline/resolve-conflict, which used to just return the Conflict
Resolver Agent's raw output and stop. It now continues through Compiler and
Validator on a successful resolution, the same as a normal orchestrator run
would, and caches the result the same way a streamed run does (so
/api/preview/{tenant_id} works for a conflict-resolved run too).

No LLM, no DB — every agent call in the chain is mocked at its own module's
import path, matching the pattern used in tests/test_orchestrator.py.
"""

import sys
from pathlib import Path
from unittest.mock import patch

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from fastapi.testclient import TestClient

from webapp.server import app, _LAST_RUN_BY_TENANT

client = TestClient(app)

_REQUEST_BODY = {
    "tenant_id": "college_b",
    "change_plan": {"tenant_id": "college_b"},
    "context_report": {"tenant_id": "college_b"},
    "conflicting_changeset": {"tenant_id": "college_b", "escalations": [{"reason": "x", "blocking": True}]},
}

_RESOLVED = {
    "tenant_id": "college_b",
    "resolved": True,
    "resolution_notes": "Narrowed scope.",
    "ordered_changeset": [
        {"step": 1, "type": "permission", "depends_on_steps": [], "risk_level": "low", "detail": {}}
    ],
}

_UNRESOLVED = {
    "tenant_id": "college_b",
    "resolved": False,
    "resolution_notes": "Needs a human.",
    "escalations": [{"reason": "Ambiguous", "blocking": True}],
}

_COMPILED_OK = {"tenant_id": "college_b", "generated_artifacts": [{"step": 1, "artifact_type": "migration", "code": "-- sql", "target_scope": "tenant_extension"}], "errors": []}
_VALIDATION_PASS = {
    "tenant_id": "college_b", "checks": [{"name": "no_core_writes", "passed": True, "detail": "ok"}],
    "preview_url_or_ref": "/preview/college_b", "overall_result": "pass", "blocking_issues": [],
}
_VALIDATION_FAIL = {
    "tenant_id": "college_b", "checks": [{"name": "no_core_writes", "passed": False, "detail": "bad"}],
    "preview_url_or_ref": "/preview/college_b", "overall_result": "fail", "blocking_issues": ["bad"],
}


def test_pipeline_stream_emits_sse_plan_node_and_done_events():
    streamed = iter([
        {"node": "node_classify", "state": {"request_type": "new_module"}},
    ])
    with patch("agents.orchestrator.agent.stream_pipeline", return_value=streamed):
        with client.stream(
            "POST",
            "/api/pipeline/stream",
            json={"tenant_id": "college_b", "raw_request": "Add a volunteering module"},
        ) as res:
            body = b"".join(res.iter_bytes()).decode("utf-8")

    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/event-stream")
    assert "event: plan\n" in body
    assert 'event: node\n' in body
    assert '"request_type": "new_module"' in body
    assert "event: done\n" in body


class TestResolveConflictEndpoint:

    def test_unresolved_returns_escalated_without_calling_compiler(self):
        with patch("agents.conflict_resolver.agent.run", return_value=_UNRESOLVED), \
             patch("agents.compiler.agent.run") as mock_compiler:
            res = client.post("/api/pipeline/resolve-conflict", json=_REQUEST_BODY)

        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "escalated"
        assert body["resolved"] is False
        mock_compiler.assert_not_called()

    def test_resolved_continues_to_pass(self):
        with patch("agents.conflict_resolver.agent.run", return_value=_RESOLVED), \
             patch("agents.compiler.agent.run", return_value=_COMPILED_OK), \
             patch("agents.compiler.agent.load_component_registry", return_value=[]), \
             patch("agents.validator.agent.run", return_value=_VALIDATION_PASS):
            res = client.post("/api/pipeline/resolve-conflict", json=_REQUEST_BODY)

        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "pass"
        assert "/preview/college_b" in body["plain_summary"]
        assert body["compiled"] == _COMPILED_OK
        assert body["validation_report"]["overall_result"] == "pass"

    def test_resolved_but_validation_fails(self):
        with patch("agents.conflict_resolver.agent.run", return_value=_RESOLVED), \
             patch("agents.compiler.agent.run", return_value=_COMPILED_OK), \
             patch("agents.compiler.agent.load_component_registry", return_value=[]), \
             patch("agents.validator.agent.run", return_value=_VALIDATION_FAIL):
            res = client.post("/api/pipeline/resolve-conflict", json=_REQUEST_BODY)

        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "fail"
        assert "bad" in body["plain_summary"]

    def test_resolved_run_is_cached_for_preview(self):
        with patch("agents.conflict_resolver.agent.run", return_value=_RESOLVED), \
             patch("agents.compiler.agent.run", return_value=_COMPILED_OK), \
             patch("agents.compiler.agent.load_component_registry", return_value=[]), \
             patch("agents.validator.agent.run", return_value=_VALIDATION_PASS):
            client.post("/api/pipeline/resolve-conflict", json=_REQUEST_BODY)

        assert "college_b" in _LAST_RUN_BY_TENANT
        assert _LAST_RUN_BY_TENANT["college_b"]["status"] == "pass"

    def test_compiler_errors_reported_without_calling_validator(self):
        compiled_with_errors = {"tenant_id": "college_b", "generated_artifacts": [], "errors": [{"step": 1, "reason": "bad component type"}]}
        with patch("agents.conflict_resolver.agent.run", return_value=_RESOLVED), \
             patch("agents.compiler.agent.run", return_value=compiled_with_errors), \
             patch("agents.compiler.agent.load_component_registry", return_value=[]), \
             patch("agents.validator.agent.run") as mock_validator:
            res = client.post("/api/pipeline/resolve-conflict", json=_REQUEST_BODY)

        assert res.status_code == 200
        assert res.json()["status"] == "fail"
        mock_validator.assert_not_called()
