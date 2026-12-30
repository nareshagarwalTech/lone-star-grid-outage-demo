"""A retrain waits as a candidate, a weaker model is refused, and an earlier model can be brought back."""
from __future__ import annotations

import json

import numpy as np

from domain import db, model, scoring


def test_gate_refuses_a_worse_model_and_allows_small_noise():
    active = {"pr_auc": 0.65, "brier_score": 0.021}
    assert model.gate(active, active)["passed"]
    assert model.gate({"pr_auc": 0.647, "brier_score": 0.0212}, active)["passed"]
    assert not model.gate({"pr_auc": 0.60, "brier_score": 0.021}, active)["passed"]
    assert not model.gate({"pr_auc": 0.70, "brier_score": 0.030}, active)["passed"]


def test_probabilities_are_measured_on_dates_the_calibrator_has_not_seen():
    days = np.repeat(np.arange(10), 50)
    raw = np.tile(np.linspace(0, 1, 50), 10)
    y = (raw > 0.5).astype(int)
    y[days >= 8] = 0  # the last block behaves differently, which a calibrator fitted on it would hide
    w = np.ones(len(y))
    last = days >= 8
    assert model._unseen(raw, y, w, days)[last].max() == 1.0
    assert model.calibrate(raw, y, w).predict(raw)[last].max() < 1.0


def test_retrain_waits_then_switches_and_can_go_back(client):
    before = client.get("/api/model/runs/active").json()["run_id"]
    r = client.post("/api/model/train?wait=true").json()["result"]
    assert client.get("/api/model/runs/active").json()["run_id"] == before
    assert r["gate"]["passed"] and r["gate"]["compared_with"] == before
    assert not r["champion"]["simpler_model_gate"]["passed"]
    assert r["champion"]["brier_score"] > r["champion"]["brier_same_rows"]
    storm, quiet = r["champion"]["by_day_type"]
    assert storm["pr_auc"]["champion"] > quiet["pr_auc"]["champion"]

    for target in (r["run_id"], before):
        assert client.post(f"/api/model/runs/{target}/activate?wait=true").json()["status"] == "done"
        assert client.get("/api/model/runs/active").json()["run_id"] == target
        assert db.query_rows("SELECT run_id FROM meta.model_runs WHERE is_active") == [{"run_id": target}]
        assert client.get("/api/health").json()["active_model_version"] == target
    assert client.post(f"/api/model/runs/{before}/activate").status_code == 409


def test_refused_model_cannot_be_made_active_and_a_failed_switch_goes_back(client, monkeypatch):
    before = model.active_run_id()
    other = next(r["run_id"] for r in model.run_rows() if r["run_id"] != before and model.artifacts_present(r["run_id"]))

    def broken(*_a, **_k):
        raise RuntimeError("scoring stopped")

    monkeypatch.setattr(scoring, "score", broken)
    assert client.post(f"/api/model/runs/{other}/activate?wait=true").status_code == 500
    assert model.active_run_id() == before
    monkeypatch.undo()

    m = json.loads(db.scalar("SELECT champion_metrics FROM meta.model_runs WHERE run_id=?", [other]))
    m["gate"]["passed"] = False
    db.execute("UPDATE meta.model_runs SET champion_metrics=? WHERE run_id=?", [json.dumps(m), other])
    r = client.post(f"/api/model/runs/{other}/activate")
    assert r.status_code == 409 and "worse" in r.json()["detail"]
    assert client.post("/api/model/runs/nope/activate").status_code == 409


def test_ordinary_days_have_their_own_calibration_and_storms_keep_theirs():
    """One table for all days expected about twice the outages that ordinary days really had."""
    m = json.loads(db.scalar("SELECT champion_metrics FROM meta.model_runs WHERE run_id=?", [model.active_run_id()]))
    storm, quiet = m["by_day_type"]
    assert quiet["mean_chance"]["one_table"] > 1.8 * quiet["base_rate"]
    assert abs(quiet["mean_chance"]["in_use"] / quiet["base_rate"] - 1) < 0.15
    assert abs(storm["mean_chance"]["in_use"] / storm["mean_chance"]["one_table"] - 1) < 0.01
    iso, raw = model.load()["iso"], np.linspace(0, 1, 101)
    assert np.array_equal(iso.predict(raw, np.full(101, model.BLEND[1])), iso.every_day.predict(raw))


def test_more_wind_never_lowers_a_chance_and_never_makes_it_jump():
    iso, gusts = model.load()["iso"], np.arange(0, 80, 0.5)
    for raw in np.linspace(0, 1, 21):
        p = iso.predict(np.full(len(gusts), raw), gusts)
        assert np.diff(p).min() >= -1e-12 and np.diff(p).max() < 0.06
    assert np.array_equal(iso.predict([0.5], [np.nan]), iso.every_day.predict([0.5]))  # wind not known: no discount
