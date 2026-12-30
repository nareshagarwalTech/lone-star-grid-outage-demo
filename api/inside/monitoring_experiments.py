"""Replays the app's daily drift check on past days and plants two faults in copies of the data, for the Drift and
monitoring layer of /inside.

Run by hand from api/ after the training table or the model changes: python -m inside.monitoring_experiments
It takes about two minutes on a laptop, which is far too much for the demo server, so the page shows these saved results
and says so. Nothing here touches the active model, its files or the app's tables: a planted fault lives in memory only.
"""
from __future__ import annotations

import copy
import json
import logging
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import ks_2samp
from sklearn.metrics import average_precision_score

from domain import db, drift, hub, model, scoring
from domain.features import BY_NAME, FEATURE_NAMES
from domain.generators import N_DAYS, START_DATE

from .training_experiments import fit, split, table

OUT = Path(__file__).with_name("monitoring_experiments.json")
CAPACITY = model.CAPACITY
LAST = N_DAYS - 3  # the first day whose 72 hours are not over when the data ends
FAULT_DAY = 655  # both planted faults start here: the replayed storm is over, and ten weeks are left
REPAIR_DAY = FAULT_DAY + 35  # the day a new model is trained on the changed world
CABLE_CHANCE = 0.006  # extra chance per day that an underground line fails
KMH = 1.609  # the same wind, sent in km/h
CALM = [f for f in FEATURE_NAMES if BY_NAME[f].group != "weather"]


def day(t: int) -> str:
    return str((pd.Timestamp(START_DATE) + pd.Timedelta(days=t)).date())


def r4(v: float) -> float:
    return round(float(v), 4)


def frame(h: hub.HistoryMatrices, t: int) -> pd.DataFrame:
    """What the app would have known about every line on the morning of day t."""
    return pd.concat([h.static_features(t), h.historical_forecast(t)], axis=1)


def is_storm(h: hub.HistoryMatrices, t: int) -> bool:
    return any(isinstance(s, str) and s for s in h.storm[t:t + 3].ravel())


def with_bad_cable(h: hub.HistoryMatrices, seed: int) -> hub.HistoryMatrices:
    """The same history, but from FAULT_DAY underground lines fail more often. The facts built from past outages follow."""
    new = copy.copy(h)
    extra = np.random.default_rng(seed + 1).random(h.out.shape) < CABLE_CHANCE
    extra[h.seg.is_overhead.values == 1] = False
    extra[:, :FAULT_DAY] = False
    new.out = h.out + extra
    n = len(h.ids)
    new.cs_out = np.concatenate([np.zeros((n, 1)), np.cumsum(new.out, axis=1)], axis=1)
    marks = np.where(new.out > 0, np.arange(N_DAYS)[None, :], -10_000)
    new.last_out_before = np.concatenate([np.full((n, 1), -10_000), np.maximum.accumulate(marks, axis=1)], axis=1)
    return new


def replay(h, cable, base: pd.DataFrame, art: dict, first: int) -> list[dict]:
    """The app's daily check on every day after the learned ones, in three worlds: as it was, wind in km/h, bad cable."""
    chance = lambda f: model.chance(art, f[FEATURE_NAMES].astype(float))  # noqa: E731
    sample = drift._weighted_sample(base, drift.KS_SAMPLE)
    then, w, under = chance(sample), base.sample_weight.values, h.seg.is_overhead.values == 0
    wind = db.query_df("SELECT obs_date, zone, obs_wind_gust_mph FROM silver.silver_weather_daily").pivot(index="obs_date", columns="zone", values="obs_wind_gust_mph").sort_index().values
    out = []
    for t in range(first, LAST):
        f, y = frame(h, t), h.label_72h(t)
        p = chance(f)
        one = art["iso"].every_day.predict(art["champion"].predict(f[FEATURE_NAMES].astype(float)))  # one table for all days, as before
        psi = {c: drift.psi(base[c].values, f[c].values, w) for c in FEATURE_NAMES}
        row = {
            "day": day(t), "storm": is_storm(h, t), "score": r4(drift.psi(then, p)),
            "facts": sum(psi[c] > drift.PSI_RED for c in FEATURE_NAMES), "calm_facts": sum(psi[c] > drift.PSI_RED for c in CALM),
            "ks": sum(ks_2samp(sample[c].astype(float).values, f[c].astype(float).values).pvalue < 0.05 for c in CALM),
            "wind": round(float(h.wx["fcst_72h_max_gust_mph"][t].mean() / wind[t:t + 3].max(axis=0).mean()), 3),  # forecast against measured
            "expected": round(float(p.sum()), 1), "expected_one_table": round(float(one.sum()), 1), "real": int(y.sum()), "flagged": int((p >= scoring.FLAG_THRESHOLD).sum()), "hits": int(y[np.argsort(-p, kind="stable")[:CAPACITY]].sum()),
            "expected_under": round(float(p[under].sum()), 1), "real_under": int(y[under].sum()),
        }
        if t >= FAULT_DAY:
            g = frame(cable, t)
            q, z = chance(g), cable.label_72h(t)
            k = chance(f.assign(forecast_max_wind_gust=f.forecast_max_wind_gust * KMH))
            row |= {"km_wind": round(row["wind"] * KMH, 3), "km_score": r4(drift.psi(then, k)), "km_expected": round(float(k.sum()), 1), "km_flagged": int((k >= scoring.FLAG_THRESHOLD).sum()),
                    "cable_score": r4(drift.psi(then, q)), "cable_flagged": int((q >= scoring.FLAG_THRESHOLD).sum()), "cable_real": int(z.sum()), "cable_expected": round(float(q.sum()), 1),
                    "cable_expected_under": round(float(q[under].sum()), 1), "cable_real_under": int(z[under].sum()),
                    "cable_calm_facts": sum(drift.psi(base[c].values, g[c].values, w) > drift.PSI_RED for c in CALM)}
        out.append(row)
    return out


def chance_alone(base: pd.DataFrame, seed: int) -> list[dict]:
    """Drift scores when nothing has changed: samples of the training rows compared with the training rows."""
    rng, w = np.random.default_rng(seed), base.sample_weight.values
    out = []
    for n in (150, 1200, 5000):
        got = []
        for _ in range(20):
            s = base.iloc[rng.choice(len(base), n, p=w / w.sum())]
            got += [drift.psi(base[c].values, s[c].values, w) for c in CALM]
        out.append({"lines": n, "middle": r4(np.median(got)), "high": r4(np.quantile(got, 0.95)), "largest": r4(max(got))})
    return out


def yardsticks(h, base: pd.DataFrame) -> dict:
    """The same day against other choices of "then". The record starts on START_DATE, so early rows know less than a year."""
    today = db.query_df("SELECT * FROM gold.gold_segment_features")
    parts = {"all": base, "short": base[base.day_idx < 365], "full": base[base.day_idx >= 365]}
    facts = [{"id": c, "label": BY_NAME[c].label, **{k: r4(drift.psi(b[c].values, today[c].values, b.sample_weight.values)) for k, b in parts.items()}} for c in CALM]
    mean = lambda b, c: round(float(np.average(b[c], weights=b.sample_weight)), 3)  # noqa: E731
    months = []
    for c, col in (("forecast_max_wind_gust", "fcst_72h_max_gust_mph"), ("forecast_lightning_density", "fcst_72h_lightning_density")):
        for m in (8, 11):
            t = [i for i in range(N_DAYS) if (d := pd.Timestamp(day(i))).month == m and not is_storm(h, i)]
            now, before = [i for i in t if i >= 365], [i for i in t if i < 365]
            a, b = h.wx[col][now].ravel(), h.wx[col][before].ravel()
            months.append({"id": c, "label": BY_NAME[c].label, "month": m, "all_year": r4(drift.psi(base[c].values, a, base.sample_weight.values)),
                           "same_month": r4(drift.psi(b, a)), "values": len(a)})
    c = "feeder_outage_rate_12m"
    return {"facts": sorted(facts, key=lambda x: -x["all"]), "months": months, "feeders": int(today.feeder_id.nunique()), "record_starts": str(START_DATE),
            "feeder_rate": {"short": mean(parts["short"], c), "full": mean(parts["full"], c), "now": round(float(today[c].mean()), 3)}}


def waiting(h, art: dict) -> dict:
    """How the answers for one storm morning came in, and how late outage reports arrive in general."""
    t = max(range(606, LAST), key=lambda i: h.label_72h(i).sum())
    p = model.chance(art, frame(h, t)[FEATURE_NAMES].astype(float))
    o = db.query_df("SELECT segment_id, start_ts, ingested_at FROM silver.silver_outages")
    start = pd.Timestamp(day(t))
    mine = o[(o.start_ts >= start) & (o.start_ts < start + pd.Timedelta(days=3))]
    known = [{"hours": x, "lines": int(mine[mine.ingested_at < start + pd.Timedelta(hours=x)].segment_id.nunique())} for x in (0, 12, 24, 36, 48, 60, 72, 96)]
    lag = (o.ingested_at - o.start_ts).dt.total_seconds() / 3600
    return {"day": day(t), "expected": round(float(p.sum()), 1), "real": int(h.label_72h(t).sum()), "known": known,
            "reports": len(o), "middle_hours": round(float(lag.median()), 1), "over_3_days": int((lag > 72).sum()), "longest_days": round(float(lag.max() / 24), 1)}


def cross_fitted(rows: pd.DataFrame, seed: int):
    """Trees on all rows, and a calibrator from scores each row got while its own days were left out."""
    days = np.sort(rows.day_idx.unique())
    block, raw = np.searchsorted(days, rows.day_idx) * 5 // len(days), np.empty(len(rows))
    for b in range(5):
        raw[block == b] = fit(rows[block != b], FEATURE_NAMES, seed).predict_proba(rows[block == b][FEATURE_NAMES])[:, 1]
    return fit(rows, FEATURE_NAMES, seed).booster_, model.calibrate_by_day(raw, rows.label.values, rows.sample_weight.values, rows[model.WIND].values)


def repair(h, cable, art: dict, seed: int) -> dict:
    """Five weeks after the cable went bad: which new model would have helped on the days that followed?"""
    ts = hub.build_training_set(cable, seed)
    known = ts[ts.day_idx <= REPAIR_DAY - 3]
    recent = known[known.day_idx >= FAULT_DAY]
    older, newer = split(known)
    app = fit(older, FEATURE_NAMES, seed).booster_
    app_iso = model.calibrate_by_day(app.predict(newer[FEATURE_NAMES]), newer.label.values, newer.sample_weight.values, newer[model.WIND].values)
    old_iso = model.calibrate_by_day(art["champion"].predict(newer[FEATURE_NAMES]), newer.label.values, newer.sample_weight.values, newer[model.WIND].values)
    models = {"keep": (art["champion"], art["iso"]), "recalibrate": (art["champion"], old_iso), "app_way": (app, app_iso), "all_days": cross_fitted(known, seed),
              "recent": cross_fitted(recent, seed)}
    test = pd.concat([frame(cable, t).assign(y=cable.label_72h(t), t=t) for t in range(REPAIR_DAY, LAST)], ignore_index=True)
    storm = [frame(h, t).assign(y=h.label_72h(t)) for t in range(FAULT_DAY) if t > older.day_idx.max() and is_storm(h, t)]
    under, days = test.is_overhead == 0, test.t.nunique()
    # Only these two have not learned from the last storm, so only they can be tested on it.
    storm_hits = lambda name, b: round(float(np.mean([f.assign(s=b.predict(f[FEATURE_NAMES].astype(float))).nlargest(CAPACITY, "s").y.sum() for f in storm])), 1) if name in ("keep", "recent") else None  # noqa: E731
    out = []
    for name, (trees, iso) in models.items():
        raw = trees.predict(test[FEATURE_NAMES].astype(float))
        p = iso.predict(raw, test[model.WIND].values)
        out.append({"id": name, "expected": round(float(p.sum()) / days, 1), "expected_under": round(float(p[under].sum()) / days, 1), "pr_auc": r4(average_precision_score(test.y, raw)),
                    "hits": round(float(np.mean([g.nlargest(CAPACITY, "s").y.sum() for _, g in test.assign(s=raw).groupby("t")])), 1),
                    "storm_hits": storm_hits(name, trees)})
    w, days_new = newer.sample_weight.values, newer.day_idx.values
    measured = lambda b: (lambda raw: {"pr_auc": float(average_precision_score(newer.label, raw, sample_weight=w)),  # noqa: E731
                                       "brier_score": float(np.average((model._unseen(raw, newer.label.values, w, days_new, newer[model.WIND].values) - newer.label) ** 2, weights=w))})(b.predict(newer[FEATURE_NAMES]))
    return {"from": day(REPAIR_DAY), "days": days, "real": round(float(test.y.sum()) / days, 1), "real_under": round(float(test.y[under].sum()) / days, 1), "models": out, "known_rows": len(known), "recent_rows": len(recent),
            "trees_learned_until": day(int(older.day_idx.max())), "fault_from": day(FAULT_DAY), "gate": model.gate(measured(app), measured(art["champion"]))}


def ages(h, ts: pd.DataFrame, first: int, seed: int) -> list[dict]:
    """Models that stopped learning earlier, all tested on the same later days. Only their age and the number of rows differ."""
    test = pd.concat([frame(h, t).assign(y=h.label_72h(t), storm=is_storm(h, t)) for t in range(first, LAST)], ignore_index=True)
    out = []
    for stop in (300, 400, 500, first):
        rows = ts[ts.day_idx < stop - 3] if stop != first else ts[ts.day_idx < first]
        raw = fit(rows, FEATURE_NAMES, seed).predict_proba(test[FEATURE_NAMES])[:, 1]
        out.append({"learned_until": day(int(rows.day_idx.max())), "rows": len(rows), "all": r4(average_precision_score(test.y, raw)),
                    "quiet": r4(average_precision_score(test.y[~test.storm], raw[~test.storm])), "storm": r4(average_precision_score(test.y[test.storm], raw[test.storm]))})
    return out


def main() -> None:
    logging.disable(logging.WARNING)
    seed, ts, art = int(db.get_state("active_seed", "42") or 42), table(), model.load()
    h = hub.HistoryMatrices()
    first = int(split(ts)[1].day_idx.min())
    cable = with_bad_cable(h, seed)
    out = {"recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "seed": seed, "rows": len(ts), "yes": int(ts.label.sum()),
           "lines": len(h.ids), "underground": int((h.seg.is_overhead.values == 0).sum()), "fault_day": day(FAULT_DAY), "cable_chance": CABLE_CHANCE,
           "chance": chance_alone(ts, seed), "yardsticks": yardsticks(h, ts), "waiting": waiting(h, art), "ages": ages(h, ts, first, seed),
           "repair": repair(h, cable, art, seed), "days": replay(h, cable, ts, art, first)}
    plain = lambda v: v.item()  # noqa: E731  -- numpy's numbers as Python's
    head = json.dumps({k: v for k, v in out.items() if k != "days"}, indent=1, default=plain)
    OUT.write_text(head[:-2] + ',\n "days": [\n  ' + ",\n  ".join(json.dumps(d, default=plain) for d in out["days"]) + "\n ]\n}\n")


if __name__ == "__main__":
    main()
