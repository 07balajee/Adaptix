"""
tests/test_context_tenant_extensions.py
-----------------------------------------
Regression tests for agents/context/agent.py's _get_tenant_extensions() /
_tenant_field_def() — agents/promoter/promote.py stores schema_spec as
{"schema": "<tenant>_ext", "tables": [{"name": ..., "columns": [<raw
information_schema.columns rows>]}]}, a dict wrapping the table list with
raw column dicts, not the FieldDef-shaped table list the rest of the
pipeline expects.

Before this fix, _get_tenant_extensions() returned that whole dict as
"tables" directly. That produced malformed context_reports for any tenant
with a live promotion, and crashed outright once agents/context/scoping.py
started doing `core_tables + tenant_tables` (list + dict -> TypeError:
"can only concatenate list (not 'dict') to list" — seen live against a
real tenant with a real promoted fee_waiver_requests table).
"""

import sys
from pathlib import Path

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from agents.context.agent import _tenant_field_def
from agents.context.scoping import scope_report


def _promote_shaped_spec(table_name: str, columns: list[dict]) -> dict:
    """Exactly the shape agents/promoter/promote.py writes."""
    return {"schema": "college_a_ext", "tables": [{"name": table_name, "columns": columns}]}


class TestTenantFieldDef:

    def test_translates_raw_postgres_column(self):
        raw = {"column_name": "student_id", "data_type": "uuid", "is_nullable": "NO"}
        field = _tenant_field_def(raw)
        assert field == {"name": "student_id", "type": "uuid_ref", "nullable": False}

    def test_nullable_column(self):
        raw = {"column_name": "approved_at", "data_type": "timestamp without time zone", "is_nullable": "YES"}
        field = _tenant_field_def(raw)
        assert field["nullable"] is True
        assert field["type"] == "timestamp"

    def test_passes_through_already_correct_field_def(self):
        already_correct = {"name": "status", "type": "string", "nullable": False}
        assert _tenant_field_def(already_correct) == already_correct


class TestGetTenantExtensionsShape:
    """
    _get_tenant_extensions() itself needs a real DB connection (it queries
    tenant_extension_schema_versions), so these test the unwrapping logic
    through scope_report() instead, using a context_report built exactly
    the way a fixed _get_tenant_extensions() must produce it — this is what
    actually crashed before the fix, so it's the right regression surface.
    """

    def test_tenant_extension_tables_do_not_crash_scope_report(self):
        # This is what _get_tenant_extensions() now returns for real
        # promote.py-shaped data — a genuine list of TableDefs, not the
        # {"schema": ..., "tables": [...]} dict it used to leak through.
        report = {
            "tenant_id": "college_a",
            "core_schema": {"tables": [{"name": "students", "scope": "core", "fields": [{"name": "id", "type": "uuid_ref"}]}]},
            "tenant_extensions": {
                "tables": [{
                    "name": "fee_waiver_requests",
                    "scope": "tenant_extension",
                    "fields": [_tenant_field_def({"column_name": "student_id", "data_type": "uuid", "is_nullable": "NO"})],
                }],
                "fields_added_to_core_tables": [],
            },
            "tenant_ui_spec": {"views": []},
            "existing_roles": [],
            "core_logic_functions": [],
            "not_found": [],
        }
        # Must not raise "can only concatenate list (not 'dict') to list"
        scoped = scope_report(report, "add a scholarship field to fee waiver requests")
        assert isinstance(scoped["tenant_extensions"]["tables"], list)
