from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import PlainTextResponse

from domain import audit, criticality, db, scoring
from schemas import StormRequest

router = APIRouter(prefix="/api", tags=["scoring"])


@router.post("/scoring/run")
def run_normal() -> dict:
    res = scoring.score("normal")
    audit.write("SCORING_RUN", f"Normal-day scoring: {res['flagged']} flagged", res)
    return res


@router.post("/scoring/storm")
def run_storm(req: StormRequest) -> dict:
    res = scoring.storm(req.storm_id, req.crews, req.segments_per_crew, req.critical_priority, req.reserved_crews)
    audit.write("STORM_SCORING", f"Storm {req.storm_id}: {res['flagged']} flagged, {res['patrol_plan']['assigned']} assigned",
                {k: res[k] for k in ["storm_id", "bands", "flagged", "customers_at_risk", "model_version"]}
                | {"assigned": res["patrol_plan"]["assigned"], "unpatrolled": res["patrol_plan"]["unpatrolled_flagged"]})
    return res


@router.get("/scoring/storm")
def current_storm(crews: int = Query(12, ge=1, le=60), segments_per_crew: int = Query(8, ge=1, le=30),
                  critical_priority: bool = Query(True), reserved_crews: int | None = Query(None, ge=0, le=60)) -> dict:
    """The storm the app is on now, from its saved scores, so the page survives a reload. `storm` is null on a normal day."""
    mode = db.get_state("mode", "normal") or "normal"
    if not mode.startswith("storm:"):
        return {"storm": None}
    return {"storm": scoring.storm_view(mode.split(":", 1)[1], crews, segments_per_crew, critical_priority, reserved_crews)}


@router.post("/scoring/mode")
def set_mode(mode: str = Query(...)) -> dict:
    if mode != "normal" and not db.scalar("SELECT COUNT(*) FROM gold.gold_scores WHERE mode=?", [mode]):
        raise HTTPException(400, "mode has not been scored")
    db.set_state("mode", mode)
    return {"mode": mode}


@router.get("/scores")
def scores(mode: str | None = None, limit: int | None = Query(None, ge=1, le=1200)) -> dict:
    mode = mode or db.get_state("mode", "normal") or "normal"
    return {"mode": mode, "summary": scoring.summary(mode), "scores": scoring.get_scores(mode, limit)}


@router.get("/segments/{segment_id}")
def segment(segment_id: str) -> dict:
    mode = db.get_state("mode", "normal") or "normal"
    d = scoring.get_scores_for(segment_id, mode)
    if not d:
        raise HTTPException(404, "segment not found")
    return d


@router.get("/criticality")
def criticality_registry() -> dict:
    """Fictional critical-load registry used by the patrol ranking (not by the model)."""
    return criticality.registry()


@router.get("/geo/feeders")
def feeders() -> dict:
    return scoring.geo()


@router.get("/patrol/plan")
def patrol_plan(crews: int = Query(12, ge=1, le=60), segments_per_crew: int = Query(8, ge=1, le=30),
                format: str = Query("json", pattern="^(json|csv)$"),
                critical_priority: bool = Query(True), reserved_crews: int | None = Query(None, ge=0, le=60)):
    plan = scoring.patrol_plan(crews, segments_per_crew, None, critical_priority, reserved_crews)
    if format == "csv":
        audit.write("PATROL_PLAN_EXPORT", f"Patrol plan CSV exported ({plan['assigned']} segments)",
                    {"mode": plan["mode"], "assigned": plan["assigned"]})
        return PlainTextResponse(scoring.patrol_plan_csv(plan), media_type="text/csv",
                                 headers={"Content-Disposition": "attachment; filename=patrol_plan.csv"})
    return plan
