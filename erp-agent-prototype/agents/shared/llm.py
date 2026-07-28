"""
agents/shared/llm.py
--------------------
Thin wrapper around the Anthropic Claude API.

- Loads ANTHROPIC_API_KEY from .env automatically.
- Prepends docs/master_prompt.md to every system prompt.
- Returns a parsed dict when the model outputs valid JSON;
  raises ValueError with the raw text otherwise.

Usage:
    from agents.shared.llm import call_llm

    result = call_llm(
        agent_prompt="...",   # content of the agent's own prompt file
        user_message="...",   # the structured input for this call
        label="planner",      # for logging
    )
"""

import json
import os
from pathlib import Path

import anthropic
from dotenv import load_dotenv

load_dotenv()

_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
_MODEL = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5")

# Locate master_prompt.md relative to repo root
_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_MASTER_PROMPT_PATH = _REPO_ROOT / "docs" / "master_prompt.md"


def _load_master_prompt() -> str:
    if _MASTER_PROMPT_PATH.exists():
        text = _MASTER_PROMPT_PATH.read_text(encoding="utf-8")
        # Strip the markdown heading and fenced code block markers
        lines = text.splitlines()
        inside_block = False
        content_lines = []
        for line in lines:
            if line.strip().startswith("```"):
                inside_block = not inside_block
                continue
            if inside_block:
                content_lines.append(line)
        return "\n".join(content_lines).strip()
    return ""


_MASTER_PROMPT = _load_master_prompt()


def call_llm(
    agent_prompt: str,
    user_message: str,
    label: str = "agent",
    max_tokens: int = 4096,
    temperature: float = 0.0,
) -> dict:
    """
    Call Claude with master_prompt + agent_prompt as system, user_message as user.
    Returns parsed JSON dict.
    Raises ValueError if response is not valid JSON.
    """
    if not _API_KEY:
        raise RuntimeError(
            "ANTHROPIC_API_KEY not set. Add it to your .env file."
        )

    system_prompt = f"{_MASTER_PROMPT}\n\n{agent_prompt}".strip()

    client = anthropic.Anthropic(api_key=_API_KEY)
    response = client.messages.create(
        model=_MODEL,
        max_tokens=max_tokens,
        temperature=temperature,
        system=system_prompt,
        messages=[{"role": "user", "content": user_message}],
    )

    raw = response.content[0].text.strip()

    # Strip markdown fences if model wrapped output in ```json ... ```
    if raw.startswith("```"):
        lines = raw.splitlines()
        raw = "\n".join(
            line for line in lines if not line.strip().startswith("```")
        ).strip()

    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise ValueError(
            f"[{label}] LLM returned non-JSON output.\n"
            f"Error: {e}\nRaw response:\n{raw[:500]}"
        ) from e
