"""
tests/test_agent_resilience.py
--------------------------------
Regression and resilience tests ensuring pipeline agents and promoter
gracefully handle the failure modes encountered during custom module creation:
1. Empty/comment-only migrations do not fail with "can't execute an empty query"
2. Custom role permissions with tenant_wide write/delete are auto-narrowed to assigned_org_only
3. UI component types, bindings, and logic overrides are normalized to valid schemas
4. Planner and Composer normalize data types, relation synonyms, and auto-populate risk_reason
5. LLM extractor parses markdown code blocks and conversational preambles
6. Promoter auto-grants tenant_wide read permissions to 'faculty' on newly promoted extension tables
"""

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from agents.compiler.agent import _normalize_artifacts
from agents.composer.agent import _normalize_composer_output
from agents.planner.agent import _normalize_planner_output
from agents.shared.llm import _extract_json_payload
from agents.shared.migrations import apply_migration_artifacts


def test_empty_migration_artifacts_are_skipped():
    """Verify empty or comment-only migration SQL does not execute empty queries."""
    mock_conn = MagicMock()
    mock_cursor = MagicMock()
    mock_conn.cursor.return_value.__enter__.return_value = mock_cursor

    artifacts = [
        {
            "step": 1,
            "artifact_type": "migration",
            "code": "   -- just a comment\n\n;  ",
        },
        {
            "step": 2,
            "artifact_type": "migration",
            "code": "",
        },
        {
            "step": 3,
            "artifact_type": "migration",
            "code": "CREATE TABLE college_b_ext.parking_lots (id uuid);",
        },
    ]

    apply_migration_artifacts(mock_conn, "college_b", artifacts)

    # Only the non-empty statement should be executed (plus schema creation)
    executed_statements = [call[0][0] for call in mock_cursor.execute.call_args_list]
    assert any("CREATE SCHEMA" in stmt for stmt in executed_statements)
    assert any("CREATE TABLE college_b_ext.parking_lots" in stmt for stmt in executed_statements)
    # Ensure neither blank query nor comment-only was passed to cursor.execute
    for stmt in executed_statements:
        assert stmt.strip() not in ("", ";", "-- just a comment\n\n;  ")


def test_compiler_normalizes_wide_write_permissions():
    """Custom roles with tenant_wide write/delete must be narrowed to avoid validator safety block."""
    raw_artifacts = {
        "tenant_id": "college_b",
        "generated_artifacts": [
            {
                "step": 7,
                "artifact_type": "role_def",
                "target_scope": "tenant_extension",
                "code": json.dumps({
                    "role_name": "parking_manager",
                    "permissions": [
                        {"resource": "parking_lots", "action": "read", "scope": "tenant_wide"},
                        {"resource": "parking_lots", "action": "write", "scope": "tenant_wide"},
                        {"resource": "parking_lots", "action": "delete", "scope": "tenant_wide"},
                    ],
                }),
            }
        ],
        "errors": [],
    }

    _normalize_artifacts(raw_artifacts, "college_b")
    parsed_role = json.loads(raw_artifacts["generated_artifacts"][0]["code"])
    perms = {p["action"]: p["scope"] for p in parsed_role["permissions"]}

    assert perms["read"] == "tenant_wide", "Read permission may remain tenant_wide"
    assert perms["write"] == "assigned_org_only", "Write permission must be auto-narrowed"
    assert perms["delete"] == "assigned_org_only", "Delete permission must be auto-narrowed"


def test_compiler_normalizes_ui_component_types_and_bindings():
    """UI component synonyms and bindings must be normalized."""
    raw_artifacts = {
        "tenant_id": "college_b",
        "generated_artifacts": [
            {
                "step": 3,
                "artifact_type": "ui",
                "target_scope": "tenant_extension",
                "code": json.dumps({
                    "view_name": "parking_view",
                    "component_type": "datatable",
                    "bindings": ["college_b_ext.parking_lots.capacity[]"],
                }),
            }
        ],
        "errors": [],
    }

    _normalize_artifacts(raw_artifacts, "college_b")
    artifact = raw_artifacts["generated_artifacts"][0]
    assert artifact["artifact_type"] == "ui_component"
    parsed_ui = json.loads(artifact["code"])

    assert parsed_ui["component_type"] == "DataTable", "Synonym datatable coerced to DataTable"
    assert parsed_ui["bindings"] == ["parking_lots.capacity"], "Schema prefix and brackets stripped"


def test_planner_normalizes_data_types_and_synonyms():
    """Planner output with loose types (varchar, bigint, n:1) is normalized."""
    raw_plan = {
        "tenant_id": "college_b",
        "new_entities": [
            {
                "name": "parking_lots",
                "fields": [
                    {"name": "name", "type": "varchar"},
                    {"name": "capacity", "type": "bigint"},
                ],
            }
        ],
        "new_relations": [
            {"from_table": "parking_records", "to_table": "parking_lots", "type": "n:1"}
        ],
        "role_changes": [
            {
                "role_name": "parking_manager",
                "permissions": [
                    {"resource": "parking_lots", "action": "approve", "scope": "tenant_wide"},
                    {"resource": "parking_lots", "action": "write", "scope": "tenant_wide"},
                ]
            }
        ],
        "open_questions": [],
    }

    _normalize_planner_output(raw_plan)
    fields = {f["name"]: f["type"] for f in raw_plan["new_entities"][0]["fields"]}
    assert fields["name"] == "string"
    assert fields["capacity"] == "int"
    assert raw_plan["new_relations"][0]["type"] == "many_to_one"
    perms = {p["action"]: p["scope"] for p in raw_plan["role_changes"][0]["permissions"]}
    assert perms["verify"] == "tenant_wide", "approve synonym maps to verify"
    assert perms["write"] == "assigned_org_only", "write permission auto-narrowed"


def test_composer_normalizes_step_types_and_risk_reasons():
    """Composer steps with schema_change and missing risk_reason are normalized."""
    raw_changeset = {
        "tenant_id": "college_b",
        "ordered_changeset": [
            {
                "step": 1,
                "type": "table_creation",
                "depends_on_steps": [],
                "risk_level": "high",
                "detail": {"table": "parking_lots"},
            }
        ],
    }

    _normalize_composer_output(raw_changeset)
    step = raw_changeset["ordered_changeset"][0]
    assert step["type"] == "schema"
    assert "risk_reason" in step and len(step["risk_reason"]) > 0


def test_llm_payload_extractor_markdown_and_conversational():
    """LLM extractor handles conversational preambles and markdown fences."""
    raw_llm_text = """
Here is the JSON output requested:
```json
{
  "tenant_id": "college_b",
  "status": "pass",
  "summary": "Ready to promote"
}
```
Hope this helps!
"""
    extracted = _extract_json_payload(raw_llm_text)
    assert extracted["tenant_id"] == "college_b"
    assert extracted["status"] == "pass"


def test_promoter_auto_grants_faculty_read_permissions():
    """Verify promote logic inserts faculty read permissions for extension tables."""
    from agents.promoter import promote

    class FakeCursor:
        def __init__(self):
            self.calls = []
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
        def execute(self, sql, params=None):
            self.calls.append(sql)
        def fetchone(self):
            return {"ui_spec": {"views": []}, "version": 1}
        def fetchall(self):
            return []

    fake_cur = FakeCursor()

    class FakeConn:
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
        def cursor(self):
            return fake_cur

    fake_conn = FakeConn()

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(promote, "get_conn", lambda: fake_conn)
        mp.setattr(promote, "apply_migration_artifacts", lambda conn, tid, art: None)
        mp.setattr(promote, "list_tables", lambda conn, schema: ["parking_lots", "parking_records"])
        mp.setattr(promote, "list_columns", lambda conn, schema, table: [{"name": "id", "type": "uuid"}])
        mp.setattr(promote, "_step_details", lambda changeset: {})

        val_report = {"overall_result": "pass", "checks": []}
        changeset = []
        artifacts = []

        promote.promote_changeset("college_b", changeset, artifacts, val_report)

        faculty_perm_queries = [
            sql for sql in fake_cur.calls
            if "name = 'faculty'" in sql or "role_permissions" in sql
        ]
        assert len(faculty_perm_queries) >= 2, f"Expected faculty role_permissions queries, got: {fake_cur.calls}"
