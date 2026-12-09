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
from agents.shared.prompts import load_agent_prompt
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "composer.md"

def _trim_example(data: dict) -> dict:
    """One step per distinct type instead of the fixture's full 7-step
    scenario — same shape coverage (schema, relation, permission,
    logic_override, ui), fewer tokens paid on every call."""
    seen: set[str] = set()
    kept = []
    for step in data.get("ordered_changeset", []):
        t = step.get("type")
        if t not in seen:
            seen.add(t)
            kept.append(step)
    return {**data, "ordered_changeset": kept}


_AGENT_PROMPT = load_agent_prompt(_PROMPT_PATH, "ordered_changeset.sample.json", _trim_example)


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
        # See planner/agent.py for why this is capped well under the 4096
        # default — ordered_changeset output is comparable in size to the
        # change_plan it's derived from (fixtures/ordered_changeset.sample.json).
        max_tokens=2048,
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

    _normalize_composer_output(result)

    errors = validate_output(result, "composer")
    if errors:
        raise ValueError(f"Composer output failed schema:\n" + "\n".join(errors))

    return result


_STEP_TYPE_MAP = {
    "schema": "schema",
    "table": "schema",
    "migration": "schema",
    "entity": "schema",
    "relation": "relation",
    "foreign_key": "relation",
    "relationship": "relation",
    "permission": "permission",
    "role": "permission",
    "role_def": "permission",
    "roles": "permission",
    "logic_override": "logic_override",
    "override": "logic_override",
    "logic": "logic_override",
    "function": "logic_override",
    "ui": "ui",
    "ui_component": "ui",
    "component": "ui",
    "view": "ui",
}


def _normalize_composer_output(result: dict) -> None:
    steps = result.get("ordered_changeset", [])
    if not isinstance(steps, list):
        result["ordered_changeset"] = []
        return

    for idx, step in enumerate(steps, start=1):
        if not isinstance(step, dict):
            continue
        step.setdefault("step", idx)
        stype = str(step.get("type", "schema")).strip().lower()
        step["type"] = _STEP_TYPE_MAP.get(stype, "schema")

        if not isinstance(step.get("depends_on_steps"), list):
            step["depends_on_steps"] = []
        else:
            step["depends_on_steps"] = [
                int(s) for s in step["depends_on_steps"]
                if str(s).isdigit() and int(s) >= 1
            ]

        if not isinstance(step.get("detail"), dict):
            step["detail"] = {}

        risk = str(step.get("risk_level", "low")).strip().lower()
        if risk not in ("low", "medium", "high"):
            risk = "low"
        step["risk_level"] = risk

        if risk in ("medium", "high") and not step.get("risk_reason"):
            step["risk_reason"] = f"Step {step['step']} carries {risk} risk as a tenant-scoped modification."
