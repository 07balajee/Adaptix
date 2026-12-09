"""
tests/test_compiler.py
----------------------
Phase 5 tests: Compiler Agent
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


class TestCompilerSampleFixture:

    def test_sample_validates_against_schema(self, generated_artifacts_sample):
        errors = validate_output(generated_artifacts_sample, "compiler")
        assert errors == [], "\n".join(errors)

    def test_sample_all_tenant_extension(self, generated_artifacts_sample):
        """Every artifact must have target_scope = 'tenant_extension'."""
        for a in generated_artifacts_sample["generated_artifacts"]:
            assert a["target_scope"] == "tenant_extension", \
                f"Step {a['step']} has target_scope='{a['target_scope']}'"

    def test_sample_no_errors(self, generated_artifacts_sample):
        assert generated_artifacts_sample["errors"] == []

    def test_sample_artifact_types_valid(self, generated_artifacts_sample):
        valid_types = {"migration", "override_function", "role_def", "ui_component"}
        for a in generated_artifacts_sample["generated_artifacts"]:
            assert a["artifact_type"] in valid_types, \
                f"Invalid artifact_type: {a['artifact_type']}"

    def test_sample_sql_parseable(self, generated_artifacts_sample):
        """SQL migrations should be parseable by sqlparse."""
        import sqlparse
        for a in generated_artifacts_sample["generated_artifacts"]:
            if a["artifact_type"] == "migration":
                parsed = sqlparse.parse(a["code"])
                assert len(parsed) > 0, f"Step {a['step']} SQL failed to parse"


class TestCompilerMockLLM:

    def test_compiler_returns_valid_schema(
        self, ordered_changeset_sample, component_registry
    ):
        expected = load_fixture("generated_artifacts.sample.json")
        with patch("agents.compiler.agent.call_llm", return_value=expected):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )
        errors = validate_output(result, "compiler")
        assert errors == [], "\n".join(errors)

    def test_compiler_target_scope_always_tenant_extension(
        self, ordered_changeset_sample, component_registry
    ):
        expected = load_fixture("generated_artifacts.sample.json")
        with patch("agents.compiler.agent.call_llm", return_value=expected):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )
        for a in result["generated_artifacts"]:
            assert a["target_scope"] == "tenant_extension"

    def test_compiler_error_on_unknown_component(
        self, ordered_changeset_sample, component_registry
    ):
        """Compiler should return an error entry for unknown component types."""
        bad_output = {
            "tenant_id": "college_b",
            "generated_artifacts": [],
            "errors": [{"step": 6, "reason": "Component type 'MagicWidget' not in registry"}],
        }
        with patch("agents.compiler.agent.call_llm", return_value=bad_output):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )
        assert len(result["errors"]) > 0
        assert "MagicWidget" in result["errors"][0]["reason"]


class TestCompilerConsolidated:

    def test_composer_to_compiler_fixture_chain(
        self, ordered_changeset_sample, component_registry
    ):
        """Consolidated: Composer output → Compiler (mocked) → schema valid."""
        expected = load_fixture("generated_artifacts.sample.json")
        with patch("agents.compiler.agent.call_llm", return_value=expected):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )
        errors = validate_output(result, "compiler")
        assert errors == [], f"Consolidated Phase 1–5:\n" + "\n".join(errors)

    def test_normalize_artifacts_narrows_tenant_wide_write(
        self, ordered_changeset_sample, component_registry
    ):
        import json
        raw_artifacts = {
            "tenant_id": "college_b",
            "generated_artifacts": [
                {
                    "step": 7,
                    "artifact_type": "role_def",
                    "code": json.dumps({
                        "role": "parking_manager",
                        "permissions": [
                            {"resource": "parking_lots", "action": "write", "scope": "tenant_wide"},
                            {"resource": "parking_lots", "action": "delete", "scope": "tenant_wide"},
                            {"resource": "parking_lots", "action": "read", "scope": "tenant_wide"},
                        ],
                    }),
                    "target_scope": "tenant_extension",
                },
                {
                    "step": 4,
                    "artifact_type": "migration",
                    "code": "-- FK already defined inline\n;\n",
                    "target_scope": "tenant_extension",
                },
            ],
            "errors": [],
        }
        with patch("agents.compiler.agent.call_llm", return_value=raw_artifacts):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )

        # Check role_def permissions were normalized
        role_art = [a for a in result["generated_artifacts"] if a["artifact_type"] == "role_def"][0]
        role_spec = json.loads(role_art["code"])
        scopes = {p["action"]: p["scope"] for p in role_spec["permissions"]}
        assert scopes["write"] == "assigned_org_only"
        assert scopes["delete"] == "assigned_org_only"
        assert scopes["read"] == "tenant_wide"

        # Check empty migration was normalized to SELECT 1;
        mig_art = [a for a in result["generated_artifacts"] if a["artifact_type"] == "migration"][0]
        assert mig_art["code"] == "SELECT 1;"

    def test_normalize_artifacts_cleans_ui_components_and_bindings(
        self, ordered_changeset_sample, component_registry
    ):
        import json
        raw_artifacts = {
            "tenant_id": "college_b",
            "generated_artifacts": [
                {
                    "step": 6,
                    "artifact_type": "ui",  # synonym
                    "code": json.dumps({
                        "component_type": "Table",  # synonym for DataTable
                        "view": "parking_dashboard",
                        "bindings": ["college_b_ext.parking_lots.name[]"],  # needs cleanup
                        "props": {"title": "Parking Lots"},
                    }),
                    "target_scope": "tenant_extension",
                },
                {
                    "step": 5,
                    "artifact_type": "override",  # synonym
                    "code": "function calc(x) { return x * 2; }",
                    "target_scope": "tenant_extension",
                },
            ],
            "errors": [],
        }
        with patch("agents.compiler.agent.call_llm", return_value=raw_artifacts):
            from agents.compiler.agent import run
            result = run(
                "college_b",
                ordered_changeset_sample["ordered_changeset"],
                component_registry,
            )

        artifacts = result["generated_artifacts"]
        ui_art = [a for a in artifacts if a["step"] == 6][0]
        assert ui_art["artifact_type"] == "ui_component"
        ui_spec = json.loads(ui_art["code"])
        assert ui_spec["component_type"] == "DataTable"
        assert ui_spec["bindings"] == ["parking_lots.name"]

        fn_art = [a for a in artifacts if a["step"] == 5][0]
        assert fn_art["artifact_type"] == "override_function"
        assert "college_b" in fn_art["code"]
