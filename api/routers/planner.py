"""Storm Planner: start a run, follow it, stop it. Approval goes through /api/agents/approvals, like every agent."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from domain import db, mcp_tools, planner
from routers.system import require_budget

router = APIRouter(prefix="/api/planner", tags=["planner"])
RECORDED = Path(__file__).resolve().parents[1] / "domain" / "planner_runs.json"


class RunRequest(BaseModel):
    goal: str = Field(min_length=1, max_length=planner.MAX_GOAL)
    storm_id: Literal["alpha", "bravo", "charlie"] = "alpha"


@router.get("")
def status() -> dict:
    return planner.status()


@router.get("/recorded")
def recorded() -> dict:
    """Real runs recorded earlier, with the test goals they were scored on. Costs nothing to open."""
    return json.loads(RECORDED.read_text()) if RECORDED.exists() else {"recorded_at": None, "runs": []}


@router.get("/mcp")
async def mcp(storm_id: Literal["alpha", "bravo", "charlie"] = "alpha") -> dict:
    """The MCP tool list and one real call, as a client sees them. Reads only."""
    if not db.table_exists("gold", "gold_segment_features"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")
    return await mcp_tools.demonstrate(storm_id)


@router.post("/runs")
def start(req: RunRequest) -> dict:
    s = planner.status()
    if not s["ready"]:
        raise HTTPException(503, s["message"])
    require_budget()
    if not db.table_exists("gold", "gold_segment_features"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")
    try:
        return planner.start(req.goal, req.storm_id)
    except (planner.Busy, planner.OverBudget) as e:
        raise HTTPException(429, str(e)) from e


@router.get("/runs/{run_id}")
def run(run_id: str, after: int = Query(0, ge=0)) -> dict:
    try:
        return planner.get(run_id, after)
    except KeyError:
        raise HTTPException(404, "This run is no longer on the server. It may have restarted.") from None


@router.post("/runs/{run_id}/stop")
def stop(run_id: str) -> dict:
    try:
        return planner.cancel(run_id)
    except KeyError:
        raise HTTPException(404, "This run is no longer on the server. It may have restarted.") from None
