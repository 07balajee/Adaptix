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
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "planner.md"


def _load_agent_prompt() -> str:
    text = _PROMPT_PATH.read_text(encoding="utf-8")
    lines = text.splitlines()
    inside = False
    out = []
    for line in lines:
        if line.strip().startswith("```"):
            inside = not inside
            continue
        if inside:
            out.append(line)
    return "\n".join(out).strip()


_AGENT_PROMPT = _load_agent_prompt()

_OUTPUT_INSTRUCTION = """
OUTPUT INSTRUCTIONS:
- Respond with ONLY a single valid JSON object — no prose, no markdown fences.
- Top-level keys MUST be exactly: tenant_id, new_entities, new_relations,
  field_additions, logic_changes, role_changes, ui_changes, open_questions.
  Every array is required — use [] when there's nothing to report for that
  category. Never omit a key, rename one, or invent extra top-level keys.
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
  one of "read"|"write"|"verify"|"delete" and scope is one of
  "own_records_only"|"assigned_org_only"|"tenant_wide". If the request does
  not require a new or changed role, "role_changes" MUST be [] — do not
  invent a role change that wasn't asked for.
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

    errors = validate_output(result, "planner")
    if errors:
        raise ValueError(f"Planner output failed schema:\n" + "\n".join(errors))

    return result
