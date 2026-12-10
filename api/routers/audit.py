from __future__ import annotations

from fastapi import APIRouter, Query

from domain import audit

router = APIRouter(prefix="/api", tags=["audit"])


@router.get("/audit")
def get_audit(kind: str | None = None, limit: int = Query(100, ge=1, le=1000)) -> list[dict]:
    return audit.list_entries(kind, limit)
