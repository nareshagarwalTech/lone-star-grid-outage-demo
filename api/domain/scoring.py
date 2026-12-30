"""Normal-day and forecast-only Storm Mode scoring + capacity-bounded patrol ranking."""
from __future__ import annotations

import io
import json
import uuid
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from . import criticality, db, model, safeguards
from .features import ESCALATION_FEATURES, FEATURE_NAMES, FORECAST_COLUMNS, NO_WEATHER_FEATURES, OBSERVED_WEATHER_COLUMNS
from .generators import SCENARIOS

FLAG_THRESHOLD = 0.25
SCORE_COLUMNS = [
    "run_id", "mode", "scored_at", "segment_id", "feeder_id", "substation_id", "zone", "customers", "raw_score",
    "calibrated_prob", "band", "top_reasons", "shap_json", "model_version", "escalation_prob",
    "expected_customer_impact", "degraded_no_weather", "unscored_reason",
]
PLAN_COLUMNS = ["segment_id", "feeder_id", "substation_id", "zone", "customers", "calibrated_prob", "band",
                "expected_customer_impact", "top_reasons"]


class LeakageError(RuntimeError):
    pass


def assert_no_leakage(X: pd.DataFrame) -> None:
    """Hard rule: observed weather must never reach a scoring frame."""
    bad = [c for c in X.columns if c in OBSERVED_WEATHER_COLUMNS or c.startswith("obs_")]
    if bad:
        raise LeakageError(f"Observed weather columns in scoring frame: {bad}")
    extra = set(X.columns) - set(FEATURE_NAMES)
    if extra:
        raise LeakageError(f"Unexpected columns in scoring frame: {sorted(extra)}")


def scenario_forecast(storm_id: str) -> pd.DataFrame:
    """Zone-level 72h aggregates from the forecast-only scenario feed (Gold)."""
    if storm_id not in SCENARIOS:
        raise ValueError(f"Unknown scenario '{storm_id}'")
    return db.query_df(
        """SELECT zone, forecast_max_wind_gust, forecast_rainfall_mm, forecast_lightning_density
           FROM gold.gold_forecast_scenarios WHERE scenario_id=?""", [storm_id])


def build_scoring_frame(storm_id: str, segment_ids: list[str] | None = None) -> pd.DataFrame:
    feats = db.query_df("SELECT * FROM gold.gold_segment_features ORDER BY segment_id")
    if segment_ids is not None:
        feats = feats[feats.segment_id.isin(segment_ids)]
    fc = scenario_forecast(storm_id)
    feats = feats.drop(columns=[c for c in FORECAST_COLUMNS if c in feats.columns]).merge(fc, on="zone", how="left")
    return feats.reset_index(drop=True)


def mode_name(storm_id: str) -> str:
    return "normal" if storm_id == "normal" else f"storm:{storm_id}"


def _score_frame(frame: pd.DataFrame, storm_id: str, run_id: str, explain: bool = True) -> pd.DataFrame:
    art = model.load()
    degraded = db.get_state("weather_degraded", "false") == "true"
    X = frame[FEATURE_NAMES].astype(float)
    assert_no_leakage(X)
    if safeguards.on("missing_feed_check"):  # LightGBM scores blanks without complaint, so a silent feed must be caught
        degraded = degraded or bool(X[FORECAST_COLUMNS].isna().any(axis=None))
    if degraded:
        Xm = X[NO_WEATHER_FEATURES]
        raw = art["no_weather"].predict(Xm)
        cal = art["iso_no_weather"].predict(raw)
        expl = model.explain_rows(art["explainer_no_weather"], Xm) if explain else [[] for _ in range(len(Xm))]
    else:
        raw = art["champion"].predict(X)
        cal = art["iso"].predict(raw, X[model.WIND].values)
        expl = model.explain_rows(art["explainer"], X) if explain else [[] for _ in range(len(X))]
    Xe = frame[[c for c in ESCALATION_FEATURES if c != "event_hour"]].astype(float).assign(event_hour=14.0)
    esc = art["iso_escalation"].predict(art["escalation"].predict(Xe[ESCALATION_FEATURES]))
    connected = frame["connectivity_ok"].astype(bool).values
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    out = pd.DataFrame({
        "run_id": run_id, "mode": mode_name(storm_id), "scored_at": now,
        "segment_id": frame.segment_id.values, "feeder_id": frame.feeder_id.values,
        "substation_id": frame.substation_id.values, "zone": frame.zone.values,
        "customers": frame.customers.values.astype(int),
        "raw_score": raw, "calibrated_prob": np.round(cal, 5),
        "band": [model.band_for(p) for p in cal],
        "top_reasons": [json.dumps([e["text"] for e in ex[:3]]) for ex in expl],
        "shap_json": [json.dumps(ex) for ex in expl],
        "model_version": art["run_id"],
        "escalation_prob": np.round(esc, 5),
        "expected_customer_impact": np.round(cal * frame.customers.values, 3),
        "degraded_no_weather": degraded,
        "unscored_reason": None,
    })
    out.loc[~connected, ["band"]] = "UNSCORED"
    out.loc[~connected, "unscored_reason"] = "UNSCORED — Connectivity Unknown"
    out.loc[~connected, ["calibrated_prob", "raw_score", "expected_customer_impact", "escalation_prob"]] = np.nan
    return out[SCORE_COLUMNS]


def score(storm_id: str = "normal", activate: bool = True) -> dict:
    """Score every segment and save the result. `activate` also puts every page on this forecast."""
    frame = build_scoring_frame(storm_id)
    run_id = f"score-{uuid.uuid4().hex[:8]}"
    out = _score_frame(frame, storm_id, run_id)
    mode = mode_name(storm_id)
    with db.locked() as c:
        c.execute("DELETE FROM gold.gold_scores WHERE mode=?", [mode])
        c.register("_s", out)
        c.execute("INSERT INTO gold.gold_scores SELECT * FROM _s")
        c.unregister("_s")
    if activate:
        db.set_state("mode", mode)
    return summary(mode) | {"run_id": run_id}


def rescore_segment(segment_id: str, mode: str) -> dict:
    storm_id = "normal" if mode == "normal" else mode.split(":", 1)[1]
    frame = build_scoring_frame(storm_id, [segment_id])
    prev = db.query_df("SELECT run_id FROM gold.gold_scores WHERE mode=? LIMIT 1", [mode])
    run_id = prev.run_id.iat[0] if len(prev) else f"score-{uuid.uuid4().hex[:8]}"
    out = _score_frame(frame, storm_id, run_id)
    with db.locked() as c:
        c.execute("DELETE FROM gold.gold_scores WHERE mode=? AND segment_id=?", [mode, segment_id])
        c.register("_s", out)
        c.execute("INSERT INTO gold.gold_scores SELECT * FROM _s")
        c.unregister("_s")
    return _row_dict(out.iloc[0])


def _row_dict(r: pd.Series) -> dict:
    d = r.to_dict()
    d["top_reasons"] = json.loads(d["top_reasons"]) if d.get("top_reasons") else []
    d["shap"] = json.loads(d.pop("shap_json")) if d.get("shap_json") else []
    for k, v in list(d.items()):
        if isinstance(v, float) and np.isnan(v):
            d[k] = None
        elif isinstance(v, (np.floating,)):
            d[k] = float(v)
        elif isinstance(v, (np.integer,)):
            d[k] = int(v)
        elif isinstance(v, (pd.Timestamp, datetime)):
            d[k] = v.isoformat()
    return d


def get_scores(mode: str, limit: int | None = None) -> list[dict]:
    sql = """SELECT * FROM gold.gold_scores WHERE mode=?
             ORDER BY calibrated_prob DESC NULLS LAST, segment_id"""
    params: list = [mode]
    if limit:
        sql += " LIMIT ?"
        params.append(limit)
    df = db.query_df(sql, params)
    return [_row_dict(r) for _, r in df.iterrows()]


def summary(mode: str) -> dict:
    df = db.query_df("SELECT * FROM gold.gold_scores WHERE mode=?", [mode])
    if df.empty:  # for example a storm's scores just after a reset. Same shape, so a page can still draw it
        return {"mode": mode, "scored": 0, "bands": dict.fromkeys(["Low", "Medium", "High", "Critical", "UNSCORED"], 0),
                "flagged": 0, "customers_at_risk": 0.0, "mean_prob": None, "model_version": None, "degraded_no_weather": False}
    bands = df.band.value_counts().to_dict()
    flagged = df[df.calibrated_prob >= FLAG_THRESHOLD]
    return {
        "mode": mode, "scored": int(df.calibrated_prob.notna().sum()),
        "bands": {b: int(bands.get(b, 0)) for b in ["Low", "Medium", "High", "Critical", "UNSCORED"]},
        "flagged": int(len(flagged)),
        "customers_at_risk": float(flagged.expected_customer_impact.sum()),
        "mean_prob": float(df.calibrated_prob.mean()),
        "model_version": str(df.model_version.iat[0]),
        "degraded_no_weather": bool(df.degraded_no_weather.iat[0]),
    }


def storm(storm_id: str, crews: int = 12, segments_per_crew: int = 8,
          critical_priority: bool = True, reserved_crews: int | None = None) -> dict:
    if storm_id not in {"alpha", "bravo", "charlie"}:
        raise ValueError("storm_id must be alpha, bravo, or charlie")
    if db.scalar("SELECT COUNT(*) FROM gold.gold_scores WHERE mode='normal'") == 0:
        score("normal")
    res = score(storm_id)
    return res | storm_view(storm_id, crews, segments_per_crew, critical_priority, reserved_crews)


def storm_view(storm_id: str, crews: int = 12, segments_per_crew: int = 8,
               critical_priority: bool = True, reserved_crews: int | None = None) -> dict:
    """What the storm page shows, read from the saved scores. Nothing is scored again."""
    mode = mode_name(storm_id)
    deltas = db.query_df(
        """SELECT s.segment_id, s.calibrated_prob AS storm_prob, n.calibrated_prob AS normal_prob,
                  s.calibrated_prob - n.calibrated_prob AS delta_prob, s.band <> n.band AS band_changed,
                  n.band AS normal_band, s.band AS storm_band
           FROM gold.gold_scores s JOIN gold.gold_scores n USING (segment_id)
           WHERE s.mode=? AND n.mode='normal'""", [mode])
    plan = patrol_plan(crews, segments_per_crew, mode, critical_priority, reserved_crews)
    fc = scenario_forecast(storm_id)
    top_deltas = deltas.sort_values("delta_prob", ascending=False).head(20)
    return {
        **summary(mode), "storm_id": storm_id, "scenario_name": SCENARIOS[storm_id]["name"],
        "forecast_by_zone": json.loads(fc.to_json(orient="records")),
        "band_changed": int(deltas.band_changed.fillna(False).sum()),
        "mean_delta_prob": float(deltas.delta_prob.mean()),
        "top_deltas": json.loads(top_deltas.to_json(orient="records")),
        "patrol_plan": plan,
    }


def _boost_reason(r) -> str | None:
    if not isinstance(r.critical_site, str):
        return None
    why = f"{r.critical_label}: {r.critical_site} ({r.critical_role}). Priority ×{r.criticality_weight:g}"
    if r.calibrated_prob < FLAG_THRESHOLD:
        why += f"; listed at {r.calibrated_prob:.0%} because critical loads join at {criticality.CRITICAL_THRESHOLD:.0%}, not {FLAG_THRESHOLD:.0%}"
    return why + "."


def patrol_plan(crews: int = 12, segments_per_crew: int = 8, mode: str | None = None,
                critical_priority: bool = True, reserved_crews: int | None = None,
                scores: pd.DataFrame | None = None) -> dict:
    """Rank flagged segments for patrol. Risk comes from the model; consequence is a business layer.

    priority_score = calibrated_prob x customers x criticality_weight (1 for ordinary segments).
    With critical_priority on, critical-load segments also join the list at a lower probability
    (criticality.CRITICAL_THRESHOLD) and `reserved_crews` crews are held for them first.
    `scores` ranks scores held in memory (the output of _score_frame) instead of the saved ones.
    """
    mode = mode or db.get_state("mode", "normal") or "normal"
    reserved_crews = criticality.DEFAULT_RESERVED_CREWS if reserved_crews is None else reserved_crews
    reserved_crews = max(0, min(int(reserved_crews), crews)) if critical_priority else 0
    floor = min(FLAG_THRESHOLD, criticality.CRITICAL_THRESHOLD) if critical_priority else FLAG_THRESHOLD
    if scores is not None:
        df = scores.loc[(scores.calibrated_prob >= floor) & scores.unscored_reason.isna(), PLAN_COLUMNS].reset_index(drop=True)
    else:
        df = db.query_df(f"SELECT {', '.join(PLAN_COLUMNS)} FROM gold.gold_scores "
                         "WHERE mode=? AND calibrated_prob >= ? AND unscored_reason IS NULL", [mode, floor])
    crit = df.segment_id.map(criticality.for_segment)
    for k in ("critical_site", "critical_type", "critical_label", "critical_role"):
        df[k] = crit.map(lambda c, k=k: c[k] if c else None)
    df["is_critical"] = crit.notna()
    df["criticality_weight"] = crit.map(lambda c: c["criticality_weight"] if c else 1.0) if critical_priority else 1.0
    thr = np.where(df.is_critical & critical_priority, criticality.CRITICAL_THRESHOLD, FLAG_THRESHOLD)
    df = df[df.calibrated_prob >= thr].copy()
    df["priority_score"] = (df.expected_customer_impact * df.criticality_weight).round(3)
    df["boost_reason"] = [_boost_reason(r) if critical_priority else None for r in df.itertuples()]
    capacity = crews * segments_per_crew
    df = df.sort_values(["priority_score", "segment_id"], ascending=[False, True])
    # Reserved capacity: critical segments fill the reserved crews first, then everyone competes for the rest.
    reserved_slots = reserved_crews * segments_per_crew
    res = df[df.is_critical].head(min(reserved_slots, capacity)) if reserved_slots else df.iloc[0:0]
    general = df.drop(res.index).head(capacity - len(res))
    chosen = pd.concat([res, general]).sort_values(["priority_score", "segment_id"], ascending=[False, True]).copy()
    rest = df.drop(chosen.index)
    chosen["reserved_slot"] = chosen.index.isin(res.index)
    chosen["rank"] = np.arange(1, len(chosen) + 1)
    # Crew assignment: reserved segments go to the first crews, then geographic grouping by zone/feeder.
    feeder_weight = chosen.groupby("feeder_id").priority_score.transform("sum")
    chosen = chosen.assign(_fw=feeder_weight, _r=~chosen.reserved_slot).sort_values(
        ["_r", "zone", "_fw", "feeder_id", "rank"], ascending=[True, True, False, True, True])
    chosen["crew_id"] = [f"Crew-{(i // segments_per_crew) + 1:02d}" for i in range(len(chosen))]
    chosen = chosen.drop(columns=["_fw", "_r"]).sort_values("rank")
    chosen["top_reasons"] = chosen.top_reasons.apply(json.loads)
    crews_summary = (
        chosen.groupby("crew_id")
        .agg(segments=("segment_id", "count"), feeders=("feeder_id", lambda s: sorted(set(s))),
             zones=("zone", lambda s: sorted(set(s))), expected_customers=("expected_customer_impact", "sum"),
             reserved=("reserved_slot", "any"))
        .reset_index()
    )
    below = chosen.is_critical & (chosen.calibrated_prob < FLAG_THRESHOLD)
    # "Leapfrogs": critical segments ranked above at least one ordinary segment with a higher probability.
    ordinary = chosen[~chosen.is_critical]
    leap = []
    for r in chosen[chosen.is_critical].itertuples():
        beaten = ordinary[(ordinary["rank"] > r.rank) & (ordinary.calibrated_prob > r.calibrated_prob)]
        if len(beaten) and critical_priority:
            b = beaten.sort_values("calibrated_prob", ascending=False).iloc[0]
            leap.append({"segment_id": r.segment_id, "critical_site": r.critical_site, "critical_label": r.critical_label,
                         "rank": int(r.rank), "prob": float(r.calibrated_prob), "customers": int(r.customers),
                         "weight": float(r.criticality_weight),
                         "beats_segment_id": b.segment_id, "beats_zone": b.zone, "beats_rank": int(b["rank"]),
                         "beats_prob": float(b.calibrated_prob), "beats_customers": int(b.customers),
                         "beats_count": int(len(beaten))})
    leap.sort(key=lambda x: (x["prob"], x["rank"]))
    return {
        "mode": mode, "crews": crews, "segments_per_crew": segments_per_crew, "capacity": capacity,
        "flagged_total": int(len(df)), "assigned": int(len(chosen)),
        "unpatrolled_flagged": int(len(rest)),
        "unpatrolled_expected_customers": float(rest.expected_customer_impact.sum()),
        "assigned_expected_customers": float(chosen.expected_customer_impact.sum()),
        "critical": {
            "enabled": bool(critical_priority), "threshold": criticality.CRITICAL_THRESHOLD,
            "flag_threshold": FLAG_THRESHOLD, "weights": criticality.WEIGHTS,
            "reserved_crews": reserved_crews, "reserved_slots": int(min(reserved_slots, capacity)),
            "reserved_used": int(len(res)),
            "flagged": int(df.is_critical.sum()), "assigned": int(chosen.is_critical.sum()),
            "unpatrolled": int(rest.is_critical.sum()),
            "added_below_threshold": int(below.sum()),
            "leapfrogs": leap[:5],
        },
        "segments": json.loads(chosen.to_json(orient="records")),
        "crew_summary": json.loads(crews_summary.to_json(orient="records")),
    }


def patrol_plan_csv(plan: dict) -> str:
    rows = [{k: (", ".join(v) if isinstance(v, list) else v) for k, v in s.items()} for s in plan["segments"]]
    buf = io.StringIO()
    pd.DataFrame(rows, columns=["rank", "crew_id", "segment_id", "feeder_id", "substation_id", "zone", "customers",
                                "calibrated_prob", "band", "expected_customer_impact", "criticality_weight",
                                "priority_score", "critical_site", "critical_type", "reserved_slot", "boost_reason",
                                "top_reasons"]).to_csv(buf, index=False)
    return buf.getvalue()


def get_scores_for(segment_id: str, mode: str) -> dict | None:
    df = db.query_df("SELECT * FROM gold.gold_scores WHERE mode=? AND segment_id=?", [mode, segment_id])
    if df.empty:
        return None
    d = _row_dict(df.iloc[0])
    geo_ = db.query_rows("SELECT * FROM gold.gold_segment_geo WHERE segment_id=?", [segment_id])
    feats = db.query_rows("SELECT * FROM gold.gold_segment_features WHERE segment_id=?", [segment_id])
    if feats:
        sid = "normal" if mode == "normal" else mode.split(":", 1)[1]
        fc = scenario_forecast(sid)
        fc = fc[fc.zone == feats[0]["zone"]]
        if len(fc):
            for c in FORECAST_COLUMNS:
                feats[0][c] = float(fc[c].iat[0])
    d["geo"] = geo_[0] if geo_ else None
    d["critical"] = criticality.for_segment(segment_id)
    d["features"] = feats[0] if feats else None
    if mode != "normal":
        n = db.query_rows("SELECT calibrated_prob, band FROM gold.gold_scores WHERE mode='normal' AND segment_id=?",
                          [segment_id])
        d["normal"] = n[0] if n else None
    d["labels"] = db.query_rows(
        "SELECT * FROM gold.gold_patrol_labels WHERE segment_id=? ORDER BY created_at DESC", [segment_id])
    return d


def geo() -> dict:
    segs = db.query_df("SELECT segment_id, feeder_id, substation_id, zone, seq_on_feeder, geometry, customers "
                       "FROM gold.gold_segment_geo ORDER BY feeder_id, seq_on_feeder")
    from .topology import substations_frame

    feeders = []
    for fid, g in segs.groupby("feeder_id", sort=True):
        pts = [json.loads(x) for x in g.geometry]
        line = [pts[0][0]] + [p[1] for p in pts]
        feeders.append({"feeder_id": fid, "substation_id": g.substation_id.iat[0], "zone": g.zone.iat[0], "line": line})
    return {
        "substations": json.loads(substations_frame().to_json(orient="records")),
        "feeders": feeders,
        "segments": [{"segment_id": r.segment_id, "feeder_id": r.feeder_id, "zone": r.zone,
                      "customers": int(r.customers), "line": json.loads(r.geometry)} for r in segs.itertuples()],
    }


def what_if(zone: str, gust: float, rain_mm: float, lightning: float, crews: int = 12, segments_per_crew: int = 8) -> dict:
    """Score a hypothetical 72h forecast with the real champion model. Nothing is persisted."""
    frame = build_scoring_frame("normal")
    zones = sorted(frame.zone.unique())
    if zone != "ALL" and zone not in zones:
        raise ValueError(f"Unknown zone '{zone}'")
    hit = frame.zone.eq(zone).values if zone != "ALL" else np.ones(len(frame), dtype=bool)
    # SHAP over all 1,200 rows twice took ~50 s on the free-tier CPU and starved the server;
    # probabilities come from the full model, SHAP only for the rows we show reasons for.
    base = _score_frame(frame, "normal", "whatif-base", explain=False)
    hyp = frame.copy()
    hyp.loc[hit, "forecast_max_wind_gust"] = float(gust)
    hyp.loc[hit, "forecast_rainfall_mm"] = float(rain_mm)
    hyp.loc[hit, "forecast_lightning_density"] = float(lightning)
    out = _score_frame(hyp, "normal", "whatif", explain=False)
    out["base_prob"] = base.calibrated_prob.values
    scored = out[out.unscored_reason.isna()]
    flagged = scored[scored.calibrated_prob >= FLAG_THRESHOLD]
    capacity = crews * segments_per_crew
    by_zone = (scored.assign(flag=scored.calibrated_prob >= FLAG_THRESHOLD)
               .groupby("zone").agg(segments=("segment_id", "count"), flagged=("flag", "sum"),
                                    mean_prob=("calibrated_prob", "mean"), base_mean=("base_prob", "mean"),
                                    customers_at_risk=("expected_customer_impact", "sum")).reset_index())
    top = flagged.sort_values("expected_customer_impact", ascending=False).head(12)
    if len(top):
        explained = _score_frame(hyp.loc[top.index], "normal", "whatif")
        top = top.assign(top_reasons=explained.top_reasons.values)
    return {
        "zone": zone, "forecast": {"gust": gust, "rain_mm": rain_mm, "lightning": lightning},
        "model_version": out.model_version.iat[0], "degraded_no_weather": bool(out.degraded_no_weather.iat[0]),
        "flagged": int(len(flagged)), "baseline_flagged": int((base.calibrated_prob >= FLAG_THRESHOLD).sum()),
        "bands": {b: int((scored.band == b).sum()) for b in ["Low", "Medium", "High", "Critical"]},
        "customers_at_risk": float(flagged.expected_customer_impact.sum()),
        "patrol": {"capacity": capacity, "assigned": int(min(len(flagged), capacity)),
                   "unpatrolled": int(max(len(flagged) - capacity, 0))},
        "zones": json.loads(by_zone.round(4).to_json(orient="records")),
        "top": [{"segment_id": r.segment_id, "feeder_id": r.feeder_id, "zone": r.zone, "customers": int(r.customers),
                 "prob": float(r.calibrated_prob), "base_prob": float(r.base_prob), "band": r.band,
                 "reasons": json.loads(r.top_reasons)} for r in top.itertuples()],
    }
