"""
tests/test_validator.py
-----------------------
Phase 6 tests: Validator Agent
"""

import sys
import json
from pathlib import Path

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from tests.conftest import requires_sandbox, load_fixture
from agents.shared.schema_validator import validate_output


def _artifacts():
    return load_fixture("generated_artifacts.sample.json")["generated_artifacts"]


class TestValidatorSampleFixture:

    def test_sample_report_validates(self, validation_report_sample):
        errors = validate_output(validation_report_sample, "validator")
        assert errors == [], "\n".join(errors)

    def test_sample_overall_pass(self, validation_report_sample):
        assert validation_report_sample["overall_result"] == "pass"

    def test_sample_all_checks_present(self, validation_report_sample):
        names = {c["name"] for c in validation_report_sample["checks"]}
        expected = {
            "no_core_writes", "no_cross_tenant_access", "no_core_table_shadowing",
            "permission_scope_test", "component_mount_test", "binding_resolution_test",
            "logic_output_test", "sandbox_migration_test",
        }
        assert expected == names

    def test_sample_blocking_issues_empty_on_pass(self, validation_report_sample):
        if validation_report_sample["overall_result"] == "pass":
            assert validation_report_sample["blocking_issues"] == []


class TestValidatorChecks:
    """Unit tests for individual checks — no DB needed."""

    def test_no_core_writes_passes(self):
        from agents.validator.agent import _check_no_core_writes
        artifacts = _artifacts()
        result = _check_no_core_writes(artifacts)
        assert result["passed"] is True

    def test_no_core_writes_fails_on_core_scope(self):
        from agents.validator.agent import _check_no_core_writes
        bad = [{"step": 1, "artifact_type": "migration",
                "code": "CREATE TABLE core.bad (id uuid);", "target_scope": "core"}]
        result = _check_no_core_writes(bad)
        assert result["passed"] is False
        assert "core" in result["detail"]

    def test_no_cross_tenant_access_passes(self):
        from agents.validator.agent import _check_no_cross_tenant_access
        result = _check_no_cross_tenant_access("college_b", _artifacts())
        assert result["passed"] is True

    def test_no_cross_tenant_access_fails_on_foreign_tenant(self):
        from agents.validator.agent import _check_no_cross_tenant_access
        bad = [{"step": 1, "artifact_type": "migration",
                "code": "SELECT * FROM college_a_ext.students",
                "target_scope": "tenant_extension"}]
        result = _check_no_cross_tenant_access("college_b", bad)
        assert result["passed"] is False

    def test_permission_scope_passes(self):
        from agents.validator.agent import _check_permission_scope_test
        result = _check_permission_scope_test("college_b", _artifacts())
        assert result["passed"] is True

    def test_empty_or_semicolon_migrations_are_skipped(self):
        from unittest.mock import MagicMock
        from agents.shared.migrations import apply_migration_artifacts

        mock_conn = MagicMock()
        mock_cur = MagicMock()
        mock_conn.cursor.return_value.__enter__.return_value = mock_cur

        artifacts = [
            {"step": 1, "artifact_type": "migration", "code": "CREATE TABLE college_b_ext.test (id int);"},
            {"step": 2, "artifact_type": "migration", "code": "-- just a comment\n;\n"},
            {"step": 3, "artifact_type": "migration", "code": ";"},
            {"step": 4, "artifact_type": "migration", "code": "/* block comment */ ;"},
            {"step": 5, "artifact_type": "migration", "code": "   \n\t"},
        ]

        apply_migration_artifacts(mock_conn, "college_b", artifacts)

        executed_sql = [call[0][0] for call in mock_cur.execute.call_args_list]
        # Should have executed CREATE SCHEMA and step 1 only
        assert len(executed_sql) == 2
        assert 'CREATE SCHEMA IF NOT EXISTS "college_b_ext"' in executed_sql[0]
        assert "CREATE TABLE college_b_ext.test" in executed_sql[1]

    def test_component_mount_passes(self):
        from agents.validator.agent import _check_component_mount_test
        result = _check_component_mount_test(_artifacts())
        assert result["passed"] is True

    def test_component_mount_fails_unknown_type(self):
        from agents.validator.agent import _check_component_mount_test
        bad = [{"step": 6, "artifact_type": "ui_component",
                "code": json.dumps({"component_type": "MagicWidget",
                                    "view": "dashboard", "bindings": []}),
                "target_scope": "tenant_extension"}]
        result = _check_component_mount_test(bad)
        assert result["passed"] is False

    def test_binding_resolution_passes(self):
        from agents.validator.agent import _check_binding_resolution_test
        result = _check_binding_resolution_test("college_b", _artifacts())
        assert result["passed"] is True

    def test_binding_resolution_fails_bad_format(self):
        from agents.validator.agent import _check_binding_resolution_test
        bad = [{"step": 6, "artifact_type": "ui_component",
                "code": json.dumps({"component_type": "StatCard", "view": "d",
                                    "bindings": ["not_a_valid.binding.format.extra"]}),
                "target_scope": "tenant_extension"}]
        # extra dots make it fail the pattern
        result = _check_binding_resolution_test("college_b", bad)
        # Pattern requires exactly one dot
        assert result["passed"] is False

    def test_logic_output_passes(self):
        from agents.validator.agent import _check_logic_output_test
        result = _check_logic_output_test("college_b", _artifacts())
        assert result["passed"] is True

    def test_no_core_table_shadowing_passes_on_sample(self):
        from agents.validator.agent import _check_no_core_table_shadowing
        result = _check_no_core_table_shadowing(_artifacts())
        assert result["passed"] is True

    def test_no_core_table_shadowing_fails_on_real_regression(self):
        """Exact scenario seen live: a request to add a result field to the
        exam module produced a new college_a_ext.exam_results table instead
        of a field_addition to the existing core exam_results table."""
        from agents.validator.agent import _check_no_core_table_shadowing
        bad = [{
            "step": 1, "artifact_type": "migration",
            "code": "CREATE TABLE college_a_ext.exam_results (result_status TEXT);",
            "target_scope": "tenant_extension",
        }]
        result = _check_no_core_table_shadowing(bad)
        assert result["passed"] is False
        assert "exam_results" in result["detail"]

    def test_no_core_table_shadowing_passes_on_unquoted_schema(self):
        from agents.validator.agent import _check_no_core_table_shadowing
        ok = [{
            "step": 1, "artifact_type": "migration",
            "code": "CREATE TABLE college_a_ext.volunteer_hours (id uuid);",
            "target_scope": "tenant_extension",
        }]
        result = _check_no_core_table_shadowing(ok)
        assert result["passed"] is True

    def test_no_core_table_shadowing_ignores_non_migration_artifacts(self):
        from agents.validator.agent import _check_no_core_table_shadowing
        artifacts = [{
            "step": 1, "artifact_type": "override_function",
            "code": "function students() { /* unrelated to table creation */ }",
            "target_scope": "tenant_extension",
        }]
        result = _check_no_core_table_shadowing(artifacts)
        assert result["passed"] is True


@pytest.fixture
def clean_sandbox_college_b():
    """
    generated_artifacts_sample's migrations are plain CREATE TABLE (no IF
    NOT EXISTS) — realistic, since that's what the real Compiler generates
    too, but it means calling the real Validator.run() against the sandbox
    twice in a row (across tests, or across separate pytest invocations)
    fails on the second call with "relation already exists". This used to
    be invisible because a failed sandbox apply was silently swallowed
    instead of failing the check — now that it correctly fails the run,
    tests exercising it for real need a clean sandbox schema each time.
    """
    from agents.validator.sandbox import teardown_sandbox
    teardown_sandbox("college_b")
    yield
    teardown_sandbox("college_b")


class TestValidatorRun:

    @requires_sandbox
    def test_run_all_pass(self, generated_artifacts_sample, clean_sandbox_college_b):
        from agents.validator.agent import run
        artifacts = generated_artifacts_sample["generated_artifacts"]
        report = run("college_b", artifacts)
        assert report["overall_result"] == "pass"

    def test_run_fails_when_sandbox_apply_fails(self, generated_artifacts_sample):
        """Regression test: a real live run once returned overall_result
        'pass' with every static check green while the actual sandbox
        migration silently failed (a bad FK reference). apply_migrations
        raising must now flip overall_result to 'fail', not be swallowed."""
        from agents.validator.agent import run
        artifacts = generated_artifacts_sample["generated_artifacts"]
        with pytest.MonkeyPatch.context() as mp:
            def _boom(tenant_id, artifacts):
                raise RuntimeError('relation "core.students" does not exist')
            mp.setattr("agents.validator.sandbox.apply_migrations", _boom)
            report = run("college_b", artifacts)

        assert report["overall_result"] == "fail"
        sandbox_check = next(c for c in report["checks"] if c["name"] == "sandbox_migration_test")
        assert sandbox_check["passed"] is False
        assert "core.students" in sandbox_check["detail"]
        assert any("core.students" in issue for issue in report["blocking_issues"])

    @requires_sandbox
    def test_run_schema_valid(self, generated_artifacts_sample, clean_sandbox_college_b):
        from agents.validator.agent import run
        artifacts = generated_artifacts_sample["generated_artifacts"]
        report = run("college_b", artifacts)
        errors = validate_output(report, "validator")
        assert errors == [], "\n".join(errors)

    def test_run_fails_on_core_write(self):
        from agents.validator.agent import run
        bad_artifacts = [
            {"step": 1, "artifact_type": "migration",
             "code": "CREATE TABLE core.evil (id uuid);",
             "target_scope": "core"}
        ]
        report = run("college_b", bad_artifacts)
        assert report["overall_result"] == "fail"
        assert len(report["blocking_issues"]) > 0

    def test_run_blocks_on_any_single_fail(self):
        """Even one failing check → overall fail."""
        from agents.validator.agent import run
        cross_tenant = [
            {"step": 1, "artifact_type": "migration",
             "code": "SELECT * FROM college_a_ext.data",
             "target_scope": "tenant_extension"}
        ]
        report = run("college_b", cross_tenant)
        assert report["overall_result"] == "fail"

    @requires_sandbox
    def test_run_eight_checks_always_present(self, generated_artifacts_sample, clean_sandbox_college_b):
        from agents.validator.agent import run
        artifacts = generated_artifacts_sample["generated_artifacts"]
        report = run("college_b", artifacts)
        assert len(report["checks"]) == 8


class TestValidatorConsolidated:

    @requires_sandbox
    def test_compiler_to_validator_fixture_chain(self, generated_artifacts_sample, clean_sandbox_college_b):
        """Consolidated: Compiler output → Validator → report valid."""
        from agents.validator.agent import run
        artifacts = generated_artifacts_sample["generated_artifacts"]
        report = run("college_b", artifacts)
        errors = validate_output(report, "validator")
        assert errors == [], f"Consolidated Phase 1–6:\n" + "\n".join(errors)
        assert report["overall_result"] == "pass"
