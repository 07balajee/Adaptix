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
- If you have open_questions, return ONLY the change_plan JSON with a non-empty
  open_questions array. The Orchestrator will escalate automatically.
- Every logic_change that touches core MUST set touches_core: true and describe
  a tenant-scoped override in change_description.
- All new_entities must have scope: "tenant_extension".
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
