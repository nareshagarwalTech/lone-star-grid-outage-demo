"""Classical ML: LightGBM champion, LogReg challenger, escalation model, no-weather
fallback, Leave-One-Storm-Out backtest, post-hoc isotonic calibration, TreeSHAP.

Calibration is standalone ``IsotonicRegression`` fit on validation scores, one table for every day and one
for ordinary days, so ``shap.TreeExplainer`` can run directly on the raw LightGBM booster.
"""
from __future__ import annotations

import json
import os
import pickle
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import lightgbm as lgb
import numpy as np
import pandas as pd
import shap
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from . import db

# One LightGBM thread by default. On the free Render plan (0.1 shared CPU) two OpenMP threads
# spin-wait against each other and a retrain that takes ~20 s on one core ran for 10+ minutes.
LGBM_THREADS = int(os.environ.get("LGBM_THREADS", "1"))
from .features import (ESCALATION_FEATURES, FEATURE_NAMES, FEATURE_VERSION, NO_WEATHER_FEATURES,
                       explain_text, BY_NAME)

CAPACITY = 96
THRESHOLDS = [round(x, 2) for x in np.arange(0.05, 0.601, 0.05)]
BANDS = [(0.45, "Critical"), (0.25, "High"), (0.12, "Medium"), (0.0, "Low")]


class SmoothIsotonic:
    """Post-hoc isotonic calibrator with plateaus collapsed to their midpoints.

    The ``IsotonicRegression`` fit is unchanged; prediction interpolates linearly
    between plateau midpoints so the mapping stays monotone but is strictly
    increasing, so a field finding never gets "stuck" on a flat calibration step.
    """

    def __init__(self, iso: IsotonicRegression):
        self.iso = iso
        xs, ys = np.asarray(iso.X_thresholds_, float), np.asarray(iso.y_thresholds_, float)
        px, py = [], []
        i = 0
        while i < len(ys):
            j = i
            while j + 1 < len(ys) and ys[j + 1] == ys[i]:
                j += 1
            px.append((xs[i] + xs[j]) / 2)
            py.append(ys[i])
            i = j + 1
        if px[0] > xs[0]:
            px.insert(0, xs[0]); py.insert(0, ys[0])
        if px[-1] < xs[-1]:
            px.append(xs[-1]); py.append(ys[-1])
        self.x_, self.y_ = np.array(px), np.array(py)

    def predict(self, raw: np.ndarray) -> np.ndarray:
        return np.interp(np.asarray(raw, float), self.x_, self.y_)


def calibrate(raw: np.ndarray, y: np.ndarray, w: np.ndarray | None = None) -> SmoothIsotonic:
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    iso.fit(raw, y, sample_weight=w)
    return SmoothIsotonic(iso)


# Forecast gust in mph. Below ORDINARY a day counts as ordinary when the second table is fitted. Between the two BLEND values
# the chance moves smoothly from one table to the other, so one more mph never makes it jump.
WIND = "forecast_max_wind_gust"
ORDINARY = 40.0
BLEND = (35.0, 45.0)


class DayCalibrator:
    """Two post-hoc isotonic tables: one fitted on every day, one on ordinary days only.

    Most outages in the validation rows happen in storms. A single table therefore reads the same raw score as too high a
    chance on an ordinary day: it expected about twice the outages that happened. The forecast wind for the line decides
    which table counts. The ordinary table may only lower a chance, so more wind can still never lower the risk.
    """

    def __init__(self, every_day: SmoothIsotonic, ordinary: SmoothIsotonic):
        self.every_day, self.ordinary = every_day, ordinary

    @staticmethod
    def storm_share(gust: np.ndarray) -> np.ndarray:
        """0: only the ordinary table counts. 1: only the table for every day, also when the wind is not known."""
        return np.clip((np.nan_to_num(np.asarray(gust, float), nan=BLEND[1]) - BLEND[0]) / (BLEND[1] - BLEND[0]), 0.0, 1.0)

    def predict(self, raw: np.ndarray, gust: np.ndarray) -> np.ndarray:
        k, every = self.storm_share(gust), self.every_day.predict(raw)
        return (1 - k) * np.minimum(self.ordinary.predict(raw), every) + k * every


def calibrate_by_day(raw: np.ndarray, y: np.ndarray, w: np.ndarray, gust: np.ndarray) -> DayCalibrator:
    every, calm = calibrate(raw, y, w), np.asarray(gust, float) < ORDINARY
    return DayCalibrator(every, calibrate(raw[calm], y[calm], w[calm]) if y[calm].sum() else every)


def chance(art: dict[str, Any], X: pd.DataFrame) -> np.ndarray:
    """The champion's probability for each row: the trees' raw score, then the calibrator."""
    return art["iso"].predict(art["champion"].predict(X), X[WIND].values)


def band_for(p: float) -> str:
    for cut, name in BANDS:
        if p >= cut:
            return name
    return "Low"


# Domain-informed monotone constraints keep field feedback directionally sane
# (e.g. worse condition can never lower risk) and make SHAP stories auditable.
MONOTONE_UP = {
    "momentaries_7d", "momentaries_30d", "momentaries_90d", "outages_12m", "asset_age_years", "condition_score",
    "canopy_density", "years_since_trim", "trim_overdue_years", "days_since_clean_patrol",
    "forecast_max_wind_gust", "forecast_rainfall_mm", "forecast_lightning_density", "ami_last_gasp_30d",
    "sensor_anomalies_30d",
}
MONOTONE_DOWN = {"lidar_min_clearance_ft", "pole_min_strength_pct"}


def monotone(cols: list[str]) -> list[int]:
    return [1 if c in MONOTONE_UP else -1 if c in MONOTONE_DOWN else 0 for c in cols]


def lgbm_params(seed: int, spw: float, cols: list[str] | None = None) -> dict[str, Any]:
    extra = {"monotone_constraints": monotone(cols), "monotone_constraints_method": "advanced"} if cols else {}
    return extra | dict(
        n_estimators=350, learning_rate=0.04, num_leaves=31, min_child_samples=40,
        subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0,
        scale_pos_weight=spw, random_state=seed, n_jobs=LGBM_THREADS, deterministic=True,
        force_row_wise=True, verbose=-1,
    )


def _fit_lgbm(X: pd.DataFrame, y: np.ndarray, seed: int) -> lgb.LGBMClassifier:
    pos = max(int(y.sum()), 1)
    spw = (len(y) - pos) / pos
    m = lgb.LGBMClassifier(**lgbm_params(seed, spw, list(X.columns)))
    m.fit(X, y)
    return m


def _precision_at_k_by_date(df: pd.DataFrame, score_col: str, k: int = CAPACITY) -> float | None:
    vals = []
    for _, g in df.groupby("day_idx"):
        if len(g) < 1000:  # only full-fleet dates (storm windows keep every segment)
            continue
        top = g.nlargest(k, score_col)
        vals.append(top.label.mean())
    return float(np.mean(vals)) if vals else None


def _calibration_bins(p: np.ndarray, y: np.ndarray, w: np.ndarray) -> list[dict]:
    edges = np.linspace(0, 1, 11)
    out = []
    for i in range(10):
        m = (p >= edges[i]) & (p < edges[i + 1] if i < 9 else p <= 1.0)
        if m.sum() == 0:
            out.append({"bin": i, "lo": edges[i], "hi": edges[i + 1], "mean_pred": None, "observed": None, "n": 0})
            continue
        out.append({
            "bin": i, "lo": round(edges[i], 2), "hi": round(edges[i + 1], 2),
            "mean_pred": float(np.average(p[m], weights=w[m])),
            "observed": float(np.average(y[m], weights=w[m])), "n": int(m.sum()),
        })
    return out


def _metrics(p: np.ndarray, y: np.ndarray, w: np.ndarray, frame: pd.DataFrame, thr: float = 0.25) -> dict:
    flagged = p >= thr
    tp = (flagged & (y == 1))
    rec = float((w * tp).sum() / max((w * (y == 1)).sum(), 1e-9))
    tmp = frame.assign(_s=p)
    return {
        "pr_auc": float(average_precision_score(y, p, sample_weight=w)),
        "roc_auc": float(roc_auc_score(y, p, sample_weight=w)),
        "precision_at_capacity": _precision_at_k_by_date(tmp, "_s"),
        "recall_at_threshold": rec,
        "threshold": thr,
        "brier_score": float(brier_score_loss(y, p, sample_weight=w)),
        "base_rate": float(np.average(y, weights=w)),
        "n_val": int(len(y)),
    }


CALIBRATION_BLOCKS = 5


def _unseen(raw: np.ndarray, y: np.ndarray, w: np.ndarray, days: np.ndarray, gust: np.ndarray | None = None,
            blocks: int = CALIBRATION_BLOCKS) -> np.ndarray:
    """Probabilities for each row from a calibrator that was not fitted on that row's dates.

    The validation dates are cut into consecutive blocks. Each block is calibrated by the other ones, so Brier, the
    reliability curve and the thresholds are not read from the rows that fitted the calibrator. Without `gust` there is one
    table for all days, as for the model that has no weather."""
    dates = np.unique(days)
    block = np.searchsorted(dates, days) * blocks // len(dates)
    p = np.empty(len(y))
    for b in np.unique(block):
        here = block == b
        if gust is None:
            p[here] = calibrate(raw[~here], y[~here], w[~here]).predict(raw[here])
        else:
            p[here] = calibrate_by_day(raw[~here], y[~here], w[~here], gust[~here]).predict(raw[here], gust[here])
    return p


def _by_day_type(va: pd.DataFrame, raw: dict[str, np.ndarray], chances: dict[str, np.ndarray]) -> list[dict]:
    """Storm and quiet days apart: the headline number is mostly about storms. `mean_chance` belongs next to `base_rate`:
    the average chance given, with each way to calibrate, and the share of lines that really had an outage."""
    storm = va.storm_id.notna().values
    out = []
    for name, m in (("Storm days", storm), ("Quiet days", ~storm)):
        y, w = va.label.values[m], va.sample_weight.values[m]
        if 0 < y.sum() < len(y):
            out.append({"name": name, "dates": int(va.day_idx[m].nunique()), "rows": int(m.sum()), "outages": int(y.sum()),
                        "base_rate": float(np.average(y, weights=w)),
                        "mean_chance": {k: float(np.average(p[m], weights=w)) for k, p in chances.items()},
                        "pr_auc": {k: float(average_precision_score(y, p[m], sample_weight=w)) for k, p in raw.items()}})
    return out


# A new model may be a little worse by chance. More than this and it is refused.
MAX_PR_AUC_DROP = 0.005
MAX_BRIER_RISE = 0.0005


def gate(new: dict[str, float], active: dict[str, float]) -> dict[str, Any]:
    """May this model replace the active one? Both must be measured on the same validation rows."""
    checks = [
        {"name": "PR-AUC", "new": new["pr_auc"], "active": active["pr_auc"], "limit": active["pr_auc"] - MAX_PR_AUC_DROP,
         "passed": new["pr_auc"] >= active["pr_auc"] - MAX_PR_AUC_DROP},
        {"name": "Brier score", "new": new["brier_score"], "active": active["brier_score"],
         "limit": active["brier_score"] + MAX_BRIER_RISE, "passed": new["brier_score"] <= active["brier_score"] + MAX_BRIER_RISE},
    ]
    return {"passed": all(c["passed"] for c in checks), "checks": checks}


def _threshold_curve(p: np.ndarray, y: np.ndarray, w: np.ndarray, customers: np.ndarray, n_dates: int) -> list[dict]:
    pts = []
    pos_w = (w * (y == 1)).sum()
    for t in THRESHOLDS:
        f = p >= t
        tpw = (w * (f & (y == 1))).sum()
        fw = (w * f).sum()
        pts.append({
            "threshold": t,
            "precision": float(tpw / fw) if fw > 0 else None,
            "recall": float(tpw / pos_w) if pos_w > 0 else 0.0,
            "flagged_per_day": float(fw / max(n_dates, 1)),
            "customers_protected_per_day": float((w * customers * (f & (y == 1))).sum() / max(n_dates, 1)),
        })
    return pts


def train(seed: int, progress: Callable[[str, int], None] | None = None, activate: bool = True) -> dict:
    """Train every model and store the run. With activate=False the run waits as a candidate, with its gate result."""
    step = progress or (lambda _msg, _pct: None)
    t0 = time.time()
    step("Loading Gold training set", 3)
    ts = db.query_df("SELECT * FROM gold.gold_training_set ORDER BY day_idx, segment_id")
    cust = db.query_df("SELECT segment_id, customers FROM silver.silver_segments")
    ts = ts.merge(cust, on="segment_id", how="left")
    dates = np.sort(ts.day_idx.unique())
    cut = dates[int(len(dates) * 0.8)]
    tr, va = ts[ts.day_idx < cut], ts[ts.day_idx >= cut]
    Xtr, ytr = tr[FEATURE_NAMES], tr.label.values
    Xva, yva, wva = va[FEATURE_NAMES], va.label.values, va.sample_weight.values

    step("Training champion LightGBM + isotonic calibration", 8)
    champ = _fit_lgbm(Xtr, ytr, seed)
    raw_va = champ.predict_proba(Xva)[:, 1]
    va_days, gust_va = va.day_idx.values, va[WIND].values
    iso = calibrate_by_day(raw_va, yva, wva, gust_va)
    cal_va = iso.predict(raw_va, gust_va)

    def measure(final: np.ndarray, raw: np.ndarray, gust: np.ndarray | None) -> dict:
        """PR-AUC and ROC-AUC from the raw scores, so they compare the models and not their calibrators. The lines picked for
        each day, from the final model. Anything that reads the probability itself, from dates its calibrator has not seen."""
        unseen = _metrics(_unseen(raw, yva, wva, va_days, gust), yva, wva, va)
        m = _metrics(final, yva, wva, va)
        ranked = _metrics(raw, yva, wva, va)
        return m | {"pr_auc": ranked["pr_auc"], "roc_auc": ranked["roc_auc"], "pr_auc_final": m["pr_auc"], "brier_same_rows": m["brier_score"], "brier_score": unseen["brier_score"],
                    "recall_at_threshold": unseen["recall_at_threshold"]}

    champ_metrics = measure(cal_va, raw_va, gust_va)
    champ_metrics["pr_auc_raw"] = float(average_precision_score(yva, raw_va, sample_weight=wva))
    champ_metrics["brier_always_base_rate"] = champ_metrics["base_rate"] * (1 - champ_metrics["base_rate"])
    per_date = va.groupby("day_idx").size()
    champ_metrics["capacity_dates"] = int((per_date >= 1000).sum())
    champ_metrics["val_dates"] = int(len(per_date))

    step("Training challenger (logistic regression)", 25)
    chall = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced", C=0.5))
    chall.fit(Xtr, ytr)
    raw_c = chall.predict_proba(Xva)[:, 1]
    iso_c = calibrate_by_day(raw_c, yva, wva, gust_va)
    chall_metrics = measure(iso_c.predict(raw_c, gust_va), raw_c, gust_va)
    unseen_va = _unseen(raw_va, yva, wva, va_days, gust_va)
    champ_metrics["by_day_type"] = _by_day_type(va, {"champion": raw_va, "challenger": raw_c},
                                                {"one_table": _unseen(raw_va, yva, wva, va_days), "in_use": unseen_va})

    # No-weather fallback (excludes forecast_* and soil_saturation)
    step("Training no-weather fallback model", 32)
    nw = _fit_lgbm(tr[NO_WEATHER_FEATURES], ytr, seed)
    raw_nw = nw.predict_proba(va[NO_WEATHER_FEATURES])[:, 1]
    iso_nw = calibrate(raw_nw, yva, wva)
    nw_metrics = measure(iso_nw.predict(raw_nw), raw_nw, None)

    # Leave-One-Storm-Out backtest
    loso = []
    storms = sorted(s for s in ts.storm_id.dropna().unique())
    for i, sid in enumerate(storms):
        step(f"Leave-One-Storm-Out backtest: holding out {sid} ({i + 1}/{len(storms)})", 45 + 30 * i // max(len(storms), 1))
        test = ts[ts.storm_id == sid]
        train_ = ts[ts.storm_id != sid]
        train_ = train_[~train_.day_idx.between(test.day_idx.min() - 3, test.day_idx.max() + 3)]
        m = _fit_lgbm(train_[FEATURE_NAMES], train_.label.values, seed)
        ps = m.predict_proba(test[FEATURE_NAMES])[:, 1]
        loso.append({
            "storm_id": sid, "n": int(len(test)), "positives": int(test.label.sum()),
            "pr_auc": float(average_precision_score(test.label, ps)),
            "roc_auc": float(roc_auc_score(test.label, ps)),
            "precision_at_capacity": _precision_at_k_by_date(test.assign(_s=ps), "_s"),
            "base_rate": float(test.label.mean()),
        })

    # Momentary escalation model (event level)
    step("Training momentary-escalation model", 76)
    esc = db.query_df("SELECT * FROM gold.gold_escalation_set ORDER BY day_idx")
    ecut = np.quantile(esc.day_idx, 0.8)
    etr, eva = esc[esc.day_idx < ecut], esc[esc.day_idx >= ecut]
    esc_m = _fit_lgbm(etr[ESCALATION_FEATURES], etr.label.values, seed)
    pe = esc_m.predict_proba(eva[ESCALATION_FEATURES])[:, 1]
    iso_e = calibrate(pe, eva.label.values)
    esc_metrics = {
        "pr_auc": float(average_precision_score(eva.label, pe)),
        "roc_auc": float(roc_auc_score(eva.label, pe)),
        "base_rate": float(eva.label.mean()), "n_events": int(len(esc)),
    }

    n_va_dates = va.day_idx.nunique()
    curve = _threshold_curve(unseen_va, yva, wva, va.customers.values.astype(float), n_va_dates)
    calib = _calibration_bins(unseen_va, yva, wva)
    gain = champ.booster_.feature_importance(importance_type="gain")
    importance = sorted(
        [{"feature": f, "label": BY_NAME[f].label, "gain": float(g)} for f, g in zip(FEATURE_NAMES, gain)],
        key=lambda r: -r["gain"])

    def on_these_rows(raw: np.ndarray) -> dict[str, float]:
        return {"pr_auc": float(average_precision_score(yva, raw, sample_weight=wva)),
                "brier_score": float(brier_score_loss(yva, _unseen(raw, yva, wva, va_days, gust_va), sample_weight=wva))}

    # The same check on a weaker model, so that a refusal can be seen without damaging the demo.
    champ_metrics["simpler_model_gate"] = gate(on_these_rows(raw_c), on_these_rows(raw_va))
    previous = active_run_id()
    if not activate and previous and artifacts_present(previous):
        step("Comparing with the active model", 80)
        champ_metrics["gate"] = gate(on_these_rows(raw_va), on_these_rows(load(previous)["champion"].predict(Xva))) | {
            "compared_with": previous, "rows": int(len(yva))}

    step("Saving artifacts to the model registry", 82)
    run_id = f"run-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}"
    adir = db.MODELS_DIR / run_id
    adir.mkdir(parents=True, exist_ok=True)
    champ.booster_.save_model(str(adir / "champion.txt"))
    nw.booster_.save_model(str(adir / "no_weather.txt"))
    esc_m.booster_.save_model(str(adir / "escalation.txt"))
    for name, obj in {"iso.pkl": iso, "iso_no_weather.pkl": iso_nw, "iso_escalation.pkl": iso_e,
                      "challenger.pkl": {"model": chall, "iso": iso_c}}.items():
        with open(adir / name, "wb") as fh:
            pickle.dump(obj, fh)
    secs = round(time.time() - t0, 2)
    params = lgbm_params(seed, round((len(ytr) - ytr.sum()) / max(ytr.sum(), 1), 3), FEATURE_NAMES)
    rec = {
        "run_id": run_id, "created_at": datetime.now(timezone.utc).replace(tzinfo=None), "seed": seed,
        "date_start": str(pd.Timestamp(ts.as_of_date.min()).date()),
        "date_end": str(pd.Timestamp(ts.as_of_date.max()).date()),
        "feature_version": FEATURE_VERSION, "hyperparams": json.dumps(params),
        "champion_metrics": json.dumps(champ_metrics), "challenger_metrics": json.dumps(chall_metrics),
        "escalation_metrics": json.dumps(esc_metrics), "no_weather_metrics": json.dumps(nw_metrics),
        "loso": json.dumps(loso), "calibration_bins": json.dumps(calib), "threshold_curve": json.dumps(curve),
        "feature_importance": json.dumps(importance),
        "artifact_paths": json.dumps({k: str(adir / k) for k in [
            "champion.txt", "no_weather.txt", "escalation.txt", "iso.pkl", "iso_no_weather.pkl",
            "iso_escalation.pkl", "challenger.pkl"]}),
        "train_seconds": secs, "n_rows": int(len(ts)), "is_active": False,
    }
    with db.locked() as c:
        c.execute(f"INSERT INTO meta.model_runs VALUES ({', '.join(['?'] * len(rec))})", list(rec.values()))
    if activate:
        make_active(run_id)
    return {"run_id": run_id, "active": activate, "gate": champ_metrics.get("gate"), "train_seconds": secs, "n_rows": int(len(ts)),
            "champion": champ_metrics, "challenger": chall_metrics, "loso": loso}


# --------------------------------------------------------------------------- loading / inference
_ARTIFACT_CACHE: dict[str, dict[str, Any]] = {}


def active_run_id() -> str | None:
    return db.get_state("active_model_version")


def make_active(run_id: str) -> None:
    """Point the app at this run. The caller scores the segments again."""
    with db.locked() as c:
        c.execute("UPDATE meta.model_runs SET is_active = (run_id = ?)", [run_id])
        db.set_state("active_model_version", run_id)
    _ARTIFACT_CACHE.clear()


def why_not_active(run_id: str) -> str | None:
    """Why this run may not be made active, or None when it may."""
    rows = db.query_rows("SELECT champion_metrics FROM meta.model_runs WHERE run_id=?", [run_id])
    if not rows:
        return "There is no such run."
    if run_id == active_run_id():
        return "This model is already active."
    if not artifacts_present(run_id):
        return "The files of this model are gone, so it can't be used."
    result = json.loads(rows[0]["champion_metrics"]).get("gate")
    if result and not result["passed"]:
        return "This model did worse than the active one when it was trained, so it can't be made active."
    return None


def has_current_metrics() -> bool:
    """False for a model trained before ordinary days had their own calibration table."""
    raw = db.scalar("SELECT champion_metrics FROM meta.model_runs WHERE run_id = ?", [active_run_id()])
    return "pr_auc_final" in (json.loads(raw) if raw else {})


def artifacts_present(run_id: str | None = None) -> bool:
    run_id = run_id or active_run_id()
    return bool(run_id) and (db.MODELS_DIR / run_id / "champion.txt").exists()


def load(run_id: str | None = None) -> dict[str, Any]:
    run_id = run_id or active_run_id()
    if not run_id:
        raise RuntimeError("No trained model available")
    if run_id in _ARTIFACT_CACHE:
        return _ARTIFACT_CACHE[run_id]
    adir = db.MODELS_DIR / run_id

    def pk(n: str) -> Any:
        with open(adir / n, "rb") as fh:
            return pickle.load(fh)

    champ = lgb.Booster(model_file=str(adir / "champion.txt"))
    a = {
        "run_id": run_id,
        "champion": champ,
        "iso": pk("iso.pkl"),
        "no_weather": lgb.Booster(model_file=str(adir / "no_weather.txt")),
        "iso_no_weather": pk("iso_no_weather.pkl"),
        "escalation": lgb.Booster(model_file=str(adir / "escalation.txt")),
        "iso_escalation": pk("iso_escalation.pkl"),
        "challenger": pk("challenger.pkl"),
        "explainer": shap.TreeExplainer(champ),
    }
    nwb = a["no_weather"]
    a["explainer_no_weather"] = shap.TreeExplainer(nwb)
    _ARTIFACT_CACHE.clear()
    _ARTIFACT_CACHE[run_id] = a
    return a


def explain_rows(explainer: shap.TreeExplainer, X: pd.DataFrame, top_n: int = 8) -> list[list[dict]]:
    sv = explainer.shap_values(X)
    if isinstance(sv, list):  # older shap returns [neg, pos]
        sv = sv[1]
    sv = np.asarray(sv)
    if sv.ndim == 3:
        sv = sv[:, :, 1]
    cols = list(X.columns)
    out = []
    for r in range(len(X)):
        order = np.argsort(-np.abs(sv[r]))[:top_n]
        out.append([
            {"feature": cols[j], "label": BY_NAME[cols[j]].label, "value": float(X.iat[r, j]),
             "contribution": float(sv[r, j]), "text": explain_text(cols[j], float(X.iat[r, j]))}
            for j in order
        ])
    return out


def run_rows(limit: int = 20) -> list[dict]:
    rows = db.query_rows(
        """SELECT run_id, created_at, seed, feature_version, train_seconds, n_rows, is_active,
                  champion_metrics, challenger_metrics FROM meta.model_runs ORDER BY created_at DESC LIMIT ?""",
        [limit])
    for r in rows:
        r["champion_metrics"] = json.loads(r["champion_metrics"])
        r["challenger_metrics"] = json.loads(r["challenger_metrics"])
    return rows


def run_detail(run_id: str) -> dict | None:
    rows = db.query_rows("SELECT * FROM meta.model_runs WHERE run_id=?", [run_id])
    if not rows:
        return None
    r = rows[0]
    for k in ["hyperparams", "champion_metrics", "challenger_metrics", "escalation_metrics", "no_weather_metrics",
              "loso", "calibration_bins", "threshold_curve", "feature_importance", "artifact_paths"]:
        r[k] = json.loads(r[k]) if r.get(k) else None
    return r


__all__ = ["train", "load", "band_for", "explain_rows", "Path"]
