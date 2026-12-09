"""
agents/shared/core_tables.py
------------------------------
The fixed set of core-erp application table names — shared so the Context
Agent (to classify core vs. tenant_extension in its schema report) and the
Validator (to catch a proposed tenant-extension table that reuses a core
table's name — see no_core_table_shadowing) can't silently drift apart.
"""

CORE_TABLE_NAMES = frozenset({
    "users", "students", "faculty", "courses", "enrollments", "attendance",
    "exams", "exam_results", "fee_invoices", "library_books", "library_issues",
})