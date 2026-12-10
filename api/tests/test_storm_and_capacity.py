from domain import scoring


def test_storm_alpha_flags_target_range(seeded):
    res = scoring.storm("alpha", 12, 8)
    assert 350 <= res["flagged"] <= 450, res["flagged"]


def test_patrol_capacity_cap(seeded):
    scoring.storm("alpha", 12, 8)
    plan = scoring.patrol_plan(12, 8, "storm:alpha")
    assert plan["assigned"] == min(plan["flagged_total"], 96)
    assert plan["assigned"] <= 96
    assert plan["unpatrolled_flagged"] == plan["flagged_total"] - plan["assigned"]
    crews = {s["crew_id"] for s in plan["segments"]}
    assert len(crews) <= 12
    impacts = [s["expected_customer_impact"] for s in plan["segments"]]
    assert impacts == sorted(impacts, reverse=True)
    small = scoring.patrol_plan(3, 4, "storm:alpha")
    assert small["assigned"] == 12
    csv = scoring.patrol_plan_csv(plan)
    assert csv.count("\n") == plan["assigned"] + 1


def test_storm_returns_deltas(seeded):
    res = scoring.storm("charlie", 12, 8)
    assert res["mean_delta_prob"] > 0
    assert res["band_changed"] > 0
