from __future__ import annotations

import os

from fastapi import APIRouter

from domain import db, model, pipeline
from schemas import HealthResponse, SeedResetRequest

router = APIRouter(prefix="/api", tags=["system"])


def pending_approvals() -> int:
    try:
        if db.table_exists("meta", "agent_approvals"):
            return int(db.scalar("SELECT COUNT(*) FROM meta.agent_approvals WHERE status='PENDING' AND graph_name<>'planner'") or 0)
    except Exception:
        pass
    return 0


@router.get("/live")
async def live() -> dict:
    """Liveness probe for the host (Render healthCheckPath). Runs on the event loop and never
    touches DuckDB, so a slow query can't make the platform think the server is dead and
    restart it (which caused ~45 s of 502s on the free plan)."""
    return {"status": "ok"}


_health_cache: dict = {"value": None}


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    # Don't queue behind a long read/write: if the hub is busy, serve the last snapshot.
    cached = _health_cache["value"]
    if not db.WRITE_LOCK.acquire(timeout=1.5):
        if cached is not None:
            return cached
        db.WRITE_LOCK.acquire()
    try:
        value = _compute_health()
    finally:
        db.WRITE_LOCK.release()
    _health_cache["value"] = value
    return value


def _weather_degraded(mode: str) -> bool:
    """The feed was switched off by hand, or the scores on screen were made while the forecast was blank."""
    if db.get_state("weather_degraded", "false") == "true":
        return True
    return db.table_exists("gold", "gold_scores") and bool(
        db.scalar("SELECT bool_or(degraded_no_weather) FROM gold.gold_scores WHERE mode=?", [mode]))


def _compute_health() -> HealthResponse:
    seeded = db.table_exists("gold", "gold_segment_features")
    mode = db.get_state("mode", "normal") or "normal"
    return HealthResponse(
        status="ok",
        seeded=seeded,
        model_ready=model.artifacts_present(),
        active_seed=pipeline.active_seed() if seeded else None,
        active_model_version=model.active_run_id(),
        mode=mode,
        weather_degraded=_weather_degraded(mode),
        gis_corrupted=db.get_state("gis_corrupted", "false") == "true",
        pending_approvals=pending_approvals(),
        llm_configured=bool(os.environ.get("ANTHROPIC_API_KEY")),
    )


@router.post("/seed/reset")
def seed_reset(req: SeedResetRequest | None = None) -> dict:
    if req and (req.full or req.seed is not None):
        return pipeline.seed_reset(req.seed)
    return pipeline.quick_reset()
