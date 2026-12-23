"""What the storm and drift pages load when they are opened or reloaded."""
from domain import drift, scoring


def test_the_storm_page_can_be_reloaded(client):
    r = client.post("/api/scoring/storm", json={"storm_id": "bravo", "crews": 10, "segments_per_crew": 6}).json()
    again = client.get("/api/scoring/storm", params={"crews": 10, "segments_per_crew": 6}).json()["storm"]
    assert again["storm_id"] == "bravo" and again["patrol_plan"]["segments"] == r["patrol_plan"]["segments"]
    assert {k: again[k] for k in ("flagged", "bands", "band_changed")} == {k: r[k] for k in ("flagged", "bands", "band_changed")}
    client.post("/api/scoring/mode", params={"mode": "normal"})
    assert client.get("/api/scoring/storm").json() == {"storm": None}


def test_a_clean_normal_day_does_not_ask_for_a_retrain(seeded):
    scoring.score("normal")
    d = drift.report()
    assert d["advice"] == "stable" and not d["retraining_recommended"] and d["score_shift"]["psi"] < drift.PSI_RED
    assert all(f["status"] != "red" for f in d["features"] if f["of_the_day"])


def test_a_storm_is_an_expected_shift_not_a_reason_to_retrain(seeded):
    scoring.score("alpha")
    try:
        d = drift.report()
        assert d["advice"] == "expected_storm" and not d["retraining_recommended"]
    finally:
        scoring.score("normal")
