"""Governed Reliability Data Hub: Bronze -> Silver (quarantine) -> Gold (PIT).

Rebuilds are idempotent: every Silver and Gold table is recreated from Bronze,
and the patrol-label effects already captured in Gold are re-applied on top.
"""
from __future__ import annotations

import time
from datetime import timedelta

import numpy as np
import pandas as pd

from . import db
from .features import FEATURE_NAMES
from .generators import AS_OF_DATE, N_DAYS, START_DATE, ZONE_NAMES

BRONZE_TABLES = [
    "bronze_scada_events", "bronze_ami_daily", "bronze_oms_outages", "bronze_assets",
    "bronze_weather", "bronze_vegetation", "bronze_patrol_history", "bronze_forecast_scenarios",
    "bronze_storm_catalog", "bronze_lidar_survey", "bronze_line_sensors", "bronze_line_sensor_events",
    "bronze_pole_inspections",
]
SILVER_TABLES = [
    "silver_segments", "silver_events", "silver_outages", "silver_weather_daily", "silver_ami_daily",
    "silver_trims", "silver_patrols", "silver_lidar", "silver_line_sensors", "silver_sensor_events",
    "silver_pole_inspections", "silver_quarantine", "silver_rule_metrics",
]
GOLD_TABLES = ["gold_segment_features", "gold_training_set", "gold_scores", "gold_patrol_labels"]

CAUSE_MAP = {
    "VEGETATION": "VEGETATION", "VEG": "VEGETATION", "TREE CONTACT": "VEGETATION", "TREE": "VEGETATION",
    "LIGHTNING": "LIGHTNING", "LTNG": "LIGHTNING",
    "EQUIPMENT": "EQUIPMENT", "EQUIP FAILURE": "EQUIPMENT", "EQUIP": "EQUIPMENT",
    "ANIMAL": "ANIMAL", "SQUIRREL": "ANIMAL", "ANIMAL CONTACT": "ANIMAL",
    "VEHICLE": "VEHICLE", "CAR-POLE": "VEHICLE", "MVA": "VEHICLE",
    "UNKNOWN": "UNKNOWN", "UNK": "UNKNOWN", "": "UNKNOWN",
}
QUIET_SAMPLE_RATE = 0.15
CADENCE_DAYS = 3
MIN_HISTORY_DAYS = 90
LATE_THRESHOLD = pd.Timedelta(days=3)


# --------------------------------------------------------------------------- Bronze
def load_bronze(bronze: dict[str, pd.DataFrame], manifest: dict[str, int]) -> None:
    for name, df in bronze.items():
        db.replace_table(f"bronze.{name}", df)
    db.replace_table(
        "meta.seed_manifest",
        pd.DataFrame([{"defect": k, "injected": v} for k, v in manifest.items()]),
    )


# --------------------------------------------------------------------------- Silver
def _quarantine(rows: pd.DataFrame, source: str, key_col: str, reason: str, now: pd.Timestamp) -> pd.DataFrame:
    return pd.DataFrame({
        "source_table": source,
        "raw_key": rows[key_col].astype(str).values,
        "reason_code": reason,
        "quarantined_at": now,
        "raw_payload": rows.astype(str).to_json(orient="records", lines=True).splitlines() if len(rows) else [],
    })


def build_silver() -> dict[str, dict[str, int]]:
    now = pd.Timestamp(AS_OF_DATE)
    as_of = pd.Timestamp(AS_OF_DATE)
    q_parts: list[pd.DataFrame] = []
    metrics: list[dict] = []

    def metric(rule: str, table: str, passed: int, quarantined: int) -> None:
        metrics.append({"rule": rule, "source_table": table, "passed": passed, "quarantined": quarantined})

    assets = db.query_df("SELECT * FROM bronze.bronze_assets")
    veg = db.query_df("SELECT * FROM bronze.bronze_vegetation")
    known = set(assets.segment_id)

    # Segments (assets + static vegetation attributes)
    veg_static = veg.sort_values("trim_date").groupby("segment_id").last().reset_index()[
        ["segment_id", "canopy_density", "trim_cycle_years", "corridor_distance_ft"]]
    seg = assets.drop(columns=["ingested_at", "source_system"]).merge(veg_static, on="segment_id", how="left")
    seg["condition_override"] = np.nan
    db.replace_table("silver.silver_segments", seg)

    trims = veg[["segment_id", "trim_date"]].drop_duplicates()
    db.replace_table("silver.silver_trims", trims)
    pats = db.query_df("SELECT segment_id, patrol_date, result FROM bronze.bronze_patrol_history").drop_duplicates()
    db.replace_table("silver.silver_patrols", pats)

    # SCADA events
    ev = db.query_df("SELECT * FROM bronze.bronze_scada_events")
    n0 = len(ev)
    dup = ev.duplicated(subset=["event_id"], keep="first")
    q_parts.append(_quarantine(ev[dup], "bronze_scada_events", "event_id", "DUPLICATE_NATURAL_KEY", now))
    ev = ev[~dup]
    unk = ~ev.segment_id.isin(known)
    q_parts.append(_quarantine(ev[unk], "bronze_scada_events", "event_id", "UNKNOWN_SEGMENT", now))
    metric("scada_unknown_segment", "bronze_scada_events", int((~unk).sum()), int(unk.sum()))
    ev = ev[~unk]
    fut = ev.event_ts >= as_of
    q_parts.append(_quarantine(ev[fut], "bronze_scada_events", "event_id", "FUTURE_TIMESTAMP", now))
    ev = ev[~fut]
    metric("scada_dedupe", "bronze_scada_events", n0 - int(dup.sum()), int(dup.sum()))
    db.replace_table("silver.silver_events", ev.drop(columns=["ingested_at"]))

    # OMS outages
    om = db.query_df("SELECT * FROM bronze.bronze_oms_outages")
    n0 = len(om)
    dup = om.duplicated(keep="first")  # exact duplicates on full natural key
    q_parts.append(_quarantine(om[dup], "bronze_oms_outages", "outage_id", "DUPLICATE_NATURAL_KEY", now))
    metric("oms_dedupe", "bronze_oms_outages", n0 - int(dup.sum()), int(dup.sum()))
    om = om[~dup]
    unk = ~om.segment_id.isin(known)
    q_parts.append(_quarantine(om[unk], "bronze_oms_outages", "outage_id", "UNKNOWN_SEGMENT", now))
    metric("oms_unknown_segment", "bronze_oms_outages", int((~unk).sum()), int(unk.sum()))
    om = om[~unk]
    neg = om.end_ts < om.start_ts
    q_parts.append(_quarantine(om[neg], "bronze_oms_outages", "outage_id", "NEGATIVE_DURATION", now))
    metric("oms_negative_duration", "bronze_oms_outages", int((~neg).sum()), int(neg.sum()))
    om = om[~neg]
    fut = om.start_ts >= as_of
    q_parts.append(_quarantine(om[fut], "bronze_oms_outages", "outage_id", "FUTURE_TIMESTAMP", now))
    metric("oms_future_timestamp", "bronze_oms_outages", int((~fut).sum()), int(fut.sum()))
    om = om[~fut].copy()
    om["cause_code"] = om.cause_raw.fillna("").str.strip().str.upper().map(CAUSE_MAP).fillna("UNKNOWN")
    om["duration_min"] = ((om.end_ts - om.start_ts).dt.total_seconds() / 60).round(1)
    om["is_late"] = (om.ingested_at - om.end_ts) > LATE_THRESHOLD
    metric("oms_late_arrival_flag", "bronze_oms_outages", int((~om.is_late).sum()), 0)
    metric("oms_cause_conformed", "bronze_oms_outages", len(om), 0)
    db.replace_table(
        "silver.silver_outages",
        om[["outage_id", "segment_id", "start_ts", "end_ts", "duration_min", "customers_affected",
            "cause_raw", "cause_code", "is_late", "ingested_at"]],
    )

    # AMI daily (range checks)
    with db.locked() as c:
        c.execute("""CREATE OR REPLACE TABLE silver.silver_ami_daily AS
            SELECT segment_id, read_date, last_gasp_count, blink_count, voltage_excursions, ami_coverage_ratio
            FROM bronze.bronze_ami_daily
            WHERE ami_coverage_ratio BETWEEN 0 AND 1 AND blink_count >= 0 AND last_gasp_count >= 0""")
        bad = c.execute("""SELECT segment_id || '|' || CAST(read_date AS VARCHAR) AS k, *
            FROM bronze.bronze_ami_daily
            WHERE NOT (ami_coverage_ratio BETWEEN 0 AND 1 AND blink_count >= 0 AND last_gasp_count >= 0)""").df()
        ok = c.execute("SELECT COUNT(*) FROM silver.silver_ami_daily").fetchone()[0]
    q_parts.append(_quarantine(bad, "bronze_ami_daily", "k", "OUT_OF_RANGE_METRIC", now))
    metric("ami_range_check", "bronze_ami_daily", int(ok), len(bad))

    # Weather
    w = db.query_df("SELECT * FROM bronze.bronze_weather").drop(columns=["ingested_at", "source_system"])
    db.replace_table("silver.silver_weather_daily", w)
    metric("weather_conformed", "bronze_weather", len(w), 0)

    # LiDAR surveys (range check: clearance must be >= 0)
    li = db.query_df("SELECT * FROM bronze.bronze_lidar_survey")
    li["k"] = li.segment_id + "|" + li.survey_date.astype(str)
    bad = (li.min_clearance_ft < 0) | ~li.segment_id.isin(known)
    q_parts.append(_quarantine(li[bad], "bronze_lidar_survey", "k", "OUT_OF_RANGE_METRIC", now))
    metric("lidar_range_check", "bronze_lidar_survey", int((~bad).sum()), int(bad.sum()))
    db.replace_table("silver.silver_lidar", li[~bad].drop(columns=["k", "ingested_at"]))

    # Line sensors: registry + events (dedupe on event id, unknown segment)
    ls = db.query_df("SELECT * FROM bronze.bronze_line_sensors")
    db.replace_table("silver.silver_line_sensors", ls[ls.segment_id.isin(known)].drop(columns=["ingested_at"]))
    se = db.query_df("SELECT * FROM bronze.bronze_line_sensor_events")
    dup = se.duplicated(subset=["sensor_event_id"], keep="first")
    q_parts.append(_quarantine(se[dup], "bronze_line_sensor_events", "sensor_event_id", "DUPLICATE_NATURAL_KEY", now))
    metric("sensor_event_dedupe", "bronze_line_sensor_events", int((~dup).sum()), int(dup.sum()))
    se = se[~dup & se.segment_id.isin(known) & (se.event_ts < as_of)]
    db.replace_table("silver.silver_sensor_events", se.drop(columns=["ingested_at"]))

    # Pole inspections (range check: strength 0-100 %)
    po = db.query_df("SELECT * FROM bronze.bronze_pole_inspections")
    po["k"] = po.segment_id + "|" + po.inspection_date.astype(str)
    bad = ~po.min_remaining_strength_pct.between(0, 100) | ~po.segment_id.isin(known)
    q_parts.append(_quarantine(po[bad], "bronze_pole_inspections", "k", "OUT_OF_RANGE_METRIC", now))
    metric("pole_range_check", "bronze_pole_inspections", int((~bad).sum()), int(bad.sum()))
    db.replace_table("silver.silver_pole_inspections", po[~bad].drop(columns=["k", "ingested_at"]))

    q = pd.concat([p for p in q_parts if len(p)], ignore_index=True)
    db.replace_table("silver.silver_quarantine", q)
    db.replace_table("silver.silver_rule_metrics", pd.DataFrame(metrics))
    return {"quarantine_by_reason": q.groupby("reason_code").size().to_dict()}


# --------------------------------------------------------------------------- Gold
class HistoryMatrices:
    """Daily segment x day matrices from Silver used for strict PIT windows.

    ``cs_*`` are cumulative sums with a leading zero column so that the count in
    the half-open window [t-w, t) is ``cs[:, t] - cs[:, max(t-w, 0)]`` and never
    touches day t or later.
    """

    def __init__(self) -> None:
        seg = db.query_df("SELECT * FROM silver.silver_segments ORDER BY segment_id")
        self.seg = seg.reset_index(drop=True)
        self.ids = seg.segment_id.values
        self.idx = {s: i for i, s in enumerate(self.ids)}
        n = len(seg)
        start = pd.Timestamp(START_DATE)

        def daycount(df: pd.DataFrame, ts_col: str) -> np.ndarray:
            m = np.zeros((n, N_DAYS), dtype=np.int32)
            if len(df):
                d = ((pd.to_datetime(df[ts_col]) - start).dt.days).values
                i = df.segment_id.map(self.idx).values
                ok = (d >= 0) & (d < N_DAYS)
                np.add.at(m, (i[ok], d[ok]), 1)
            return m

        ev = db.query_df("SELECT segment_id, event_ts FROM silver.silver_events WHERE event_type='MOMENTARY'")
        out = db.query_df("SELECT segment_id, start_ts FROM silver.silver_outages")
        self.mom = daycount(ev, "event_ts")
        self.out = daycount(out, "start_ts")
        ami = db.query_df("""SELECT segment_id, read_date, blink_count, last_gasp_count, ami_coverage_ratio
                             FROM silver.silver_ami_daily""")
        di = ((pd.to_datetime(ami.read_date) - start).dt.days).values
        ii = ami.segment_id.map(self.idx).values
        self.blink = np.zeros((n, N_DAYS)); self.gasp = np.zeros((n, N_DAYS))
        self.cov = np.zeros((n, N_DAYS)); self.cov_n = np.zeros((n, N_DAYS))
        self.blink[ii, di] = ami.blink_count.values
        self.gasp[ii, di] = ami.last_gasp_count.values
        self.cov[ii, di] = ami.ami_coverage_ratio.values
        self.cov_n[ii, di] = 1
        del ami

        def cs(m: np.ndarray) -> np.ndarray:
            return np.concatenate([np.zeros((m.shape[0], 1)), np.cumsum(m, axis=1)], axis=1)

        self.cs_mom, self.cs_out = cs(self.mom), cs(self.out)
        self.cs_blink, self.cs_gasp = cs(self.blink), cs(self.gasp)
        self.cs_cov, self.cs_cov_n = cs(self.cov), cs(self.cov_n)

        # last outage strictly before day t: last_out_before[:, t]
        marks = np.where(self.out > 0, np.arange(N_DAYS)[None, :], -10_000)
        acc = np.maximum.accumulate(marks, axis=1)
        self.last_out_before = np.concatenate([np.full((n, 1), -10_000), acc], axis=1)

        trims = db.query_df("SELECT segment_id, trim_date FROM silver.silver_trims")
        pats = db.query_df("SELECT segment_id, patrol_date FROM silver.silver_patrols")
        self.trim_days = self._event_days(trims, "trim_date")
        self.patrol_days = self._event_days(pats, "patrol_date")

        sev = db.query_df("SELECT segment_id, event_ts FROM silver.silver_sensor_events")
        self.cs_sensor = cs(daycount(sev, "event_ts"))
        ls = db.query_df("SELECT segment_id, install_date FROM silver.silver_line_sensors")
        inst = dict(zip(ls.segment_id, (pd.to_datetime(ls.install_date) - start).dt.days))
        self.sensor_install = np.array([inst.get(s, 10_000) for s in self.ids])
        self.lidar = self._valued_events(db.query_df("SELECT segment_id, survey_date, min_clearance_ft FROM silver.silver_lidar"),
                                         "survey_date", "min_clearance_ft")
        self.poles = self._valued_events(
            db.query_df("SELECT segment_id, inspection_date, min_remaining_strength_pct FROM silver.silver_pole_inspections"),
            "inspection_date", "min_remaining_strength_pct")

        self.feeder = seg.feeder_id.values
        self.zone_idx = seg.zone.map({z: i for i, z in enumerate(ZONE_NAMES)}).values

        w = db.query_df("SELECT * FROM silver.silver_weather_daily ORDER BY obs_date, zone")
        w["d"] = (pd.to_datetime(w.obs_date) - start).dt.days
        w["zi"] = w.zone.map({z: i for i, z in enumerate(ZONE_NAMES)})
        self.wx = {}
        for col in ["fcst_72h_max_gust_mph", "fcst_72h_rain_mm", "fcst_72h_lightning_density", "obs_soil_saturation"]:
            a = np.zeros((N_DAYS, len(ZONE_NAMES)))
            a[w.d.values, w.zi.values] = w[col].values
            self.wx[col] = a
        storm = np.full((N_DAYS, len(ZONE_NAMES)), None, dtype=object)
        storm[w.d.values, w.zi.values] = w.storm_id.values
        self.storm = storm

    def _event_days(self, df: pd.DataFrame, col: str) -> list[np.ndarray]:
        start = pd.Timestamp(START_DATE)
        df = df.assign(d=(pd.to_datetime(df[col]) - start).dt.days)
        g = df.groupby("segment_id")["d"].apply(lambda s: np.sort(s.values))
        return [g.get(s, np.array([-3650])) for s in self.ids]

    def _valued_events(self, df: pd.DataFrame, col: str, val: str) -> list[tuple[np.ndarray, np.ndarray]]:
        start = pd.Timestamp(START_DATE)
        df = df.assign(d=(pd.to_datetime(df[col]) - start).dt.days).sort_values(["segment_id", "d"])
        g = {k: (v.d.values, v[val].values.astype(float)) for k, v in df.groupby("segment_id")}
        return [g.get(s, (np.array([], dtype=int), np.array([]))) for s in self.ids]

    @staticmethod
    def _value_before(items: list[tuple[np.ndarray, np.ndarray]], t: int, default: float) -> np.ndarray:
        out = np.full(len(items), default, dtype=float)
        for i, (days, vals) in enumerate(items):
            k = np.searchsorted(days, t, side="left") - 1
            if k >= 0:
                out[i] = vals[k]
        return out

    @staticmethod
    def _last_before(days_list: list[np.ndarray], t: int) -> np.ndarray:
        out = np.empty(len(days_list))
        for i, arr in enumerate(days_list):
            k = np.searchsorted(arr, t, side="left") - 1
            out[i] = arr[k] if k >= 0 else arr[0] - 3650
        return out

    def static_features(self, t: int) -> pd.DataFrame:
        """Non-forecast features for all segments as of day t (uses only days < t)."""
        s = self.seg
        n = len(s)
        lo = lambda w: np.maximum(t - w, 0)  # noqa: E731
        f = pd.DataFrame({"segment_id": self.ids})
        f["momentaries_7d"] = self.cs_mom[:, t] - self.cs_mom[:, lo(7)]
        f["momentaries_30d"] = self.cs_mom[:, t] - self.cs_mom[:, lo(30)]
        f["momentaries_90d"] = self.cs_mom[:, t] - self.cs_mom[:, lo(90)]
        last = self.last_out_before[:, t]
        f["days_since_last_outage"] = np.where(last < 0, 730, np.minimum(t - last, 730))
        o12 = self.cs_out[:, t] - self.cs_out[:, lo(365)]
        f["outages_12m"] = o12
        fr = pd.Series(o12).groupby(self.feeder).transform("mean").values
        f["feeder_outage_rate_12m"] = np.round(fr, 4)
        date_t = pd.Timestamp(START_DATE) + pd.Timedelta(days=t)
        f["asset_age_years"] = (date_t.year + date_t.dayofyear / 365.0) - s.install_year.values - 0.5
        cond = s.condition_score.values.astype(float)
        f["condition_score"] = cond
        f["is_overhead"] = s.is_overhead.values.astype(float)
        f["loading_pct"] = s.loading_pct.values
        days = np.maximum(t - lo(30), 1)
        f["ami_blink_rate_30d"] = (self.cs_blink[:, t] - self.cs_blink[:, lo(30)]) / days
        f["ami_last_gasp_30d"] = self.cs_gasp[:, t] - self.cs_gasp[:, lo(30)]
        cn = self.cs_cov_n[:, t] - self.cs_cov_n[:, lo(30)]
        f["ami_coverage_ratio"] = np.where(cn > 0, (self.cs_cov[:, t] - self.cs_cov[:, lo(30)]) / np.maximum(cn, 1), 0.9)
        f["line_sensor_installed"] = (self.sensor_install < t).astype(float)
        f["sensor_anomalies_30d"] = self.cs_sensor[:, t] - self.cs_sensor[:, lo(30)]
        f["pole_min_strength_pct"] = self._value_before(self.poles, t, 100.0)
        f["canopy_density"] = s.canopy_density.values
        lt = self._last_before(self.trim_days, t)
        yst = (t - lt) / 365.0
        f["years_since_trim"] = yst
        f["trim_overdue_years"] = np.clip(yst - s.trim_cycle_years.values, 0, None)
        f["lidar_min_clearance_ft"] = self._value_before(self.lidar, t, 25.0)
        lp = self._last_before(self.patrol_days, t)
        f["days_since_clean_patrol"] = np.minimum(t - lp, 730)
        prev = max(t - 1, 0)
        f["soil_saturation"] = self.wx["obs_soil_saturation"][prev, self.zone_idx]
        month = date_t.month
        f["season_idx"] = float({12: 0, 1: 0, 2: 0, 3: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 2}.get(month, 3))
        assert len(f) == n
        return f

    def historical_forecast(self, t: int) -> pd.DataFrame:
        zi = self.zone_idx
        return pd.DataFrame({
            "forecast_max_wind_gust": self.wx["fcst_72h_max_gust_mph"][t, zi],
            "forecast_rainfall_mm": self.wx["fcst_72h_rain_mm"][t, zi],
            "forecast_lightning_density": self.wx["fcst_72h_lightning_density"][t, zi],
        })

    def label_72h(self, t: int) -> np.ndarray:
        end = min(t + 3, N_DAYS)
        return ((self.cs_out[:, end] - self.cs_out[:, t]) > 0).astype(int)


def build_training_set(h: HistoryMatrices, seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed + 7)
    storms = db.query_df("SELECT * FROM bronze.bronze_storm_catalog")
    start = pd.Timestamp(START_DATE)
    storm_days: dict[int, str] = {}
    for _, r in storms.iterrows():
        d0 = (pd.Timestamp(r.start_date) - start).days
        d1 = (pd.Timestamp(r.end_date) - start).days
        for t in range(d0 - 2, d1 + 1):  # windows [t, t+3) overlapping storm days
            storm_days[t] = r.storm_id
    dates = sorted(set(range(MIN_HISTORY_DAYS, N_DAYS - 3, CADENCE_DAYS)) | set(storm_days))
    parts = []
    for t in dates:
        f = h.static_features(t)
        fc = h.historical_forecast(t)
        for c in fc.columns:
            f[c] = fc[c].values
        f["label"] = h.label_72h(t)
        f["as_of_date"] = start + pd.Timedelta(days=t)
        f["day_idx"] = t
        f["feeder_id"] = h.feeder
        sid = storm_days.get(t)
        f["storm_id"] = sid
        if sid is None:
            keep_q = rng.random(len(f)) < QUIET_SAMPLE_RATE
            keep = (f.label.values == 1) | keep_q
            f["sample_weight"] = np.where(f.label.values == 1, 1.0, 1.0 / QUIET_SAMPLE_RATE)
            f = f[keep]
        else:
            f["sample_weight"] = 1.0
        parts.append(f)
    ts = pd.concat(parts, ignore_index=True)
    cols = ["segment_id", "feeder_id", "as_of_date", "day_idx", "storm_id"] + FEATURE_NAMES + ["label", "sample_weight"]
    return ts[cols]


def build_escalation_set(h: HistoryMatrices) -> pd.DataFrame:
    """Event-level rows: does a momentary escalate to a sustained outage within 24h?"""
    ev = db.query_df("""SELECT e.event_id, e.segment_id, e.event_ts
                        FROM silver.silver_events e WHERE event_type='MOMENTARY' ORDER BY event_ts""")
    out = db.query_df("SELECT segment_id, start_ts FROM silver.silver_outages ORDER BY start_ts")
    start = pd.Timestamp(START_DATE)
    ev["d"] = (ev.event_ts - start).dt.days
    ev = ev[(ev.d >= MIN_HISTORY_DAYS) & (ev.d < N_DAYS - 1)]
    # label via merge_asof forward search
    ev = ev.sort_values("event_ts")
    out = out.rename(columns={"start_ts": "next_outage_ts"}).sort_values("next_outage_ts")
    m = pd.merge_asof(ev, out, left_on="event_ts", right_on="next_outage_ts", by="segment_id",
                      direction="forward", allow_exact_matches=False)
    m["label"] = ((m.next_outage_ts - m.event_ts) <= pd.Timedelta(hours=24)).astype(int)
    feats = []
    for d, g in m.groupby("d"):
        sf = h.static_features(int(d))
        fc = h.historical_forecast(int(d))
        sf = pd.concat([sf, fc], axis=1).set_index("segment_id")
        x = sf.loc[g.segment_id.values].reset_index()
        x["event_hour"] = g.event_ts.dt.hour.values
        x["label"] = g.label.values
        x["day_idx"] = int(d)
        feats.append(x)
    return pd.concat(feats, ignore_index=True)


def build_gold(seed: int) -> dict[str, int]:
    h = HistoryMatrices()
    snap = h.static_features(N_DAYS)  # as-of AS_OF_DATE, uses only history < today
    snap.insert(1, "as_of_date", pd.Timestamp(AS_OF_DATE))
    snap["feeder_id"] = h.feeder
    snap["substation_id"] = h.seg.substation_id.values
    snap["zone"] = h.seg.zone.values
    snap["customers"] = h.seg.customers.values
    snap["connectivity_ok"] = True
    db.replace_table("gold.gold_segment_features", snap)
    db.replace_table("gold.gold_segment_geo", h.seg[["segment_id", "feeder_id", "substation_id", "zone", "path",
                                                       "seq_on_feeder", "lat", "lon", "geometry", "customers",
                                                       "asset_type", "conductor_type", "install_year"]].copy())
    with db.locked() as c:
        c.execute("""CREATE OR REPLACE TABLE gold.gold_forecast_scenarios AS
            SELECT scenario_id, any_value(scenario_name) AS scenario_name, zone,
                   ROUND(MAX(wind_gust_mph), 2) AS forecast_max_wind_gust,
                   ROUND(SUM(rain_mm), 2) AS forecast_rainfall_mm,
                   ROUND(MAX(lightning_density), 3) AS forecast_lightning_density
            FROM bronze.bronze_forecast_scenarios GROUP BY scenario_id, zone ORDER BY scenario_id, zone""")
    ts =build_training_set(h, seed)
    db.replace_table("gold.gold_training_set", ts)
    esc = build_escalation_set(h)
    db.replace_table("gold.gold_escalation_set", esc)
    if not db.table_exists("gold", "gold_patrol_labels"):
        db.execute("""CREATE TABLE gold.gold_patrol_labels (
            label_id VARCHAR, created_at TIMESTAMP, segment_id VARCHAR, finding_type VARCHAR,
            severity INTEGER, notes VARCHAR, crew_id VARCHAR, mode VARCHAR,
            before_score DOUBLE, after_score DOUBLE, before_band VARCHAR, after_band VARCHAR)""")
    if not db.table_exists("gold", "gold_scores"):
        db.execute("""CREATE TABLE gold.gold_scores (
            run_id VARCHAR, mode VARCHAR, scored_at TIMESTAMP, segment_id VARCHAR, feeder_id VARCHAR,
            substation_id VARCHAR, zone VARCHAR, customers INTEGER, raw_score DOUBLE, calibrated_prob DOUBLE,
            band VARCHAR, top_reasons VARCHAR, shap_json VARCHAR, model_version VARCHAR,
            escalation_prob DOUBLE, expected_customer_impact DOUBLE, degraded_no_weather BOOLEAN,
            unscored_reason VARCHAR)""")
    return {"gold_segment_features": len(snap), "gold_training_set": len(ts), "gold_escalation_set": len(esc),
            "positives": int(ts.label.sum())}


def table_counts() -> list[dict]:
    rows = []
    for schema, tables in (("bronze", BRONZE_TABLES), ("silver", SILVER_TABLES), ("gold", GOLD_TABLES)):
        for t in tables:
            n = db.scalar(f"SELECT COUNT(*) FROM {schema}.{t}") if db.table_exists(schema, t) else 0
            rows.append({"tier": schema, "table": t, "rows": int(n or 0)})
    return rows


def rebuild(seed: int) -> dict:
    t0 = time.time()
    before = {f"{r['tier']}.{r['table']}": r["rows"] for r in table_counts()}
    from .patrol import reapply_label_effects  # local import (avoid cycle)

    with db.WRITE_LOCK:
        silver = build_silver()
        gold = build_gold(seed)
        reapply_label_effects()
    after = {f"{r['tier']}.{r['table']}": r["rows"] for r in table_counts()}
    return {"seconds": round(time.time() - t0, 2), "before": before, "after": after,
            "silver": silver, "gold": gold, "rule_metrics": rule_metrics()}


def rule_metrics() -> list[dict]:
    if not db.table_exists("silver", "silver_rule_metrics"):
        return []
    return db.query_rows("SELECT * FROM silver.silver_rule_metrics")


__all__ = ["rebuild", "load_bronze", "table_counts", "HistoryMatrices", "timedelta"]
