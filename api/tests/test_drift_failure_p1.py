"""P1 M8: drift report, failure-mode toggles, cold-start auto-bootstrap."""
import os
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

import numpy as np


def test_psi_basics():
    from domain.drift import psi

    rng = np.random.default_rng(0)
    a = rng.normal(0, 1, 5000)
    assert psi(a, rng.normal(0, 1, 5000)) < 0.05
    assert psi(a, rng.normal(1.5, 1, 5000)) > 0.2


def test_drift_report_normal_and_storm(client):
    r = client.get("/api/drift").json()
    from domain.features import FEATURE_NAMES
    assert len(r["features"]) == len(FEATURE_NAMES) == 26
    assert {"psi", "ks_stat", "status"} <= set(r["features"][0])
    assert r["champion"] and r["challenger"]
    assert len(r["score_shift"]["histogram"]) == 8
    # A storm moves the forecast features and the scores. That is expected, so it must not read as a reason to retrain.
    client.post("/api/scoring/storm", json={"storm_id": "alpha"})
    s = client.get("/api/drift").json()
    assert s["mode"] == "storm:alpha"
    assert s["advice"] == "expected_storm" and s["retraining_recommended"] is False
    assert next(f for f in s["features"] if f["feature"] == "forecast_max_wind_gust")["status"] == "expected"


def test_weather_feed_toggle(client):
    from domain import db

    r = client.post("/api/failure/weather-feed", json={"degraded": True}).json()
    assert r["weather_degraded"] is True
    assert client.get("/api/health").json()["weather_degraded"] is True
    assert db.scalar("SELECT bool_and(degraded_no_weather) FROM gold.gold_scores") is True
    client.post("/api/failure/weather-feed", json={"degraded": False})
    assert db.scalar("SELECT bool_or(degraded_no_weather) FROM gold.gold_scores") is False


def test_gis_toggle_unscored_and_excluded_from_patrol(client):
    from domain import db, drift

    ids = set(drift.detached_segment_ids())
    client.post("/api/failure/gis-connectivity", json={"corrupted": True})
    mode = db.get_state("mode")
    un = set(db.query_df("SELECT segment_id FROM gold.gold_scores WHERE mode=? AND band='UNSCORED'", [mode]).segment_id)
    assert un == ids and len(ids) == 40
    reasons = db.query_df("SELECT DISTINCT unscored_reason FROM gold.gold_scores WHERE band='UNSCORED'").unscored_reason
    assert list(reasons) == ["UNSCORED — Connectivity Unknown"]
    plan = client.get("/api/patrol/plan?crews=60&segments_per_crew=30").json()
    assert plan["assigned"] > 0
    assert not ids & {p["segment_id"] for p in plan["segments"]}
    client.post("/api/failure/gis-connectivity", json={"corrupted": False})
    assert db.scalar("SELECT COUNT(*) FROM gold.gold_scores WHERE band='UNSCORED'") == 0


def test_cold_start_auto_bootstrap():
    """Fresh, empty DATA_DIR: app lifespan must seed + train before serving."""
    tmp = tempfile.mkdtemp(prefix="lsg-cold-")
    env = {k: v for k, v in os.environ.items() if k not in {"SKIP_BOOTSTRAP", "HUB_DB_PATH"}}
    env["DATA_DIR"] = tmp
    code = textwrap.dedent("""
        import warnings; warnings.filterwarnings("ignore")
        from fastapi.testclient import TestClient
        from main import app
        with TestClient(app) as c:
            h = c.get("/api/health").json()
            assert h["seeded"] and h["model_ready"], h
            s = c.get("/api/scores?limit=5")
            assert s.status_code == 200, s.text
        print("COLD_START_OK")
    """)
    api_dir = Path(__file__).resolve().parents[1]
    out = subprocess.run([sys.executable, "-c", code], cwd=api_dir, env=env, capture_output=True, text=True, timeout=300)
    assert "COLD_START_OK" in out.stdout, out.stderr[-2000:]
