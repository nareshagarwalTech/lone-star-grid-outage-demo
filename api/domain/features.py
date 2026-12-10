"""Feature registry: the single source of truth for model features.

Every feature is defined exactly once with its display label, point-in-time
rule, group, and the plain-language SHAP template used in explanations.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

FEATURE_VERSION = "fv2.0"


@dataclass(frozen=True)
class Feature:
    name: str
    label: str
    pit_rule: str
    group: str
    template: Callable[[float], str]


def _n(v: float) -> int:
    return int(round(v))


FEATURES: list[Feature] = [
    # Reliability history
    Feature("momentaries_7d", "Momentaries (7d)", "SCADA momentaries in [t-7d, t)", "reliability",
            lambda v: f"{_n(v)} momentar{'y' if _n(v) == 1 else 'ies'} in last 7 days"),
    Feature("momentaries_30d", "Momentaries (30d)", "SCADA momentaries in [t-30d, t)", "reliability",
            lambda v: f"{_n(v)} momentar{'y' if _n(v) == 1 else 'ies'} in 30 days"),
    Feature("momentaries_90d", "Momentaries (90d)", "SCADA momentaries in [t-90d, t)", "reliability",
            lambda v: f"{_n(v)} momentaries in 90 days"),
    Feature("days_since_last_outage", "Days since last outage", "last OMS outage start < t (cap 730)", "reliability",
            lambda v: "No sustained outage in 2 yrs" if v >= 730 else f"Last sustained outage {_n(v)} days ago"),
    Feature("outages_12m", "Outages (12m)", "OMS outages in [t-365d, t)", "reliability",
            lambda v: f"{_n(v)} sustained outage{'s' if _n(v) != 1 else ''} in 12 months"),
    Feature("feeder_outage_rate_12m", "Feeder outage rate (12m)", "feeder outages per segment in [t-365d, t)", "reliability",
            lambda v: f"Feeder outage rate {v:.2f}/segment-yr"),
    # Asset & telemetry
    Feature("asset_age_years", "Asset age (yrs)", "t - install date", "asset",
            lambda v: f"Asset age {v:.0f} yrs"),
    Feature("condition_score", "Condition score (1-5, 5=worst)", "latest inspection < t", "asset",
            lambda v: f"Condition score {v:.0f}/5"),
    Feature("is_overhead", "Overhead construction", "static", "asset",
            lambda v: "Overhead construction" if v >= 0.5 else "Underground construction"),
    Feature("loading_pct", "Loading %", "latest loading < t", "asset",
            lambda v: f"Loading at {v:.0f}% of rating"),
    Feature("ami_blink_rate_30d", "AMI blink rate (30d)", "mean daily AMI blinks in [t-30d, t)", "asset",
            lambda v: f"AMI blink rate {v:.1f}/day"),
    Feature("ami_last_gasp_30d", "AMI last gasps (30d)", "AMI last-gasp count in [t-30d, t)", "asset",
            lambda v: f"{_n(v)} AMI last-gasp alerts in 30 days"),
    Feature("ami_coverage_ratio", "AMI coverage ratio", "mean AMI coverage in [t-30d, t)", "asset",
            lambda v: f"AMI coverage {v * 100:.0f}%"),
    Feature("line_sensor_installed", "Line sensor installed", "sensor registry install date < t", "asset",
            lambda v: "Line sensor monitoring this segment" if v >= 0.5 else "No line sensor on this segment"),
    Feature("sensor_anomalies_30d", "Line-sensor anomalies (30d)", "partial-discharge / fault-current events in [t-30d, t)", "asset",
            lambda v: f"{_n(v)} line-sensor anomal{'y' if _n(v) == 1 else 'ies'} in 30 days"),
    Feature("pole_min_strength_pct", "Weakest pole strength %", "latest pole inspection < t (100 if none/underground)", "asset",
            lambda v: f"Weakest pole at {v:.0f}% remaining strength" + (" (below 67% reject line)" if v < 67 else "")),
    # Vegetation & patrol
    Feature("canopy_density", "Canopy density", "latest vegetation survey < t", "vegetation",
            lambda v: f"Canopy density {v * 100:.0f}%"),
    Feature("years_since_trim", "Years since trim", "t - last trim < t", "vegetation",
            lambda v: f"Last trimmed {v:.1f} yrs ago"),
    Feature("trim_overdue_years", "Trim overdue (yrs)", "max(0, years_since_trim - cycle)", "vegetation",
            lambda v: "Vegetation trim on schedule" if v <= 0.05 else f"Vegetation trim {v:.1f} yrs overdue"),
    Feature("lidar_min_clearance_ft", "LiDAR min clearance (ft)", "latest LiDAR flight < t (25 if underground)", "vegetation",
            lambda v: f"LiDAR: closest vegetation {v:.1f} ft from conductor"),
    Feature("days_since_clean_patrol", "Days since clean patrol", "t - last clean patrol < t (cap 730)", "vegetation",
            lambda v: f"Clean patrol {_n(v)} days ago"),
    # Forecast weather & seasonality
    Feature("forecast_max_wind_gust", "Forecast max gust (mph)", "72h forecast issued at t", "weather",
            lambda v: f"Forecast wind gust {v:.0f} mph"),
    Feature("forecast_rainfall_mm", "Forecast rainfall (mm)", "72h forecast issued at t", "weather",
            lambda v: f"Forecast rainfall {v:.0f} mm"),
    Feature("forecast_lightning_density", "Forecast lightning density", "72h forecast issued at t", "weather",
            lambda v: f"Forecast lightning {v:.1f} strikes/km²"),
    Feature("soil_saturation", "Soil saturation", "observed soil state on day t-1", "weather",
            lambda v: f"Soil saturation {v * 100:.0f}%"),
    Feature("season_idx", "Season", "calendar(t)", "weather",
            lambda v: ["Winter season", "Spring season", "Summer season", "Fall season"][int(v) % 4]),
]

FEATURE_NAMES: list[str] = [f.name for f in FEATURES]
BY_NAME: dict[str, Feature] = {f.name: f for f in FEATURES}
FORECAST_COLUMNS: list[str] = [n for n in FEATURE_NAMES if n.startswith("forecast_")]
NO_WEATHER_FEATURES: list[str] = [
    n for n in FEATURE_NAMES if n not in FORECAST_COLUMNS and n != "soil_saturation"
]
# Observed weather columns exist in Silver but must NEVER reach a scoring frame.
OBSERVED_WEATHER_COLUMNS = [
    "obs_wind_gust_mph", "obs_rain_mm", "obs_lightning_density", "obs_temp_f",
]

ESCALATION_FEATURES = [
    "momentaries_7d", "momentaries_30d", "condition_score", "asset_age_years", "is_overhead",
    "canopy_density", "trim_overdue_years", "forecast_max_wind_gust", "forecast_rainfall_mm",
    "forecast_lightning_density", "event_hour",
]


def explain_text(name: str, value: float) -> str:
    f = BY_NAME.get(name)
    if f is None:
        return f"{name} = {value}"
    try:
        return f.template(float(value))
    except Exception:  # pragma: no cover - template safety
        return f"{f.label}: {value}"


def registry_payload() -> list[dict]:
    return [
        {"name": f.name, "label": f.label, "pit_rule": f.pit_rule, "group": f.group}
        for f in FEATURES
    ]
