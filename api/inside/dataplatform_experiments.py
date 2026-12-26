"""Slow measurements for the Data platform layer of /inside, saved so that the demo server only reads them.

Run by hand from api/ after the data or the hub code changes: python -m inside.dataplatform_experiments
It takes about a minute. The hub is copied first, so nothing here touches the app's data or its active model.

  arrival   the training facts made again from records that had arrived by each day, and the model trained on them
  columns   the outage feed sent with changed columns, and what the app's own cleaning code does with it
  history   the asset change feed of databricks/notebooks/00_land_raw.py, and how often today's value is wrong for a past day
"""
from __future__ import annotations

import json
import re
import shutil
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from domain import db, hub
from domain.features import FEATURE_NAMES
from domain.generators import AS_OF_DATE, N_DAYS, START_DATE

from .training_experiments import fit, pr_auc, split, storms_held_out

OUT = Path(__file__).with_name("dataplatform_experiments.json")
START = pd.Timestamp(START_DATE)
DAY = pd.Timedelta(days=1)


# ------------------------------------------------------------------ facts by arrival


class Arrived(hub.HistoryMatrices):
    """The same facts, but day t only sees a record once it has arrived: by midnight as t begins, or before that midnight.

    Only feeds with a real arrival time are filtered. Lines, trims, patrols and the sensor list are one export with one
    arrival time, so filtering on it would empty the whole history."""

    def __init__(self, by_midnight: bool) -> None:
        super().__init__()
        n = len(self.ids)

        def seen_from(ts: pd.Series) -> np.ndarray:
            days = (pd.to_datetime(ts) - START) / DAY
            return (np.ceil(days) if by_midnight else np.floor(days) + 1).astype(int).values

        def load(sql: str) -> tuple[np.ndarray, np.ndarray, np.ndarray, pd.DataFrame]:
            df = db.query_df(sql)
            return df.segment_id.map(self.idx).values, (pd.to_datetime(df.happened) - START).dt.days.values, seen_from(df.arrived), df

        def not_yet(i, d, v, window: int) -> np.ndarray:
            """How many records of the last `window` days had not arrived, for every line and day."""
            m = np.zeros((n, N_DAYS + 1), dtype=np.int32)
            for k in np.nonzero(v > d + 1)[0]:
                if v[k] > 0:
                    m[i[k], max(d[k] + 1, 0):min(v[k], d[k] + window + 1, N_DAYS + 1)] += 1
            return m

        ev = load("SELECT s.segment_id, s.event_ts AS happened, b.ingested_at AS arrived FROM silver.silver_events s JOIN bronze.bronze_scada_events b USING (event_id) WHERE s.event_type='MOMENTARY'")
        self.miss_mom = {w: not_yet(*ev[:3], w) for w in (7, 30, 90)}
        se = load("""SELECT s.segment_id, s.event_ts AS happened, b.ingested_at AS arrived FROM silver.silver_sensor_events s
                     JOIN (SELECT sensor_event_id, MIN(ingested_at) AS ingested_at FROM bronze.bronze_line_sensor_events GROUP BY 1) b USING (sensor_event_id)""")
        self.miss_sensor = not_yet(*se[:3], 30)
        i, d, v, _ = load("SELECT segment_id, start_ts AS happened, ingested_at AS arrived FROM silver.silver_outages")
        self.miss_out = not_yet(i, d, v, 365)
        marks = np.full((n, N_DAYS + 1), -10_000)
        for a, b, c in zip(i, d, np.maximum(v, d + 1)):
            if c <= N_DAYS:
                marks[a, c] = max(marks[a, c], b)
        self.last_known = np.maximum.accumulate(marks, axis=1)
        self.lag = 0 if by_midnight else 1  # meter totals and measured weather arrive exactly at midnight
        self.poles_seen = self._visible(load("SELECT segment_id, inspection_date AS happened, ingested_at AS arrived, min_remaining_strength_pct AS v FROM bronze.bronze_pole_inspections WHERE min_remaining_strength_pct BETWEEN 0 AND 100"))
        self.lidar_seen = self._visible(load("SELECT segment_id, survey_date AS happened, ingested_at AS arrived, min_clearance_ft AS v FROM bronze.bronze_lidar_survey WHERE min_clearance_ft >= 0"))

    def _visible(self, loaded) -> list[tuple[np.ndarray, np.ndarray]]:
        """Values by the day they can first be used. Every report takes equally long, so the order stays the same."""
        i, _, v, df = loaded
        g = {k: (x.v0.values, x.v.values.astype(float)) for k, x in df.assign(i=i, v0=v - 1).sort_values("v0", kind="stable").groupby("i")}
        return [g.get(k, (np.array([], dtype=int), np.array([]))) for k in range(len(self.ids))]

    def static_features(self, t: int) -> pd.DataFrame:
        f = super().static_features(t)
        for w in (7, 30, 90):
            f[f"momentaries_{w}d"] -= self.miss_mom[w][:, t]
        f["sensor_anomalies_30d"] -= self.miss_sensor[:, t]
        f["outages_12m"] -= self.miss_out[:, t]
        f["feeder_outage_rate_12m"] = np.round(pd.Series(f.outages_12m.values).groupby(self.feeder).transform("mean").values, 4)
        last = self.last_known[:, t]
        f["days_since_last_outage"] = np.where(last < 0, 730, np.minimum(t - last, 730))
        f["pole_min_strength_pct"] = self._value_before(self.poles_seen, t, 100.0)
        f["lidar_min_clearance_ft"] = self._value_before(self.lidar_seen, t, 25.0)
        if self.lag:
            lo, hi = max(t - 30, 0), t - 1
            f["ami_blink_rate_30d"] = (self.cs_blink[:, hi] - self.cs_blink[:, lo]) / max(t - lo, 1)
            f["ami_last_gasp_30d"] = self.cs_gasp[:, hi] - self.cs_gasp[:, lo]
            c = self.cs_cov_n[:, hi] - self.cs_cov_n[:, lo]
            f["ami_coverage_ratio"] = np.where(c > 0, (self.cs_cov[:, hi] - self.cs_cov[:, lo]) / np.maximum(c, 1), 0.9)
            f["soil_saturation"] = self.wx["obs_soil_saturation"][max(t - 2, 0), self.zone_idx]
        return f


def arrival(seed: int) -> dict:
    used, out = hub.HistoryMatrices(), []
    base = hub.build_training_set(used, seed)
    for name, h in (("happened", used), ("by_midnight", Arrived(True)), ("before_midnight", Arrived(False))):
        ts = base if name == "happened" else hub.build_training_set(h, seed)
        assert (ts[["segment_id", "day_idx", "label"]].values == base[["segment_id", "day_idx", "label"]].values).all()
        moved = {f: int((np.abs(ts[f].values.astype(float) - base[f].values.astype(float)) > 1e-9).sum()) for f in FEATURE_NAMES}
        tr, va = split(ts)
        score = pr_auc(va, fit(tr, FEATURE_NAMES, seed).predict_proba(va[FEATURE_NAMES])[:, 1])
        # The model as it is used now: taught with facts by event day, then given only what had arrived.
        btr, _ = split(base)
        as_is = pr_auc(va, fit(btr, FEATURE_NAMES, seed).predict_proba(va[FEATURE_NAMES])[:, 1])
        storms = [pr_auc(b, fit(a, FEATURE_NAMES, seed).predict_proba(b[FEATURE_NAMES])[:, 1]) for _, a, b in storms_held_out(ts)]
        any_moved = np.any([np.abs(ts[f].values.astype(float) - base[f].values.astype(float)) > 1e-9 for f in FEATURE_NAMES], axis=0)
        out.append({"id": name, "rows": len(ts), "rows_changed": int(any_moved.sum()), "facts": {k: v for k, v in moved.items() if v},
                    "held_back": score, "taught_before": as_is, "storm_mean": round(float(np.mean(storms)), 4)})
        print(out[-1], flush=True)
    return {"rules": out}


# ------------------------------------------------------------------ changed columns


def columns() -> list[dict]:
    raw = db.query_df("SELECT * FROM bronze.bronze_oms_outages")
    us_dates = lambda s: pd.to_datetime(s).dt.strftime("%m/%d/%Y %H:%M")  # noqa: E731
    tries = [
        ("as_agreed", raw), ("added", raw.assign(crew_id="CREW-07")), ("reordered", raw[raw.columns[::-1]]),
        ("renamed_cause", raw.rename(columns={"cause_raw": "cause"})), ("renamed_end", raw.rename(columns={"end_ts": "restored_ts"})),
        ("number_as_text", raw.assign(customers_affected=raw.customers_affected.astype(str) + " customers")),
        ("us_dates", raw.assign(start_ts=us_dates(raw.start_ts), end_ts=us_dates(raw.end_ts))),
        ("in_seconds", raw.assign(end_ts=raw.start_ts + (raw.end_ts - raw.start_ts) * 60)),
    ]
    out = []
    for name, df in tries:
        db.replace_table("bronze.bronze_oms_outages", df)
        r = {"id": name, "error": None}
        try:
            hub.build_silver()
            r |= db.query_rows("""SELECT COUNT(*) AS clean, ROUND(MEDIAN(duration_min)) AS usual_minutes, COUNT(*) FILTER (cause_code='UNKNOWN') AS unknown_cause,
                typeof(ANY_VALUE(customers_affected)) AS customers_type FROM silver.silver_outages""")[0]
            r["held"] = int(db.scalar("SELECT COUNT(*) FROM silver.silver_quarantine WHERE source_table='bronze_oms_outages'"))
        except Exception as e:  # the message is the result
            r["error"] = f"{type(e).__name__}: {str(e).splitlines()[0]}"[:160]
        out.append(r)
        print(r, flush=True)
    db.replace_table("bronze.bronze_oms_outages", raw)
    hub.build_silver()
    return out


# ------------------------------------------------------------------ keeping history


def change_feed(seed: int) -> pd.DataFrame:
    """Runs the notebook's own cell, so the feed is the one that Databricks gets."""
    text = (db.REPO_ROOT / "databricks/notebooks/00_land_raw.py").read_text()
    cell = re.search(r"^rng = np\.random.*?(?=^bronze\[\"bronze_asset_changes\"\])", text, re.M | re.S).group(0)
    names = {"np": np, "pd": pd, "SEED": seed, "bronze": {"bronze_assets": db.query_df("SELECT * FROM bronze.bronze_assets")}}
    exec(compile(cell, "00_land_raw", "exec"), names)  # noqa: S102 - code from this repository
    return names["asset_changes"]


def history(seed: int) -> dict:
    ch = change_feed(seed)
    ch["segment_id"] = ch.segment_id.astype(str)
    down = ch[ch.change_type == "CONDITION_DOWNGRADE"]
    ts = db.query_df("SELECT segment_id, as_of_date, label FROM gold.gold_training_set")
    first = down.groupby("segment_id").change_ts.min()
    wrong = ts.as_of_date.values < ts.segment_id.map(first).values
    late = down[down.exported_at - down.change_ts > pd.Timedelta(days=5)].sort_values("change_ts")
    both = set(ch[ch.change_type == "LOAD_UPDATE"].segment_id)
    pick = next((s for s in late.segment_id if s in both), late.segment_id.iloc[0])
    cols = ["segment_id", "change_type", "condition_score", "loading_pct", "change_ts", "exported_at"]
    return {"changes": len(ch), "lines": int(ch.segment_id.nunique()), "downgraded": int(down.segment_id.nunique()), "late": int((ch.exported_at - ch.change_ts > pd.Timedelta(days=5)).sum()),
            "training_rows": len(ts), "rows_wrong_condition": int(wrong.sum()),
            "example": json.loads(ch[ch.segment_id == pick][cols].sort_values("change_ts").to_json(orient="records", date_format="iso"))}


def main() -> None:
    seed = int(db.get_state("active_seed", "42") or 42)
    work = Path(tempfile.mkdtemp(prefix="lsg-platform-"))
    db.execute("CHECKPOINT")
    db.close()
    shutil.copy2(db.DB_PATH, work / "hub.duckdb")
    db.DB_PATH = work / "hub.duckdb"
    try:
        raw_rows = sum(r["rows"] for r in hub.table_counts() if r["tier"] == "bronze")
        t0 = time.time()
        hub.build_silver()
        hub.build_gold(seed)
        seconds = round(time.time() - t0, 1)
        copies = {t: int(db.scalar(f"SELECT COUNT(*) - COUNT(DISTINCT (segment_id, {d})) FROM silver.{t}")) for t, d in
                  (("silver_ami_daily", "read_date"), ("silver_lidar", "survey_date"), ("silver_pole_inspections", "inspection_date"))}
        out = {"recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "seed": seed, "raw_rows": raw_rows, "today": str(AS_OF_DATE),
               "rebuild_seconds": seconds, "unchecked_copies": copies, "history": history(seed), "arrival": arrival(seed), "columns": columns()}
    finally:
        db.close()
        shutil.rmtree(work, ignore_errors=True)
    OUT.write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    main()
