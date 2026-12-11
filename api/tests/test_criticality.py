"""Critical-load priority: a business layer after the model (risk x consequence)."""
from domain import criticality, db, scoring
from domain.topology import N_SEGMENTS


def test_registry_is_deterministic_and_valid():
    assert len(criticality.SITES) == 8
    assert len(criticality.SEGMENTS) == 8 * (criticality.UPSTREAM_SPAN + 1)
    assert criticality.SEGMENTS == criticality._build()
    for sid, c in criticality.SEGMENTS.items():
        assert 1 <= int(sid[4:]) <= N_SEGMENTS
        assert c["criticality_weight"] == criticality.WEIGHTS[c["critical_type"]] > 1
    reg = criticality.registry()
    assert {s["type"] for s in reg["sites"]} >= {"hospital", "water", "emergency_911"}


def test_critical_segments_sit_on_their_feeder(seeded):
    rows = db.query_rows("SELECT segment_id, feeder_id FROM gold.gold_segment_geo")
    feeder = {r["segment_id"]: r["feeder_id"] for r in rows}
    sites = {s["name"]: s["feeder_id"] for s in criticality.SITES}
    for sid, c in criticality.SEGMENTS.items():
        assert feeder[sid] == sites[c["critical_site"]]


def test_off_switch_restores_plain_risk_x_customers(seeded):
    scoring.storm("alpha", 12, 8)
    plan = scoring.patrol_plan(12, 8, "storm:alpha", critical_priority=False)
    segs = plan["segments"]
    assert plan["critical"]["enabled"] is False and plan["critical"]["reserved_used"] == 0
    assert all(s["calibrated_prob"] >= scoring.FLAG_THRESHOLD for s in segs)
    assert all(s["criticality_weight"] == 1 and s["boost_reason"] is None for s in segs)
    impacts = [s["expected_customer_impact"] for s in segs]
    assert impacts == sorted(impacts, reverse=True)


def test_weighted_priority_cap_and_threshold(seeded):
    scoring.storm("alpha", 12, 8)
    plan = scoring.patrol_plan(12, 8, "storm:alpha")
    segs = plan["segments"]
    assert plan["assigned"] == min(plan["flagged_total"], 96) and len({s["crew_id"] for s in segs}) <= 12
    for s in segs:
        assert abs(s["priority_score"] - round(s["expected_customer_impact"] * s["criticality_weight"], 3)) < 1e-6
        if s["is_critical"]:
            assert s["calibrated_prob"] >= criticality.CRITICAL_THRESHOLD and s["boost_reason"]
        else:
            assert s["calibrated_prob"] >= scoring.FLAG_THRESHOLD and s["criticality_weight"] == 1
    # every critical segment the model flags at >= the critical bar makes the plan here
    c = plan["critical"]
    assert c["assigned"] == c["flagged"] and c["unpatrolled"] == 0


def test_model_probabilities_are_untouched(seeded):
    scoring.storm("alpha", 12, 8)
    plan = scoring.patrol_plan(12, 8, "storm:alpha")
    stored = {r["segment_id"]: r["calibrated_prob"] for r in
              db.query_rows("SELECT segment_id, calibrated_prob FROM gold.gold_scores WHERE mode='storm:alpha'")}
    assert all(abs(s["calibrated_prob"] - stored[s["segment_id"]]) < 1e-9 for s in plan["segments"])


def _synthetic_mode(seeded_mode: str, mode: str, crit_prob: float) -> str:
    """Copy a scored storm into a test mode and pin one hospital segment to a low probability."""
    hosps = [k for k, v in criticality.SEGMENTS.items() if v["critical_type"] == "hospital"]
    cust = {r["segment_id"]: r["customers"] for r in db.query_rows(
        "SELECT segment_id, customers FROM gold.gold_scores WHERE mode=?", [seeded_mode])}
    hosp = max(hosps, key=lambda k: (cust[k], k))
    with db.locked() as c:
        c.execute("DELETE FROM gold.gold_scores WHERE mode=?", [mode])
        c.execute("INSERT INTO gold.gold_scores SELECT * REPLACE (? AS mode) FROM gold.gold_scores WHERE mode=?",
                  [mode, seeded_mode])
        c.execute("""UPDATE gold.gold_scores SET calibrated_prob=?, expected_customer_impact=? * customers,
                     unscored_reason=NULL WHERE mode=? AND segment_id=?""", [crit_prob, crit_prob, mode, hosp])
    return hosp


def test_low_probability_critical_line_outranks_higher_probability_line(seeded):
    scoring.storm("charlie", 12, 8)
    hosp = _synthetic_mode("storm:charlie", "test:crit", 0.15)
    on = scoring.patrol_plan(12, 8, "test:crit")
    off = scoring.patrol_plan(12, 8, "test:crit", critical_priority=False)
    row = next(s for s in on["segments"] if s["segment_id"] == hosp)
    assert row["calibrated_prob"] == 0.15 and "critical loads join" in row["boost_reason"]
    assert on["critical"]["added_below_threshold"] >= 1
    assert hosp not in {s["segment_id"] for s in off["segments"]}  # invisible without the business rule
    # it outranks at least one ordinary segment that is more likely to fail
    assert any(not s["is_critical"] and s["calibrated_prob"] > 0.15 and s["rank"] > row["rank"] for s in on["segments"])
    leap = on["critical"]["leapfrogs"]
    assert hosp in {x["segment_id"] for x in leap} and all(x["prob"] < x["beats_prob"] for x in leap)
    with db.locked() as c:
        c.execute("DELETE FROM gold.gold_scores WHERE mode='test:crit'")


def test_reserved_crews_protect_critical_sites(seeded):
    scoring.storm("alpha", 12, 8)
    plan = scoring.patrol_plan(12, 8, "storm:alpha", reserved_crews=1)
    reserved = [s for s in plan["segments"] if s["reserved_slot"]]
    assert 0 < len(reserved) <= 8 and all(s["is_critical"] and s["crew_id"] == "Crew-01" for s in reserved)
    # tiny capacity: reserved crew still guarantees critical sites a slot ...
    tiny = scoring.patrol_plan(2, 2, "storm:alpha", reserved_crews=1)
    assert tiny["assigned"] == 4 and tiny["critical"]["reserved_used"] == 2
    # ... and with no reservation and no weighting they can be crowded out
    none = scoring.patrol_plan(2, 2, "storm:alpha", critical_priority=False)
    assert none["critical"]["reserved_used"] == 0
    assert sum(s["is_critical"] for s in none["segments"]) < 2


def test_patrol_plan_api_and_registry(client):
    client.post("/api/scoring/storm", json={"storm_id": "alpha"})
    r = client.get("/api/patrol/plan", params={"critical_priority": "false"}).json()
    assert r["critical"]["enabled"] is False
    r = client.get("/api/patrol/plan", params={"reserved_crews": 0}).json()
    assert r["critical"]["enabled"] is True and r["critical"]["reserved_used"] == 0
    reg = client.get("/api/criticality").json()
    assert len(reg["sites"]) == 8 and reg["critical_threshold"] == criticality.CRITICAL_THRESHOLD
    csv = client.get("/api/patrol/plan", params={"format": "csv"}).text
    assert "priority_score" in csv.splitlines()[0] and "boost_reason" in csv.splitlines()[0]
