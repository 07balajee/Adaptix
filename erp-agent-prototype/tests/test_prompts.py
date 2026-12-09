"""
tests/test_prompts.py
-----------------------
Tests for agents/shared/prompts.py — the shared prompt-assembly helper that
now appends each agent's real fixture as a worked example, closing the gap
that let three separate format-drift bugs ship (role_def as SQL instead of
JSON, resolution_notes as a list instead of a string, an override_function
generated as an untenanted stub) before anyone caught them live.
"""

import sys
from pathlib import Path

_REPO = Path(__file__).resolve().parent.parent
if str(_REPO) not in sys.path:
    sys.path.insert(0, str(_REPO))

from agents.shared.prompts import load_agent_prompt

_PROMPTS_DIR = _REPO / "docs" / "agent_prompts"


class TestLoadAgentPrompt:

    def test_fenced_instructions_are_included(self):
        prompt = load_agent_prompt(_PROMPTS_DIR / "planner.md", "change_plan.sample.json")
        assert "ROLE:" in prompt

    def test_prose_outside_fence_is_excluded(self):
        """'Sample output: ...' lives outside the fence and shouldn't leak
        into the instructions verbatim as prose — only the fixture content
        appended afterward should carry that information now."""
        prompt = load_agent_prompt(_PROMPTS_DIR / "planner.md", "change_plan.sample.json")
        assert "Owner:" not in prompt

    def test_fixture_example_is_appended(self):
        prompt = load_agent_prompt(_PROMPTS_DIR / "compiler.md", "generated_artifacts.sample.json")
        assert "EXAMPLE OUTPUT" in prompt
        # the real fixture's distinctive tenant-scoped override naming convention
        assert "graduation_credit_calc__college_b" in prompt

    def test_role_def_json_shape_is_visible_in_example(self):
        """The exact convention that was missing when role_def got generated as SQL."""
        prompt = load_agent_prompt(_PROMPTS_DIR / "compiler.md", "generated_artifacts.sample.json")
        assert "role_def" in prompt
        assert "ngo_coordinator" in prompt

    def test_no_fixture_means_no_example_section(self):
        prompt = load_agent_prompt(_PROMPTS_DIR / "orchestrator.md", None)
        assert "EXAMPLE OUTPUT" not in prompt

    def test_missing_fixture_file_does_not_raise(self):
        prompt = load_agent_prompt(_PROMPTS_DIR / "planner.md", "does_not_exist.sample.json")
        assert "EXAMPLE OUTPUT" not in prompt
        assert "ROLE:" in prompt


class TestAllAgentPromptsIncludeTheirExample:
    """Regression coverage: every LLM-calling agent's assembled _AGENT_PROMPT
    must actually contain its fixture, not just reference it in prose."""

    def test_planner_prompt_has_example(self):
        from agents.planner.agent import _AGENT_PROMPT
        assert "EXAMPLE OUTPUT" in _AGENT_PROMPT

    def test_composer_prompt_has_example(self):
        from agents.composer.agent import _AGENT_PROMPT
        assert "EXAMPLE OUTPUT" in _AGENT_PROMPT

    def test_compiler_prompt_has_example(self):
        from agents.compiler.agent import _AGENT_PROMPT
        assert "EXAMPLE OUTPUT" in _AGENT_PROMPT

    def test_conflict_resolver_prompt_has_example(self):
        from agents.conflict_resolver.agent import _AGENT_PROMPT
        assert "EXAMPLE OUTPUT" in _AGENT_PROMPT
