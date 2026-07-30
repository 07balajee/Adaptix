"""
webapp/server.py
-----------------
FastAPI app for the ERP Agent pipeline UI.

Serves the static frontend and exposes:
    GET  /api/health           - Anthropic key / DB connectivity status
    GET  /api/tenants          - tenants available to run a request against
    POST /api/pipeline/stream  - Server-Sent Events stream of pipeline progress

Run from the erp-agent-prototype directory:
    uvicorn webapp.server:app --reload
"""

from __future__ import annotations

import json
import os
import queue
import threading
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Any

load_dotenv()

_STATIC_DIR = Path(__file__).resolve().parent / "static"

app = FastAPI(title="ERP Agent Pipeline")
app.mount("/static", StaticFiles(directory=_STATIC_DIR), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(_STATIC_DIR / "index.html")


class RunRequest(BaseModel):
    tenant_id: str
    raw_request: str


def _db_reachable(env_var: str) -> bool:
    url = os.getenv(env_var, "")
    if not url:
        return False
    try:
        import psycopg2

        conn = psycopg2.connect(url, connect_timeout=3)
        conn.close()
        return True
    except Exception:
        return False


@app.get("/api/health")
def health() -> dict:
    return {
        "groq_key_set": bool(os.getenv("GROQ_API_KEY", "").strip()),
        "model": os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"),
        "database_connected": _db_reachable("DATABASE_URL"),
        "sandbox_connected": _db_reachable("SANDBOX_DATABASE_URL"),
    }


@app.get("/api/tenants")
def tenants() -> dict:
    try:
        from agents.shared.db import get_conn

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id, name FROM tenants ORDER BY id")
                rows = [dict(r) for r in cur.fetchall()]
        if rows:
            return {"tenants": rows}
    except Exception:
        pass
    dev_tenant = os.getenv("DEV_TENANT_ID", "college_b")
    return {"tenants": [{"id": dev_tenant, "name": dev_tenant}]}


_NODE_LABELS = {
    "node_classify": "Orchestrator — classify",
    "run_context": "Context Agent",
    "run_planner": "Planner Agent",
    "run_composer": "Composer Agent",
    "run_compiler": "Compiler Agent",
    "run_validator": "Validator Agent",
    "node_format_result": "Orchestrator — result",
}

_NODE_ORDER = list(_NODE_LABELS.keys())


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _stream(tenant_id: str, raw_request: str):
    from agents.orchestrator.agent import stream_pipeline

    events: "queue.Queue" = queue.Queue()

    def worker() -> None:
        try:
            for chunk in stream_pipeline(tenant_id=tenant_id, raw_request=raw_request):
                events.put(("node", chunk))
        except Exception as exc:  # defensive: surface to the UI instead of hanging
            events.put(("error", str(exc)))
        finally:
            events.put(("done", None))

    threading.Thread(target=worker, daemon=True).start()

    # Let the UI know the full expected node order up front, for rendering
    # placeholders before each node actually starts.
    yield _sse("plan", {"nodes": [{"node": n, "label": _NODE_LABELS[n]} for n in _NODE_ORDER]})

    while True:
        kind, payload = events.get()
        if kind == "done":
            yield _sse("done", {})
            break
        if kind == "error":
            yield _sse("error", {"message": payload})
            break
        node, state = payload["node"], payload["state"]
        yield _sse(
            "node",
            {"node": node, "label": _NODE_LABELS.get(node, node), "state": state},
        )


@app.post("/api/pipeline/stream")
def run_pipeline_stream(req: RunRequest) -> StreamingResponse:
    return StreamingResponse(
        _stream(req.tenant_id, req.raw_request),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class PromoteRequest(BaseModel):
    tenant_id: str
    ordered_changeset: list[dict]
    generated_artifacts: list[dict]
    validation_report: dict[str, Any]


@app.post("/api/pipeline/promote")
def promote_pipeline_result(req: PromoteRequest) -> dict:
    """
    Human-approval endpoint: takes the exact payload already streamed to the
    browser at the end of a pipeline run (no server-side pending-approval
    state — the caller holds it between "preview shown" and "approve
    clicked") and applies it to the live core_erp database.
    """
    from agents.promoter.promote import promote_changeset, PromotionRejected

    try:
        result = promote_changeset(
            req.tenant_id, req.ordered_changeset, req.generated_artifacts, req.validation_report
        )
    except PromotionRejected as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Promotion failed: {exc}") from exc

    return {"status": "promoted", **result}


class RollbackRequest(BaseModel):
    tenant_id: str


@app.post("/api/pipeline/rollback")
def rollback_pipeline_result(req: RollbackRequest) -> dict:
    """
    Human-triggered undo: reverts a tenant's live UI spec / schema spec to
    the version that was live before the most recent promotion. Standalone
    from the main pipeline — called only when a human decides a promoted
    change needs to be undone.
    """
    from agents.rollback.rollback import rollback_tenant, RollbackRejected

    try:
        result = rollback_tenant(req.tenant_id)
    except RollbackRejected as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Rollback failed: {exc}") from exc

    return {"status": "rolled_back", **result}


class ResolveConflictRequest(BaseModel):
    tenant_id: str
    change_plan: dict[str, Any]
    context_report: dict[str, Any]
    conflicting_changeset: dict[str, Any]
    prior_changesets: list[dict] = []


@app.post("/api/pipeline/resolve-conflict")
def resolve_conflict(req: ResolveConflictRequest) -> dict:
    """
    Human-triggered auto-resolution attempt: takes a Composer run that came
    back with conflicts_found/escalations and asks the Conflict Resolver
    Agent to fix it, instead of the human resolving it by hand. Standalone
    from the main pipeline — called explicitly from the UI's escalation view.
    """
    from agents.conflict_resolver.agent import run as resolve_run

    try:
        result = resolve_run(
            req.tenant_id,
            req.change_plan,
            req.context_report,
            req.conflicting_changeset,
            prior_changesets=req.prior_changesets,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Conflict resolution failed: {exc}") from exc

    return result
