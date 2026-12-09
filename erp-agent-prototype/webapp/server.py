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


@app.get("/preview/{tenant_id}")
def preview_page(tenant_id: str) -> FileResponse:
    return FileResponse(_STATIC_DIR / "preview.html")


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
    # Mirror agents/shared/llm.py's own provider priority (anthropic >
    # openai > groq) — this used to only check openai/groq, so it silently
    # showed "Groq key" even while Anthropic was the provider actually in use.
    anthropic_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    groq_backup_key = os.getenv("GROQ_BACKUP_API_KEY", "").strip()

    if anthropic_key:
        provider = "anthropic"
        key_set = True
        model = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5")
    elif openai_key:
        provider = "openai"
        key_set = True
        model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    else:
        provider = "groq"
        key_set = bool(groq_key or groq_backup_key)
        model = os.getenv("GROQ_MODEL", "llama-3.1-8b-instant")

    return {
        "provider": provider,
        "key_set": key_set,
        "groq_key_set": key_set,  # compatibility fallback
        "backup_key_set": bool(groq_backup_key),
        "model": model,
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


def _read_sandbox_schema(tenant_id: str) -> dict:
    """
    Live introspection of the tenant's actual sandbox Postgres schema — real
    proof the Compiler's migrations ran successfully, not a replay of the
    SQL we intended to run. Returns an error string instead of raising if
    the sandbox DB is unreachable or the schema doesn't exist (e.g. every
    generated_artifacts step was non-migration, or apply failed).
    """
    from agents.shared.db import get_sandbox_conn, list_tables, list_columns
    from agents.shared.migrations import tenant_schema

    schema = tenant_schema(tenant_id)
    try:
        with get_sandbox_conn() as conn:
            tables = list_tables(conn, schema=schema)
            return {
                "schema": schema,
                "tables": [{"name": t, "columns": list_columns(conn, schema, t)} for t in tables],
                "error": None,
            }
    except Exception as exc:
        return {"schema": schema, "tables": [], "error": str(exc)}


@app.get("/api/preview/{tenant_id}")
def preview_data(tenant_id: str) -> dict:
    """
    Backs the /preview/{tenant_id} page. Combines two genuinely different
    kinds of evidence, kept clearly separate so the preview never overclaims:
      - sandbox_schema: what's REALLY in the sandbox Postgres schema right
        now — proof the Compiler's migration SQL actually ran.
      - proposed artifacts (roles, UI components, logic overrides): NOT
        applied anywhere yet (the sandbox only runs "migration" artifacts,
        see agents/shared/migrations.py) — these only become real on Approve.
    """
    run = _LAST_RUN_BY_TENANT.get(tenant_id)
    if not run:
        raise HTTPException(
            status_code=404,
            detail=f"No recent pipeline run found for tenant '{tenant_id}'. Run a request first.",
        )

    compiled = run.get("compiled") or {}
    return {
        "tenant_id": tenant_id,
        "raw_request": run.get("raw_request", ""),
        "change_plan": run.get("change_plan") or {},
        "sandbox_schema": _read_sandbox_schema(tenant_id),
        "generated_artifacts": compiled.get("generated_artifacts", []),
        "ordered_changeset": (run.get("ordered_changeset") or {}).get("ordered_changeset", []),
        "validation_report": run.get("validation_report") or {},
        "plain_summary": run.get("plain_summary", ""),
        "status": run.get("status", ""),
    }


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


# In-memory only — the preview page reads whatever the most recent run left
# behind for a tenant. Good enough for this single-user dev tool; a real
# multi-user deployment would key this by run id, not just tenant_id.
_LAST_RUN_BY_TENANT: dict[str, dict] = {}


def _stream(tenant_id: str, raw_request: str):
    from agents.orchestrator.agent import stream_pipeline

    events: "queue.Queue" = queue.Queue()
    merged_state: dict[str, Any] = {"tenant_id": tenant_id, "raw_request": raw_request}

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
            _LAST_RUN_BY_TENANT[tenant_id] = merged_state
            yield _sse("done", {})
            break
        if kind == "error":
            yield _sse("error", {"message": payload})
            break
        node, state = payload["node"], payload["state"]
        merged_state.update(state)
        merged_state["raw_request"] = raw_request
        merged_state["tenant_id"] = tenant_id
        if isinstance(state, dict):
            state["raw_request"] = raw_request
            state["tenant_id"] = tenant_id
        yield _sse(
            "node",
            {"node": node, "label": _NODE_LABELS.get(node, node), "state": state},
        )


@app.post("/api/pipeline/stream")
def run_pipeline_stream(req: RunRequest) -> StreamingResponse:
    return StreamingResponse(
        _stream(req.tenant_id, req.raw_request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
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

    On a successful resolution this continues exactly where Composer would
    have handed off in a normal run — Compiler, then Validator — and returns
    the same shape node_format_result would, so the frontend can render it
    as a completed pipeline rather than needing a second code path. A run
    that resolves this way is cached the same as a streamed run, so the
    preview page (/preview/{tenant_id}) works for it too.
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

    if not result.get("resolved"):
        return {
            **result,
            "status": "escalated",
            "plain_summary": (
                f"Automatic resolution didn't succeed: {result.get('resolution_notes', '')}"
            ),
        }

    ordered_changeset = result["ordered_changeset"]
    changeset_wrapped = {
        "tenant_id": req.tenant_id,
        "ordered_changeset": ordered_changeset,
        "conflicts_found": [],
        "escalations": [],
    }

    from agents.compiler.agent import run as compiler_run, load_component_registry
    from agents.validator.agent import run as validator_run

    try:
        compiled = compiler_run(req.tenant_id, ordered_changeset, load_component_registry())
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Compiler failed after resolution: {exc}") from exc

    if compiled.get("errors"):
        reasons = "; ".join(e.get("reason", "") for e in compiled["errors"])
        return {
            "resolution_notes": result.get("resolution_notes", ""),
            "ordered_changeset": changeset_wrapped,
            "compiled": compiled,
            "status": "fail",
            "plain_summary": f"Conflict resolved, but the Compiler could not generate artifacts: {reasons}",
        }

    try:
        validation_report = validator_run(req.tenant_id, compiled["generated_artifacts"])
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Validator failed after resolution: {exc}") from exc

    if validation_report.get("overall_result") == "pass":
        preview = validation_report.get("preview_url_or_ref", "")
        status = "pass"
        plain_summary = (
            f"Conflict resolved automatically, and your change is ready! A preview "
            f"is available at: {preview}. Please review and click Approve to apply the change."
        )
    else:
        issues = "; ".join(validation_report.get("blocking_issues", []))
        status = "fail"
        plain_summary = f"Conflict resolved, but validation failed: {issues}. No changes have been made."

    prev_run = _LAST_RUN_BY_TENANT.get(req.tenant_id, {})
    final_state = {
        "tenant_id": req.tenant_id,
        "raw_request": prev_run.get("raw_request", ""),
        "change_plan": prev_run.get("change_plan") or req.change_plan,
        "ordered_changeset": changeset_wrapped,
        "compiled": compiled,
        "validation_report": validation_report,
        "status": status,
        "plain_summary": plain_summary,
    }
    _LAST_RUN_BY_TENANT[req.tenant_id] = final_state
    return {"resolution_notes": result.get("resolution_notes", ""), **final_state}
