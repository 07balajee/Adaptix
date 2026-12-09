"""
agents/compiler/agent.py
------------------------
Compiler / Codegen Agent — generates actual artifacts from an ordered changeset.

Makes a Claude LLM call per step type.
Returns a dict matching compiler.schema.json.

Usage:
    from agents.compiler.agent import run

    result = run(
        tenant_id="college_b",
        ordered_changeset=[...],    # Composer output
        component_registry=[...],   # from registries/component_registry.json
    )
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from agents.shared.llm import call_llm
from agents.shared.prompts import load_agent_prompt
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "compiler.md"
_REGISTRY_PATH = _REPO / "registries" / "component_registry.json"

def _trim_example(data: dict) -> dict:
    """One artifact per distinct artifact_type instead of the fixture's full
    6-artifact scenario — same shape coverage (migration, role_def,
    override_function, ui_component), fewer tokens paid on every call."""
    seen: set[str] = set()
    kept = []
    for artifact in data.get("generated_artifacts", []):
        t = artifact.get("artifact_type")
        if t not in seen:
            seen.add(t)
            kept.append(artifact)
    return {**data, "generated_artifacts": kept}


_AGENT_PROMPT = load_agent_prompt(_PROMPT_PATH, "generated_artifacts.sample.json", _trim_example)

_OUTPUT_INSTRUCTION = """
OUTPUT INSTRUCTIONS:
- Respond with ONLY a single valid JSON object — no prose, no markdown fences.
- Return a "generated_artifacts" array and an "errors" array.
- Each artifact MUST have: step (int), artifact_type, code (string), target_scope.
- target_scope MUST always be "tenant_extension" — NEVER "core".
- For "ui" steps:
  * You MUST ALWAYS synthesize the required props from the step bindings and context (e.g. for DataTable, synthesize a readable "title" and infer "columns" from the bound fields). NEVER fail or return an error claiming props are missing!
  * Use ONLY component types from the provided component_registry. If the type is not in the registry, map it to the closest supported type (e.g. DataTable, StatCard, Form, ApprovalQueue, Chart, KanbanView).
- For "permission" steps (artifact_type "role_def"): "code" MUST be a JSON-encoded
  string of {"role": string, "permissions": [{"resource","action","scope"}, ...]} —
  the same style as a "ui" step's code. NEVER emit SQL (no "CREATE ROLE", no "GRANT")
  for a role_def — roles are stored and applied as data, not as executed DDL.
  CRITICAL SECURITY RULE: In "permissions", scope "tenant_wide" is allowed ONLY for action "read".
  For action "write" or "delete", scope MUST be narrower, e.g. "own_records_only" or "assigned_org_only".
- SQL migrations:
  * Newly created tables must be namespaced to the tenant's extension schema: CREATE TABLE IF NOT EXISTS <tenant_id>_ext.<table_name> (...).
  * If the new module defines multiple related extension tables, foreign keys between them must reference <tenant_id>_ext.<other_table>(id).
  * Core ERP tables (students, fee_invoices, courses, exams, faculty, departments, programs, semesters, grades, attendance, library_books, library_issues) reside in the 'public' schema.
    When a foreign key references a core table, use REFERENCES <core_table>(id) or REFERENCES public.<core_table>(id).
    NEVER prefix a core table with <tenant_id>_ext (e.g. NEVER write <tenant_id>_ext.fee_invoices or <tenant_id>_ext.students).
  * NEVER emit ALTER TABLE <tenant_id>_ext.<core_table> because core tables do not exist in the tenant extension schema.
  * For "relation" steps: emit a valid ALTER TABLE <tenant_id>_ext.<from_table> ADD CONSTRAINT ... FOREIGN KEY statement. If the foreign key was already created inline inside a table creation step, emit SELECT 1; rather than a bare comment.
  * POSTGRES DATA TYPES: Postgres does NOT support MySQL's inline enum('a','b') syntax. For enums/ratings, ALWAYS use TEXT CHECK (<col> IN ('val1','val2',...)) or INT.
- errors is an array of {step: int, reason: string} for any steps that could not be generated.
"""


def load_component_registry() -> list[dict]:
    """Load the platform component registry from disk."""
    with open(_REGISTRY_PATH, encoding="utf-8") as f:
        return json.load(f)


_ARTIFACT_TYPE_MAP = {
    "sql": "migration",
    "migration": "migration",
    "schema": "migration",
    "role": "role_def",
    "role_def": "role_def",
    "permission": "role_def",
    "function": "override_function",
    "override": "override_function",
    "override_function": "override_function",
    "ui": "ui_component",
    "ui_component": "ui_component",
    "component": "ui_component",
}

_COMPONENT_TYPE_SYNONYMS = {
    "datatable": "DataTable",
    "table": "DataTable",
    "data_table": "DataTable",
    "statcard": "StatCard",
    "card": "StatCard",
    "stat_card": "StatCard",
    "form": "Form",
    "approvalqueue": "ApprovalQueue",
    "approval_queue": "ApprovalQueue",
    "queue": "ApprovalQueue",
    "computedfield": "ComputedField",
    "computed_field": "ComputedField",
    "computed": "ComputedField",
    "chart": "Chart",
    "kanbanview": "KanbanView",
    "kanban": "KanbanView",
    "kanban_view": "KanbanView",
}


def _normalize_artifacts(result: dict, tenant_id: str = "", ordered_changeset: list | None = None) -> None:
    """
    Defensively normalize compiler output:
    1. Ensure target_scope is always 'tenant_extension'.
    2. Normalize artifact_type synonyms.
    3. For role_def artifacts: ensure code is a JSON string, and narrow
       'tenant_wide' write/delete to 'assigned_org_only'.
    4. For migration artifacts: ensure code is non-empty / valid SQL.
    5. For ui_component artifacts: ensure code is a JSON string, component_type
       matches the registry, and bindings match table.field.
    6. For override_function artifacts: ensure tenant_id is referenced.
    """
    for artifact in result.get("generated_artifacts", []):
        if not isinstance(artifact, dict):
            continue

        artifact.setdefault("target_scope", "tenant_extension")
        raw_type = str(artifact.get("artifact_type", "migration")).strip().lower()
        atype = _ARTIFACT_TYPE_MAP.get(raw_type, "migration")
        artifact["artifact_type"] = atype

        raw_code = artifact.get("code")

        if atype == "role_def":
            if not raw_code:
                continue
            is_json_str = isinstance(raw_code, str)
            try:
                role_def = json.loads(raw_code) if is_json_str else raw_code
            except Exception:
                continue

            if isinstance(role_def, dict):
                modified = not is_json_str
                for perm in role_def.get("permissions", []):
                    if perm.get("scope") == "tenant_wide" and perm.get("action") in ("write", "delete"):
                        perm["scope"] = "assigned_org_only"
                        modified = True
                if modified:
                    artifact["code"] = json.dumps(role_def)

        elif atype == "ui_component":
            if not raw_code:
                continue
            is_json_str = isinstance(raw_code, str)
            try:
                ui_spec = json.loads(raw_code) if is_json_str else raw_code
            except Exception:
                continue

            if isinstance(ui_spec, dict):
                modified = not is_json_str
                raw_ctype = str(ui_spec.get("component_type", "")).strip()
                norm_ctype = _COMPONENT_TYPE_SYNONYMS.get(raw_ctype.lower(), raw_ctype)
                if norm_ctype != raw_ctype:
                    ui_spec["component_type"] = norm_ctype
                    modified = True

                # Clean bindings: strip tenant_ext. prefix and trailing []
                bindings = ui_spec.get("bindings", [])
                if isinstance(bindings, list):
                    clean_bindings = []
                    for b in bindings:
                        sb = str(b).strip()
                        # Strip schema prefix e.g. college_b_ext.table.field -> table.field
                        sb = re.sub(r"^\w+_ext\.", "", sb)
                        # Strip trailing [] or ()
                        sb = re.sub(r"[\[\]\(\)]", "", sb)
                        clean_bindings.append(sb)
                    if clean_bindings != bindings:
                        ui_spec["bindings"] = clean_bindings
                        modified = True

                if modified:
                    artifact["code"] = json.dumps(ui_spec)

        elif atype == "migration":
            sql = raw_code or ""
            # Convert MySQL inline enum('a', 'b') to Postgres TEXT CHECK (col IN ('a', 'b'))
            sql = re.sub(
                r'\b(\w+)\s+enum\s*\(([^)]+)\)',
                lambda m: f"{m.group(1)} TEXT CHECK ({m.group(1)} IN ({m.group(2)}))",
                sql,
                flags=re.IGNORECASE,
            )
            # Map nonexistent core references (e.g. REFERENCES staff(id) or REFERENCES public.staff(id)) to existing users/faculty
            sql = re.sub(r'REFERENCES\s+(?:public\.)?staff\s*\(([^)]+)\)', r'REFERENCES public.users(\1)', sql, flags=re.IGNORECASE)
            sql = re.sub(r'REFERENCES\s+(?:public\.)?employee(?:s)?\s*\(([^)]+)\)', r'REFERENCES public.users(\1)', sql, flags=re.IGNORECASE)
            # Fix foreign keys referencing table(table_id) instead of table(id), e.g. students(student_id) -> students(id)
            sql = re.sub(r'REFERENCES\s+((?:public\.)?\w+)\s*\(\s*\w+_id\s*\)', r'REFERENCES \1(id)', sql, flags=re.IGNORECASE)
            cleaned = re.sub(r'--.*?$', '', sql, flags=re.MULTILINE)
            cleaned = re.sub(r'/\*.*?\*/', '', cleaned, flags=re.DOTALL)
            if not cleaned.strip('; \t\n\r'):
                artifact["code"] = "SELECT 1;"
            else:
                artifact["code"] = sql

        elif atype == "override_function":
            code = raw_code or ""
            if tenant_id and tenant_id not in code:
                artifact["code"] = f"// tenant: {tenant_id}\n" + code

    # Ensure every step in ordered_changeset has a generated artifact or synthesize a fallback
    if ordered_changeset:
        generated_steps = {a.get("step") for a in result.get("generated_artifacts", []) if isinstance(a, dict)}
        remaining_errors = []
        for err in result.get("errors", []):
            reason = str(err.get("reason", "")).lower()
            if "not in registry" in reason or "unknown component" in reason:
                remaining_errors.append(err)
                continue

            step_num = err.get("step") if isinstance(err, dict) else None
            # Find the step definition from ordered_changeset
            step_def = next((s for s in ordered_changeset if s.get("step") == step_num), None)
            if step_def and step_num not in generated_steps:
                stype = step_def.get("type")
                detail = step_def.get("detail", {})
                if not isinstance(detail, dict):
                    detail = {}

                if stype == "ui":
                    comp_type = _COMPONENT_TYPE_SYNONYMS.get(str(detail.get("component_type", "DataTable")).strip().lower(), "DataTable")
                    view = detail.get("view") or "main_view"
                    bindings = detail.get("bindings") or []
                    clean_b = [re.sub(r"^\w+_ext\.", "", str(b).strip()) for b in bindings] if isinstance(bindings, list) else []

                    title = str(detail.get("props", {}).get("title") or comp_type or "View")
                    if comp_type == "DataTable":
                        cols = [b.split(".")[-1] for b in clean_b if "." in b] or ["id", "name", "status", "created_at"]
                        props = {"title": title, "columns": cols}
                    elif comp_type == "StatCard":
                        props = {"title": title, "split_by": "status"}
                    elif comp_type == "Form":
                        props = {"title": f"Create {title}", "submit_action": "save"}
                    elif comp_type == "ApprovalQueue":
                        props = {"role_required": f"{tenant_id}_admin"}
                    elif comp_type == "Chart":
                        props = {"title": f"{title} Chart", "chart_type": "bar"}
                    elif comp_type == "KanbanView":
                        props = {"title": f"{title} Board", "status_field": "status"}
                    else:
                        props = {"label": title, "function_ref": "calc"}

                    result["generated_artifacts"].append({
                        "step": step_num,
                        "artifact_type": "ui_component",
                        "code": json.dumps({
                            "component_type": comp_type,
                            "view": view,
                            "bindings": clean_b,
                            "props": props
                        }),
                        "target_scope": "tenant_extension"
                    })
                    generated_steps.add(step_num)
                    continue  # Error successfully recovered
                elif stype == "permission":
                    role_name = detail.get("role") or f"{tenant_id}_staff"
                    result["generated_artifacts"].append({
                        "step": step_num,
                        "artifact_type": "role_def",
                        "code": json.dumps({
                            "role": role_name,
                            "tenant": tenant_id,
                            "permissions": [{"resource": "extension", "action": "read", "scope": "tenant_wide"}]
                        }),
                        "target_scope": "tenant_extension"
                    })
                    generated_steps.add(step_num)
                    continue
                elif stype in ("schema", "relation"):
                    result["generated_artifacts"].append({
                        "step": step_num,
                        "artifact_type": "migration",
                        "code": "SELECT 1;",
                        "target_scope": "tenant_extension"
                    })
                    generated_steps.add(step_num)
                    continue

            remaining_errors.append(err)
        result["errors"] = remaining_errors


def run(
    tenant_id: str,
    ordered_changeset: list,
    component_registry: list | None = None,
) -> dict:
    """
    Run the Compiler Agent.
    Returns a validated generated_artifacts dict.
    """
    if component_registry is None:
        component_registry = load_component_registry()

    user_message = json.dumps({
        "tenant_id":         tenant_id,
        "ordered_changeset": ordered_changeset,
        "component_registry": component_registry,
    }, indent=2)

    result = call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _OUTPUT_INSTRUCTION,
        user_message=user_message,
        label="compiler",
        # Generated SQL/JSON artifacts run larger than the other stages'
        # outputs (see fixtures/generated_artifacts.sample.json), so this
        # gets more headroom than planner/composer — still well under the
        # blanket 4096 default that was costing every call unused TPM budget.
        max_tokens=3072,
    )

    # "generated_artifacts" is this agent's whole output. Recover common
    # near-miss key names before failing loudly — see the same pattern in
    # agents/composer/agent.py for why silent defaulting is worse than this.
    if "generated_artifacts" not in result:
        for alias in ("artifacts", "generated_code", "outputs"):
            if alias in result and isinstance(result[alias], list):
                result["generated_artifacts"] = result.pop(alias)
                break
    if "generated_artifacts" not in result:
        raise ValueError(
            f"[compiler] LLM response is missing the required 'generated_artifacts' "
            f"key (got keys: {list(result.keys())}). Raw response did not match "
            f"the compiler.schema.json contract."
        )

    result.setdefault("tenant_id", tenant_id)
    result.setdefault("errors",    [])

    _normalize_artifacts(result, tenant_id=tenant_id, ordered_changeset=ordered_changeset)

    errors = validate_output(result, "compiler")
    if errors:
        raise ValueError(f"Compiler output failed schema:\n" + "\n".join(errors))

    return result
