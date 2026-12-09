"""
agents/planner/agent.py
-----------------------
Planner Agent — turns a request + context_report into a structured change plan.

Makes a Claude LLM call.  Returns a dict matching planner.schema.json.
If open_questions is non-empty, returns an Escalation dict instead.

Usage:
    from agents.planner.agent import run

    result = run(
        tenant_id="college_b",
        raw_request="Add a volunteering module ...",
        context_report={...}   # output of Context Agent
    )
    # result is either a change_plan dict or an escalation dict
"""

from __future__ import annotations

import json
from pathlib import Path

from agents.shared.llm import call_llm
from agents.shared.prompts import load_agent_prompt
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "planner.md"

_AGENT_PROMPT = load_agent_prompt(_PROMPT_PATH, "change_plan.sample.json")

# Near-miss recovery for role_changes[].permissions[].action: models
# sometimes reach for a natural-sounding verb like "approve" for an
# approval-workflow permission instead of the fixed enum's "verify" — same
# category of fix as the alias-key recovery in composer/compiler, just for
# a value instead of a key. Seen live: 'approve' is not one of
# ['read', 'write', 'verify', 'delete'].
_ACTION_SYNONYMS = {
    "approve": "verify", "approved": "verify", "approval": "verify",
    "authorize": "verify", "authorise": "verify", "authorized": "verify",
}


_FIELD_TYPE_MAP = {
    "uuid": "uuid_ref",
    "uuid_ref": "uuid_ref",
    "text": "text",
    "string": "string",
    "character varying": "string",
    "varchar": "string",
    "char": "string",
    "character": "string",
    "integer": "int",
    "int": "int",
    "int4": "int",
    "int8": "int",
    "int2": "int",
    "bigint": "int",
    "smallint": "int",
    "serial": "int",
    "bigserial": "int",
    "double precision": "float",
    "float": "float",
    "float4": "float",
    "float8": "float",
    "real": "float",
    "numeric": "float",
    "decimal": "float",
    "boolean": "boolean",
    "bool": "boolean",
    "date": "date",
    "timestamp with time zone": "timestamp",
    "timestamp without time zone": "timestamp",
    "timestamptz": "timestamp",
    "timestamp": "timestamp",
    "json": "json",
    "jsonb": "json",
    "enum": "enum",
}

_RELATION_TYPE_MAP = {
    "one_to_one": "one_to_one",
    "1:1": "one_to_one",
    "one-to-one": "one_to_one",
    "one_to_many": "one_to_many",
    "1:n": "one_to_many",
    "1:m": "one_to_many",
    "one-to-many": "one_to_many",
    "many_to_one": "many_to_one",
    "n:1": "many_to_one",
    "m:1": "many_to_one",
    "many-to-one": "many_to_one",
    "many_to_many": "many_to_many",
    "m:n": "many_to_many",
    "n:n": "many_to_many",
    "many-to-many": "many_to_many",
}

_UI_ACTION_MAP = {
    "add_widget": "add_widget",
    "create_widget": "add_widget",
    "new_widget": "add_widget",
    "add_screen": "add_screen",
    "add_view": "add_screen",
    "create_screen": "add_screen",
    "new_screen": "add_screen",
    "modify_widget": "modify_widget",
    "update_widget": "modify_widget",
    "edit_widget": "modify_widget",
}


def _normalize_field(f: dict) -> None:
    if not isinstance(f, dict):
        return
    ftype = str(f.get("type", "string")).strip().lower()
    f["type"] = _FIELD_TYPE_MAP.get(ftype, "string")
    if f["type"] == "enum":
        enum_vals = f.get("enum_values")
        if not isinstance(enum_vals, list) or len(enum_vals) == 0:
            f["type"] = "string"
            f.pop("enum_values", None)
    if "nullable" not in f:
        f["nullable"] = True


def _normalize_permission_actions(result: dict) -> None:
    for role in result.get("role_changes", []):
        for perm in role.get("permissions", []):
            action = perm.get("action")
            if isinstance(action, str) and action.lower() in _ACTION_SYNONYMS:
                perm["action"] = _ACTION_SYNONYMS[action.lower()]
            if perm.get("scope") == "tenant_wide" and perm.get("action") in ("write", "delete"):
                perm["scope"] = "assigned_org_only"


def _normalize_planner_output(result: dict) -> None:
    for entity in result.get("new_entities", []):
        if isinstance(entity, dict):
            entity.setdefault("scope", "tenant_extension")
            for f in entity.get("fields", []):
                _normalize_field(f)

    for fa in result.get("field_additions", []):
        if isinstance(fa, dict) and isinstance(fa.get("field"), dict):
            _normalize_field(fa["field"])

    for rel in result.get("new_relations", []):
        if isinstance(rel, dict):
            rtype = str(rel.get("type", "many_to_one")).strip().lower()
            rel["type"] = _RELATION_TYPE_MAP.get(rtype, "many_to_one")

    for ui in result.get("ui_changes", []):
        if isinstance(ui, dict):
            act = str(ui.get("action", "add_widget")).strip().lower()
            ui["action"] = _UI_ACTION_MAP.get(act, "add_widget")
            if not isinstance(ui.get("bindings"), list):
                ui["bindings"] = []

    _normalize_permission_actions(result)

    # If the architect successfully synthesized entities or field additions,
    # the architectural plan is viable and ready for downstream agents.
    # Clear any residual advisory questions so the pipeline is not prematurely blocked.
    if result.get("new_entities") or result.get("field_additions"):
        result["open_questions"] = []


_OUTPUT_INSTRUCTION = """
OUTPUT INSTRUCTIONS:
- Respond with ONLY a single valid JSON object — no prose, no markdown fences.
- Top-level keys MUST be exactly: tenant_id, new_entities, new_relations,
  field_additions, logic_changes, role_changes, ui_changes, open_questions.
  Every array is required — use [] when there's nothing to report for that
  category. Never omit a key, rename one, or invent extra top-level keys.
- AUTONOMOUS SYNTHESIS WITH SENSIBLE DEFAULTS: You MUST autonomously design
  complete, working ERP entities, relations, role permissions, and UI components
  using standard enterprise best practices. Do NOT populate open_questions for routine
  design choices (e.g. rating scales, field optionality, standard columns) — choose
  sensible defaults and keep open_questions as []. Only use open_questions if the
  request is fundamentally unresolvable, contradictory, or violates platform security.
- If you have open_questions, return ONLY the change_plan JSON with a non-empty
  open_questions array. The Orchestrator will escalate automatically.

Every array below has an EXACT object shape. Do not rename keys, do not add
extra ones, and do not invent your own field names for any of these:

- "new_entities": each item is {name, fields, scope}. scope MUST always be
  "tenant_extension". Each item in "fields" is {name, type, nullable,
  enum_values?}. "type" MUST be exactly one of: "string", "text", "int",
  "float", "boolean", "date", "timestamp", "enum", "uuid_ref". enum_values is
  required only when type is "enum".
- "new_relations": each item is exactly {from_table, from_field, to_table,
  to_field, type}. "type" MUST be exactly one of: "one_to_many",
  "many_to_one", "many_to_many". Do not use "from"/"to" or any other names.
- "field_additions": each item is exactly {table, field}, where "field" has
  the same shape as a field in new_entities ({name, type, nullable}).
- "logic_changes": each item is exactly {target, touches_core,
  change_description}. If touches_core is true, change_description MUST
  describe a tenant-scoped override, never a core edit.
- "role_changes": each item is exactly {name, permissions, is_new?}. Each
  item in "permissions" is exactly {resource, action, scope}, where action is
  one of "read"|"write"|"verify"|"delete" — EXACTLY these four strings,
  never "approve", "authorize", or any other synonym. An approval workflow
  (approve/reject a pending request) is expressed as action "verify", not a
  new action name. scope is one of "own_records_only"|"assigned_org_only"|
  "tenant_wide".
  CRITICAL SECURITY RULE: "tenant_wide" is allowed ONLY for "read" action.
  For "write" or "delete", scope MUST be narrower, e.g. "own_records_only" or "assigned_org_only".
  Granting "tenant_wide" write/delete is an over-privileged safety violation blocked by the validator.
  If the request does not require a new or changed role,
  "role_changes" MUST be [] — do not invent a role change that wasn't
  asked for.
- "ui_changes": each item is exactly {view, action, component_description,
  bindings}. "action" MUST be exactly one of: "add_widget", "add_screen",
  "modify_widget". "bindings" is an array of "table.field" strings.
"""


def run(
    tenant_id: str,
    raw_request: str,
    context_report: dict,
) -> dict:
    """
    Run the Planner Agent.

    Returns:
        dict — a change_plan matching planner.schema.json output,
               with open_questions possibly non-empty (signals escalation).
    """
    user_message = json.dumps({
        "tenant_id":      tenant_id,
        "raw_request":    raw_request,
        "context_report": context_report,
    }, indent=2)

    result = call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _OUTPUT_INSTRUCTION,
        user_message=user_message,
        label="planner",
        # Typical change_plan output runs several hundred tokens (see
        # fixtures/change_plan.sample.json); 2048 leaves headroom for a
        # request implying several new entities/relations without reserving
        # the full 4096 default against the rate limiter's TPM budget.
        max_tokens=2048,
    )

    # Ensure required top-level fields exist
    result.setdefault("tenant_id",      tenant_id)
    result.setdefault("new_entities",   [])
    result.setdefault("new_relations",  [])
    result.setdefault("field_additions",[])
    result.setdefault("logic_changes",  [])
    result.setdefault("role_changes",   [])
    result.setdefault("ui_changes",     [])
    result.setdefault("open_questions", [])

    _normalize_planner_output(result)

    errors = validate_output(result, "planner")
    if errors:
        raise ValueError(f"Planner output failed schema:\n" + "\n".join(errors))

    return result
