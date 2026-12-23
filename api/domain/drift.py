"""P1 drift monitoring and failure-mode toggles.

Drift compares the *current scoring population* (the active mode's Gold scoring
frame) with the *training baseline* (gold_training_set, re-weighted by its
sample weights so quiet-day subsampling does not bias the baseline).

One scoring day holds one forecast per zone, so its weather inputs always look
different from two years of weather, on every normal day and against the same
season too. They are marked "expected" and never drive the advice. Retraining
is advised only when the *scores* move on a normal day: inputs that move while
the scores do not are something to watch, not a reason to retrain.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
from scipy.stats import ks_2samp

from domain import audit, db, model, scoring
from domain.features import FEATURE_NAMES, FEATURES

_FEAT = {f.name: f for f in FEATURES}

PSI_AMBER = 0.1
PSI_RED = 0.2
KS_SAMPLE = 6000
SCORE_BINS = [0.0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 1.0000001]
GIS_DETACH_N = 40
GIS_SEED = 4040


def _status(psi: float) -> str:
    return "red" if psi > PSI_RED else "amber" if psi > PSI_AMBER else "green"


def psi(base: np.ndarray, cur: np.ndarray, base_w: np.ndarray | None = None, bins: int = 10) -> float:
    """Population Stability Index with baseline-quantile bins (weighted baseline)."""
    base = np.asarray(base, float)
    cur = np.asarray(cur, float)
    edges = np.unique(np.quantile(base, np.linspace(0, 1, bins + 1)))
    if len(edges) < 2:
        edges = np.array([base.min() - 1e-9, base.max() + 1e-9])
    edges[0], edges[-1] = -np.inf, np.inf
    b, _ = np.histogram(base, edges, weights=base_w)
    c, _ = np.histogram(cur, edges)
    eps = 1e-4
    bp = np.clip(b / max(b.sum(), 1e-12), eps, None)
    cp = np.clip(c / max(c.sum(), 1e-12), eps, None)
    return float(np.sum((cp - bp) * np.log(cp / bp)))


def _baseline() -> pd.DataFrame:
    return db.query_df(f"SELECT {', '.join(FEATURE_NAMES)}, sample_weight FROM gold.gold_training_set")


def _weighted_sample(df: pd.DataFrame, n: int) -> pd.DataFrame:
    w = df.sample_weight.values / df.sample_weight.sum()
    idx = np.random.default_rng(42).choice(len(df), size=min(n, len(df)), replace=True, p=w)
    return df.iloc[idx]


def _storm_of(mode: str) -> str:
    return mode.split(":", 1)[1] if mode.startswith("storm:") else "normal"


def report() -> dict:
    mode = db.get_state("mode", "normal") or "normal"
    storm_id = _storm_of(mode)
    base = _baseline()
    cur = scoring.build_scoring_frame(storm_id)
    sample = _weighted_sample(base, KS_SAMPLE)
    feats = []
    for f in FEATURE_NAMES:
        b, c = base[f].astype(float).values, cur[f].astype(float).values
        p = psi(b, c, base.sample_weight.values)
        of_the_day = _FEAT[f].group == "weather"
        ks = ks_2samp(sample[f].astype(float).values, c)
        feats.append({
            "feature": f, "label": _FEAT[f].label, "group": _FEAT[f].group,
            "psi": round(p, 4), "ks_stat": round(float(ks.statistic), 4), "ks_pvalue": float(ks.pvalue),
            "baseline_mean": round(float(np.average(b, weights=base.sample_weight.values)), 3),
            "current_mean": round(float(c.mean()), 3), "of_the_day": of_the_day,
            "status": "expected" if of_the_day and p > PSI_AMBER else _status(p),
        })
    feats.sort(key=lambda r: -r["psi"])

    # Score distribution: champion on the weighted baseline sample vs. current Gold scores.
    art = model.load()
    base_scores = art["iso"].predict(art["champion"].predict(sample[FEATURE_NAMES].astype(float)))
    cur_scores = db.query_df(
        "SELECT calibrated_prob FROM gold.gold_scores WHERE mode=? AND calibrated_prob IS NOT NULL", [mode]
    ).calibrated_prob.values
    if len(cur_scores) == 0:
        cur_scores = art["iso"].predict(art["champion"].predict(cur[FEATURE_NAMES].astype(float)))
    bh, _ = np.histogram(base_scores, SCORE_BINS)
    ch, _ = np.histogram(cur_scores, SCORE_BINS)
    hist = [{
        "bin": f"{int(SCORE_BINS[i] * 100)}–{min(100, int(round(SCORE_BINS[i + 1] * 100)))}%",
        "baseline": round(float(bh[i] / max(bh.sum(), 1)), 4),
        "current": round(float(ch[i] / max(ch.sum(), 1)), 4),
    } for i in range(len(bh))]
    score_psi = psi(base_scores, cur_scores)

    red = [r["feature"] for r in feats if r["status"] == "red"]
    weather_off = db.get_state("weather_degraded", "false") == "true"
    if score_psi <= PSI_RED:
        advice = "stable"
    elif mode != "normal":
        advice = "expected_storm"
    elif weather_off:
        advice = "expected_fallback"
    else:
        advice = "retrain"
    run = db.query_rows(
        """SELECT run_id, created_at, champion_metrics, challenger_metrics FROM meta.model_runs
           ORDER BY created_at DESC LIMIT 1""")
    champ = chall = {}
    if run:
        champ = json.loads(run[0]["champion_metrics"])
        chall = json.loads(run[0]["challenger_metrics"])
    return {
        "mode": mode,
        "baseline": {"rows": int(len(base)), "effective_rows": int(round(base.sample_weight.sum())),
                     "source": "gold_training_set (sample-weighted)"},
        "current": {"rows": int(len(cur)), "source": f"Gold scoring frame · {mode}"},
        "thresholds": {"amber": PSI_AMBER, "red": PSI_RED},
        "features": feats,
        "score_shift": {"psi": round(score_psi, 4), "status": _status(score_psi), "histogram": hist,
                        "baseline_mean": round(float(base_scores.mean()), 4),
                        "current_mean": round(float(np.mean(cur_scores)), 4)},
        "retraining_recommended": advice == "retrain",
        "advice": advice,
        "retraining_drivers": red,
        "model_version": art["run_id"],
        "champion": champ, "challenger": chall,
        "weather_degraded": weather_off,
        "gis_corrupted": db.get_state("gis_corrupted", "false") == "true",
        "detached_segments": int(db.scalar(
            "SELECT COUNT(*) FROM gold.gold_segment_features WHERE NOT connectivity_ok") or 0),
    }


def _rescore_all() -> dict:
    modes = [r["mode"] for r in db.query_rows("SELECT DISTINCT mode FROM gold.gold_scores")]
    active = db.get_state("mode", "normal") or "normal"
    for m in sorted(set(modes) | {"normal"}, key=lambda m: m == active):  # active last
        scoring.score(_storm_of(m))
    db.set_state("mode", active)
    return scoring.summary(active)


def set_weather_degraded(degraded: bool) -> dict:
    db.set_state("weather_degraded", "true" if degraded else "false")
    summ = _rescore_all()
    audit.write("FAILURE_TOGGLE",
                "Weather feed " + ("KILLED: scoring on no-weather fallback model" if degraded else "restored: champion model"),
                {"degraded": degraded, "model": "segment_risk_no_weather" if degraded else "champion"})
    return {"weather_degraded": degraded, "summary": summ}


def detached_segment_ids() -> list[str]:
    ids = db.query_df("SELECT segment_id FROM gold.gold_segment_features ORDER BY segment_id").segment_id.tolist()
    rng = np.random.default_rng(GIS_SEED)
    return sorted(rng.choice(ids, size=GIS_DETACH_N, replace=False).tolist())


def set_gis_corrupted(corrupted: bool) -> dict:
    with db.locked() as c:
        c.execute("UPDATE gold.gold_segment_features SET connectivity_ok = TRUE")
        if corrupted:
            ids = detached_segment_ids()
            c.execute("UPDATE gold.gold_segment_features SET connectivity_ok = FALSE WHERE segment_id IN (SELECT UNNEST(?))",
                      [ids])
    db.set_state("gis_corrupted", "true" if corrupted else "false")
    summ = _rescore_all()
    audit.write("FAILURE_TOGGLE",
                f"GIS connectivity corrupted: {GIS_DETACH_N} segments UNSCORED" if corrupted else "GIS connectivity restored and rescored",
                {"corrupted": corrupted, "detached_segments": detached_segment_ids() if corrupted else []})
    return {"gis_corrupted": corrupted, "detached_segments": GIS_DETACH_N if corrupted else 0, "summary": summ}
