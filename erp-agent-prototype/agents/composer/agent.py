"""
agents/composer/agent.py
------------------------
Composer / Integration Agent — sequences and conflict-checks a change plan.

Makes a Claude LLM call.  Returns a dict matching composer.schema.json.

Usage:
    from agents.composer.agent import run

    result = run(
        tenant_id="college_b",
        change_plan={...},          # Planner output
        context_report={...},       # Context Agent output
        prior_changesets=[],        # changeset_history rows for this tenant
    )
"""

from __future__ import annotations

import json
from pathlib import Path

from agents.shared.llm import call_llm
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "composer.md"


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
- Sequence steps: schema → relation → permission → logic_override → ui (UI always last).
- Every step MUST have: step (int ≥1), type, depends_on_steps (array of ints),
  detail (object), risk_level ("low"|"medium"|"high").
- If risk_level is "medium" or "high", include risk_reason.
- Any step touching a core logic function must have risk_level "high" and risk_reason
  explaining it is a tenant-scoped override.
- conflicts_found and escalations must be arrays (empty if none).
"""


def run(
    tenant_id: str,
    change_plan: dict,
    context_report: dict,
    prior_changesets: list | None = None,
) -> dict:
    """
    Run the Composer Agent.
    Returns a validated ordered_changeset dict.
    """
    user_message = json.dumps({
        "tenant_id":                  tenant_id,
        "change_plan":                change_plan,
        "context_report":             context_report,
        "prior_changesets_for_tenant": prior_changesets or [],
    }, indent=2)

    result = call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _OUTPUT_INSTRUCTION,
        user_message=user_message,
        label="composer",
    )

    result.setdefault("tenant_id",         tenant_id)
    result.setdefault("ordered_changeset", [])
    result.setdefault("conflicts_found",   [])
    result.setdefault("escalations",       [])

    errors = validate_output(result, "composer")
    if errors:
        raise ValueError(f"Composer output failed schema:\n" + "\n".join(errors))

    return result
