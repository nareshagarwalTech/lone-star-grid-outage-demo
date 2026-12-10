from __future__ import annotations

import os

from fastapi import APIRouter

from domain import db, model, pipeline
from schemas import HealthResponse, SeedResetRequest

router = APIRouter(prefix="/api", tags=["system"])


def pending_approvals() -> int:
    try:
        if db.table_exists("meta", "agent_approvals"):
            return int(db.scalar("SELECT COUNT(*) FROM meta.agent_approvals WHERE status='PENDING'") or 0)
    except Exception:
        pass
    return 0


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    seeded = db.table_exists("gold", "gold_segment_features")
    return HealthResponse(
        status="ok",
        seeded=seeded,
        model_ready=model.artifacts_present(),
        active_seed=pipeline.active_seed() if seeded else None,
        active_model_version=model.active_run_id(),
        mode=db.get_state("mode", "normal") or "normal",
        weather_degraded=db.get_state("weather_degraded", "false") == "true",
        gis_corrupted=db.get_state("gis_corrupted", "false") == "true",
        pending_approvals=pending_approvals(),
        llm_configured=bool(os.environ.get("ANTHROPIC_API_KEY")),
    )


@router.post("/seed/reset")
def seed_reset(req: SeedResetRequest | None = None) -> dict:
    if req and (req.full or req.seed is not None):
        return pipeline.seed_reset(req.seed)
    return pipeline.quick_reset()
