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
        component_registry=[...],   # from software/core-platform/component_registry.json
    )
"""

from __future__ import annotations

import json
from pathlib import Path

from agents.shared.llm import call_llm
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "compiler.md"
_REGISTRY_PATH = _REPO / "software" / "core-platform" / "component_registry.json"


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
- Return a "generated_artifacts" array and an "errors" array.
- Each artifact MUST have: step (int), artifact_type, code (string), target_scope.
- target_scope MUST always be "tenant_extension" — NEVER "core".
- artifact_type must be one of: "migration", "override_function", "role_def", "ui_component".
- For "ui" steps: use ONLY component types from the provided component_registry. If the
  type is not in the registry, add an error entry instead of inventing a new type.
- SQL migrations must be namespaced to the tenant's extension schema (e.g. <tenant_id>_ext).
- errors is an array of {step: int, reason: string} for any steps that could not be generated.
"""


def load_component_registry() -> list[dict]:
    """Load the platform component registry from disk."""
    with open(_REGISTRY_PATH, encoding="utf-8") as f:
        return json.load(f)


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

    errors = validate_output(result, "compiler")
    if errors:
        raise ValueError(f"Compiler output failed schema:\n" + "\n".join(errors))

    return result
