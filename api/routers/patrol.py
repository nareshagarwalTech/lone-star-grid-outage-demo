from __future__ import annotations

from fastapi import APIRouter, HTTPException

from domain import patrol
from schemas import FindingRequest

router = APIRouter(prefix="/api/patrol", tags=["patrol"])


@router.post("/findings")
def findings(req: FindingRequest) -> dict:
    try:
        return patrol.submit_finding(req.segment_id, req.finding_type, req.severity, req.notes, req.crew_id)
    except KeyError:
        raise HTTPException(404, f"Unknown or unscored segment {req.segment_id}")


@router.get("/labels")
def labels() -> list[dict]:
    return patrol.list_labels()
