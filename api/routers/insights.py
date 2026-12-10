"""Explainability endpoints: data-feed catalog, live architecture counts, what-if scoring."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from domain import catalog, db, model, playground, scoring, training_info

router = APIRouter(prefix="/api", tags=["insights"])


class WhatIfRequest(BaseModel):
    zone: str = "ALL"
    gust: float = Field(45, ge=0, le=110)
    rain_mm: float = Field(20, ge=0, le=400)
    lightning: float = Field(2, ge=0, le=20)
    crews: int = Field(12, ge=1, le=60)
    segments_per_crew: int = Field(8, ge=1, le=30)


def _seeded() -> None:
    if not db.table_exists("gold", "gold_segment_features"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")


@router.get("/catalog/feeds")
def feeds() -> dict:
    _seeded()
    return catalog.feeds()


@router.get("/catalog/feeds/{feed_id}/sample")
def feed_sample(feed_id: str) -> dict:
    _seeded()
    try:
        return catalog.sample(feed_id)
    except KeyError as e:
        raise HTTPException(404, f"Unknown feed '{feed_id}'") from e


@router.post("/whatif")
def whatif(req: WhatIfRequest) -> dict:
    _seeded()
    try:
        return scoring.what_if(req.zone, req.gust, req.rain_mm, req.lightning, req.crews, req.segments_per_crew)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _n(sql: str) -> int:
    try:
        return int(db.scalar(sql) or 0)
    except Exception:
        return 0


@router.get("/architecture/live")
def architecture_live() -> dict:
    """Live numbers shown on the architecture diagram nodes."""
    _seeded()
    from domain.hub import BRONZE_TABLES, SILVER_TABLES

    bronze = sum(_n(f"SELECT COUNT(*) FROM bronze.{t}") for t in BRONZE_TABLES)
    silver = sum(_n(f"SELECT COUNT(*) FROM silver.{t}") for t in SILVER_TABLES if t not in ("silver_quarantine", "silver_rule_metrics"))
    run = db.query_rows("SELECT run_id, champion_metrics FROM meta.model_runs ORDER BY created_at DESC LIMIT 1")
    import json

    pr = json.loads(run[0]["champion_metrics"])["pr_auc"] if run else None
    mode = db.get_state("mode", "normal") or "normal"
    return {
        "feeds": len(catalog.FEEDS), "bronze_rows": bronze, "silver_rows": silver,
        "quarantined": _n("SELECT COUNT(*) FROM silver.silver_quarantine"),
        "gold_features": _n("SELECT COUNT(*) FROM gold.gold_segment_features"),
        "training_rows": _n("SELECT COUNT(*) FROM gold.gold_training_set"),
        "model_version": model.active_run_id(), "pr_auc": pr,
        "mode": mode, "scored": _n(f"SELECT COUNT(*) FROM gold.gold_scores WHERE mode='{mode}'"),
        "flagged": _n(f"SELECT COUNT(*) FROM gold.gold_scores WHERE mode='{mode}' AND calibrated_prob >= {scoring.FLAG_THRESHOLD}"),
        "patrol_labels": _n("SELECT COUNT(*) FROM gold.gold_patrol_labels"),
        "sops": 18,
        "approvals_pending": _n("SELECT COUNT(*) FROM meta.agent_approvals WHERE status='PENDING'"),
        "agent_traces": _n("SELECT COUNT(*) FROM meta.agent_traces"),
        "audit_entries": _n("SELECT COUNT(*) FROM meta.audit_log"),
        "weather_degraded": db.get_state("weather_degraded", "false") == "true",
        "gis_corrupted": db.get_state("gis_corrupted", "false") == "true",
    }


@router.get("/training/overview")
def training_overview() -> dict:
    _seeded()
    if not model.active_run_id():
        raise HTTPException(409, "No trained model yet. Use Reset Demo.")
    return training_info.overview()


class PlaygroundRequest(BaseModel):
    segment_id: str | None = None
    overrides: dict[str, float] = Field(default_factory=dict)


@router.get("/playground/segments")
def playground_segments() -> list[dict]:
    _seeded()
    return playground.segments()


@router.post("/playground/run")
def playground_run(req: PlaygroundRequest) -> dict:
    _seeded()
    try:
        return playground.run(req.segment_id, req.overrides)
    except KeyError:
        raise HTTPException(404, "Unknown segment")
    except ValueError as e:
        raise HTTPException(422, str(e))
