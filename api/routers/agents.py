from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from domain import agents, llm, rag
from routers.system import require_budget

router = APIRouter(prefix="/api", tags=["agents"])


class StreamRequest(BaseModel):
    storm_id: Literal["alpha", "bravo", "charlie"] = "alpha"
    bypass_cache: bool = False
    request: str | None = Field(default=None, max_length=4000)


class DecideRequest(BaseModel):
    decision: Literal["approve", "reject", "edit"]
    edited_text: str | None = Field(default=None, max_length=20000)
    approver: str | None = Field(default=None, max_length=60, description="Name written to the audit log")


@router.get("/rag/search")
def rag_search(q: str = Query(..., min_length=1, max_length=500), k: int = Query(5, ge=1, le=18)) -> dict:
    return {"query": q, "hits": rag.search(q, k)}


@router.get("/rag/sops")
def rag_sops() -> list[dict]:
    return rag.SOPS


@router.get("/agents/status")
def status() -> dict:
    m = llm.mode()
    return {"llm_mode": m, "configured": llm.available(),
            "message": None if llm.available() else "ANTHROPIC_API_KEY not configured",
            "models": {"main": llm.model_id("main"), "fast": llm.model_id("fast")}, "nodes": agents.GRAPH_NODES}


@router.post("/agents/{graph}/stream")
def stream(graph: Literal["steward", "briefing"], req: StreamRequest | None = None):
    req = req or StreamRequest()
    if not llm.available():
        raise HTTPException(503, "ANTHROPIC_API_KEY not configured")
    require_budget()
    default = ("Scan Silver outage data for semantic anomalies and propose quarantine actions."
               if graph == "steward" else f"Prepare the storm briefing for scenario {req.storm_id}.")
    gen = agents.stream_run(graph, req.request or default, req.storm_id, req.bypass_cache)
    return StreamingResponse(gen, media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/agents/inject-bad-data")
def inject() -> dict:
    return agents.inject_bad_data()


@router.post("/agents/guardrail-test")
def guardrail_test() -> dict:
    return agents.guardrail_test()


@router.get("/agents/approvals")
def approvals(status: str | None = None) -> list[dict]:
    return agents.list_approvals(status)


@router.get("/agents/approvals/{thread_id}/checkpoints")
def checkpoints(thread_id: str) -> dict:
    try:
        return agents.checkpoints(thread_id)
    except KeyError:
        raise HTTPException(404, "This run is no longer saved.") from None


@router.post("/agents/approvals/{thread_id}/decide")
def decide(thread_id: str, req: DecideRequest) -> dict:
    try:
        return agents.decide(thread_id, req.decision, req.edited_text, req.approver)
    except KeyError:
        raise HTTPException(404, "approval not found")


@router.get("/agents/traces")
def traces(limit: int = Query(50, ge=1, le=500)) -> list[dict]:
    return agents.list_traces(limit)
