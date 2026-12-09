"""
tests/test_context_scoping.py
------------------------------
Unit tests for agents/context/scoping.py — the deterministic (no-LLM)
context scoping that keeps the Planner's input payload from outgrowing the
LLM provider's per-request token limit as a tenant's extension schema grows.

Pure unit tests over synthetic table/report data (no DB, no LLM): the live
seed DB's core schema is small and densely interconnected around "students",
which understates the real payoff — this suite uses a synthetic tenant with
many unrelated extension tables (the actual growth driver called out in the
Planner TPM bug) to prove irrelevant ones get dropped.
"""

import sys
from pathlib import Path

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from agents.context.scoping import (
    build_fk_graph,
    extract_seed_roles,
    extract_seed_tables,
    scope_report,
    traverse,
)


def _table(name, fields):
    return {"name": name, "scope": "core", "fields": fields}


def _uuid_ref(name):
    return {"name": name, "type": "uuid_ref", "nullable": False}


CORE_TABLES = [
    _table("students", [_uuid_ref("id")]),
    _table("courses", [_uuid_ref("id")]),
    _table("enrollments", [_uuid_ref("id"), _uuid_ref("student_id"), _uuid_ref("course_id")]),
    _table("library_books", [_uuid_ref("id")]),
    _table("library_issues", [_uuid_ref("id"), _uuid_ref("book_id"), _uuid_ref("student_id")]),
]

# Simulates a tenant with a long history of unrelated prior customizations —
# the thing that actually grows the Planner's payload over time.
EXT_TABLES = [
    _table("volunteer_orgs", [_uuid_ref("id")]),
    _table("volunteer_hours", [_uuid_ref("id"), _uuid_ref("student_id"), _uuid_ref("volunteer_org_id")]),
    _table("parking_permits", [_uuid_ref("id"), _uuid_ref("student_id")]),
    _table("cafeteria_orders", [_uuid_ref("id"), _uuid_ref("student_id")]),
]


def _full_report():
    return {
        "tenant_id": "college_x",
        "core_schema": {"tables": CORE_TABLES},
        "tenant_extensions": {
            "tables": EXT_TABLES,
            "fields_added_to_core_tables": [
                {"core_table": "students", "field": {"name": "correspondence_mode", "type": "boolean"}},
            ],
        },
        "tenant_ui_spec": {
            "views": [
                {
                    "name": "parking_dashboard",
                    "components": [
                        {
                            "component_type": "DataTable",
                            "view": "parking_dashboard",
                            "bindings": ["parking_permits.student_id"],
                        }
                    ],
                },
                {
                    "name": "cafeteria_dashboard",
                    "components": [
                        {
                            "component_type": "DataTable",
                            "view": "cafeteria_dashboard",
                            "bindings": ["cafeteria_orders.student_id"],
                        }
                    ],
                },
            ]
        },
        "existing_roles": [
            {"name": "registrar", "permissions": [{"resource": "students", "action": "read", "scope": "tenant_wide"}]},
            {"name": "parking_attendant", "permissions": [{"resource": "parking_permits", "action": "write", "scope": "tenant_wide"}]},
            {"name": "cafeteria_staff", "permissions": [{"resource": "cafeteria_orders", "action": "write", "scope": "tenant_wide"}]},
        ],
        "core_logic_functions": [{"name": "gpa_calc", "shared": True, "tenant_override_exists": False}],
        "not_found": [],
    }


class TestSeedExtraction:

    def test_matches_exact_table_name(self):
        seeds = extract_seed_tables("Add a volunteering module for students", ["volunteer_hours", "parking_permits"])
        assert "volunteer_hours" in seeds
        assert "parking_permits" not in seeds

    def test_matches_singular_form(self):
        seeds = extract_seed_tables("track book checkouts", ["library_books"])
        assert "library_books" in seeds

    def test_no_match_returns_empty(self):
        seeds = extract_seed_tables("completely unrelated text", ["volunteer_hours"])
        assert seeds == set()

    def test_role_matching(self):
        seeds = extract_seed_roles("only the registrar should see this", ["registrar", "parking_attendant"])
        assert seeds == {"registrar"}


class TestFkGraph:

    def test_direct_edge(self):
        graph = build_fk_graph(CORE_TABLES)
        assert "students" in graph["enrollments"]
        assert "enrollments" in graph["students"]

    def test_compound_table_name_resolved(self):
        """book_id on library_issues must resolve to library_books, not a nonexistent 'books' table."""
        graph = build_fk_graph(CORE_TABLES)
        assert "library_books" in graph["library_issues"]

    def test_no_self_loop(self):
        graph = build_fk_graph(CORE_TABLES)
        assert "students" not in graph["students"]


class TestTraverse:

    def test_zero_hops_is_seed_only(self):
        graph = build_fk_graph(CORE_TABLES)
        reachable = traverse(graph, {"students"}, hops=0)
        assert reachable == {"students"}

    def test_one_hop_reaches_direct_neighbors(self):
        graph = build_fk_graph(CORE_TABLES)
        reachable = traverse(graph, {"students"}, hops=1)
        assert "enrollments" in reachable
        assert "library_issues" in reachable
        # courses is 2 hops from students (via enrollments), not reachable at hop=1
        assert "courses" not in reachable


class TestScopeReport:

    def test_unrelated_extension_tables_are_dropped(self):
        report = _full_report()
        scoped = scope_report(report, "Add a volunteering module that tracks hours students log with NGOs", hops=2)
        ext_names = {t["name"] for t in scoped["tenant_extensions"]["tables"]}
        assert "volunteer_hours" in ext_names
        assert "volunteer_orgs" in ext_names
        assert "parking_permits" not in ext_names
        assert "cafeteria_orders" not in ext_names

    def test_ui_views_filtered_to_reachable_tables(self):
        report = _full_report()
        scoped = scope_report(report, "update the parking dashboard", hops=1)
        view_names = {v["name"] for v in scoped["tenant_ui_spec"]["views"]}
        assert view_names == {"parking_dashboard"}

    def test_roles_filtered_by_permission_resource(self):
        report = _full_report()
        scoped = scope_report(report, "give the parking attendant write access to permits", hops=1)
        role_names = {r["name"] for r in scoped["existing_roles"]}
        assert "parking_attendant" in role_names
        assert "cafeteria_staff" not in role_names

    def test_falls_back_to_full_report_when_no_seeds_match(self):
        report = _full_report()
        scoped = scope_report(report, "asdkjqhwe zzxnope", hops=2)
        assert scoped == report

    def test_scoping_reduces_payload_size(self):
        import json
        report = _full_report()
        scoped = scope_report(report, "Add a volunteering module for students", hops=2)
        assert len(json.dumps(scoped)) < len(json.dumps(report))
