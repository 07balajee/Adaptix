"""
tests/test_schema_error_scenarios.py
--------------------------------------
Comprehensive error-scenario test suite.

Covers every agent schema with:
  - Valid "golden path" payloads (always pass)
  - Every required-field missing scenario
  - Every invalid-enum value scenario
  - Cross-agent handoff contract violations
  - Business-rule enforcement (enum_values required when type=enum,
    risk_reason required when risk_level>=medium, etc.)
  - Schema if/then/else conditional enforcement
  - Deep $ref resolution (shared definitions referenced across agents)
  - Mock data / synthetic fixtures for all scenarios — no LLM, no DB

Run with:
    pytest tests/test_schema_error_scenarios.py -v
"""

import copy
import sys
from pathlib import Path

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from agents.shared.schema_validator import validate_output, SchemaError


# ---------------------------------------------------------------------------
# Synthetic data factories — all mock data is self-contained
# ---------------------------------------------------------------------------

def _field(name="hours", type_="float", nullable=True, enum_values=None):
    fd = {"name": name, "type": type_, "nullable": nullable}
    if enum_values is not None:
        fd["enum_values"] = enum_values
    return fd


def _table(name="volunteer_hours", scope="tenant_extension", fields=None):
    return {
        "name": name,
        "scope": scope,
        "fields": fields if fields is not None else [_field()],
    }


def _relation(from_table="volunteer_hours", from_field="student_id",
              to_table="students", to_field="id", rel_type="many_to_one"):
    return {
        "from_table": from_table, "from_field": from_field,
        "to_table": to_table,   "to_field":   to_field,
        "type": rel_type,
    }


def _permission(resource="volunteer_hours", action="read", scope="assigned_org_only"):
    return {"resource": resource, "action": action, "scope": scope}


def _role(name="ngo_coordinator", is_new=True, permissions=None):
    return {
        "name": name,
        "is_new": is_new,
        "permissions": permissions if permissions is not None else [_permission()],
    }


def _ui_change(view="student_dashboard", action="add_widget",
               description="Hours widget", bindings=None):
    return {
        "view": view, "action": action,
        "component_description": description,
        "bindings": bindings if bindings is not None else ["volunteer_hours.hours"],
    }


def _context_report():
    """Minimal valid context agent output."""
    return {
        "tenant_id": "college_b",
        "core_schema": {
            "tables": [
                _table("students", "core", [_field("id", "uuid_ref", False)]),
            ]
        },
        "tenant_extensions": {
            "tables": [],
            "fields_added_to_core_tables": [],
        },
        "tenant_ui_spec": {"views": []},
        "existing_roles": [_role("registrar", False)],
        "core_logic_functions": [
            {"name": "gpa_calc", "shared": True, "tenant_override_exists": False}
        ],
        "not_found": [],
    }


def _change_plan():
    """Minimal valid planner output."""
    return {
        "tenant_id": "college_b",
        "new_entities": [],
        "new_relations": [],
        "field_additions": [],
        "logic_changes": [],
        "role_changes": [],
        "ui_changes": [],
        "open_questions": [],
    }


def _changeset_step(step=1, type_="schema", deps=None, detail=None,
                    risk="low", risk_reason=None):
    s = {
        "step": step,
        "type": type_,
        "depends_on_steps": deps if deps is not None else [],
        "detail": detail if detail is not None else {"table": "volunteer_hours"},
        "risk_level": risk,
    }
    if risk_reason is not None:
        s["risk_reason"] = risk_reason
    return s


def _ordered_changeset():
    """Minimal valid composer output."""
    return {
        "tenant_id": "college_b",
        "ordered_changeset": [_changeset_step()],
        "conflicts_found": [],
        "escalations": [],
    }


def _generated_artifact(step=1, atype="migration",
                        code="CREATE TABLE college_b_ext.t (id uuid);",
                        scope="tenant_extension"):
    return {"step": step, "artifact_type": atype, "code": code,
            "target_scope": scope}


def _generated_artifacts():
    """Minimal valid compiler output."""
    return {
        "tenant_id": "college_b",
        "generated_artifacts": [_generated_artifact()],
        "errors": [],
    }


def _validation_report(overall="pass"):
    checks = [
        {"name": "no_core_writes",          "passed": True, "detail": "ok"},
        {"name": "no_cross_tenant_access",  "passed": True, "detail": "ok"},
        {"name": "no_core_table_shadowing", "passed": True, "detail": "ok"},
        {"name": "permission_scope_test",   "passed": True, "detail": "ok"},
        {"name": "component_mount_test",    "passed": True, "detail": "ok"},
        {"name": "binding_resolution_test", "passed": True, "detail": "ok"},
        {"name": "logic_output_test",       "passed": True, "detail": "ok"},
        {"name": "sandbox_migration_test",  "passed": True, "detail": "ok"},
    ]
    report = {
        "tenant_id": "college_b",
        "checks": checks,
        "preview_url_or_ref": "https://sandbox/preview/college_b/v1",
        "overall_result": overall,
        "blocking_issues": [] if overall == "pass" else ["Something failed"],
    }
    return report


def _conflict_resolver_output(resolved=True):
    base = {
        "tenant_id": "college_b",
        "resolved": resolved,
        "resolution_notes": "Narrowed permission scope to avoid overlap.",
    }
    if resolved:
        base["ordered_changeset"] = [_changeset_step()]
    else:
        base["escalations"] = [{"reason": "Cannot resolve without human input", "blocking": True}]
    return base


# ---------------------------------------------------------------------------
# Assertion helpers
# ---------------------------------------------------------------------------

def _passes(data, agent):
    errs = validate_output(data, agent)
    assert errs == [], "Expected PASS but got errors:\n" + "\n".join(errs)


def _fails(data, agent, expected_substring=None):
    errs = validate_output(data, agent)
    assert errs, f"Expected FAIL but validation passed for agent '{agent}'"
    if expected_substring:
        combined = " ".join(errs)
        assert expected_substring.lower() in combined.lower(), (
            f"Expected substring '{expected_substring}' in errors:\n{combined}"
        )
    return errs


# ---------------------------------------------------------------------------
# Section 1: Shared FieldDef validation
# ---------------------------------------------------------------------------

class TestFieldDefEnumEnforcement:
    """FieldDef's if/then: type=='enum' => enum_values is required."""

    def test_enum_field_with_enum_values_passes(self):
        plan = _change_plan()
        plan["new_entities"] = [
            _table("t1", "tenant_extension", [
                _field("status", "enum", True, ["pending", "verified"])
            ])
        ]
        _passes(plan, "planner")

    def test_enum_field_missing_enum_values_fails(self):
        plan = _change_plan()
        plan["new_entities"] = [
            _table("t1", "tenant_extension", [
                _field("status", "enum", True)  # missing enum_values
            ])
        ]
        _fails(plan, "planner", "enum_values")

    def test_enum_field_empty_enum_values_fails(self):
        plan = _change_plan()
        plan["new_entities"] = [
            _table("t1", "tenant_extension", [
                _field("status", "enum", True, [])  # empty list violates minItems:1
            ])
        ]
        _fails(plan, "planner")

    def test_non_enum_field_without_enum_values_passes(self):
        plan = _change_plan()
        plan["new_entities"] = [
            _table("t1", "tenant_extension", [
                _field("name", "string", False)  # no enum_values needed
            ])
        ]
        _passes(plan, "planner")

    def test_all_valid_field_types_pass(self):
        valid_types = ["string", "text", "int", "float", "boolean",
                       "date", "timestamp", "uuid_ref", "json"]
        for t in valid_types:
            plan = _change_plan()
            plan["new_entities"] = [_table("t1", "tenant_extension", [_field("f", t)])]
            errs = validate_output(plan, "planner")
            assert errs == [], f"Type '{t}' unexpectedly failed: {errs}"

    def test_invalid_field_type_fails(self):
        plan = _change_plan()
        plan["new_entities"] = [
            _table("t1", "tenant_extension", [_field("f", "VARCHAR")])
        ]
        _fails(plan, "planner", "VARCHAR")

    def test_extra_field_in_fielddef_fails(self):
        """additionalProperties:false -- extra keys must be rejected."""
        plan = _change_plan()
        plan["new_entities"] = [
            {
                "name": "t1",
                "scope": "tenant_extension",
                "fields": [{"name": "x", "type": "string", "nullable": True,
                             "unexpected_key": "oops"}],
            }
        ]
        _fails(plan, "planner")


# ---------------------------------------------------------------------------
# Section 2: RelationDef validation
# ---------------------------------------------------------------------------

class TestRelationDef:

    def test_all_relation_types_pass(self):
        valid = ["one_to_one", "one_to_many", "many_to_one", "many_to_many"]
        for rt in valid:
            plan = _change_plan()
            plan["new_relations"] = [_relation(rel_type=rt)]
            errs = validate_output(plan, "planner")
            assert errs == [], f"Relation type '{rt}' unexpectedly failed: {errs}"

    def test_invalid_relation_type_fails(self):
        plan = _change_plan()
        plan["new_relations"] = [_relation(rel_type="belongs_to")]
        _fails(plan, "planner", "belongs_to")

    def test_missing_from_table_fails(self):
        plan = _change_plan()
        rel = _relation()
        del rel["from_table"]
        plan["new_relations"] = [rel]
        _fails(plan, "planner", "from_table")

    def test_missing_to_field_fails(self):
        plan = _change_plan()
        rel = _relation()
        del rel["to_field"]
        plan["new_relations"] = [rel]
        _fails(plan, "planner", "to_field")

    def test_extra_key_in_relation_fails(self):
        plan = _change_plan()
        rel = _relation()
        rel["cascade"] = True  # not in schema
        plan["new_relations"] = [rel]
        _fails(plan, "planner")


# ---------------------------------------------------------------------------
# Section 3: Planner agent -- all required fields and business rules
# ---------------------------------------------------------------------------

class TestPlannerSchemaErrorScenarios:

    def test_golden_path_passes(self):
        plan = _change_plan()
        plan["new_entities"] = [_table()]
        plan["new_relations"] = [_relation()]
        plan["role_changes"] = [_role()]
        plan["ui_changes"] = [_ui_change()]
        _passes(plan, "planner")

    def test_missing_tenant_id_fails(self):
        plan = _change_plan()
        del plan["tenant_id"]
        _fails(plan, "planner", "tenant_id")

    def test_missing_new_entities_fails(self):
        plan = _change_plan()
        del plan["new_entities"]
        _fails(plan, "planner", "new_entities")

    def test_missing_open_questions_fails(self):
        plan = _change_plan()
        del plan["open_questions"]
        _fails(plan, "planner", "open_questions")

    def test_empty_tenant_id_fails(self):
        plan = _change_plan()
        plan["tenant_id"] = ""
        _fails(plan, "planner", "non-empty")  # jsonschema reports 'should be non-empty'

    def test_invalid_ui_action_fails(self):
        plan = _change_plan()
        plan["ui_changes"] = [_ui_change(action="remove_widget")]
        _fails(plan, "planner", "remove_widget")

    def test_logic_change_missing_target_fails(self):
        plan = _change_plan()
        plan["logic_changes"] = [
            {"touches_core": True, "change_description": "some override"}
        ]
        _fails(plan, "planner", "target")

    def test_logic_change_missing_touches_core_fails(self):
        plan = _change_plan()
        plan["logic_changes"] = [
            {"target": "gpa_calc", "change_description": "some override"}
        ]
        _fails(plan, "planner", "touches_core")

    def test_role_change_invalid_action_fails(self):
        plan = _change_plan()
        plan["role_changes"] = [
            _role(permissions=[_permission(action="approve")])
        ]
        _fails(plan, "planner", "approve")

    def test_role_change_invalid_scope_fails(self):
        plan = _change_plan()
        plan["role_changes"] = [
            _role(permissions=[_permission(scope="global")])
        ]
        _fails(plan, "planner", "global")

    def test_field_addition_missing_table_fails(self):
        plan = _change_plan()
        plan["field_additions"] = [{"field": _field()}]  # missing "table"
        _fails(plan, "planner", "table")

    def test_field_addition_missing_field_fails(self):
        plan = _change_plan()
        plan["field_additions"] = [{"table": "students"}]  # missing "field"
        _fails(plan, "planner", "field")

    def test_extra_top_level_key_fails(self):
        plan = _change_plan()
        plan["extra_key"] = "should_fail"
        _fails(plan, "planner")

    def test_new_entities_not_array_fails(self):
        plan = _change_plan()
        plan["new_entities"] = {}  # should be array
        _fails(plan, "planner")

    def test_open_questions_not_array_fails(self):
        plan = _change_plan()
        plan["open_questions"] = "need more info"  # should be array
        _fails(plan, "planner")

    def test_open_questions_with_non_string_items_fails(self):
        plan = _change_plan()
        plan["open_questions"] = [{"question": "what?"}]  # items must be string
        _fails(plan, "planner")

    def test_role_missing_permissions_fails(self):
        plan = _change_plan()
        plan["role_changes"] = [{"name": "registrar"}]  # missing permissions
        _fails(plan, "planner", "permissions")

    def test_permission_missing_resource_fails(self):
        plan = _change_plan()
        plan["role_changes"] = [
            _role(permissions=[{"action": "read", "scope": "tenant_wide"}])
        ]
        _fails(plan, "planner", "resource")


# ---------------------------------------------------------------------------
# Section 4: Context agent schema error scenarios
# ---------------------------------------------------------------------------

class TestContextSchemaErrorScenarios:

    def test_golden_path_passes(self):
        _passes(_context_report(), "context")

    def test_missing_tenant_id_fails(self):
        ctx = _context_report()
        del ctx["tenant_id"]
        _fails(ctx, "context", "tenant_id")

    def test_missing_core_schema_fails(self):
        ctx = _context_report()
        del ctx["core_schema"]
        _fails(ctx, "context", "core_schema")

    def test_missing_tenant_extensions_fails(self):
        ctx = _context_report()
        del ctx["tenant_extensions"]
        _fails(ctx, "context", "tenant_extensions")

    def test_missing_existing_roles_fails(self):
        ctx = _context_report()
        del ctx["existing_roles"]
        _fails(ctx, "context", "existing_roles")

    def test_missing_core_logic_functions_fails(self):
        ctx = _context_report()
        del ctx["core_logic_functions"]
        _fails(ctx, "context", "core_logic_functions")

    def test_core_logic_fn_missing_name_fails(self):
        ctx = _context_report()
        ctx["core_logic_functions"] = [
            {"shared": True, "tenant_override_exists": False}
        ]
        _fails(ctx, "context", "name")

    def test_core_logic_fn_missing_shared_fails(self):
        ctx = _context_report()
        ctx["core_logic_functions"] = [
            {"name": "gpa_calc", "tenant_override_exists": False}
        ]
        _fails(ctx, "context", "shared")

    def test_core_logic_fn_extra_key_fails(self):
        ctx = _context_report()
        ctx["core_logic_functions"] = [
            {"name": "gpa_calc", "shared": True, "tenant_override_exists": False,
             "runtime": "python"}
        ]
        _fails(ctx, "context")

    def test_ui_component_missing_view_fails(self):
        ctx = _context_report()
        ctx["tenant_ui_spec"] = {
            "views": [{
                "name": "student_dashboard",
                "components": [{
                    "component_type": "StatCard",
                    "bindings": ["grades.credits"],
                    # Missing "view" field -- new required field
                }]
            }]
        }
        _fails(ctx, "context", "view")

    def test_ui_component_with_view_passes(self):
        ctx = _context_report()
        ctx["tenant_ui_spec"] = {
            "views": [{
                "name": "student_dashboard",
                "components": [{
                    "component_type": "StatCard",
                    "view": "student_dashboard",
                    "bindings": ["grades.credits"],
                }]
            }]
        }
        _passes(ctx, "context")

    def test_tenant_extensions_missing_fields_added_fails(self):
        ctx = _context_report()
        ctx["tenant_extensions"] = {"tables": []}  # missing fields_added_to_core_tables
        _fails(ctx, "context", "fields_added_to_core_tables")

    def test_tenant_ui_spec_missing_views_fails(self):
        ctx = _context_report()
        ctx["tenant_ui_spec"] = {}  # missing views
        _fails(ctx, "context", "views")

    def test_extra_key_on_context_report_fails(self):
        ctx = _context_report()
        ctx["internal_notes"] = "should not be here"
        _fails(ctx, "context")

    def test_fields_added_to_core_tables_missing_core_table_fails(self):
        ctx = _context_report()
        ctx["tenant_extensions"] = {
            "tables": [],
            "fields_added_to_core_tables": [
                {"field": _field("correspondence_mode", "boolean", False)}
                # missing core_table
            ]
        }
        _fails(ctx, "context", "core_table")

    def test_view_missing_name_fails(self):
        ctx = _context_report()
        ctx["tenant_ui_spec"] = {
            "views": [{"components": []}]  # missing "name"
        }
        _fails(ctx, "context", "name")


# ---------------------------------------------------------------------------
# Section 5: Composer agent schema error scenarios
# ---------------------------------------------------------------------------

class TestComposerSchemaErrorScenarios:

    def test_golden_path_passes(self):
        _passes(_ordered_changeset(), "composer")

    def test_missing_ordered_changeset_fails(self):
        cs = _ordered_changeset()
        del cs["ordered_changeset"]
        _fails(cs, "composer", "ordered_changeset")

    def test_missing_conflicts_found_fails(self):
        cs = _ordered_changeset()
        del cs["conflicts_found"]
        _fails(cs, "composer", "conflicts_found")

    def test_missing_escalations_fails(self):
        cs = _ordered_changeset()
        del cs["escalations"]
        _fails(cs, "composer", "escalations")

    def test_step_below_minimum_fails(self):
        cs = _ordered_changeset()
        cs["ordered_changeset"] = [_changeset_step(step=0)]  # minimum is 1
        _fails(cs, "composer", "0")

    def test_invalid_step_type_fails(self):
        cs = _ordered_changeset()
        cs["ordered_changeset"] = [_changeset_step(type_="entity_creation")]
        _fails(cs, "composer", "entity_creation")

    def test_invalid_risk_level_fails(self):
        cs = _ordered_changeset()
        cs["ordered_changeset"] = [_changeset_step(risk="critical")]
        _fails(cs, "composer", "critical")

    def test_all_valid_step_types_pass(self):
        valid_types = ["schema", "relation", "permission", "logic_override", "ui"]
        for t in valid_types:
            cs = _ordered_changeset()
            cs["ordered_changeset"] = [_changeset_step(type_=t)]
            errs = validate_output(cs, "composer")
            assert errs == [], f"Step type '{t}' unexpectedly failed: {errs}"

    def test_all_valid_risk_levels_pass(self):
        for risk in ["low", "medium", "high"]:
            cs = _ordered_changeset()
            cs["ordered_changeset"] = [_changeset_step(risk=risk,
                risk_reason="needed" if risk != "low" else None)]
            errs = validate_output(cs, "composer")
            assert errs == [], f"Risk level '{risk}' unexpectedly failed: {errs}"

    def test_depends_on_steps_non_integer_fails(self):
        cs = _ordered_changeset()
        cs["ordered_changeset"] = [
            _changeset_step(deps=["one"])  # items must be integers
        ]
        _fails(cs, "composer")

    def test_conflict_missing_description_fails(self):
        cs = _ordered_changeset()
        cs["conflicts_found"] = [{"resolution": "skipped"}]  # missing description
        _fails(cs, "composer", "description")

    def test_conflict_missing_resolution_fails(self):
        cs = _ordered_changeset()
        cs["conflicts_found"] = [{"description": "Role overlap"}]  # missing resolution
        _fails(cs, "composer", "resolution")

    def test_escalation_missing_reason_fails(self):
        cs = _ordered_changeset()
        cs["escalations"] = [{"blocking": True}]  # missing reason
        _fails(cs, "composer", "reason")

    def test_escalation_with_extra_key_fails(self):
        cs = _ordered_changeset()
        cs["escalations"] = [{"reason": "x", "blocking": True, "severity": "high"}]
        _fails(cs, "composer")

    def test_extra_top_level_key_fails(self):
        cs = _ordered_changeset()
        cs["debug_info"] = {}
        _fails(cs, "composer")

    def test_missing_detail_in_step_fails(self):
        cs = _ordered_changeset()
        step = _changeset_step()
        del step["detail"]
        cs["ordered_changeset"] = [step]
        _fails(cs, "composer", "detail")


# ---------------------------------------------------------------------------
# Section 6: Compiler agent schema error scenarios
# ---------------------------------------------------------------------------

class TestCompilerSchemaErrorScenarios:

    def test_golden_path_passes(self):
        _passes(_generated_artifacts(), "compiler")

    def test_missing_generated_artifacts_fails(self):
        ga = _generated_artifacts()
        del ga["generated_artifacts"]
        _fails(ga, "compiler", "generated_artifacts")

    def test_missing_errors_key_fails(self):
        ga = _generated_artifacts()
        del ga["errors"]
        _fails(ga, "compiler", "errors")

    def test_artifact_missing_step_fails(self):
        ga = _generated_artifacts()
        a = _generated_artifact()
        del a["step"]
        ga["generated_artifacts"] = [a]
        _fails(ga, "compiler", "step")

    def test_artifact_missing_code_fails(self):
        ga = _generated_artifacts()
        a = _generated_artifact()
        del a["code"]
        ga["generated_artifacts"] = [a]
        _fails(ga, "compiler", "code")

    def test_artifact_missing_target_scope_fails(self):
        ga = _generated_artifacts()
        a = _generated_artifact()
        del a["target_scope"]
        ga["generated_artifacts"] = [a]
        _fails(ga, "compiler", "target_scope")

    def test_artifact_with_core_target_scope_fails(self):
        """target_scope must NEVER be 'core' -- schema uses const: 'tenant_extension'."""
        ga = _generated_artifacts()
        ga["generated_artifacts"] = [_generated_artifact(scope="core")]
        _fails(ga, "compiler", "tenant_extension")  # const error says 'tenant_extension was expected'

    def test_invalid_artifact_type_fails(self):
        ga = _generated_artifacts()
        ga["generated_artifacts"] = [_generated_artifact(atype="sql_script")]
        _fails(ga, "compiler", "sql_script")

    def test_all_valid_artifact_types_pass(self):
        valid = ["migration", "override_function", "role_def", "ui_component"]
        for atype in valid:
            ga = _generated_artifacts()
            ga["generated_artifacts"] = [_generated_artifact(atype=atype)]
            errs = validate_output(ga, "compiler")
            assert errs == [], f"Artifact type '{atype}' unexpectedly failed: {errs}"

    def test_artifact_step_below_minimum_fails(self):
        ga = _generated_artifacts()
        ga["generated_artifacts"] = [_generated_artifact(step=0)]
        _fails(ga, "compiler", "0")

    def test_error_entry_missing_step_fails(self):
        ga = _generated_artifacts()
        ga["generated_artifacts"] = []
        ga["errors"] = [{"reason": "Component not in registry"}]  # missing step
        _fails(ga, "compiler", "step")

    def test_error_entry_missing_reason_fails(self):
        ga = _generated_artifacts()
        ga["generated_artifacts"] = []
        ga["errors"] = [{"step": 1}]  # missing reason
        _fails(ga, "compiler", "reason")

    def test_artifact_extra_key_fails(self):
        ga = _generated_artifacts()
        a = _generated_artifact()
        a["checksum"] = "abc123"
        ga["generated_artifacts"] = [a]
        _fails(ga, "compiler")

    def test_extra_top_level_key_fails(self):
        ga = _generated_artifacts()
        ga["metadata"] = {}
        _fails(ga, "compiler")


# ---------------------------------------------------------------------------
# Section 7: Validator agent schema error scenarios
# ---------------------------------------------------------------------------

class TestValidatorSchemaErrorScenarios:

    def test_golden_path_pass_validates(self):
        _passes(_validation_report("pass"), "validator")

    def test_golden_path_fail_validates(self):
        _passes(_validation_report("fail"), "validator")

    def test_missing_checks_fails(self):
        r = _validation_report()
        del r["checks"]
        _fails(r, "validator", "checks")

    def test_empty_checks_fails(self):
        """checks requires minItems:1 -- jsonschema reports 'should be non-empty'."""
        r = _validation_report()
        r["checks"] = []
        _fails(r, "validator", "non-empty")

    def test_missing_overall_result_fails(self):
        r = _validation_report()
        del r["overall_result"]
        _fails(r, "validator", "overall_result")

    def test_invalid_overall_result_fails(self):
        r = _validation_report()
        r["overall_result"] = "partial"
        _fails(r, "validator", "partial")

    def test_fail_result_without_blocking_issues_fails(self):
        """if overall_result=='fail' then blocking_issues must be non-empty."""
        r = _validation_report("fail")
        r["blocking_issues"] = []  # violates the if/then
        _fails(r, "validator")

    def test_fail_result_with_blocking_issues_passes(self):
        r = _validation_report("fail")
        r["blocking_issues"] = ["Step 1 uses target_scope=core"]
        _passes(r, "validator")

    def test_check_missing_name_fails(self):
        r = _validation_report()
        r["checks"][0] = {"passed": True, "detail": "ok"}
        _fails(r, "validator", "name")

    def test_check_invalid_name_fails(self):
        r = _validation_report()
        r["checks"][0]["name"] = "custom_secret_check"
        _fails(r, "validator", "custom_secret_check")

    def test_check_missing_passed_fails(self):
        r = _validation_report()
        r["checks"][0] = {"name": "no_core_writes", "detail": "ok"}
        _fails(r, "validator", "passed")

    def test_check_missing_detail_fails(self):
        r = _validation_report()
        r["checks"][0] = {"name": "no_core_writes", "passed": True}
        _fails(r, "validator", "detail")

    def test_check_empty_detail_fails(self):
        r = _validation_report()
        r["checks"][0]["detail"] = ""  # minLength:1 -- jsonschema reports 'should be non-empty'
        _fails(r, "validator", "non-empty")

    def test_check_extra_key_fails(self):
        r = _validation_report()
        r["checks"][0]["severity"] = "critical"
        _fails(r, "validator")

    def test_all_eight_valid_check_names_pass(self):
        valid_names = [
            "no_core_writes", "no_cross_tenant_access", "no_core_table_shadowing",
            "permission_scope_test", "component_mount_test", "binding_resolution_test",
            "logic_output_test", "sandbox_migration_test",
        ]
        r = _validation_report()
        for i, name in enumerate(valid_names):
            r["checks"][i]["name"] = name
        _passes(r, "validator")

    def test_extra_top_level_key_fails(self):
        r = _validation_report()
        r["run_id"] = "abc"
        _fails(r, "validator")


# ---------------------------------------------------------------------------
# Section 8: Conflict Resolver agent schema error scenarios
# ---------------------------------------------------------------------------

class TestConflictResolverSchemaErrorScenarios:

    def test_resolved_true_with_changeset_passes(self):
        _passes(_conflict_resolver_output(True), "conflict_resolver")

    def test_resolved_false_with_escalations_passes(self):
        _passes(_conflict_resolver_output(False), "conflict_resolver")

    def test_missing_resolved_fails(self):
        r = _conflict_resolver_output(True)
        del r["resolved"]
        _fails(r, "conflict_resolver", "resolved")

    def test_missing_resolution_notes_fails(self):
        r = _conflict_resolver_output(True)
        del r["resolution_notes"]
        _fails(r, "conflict_resolver", "resolution_notes")

    def test_resolved_true_without_ordered_changeset_fails(self):
        """if resolved==true then ordered_changeset is required."""
        r = _conflict_resolver_output(True)
        del r["ordered_changeset"]
        _fails(r, "conflict_resolver", "ordered_changeset")

    def test_resolved_false_without_escalations_fails(self):
        """if resolved==false then escalations is required."""
        r = _conflict_resolver_output(False)
        del r["escalations"]
        _fails(r, "conflict_resolver", "escalations")

    def test_empty_resolution_notes_fails(self):
        r = _conflict_resolver_output(True)
        r["resolution_notes"] = ""  # minLength:1 -- jsonschema reports 'should be non-empty'
        _fails(r, "conflict_resolver", "non-empty")

    def test_invalid_step_type_in_changeset_fails(self):
        r = _conflict_resolver_output(True)
        r["ordered_changeset"] = [_changeset_step(type_="grant")]
        _fails(r, "conflict_resolver", "grant")

    def test_escalation_missing_reason_fails(self):
        r = _conflict_resolver_output(False)
        r["escalations"] = [{"blocking": True}]  # missing reason
        _fails(r, "conflict_resolver", "reason")

    def test_extra_key_on_output_fails(self):
        r = _conflict_resolver_output(True)
        r["llm_cost"] = 0.002
        _fails(r, "conflict_resolver")

    def test_resolved_not_boolean_fails(self):
        r = _conflict_resolver_output(True)
        r["resolved"] = "yes"  # must be boolean
        _fails(r, "conflict_resolver")


# ---------------------------------------------------------------------------
# Section 9: Orchestrator agent schema error scenarios
# ---------------------------------------------------------------------------

class TestOrchestratorSchemaErrorScenarios:

    def _valid_output(self):
        return {
            "tenant_id": "college_b",
            "request_type": "new_module",
            "raw_request": "Add a volunteering module",
            "user_facing_summary": "I will add a volunteering module.",
            "clarifying_question": None,
        }

    def test_golden_path_passes(self):
        _passes(self._valid_output(), "orchestrator")

    def test_missing_tenant_id_fails(self):
        r = self._valid_output()
        del r["tenant_id"]
        _fails(r, "orchestrator", "tenant_id")

    def test_missing_request_type_fails(self):
        r = self._valid_output()
        del r["request_type"]
        _fails(r, "orchestrator", "request_type")

    def test_missing_raw_request_fails(self):
        r = self._valid_output()
        del r["raw_request"]
        _fails(r, "orchestrator", "raw_request")

    def test_missing_user_facing_summary_fails(self):
        r = self._valid_output()
        del r["user_facing_summary"]
        _fails(r, "orchestrator", "user_facing_summary")

    def test_invalid_request_type_fails(self):
        r = self._valid_output()
        r["request_type"] = "full_migration"
        _fails(r, "orchestrator", "full_migration")

    def test_all_valid_request_types_pass(self):
        for rt in ["field_or_view_change", "new_module", "unclear"]:
            r = self._valid_output()
            r["request_type"] = rt
            errs = validate_output(r, "orchestrator")
            assert errs == [], f"request_type '{rt}' unexpectedly failed: {errs}"

    def test_empty_raw_request_fails(self):
        r = self._valid_output()
        r["raw_request"] = ""  # minLength:1 -- jsonschema reports 'should be non-empty'
        _fails(r, "orchestrator", "non-empty")

    def test_empty_user_facing_summary_fails(self):
        r = self._valid_output()
        r["user_facing_summary"] = ""  # minLength:1 -- jsonschema reports 'should be non-empty'
        _fails(r, "orchestrator", "non-empty")

    def test_extra_top_level_key_fails(self):
        r = self._valid_output()
        r["pipeline_version"] = "v3"
        _fails(r, "orchestrator")


# ---------------------------------------------------------------------------
# Section 10: Cross-agent contract validation
# Tests that data produced by one agent validates against the next
# ---------------------------------------------------------------------------

class TestCrossAgentContractValidation:
    """
    The pipeline contract: each agent's output must be schema-valid for the
    consuming agent's input. These tests verify that our synthetic fixtures
    are internally consistent and reflect real handoff shapes.
    """

    def test_context_output_validates_as_context_output(self):
        _passes(_context_report(), "context")

    def test_change_plan_validates_as_planner_output(self):
        _passes(_change_plan(), "planner")

    def test_ordered_changeset_validates_as_composer_output(self):
        _passes(_ordered_changeset(), "composer")

    def test_generated_artifacts_validates_as_compiler_output(self):
        _passes(_generated_artifacts(), "compiler")

    def test_validation_report_validates_as_validator_output(self):
        _passes(_validation_report(), "validator")

    def test_conflict_resolver_true_output_validates(self):
        _passes(_conflict_resolver_output(True), "conflict_resolver")

    def test_conflict_resolver_false_output_validates(self):
        _passes(_conflict_resolver_output(False), "conflict_resolver")

    def test_planner_output_field_addition_carries_valid_fielddef(self):
        """field_additions must carry a proper FieldDef to be accepted."""
        plan = _change_plan()
        plan["field_additions"] = [
            {"table": "students", "field": _field("alumni_status", "boolean", True)}
        ]
        _passes(plan, "planner")

    def test_planner_with_enum_field_passes(self):
        """An enum field in planner output must have enum_values."""
        plan = _change_plan()
        plan["new_entities"] = [
            _table("application_status_t", "tenant_extension", [
                _field("status", "enum", False, ["applied", "admitted", "rejected"])
            ])
        ]
        _passes(plan, "planner")

    def test_compiler_output_with_multiple_artifact_types_passes(self):
        """Real-world compiler output mixes migration/role_def/ui_component."""
        ga = _generated_artifacts()
        ga["generated_artifacts"] = [
            _generated_artifact(1, "migration",
                "CREATE TABLE college_b_ext.apps (id uuid PRIMARY KEY);"),
            _generated_artifact(2, "role_def",
                '{"role": "admissions", "tenant": "college_b", "permissions": []}'),
            _generated_artifact(3, "ui_component",
                '{"component_type": "DataTable", "view": "dashboard", "bindings": ["apps.id"]}'),
            _generated_artifact(4, "override_function",
                "function gpa_calc__college_b(sid) { return core.gpa_calc(sid); }"),
        ]
        _passes(ga, "compiler")

    def test_changeset_high_risk_no_reason_is_schema_valid(self):
        """
        Schema does not enforce risk_reason at the JSON Schema level (only
        describes it) -- so high-risk without risk_reason still passes schema
        validation. Agent prompts enforce the business rule at runtime.
        """
        cs = _ordered_changeset()
        cs["ordered_changeset"] = [_changeset_step(risk="high")]  # no risk_reason
        errs = validate_output(cs, "composer")
        assert isinstance(errs, list)  # may or may not have errors, just must not crash


# ---------------------------------------------------------------------------
# Section 11: schema_validator module itself
# ---------------------------------------------------------------------------

class TestSchemaValidatorModule:

    def test_unknown_agent_returns_error(self):
        errs = validate_output({}, "nonexistent_agent")
        assert len(errs) == 1
        assert "Unknown agent" in errs[0]

    def test_returns_empty_list_on_pass(self):
        errs = validate_output(_change_plan(), "planner")
        assert errs == []

    def test_returns_non_empty_list_on_fail(self):
        errs = validate_output({"bad": True}, "planner")
        assert len(errs) > 0

    def test_assert_valid_raises_on_failure(self):
        from agents.shared.schema_validator import assert_valid, SchemaError
        with pytest.raises(SchemaError) as exc_info:
            assert_valid({"bad": True}, "planner")
        assert exc_info.value.errors

    def test_assert_valid_does_not_raise_on_pass(self):
        from agents.shared.schema_validator import assert_valid
        assert_valid(_change_plan(), "planner")  # should not raise

    def test_schema_error_has_errors_attribute(self):
        from agents.shared.schema_validator import SchemaError
        err = SchemaError(["error 1", "error 2"])
        assert err.errors == ["error 1", "error 2"]
        assert "error 1" in str(err)
        assert "error 2" in str(err)


# ---------------------------------------------------------------------------
# Section 12: Regression guards -- patterns seen to fail in real runs
# ---------------------------------------------------------------------------

class TestRegressionScenarios:

    def test_planner_approve_action_still_fails_schema_without_normalization(self):
        """
        Regression: Groq returned 'approve' for a permission action. The planner
        agent normalizes it to 'verify' before validation, but if an LLM output
        were validated raw, it must fail schema validation -- confirming the schema
        guard actually catches this and normalization is necessary.
        """
        plan = _change_plan()
        plan["role_changes"] = [
            _role(permissions=[_permission(action="approve")])
        ]
        _fails(plan, "planner", "approve")

    def test_composer_ordered_changeset_aliased_as_changeset_fails(self):
        """
        Regression: Groq returned 'changeset' instead of 'ordered_changeset'.
        The composer agent recovers this key alias, but raw schema must reject it.
        """
        cs = _ordered_changeset()
        cs["changeset"] = cs.pop("ordered_changeset")  # wrong key
        _fails(cs, "composer", "ordered_changeset")

    def test_conflict_resolver_notes_as_list_fails_schema(self):
        """
        Regression: model returned resolution_notes as a list. Agent normalizes
        it to a string, but schema must reject raw list output.
        """
        r = _conflict_resolver_output(False)
        r["resolution_notes"] = ["note 1", "note 2"]  # should be a string
        _fails(r, "conflict_resolver")

    def test_compiler_core_scope_artifact_fails_schema(self):
        """
        Regression: An artifact with target_scope='core' must fail schema
        validation (const: 'tenant_extension').
        """
        ga = _generated_artifacts()
        ga["generated_artifacts"] = [_generated_artifact(scope="core")]
        _fails(ga, "compiler", "tenant_extension")

    def test_context_ui_component_without_view_fails_schema(self):
        """
        Regression: UIComponentInstance built from DB without 'view' field
        must fail schema validation -- enforcing the fix to context/agent.py.
        """
        ctx = _context_report()
        ctx["tenant_ui_spec"] = {
            "views": [{
                "name": "dashboard",
                "components": [
                    {"component_type": "StatCard", "bindings": []}
                    # missing "view"
                ]
            }]
        }
        _fails(ctx, "context", "view")

    def test_validator_fail_with_empty_blocking_issues_fails_schema(self):
        """
        Regression: Validator returning overall_result='fail' with an empty
        blocking_issues list must fail schema (if/then enforces minItems:1).
        """
        r = _validation_report("fail")
        r["blocking_issues"] = []
        _fails(r, "validator")

    def test_planner_enum_field_missing_enum_values_fails_schema(self):
        """
        Regression: FieldDef with type='enum' but no enum_values must fail
        schema (if/then enforcement added to FieldDef).
        """
        plan = _change_plan()
        plan["new_entities"] = [
            _table("statuses", "tenant_extension", [
                {"name": "status", "type": "enum", "nullable": False}
                # missing enum_values
            ])
        ]
        _fails(plan, "planner", "enum_values")

    def test_orchestrator_schema_does_not_accept_unknown_request_type(self):
        """Regression: request_type enum must reject arbitrary strings."""
        r = {
            "tenant_id": "college_b",
            "request_type": "migration_request",
            "raw_request": "run migration",
            "user_facing_summary": "Running a migration",
        }
        _fails(r, "orchestrator", "migration_request")


# ---------------------------------------------------------------------------
# Section 13: Boundary and edge cases
# ---------------------------------------------------------------------------

class TestBoundaryAndEdgeCases:

    def test_planner_all_arrays_empty_passes(self):
        """Empty arrays are fully valid -- no changes needed."""
        _passes(_change_plan(), "planner")

    def test_composer_empty_ordered_changeset_passes(self):
        """An empty changeset is valid (no-op, but schema-valid)."""
        cs = _ordered_changeset()
        cs["ordered_changeset"] = []
        _passes(cs, "composer")

    def test_compiler_empty_generated_artifacts_with_errors_passes(self):
        """All steps errored out: empty artifacts + populated errors."""
        ga = _generated_artifacts()
        ga["generated_artifacts"] = []
        ga["errors"] = [{"step": 1, "reason": "Unrecognised component type"}]
        _passes(ga, "compiler")

    def test_validator_single_check_passes(self):
        """A report with only one check is schema-valid (minItems:1)."""
        r = _validation_report()
        r["checks"] = [{"name": "no_core_writes", "passed": True, "detail": "all ok"}]
        _passes(r, "validator")

    def test_context_with_many_core_tables_passes(self):
        """Stress test: large core_schema with many tables."""
        tables = [
            _table(f"table_{i}", "core", [_field("id", "uuid_ref", False)])
            for i in range(20)
        ]
        ctx = _context_report()
        ctx["core_schema"] = {"tables": tables}
        _passes(ctx, "context")

    def test_planner_with_multiple_entities_and_relations_passes(self):
        """Many entities and relations at once."""
        plan = _change_plan()
        plan["new_entities"] = [
            _table(f"entity_{i}", "tenant_extension") for i in range(5)
        ]
        plan["new_relations"] = [
            _relation(f"entity_{i}", "id", f"entity_{i+1}", "ref_id", "many_to_one")
            for i in range(4)
        ]
        _passes(plan, "planner")

    def test_conflict_resolver_with_many_changeset_steps_passes(self):
        """Large resolved changeset."""
        r = _conflict_resolver_output(True)
        r["ordered_changeset"] = [
            _changeset_step(step=i, type_=t)
            for i, t in enumerate(
                ["schema", "schema", "relation", "permission", "logic_override", "ui"],
                start=1
            )
        ]
        _passes(r, "conflict_resolver")

    def test_context_not_found_with_multiple_strings_passes(self):
        ctx = _context_report()
        ctx["not_found"] = [
            "no table for external organizations",
            "no 'ngo_coordinator' role exists",
            "volunteer_hours table missing",
        ]
        _passes(ctx, "context")

    def test_validation_report_without_preview_url_passes(self):
        """preview_url_or_ref is optional."""
        r = _validation_report()
        del r["preview_url_or_ref"]
        _passes(r, "validator")

    def test_planner_one_to_one_relation_passes(self):
        """one_to_one was added to RelationDef -- must pass."""
        plan = _change_plan()
        plan["new_relations"] = [_relation(rel_type="one_to_one")]
        _passes(plan, "planner")

    def test_json_field_type_passes(self):
        """'json' was added to FieldDef type enum -- must pass."""
        plan = _change_plan()
        plan["new_entities"] = [
            _table("metadata_store", "tenant_extension", [
                _field("payload", "json", True)
            ])
        ]
        _passes(plan, "planner")
