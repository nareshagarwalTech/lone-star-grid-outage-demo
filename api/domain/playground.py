"""Model Playground: change one segment's inputs and trace every stage of the real scoring
pipeline (quality checks -> features -> LightGBM -> isotonic calibration -> band -> TreeSHAP ->
patrol rank -> customers at risk). Read-only: nothing is persisted."""
from __future__ import annotations

import time
from typing import Any

import numpy as np

from . import db, model
from .features import BY_NAME, FEATURE_NAMES, NO_WEATHER_FEATURES, explain_text
from .scoring import FLAG_THRESHOLD, assert_no_leakage, build_scoring_frame

CAPACITY = 96

# Inputs exposed as sliders: (feature, min, max, step, plain label, unit, plain help)
INPUTS: list[dict[str, Any]] = [
    {"name": "forecast_max_wind_gust", "min": 0, "max": 110, "step": 1, "plain": "Forecast wind gust", "unit": "mph", "group": "Weather forecast",
     "help": "Strongest gust expected in the next 72 hours."},
    {"name": "forecast_rainfall_mm", "min": 0, "max": 300, "step": 5, "plain": "Forecast rainfall", "unit": "mm", "group": "Weather forecast",
     "help": "Total rain expected in the next 72 hours. Soaked ground lets trees fall more easily."},
    {"name": "forecast_lightning_density", "min": 0, "max": 20, "step": 0.5, "plain": "Forecast lightning", "unit": "strikes/km²", "group": "Weather forecast",
     "help": "Expected lightning strikes per square kilometre."},
    {"name": "lidar_min_clearance_ft", "min": 0, "max": 25, "step": 0.5, "plain": "Closest tree to the line (LiDAR)", "unit": "ft", "group": "Vegetation",
     "help": "Smallest gap between vegetation and the wires from the last LiDAR flight. Under 10 ft is a problem."},
    {"name": "years_since_trim", "min": 0, "max": 12, "step": 0.1, "plain": "Years since last tree trim", "unit": "yrs", "group": "Vegetation",
     "help": "Trimming is due every few years; overdue trims add risk."},
    {"name": "canopy_density", "min": 0, "max": 1, "step": 0.01, "plain": "Tree cover over the line", "unit": "%", "group": "Vegetation",
     "help": "Share of the span under tree canopy."},
    {"name": "pole_min_strength_pct", "min": 20, "max": 100, "step": 1, "plain": "Weakest pole strength remaining", "unit": "%", "group": "Equipment",
     "help": "From pole inspections. Below about 60% a pole may fail in high wind."},
    {"name": "asset_age_years", "min": 0, "max": 70, "step": 1, "plain": "Equipment age", "unit": "yrs", "group": "Equipment",
     "help": "Age of the line and its equipment."},
    {"name": "sensor_anomalies_30d", "min": 0, "max": 20, "step": 1, "plain": "Line-sensor warning events (30 days)", "unit": "events", "group": "Equipment",
     "help": "Partial-discharge or fault-current blips: early signs a component is failing."},
    {"name": "days_since_clean_patrol", "min": 0, "max": 730, "step": 5, "plain": "Days since a crew last checked it", "unit": "days", "group": "Field",
     "help": "A recent clean patrol lowers risk."},
]
_SPEC = {i["name"]: i for i in INPUTS}


def _ms(t0: float) -> float:
    return round((time.perf_counter() - t0) * 1000, 2)


def _target(segment_id: str | None, mode: str) -> str:
    if segment_id:
        return segment_id
    row = db.query_rows("""SELECT segment_id FROM gold.gold_scores WHERE mode=? AND unscored_reason IS NULL
                           ORDER BY expected_customer_impact DESC, segment_id LIMIT 1""", [mode])
    if not row:
        row = db.query_rows("SELECT segment_id FROM gold.gold_segment_features ORDER BY segment_id LIMIT 1")
    return row[0]["segment_id"]


def run(segment_id: str | None = None, overrides: dict[str, float] | None = None) -> dict:
    t_all = time.perf_counter()
    overrides = overrides or {}
    mode = db.get_state("mode", "normal") or "normal"
    storm_id = "normal" if mode == "normal" else mode.split(":", 1)[1]
    seg = _target(segment_id, mode)
    stages: list[dict] = []

    # 1. raw inputs ---------------------------------------------------------------
    t0 = time.perf_counter()
    frame = build_scoring_frame(storm_id, [seg])
    if frame.empty:
        raise KeyError(seg)
    base_row = frame.iloc[0]
    meta = {"segment_id": seg, "feeder_id": base_row.feeder_id, "zone": base_row.zone,
            "customers": int(base_row.customers), "mode": mode}
    unknown = sorted(set(overrides) - set(_SPEC))
    if unknown:
        raise ValueError(f"Not adjustable: {unknown}")
    inputs = [{**s, "base": float(base_row[s["name"]]), "value": float(overrides.get(s["name"], base_row[s["name"]]))} for s in INPUTS]
    stages.append({"key": "inputs", "ms": _ms(t0), "changed": [i["name"] for i in inputs if abs(i["value"] - i["base"]) > 1e-9]})

    # 2. quality checks -------------------------------------------------------------
    t0 = time.perf_counter()
    checks = []
    new = frame.copy()
    for i in inputs:
        v = i["value"]
        clipped = float(np.clip(v, i["min"], i["max"]))
        checks.append({"check": f"{i['plain']} within {i['min']}–{i['max']} {i['unit']}", "ok": clipped == v,
                       "detail": "in range" if clipped == v else f"clipped {v} → {clipped}"})
        new.loc[:, i["name"]] = clipped
    # derived: trim overdue moves with years since trim (same trim cycle)
    cycle = float(base_row.years_since_trim - base_row.trim_overdue_years) if base_row.trim_overdue_years > 0 else float(base_row.years_since_trim) + 0.5
    cycle = max(cycle, 1.0)
    new.loc[:, "trim_overdue_years"] = max(0.0, float(new.years_since_trim.iat[0]) - cycle) if "years_since_trim" in overrides else base_row.trim_overdue_years
    X_new, X_base = new[FEATURE_NAMES].astype(float), frame[FEATURE_NAMES].astype(float)
    try:
        assert_no_leakage(X_new)
        checks.append({"check": "No observed (hindsight) weather in the inputs", "ok": True, "detail": "forecast columns only"})
    except Exception as e:  # pragma: no cover - guarded by tests
        checks.append({"check": "No observed (hindsight) weather in the inputs", "ok": False, "detail": str(e)})
    conn = bool(base_row.connectivity_ok)
    checks.append({"check": "Segment's GIS connectivity is known", "ok": conn, "detail": "connected" if conn else "UNSCORED: connectivity unknown"})
    checks.append({"check": "All 26 model features present", "ok": not X_new.isna().any().any(), "detail": f"{len(FEATURE_NAMES)} features"})
    stages.append({"key": "quality", "ms": _ms(t0), "checks": checks})

    # 3. features --------------------------------------------------------------------
    t0 = time.perf_counter()
    feats = [{"name": f, "label": BY_NAME[f].label, "group": BY_NAME[f].group, "base": float(X_base[f].iat[0]),
              "value": float(X_new[f].iat[0])} for f in FEATURE_NAMES]
    stages.append({"key": "features", "ms": _ms(t0), "features": feats,
                   "derived": {"trim_overdue_years": float(X_new.trim_overdue_years.iat[0]), "trim_cycle_years": round(cycle, 2)}})

    # 4. LightGBM ---------------------------------------------------------------------
    t0 = time.perf_counter()
    art = model.load()
    degraded = db.get_state("weather_degraded", "false") == "true"
    booster = art["no_weather"] if degraded else art["champion"]
    expl = art["explainer_no_weather"] if degraded else art["explainer"]
    cols = NO_WEATHER_FEATURES if degraded else FEATURE_NAMES
    Xb, Xn = X_base[cols], X_new[cols]
    logit_b, logit_n = float(booster.predict(Xb, raw_score=True)[0]), float(booster.predict(Xn, raw_score=True)[0])
    raw_b, raw_n = float(booster.predict(Xb)[0]), float(booster.predict(Xn)[0])
    stages.append({"key": "model", "ms": _ms(t0), "model": "no-weather fallback" if degraded else "LightGBM champion",
                   "trees": int(booster.num_trees()), "logit": {"base": logit_b, "value": logit_n},
                   "raw_prob": {"base": raw_b, "value": raw_n}})

    # 5. calibration ------------------------------------------------------------------
    t0 = time.perf_counter()
    gust_b, gust_n = float(X_base[model.WIND].iat[0]), float(X_new[model.WIND].iat[0])

    def table(raw: np.ndarray, gust: float) -> np.ndarray:  # with weather, the wind decides which table counts
        return art["iso_no_weather"].predict(raw) if degraded else art["iso"].predict(raw, np.full(len(raw), gust))

    cal_b, cal_n = float(table(np.array([raw_b]), gust_b)[0]), float(table(np.array([raw_n]), gust_n)[0])
    grid = np.linspace(0, 1, 41)
    curve = [{"raw": round(float(x), 3), "cal": round(float(y), 4), "cal_base": round(float(z), 4)}
             for x, y, z in zip(grid, table(grid, gust_n), table(grid, gust_b))]
    share = None if degraded else {"base": float(art["iso"].storm_share(gust_b)), "value": float(art["iso"].storm_share(gust_n))}
    stages.append({"key": "calibration", "ms": _ms(t0), "prob": {"base": cal_b, "value": cal_n}, "curve": curve, "storm_share": share})

    # 6. band + customers --------------------------------------------------------------
    t0 = time.perf_counter()
    cust = meta["customers"]
    stages.append({"key": "band", "ms": _ms(t0), "band": {"base": model.band_for(cal_b), "value": model.band_for(cal_n)},
                   "flagged": {"base": cal_b >= FLAG_THRESHOLD, "value": cal_n >= FLAG_THRESHOLD},
                   "expected_customers": {"base": cal_b * cust, "value": cal_n * cust}, "threshold": FLAG_THRESHOLD})

    # 7. SHAP ----------------------------------------------------------------------------
    t0 = time.perf_counter()
    sv = np.asarray(expl.shap_values(np.vstack([Xb.values, Xn.values])))
    if sv.ndim == 3:
        sv = sv[:, :, 1]
    ev = expl.expected_value
    ev = float(ev[1] if np.ndim(ev) else ev)
    shap_rows = [{"feature": c, "label": BY_NAME[c].label, "base": float(sv[0, j]), "value": float(sv[1, j]),
                  "text": explain_text(c, float(Xn[c].iat[0]))} for j, c in enumerate(cols)]
    shap_rows.sort(key=lambda r: -max(abs(r["base"]), abs(r["value"])))
    stages.append({"key": "shap", "ms": _ms(t0), "base_value": ev, "rows": shap_rows[:10],
                   "other": {"base": float(sum(r["base"] for r in shap_rows[10:])), "value": float(sum(r["value"] for r in shap_rows[10:]))}})

    # 8. patrol rank + fleet impact ---------------------------------------------------------
    t0 = time.perf_counter()
    others = db.query_df("""SELECT segment_id, expected_customer_impact AS eci, calibrated_prob AS p FROM gold.gold_scores
                            WHERE mode=? AND unscored_reason IS NULL AND segment_id<>?""", [mode, seg])

    def rank(p: float) -> dict:
        flagged = others[others.p >= FLAG_THRESHOLD]
        if p < FLAG_THRESHOLD:
            return {"rank": None, "in_plan": False, "flagged_total": int(len(flagged)),
                    "fleet_customers": float(flagged.eci.sum())}
        r = int((flagged.eci > p * cust).sum()) + 1
        return {"rank": r, "in_plan": r <= CAPACITY, "flagged_total": int(len(flagged)) + 1,
                "fleet_customers": float(flagged.eci.sum() + p * cust)}
    stages.append({"key": "patrol", "ms": _ms(t0), "capacity": CAPACITY, "base": rank(cal_b), "value": rank(cal_n)})

    return {"segment": meta, "inputs": inputs, "stages": stages, "total_ms": _ms(t_all),
            "model_version": art["run_id"], "degraded_no_weather": degraded}


def segments(limit: int = 40) -> list[dict]:
    mode = db.get_state("mode", "normal") or "normal"
    return db.query_rows("""SELECT segment_id, feeder_id, zone, customers, calibrated_prob, band FROM gold.gold_scores
                            WHERE mode=? AND unscored_reason IS NULL ORDER BY expected_customer_impact DESC, segment_id LIMIT ?""",
                         [mode, limit])
