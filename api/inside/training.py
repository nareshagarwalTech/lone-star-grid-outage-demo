"""The layer "Model training": how outage history becomes the active risk model, one stage at a time.

Every value is read from the app's own tables and model files, or worked out from them on request. Two views train
something small and forget it at once. Full trainings are too slow for the demo server, so their results are saved in
training_experiments.json (made by training_experiments.py) and the page labels them as saved.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from functools import lru_cache
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from domain import db, drift, model, scoring
from domain.features import BY_NAME, FEATURE_NAMES
from domain.hub import CADENCE_DAYS, MIN_HISTORY_DAYS, QUIET_SAMPLE_RATE
from domain.scoring import build_scoring_frame

from .tree import EXAMPLE

SAVED = json.loads(Path(__file__).with_name("training_experiments.json").read_text())
TS = "gold.gold_training_set"
SMALL_LEARN, SMALL_CHECK, SMALL_TREES = 3000, 3000, 100
HAND_FACTS = ["forecast_max_wind_gust", "outages_12m", "lidar_min_clearance_ft"]
HAND_RATE, HAND_LAMBDA, HAND_ROUNDS = 0.3, 1.0, 10
_training = threading.Lock()


def _records(df: pd.DataFrame) -> list[dict]:
    return json.loads(df.to_json(orient="records", date_format="iso"))


def _cut() -> int:
    """The first held-back day, as in model.train."""
    days = [r["day_idx"] for r in db.query_rows(f"SELECT DISTINCT day_idx FROM {TS} ORDER BY 1")]
    return days[int(len(days) * 0.8)]


# ------------------------------------------------------------------ the table


def overview() -> dict:
    """The size of everything, the settings, the results and the model's own record of its training."""
    cut = _cut()
    run = model.run_detail(model.active_run_id())
    n = db.query_rows(f"""SELECT COUNT(*) AS rows, SUM(label) AS yes, COUNT(DISTINCT day_idx) AS days, COUNT(DISTINCT segment_id) AS lines,
        COUNT(*) FILTER (storm_id IS NULL) AS quiet_rows, COUNT(*) FILTER (storm_id IS NULL AND label = 0) AS quiet_no,
        COUNT(*) FILTER (storm_id IS NOT NULL) AS storm_rows, SUM(label) FILTER (storm_id IS NOT NULL) AS storm_yes,
        COUNT(DISTINCT day_idx) FILTER (storm_id IS NOT NULL) AS storm_days,
        SUM(label * sample_weight) / SUM(sample_weight) AS real_rate,
        COUNT(*) FILTER (day_idx < ?) AS learned, SUM(label) FILTER (day_idx < ?) AS learned_yes,
        COUNT(*) FILTER (day_idx >= ?) AS held, SUM(label) FILTER (day_idx >= ?) AS held_yes,
        MAX(day_idx) FILTER (day_idx < ?) AS last_learned FROM {TS}""", [cut] * 5)[0]
    days = db.query_df(f"""SELECT day_idx, ANY_VALUE(as_of_date)::DATE::VARCHAR AS day, ANY_VALUE(storm_id) AS storm, COUNT(*) AS rows, SUM(label) AS yes
                           FROM {TS} GROUP BY 1 ORDER BY 1""")
    fixed = db.query_rows(f"""SELECT MAX(c) AS condition_score, MAX(l) AS loading_pct, MAX(v) AS canopy_density FROM (SELECT COUNT(DISTINCT condition_score) AS c,
        COUNT(DISTINCT loading_pct) AS l, COUNT(DISTINCT canopy_density) AS v FROM {TS} GROUP BY segment_id)""")[0]
    late = db.scalar("""SELECT COUNT(*) FROM bronze.bronze_pole_inspections p, (SELECT MAX(as_of_date) AS today FROM gold.gold_segment_features) t
                        WHERE p.inspection_date < t.today AND p.ingested_at >= t.today""")
    try:
        scoring.assert_no_leakage(pd.DataFrame({f: [0.0] for f in FEATURE_NAMES} | {"obs_wind_gust_mph": [58.0]}))
        guard = None
    except scoring.LeakageError as e:
        guard = str(e)
    params = run["hyperparams"]
    keep = ["n_estimators", "learning_rate", "num_leaves", "min_child_samples", "subsample", "colsample_bytree", "reg_lambda", "scale_pos_weight", "random_state"]
    up, down = [BY_NAME[f].label for f in FEATURE_NAMES if f in model.MONOTONE_UP], [BY_NAME[f].label for f in FEATURE_NAMES if f in model.MONOTONE_DOWN]
    folder = db.MODELS_DIR / run["run_id"]
    return {
        "example": EXAMPLE, "counts": {k: float(v) if k == "real_rate" else int(v) for k, v in n.items()},
        "possible": int(n["days"]) * int(n["lines"]), "sample_rate": QUIET_SAMPLE_RATE, "cadence": CADENCE_DAYS, "history_days": MIN_HISTORY_DAYS,
        "days": _records(days), "cut": cut, "cut_day": days.day[days.day_idx == cut].iloc[0],
        "guard": guard, "fixed_values": {k: int(v) for k, v in fixed.items()}, "late_inspections": int(late),
        "facts": [{"id": f, "label": BY_NAME[f].label, "rule": BY_NAME[f].pit_rule} for f in FEATURE_NAMES],
        "settings": {k: params[k] for k in keep}, "up": up, "down": down,
        "run": {"run_id": run["run_id"], "created_at": str(run["created_at"]), "seed": run["seed"], "rows": run["n_rows"], "seconds": run["train_seconds"],
                "from": str(run["date_start"])[:10], "to": str(run["date_end"])[:10], "facts_version": run["feature_version"],
                "fingerprint": hashlib.sha256((folder / "champion.txt").read_bytes()).hexdigest()},
        "results": {"trees": run["champion_metrics"], "logistic": run["challenger_metrics"], "no_weather": run["no_weather_metrics"]},
        "storms": run["loso"], "gate": run["champion_metrics"].get("gate"), "simpler_gate": run["champion_metrics"]["simpler_model_gate"],
        "runs": [{"run_id": r["run_id"], "created_at": str(r["created_at"]), "active": bool(r["is_active"]), "pr_auc": r["champion_metrics"]["pr_auc"],
                  "brier": r["champion_metrics"]["brier_score"]} for r in model.run_rows(5)],
        "saved": SAVED, "saved_fits": SAVED["rows"] == int(n["rows"]) and SAVED["yes"] == int(n["yes"]) and SAVED["seed"] == run["seed"],
    }


def row(segment_id: str, outage: bool) -> dict | None:
    """The newest learned row of a line, with six of its facts and its answer worked out again from the records behind them."""
    found = db.query_df(f"SELECT * FROM {TS} WHERE segment_id=? AND label=? AND day_idx < ? ORDER BY day_idx DESC LIMIT 1", [segment_id, int(outage), _cut()])
    if found.empty:
        return None
    r = found.iloc[0]
    t = pd.Timestamp(r.as_of_date)
    day = pd.Timedelta(days=1)

    def rows(sql: str, *args) -> list[dict]:
        return _records(db.query_df(sql, [segment_id, *args]))

    flickers = rows("""SELECT event_ts, event_type FROM silver.silver_events WHERE segment_id=? AND event_type='MOMENTARY' AND event_ts >= ? AND event_ts < ?
                       ORDER BY event_ts DESC""", t - 30 * day, t)
    before = rows("SELECT outage_id, start_ts, cause_code FROM silver.silver_outages WHERE segment_id=? AND start_ts >= ? AND start_ts < ? ORDER BY start_ts DESC", t - 365 * day, t)
    after = rows("SELECT outage_id, start_ts, cause_code FROM silver.silver_outages WHERE segment_id=? AND start_ts >= ? AND start_ts < ? ORDER BY start_ts", t, t + 3 * day)
    lidar = rows("SELECT survey_date, min_clearance_ft FROM silver.silver_lidar WHERE segment_id=? AND survey_date < ? ORDER BY survey_date DESC LIMIT 1", t)
    line = db.query_rows("SELECT zone, condition_score FROM silver.silver_segments WHERE segment_id=?", [segment_id])[0]
    wx = db.query_df("""SELECT obs_date, fcst_72h_max_gust_mph, obs_wind_gust_mph FROM silver.silver_weather_daily WHERE zone=? AND obs_date >= ? AND obs_date < ?
                        ORDER BY obs_date""", [line["zone"], t, t + 3 * day])

    def fact(name: str, again: float, how: str, records: list[dict]) -> dict:
        return {"id": name, "label": BY_NAME[name].label, "stored": round(float(r[name]), 2), "again": round(float(again), 2), "how": how, "records": records[:5], "count": len(records)}

    facts = [
        fact("momentaries_30d", len(flickers), f"Flickers from {(t - 30 * day).date()} up to, but not including, {t.date()}", flickers),
        fact("outages_12m", len(before), f"Outages from {(t - 365 * day).date()} up to, but not including, {t.date()}", before),
        fact("lidar_min_clearance_ft", lidar[0]["min_clearance_ft"] if lidar else 25.0, f"The last laser survey before {t.date()}", lidar),
        fact("forecast_max_wind_gust", wx.fcst_72h_max_gust_mph.iloc[0], f"The forecast issued on {t.date()} for the next 72 hours", _records(wx.head(1)[["obs_date", "fcst_72h_max_gust_mph"]])),
        fact("condition_score", line["condition_score"], "The line’s one stored score. It has no date", [{"condition_score": line["condition_score"]}]),
    ]
    return {"segment_id": segment_id, "day": str(t.date()), "last_day": str((t + 2 * day).date()), "storm": None if pd.isna(r.storm_id) else r.storm_id, "label": int(r.label),
            "weight": round(float(r.sample_weight), 2), "facts": facts, "outages_after": after, "label_again": int(bool(after)),
            "measured_gust": round(float(wx.obs_wind_gust_mph.max()), 1)}


# ------------------------------------------------------------------ growing trees


def _hand_rows() -> pd.DataFrame:
    """Twelve real rows, half of them "yes" so that there is something to separate. The order by hash keeps the choice the same."""
    pick = f"SELECT segment_id, as_of_date, storm_id, label, {', '.join(HAND_FACTS)} FROM {TS} WHERE day_idx < {_cut()}"
    parts = [(3, "label=1 AND storm_id IS NOT NULL"), (3, "label=1 AND storm_id IS NULL"), (2, "label=0 AND storm_id IS NOT NULL"), (4, "label=0 AND storm_id IS NULL")]
    return db.query_df(" UNION ALL ".join(f"(SELECT * FROM ({pick}) WHERE {w} ORDER BY md5(segment_id || as_of_date::VARCHAR) LIMIT {n})" for n, w in parts))


def _best(x: np.ndarray, err: np.ndarray, room: np.ndarray) -> dict | None:
    """The best cut for one fact. Gain is how much more a separate answer for each side explains than one answer for both."""
    worth = lambda e, r: e.sum() ** 2 / (r.sum() + HAND_LAMBDA)  # noqa: E731
    values, best = np.unique(x), None
    for cut in (values[1:] + values[:-1]) / 2:
        left = x <= cut
        gain = worth(err[left], room[left]) + worth(err[~left], room[~left]) - worth(err, room)
        if best is None or gain > best["gain"] + 1e-9:
            best = {"cut": float(cut), "gain": float(gain)}
    return best


@lru_cache(maxsize=4)
def _hand(run_id: str) -> dict:
    rows = _hand_rows()
    y = rows.label.values.astype(float)
    start = float(np.log(y.mean() / (1 - y.mean())))
    score, rounds = np.full(len(y), start), []
    for _ in range(HAND_ROUNDS):
        p = 1 / (1 + np.exp(-score))
        err, room = y - p, p * (1 - p)
        tried = [{"fact": f, "label": BY_NAME[f].label} | (_best(rows[f].values.astype(float), err, room) or {}) for f in HAND_FACTS]
        win = max(tried, key=lambda c: c.get("gain", -1.0))
        left = rows[win["fact"]].values <= win["cut"]
        ends = [{"side": s, "rows": int(m.sum()), "error_sum": float(err[m].sum()), "room_sum": float(room[m].sum()),
                 "points": float(HAND_RATE * err[m].sum() / (room[m].sum() + HAND_LAMBDA))} for s, m in (("yes", left), ("no", ~left))]
        new = score + np.where(left, ends[0]["points"], ends[1]["points"])
        rounds.append({"tried": tried, "winner": win["fact"], "ends": ends, "rows": [
            {"chance": float(p[i]), "error": float(err[i]), "yes": bool(left[i]), "before": float(score[i]), "after": float(new[i]), "chance_after": float(1 / (1 + np.exp(-new[i])))}
            for i in range(len(y))]})
        score = new
    return {"facts": [{"id": f, "label": BY_NAME[f].label} for f in HAND_FACTS], "rate": HAND_RATE, "lambda": HAND_LAMBDA, "start": start,
            "rows": [{"segment_id": r.segment_id, "day": str(pd.Timestamp(r.as_of_date).date()), "label": int(r.label), "values": [round(float(r[f]), 2) for f in HAND_FACTS]}
                     for _, r in rows.iterrows()], "rounds": rounds}


def hand() -> dict:
    """Boosting on twelve rows with trees of one question, with every sum on show. A test compares it with LightGBM."""
    return _hand(str(model.active_run_id()))


def small(rate: float, leaves: int) -> dict:
    """Trains a small model now, on a sample, and forgets it. The scores after every tree show learning and overlearning."""
    cut = _cut()
    take = lambda where, n: db.query_df(f"""SELECT {', '.join(FEATURE_NAMES)}, label, sample_weight FROM {TS} WHERE {where}  -- the same rows every time
                                            ORDER BY md5(segment_id || day_idx::VARCHAR) LIMIT {n}""")  # noqa: E731
    learn, check = take(f"day_idx < {cut}", SMALL_LEARN), take(f"day_idx >= {cut}", SMALL_CHECK)
    yes, scores = int(learn.label.sum()), {}
    with _training:  # one at a time: the server has a tenth of a processor
        t0 = time.perf_counter()
        used = model.lgbm_params(int(db.get_state("active_seed", "42") or 42), (len(learn) - yes) / yes, FEATURE_NAMES) | {"learning_rate": rate, "num_leaves": leaves, "objective": "binary", "metric": "average_precision"}
        used.pop("n_estimators")
        data = lgb.Dataset(learn[FEATURE_NAMES], learn.label)
        sets = [lgb.Dataset(d[FEATURE_NAMES], d.label, weight=d.sample_weight, reference=data) for d in (learn, check)]
        booster = lgb.train(used, data, num_boost_round=SMALL_TREES, valid_sets=sets, valid_names=["learned", "held_back"], callbacks=[lgb.record_evaluation(scores)])
        ms = (time.perf_counter() - t0) * 1000
    lines = {k: [round(v, 4) for v in scores[k]["average_precision"]] for k in ("learned", "held_back")}
    return {"learned_rows": len(learn), "learned_yes": yes, "checked_rows": len(check), "checked_yes": int(check.label.sum()), "trees": booster.num_trees(), "ms": round(ms),
            "curve": [{"trees": i + 1, "learned": a, "held_back": b} for i, (a, b) in enumerate(zip(lines["learned"], lines["held_back"]))],
            "best": int(np.argmax(lines["held_back"])) + 1}


# ------------------------------------------------------------------ the held-back rows


@lru_cache(maxsize=1)
def _held(run_id: str) -> pd.DataFrame:
    """The held-back rows with both models' raw scores, and the probability from a calibrator that has not seen the row's days."""
    va = db.query_df(f"""SELECT segment_id, day_idx, as_of_date, storm_id, label, sample_weight, {', '.join(FEATURE_NAMES)} FROM {TS} WHERE day_idx >= ?
                         ORDER BY day_idx, segment_id""", [_cut()])
    art = model.load(run_id)
    out = va[["segment_id", "day_idx", "as_of_date", "storm_id", "label", "sample_weight", model.WIND]].copy()
    out["raw"] = art["champion"].predict(va[FEATURE_NAMES])
    out["logistic"] = art["challenger"]["model"].predict_proba(va[FEATURE_NAMES])[:, 1]
    out["p"] = model._unseen(out.raw.values, out.label.values, out.sample_weight.values, out.day_idx.values, out[model.WIND].values)
    return out


def held() -> pd.DataFrame:
    return _held(str(model.active_run_id()))


def calibration() -> dict:
    """Held-back rows in groups of similar raw score: what the trees said, and how often an outage really followed."""
    h, iso = held(), model.load()["iso"]
    groups = []
    for lo in np.arange(0, 1, 0.1):
        g = h[(h.raw >= lo) & ((h.raw < lo + 0.1) if lo < 0.85 else True)]
        if len(g):
            w = g.sample_weight
            groups.append({"from": round(float(lo), 1), "to": round(float(lo) + 0.1, 1), "rows": len(g), "yes": int(g.label.sum()), "counts_as": round(float(w.sum()), 1),
                           "said": round(float(np.average(g.raw, weights=w)), 4), "happened": round(float(np.average(g.label, weights=w)), 4),
                           "calibrated": round(float(np.average(g.p, weights=w)), 4)})
    grid = np.linspace(0, 1, 101)
    m = model.run_detail(str(model.active_run_id()))["champion_metrics"]
    return {"groups": groups, "curve": [{"raw": round(float(a), 2), "p": round(float(b), 4), "ordinary": round(float(c), 4)}
                                        for a, b, c in zip(grid, iso.predict(grid, np.full(101, 99.0)), iso.predict(grid, np.zeros(101)))],
            "blend": list(model.BLEND), "ordinary_below": model.ORDINARY, "day_types": m["by_day_type"],
            "steps": int(len(np.unique(iso.every_day.iso.y_thresholds_))), "brier": m["brier_score"], "brier_same_rows": m["brier_same_rows"], "brier_base": m["brier_always_base_rate"],
            "brier_raw": round(float(np.average((h.raw - h.label) ** 2, weights=h.sample_weight)), 4)}


def ranking() -> dict:
    """The 96 lines each model would send crews to on every held-back storm day, and which of them had an outage."""
    h, days = held(), []
    for _, g in h[h.storm_id.notna()].groupby("day_idx"):
        day = {"day": str(pd.Timestamp(g.as_of_date.iloc[0]).date()), "lines": len(g), "outages": int(g.label.sum())}
        for col in ("raw", "logistic"):
            top = g.nlargest(model.CAPACITY, col)
            day[col] = [int(v) for v in top.label]
            if col == "raw":
                day["first"] = [{"segment_id": s, "score": round(float(p), 3), "label": int(v)} for s, p, v in zip(top.segment_id[:8], top.raw[:8], top.label[:8])]
        days.append(day)
    return {"capacity": model.CAPACITY, "days": days}


def thresholds() -> dict:
    """What happens on the held-back days for each place to draw the line. Quiet rows count as the days they stand for."""
    h = held()
    w, yes, n_days = h.sample_weight.values, h.label.values == 1, h.day_idx.nunique()
    out = []
    for t in model.THRESHOLDS:
        f = h.p.values >= t
        hit, false, missed = float(w[f & yes].sum()), float(w[f & ~yes].sum()), float(w[~f & yes].sum())
        storm = h.storm_id.notna().values
        out.append({"at": t, "hit": round(hit), "false": round(false), "missed": round(missed), "precision": round(hit / (hit + false), 4), "recall": round(hit / (hit + missed), 4),
                    "storm_day": round(float(w[f & storm].sum()) / h.day_idx[storm].nunique(), 1), "quiet_day": round(float(w[f & ~storm].sum()) / h.day_idx[~storm].nunique(), 1)})
    return {"used": scoring.FLAG_THRESHOLD, "days": int(n_days), "capacity": model.CAPACITY, "points": out}


# ------------------------------------------------------------------ reasons and drift


def reasons(segment_id: str, day: str) -> dict | None:
    """Every fact's push on one line's score. The pushes and the starting value add up to the trees' total exactly."""
    frame, art = build_scoring_frame(day, [segment_id]), model.load()
    if frame.empty:
        return None
    X, ex = frame[FEATURE_NAMES].astype(float), art["explainer"]
    push = np.asarray(ex.shap_values(X)[1] if isinstance(ex.shap_values(X), list) else ex.shap_values(X))
    push = (push[:, :, 1] if push.ndim == 3 else push)[0]
    start = float(np.ravel(ex.expected_value)[-1])
    raw = art["champion"].predict(X)
    items = sorted(({"id": f, "label": BY_NAME[f].label, "value": round(float(X[f].iat[0]), 2), "push": round(float(v), 4)} for f, v in zip(FEATURE_NAMES, push)), key=lambda i: -abs(i["push"]))
    return {"segment_id": segment_id, "day": day, "start": round(start, 4), "facts": items, "sum": round(start + float(push.sum()), 4),
            "total": round(float(art["champion"].predict(X, raw_score=True)[0]), 4), "raw": round(float(raw[0]), 4), "probability": round(float(model.chance(art, X)[0]), 4)}


def shift(fact: str, day: str) -> dict:
    """How one fact is spread over today's lines compared with the training rows, and the drift score of the difference."""
    base = db.query_df(f"SELECT {fact} AS v, sample_weight AS w FROM {TS}")
    now = build_scoring_frame(day)[fact].astype(float).values
    edges = np.unique(np.quantile(base.v.astype(float), np.linspace(0, 1, 11)))
    if len(edges) < 2:
        edges = np.array([edges[0] - 1e-9, edges[0] + 1e-9])
    shown = edges.copy()
    edges[0], edges[-1] = -np.inf, np.inf
    b, c = np.histogram(base.v, edges, weights=base.w)[0], np.histogram(now, edges)[0]
    b, c = (np.clip(x / x.sum(), 1e-4, None) for x in (b, c))
    return {"fact": fact, "label": BY_NAME[fact].label, "day": day, "weather": BY_NAME[fact].group == "weather", "psi": round(drift.psi(base.v, now, base.w), 4),
            "watch": drift.PSI_AMBER, "act": drift.PSI_RED,
            "bins": [{"from": round(float(shown[i]), 2), "to": round(float(shown[i + 1]), 2), "then": round(float(b[i]), 4), "now": round(float(c[i]), 4),
                      "adds": round(float((c[i] - b[i]) * np.log(c[i] / b[i])), 4)} for i in range(len(b))]}
