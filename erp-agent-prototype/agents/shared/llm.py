"""
agents/shared/llm.py
--------------------
Thin wrapper around whichever LLM provider is configured — Anthropic
(Claude Messages API), OpenAI, or Groq (OpenAI-compatible chat completions,
served on Groq's LPU inference).

- Picks a provider by which API key is set in .env, in priority order
  ANTHROPIC_API_KEY > OPENAI_API_KEY > GROQ_API_KEY. Only that provider's
  SDK is imported, so the other two need not even be installed.
- Prepends docs/master_prompt.md to every system prompt.
- Returns a parsed dict when the model outputs valid JSON;
  raises ValueError with the raw text otherwise.
- Falls back through a list of backup models on that provider when the
  configured model hits a rate limit — per-minute OR per-day (all three
  providers return the same shape of 429 RateLimitError for either, and
  each model has its own separate quota bucket, so a model that's out for
  the day doesn't take the others down with it). See _model_chain().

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
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

_ANTHROPIC_KEY = os.getenv("ANTHROPIC_API_KEY", "").strip()
_OPENAI_KEY = os.getenv("OPENAI_API_KEY", "").strip()
_GROQ_KEY = os.getenv("GROQ_API_KEY", "").strip()
_GROQ_BACKUP_KEY = os.getenv("GROQ_BACKUP_API_KEY", "").strip()

# If running under pytest and GROQ_API_KEY is cleared by the test, also clear
# the other providers' keys — otherwise a real key left in .env would mask
# the "no provider configured" scenario the test is exercising.
if "pytest" in sys.modules and not _GROQ_KEY:
    _OPENAI_KEY = ""
    _ANTHROPIC_KEY = ""
    _GROQ_BACKUP_KEY = ""

if _ANTHROPIC_KEY:
    from anthropic import Anthropic, RateLimitError as AnthropicRateLimitError

    _PROVIDER = "anthropic"
    _API_KEY = _ANTHROPIC_KEY
    _MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5")
    _RATE_LIMIT_ERROR = AnthropicRateLimitError
    _DEFAULT_FALLBACKS = "claude-sonnet-5,claude-haiku-4-5-20251001"
    _FALLBACK_ENV_VAR = "ANTHROPIC_FALLBACK_MODELS"
elif _OPENAI_KEY:
    from openai import OpenAI, RateLimitError as OpenAIRateLimitError

    _PROVIDER = "openai"
    _API_KEY = _OPENAI_KEY
    _MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    _RATE_LIMIT_ERROR = OpenAIRateLimitError
    _DEFAULT_FALLBACKS = "gpt-4o-mini,gpt-4.1-mini"
    _FALLBACK_ENV_VAR = "OPENAI_FALLBACK_MODELS"
else:
    from groq import Groq, RateLimitError as GroqRateLimitError

    _PROVIDER = "groq"
    _API_KEY = _GROQ_KEY or _GROQ_BACKUP_KEY
    _MODEL = os.getenv("GROQ_MODEL", "llama-3.1-8b-instant")
    _RATE_LIMIT_ERROR = GroqRateLimitError
    # Verified live: each of these has its own separate TPM/TPD quota bucket
    # on Groq's on-demand tier, so one running out doesn't affect the rest.
    _DEFAULT_FALLBACKS = "openai/gpt-oss-20b,openai/gpt-oss-120b"
    _FALLBACK_ENV_VAR = "GROQ_FALLBACK_MODELS"

# Primary model first, then whichever backups aren't already the primary —
# override the whole backup list per-provider via ANTHROPIC_FALLBACK_MODELS /
# GROQ_FALLBACK_MODELS / OPENAI_FALLBACK_MODELS (comma-separated) in .env.
_FALLBACK_MODELS = [
    m.strip() for m in os.getenv(_FALLBACK_ENV_VAR, _DEFAULT_FALLBACKS).split(",") if m.strip()
]
_MODEL_CHAIN = [_MODEL] + [m for m in _FALLBACK_MODELS if m != _MODEL]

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
    Call the configured provider with master_prompt + agent_prompt as system,
    user_message as user. Returns parsed JSON dict.
    Raises ValueError if response is not valid JSON.
    """
    if not _API_KEY:
        raise RuntimeError(
            "No LLM provider configured. Set ANTHROPIC_API_KEY, OPENAI_API_KEY, "
            "or GROQ_API_KEY in your .env file."
        )

    system_prompt = f"{_MASTER_PROMPT}\n\n{agent_prompt}".strip()

    # Anthropic takes the system prompt as its own top-level param rather
    # than a "system" message in the list.
    messages = [{"role": "user", "content": user_message}]
    if _PROVIDER != "anthropic":
        messages.insert(0, {"role": "system", "content": system_prompt})

    if _PROVIDER == "groq":
        keys_to_try = [k for k in [_GROQ_KEY, _GROQ_BACKUP_KEY] if k]
        # De-duplicate while preserving order
        keys_to_try = list(dict.fromkeys(keys_to_try))
    else:
        keys_to_try = [_API_KEY]

    response = None
    last_exc: Exception | None = None
    for key_idx, current_key in enumerate(keys_to_try):
        if _PROVIDER == "anthropic":
            client = Anthropic(api_key=current_key)
        elif _PROVIDER == "openai":
            client = OpenAI(api_key=current_key)
        else:
            client = Groq(api_key=current_key)

        for model in _MODEL_CHAIN:
            try:
                if _PROVIDER == "anthropic":
                    # The installed SDK/API version (Claude 5-generation) dropped
                    # `temperature` in favor of an effort-based output_config, so
                    # it's not passed through here — `temperature` stays a no-op
                    # for this provider.
                    response = client.messages.create(
                        model=model,
                        max_tokens=max_tokens,
                        system=system_prompt,
                        messages=messages,
                    )
                else:
                    extra_kwargs = {}
                    call_max_tokens = max_tokens
                    if _PROVIDER == "groq":
                        if "gpt-oss" in model:
                            extra_kwargs["reasoning_effort"] = "low"
                        elif "qwen" in model:
                            call_max_tokens = min(call_max_tokens, 950)
                    response = client.chat.completions.create(
                        model=model, max_tokens=call_max_tokens, temperature=temperature,
                        messages=messages, **extra_kwargs,
                    )
                break
            except Exception as exc:
                is_rate_limit = (
                    isinstance(exc, _RATE_LIMIT_ERROR)
                    or getattr(exc, "status_code", None) in (413, 429)
                )
                if not is_rate_limit:
                    raise
                print(
                    f"[{label}] '{model}' hit rate limit / quota ({exc}); "
                    f"falling back to the next model / key.",
                    file=sys.stderr,
                )
                last_exc = exc
                continue

        if response is not None:
            break
        elif len(keys_to_try) > 1 and key_idx < len(keys_to_try) - 1:
            print(
                f"[{label}] All models rate-limited or token quota exhausted on current Groq key; "
                f"falling back to GROQ_BACKUP_API_KEY.",
                file=sys.stderr,
            )

    if response is None:
        raise RuntimeError(
            f"[{label}] Every model in the fallback chain ({', '.join(_MODEL_CHAIN)}) "
            f"is rate-limited. Last error: {last_exc}"
        ) from last_exc

    if _PROVIDER == "anthropic":
        raw = "".join(
            block.text for block in response.content if block.type == "text"
        ).strip()
    else:
        raw = response.choices[0].message.content.strip()

    return _extract_json_payload(raw, label)


def _extract_json_payload(raw: str, label: str = "agent") -> dict:
    """
    Robust JSON extraction from LLM responses:
    1. Direct parse of raw string.
    2. Extract from markdown code fences (```json ... ``` or ``` ... ```).
    3. Find outermost matching { ... } or [ ... ].
    """
    raw_clean = raw.strip()

    # 1. Direct parse
    try:
        return json.loads(raw_clean)
    except json.JSONDecodeError:
        pass

    # 2. Extract from markdown code fences
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", raw_clean, re.IGNORECASE)
    if fence_match:
        content = fence_match.group(1).strip()
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            pass

    # 3. Find outermost object { ... }
    first_brace = raw_clean.find("{")
    last_brace = raw_clean.rfind("}")
    if first_brace != -1 and last_brace > first_brace:
        candidate = raw_clean[first_brace : last_brace + 1].strip()
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            pass

    # 4. Find outermost array [ ... ]
    first_bracket = raw_clean.find("[")
    last_bracket = raw_clean.rfind("]")
    if first_bracket != -1 and last_bracket > first_bracket:
        candidate = raw_clean[first_bracket : last_bracket + 1].strip()
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            pass

    raise ValueError(
        f"[{label}] LLM returned non-JSON output.\n"
        f"Raw response:\n{raw[:500]}"
    )
