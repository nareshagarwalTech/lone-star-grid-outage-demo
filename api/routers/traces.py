"""Step-by-step traces of Ask questions and agent runs."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from domain import traces

router = APIRouter(prefix="/api/traces", tags=["traces"])


@router.get("")
def recent(kind: Literal["ask", "agent"] | None = None, limit: int = Query(50, ge=1, le=traces.KEEP)) -> dict:
    return traces.recent(kind, limit)


@router.get("/{trace_id}")
def one(trace_id: str) -> dict:
    body = traces.get(trace_id)
    if body is None:
        raise HTTPException(404, "This trace is no longer stored")
    return body
