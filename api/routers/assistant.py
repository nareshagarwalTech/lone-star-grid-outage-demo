"""Ask Lone Star Grid: Q&A over the app's own docs and code (Databricks agent, or local hybrid RAG fallback)."""
from __future__ import annotations

from typing import Literal

import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from domain import access, answer_cache, assistant, pricing
from routers.system import require_budget, visitor

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    history: list[Turn] = Field(default_factory=list, max_length=20)
    backend: Literal["auto", "databricks", "local"] = "auto"
    # Opt-in: only the chat sends "use" or "refresh". Eval scripts leave it off, so they measure real answers.
    cache: Literal["off", "use", "refresh"] = "off"
    sources: assistant.Sources = Field(default="all", description="Search everything, only written guides, or only code")
    order: assistant.Order = Field(default="signals", description="claude: the fast Claude model chooses the passages from the best 30")
    check: bool = Field(default=True, description="Store the answer and score it in the background")


@router.get("/status")
def status() -> dict:
    return assistant.status()


@router.get("/pricing")
def prices() -> dict:
    """The table every cost estimate uses (USD per 1M tokens, sources and the DBU rate)."""
    return {"as_of": pricing.AS_OF, "dbu_usd": pricing.dbu_usd(), "models": pricing.table(),
            "note": "Estimates from list prices; not a bill. Cache and batch discounts are ignored."}


@router.get("/cache")
def cache_stats() -> dict:
    return answer_cache.stats()


@router.post("/cache/clear")
def cache_clear() -> dict:
    answer_cache.clear()
    return answer_cache.stats()


@router.get("/search")
def search(q: str, k: int = 6, sources: assistant.Sources = "all") -> dict:
    return {"query": q, "hits": [{kk: v for kk, v in h.items() if kk != "text"} for h in assistant.search(q, min(k, 12), sources)]}


def _may_ask(request: Request) -> None:
    if not access.may_ask(visitor(request), request.headers.get(access.HEADER)):
        raise HTTPException(429, f"That is {access.ASKS_PER_WINDOW} questions in {access.WINDOW_S // 60} minutes, the limit "
                                 "for one visitor. Wait a few minutes and ask again.")
    require_budget()


@router.post("/ask")
def ask(req: AskRequest, request: Request) -> dict:
    _may_ask(request)
    try:
        return assistant.ask(req.question, [t.model_dump() for t in req.history], req.backend, req.check, req.cache,
                             trace=True, sources=req.sources, order=req.order)
    except RuntimeError as e:
        raise HTTPException(503, str(e)) from e


@router.post("/ask/stream")
def ask_stream(req: AskRequest, request: Request) -> StreamingResponse:
    """Server-sent events: each behind-the-scenes step as it happens, the answer token by token, then `done`.
    A sync generator, so Starlette runs it in its threadpool and the event loop (and /api/live) stays free."""
    _may_ask(request)
    events = assistant.ask_stream(req.question, [t.model_dump() for t in req.history], req.backend, req.check, req.cache,
                                  trace=True, sources=req.sources, order=req.order)
    gen = (f"data: {json.dumps(ev, default=str)}\n\n" for ev in events)
    return StreamingResponse(gen, media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
