from __future__ import annotations

from fastapi import APIRouter, HTTPException

from domain import db, drift
from schemas import ToggleRequest

router = APIRouter(prefix="/api", tags=["drift"])


def _require_seeded() -> None:
    if not db.table_exists("gold", "gold_segment_features"):
        raise HTTPException(409, "Demo data not seeded yet. Use Reset Demo.")


@router.get("/drift")
def get_drift() -> dict:
    _require_seeded()
    return drift.report()


@router.post("/failure/weather-feed")
def weather_feed(req: ToggleRequest) -> dict:
    _require_seeded()
    if req.degraded is None:
        raise HTTPException(422, "Body must include 'degraded': true|false")
    return drift.set_weather_degraded(req.degraded)


@router.post("/failure/gis-connectivity")
def gis_connectivity(req: ToggleRequest) -> dict:
    _require_seeded()
    if req.corrupted is None:
        raise HTTPException(422, "Body must include 'corrupted': true|false")
    return drift.set_gis_corrupted(req.corrupted)
