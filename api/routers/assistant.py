"""Ask Lone Star Grid: Q&A over the app's own docs and code (Databricks agent, or local hybrid RAG fallback)."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from domain import assistant

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    history: list[Turn] = Field(default_factory=list, max_length=20)
    backend: Literal["auto", "databricks", "local"] = "auto"


@router.get("/status")
def status() -> dict:
    return assistant.status()


@router.get("/search")
def search(q: str, k: int = 6) -> dict:
    return {"query": q, "hits": [{kk: v for kk, v in h.items() if kk != "text"} for h in assistant.search(q, k)]}


@router.post("/ask")
def ask(req: AskRequest) -> dict:
    try:
        return assistant.ask(req.question, [t.model_dump() for t in req.history], req.backend)
    except RuntimeError as e:
        raise HTTPException(503, str(e)) from e
