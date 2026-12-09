"""
agents/shared/prompts.py
--------------------------
Shared prompt-assembly helper for every LLM-calling agent.

Every docs/agent_prompts/*.md file documents a "Sample output:
fixtures/X.sample.json" reference in its prose header, above the fenced
instruction block. Each agent used to load only the fenced block — correct
for the instructions themselves, but it silently dropped that reference, so
the model never actually saw a concrete, correctly-shaped example, only
prose rules describing one.

That gap is what let three separate format-drift bugs ship before anyone
caught them live: the Compiler emitting a role_def as raw SQL instead of
JSON, the Conflict Resolver returning resolution_notes as a list instead of
a string, and the Compiler generating an override_function as an untenanted
stub. All three are the same failure mode. Appending the real fixture as a
worked example fixes that mode for every agent going forward, not just the
one instance already patched in each agent's own rules.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Callable

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_FIXTURES_DIR = _REPO_ROOT / "fixtures"


def load_agent_prompt(
    prompt_path: Path,
    example_fixture: str | None = None,
    trim_example: Callable[[dict], dict] | None = None,
) -> str:
    """
    Load an agent_prompts/*.md file's fenced instruction block, and — when
    example_fixture names a real file in fixtures/ — append it as a
    concrete worked example of the expected output shape.

    example_fixture is None for agents with no natural fixture to show
    (e.g. the Orchestrator's classify step, whose output shape is a
    two-field object simple enough not to need one).

    trim_example, when given, shrinks the loaded fixture before embedding
    it — the example's job is showing shape/naming CONVENTIONS (a role_def
    is JSON not SQL, an override function is named "<fn>__<tenant>"), not
    replaying a full realistic multi-step scenario. Embedding the whole
    fixture on every single call adds several hundred tokens of pure fixed
    overhead each time (measured: +733 tokens for planner, +632 for
    compiler) — real cost with no correctness benefit once one example of
    each distinct shape has been shown.
    """
    text = prompt_path.read_text(encoding="utf-8")
    lines = text.splitlines()
    inside = False
    out: list[str] = []
    for line in lines:
        if line.strip().startswith("```"):
            inside = not inside
            continue
        if inside:
            out.append(line)
    prompt = "\n".join(out).strip()

    if example_fixture:
        fixture_path = _FIXTURES_DIR / example_fixture
        if fixture_path.exists():
            data = json.loads(fixture_path.read_text(encoding="utf-8"))
            if trim_example:
                data = trim_example(data)
            example = json.dumps(data, indent=2)
            prompt += (
                "\n\nEXAMPLE OUTPUT — shape and convention reference only. "
                "This is a different tenant's real accepted output; match "
                "its field names, nesting, and naming conventions exactly, "
                "but never copy its specific values into your own response:\n"
                + example
            )

    return prompt
