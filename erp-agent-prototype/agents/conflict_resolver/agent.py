"""
agents/conflict_resolver/agent.py
-----------------------------------
Conflict Resolver Agent — attempts an automatic, safe resolution of a
conflict the Composer Agent already escalated.

Makes a Claude LLM call. Returns a dict matching conflict_resolver.schema.json.

Standalone / on-demand: not wired into the Orchestrator's LangGraph pipeline.
It is only invoked explicitly, after a Composer run comes back with
conflicts_found/escalations, when a human wants to try auto-resolution
before reviewing the conflict by hand.

Usage:
    from agents.conflict_resolver.agent import run

    result = run(
        tenant_id="college_b",
        change_plan={...},              # Planner output
        context_report={...},           # Context Agent output
        conflicting_changeset={...},    # escalated Composer output
        prior_changesets=[],
    )
"""

from __future__ import annotations

import json
from pathlib import Path

from agents.shared.llm import call_llm
from agents.shared.prompts import load_agent_prompt
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "conflict_resolver.md"

_AGENT_PROMPT = load_agent_prompt(_PROMPT_PATH, "conflict_resolver.sample.json")

_OUTPUT_INSTRUCTION = """
OUTPUT INSTRUCTIONS:
- Respond with ONLY a single valid JSON object — no prose, no markdown fences.
- Top-level keys MUST be exactly: tenant_id, resolved, resolution_notes, and
  either ordered_changeset (if resolved is true) or escalations (if resolved
  is false).
- "resolved" is a boolean. Do not guess if unsure — set it to false.
- If resolved is true, ordered_changeset must follow the same step shape as
  the Composer Agent's output: step (int >=1), type (one of "schema",
  "relation", "permission", "logic_override", "ui"), depends_on_steps
  (array of ints), detail (object), risk_level ("low"|"medium"|"high").
- If resolved is false, escalations must be a non-empty array of Escalation
  objects (reason, blocking=true).
- resolution_notes must address every entry in
  conflicting_changeset.conflicts_found, whether resolved or not.
- resolution_notes MUST be a single string, never an array — one paragraph
  covering every conflict, not one list item per conflict.
"""


def run(
    tenant_id: str,
    change_plan: dict,
    context_report: dict,
    conflicting_changeset: dict,
    prior_changesets: list | None = None,
) -> dict:
    """
    Run the Conflict Resolver Agent.
    Returns a validated conflict_resolver output dict.
    """
    user_message = json.dumps({
        "tenant_id":                   tenant_id,
        "change_plan":                 change_plan,
        "context_report":              context_report,
        "conflicting_changeset":       conflicting_changeset,
        "prior_changesets_for_tenant": prior_changesets or [],
    }, indent=2)

    result = call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _OUTPUT_INSTRUCTION,
        user_message=user_message,
        label="conflict-resolver",
    )

    result.setdefault("tenant_id", tenant_id)
    if "resolved" not in result:
        raise ValueError(
            f"[conflict_resolver] LLM response is missing the required "
            f"'resolved' key (got keys: {list(result.keys())})."
        )
    result.setdefault("resolution_notes", "")
    if isinstance(result["resolution_notes"], list):
        # Near-miss recovery: models sometimes return one note per conflict
        # instead of a single string — same category of fix as the alias-key
        # recovery in composer/compiler, just for a type mismatch instead of
        # a key-name mismatch.
        result["resolution_notes"] = " ".join(str(n) for n in result["resolution_notes"])
    if result["resolved"]:
        result.setdefault("ordered_changeset", [])
        from agents.composer.agent import _normalize_composer_output
        _normalize_composer_output(result)
    else:
        result.setdefault("escalations", [])

    errors = validate_output(result, "conflict_resolver")
    if errors:
        raise ValueError(f"Conflict Resolver output failed schema:\n" + "\n".join(errors))

    return result
