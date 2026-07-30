# conflict_resolver agent

Implementation lives here.

- Prompt: `docs/agent_prompts/conflict_resolver.md`
- Schema: `docs/schemas/conflict_resolver.schema.json`
- Before opening a PR: `python scripts/validate_schema.py <your_output.json> conflict_resolver`

Standalone / on-demand: not part of the Orchestrator's LangGraph pipeline.
Called explicitly, after a Composer run comes back with
`conflicts_found`/`escalations` non-empty, when a human wants to try an
automatic resolution before reviewing the conflict by hand. Returns
`resolved: true` with a corrected `ordered_changeset`, or `resolved: false`
with the escalation carried through (never guesses when two resolutions are
both plausible — see the prompt's RULES section).
