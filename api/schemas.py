"""Pydantic v2 request/response schemas."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    error: str
    detail: Any | None = None


class HealthResponse(BaseModel):
    status: str
    seeded: bool
    model_ready: bool
    active_seed: int | None
    active_model_version: str | None
    mode: str
    weather_degraded: bool = False
    gis_corrupted: bool = False
    pending_approvals: int = 0
    llm_configured: bool = False
    utility: str = "Lone Star Grid — Demo Utility"
    banner: str = "Synthetic demo data — fictional utility. Not an EY or Eversource system."


class SeedResetRequest(BaseModel):
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)
    full: bool = False  # True = regenerate data + retrain (slow); default restores the baseline snapshot


class StormRequest(BaseModel):
    storm_id: Literal["alpha", "bravo", "charlie"]
    crews: int = Field(default=12, ge=1, le=60)
    segments_per_crew: int = Field(default=8, ge=1, le=30)
    critical_priority: bool = True  # business layer: weight + lower bar + reserved crews for critical loads
    reserved_crews: int | None = Field(default=None, ge=0, le=60)


class FindingRequest(BaseModel):
    segment_id: str
    finding_type: Literal["VEGETATION_ENCROACHMENT", "DAMAGED_EQUIPMENT", "ANIMAL_GUARD_MISSING",
                          "NO_ISSUE_FOUND", "OTHER"]
    severity: int = Field(default=3, ge=1, le=5)
    notes: str = Field(default="", max_length=2000)
    crew_id: str = Field(default="Crew-01", max_length=40)


class ToggleRequest(BaseModel):
    degraded: bool | None = None
    corrupted: bool | None = None
