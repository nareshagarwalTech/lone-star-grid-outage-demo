"""Trains the risk model again in several other ways and saves how each one did, for the Model training layer of /inside.

Run by hand from api/ after the training table or the model settings change: python -m inside.training_experiments
A full set takes a few minutes, which is too long for the demo server, so the page shows these saved results and says so.
Nothing here touches the active model or its files.
"""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from domain import db, model
from domain.features import FEATURE_NAMES

OUT = Path(__file__).with_name("training_experiments.json")
CURVE = [1, 5, 10, 25, 50, 75, 100, 125, 150, 200, 250, 300, 350]


def table() -> pd.DataFrame:
    return db.query_df("SELECT * FROM gold.gold_training_set ORDER BY day_idx, segment_id")


def split(ts: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """As in model.train: the last fifth of the days is held back."""
    days = np.sort(ts.day_idx.unique())
    cut = days[int(len(days) * 0.8)]
    return ts[ts.day_idx < cut], ts[ts.day_idx >= cut]


def fit(train: pd.DataFrame, cols: list[str], seed: int, weights: bool = False, **changes) -> lgb.LGBMClassifier:
    yes = int(train.label.sum())
    params = model.lgbm_params(seed, (len(train) - yes) / yes, cols) | changes
    params = {k: v for k, v in params.items() if v is not None}
    return lgb.LGBMClassifier(**params).fit(train[cols], train.label.values, sample_weight=train.sample_weight.values if weights else None)


def pr_auc(rows: pd.DataFrame, score: np.ndarray) -> float:
    return round(float(average_precision_score(rows.label, score, sample_weight=rows.sample_weight)), 4)


def within_a_day(rows: pd.DataFrame, score: np.ndarray) -> float:
    """How well lines are ordered on one day, averaged over days: the choice a crew planner faces."""
    each = [roc_auc_score(g.label, g._s) for _, g in rows.assign(_s=score).groupby("day_idx") if 0 < g.label.sum() < len(g)]
    return round(float(np.mean(each)), 4)


def storms_held_out(ts: pd.DataFrame):
    """As in model.train: all of one storm is the test, and rows within three days of it are left out of training."""
    for sid in sorted(ts.storm_id.dropna().unique()):
        test, rest = ts[ts.storm_id == sid], ts[ts.storm_id != sid]
        yield sid, rest[~rest.day_idx.between(test.day_idx.min() - 3, test.day_idx.max() + 3)], test


def settings(ts: pd.DataFrame, seed: int) -> list[dict]:
    tr, va = split(ts)
    tries = [
        ("as_used", {}, False), ("trees_100", {"n_estimators": 100}, False), ("trees_1000", {"n_estimators": 1000}, False),
        ("rate_high", {"learning_rate": 0.2}, False), ("leaves_7", {"num_leaves": 7}, False), ("leaves_127", {"num_leaves": 127}, False),
        ("no_directions", {"monotone_constraints": None, "monotone_constraints_method": None}, False),
        ("no_yes_weight", {"scale_pos_weight": 1.0}, False), ("row_weights", {}, True),
    ]
    out = []
    for name, changes, weights in tries:
        t0 = time.time()
        m = fit(tr, FEATURE_NAMES, seed, weights, **changes)
        secs, storms = round(time.time() - t0, 1), []
        for _, a, b in storms_held_out(ts):
            storms.append(pr_auc(b, fit(a, FEATURE_NAMES, seed, weights, **changes).predict_proba(b[FEATURE_NAMES])[:, 1]))
        p = m.predict_proba(va[FEATURE_NAMES])[:, 1]
        out.append({"id": name, "learned": pr_auc(tr, m.predict_proba(tr[FEATURE_NAMES])[:, 1]), "held_back": pr_auc(va, p),
                    "within_day": within_a_day(va, p), "storms": storms, "storm_mean": round(float(np.mean(storms)), 4), "seconds": secs})
        print(out[-1], flush=True)
    return out


def curve(ts: pd.DataFrame, seed: int) -> list[dict]:
    """The score after the first n trees of the model as it is used, and of the three storm-out models."""
    tr, va = split(ts)
    m = fit(tr, FEATURE_NAMES, seed)
    storm_models = [(fit(a, FEATURE_NAMES, seed), b) for _, a, b in storms_held_out(ts)]
    at = lambda m_, rows, n: pr_auc(rows, m_.predict_proba(rows[FEATURE_NAMES], num_iteration=n)[:, 1])  # noqa: E731
    return [{"trees": n, "learned": at(m, tr, n), "held_back": at(m, va, n),
             "storm_mean": round(float(np.mean([at(s, b, n) for s, b in storm_models])), 4)} for n in CURVE]


def cheating(ts: pd.DataFrame, seed: int) -> list[dict]:
    """What the score becomes when the model may see what it must not. The honest result comes first."""
    tr, va = split(ts)
    out = [{"id": "honest", "held_back": pr_auc(va, fit(tr, FEATURE_NAMES, seed).predict_proba(va[FEATURE_NAMES])[:, 1])}]
    # The same test rows twice: first the model knows only earlier days, then also other lines on the very days it is tested on.
    half = np.random.default_rng(seed).random(len(va)) < 0.5
    seen, test = va[half], va[~half]
    for name, rows in (("past_only", tr), ("same_days", pd.concat([tr, seen]))):
        out.append({"id": name, "held_back": pr_auc(test, fit(rows, FEATURE_NAMES, seed).predict_proba(test[FEATURE_NAMES])[:, 1])})
    ev = db.query_df("""SELECT t.segment_id, t.day_idx, COUNT(e.event_id) AS flickers_after FROM gold.gold_training_set t
                        LEFT JOIN silver.silver_events e ON e.segment_id = t.segment_id AND e.event_type = 'MOMENTARY'
                             AND e.event_ts >= t.as_of_date AND e.event_ts < t.as_of_date + INTERVAL 3 DAY GROUP BY 1, 2""")
    gasp = db.query_df("""SELECT t.segment_id, t.day_idx, COALESCE(SUM(a.last_gasp_count), 0) AS gasps_after FROM gold.gold_training_set t
                          LEFT JOIN silver.silver_ami_daily a ON a.segment_id = t.segment_id
                               AND a.read_date >= t.as_of_date AND a.read_date < t.as_of_date + INTERVAL 3 DAY GROUP BY 1, 2""")
    for name, extra, col in (("flickers_after", ev, "flickers_after"), ("gasps_after", gasp, "gasps_after")):
        x = ts.merge(extra, on=["segment_id", "day_idx"], how="left").sort_values(["day_idx", "segment_id"])
        c, d = split(x)
        cols = [*FEATURE_NAMES, col]
        out.append({"id": name, "held_back": pr_auc(d, fit(c, cols, seed).predict_proba(d[cols])[:, 1])})
    print(out, flush=True)
    return out


def rivals(ts: pd.DataFrame, seed: int) -> list[dict]:
    """The trees, logistic regression, and the wind forecast alone, on the same held-back rows."""
    tr, va = split(ts)
    lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced", C=0.5)).fit(tr[FEATURE_NAMES], tr.label.values)
    scores = {"trees": fit(tr, FEATURE_NAMES, seed).predict_proba(va[FEATURE_NAMES])[:, 1],
              "logistic": lr.predict_proba(va[FEATURE_NAMES])[:, 1], "gust": va.forecast_max_wind_gust.values}
    out = []
    for name, p in scores.items():
        storm = va.storm_id.notna().values
        out.append({"id": name, "held_back": pr_auc(va, p), "within_day": within_a_day(va, p),
                    "storm_days": pr_auc(va[storm], p[storm]), "quiet_days": pr_auc(va[~storm], p[~storm])})
    print(out, flush=True)
    return out


def luck(ts: pd.DataFrame, seed: int) -> dict:
    """The same training with other seeds, to see how much of a difference is chance; and twice with the same seed."""
    tr, va = split(ts)
    run = lambda s: fit(tr, FEATURE_NAMES, s).predict_proba(va[FEATURE_NAMES])[:, 1]  # noqa: E731
    first = run(seed)
    return {"same_seed_identical": bool(np.array_equal(first, run(seed))),
            "seeds": [{"seed": s, "held_back": pr_auc(va, first if s == seed else run(s))} for s in range(seed, seed + 6)]}


def main() -> None:
    seed, ts = int(db.get_state("active_seed", "42") or 42), table()
    ts["storm_id"] = ts.storm_id.where(ts.storm_id.notna(), None)
    out = {"recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "seed": seed, "rows": len(ts), "yes": int(ts.label.sum()),
           "storms": sorted(ts.storm_id.dropna().unique()), "settings": settings(ts, seed), "curve": curve(ts, seed),
           "cheating": cheating(ts, seed), "rivals": rivals(ts, seed), "luck": luck(ts, seed)}
    OUT.write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    main()
