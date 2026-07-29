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


def _slim_context_for_composer(context_report: dict) -> dict:
    """
    The Composer sequences and conflict-checks against this tenant's existing
    extensions/roles/logic overrides — it doesn't need the full field-level
    breakdown of every core table, only that the tables exist (for naming
    collisions). Sending the full core_schema was the single largest
    contributor to request size and pushed real tenants (core-erp's actual
    ~11-table schema) over small-model per-request token limits. Everything
    else Composer actually reasons about stays untouched.
    """
    core_tables = context_report.get("core_schema", {}).get("tables", [])
    return {
        **context_report,
        "core_schema": {
            "tables": [{"name": t.get("name"), "scope": t.get("scope", "core")} for t in core_tables]
        },
    }

_OUTPUT_INSTRUCTION = """
OUTPUT INSTRUCTIONS:
- Respond with ONLY a single valid JSON object — no prose, no markdown fences.
- Top-level keys MUST be exactly: tenant_id, ordered_changeset, conflicts_found,
  escalations. Do not rename "ordered_changeset" to "changeset", "steps", or
  anything else — the field name is literal and validated exactly as written.
- "ordered_changeset" is an array of step objects. Sequence order: schema →
  relation → permission → logic_override → ui (UI always last).
- Every step MUST have: step (int ≥1), type, depends_on_steps (array of ints),
  detail (object), risk_level ("low"|"medium"|"high").
- The "type" field MUST be exactly one of these five literal strings —
  do not invent synonyms like "entity_creation" or "grant_permission":
  "schema", "relation", "permission", "logic_override", "ui"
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
        "context_report":             _slim_context_for_composer(context_report),
        "prior_changesets_for_tenant": prior_changesets or [],
    }, indent=2)

    result = call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _OUTPUT_INSTRUCTION,
        user_message=user_message,
        label="composer",
    )

    # "ordered_changeset" is the whole point of this agent's output. Models
    # occasionally name the same array "changeset" or "steps" instead of
    # following the schema exactly — recover those near-misses rather than
    # silently defaulting to [] (which would report success while actually
    # generating nothing downstream). Anything else still fails loudly.
    if "ordered_changeset" not in result:
        for alias in ("changeset", "steps", "ordered_steps", "sequence"):
            if alias in result and isinstance(result[alias], list):
                result["ordered_changeset"] = result.pop(alias)
                break
    if "ordered_changeset" not in result:
        raise ValueError(
            f"[composer] LLM response is missing the required 'ordered_changeset' "
            f"key (got keys: {list(result.keys())}). Raw response did not match "
            f"the composer.schema.json contract."
        )

    result.setdefault("tenant_id",       tenant_id)
    result.setdefault("conflicts_found", [])
    result.setdefault("escalations",     [])

    errors = validate_output(result, "composer")
    if errors:
        raise ValueError(f"Composer output failed schema:\n" + "\n".join(errors))

    return result
