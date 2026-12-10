"""Data-feed catalog: every input the demo uses, which model features it drives,
live row/quarantine counts, and how a real utility would source and govern it.

Static descriptions live here (single source of truth for the /data-feeds and
/architecture screens); counts are read live from DuckDB.
"""
from __future__ import annotations

from domain import db
from domain.features import FEATURES
from domain.feed_details import DETAILS

_F = {f.name: f for f in FEATURES}

FEEDS: list[dict] = [
    {
        "id": "scada", "name": "SCADA / ADMS events", "category": "Grid telemetry", "bronze": "bronze_scada_events",
        "demo": "Momentary interruptions, recloser operations, faults and voltage sags per segment (2 years).",
        "fields": ["event_ts", "event_type", "duration_s", "voltage_pu", "fault_flag"],
        "features": ["momentaries_7d", "momentaries_30d", "momentaries_90d"],
        "role": "Leading indicator: momentaries rise before a sustained outage.",
        "enterprise": {
            "source": "ADMS / SCADA historian (e.g. AVEVA PI, GE ADMS, OSI monarch); recloser and relay event logs",
            "ingestion": "OT → DMZ one-way broker (data diode / PI-to-PI) → event stream (Event Hubs / Kinesis / Kafka)",
            "latency": "Seconds (stream); features recomputed hourly",
            "quality": "Dedupe on event_id, unknown-segment check vs GIS, timestamp sanity (no future), unit checks",
            "failure": "Stale > 2h → freshness alert; features fall back to last good snapshot and are flagged",
            "governance": "NERC CIP: read-only, no commands back to OT; network-segmented ingest",
        },
    },
    {
        "id": "ami", "name": "AMI smart-meter daily", "category": "Grid telemetry", "bronze": "bronze_ami_daily",
        "demo": "Last-gasp and blink counts, voltage excursions and read coverage aggregated per segment per day.",
        "fields": ["read_date", "last_gasp_count", "blink_count", "voltage_excursions", "ami_coverage_ratio"],
        "features": ["ami_blink_rate_30d", "ami_last_gasp_30d", "ami_coverage_ratio"],
        "role": "Detects degrading equipment between SCADA points; coverage tells the model how much to trust it.",
        "enterprise": {
            "source": "AMI head-end (e.g. Itron, Landis+Gyr, Aclara) and MDMS",
            "ingestion": "Head-end event bus + nightly MDMS bulk export → lakehouse Bronze",
            "latency": "Last-gasp events: minutes; interval reads: daily",
            "quality": "Range checks (coverage 0–1, non-negative counts), meter→transformer→segment mapping from GIS",
            "failure": "Low coverage lowers the weight of AMI features; quarantine out-of-range rows",
            "governance": "Customer-level data is PII: aggregate to segment before it leaves the meter domain",
        },
    },
    {
        "id": "oms", "name": "OMS outage records", "category": "Operations", "bronze": "bronze_oms_outages",
        "demo": "Historical sustained outages with start/end, customers affected and free-text cause.",
        "fields": ["outage_id", "start_ts", "end_ts", "customers_affected", "cause_raw"],
        "features": ["days_since_last_outage", "outages_12m", "feeder_outage_rate_12m"],
        "role": "History features AND the training label (outage in the next 72h).",
        "enterprise": {
            "source": "Outage Management System (e.g. Oracle NMS, GE PowerOn, Schneider ADMS-OMS)",
            "ingestion": "CDC from OMS database (Debezium / DMS / Data Factory) → Bronze",
            "latency": "Minutes for live outages; records keep changing until closed (late arrivals)",
            "quality": "Negative durations, future timestamps, duplicate tickets, cause-code normalization (free text → taxonomy)",
            "failure": "Late-arriving records are kept and flagged; labels only finalised after 72h",
            "governance": "Reportable reliability data (SAIDI/SAIFI): lineage must be auditable",
        },
    },
    {
        "id": "assets", "name": "Asset registry (EAM)", "category": "Assets", "bronze": "bronze_assets",
        "demo": "1,200 segments: install year, asset type, condition score, overhead/underground, conductor, loading, customers.",
        "fields": ["install_year", "asset_type", "condition_score", "is_overhead", "conductor_type", "loading_pct", "customers"],
        "features": ["asset_age_years", "condition_score", "is_overhead", "loading_pct"],
        "role": "Static vulnerability: old, poor-condition overhead segments fail first.",
        "enterprise": {
            "source": "EAM / work management (IBM Maximo, SAP PM/S4) and inspection apps",
            "ingestion": "Nightly batch / CDC → Silver with SCD2 history so training sees the condition as it was then",
            "latency": "Daily",
            "quality": "Referential integrity to GIS, valid ranges, inspection date not in the future",
            "failure": "Missing condition → imputed with explicit flag, never silently",
            "governance": "Asset master is owned by Asset Management; schema contract with the data team",
        },
    },
    {
        "id": "gis", "name": "GIS network topology", "category": "Assets", "bronze": "bronze_assets",
        "demo": "8 substations → 40 feeders → 1,200 segments with geometry, feeder sequence and connectivity.",
        "fields": ["feeder_id", "substation_id", "zone", "seq_on_feeder", "geometry", "connectivity_ok"],
        "features": [],
        "role": "Joins every feed to a segment; drives the map, feeder roll-ups and customer impact. Broken connectivity → UNSCORED.",
        "enterprise": {
            "source": "Esri ArcGIS Utility Network / GE Smallworld; connectivity model from ADMS",
            "ingestion": "Versioned nightly export (feature service / file geodatabase) → Silver dimension",
            "latency": "Daily (as-built changes)",
            "quality": "Connectivity trace checks, orphan segments, topology loops",
            "failure": "Segments with unknown connectivity are UNSCORED and excluded from patrol (try it on /drift)",
            "governance": "Single source of truth for segment IDs across every other feed",
        },
    },
    {
        "id": "vegetation", "name": "Vegetation management", "category": "Environment", "bronze": "bronze_vegetation",
        "demo": "Canopy density, trim cycle, corridor clearance and trim dates per segment.",
        "fields": ["canopy_density", "trim_cycle_years", "corridor_distance_ft", "trim_date"],
        "features": ["canopy_density", "years_since_trim", "trim_overdue_years"],
        "role": "Tree contact is the #1 storm cause on overhead lines.",
        "enterprise": {
            "source": "Vegetation work-management system; LiDAR / satellite canopy surveys",
            "ingestion": "Contractor work completions (API / batch) + periodic survey drops",
            "latency": "Weekly (work) / annual (surveys)",
            "quality": "Trim date sanity, survey coverage, duplicate work orders",
            "failure": "Stale survey → feature age shown in explanations",
            "governance": "Ties to regulatory trim-cycle compliance reporting",
        },
    },
    {
        "id": "patrol", "name": "Patrol history & field findings", "category": "Operations", "bronze": "bronze_patrol_history",
        "demo": "Past patrol results plus live findings from /patrol (including NO_ISSUE_FOUND).",
        "fields": ["patrol_date", "result"],
        "features": ["days_since_clean_patrol"],
        "role": "The feedback loop: findings become labels and change the next score immediately.",
        "enterprise": {
            "source": "Mobile field apps (e.g. ArcGIS Field Maps, Maximo Mobile, ServiceNow FSM)",
            "ingestion": "App → API → Gold labels table; event triggers a rescore",
            "latency": "Near real time during storms",
            "quality": "Required finding type, crew ID, GPS within segment buffer, photo evidence",
            "failure": "Offline sync queues; duplicates collapse on (segment, crew, time)",
            "governance": "Human-entered ground truth: highest trust label source",
        },
    },
    {
        "id": "lidar", "name": "LiDAR vegetation survey", "category": "Environment", "bronze": "bronze_lidar_survey",
        "demo": "Annual aerial LiDAR flights measure the closest vegetation to each overhead conductor (4 flights).",
        "fields": ["flight_id", "survey_date", "min_clearance_ft", "spans_encroaching"],
        "features": ["lidar_min_clearance_ft"],
        "role": "Measured clearance beats estimated canopy: one of the strongest storm drivers in the model.",
        "enterprise": {
            "source": "Aerial / mobile LiDAR vendors (e.g. NV5, Quantum Spatial) or satellite analytics (e.g. AiDash, Overstory)",
            "ingestion": "Point-cloud processing at the vendor → per-span clearance table → Bronze per flight",
            "latency": "Annual / per flight (weeks after capture)",
            "quality": "Negative or impossible clearances quarantined; span ↔ GIS matching; flight coverage %",
            "failure": "Missing flight → previous survey used, feature age visible; never interpolated silently",
            "governance": "Large licensed geospatial data; keep raw point clouds in cold storage, features in Gold",
        },
    },
    {
        "id": "sensors", "name": "Line sensors (online monitoring)", "category": "Grid telemetry", "bronze": "bronze_line_sensor_events",
        "demo": "Partial-discharge, fault-current spikes and incipient arcs from sensors on 55% of feeders.",
        "fields": ["sensor_id", "event_ts", "event_type", "magnitude"],
        "features": ["sensor_anomalies_30d", "line_sensor_installed"],
        "role": "Catches incipient failures nothing else sees. Rare but strong signal; installed flag tells the model where it is blind.",
        "enterprise": {
            "source": "Line-sensor platforms (e.g. Sentient Ample, Lindsey SMART, Tollgrade) / IoT gateways",
            "ingestion": "Cellular IoT → IoT hub (Azure IoT Hub / AWS IoT Core) → stream → Bronze",
            "latency": "Seconds to minutes",
            "quality": "Dedupe on event id, sensor ↔ segment registry, firmware/version drift, heartbeat gaps",
            "failure": "Sensor offline → installed flag drops so the model stops trusting 'zero events'",
            "governance": "Device identity and certificates managed in the IoT platform",
        },
    },
    {
        "id": "poles", "name": "Pole inspections", "category": "Assets", "bronze": "bronze_pole_inspections",
        "demo": "Ground-line pole tests: poles inspected/rejected and weakest remaining strength per segment.",
        "fields": ["inspection_date", "poles_inspected", "poles_rejected", "min_remaining_strength_pct"],
        "features": ["pole_min_strength_pct"],
        "role": "Weak poles fail under wind load: interacts with forecast gust.",
        "enterprise": {
            "source": "Pole inspection & treatment contractors (e.g. Osmose) → EAM inspection records",
            "ingestion": "Contractor portal / API → batch into Bronze; rejects create EAM work orders",
            "latency": "Inspection cycle ~10 years; weekly batches",
            "quality": "Strength must be 0–100%, inspection date sanity, pole ↔ segment mapping",
            "failure": "No inspection on record → default 100% with explicit 'not inspected' in explanation",
            "governance": "Regulatory pole-loading compliance (NESC); reject replacement tracking",
        },
    },
    {
        "id": "weather_obs", "name": "Observed weather (history)", "category": "Weather", "bronze": "bronze_weather",
        "demo": "Daily observed gust, rain, lightning, soil saturation and temperature per zone.",
        "fields": ["obs_wind_gust_mph", "obs_rain_mm", "obs_lightning_density", "obs_soil_saturation", "obs_temp_f"],
        "features": ["soil_saturation"],
        "role": "Only yesterday's soil state is used. Observed storm weather is BLOCKED from scoring by the leakage guard.",
        "enterprise": {
            "source": "Weather vendor (DTN, IBM/The Weather Company, Tomorrow.io) + utility weather stations",
            "ingestion": "Vendor API pull every 15–60 min → Bronze",
            "latency": "15–60 minutes",
            "quality": "Station QC (spikes, flatlines), gridded vs station reconciliation",
            "failure": "Fallback model without weather features; DEGRADED banner (try it on /drift)",
            "governance": "Licensed data: usage terms tracked in the catalog",
        },
    },
    {
        "id": "forecast", "name": "Weather forecast (72h)", "category": "Weather", "bronze": "bronze_forecast_scenarios",
        "demo": "Hourly 72h zone forecasts for Storm Alpha / Bravo / Charlie plus the forecast issued each historical day.",
        "fields": ["scenario_id", "zone", "hour", "wind_gust_mph", "rain_mm", "lightning_density"],
        "features": ["forecast_max_wind_gust", "forecast_rainfall_mm", "forecast_lightning_density"],
        "role": "The storm driver. Training uses the forecast as issued at t, so the model learns to act on forecasts.",
        "enterprise": {
            "source": "NWS / NOAA models (HRRR, GFS) and vendor storm forecasts; ensemble members for uncertainty",
            "ingestion": "Each forecast issuance is a versioned event that triggers storm scoring (Event Grid / EventBridge)",
            "latency": "Hourly issuances",
            "quality": "Issuance-time stamping (point-in-time), grid → zone aggregation checks",
            "failure": "Missing issuance → reuse last with age warning; total loss → no-weather fallback",
            "governance": "Keep every issuance to backtest 'what we knew when'",
        },
    },
    {
        "id": "storms", "name": "Storm catalog & calendar", "category": "Weather", "bronze": "bronze_storm_catalog",
        "demo": "Named historical storms H1–H3 with windows, plus the calendar season.",
        "fields": ["storm_id", "storm_name", "start_date", "end_date"],
        "features": ["season_idx"],
        "role": "Defines Leave-One-Storm-Out backtest folds and the seasonal signal.",
        "enterprise": {
            "source": "Emergency-management event log; major event day (IEEE 1366) classification",
            "ingestion": "Manual curation + MED calculation in the reliability datamart",
            "latency": "Per event",
            "quality": "Window overlaps, consistent naming",
            "failure": "n/a",
            "governance": "Same storm definitions used for regulatory MED exclusions",
        },
    },
]

EXTENSION_FEEDS: list[dict] = [
    {"name": "Satellite vegetation & wildfire fuel", "adds": "Monthly canopy growth, fuel moisture, fire-weather index",
     "capability": "Wildfire / PSPS (public safety power shutoff) risk"},
    {"name": "Load & temperature (heat waves)", "adds": "Hourly feeder load, transformer hot-spot temperature",
     "capability": "Summer overload and transformer failure prediction"},
    {"name": "Substation sensors (DGA, PMU, thermal)", "adds": "Transformer oil gas analysis, phasor data, hot spots",
     "capability": "Substation transformer failure prediction"},
    {"name": "Lightning strike network (NLDN/GLD360)", "adds": "Observed strike location and current",
     "capability": "Post-storm damage triage; arrester health"},
    {"name": "Crew & mutual-aid availability", "adds": "Crews on shift, skills, location",
     "capability": "Dynamic capacity in the patrol plan; ETR (estimated restoration time) prediction"},
    {"name": "Customer & critical-load registry", "adds": "Life-support customers, hospitals, water pumping",
     "capability": "Priority weighting beyond customer count (already modelled as fictional critical loads in the agents)"},
    {"name": "Social / call-centre signals", "adds": "Outage calls, social posts geocoded to feeders",
     "capability": "Faster outage detection where AMI coverage is low"},
]


def _count(table: str) -> int:
    schema = table.split("_", 1)[0]
    return int(db.scalar(f"SELECT COUNT(*) FROM {schema}.{table}") or 0) if db.table_exists(schema, table) else 0


def feeds() -> dict:
    q = {}
    if db.table_exists("silver", "silver_quarantine"):
        for r in db.query_rows("SELECT source_table, reason_code, COUNT(*) n FROM silver.silver_quarantine GROUP BY 1, 2"):
            q.setdefault(r["source_table"], []).append({"reason_code": r["reason_code"], "n": int(r["n"])})
    out = []
    for f in FEEDS:
        quarantine = q.get(f["bronze"], []) + (q.get("silver_outages", []) if f["id"] == "oms" else [])
        out.append(f | DETAILS.get(f["id"], {}) | {
            "bronze_rows": _count(f["bronze"]),
            "quarantined": sum(x["n"] for x in quarantine),
            "quarantine_reasons": quarantine,
            "feature_details": [{"name": n, "label": _F[n].label, "pit_rule": _F[n].pit_rule, "group": _F[n].group}
                                for n in f["features"]],
        })
    covered = {n for f in FEEDS for n in f["features"]}
    return {"feeds": out, "extensions": EXTENSION_FEEDS,
            "feature_coverage": {"covered": len(covered), "total": len(FEATURES)}}


_SKIP_COLS = {"geometry", "path", "ingested_at"}
_SAMPLE_SQL = {
    "scada": "SELECT * FROM (SELECT * FROM bronze.bronze_scada_events WHERE event_type='MOMENTARY') USING SAMPLE reservoir(5 ROWS) REPEATABLE (7)",
    "oms": "SELECT * FROM bronze.bronze_oms_outages USING SAMPLE reservoir(5 ROWS) REPEATABLE (7)",
    "gis": "SELECT segment_id, feeder_id, substation_id, zone, seq_on_feeder, lat, lon, customers FROM bronze.bronze_assets USING SAMPLE reservoir(5 ROWS) REPEATABLE (7)",
    "weather_obs": "SELECT * FROM (SELECT * EXCLUDE (fcst_72h_max_gust_mph, fcst_72h_rain_mm, fcst_72h_lightning_density) FROM bronze.bronze_weather WHERE storm_id IS NOT NULL) USING SAMPLE reservoir(5 ROWS) REPEATABLE (7)",
    "forecast": "SELECT * FROM bronze.bronze_forecast_scenarios WHERE scenario_id='alpha' AND zone='Sugar Land South' AND hour BETWEEN 22 AND 30 ORDER BY hour LIMIT 5",
    "storms": "SELECT * FROM bronze.bronze_storm_catalog",
}


def sample(feed_id: str, n: int = 5) -> dict:
    feed = next((f for f in FEEDS if f["id"] == feed_id), None)
    if feed is None:
        raise KeyError(feed_id)
    sql = _SAMPLE_SQL.get(feed_id) or f"SELECT * FROM bronze.{feed['bronze']} USING SAMPLE reservoir({n} ROWS) REPEATABLE (7)"
    df = db.query_df(sql)
    df = df[[c for c in df.columns if c not in _SKIP_COLS]]
    rows = df.astype(object).where(df.notna(), None)
    rows = [{k: (str(v) if not isinstance(v, (int, float, bool, type(None))) else v) for k, v in r.items()}
            for r in rows.to_dict(orient="records")]
    bad = db.query_rows(
        "SELECT reason_code, raw_payload FROM silver.silver_quarantine WHERE source_table=? LIMIT 2",
        [feed["bronze"]]) if db.table_exists("silver", "silver_quarantine") else []
    return {"feed_id": feed_id, "bronze_table": feed["bronze"], "columns": list(df.columns), "rows": rows,
            "quarantined_examples": bad}
