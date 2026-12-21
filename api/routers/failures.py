"""Failure scenarios: run one on a private copy of the data and return what happened."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from domain import db, failures

router = APIRouter(prefix="/api/failures", tags=["failures"])


@router.get("")
def catalogue() -> dict:
    return failures.catalogue()


@router.post("/judge-exam")
def judge_exam() -> dict:
    try:
        return failures.judge_exam()
    except failures.Busy as e:
        raise HTTPException(503, str(e)) from e


@router.post("/{scenario_id}/run")
def run(scenario_id: str) -> dict:
    if scenario_id not in failures.BY_ID:
        raise HTTPException(404, "Unknown scenario")
    if not db.table_exists("gold", "gold_scores"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")
    try:
        return failures.run(scenario_id)
    except failures.Busy as e:
        raise HTTPException(409, str(e)) from e
