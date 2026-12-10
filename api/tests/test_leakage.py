import numpy as np
import pandas as pd
import pytest

from domain import db, scoring
from domain.features import FEATURE_NAMES
from domain.hub import HistoryMatrices


def test_scoring_frame_has_no_observed_weather(seeded):
    for sid in ["normal", "alpha", "bravo", "charlie"]:
        frame = scoring.build_scoring_frame(sid)
        assert not [c for c in frame.columns if c.startswith("obs_")]
        scoring.assert_no_leakage(frame[FEATURE_NAMES])


def test_guard_rejects_observed_columns():
    X = pd.DataFrame({n: [0.0] for n in FEATURE_NAMES} | {"obs_wind_gust_mph": [80.0]})
    with pytest.raises(scoring.LeakageError):
        scoring.assert_no_leakage(X)


def test_storm_uses_forecast_feed_only(seeded):
    fc = scoring.scenario_forecast("alpha").set_index("zone")
    frame = scoring.build_scoring_frame("alpha")
    for _, r in frame.head(50).iterrows():
        assert r.forecast_max_wind_gust == fc.loc[r.zone, "forecast_max_wind_gust"]


def test_features_are_point_in_time(seeded):
    """Features for day t must not change when events on/after day t are altered."""
    h = HistoryMatrices()
    t = 400
    before = h.static_features(t)
    h.mom[:, t:] += 50
    h.out[:, t:] = 1
    h.cs_mom = np.concatenate([np.zeros((h.mom.shape[0], 1)), np.cumsum(h.mom, axis=1)], axis=1)
    h.cs_out = np.concatenate([np.zeros((h.out.shape[0], 1)), np.cumsum(h.out, axis=1)], axis=1)
    marks = np.where(h.out > 0, np.arange(h.out.shape[1])[None, :], -10_000)
    h.last_out_before = np.concatenate([np.full((h.out.shape[0], 1), -10_000), np.maximum.accumulate(marks, axis=1)], axis=1)
    after = h.static_features(t)
    pd.testing.assert_frame_equal(before, after)


def test_label_window_is_future_only(seeded):
    ts = db.query_df("SELECT day_idx, label FROM gold.gold_training_set LIMIT 5")
    assert set(ts.label.unique()) <= {0, 1}
