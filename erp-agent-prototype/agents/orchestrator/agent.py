"""
agents/orchestrator/agent.py
-----------------------------
Orchestrator — LangGraph StateGraph pipeline.

Graph topology:
    START
      → node_classify
          ──[unclear / escalated]──────────────────────────────► END
          ──[new_module | field_or_view_change]──► run_context
              ──[escalated]────────────────────────────────────► END
              ──[ok]──────────────────────────────► run_planner
                  ──[open_questions / escalated]───────────────► END
                  ──[ok]──────────────────────────► run_composer
                      ──[escalations]──────────────────────────► END
                      ──[ok]──────────────────────► run_compiler
                          ──[errors]───────────────────────────► END
                          ──[ok]──────────────────► run_validator
                              ──────────────────► node_format_result
                                                           ► END

Design note on agent injection
--------------------------------
LangGraph's MemorySaver serialises the full state to msgpack after every node.
Python callables (functions) are NOT msgpack-serialisable, so we cannot store
mock agent functions inside the state dict.

Instead we use a factory pattern: `build_graph(overrides={...})` accepts
injectable callables at **graph-build time**. Each node is a closure that
captures its agent function. The state itself stays clean and serialisable.

Public API (backward-compatible with existing tests):
    from agents.orchestrator.agent import run_pipeline, stream_pipeline, build_graph

    # Simple synchronous call
    result = run_pipeline(tenant_id="college_b", raw_request="...")

    # Stream per-node updates (for real-time UI)
    for chunk in stream_pipeline(tenant_id="college_b", raw_request="..."):
        print(chunk)  # {"node": "run_planner", "state": {...}}

    # Inspect or customise the graph
    graph = build_graph()
    print(graph.get_graph().draw_mermaid())
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable, Literal

from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import MemorySaver

from agents.orchestrator.state import PipelineState, initial_state
from agents.shared.llm import call_llm

_REPO = Path(__file__).resolve().parent.parent.parent
_PROMPT_PATH = _REPO / "docs" / "agent_prompts" / "orchestrator.md"


# ─────────────────────────────────────────────────────────────────────────────
# Prompt loading
# ─────────────────────────────────────────────────────────────────────────────

def _load_agent_prompt() -> str:
    text = _PROMPT_PATH.read_text(encoding="utf-8")
    lines = text.splitlines()
    inside, out = False, []
    for line in lines:
        if line.strip().startswith("```"):
            inside = not inside
            continue
        if inside:
            out.append(line)
    return "\n".join(out).strip()


_AGENT_PROMPT = _load_agent_prompt()

_CLASSIFY_INSTRUCTION = """
Classify the request as exactly one of:
  "field_or_view_change" — small: new field, new computed widget, minor UI tweak
  "new_module"           — new entities, new roles, new screens
  "unclear"              — not enough info; ask ONE clarifying question

Respond with ONLY this JSON (no prose):
{
  "request_type": "<one of the three above>",
  "clarifying_question": "<only if unclear, else null>"
}
"""


def classify_request(raw_request: str, tenant_id: str) -> dict:
    """LLM-based request classification."""
    return call_llm(
        agent_prompt=_AGENT_PROMPT + "\n\n" + _CLASSIFY_INSTRUCTION,
        user_message=json.dumps({"tenant_id": tenant_id, "raw_request": raw_request}),
        label="orchestrator-classify",
        temperature=0.0,
    )


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _escalate_state(reason: str) -> dict:
    return {
        "status":        "escalated",
        "escalation":    {"reason": reason, "blocking": True},
        "plain_summary": f"The pipeline encountered a problem: {reason}",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Node factory functions
# Each factory returns a node function that is a closure over its agent_fn.
# This keeps callable dependencies OUT of the serialisable state.
# ─────────────────────────────────────────────────────────────────────────────

def _make_node_classify(classify_fn: Callable) -> Callable:
    def node_classify(state: PipelineState) -> dict:
        if state.get("skip_classification"):
            return {"request_type": state.get("request_type", "new_module"),
                    "clarifying_question": None}
        try:
            result = classify_fn(state["raw_request"], state["tenant_id"])
            rtype  = result.get("request_type", "unclear")
            cq     = result.get("clarifying_question")
        except Exception as exc:
            return _escalate_state(f"Classification failed: {exc}")

        if rtype == "unclear":
            return {
                "request_type":        "unclear",
                "clarifying_question": cq,
                "status":              "unclear",
                "plain_summary":       cq or "Please clarify your request.",
            }
        return {"request_type": rtype, "clarifying_question": cq}
    return node_classify


def _make_node_context(context_fn: Callable) -> Callable:
    def node_context(state: PipelineState) -> dict:
        try:
            report = context_fn(state["tenant_id"], state["request_type"])
            return {"context_report": report}
        except Exception as exc:
            return _escalate_state(f"Context Agent failed: {exc}")
    return node_context


def _make_node_planner(planner_fn: Callable) -> Callable:
    def node_planner(state: PipelineState) -> dict:
        try:
            plan = planner_fn(
                state["tenant_id"],
                state["raw_request"],
                state["context_report"],
            )
        except Exception as exc:
            return _escalate_state(f"Planner Agent failed: {exc}")

        if plan.get("open_questions"):
            questions = plan["open_questions"]
            q = "; ".join(questions)
            return {
                "change_plan": plan,
                "status":      "escalated",
                "escalation":  {
                    "reason":               q,
                    "blocking":             True,
                    "needs_human_input_on": questions,
                },
                "plain_summary": f"I need more information before I can proceed: {q}",
            }
        return {"change_plan": plan}
    return node_planner


def _make_node_composer(composer_fn: Callable) -> Callable:
    def node_composer(state: PipelineState) -> dict:
        try:
            changeset = composer_fn(
                state["tenant_id"],
                state["change_plan"],
                state["context_report"],
                prior_changesets=[],
            )
        except Exception as exc:
            return _escalate_state(f"Composer Agent failed: {exc}")

        if changeset.get("escalations"):
            esc = changeset["escalations"][0]
            return {
                "ordered_changeset": changeset,
                "status":            "escalated",
                "escalation":        esc,
                "plain_summary":     (
                    f"A conflict was found that requires human review: "
                    f"{esc.get('reason')}"
                ),
            }
        return {"ordered_changeset": changeset}
    return node_composer


def _make_node_compiler(compiler_fn: Callable) -> Callable:
    def node_compiler(state: PipelineState) -> dict:
        try:
            from agents.compiler.agent import load_component_registry
            registry = load_component_registry()
            compiled = compiler_fn(
                state["tenant_id"],
                state["ordered_changeset"]["ordered_changeset"],
                registry,
            )
        except Exception as exc:
            return _escalate_state(f"Compiler Agent failed: {exc}")

        if compiled.get("errors"):
            reasons = "; ".join(e.get("reason", "") for e in compiled["errors"])
            return _escalate_state(
                f"Compiler could not generate some artifacts: {reasons}"
            )
        return {"compiled": compiled}
    return node_compiler


def _make_node_validator(validator_fn: Callable) -> Callable:
    def node_validator(state: PipelineState) -> dict:
        try:
            report = validator_fn(
                state["tenant_id"],
                state["compiled"]["generated_artifacts"],
            )
            return {"validation_report": report}
        except Exception as exc:
            return _escalate_state(f"Validator Agent failed: {exc}")
    return node_validator


def _node_format_result(state: PipelineState) -> dict:
    """Final node — always runs after node_validator."""
    report  = state.get("validation_report") or {}
    overall = report.get("overall_result", "fail")

    if overall == "pass":
        preview = report.get("preview_url_or_ref", "")
        return {
            "status":        "pass",
            "plain_summary": (
                f"Your change is ready! A preview is available at: {preview}. "
                "Please review and click Approve to apply the change."
            ),
        }
    issues = "; ".join(report.get("blocking_issues", []))
    return {
        "status":        "fail",
        "plain_summary": (
            f"Validation failed and the change was blocked. Issues: {issues}. "
            "No changes have been made. Please review and try again."
        ),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Conditional edge routers
# ─────────────────────────────────────────────────────────────────────────────

def _route_after_classify(state: PipelineState) -> Literal["run_context", "__end__"]:
    s  = state.get("status", "running")
    rt = state.get("request_type", "new_module")
    if s in ("escalated", "unclear") or rt == "unclear":
        return "__end__"
    return "run_context"


def _route_after_context(state: PipelineState) -> Literal["run_planner", "__end__"]:
    return "__end__" if state.get("status") == "escalated" else "run_planner"


def _route_after_planner(state: PipelineState) -> Literal["run_composer", "__end__"]:
    return "__end__" if state.get("status") == "escalated" else "run_composer"


def _route_after_composer(state: PipelineState) -> Literal["run_compiler", "__end__"]:
    return "__end__" if state.get("status") == "escalated" else "run_compiler"


def _route_after_compiler(state: PipelineState) -> Literal["run_validator", "__end__"]:
    return "__end__" if state.get("status") == "escalated" else "run_validator"


# ─────────────────────────────────────────────────────────────────────────────
# Default real agent imports (lazy to avoid circular imports)
# ─────────────────────────────────────────────────────────────────────────────

def _default_agents() -> dict[str, Callable]:
    from agents.context.agent   import run as context_run
    from agents.planner.agent   import run as planner_run
    from agents.composer.agent  import run as composer_run
    from agents.compiler.agent  import run as compiler_run
    from agents.validator.agent import run as validator_run
    return {
        "classify_fn":  classify_request,
        "context_fn":   context_run,
        "planner_fn":   planner_run,
        "composer_fn":  composer_run,
        "compiler_fn":  compiler_run,
        "validator_fn": validator_run,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Graph builder — agent functions injected as closures (not stored in state)
# ─────────────────────────────────────────────────────────────────────────────

def build_graph(
    classify_fn:  Callable | None = None,
    context_fn:   Callable | None = None,
    planner_fn:   Callable | None = None,
    composer_fn:  Callable | None = None,
    compiler_fn:  Callable | None = None,
    validator_fn: Callable | None = None,
    checkpointer=None,
) -> Any:
    """
    Build and compile the LangGraph pipeline.

    Any agent function can be overridden for testing — they are captured as
    closures inside node functions and never stored in the serialisable state.

    Args:
        classify_fn ... validator_fn: Agent function overrides (use in tests).
        checkpointer: LangGraph checkpointer. Defaults to MemorySaver.

    Returns:
        A compiled LangGraph CompiledStateGraph ready for .invoke() / .stream().
    """
    defaults = _default_agents()

    graph = StateGraph(PipelineState)

    # ── Register nodes (each is a closure over its agent function) ────────
    graph.add_node("node_classify",      _make_node_classify(classify_fn  or defaults["classify_fn"]))
    graph.add_node("run_context",        _make_node_context(context_fn    or defaults["context_fn"]))
    graph.add_node("run_planner",        _make_node_planner(planner_fn    or defaults["planner_fn"]))
    graph.add_node("run_composer",       _make_node_composer(composer_fn  or defaults["composer_fn"]))
    graph.add_node("run_compiler",       _make_node_compiler(compiler_fn  or defaults["compiler_fn"]))
    graph.add_node("run_validator",      _make_node_validator(validator_fn or defaults["validator_fn"]))
    graph.add_node("node_format_result", _node_format_result)

    # ── Entry point ───────────────────────────────────────────────────────
    graph.add_edge(START, "node_classify")

    # ── Conditional edges ─────────────────────────────────────────────────
    graph.add_conditional_edges(
        "node_classify",
        _route_after_classify,
        {"run_context": "run_context", "__end__": END},
    )
    graph.add_conditional_edges(
        "run_context",
        _route_after_context,
        {"run_planner": "run_planner", "__end__": END},
    )
    graph.add_conditional_edges(
        "run_planner",
        _route_after_planner,
        {"run_composer": "run_composer", "__end__": END},
    )
    graph.add_conditional_edges(
        "run_composer",
        _route_after_composer,
        {"run_compiler": "run_compiler", "__end__": END},
    )
    graph.add_conditional_edges(
        "run_compiler",
        _route_after_compiler,
        {"run_validator": "run_validator", "__end__": END},
    )

    # ── Validator → format_result → END ───────────────────────────────────
    graph.add_edge("run_validator",      "node_format_result")
    graph.add_edge("node_format_result", END)

    # ── Compile ───────────────────────────────────────────────────────────
    cp = checkpointer if checkpointer is not None else MemorySaver()
    return graph.compile(checkpointer=cp)


# ─────────────────────────────────────────────────────────────────────────────
# Public API (backward-compatible)
# ─────────────────────────────────────────────────────────────────────────────

def run_pipeline(
    tenant_id: str,
    raw_request: str,
    skip_classification: bool = False,
    _classify_fn: Callable | None = None,
    _context_fn:  Callable | None = None,
    _planner_fn:  Callable | None = None,
    _composer_fn: Callable | None = None,
    _compiler_fn: Callable | None = None,
    _validator_fn: Callable | None = None,
) -> dict:
    """
    Run the full pipeline synchronously and return the final state as a dict.

    Agent function overrides are injected at graph-build time (not in state),
    keeping state serialisation clean for LangGraph's checkpointer.
    """
    graph = build_graph(
        classify_fn=_classify_fn,
        context_fn=_context_fn,
        planner_fn=_planner_fn,
        composer_fn=_composer_fn,
        compiler_fn=_compiler_fn,
        validator_fn=_validator_fn,
    )

    state  = initial_state(tenant_id, raw_request, skip_classification)
    config = {"configurable": {"thread_id": f"{tenant_id}-{id(state)}"}}
    return dict(graph.invoke(state, config=config))


def stream_pipeline(
    tenant_id: str,
    raw_request: str,
    skip_classification: bool = False,
    _classify_fn: Callable | None = None,
    _context_fn:  Callable | None = None,
    _planner_fn:  Callable | None = None,
    _composer_fn: Callable | None = None,
    _compiler_fn: Callable | None = None,
    _validator_fn: Callable | None = None,
):
    """
    Stream pipeline events — yields one dict per node completion:
        {"node": "run_planner", "state": {<partial state updates>}}

    Designed for real-time UI: each agent lights up as its node completes.
    """
    graph = build_graph(
        classify_fn=_classify_fn,
        context_fn=_context_fn,
        planner_fn=_planner_fn,
        composer_fn=_composer_fn,
        compiler_fn=_compiler_fn,
        validator_fn=_validator_fn,
    )

    state  = initial_state(tenant_id, raw_request, skip_classification)
    config = {"configurable": {"thread_id": f"{tenant_id}-stream-{id(state)}"}}

    for chunk in graph.stream(state, config=config):
        for node_name, node_state in chunk.items():
            yield {"node": node_name, "state": node_state}
