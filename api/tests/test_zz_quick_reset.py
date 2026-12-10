"""Reset Demo restores the baseline snapshot in about a second, with no retrain."""
import duckdb

from domain import db, model, pipeline


def test_quick_reset_restores_baseline_without_retrain(client):
    assert pipeline.BASELINE_PATH.exists()
    snap = duckdb.connect(str(pipeline.BASELINE_PATH), read_only=True)
    base_run = snap.execute("SELECT value FROM meta.app_state WHERE key='active_model_version'").fetchone()[0]
    base_flagged = snap.execute("SELECT COUNT(*) FROM gold.gold_scores WHERE calibrated_prob >= 0.25").fetchone()[0]
    n_runs = snap.execute("SELECT COUNT(*) FROM meta.model_runs").fetchone()[0]
    snap.close()

    # Dirty the state: storm mode + a failure toggle + an audit entry.
    db.set_state("mode", "storm:alpha")
    db.set_state("weather_degraded", "true")
    db.execute("DELETE FROM gold.gold_scores WHERE calibrated_prob >= 0.25")
    audit_before = db.scalar("SELECT COUNT(*) FROM meta.audit_log")

    r = client.post("/api/seed/reset", json={})
    assert r.status_code == 200
    body = r.json()
    assert body["quick"] is True and body["seconds"] < 10
    assert db.get_state("mode") == "normal"
    assert db.get_state("weather_degraded") == "false"
    assert model.active_run_id() == base_run
    assert db.scalar("SELECT COUNT(*) FROM meta.model_runs") == n_runs  # nothing retrained
    assert db.scalar("SELECT COUNT(*) FROM gold.gold_scores WHERE calibrated_prob >= 0.25") == base_flagged
    assert db.scalar("SELECT COUNT(*) FROM meta.audit_log") == audit_before + 1  # history kept
    assert client.get("/api/health").status_code == 200
