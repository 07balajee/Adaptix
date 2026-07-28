"""
agents/orchestrator/state.py
-----------------------------
PipelineState TypedDict for the LangGraph orchestrator.

IMPORTANT: Do NOT store callables in the state — LangGraph's MemorySaver
serialises state to msgpack between every node. Functions are not serialisable.
Agent function overrides are injected as closures at graph-build time instead.
"""

from __future__ import annotations

from typing import Any, Optional
from typing_extensions import TypedDict


class PipelineState(TypedDict, total=False):
    """
    Accumulates data as it flows through the LangGraph pipeline.

    Fields use total=False so nodes only need to return the keys they update.
    LangGraph merges each node's output dict into the running state automatically.
    """

    # ── Input (always set at invocation) ─────────────────────────────────
    tenant_id:            str
    raw_request:          str
    skip_classification:  bool   # True in tests to bypass LLM classification

    # ── Classification (set by node_classify) ────────────────────────────
    request_type:         str    # "new_module" | "field_or_view_change" | "unclear"
    clarifying_question:  Optional[str]

    # ── Agent outputs (accumulated as graph runs) ─────────────────────────
    context_report:       Optional[dict]
    change_plan:          Optional[dict]
    ordered_changeset:    Optional[dict]
    compiled:             Optional[dict]
    validation_report:    Optional[dict]

    # ── Control flow ─────────────────────────────────────────────────────
    status:               str    # "running" | "pass" | "fail" | "escalated" | "unclear"
    escalation:           Optional[dict]
    plain_summary:        str


def initial_state(
    tenant_id: str,
    raw_request: str,
    skip_classification: bool = False,
    request_type: str = "new_module",
) -> PipelineState:
    """Build the serialisable initial state for a new pipeline run."""
    return PipelineState(
        tenant_id=tenant_id,
        raw_request=raw_request,
        skip_classification=skip_classification,
        request_type=request_type,
        clarifying_question=None,
        context_report=None,
        change_plan=None,
        ordered_changeset=None,
        compiled=None,
        validation_report=None,
        status="running",
        escalation=None,
        plain_summary="",
    )
