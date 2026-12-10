from domain import audit, db


def test_audit_covers_pipeline(seeded):
    kinds = {r["kind"] for r in db.query_rows("SELECT DISTINCT kind FROM meta.audit_log")}
    assert {"SEED_RESET", "HUB_REBUILD", "MODEL_TRAIN", "SCORING_RUN"} <= kinds


def test_audit_is_append_only(seeded):
    n0 = db.scalar("SELECT COUNT(*) FROM meta.audit_log")
    first = audit.write("SCORING_RUN", "test entry", {"x": 1})
    second = audit.write("SCORING_RUN", "test entry 2", {"x": 2})
    assert second == first + 1
    assert db.scalar("SELECT COUNT(*) FROM meta.audit_log") == n0 + 2


def test_api_endpoints(client):
    h = client.get("/api/health").json()
    assert h["seeded"] and h["model_ready"]
    assert "Not an EY or Eversource system" in h["banner"]
    assert client.get("/api/hub/tables").status_code == 200
    assert client.get("/api/hub/sample?tier=silver&table=silver_quarantine&limit=5").status_code == 200
    assert client.get("/api/hub/sample?tier=silver&table=nope").status_code == 404
    assert client.get("/api/model/runs").status_code == 200
    assert client.get("/api/model/runs/active").status_code == 200
    r = client.post("/api/scoring/storm", json={"storm_id": "alpha", "crews": 12, "segments_per_crew": 8})
    assert r.status_code == 200 and r.json()["patrol_plan"]["assigned"] <= 96
    seg = r.json()["patrol_plan"]["segments"][0]["segment_id"]
    assert client.get(f"/api/segments/{seg}").status_code == 200
    f = client.post("/api/patrol/findings", json={"segment_id": seg, "finding_type": "NO_ISSUE_FOUND", "severity": 1})
    assert f.status_code == 200
    csv = client.get("/api/patrol/plan?format=csv")
    assert csv.status_code == 200 and csv.text.startswith("rank,")
    kinds = {e["kind"] for e in client.get("/api/audit?limit=500").json()}
    assert {"STORM_SCORING", "PATROL_FINDING", "PATROL_PLAN_EXPORT"} <= kinds
    assert client.post("/api/scoring/storm", json={"storm_id": "zeta"}).status_code == 422
