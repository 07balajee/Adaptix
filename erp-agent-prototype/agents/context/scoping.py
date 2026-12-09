"""
agents/context/scoping.py
--------------------------
Deterministic context scoping for the Context Agent.

Why this exists
----------------
The Context Agent used to hand the Planner the tenant's ENTIRE platform
state on every request: every core table, every extension table the tenant
has ever added, the full UI spec, every role, every logic function. That
payload grows with each changeset a tenant accepts and eventually blows
past the LLM provider's per-request token ceiling (see the Groq 413
'Request too large' failures on tenants with enough accumulated history).

The fix is graph traversal, not a bigger/pricier model: the schema's own
foreign-key relationships already form a graph (tables are nodes, uuid_ref
fields are edges). We match the raw request text against table/role names
to find seed nodes, walk a couple of hops out from those seeds along
existing relationships, and only send the Planner that neighborhood.

No LLM call is involved in scoping itself — it's plain string matching and
BFS over metadata the Context Agent already collects.
"""

from __future__ import annotations

import re
from collections import deque

_WORD_RE = re.compile(r"[a-zA-Z]+")

# Traverse this many FK hops out from the seed tables found in the request.
DEFAULT_HOPS = 2


def _tokenize(text: str) -> set[str]:
    return {w.lower() for w in _WORD_RE.findall(text)}


def _singular(word: str) -> str:
    if word.endswith("ies") and len(word) > 3:
        return word[:-3] + "y"
    if word.endswith("ses") and len(word) > 3:
        return word[:-2]
    if word.endswith("s") and not word.endswith("ss") and len(word) > 1:
        return word[:-1]
    return word


def _plural(word: str) -> str:
    if word.endswith("y") and len(word) > 1 and word[-2] not in "aeiou":
        return word[:-1] + "ies"
    if word.endswith(("s", "x", "ch", "sh")):
        return word + "es"
    return word + "s"


def _name_tokens(identifier: str) -> set[str]:
    """Split a snake_case table/field/role name into stemmed word tokens."""
    tokens: set[str] = set()
    for part in identifier.lower().split("_"):
        if not part:
            continue
        tokens.add(part)
        tokens.add(_singular(part))
    return tokens


# Below this length a substring match is too likely to be a false positive
# (e.g. "id" inside half the vocabulary) to count as fuzzy overlap.
_MIN_FUZZY_LEN = 4


def _fuzzy_overlap(name_tokens: set[str], req_tokens: set[str]) -> bool:
    """Exact token match, or a prefix/substring match for word-form drift
    the plural/singular heuristic misses (e.g. "volunteer" vs "volunteering")."""
    if name_tokens & req_tokens:
        return True
    long_name = [t for t in name_tokens if len(t) >= _MIN_FUZZY_LEN]
    long_req = [t for t in req_tokens if len(t) >= _MIN_FUZZY_LEN]
    return any(a in b or b in a for a in long_name for b in long_req)


# Academic/ERP domain terms the token/substring match can't bridge lexically
# (e.g. "CGPA" and "grade" share no characters, so plain fuzzy overlap would
# never connect a CGPA request to the exam_results/grade data it needs) —
# each key expands to table-name tokens that count as if literally present
# in the request. Extend this as real requests surface more such gaps.
_DOMAIN_SYNONYMS: dict[str, set[str]] = {
    "cgpa": {"exam", "result", "grade"},
    "gpa": {"exam", "result", "grade"},
    "transcript": {"exam", "result", "grade"},
    "marks": {"exam", "result", "grade"},
    "score": {"exam", "result", "grade"},
    "credit": {"course"},
    "credits": {"course"},
    "elective": {"course"},
    "transport": {"vehicle", "car", "bus", "parking", "transit", "student", "faculty"},
    "vehicle": {"transport", "parking", "transit", "student", "faculty"},
    "parking": {"vehicle", "transport", "transit", "student", "faculty"},
    "bus": {"vehicle", "transport", "transit", "student"},
    "hostel": {"student", "room", "dorm", "warden"},
    "dorm": {"student", "room", "hostel", "warden"},
    "room": {"hostel", "dorm", "student"},
    "feedback": {"course", "faculty", "student", "evaluation", "rating"},
    "rating": {"course", "faculty", "student", "feedback"},
    "evaluation": {"course", "faculty", "student", "feedback"},
    "library": {"book", "issue", "student"},
    "book": {"library", "issue", "student"},
    "clinic": {"student", "medical", "doctor", "health"},
    "health": {"student", "clinic", "medical"},
    "medical": {"student", "clinic", "health"},
    "sports": {"student", "activity", "gym"},
    "gym": {"student", "sports", "activity"},
    "internship": {"student", "placement", "company"},
    "placement": {"student", "internship", "company"},
    "grievance": {"student", "complaint", "welfare"},
    "complaint": {"student", "grievance", "welfare"},
    "canteen": {"student", "faculty", "food", "meal"},
    "mess": {"student", "food", "hostel", "meal"},
    "visitor": {"security", "gate", "pass"},
    "security": {"visitor", "gate", "pass"},
    "alumni": {"student", "degree", "graduation"},
    "club": {"student", "activity", "event"},
    "event": {"student", "faculty", "activity"},
    "scholarship": {"student", "fee", "financial"},
    "certificate": {"student", "course", "degree"},
    "attendance": {"student", "course", "faculty"},
    "leave": {"student", "faculty", "attendance"},
}


def _expand_synonyms(tokens: set[str]) -> set[str]:
    expanded = set(tokens)
    for tok in tokens:
        expanded |= _DOMAIN_SYNONYMS.get(tok, set())
    return expanded


def extract_seed_tables(raw_request: str, table_names: list[str]) -> set[str]:
    """Cheap keyword/fuzzy match: request tokens vs. table name tokens."""
    req_tokens = _tokenize(raw_request)
    req_tokens |= {_singular(t) for t in req_tokens}
    req_tokens |= _expand_synonyms(req_tokens)

    return {t for t in table_names if _fuzzy_overlap(_name_tokens(t), req_tokens)}


def extract_seed_roles(raw_request: str, role_names: list[str]) -> set[str]:
    req_tokens = _tokenize(raw_request)
    req_tokens |= {_singular(t) for t in req_tokens}

    return {r for r in role_names if _fuzzy_overlap(_name_tokens(r), req_tokens)}


def _resolve_referenced_table(ref: str, table_names: set[str]) -> str | None:
    """
    Match a naming-convention guess like "books" (from a "book_id" field)
    against real table names, including compound ones like "library_books"
    where the FK field only names the last segment. Exact match wins;
    otherwise fall back to a table whose last "_"-segment equals the guess.
    """
    if ref in table_names:
        return ref
    candidates = [t for t in table_names if t.rsplit("_", 1)[-1] == ref]
    if len(candidates) == 1:
        return candidates[0]
    return None


def build_fk_graph(tables: list[dict]) -> dict[str, set[str]]:
    """
    Build an undirected adjacency map between table names using the
    uuid_ref naming convention already used throughout this codebase's
    fixtures: a field named "<singular>_id" of type "uuid_ref" references
    the table "<plural>" (e.g. student_id -> students, course_id -> courses),
    including compound table names (book_id -> library_books).
    """
    table_names = {t["name"] for t in tables}
    graph: dict[str, set[str]] = {name: set() for name in table_names}

    for table in tables:
        for field in table.get("fields", []):
            if field.get("type") != "uuid_ref" or field.get("name") == "id":
                continue
            fname = field["name"]
            if not fname.endswith("_id"):
                continue
            guess = _plural(fname[: -len("_id")])
            referenced = _resolve_referenced_table(guess, table_names)
            if referenced and referenced != table["name"]:
                graph[table["name"]].add(referenced)
                graph[referenced].add(table["name"])

    return graph


# A table referenced by more than this many other tables (e.g. "students"
# in a student-centric ERP, which nearly everything has a *_id FK to) is a
# hub, not a neighborhood. Hopping OUT of a hub would pull in every other
# feature that happens to reference it too — exactly the unrelated-table
# bloat this scoping exists to avoid. Hubs are still included when they are
# seeds or are one hop from a seed; they just aren't used as a bridge to
# reach a seed's hub-sibling tables.
HUB_DEGREE_THRESHOLD = 4


def traverse(
    graph: dict[str, set[str]],
    seeds: set[str],
    hops: int = DEFAULT_HOPS,
    hub_degree_threshold: int = HUB_DEGREE_THRESHOLD,
) -> set[str]:
    """BFS out from *seeds* up to *hops* edges along *graph*, without fanning
    out through hub nodes (see HUB_DEGREE_THRESHOLD)."""
    reachable = set(seeds)
    frontier = deque((s, 0) for s in seeds)
    while frontier:
        node, depth = frontier.popleft()
        if depth >= hops:
            continue
        if len(graph.get(node, ())) > hub_degree_threshold:
            continue
        for neighbor in graph.get(node, ()):
            if neighbor not in reachable:
                reachable.add(neighbor)
                frontier.append((neighbor, depth + 1))
    return reachable


def scope_report(report: dict, raw_request: str, hops: int = DEFAULT_HOPS) -> dict:
    """
    Given a full (unscoped) context_report and the raw request text, return
    a new context_report restricted to the neighborhood of tables/roles the
    request actually touches.

    Falls back to the original, unscoped report untouched if no seed table
    or role can be matched from the request text — an empty match is a
    signal the keyword heuristic missed something, not that nothing is
    relevant, so we widen to "everything" rather than starve the Planner.
    """
    all_tables = (
        report["core_schema"]["tables"]
        + report["tenant_extensions"]["tables"]
    )
    table_names = [t["name"] for t in all_tables]
    role_names = [r["name"] for r in report["existing_roles"]]

    seed_tables = extract_seed_tables(raw_request, table_names)
    seed_roles = extract_seed_roles(raw_request, role_names)

    if not seed_tables and not seed_roles:
        return report

    graph = build_fk_graph(all_tables)
    reachable = traverse(graph, seed_tables, hops=hops)

    # Roles matter to the Planner if the request named them directly, or if
    # they already touch a table in scope (needed to reason about permission
    # conflicts on that table).
    reachable_roles = set(seed_roles)
    for role in report["existing_roles"]:
        if any(p.get("resource") in reachable for p in role.get("permissions", [])):
            reachable_roles.add(role["name"])

    scoped = {
        **report,
        "core_schema": {
            "tables": [t for t in report["core_schema"]["tables"] if t["name"] in reachable],
        },
        "tenant_extensions": {
            "tables": [
                t for t in report["tenant_extensions"]["tables"] if t["name"] in reachable
            ],
            "fields_added_to_core_tables": [
                fa
                for fa in report["tenant_extensions"].get("fields_added_to_core_tables", [])
                if fa.get("core_table") in reachable
            ],
        },
        "tenant_ui_spec": {
            "views": [
                v
                for v in report["tenant_ui_spec"].get("views", [])
                if any(
                    binding.split(".")[0] in reachable
                    for c in v.get("components", [])
                    for binding in c.get("bindings", [])
                )
            ],
        },
        "existing_roles": [
            r for r in report["existing_roles"] if r["name"] in reachable_roles
        ],
    }
    return scoped
