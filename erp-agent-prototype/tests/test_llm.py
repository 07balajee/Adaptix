"""
tests/test_llm.py
-------------------
Tests for agents/shared/llm.py's model-fallback chain.

Groq (and OpenAI) apply rate limits per model, separately — a model that's
used up its per-minute OR per-day quota returns a 429 RateLimitError, while
a sibling model on the same account still has headroom (verified live this
session: llama-3.3-70b-versatile hit its 100k/day cap while
openai/gpt-oss-20b on the same Groq key had 7923/8000 TPM untouched).
call_llm() now walks a configurable chain of backup models instead of
failing the whole request the moment the configured model is rate-limited.

No real API calls — the chat client's .create() is monkeypatched per test.
"""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

import agents.shared.llm as llm

# Whichever provider is actually configured (via .env) when these tests run —
# tests patch that provider's client class and raise that provider's own
# RateLimitError, so this suite works regardless of which one is active.
_CLIENT_CLASS_NAME = {
    "anthropic": "Anthropic",
    "openai": "OpenAI",
}.get(llm._PROVIDER, "Groq")


def _rate_limit_error(message="rate limited"):
    req = httpx.Request("POST", "https://example.invalid/v1/chat/completions")
    resp = httpx.Response(429, request=req)
    return llm._RATE_LIMIT_ERROR(message, response=resp, body=None)


def _fake_response(content: str):
    resp = MagicMock()
    if llm._PROVIDER == "anthropic":
        resp.content = [MagicMock(type="text", text=content)]
    else:
        resp.choices = [MagicMock(message=MagicMock(content=content))]
    return resp


def _patch_client():
    return patch.object(llm, _CLIENT_CLASS_NAME)


def _install_create_mock(MockClient, mock_create):
    """Wire mock_create in at whichever attribute path this provider's SDK
    uses (client.messages.create vs. client.chat.completions.create)."""
    if llm._PROVIDER == "anthropic":
        MockClient.return_value.messages.create = mock_create
    else:
        MockClient.return_value.chat.completions.create = mock_create


class TestModelChain:

    def test_primary_model_is_first(self):
        assert llm._MODEL_CHAIN[0] == llm._MODEL

    def test_fallback_list_has_no_duplicate_of_primary(self):
        assert llm._MODEL_CHAIN.count(llm._MODEL) == 1

    def test_chain_has_more_than_one_model_by_default(self):
        # Guards against a future default fallback list accidentally
        # collapsing to just the primary model (defeats the whole feature).
        assert len(llm._MODEL_CHAIN) > 1


class TestCallLlmFallback:

    def test_uses_primary_model_when_it_succeeds(self):
        mock_create = MagicMock(return_value=_fake_response('{"ok": true}'))
        with _patch_client() as MockClient:
            _install_create_mock(MockClient, mock_create)
            result = llm.call_llm(agent_prompt="p", user_message="m", label="test")

        assert result == {"ok": True}
        assert mock_create.call_count == 1
        assert mock_create.call_args.kwargs["model"] == llm._MODEL_CHAIN[0]

    def test_falls_back_to_next_model_on_rate_limit(self):
        primary, backup = llm._MODEL_CHAIN[0], llm._MODEL_CHAIN[1]
        mock_create = MagicMock(
            side_effect=[_rate_limit_error(), _fake_response('{"ok": true}')]
        )
        with _patch_client() as MockClient:
            _install_create_mock(MockClient, mock_create)
            result = llm.call_llm(agent_prompt="p", user_message="m", label="test")

        assert result == {"ok": True}
        assert mock_create.call_count == 2
        assert mock_create.call_args_list[0].kwargs["model"] == primary
        assert mock_create.call_args_list[1].kwargs["model"] == backup

    def test_raises_once_every_model_in_chain_is_rate_limited(self, monkeypatch):
        monkeypatch.setattr(llm, "_GROQ_BACKUP_KEY", "")
        mock_create = MagicMock(side_effect=_rate_limit_error())
        with _patch_client() as MockClient:
            _install_create_mock(MockClient, mock_create)
            with pytest.raises(RuntimeError, match="fallback chain"):
                llm.call_llm(agent_prompt="p", user_message="m", label="test")

        assert mock_create.call_count == len(llm._MODEL_CHAIN)

    def test_non_rate_limit_errors_are_not_caught(self):
        """A real bug (bad request, auth failure, etc.) must still surface
        immediately — only rate limits should trigger a fallback attempt."""
        mock_create = MagicMock(side_effect=ValueError("not a rate limit"))
        with _patch_client() as MockClient:
            _install_create_mock(MockClient, mock_create)
            with pytest.raises(ValueError, match="not a rate limit"):
                llm.call_llm(agent_prompt="p", user_message="m", label="test")

        assert mock_create.call_count == 1

    def test_falls_back_to_backup_groq_key_when_primary_rate_limited(self, monkeypatch):
        if llm._PROVIDER != "groq":
            pytest.skip("Test specific to Groq provider key fallback")
        monkeypatch.setattr(llm, "_GROQ_BACKUP_KEY", "backup_key_sample")

        def fake_groq_init(api_key=None, **kwargs):
            client = MagicMock()
            if api_key == "backup_key_sample":
                client.chat.completions.create.side_effect = [_fake_response('{"ok": "from_backup"}')]
            else:
                client.chat.completions.create.side_effect = _rate_limit_error()
            return client

        with patch.object(llm, "Groq", side_effect=fake_groq_init):
            result = llm.call_llm(agent_prompt="p", user_message="m", label="test")

        assert result == {"ok": "from_backup"}

    def test_extract_json_payload_with_conversational_text_and_fences(self):
        text = "Here is the response:\n```json\n{\"status\": \"ok\", \"count\": 42}\n```\nHope that helps!"
        res = llm._extract_json_payload(text)
        assert res == {"status": "ok", "count": 42}

    def test_extract_json_payload_without_fences(self):
        text = "Sure! Result: {\"status\": \"success\"}. Let me know if you need more."
        res = llm._extract_json_payload(text)
        assert res == {"status": "success"}
