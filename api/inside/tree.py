"""Layer 7, the model: a row it learned from, one line's way through a tree, and how 350 small steps become a probability.

Every number comes from the trained LightGBM file and its calibrator. Nothing is retrained or stored.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from functools import lru_cache

import numpy as np
import pandas as pd

from domain import db, model, playground
from domain.features import BY_NAME, FEATURE_NAMES
from domain.generators import SCENARIOS
from domain.scoring import build_scoring_frame

EXAMPLE = "SEG-0702"
FILES = {
    "champion.txt": "The trees that score every line", "iso.pkl": "Turns the trees' score into a probability",
    "no_weather.txt": "Spare trees for when the weather feed is down", "iso_no_weather.pkl": "The same step for the spare trees",
    "escalation.txt": "Trees that judge whether a flicker becomes an outage", "iso_escalation.pkl": "The same step for those trees",
    "challenger.pkl": "Logistic regression, kept for comparison",
}


def files() -> dict:
    """The files of the active model. Names, sizes and dates only."""
    folder, art = db.MODELS_DIR / str(model.active_run_id()), model.load()
    out = []
    for name, holds in FILES.items():
        if (folder / name).is_file():
            s = (folder / name).stat()
            out.append({"name": name, "holds": holds, "bytes": s.st_size,
                        "written": datetime.fromtimestamp(s.st_mtime, timezone.utc).isoformat(timespec="seconds")})
    return {"run_id": art["run_id"], "trees": int(art["champion"].num_trees()), "facts": len(FEATURE_NAMES), "files": out,
            "segments": [s["segment_id"] for s in playground.segments()], "example": EXAMPLE,
            "days": [{"id": k, "name": v["name"]} for k, v in SCENARIOS.items()]}


def lesson(segment_id: str, outage: bool) -> dict | None:
    """The newest row of this line that the trees learned from, with its answer and the outage behind a "yes"."""
    days = [r["day_idx"] for r in db.query_rows("SELECT DISTINCT day_idx FROM gold.gold_training_set ORDER BY 1")]
    cut = days[int(len(days) * 0.8)]  # as in model.train: later days are held back to calibrate and check
    rows = db.query_df("""SELECT * FROM gold.gold_training_set WHERE segment_id=? AND label=? AND day_idx < ?
                          ORDER BY day_idx DESC LIMIT 1""", [segment_id, int(outage), cut])
    if rows.empty:
        return None
    r = rows.iloc[0]
    day = pd.Timestamp(r.as_of_date)
    caused = db.query_df("""SELECT outage_id, start_ts, cause_code, customers_affected FROM silver.silver_outages
                            WHERE segment_id=? AND start_ts >= ? AND start_ts < ? ORDER BY start_ts""", [segment_id, day, day + pd.Timedelta(days=3)])
    totals = db.query_rows("SELECT COUNT(*) AS n, SUM(label) AS yes, COUNT(*) FILTER (day_idx < ?) AS learned FROM gold.gold_training_set", [cut])[0]
    return {"segment_id": segment_id, "day": str(day.date()), "until": str((day + pd.Timedelta(days=2)).date()), "label": int(r.label),
            "weight": round(float(r.sample_weight), 2), "storm_id": None if pd.isna(r.storm_id) else r.storm_id,
            "facts": [{"id": f, "label": BY_NAME[f].label, "value": round(float(r[f]), 4)} for f in FEATURE_NAMES],
            "outages": json.loads(caused.to_json(orient="records", date_format="iso")),
            "table": {"rows": int(totals["n"]), "yes": int(totals["yes"]), "learned": int(totals["learned"]), "days": len(days)}}


@lru_cache(maxsize=16)
def _tree(run_id: str, n: int) -> dict:
    return model.load(run_id)["champion"].dump_model(start_iteration=n - 1, num_iteration=1)["tree_info"][0]


def _walk(node: dict, x: pd.Series) -> tuple[list[dict], float]:
    """The questions one line is asked in this tree, and the points at the end."""
    path = []
    while "split_feature" in node:
        name = FEATURE_NAMES[node["split_feature"]]
        yes = float(x[name]) <= node["threshold"]
        path.append({"fact": BY_NAME[name].label, "value": round(float(x[name]), 4), "threshold": round(float(node["threshold"]), 4),
                     "yes": yes, "rows": int(node["internal_count"])})
        node = node["left_child"] if yes else node["right_child"]
    return path, float(node["leaf_value"])


def score(segment_id: str, storm_id: str, n: int) -> dict | None:
    """One line through tree `n`, then through all of them, then through the calibrator."""
    art = model.load()
    booster = art["champion"]
    frame = build_scoring_frame(storm_id, [segment_id])
    if frame.empty or not 1 <= n <= booster.num_trees():
        return None
    X = frame[FEATURE_NAMES].astype(float)
    path, points = _walk(_tree(art["run_id"], n)["tree_structure"], X.iloc[0])
    leaves = np.asarray(booster.predict(X, pred_leaf=True)).ravel().astype(int)
    each = np.array([booster.get_leaf_output(t, int(leaf)) for t, leaf in enumerate(leaves)])
    total, customers = float(booster.predict(X, raw_score=True)[0]), int(frame.customers.iat[0])
    raw = float(booster.predict(X)[0])
    p = float(art["iso"].predict(np.array([raw]))[0])
    return {"segment_id": segment_id, "day": storm_id, "tree": n, "trees": len(each), "leaves": int(_tree(art["run_id"], n)["num_leaves"]),
            "path": path, "points": round(points, 6), "running": [round(float(v), 4) for v in np.cumsum(each)],
            "total": round(total, 4), "raw": round(raw, 4), "raw_by_hand": round(1 / (1 + math.exp(-total)), 4), "probability": round(p, 4),
            "band": model.band_for(p), "customers": customers, "expected": round(p * customers, 1),
            "no_weather_in_use": db.get_state("weather_degraded", "false") == "true"}
