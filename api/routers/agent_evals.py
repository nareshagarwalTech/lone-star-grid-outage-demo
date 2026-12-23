"""Agent eval suite + feedback loop endpoints (deterministic, no LLM needed)."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from domain import agent_evals, db, llm

router = APIRouter(prefix="/api/agent-evals", tags=["agent-evals"])


class CaseRequest(BaseModel):
    kind: Literal["input_attack", "gold_briefing", "rejected_draft"] = "input_attack"
    text: str = Field(..., min_length=3, max_length=4000)
    note: str = Field("", max_length=300)


def _seeded() -> None:
    if not db.table_exists("gold", "gold_segment_features"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")


@router.get("/design")
def design() -> dict:
    return agent_evals.design()


@router.post("/run")
def run() -> dict:
    _seeded()
    return agent_evals.run_suite()


@router.post("/unseen-attacks")
def unseen_attacks() -> dict:
    if llm.mode() not in {"live", "mock"}:
        raise HTTPException(409, "The server has no Claude key, so only the fixed rules can be tested.")
    try:
        return agent_evals.unseen_attacks(classifier=True)
    except Exception as e:
        raise HTTPException(502, f"Claude could not finish this test: {str(e)[:160]}") from e


@router.get("/runs")
def runs() -> list[dict]:
    return agent_evals.history()


@router.get("/regression")
def regression() -> dict:
    return agent_evals.regression()


@router.post("/cases")
def add_case(req: CaseRequest) -> dict:
    try:
        return agent_evals.add_case(req.kind, req.text, source="ui", note=req.note)
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.post("/promote/{thread_id}")
def promote(thread_id: str) -> dict:
    try:
        return agent_evals.promote(thread_id)
    except KeyError:
        raise HTTPException(404, "Unknown thread")
    except ValueError as e:
        raise HTTPException(422, str(e))
