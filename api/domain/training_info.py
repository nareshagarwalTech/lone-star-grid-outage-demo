"""Live facts for the 'How we train the model' explainer, read from the active run."""
from __future__ import annotations

import numpy as np
import pandas as pd

from domain import db, model
from domain.features import FEATURES, FEATURE_VERSION, FORECAST_COLUMNS
from domain.hub import QUIET_SAMPLE_RATE


def overview() -> dict:
    run_id = model.active_run_id()
    run = model.run_detail(run_id) if run_id else None
    ts = db.query_df("SELECT day_idx, as_of_date, storm_id, label, sample_weight FROM gold.gold_training_set")
    dates = np.sort(ts.day_idx.unique())
    cut = dates[int(len(dates) * 0.8)]
    tr, va = ts[ts.day_idx < cut], ts[ts.day_idx >= cut]
    cut_date = pd.Timestamp(ts[ts.day_idx == cut].as_of_date.iloc[0]).date()
    groups: dict[str, list[str]] = {}
    for f in FEATURES:
        groups.setdefault(f.group, []).append(f.label)
    mono = model.monotone([f.name for f in FEATURES])
    return {
        "run_id": run_id, "feature_version": FEATURE_VERSION,
        "train_seconds": run.get("train_seconds") if run else None,
        "data": {
            "rows": int(len(ts)), "positives": int(ts.label.sum()), "base_rate": float(ts.label.mean()),
            "population_rate": float((ts.label * ts.sample_weight).sum() / ts.sample_weight.sum()),
            "storm_rows": int(ts.storm_id.notna().sum()), "quiet_sample_rate": QUIET_SAMPLE_RATE,
            "date_start": str(pd.Timestamp(ts.as_of_date.min()).date()),
            "date_end": str(pd.Timestamp(ts.as_of_date.max()).date()),
            "cut_date": str(cut_date),
            "train_rows": int(len(tr)), "train_positives": int(tr.label.sum()),
            "val_rows": int(len(va)), "val_positives": int(va.label.sum()),
        },
        "features": {"total": len(FEATURES), "groups": groups, "forecast_only": FORECAST_COLUMNS,
                     "monotone_up": [f.label for f, m in zip(FEATURES, mono) if m == 1],
                     "monotone_down": [f.label for f, m in zip(FEATURES, mono) if m == -1]},
        "hyperparams": run["hyperparams"] if run else None,
        "champion": run["champion_metrics"] if run else None,
        "challenger": run["challenger_metrics"] if run else None,
        "no_weather": run["no_weather_metrics"] if run else None,
        "escalation": run["escalation_metrics"] if run else None,
        "loso": run["loso"] if run else [],
        "calibration": run["calibration_bins"] if run else [],
        "importance": (run["feature_importance"] or [])[:12] if run else [],
    }
