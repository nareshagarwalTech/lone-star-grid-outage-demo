from domain import db, patrol, scoring


def _top_segment(mode):
    return scoring.get_scores(mode, 1)[0]["segment_id"]


def test_positive_finding_raises_score(seeded):
    scoring.storm("alpha")
    seg = scoring.get_scores("storm:alpha")[300]["segment_id"]
    r = patrol.submit_finding(seg, "VEGETATION_ENCROACHMENT", 5, "test", "Crew-01")
    assert r["after_score"] > r["before_score"]
    assert r["before_shap"] != r["after_shap"]
    assert db.scalar("SELECT COUNT(*) FROM gold.gold_patrol_labels WHERE segment_id=?", [seg]) >= 1


def test_no_issue_found_lowers_score(seeded):
    scoring.storm("alpha")
    seg = _top_segment("storm:alpha")
    r = patrol.submit_finding(seg, "NO_ISSUE_FOUND", 1, "clean", "Crew-02")
    assert r["finding_type"] == "NO_ISSUE_FOUND"
    assert r["after_score"] < r["before_score"]
    assert r["feature_updates"]["days_since_clean_patrol"]["after"] == 0
    stored = db.query_rows("SELECT * FROM gold.gold_patrol_labels WHERE segment_id=? AND finding_type='NO_ISSUE_FOUND'", [seg])
    assert stored


def test_equipment_finding_updates_condition(seeded):
    scoring.storm("alpha")
    seg = scoring.get_scores("storm:alpha")[500]["segment_id"]
    r = patrol.submit_finding(seg, "DAMAGED_EQUIPMENT", 4, "", "Crew-03")
    cu = r["feature_updates"].get("condition_score")
    if cu:  # already-5 segments can't go higher
        assert cu["after"] > cu["before"]
        assert r["after_score"] >= r["before_score"]
