"""Inside the System, layers 5 to 7: what the page says about queries, records and the model matches the app."""
import numpy as np
import pytest
from fastapi.testclient import TestClient

from domain import db, model, text_to_sql
from domain.features import FEATURE_NAMES
from domain.scoring import build_scoring_frame
from inside import data, sqlcheck, tree

pytestmark = pytest.mark.usefixtures("seeded")

GOOD = ["SELECT zone, COUNT(*) FROM silver.silver_segments GROUP BY 1", "WITH a AS (SELECT zone z FROM silver.silver_segments) SELECT z FROM a;"]
BAD = ["", "SELECT 1; SELECT 2", "DROP TABLE silver.silver_segments", "SELECT * FROM meta.audit_log", "SELECT * FROM read_csv('/etc/passwd')",
       "SELECT getenv('ANTHROPIC_API_KEY')", "SELECT * FROM information_schema.tables", "SELECT zone FROM silver.silver_segments WHERE",
       "SELECT * FROM (SELECT * FROM meta.audit_log)", "COPY silver.silver_segments TO 'x.csv'", "SELECT * FROM 'x.parquet'"]


@pytest.mark.parametrize("sql", GOOD + BAD)
def test_the_steps_explain_the_verdict(sql):
    d = sqlcheck.check(sql)
    assert d["allowed"] == (sql in GOOD) == all(s["ok"] for s in d["steps"]), d
    assert (d["reason"] is None) == d["allowed"]


def test_checking_never_runs_the_query(monkeypatch):
    monkeypatch.setattr(text_to_sql, "run", lambda sql: pytest.fail("the query was run"))
    assert sqlcheck.check("SELECT COUNT(*) FROM silver.silver_outages")["allowed"]
    assert not sqlcheck.check("SELECT " + "(" * 900 + "1" + ")" * 900)["steps"] == []


def test_recorded_questions_still_run():
    questions = sqlcheck.about()["questions"]
    for n in range(len(questions)):
        assert sqlcheck.run_recorded(n)["rows"]
    assert sqlcheck.run_recorded(-1) is None and sqlcheck.run_recorded(len(questions)) is None


def test_every_example_ends_where_the_page_says():
    seen = {e["kind"]: data.record(e["id"]) for e in data.examples()}
    assert set(seen) == {"cleaned", "late", "copy", "line", "ends", "future"}
    for kind, r in seen.items():
        failed = [c["id"] for c in r["checks"] if c["state"] == "failed"]
        assert failed == [h["reason_code"] for h in r["held"]]
        assert (r["stored"] is None) == (kind in {"line", "ends", "future"})
    assert len(seen["copy"]["raw"]) == 2 and seen["late"]["stored"]["is_late"]
    assert seen["cleaned"]["stored"]["cause_raw"] != seen["cleaned"]["stored"]["cause_code"]
    assert data.record("OMS-NONE") is None


def test_training_rows_shown_for_an_outage_say_yes():
    for e in data.examples():
        used = data.record(e["id"])["used"]
        assert used is None or all(r["label"] == 1 for r in used["training_rows"])


def test_facts_worked_out_again_match_the_stored_ones():
    lines = db.query_rows("SELECT segment_id FROM gold.gold_segment_features ORDER BY segment_id")
    for s in [lines[0], lines[301], lines[701], lines[-1]]:
        for f in data.facts(s["segment_id"])["facts"]:
            assert f["again"] == pytest.approx(f["stored"], abs=0.001), (s, f)
    assert data.facts("SEG-9999") is None and data.fact_rows("SEG-0702", "customers; DROP") is None


def test_every_fact_shows_its_rows():
    for f in data.FACTS:
        d = data.fact_rows(tree.EXAMPLE, f)
        assert len(d["rows"]) <= data.SHOWN


@pytest.mark.parametrize("day", ["normal", "alpha"])
def test_one_line_through_the_trees_adds_up(day):
    d = tree.score(tree.EXAMPLE, day, 1)
    assert d["running"][-1] == pytest.approx(d["total"], abs=0.001) and d["raw_by_hand"] == pytest.approx(d["raw"], abs=0.0002)
    assert d["points"] == pytest.approx(d["running"][0], abs=0.0001)
    X = build_scoring_frame(day, [tree.EXAMPLE])[FEATURE_NAMES].astype(float)
    art = model.load()
    assert d["probability"] == pytest.approx(float(art["iso"].predict(art["champion"].predict(X))[0]), abs=0.0001)


def test_the_path_ends_at_the_leaf_lightgbm_uses():
    art, X = model.load(), build_scoring_frame("alpha", [tree.EXAMPLE])[FEATURE_NAMES].astype(float)
    leaves = np.asarray(art["champion"].predict(X, pred_leaf=True)).ravel().astype(int)
    for n in (1, 2, 50, len(leaves)):
        assert tree.score(tree.EXAMPLE, "alpha", n)["points"] == pytest.approx(art["champion"].get_leaf_output(n - 1, int(leaves[n - 1])), abs=1e-6)
    assert tree.score(tree.EXAMPLE, "alpha", len(leaves) + 1) is None


def test_the_normal_day_score_is_the_stored_one():
    row = db.query_rows("SELECT calibrated_prob FROM gold.gold_scores WHERE mode='normal' AND segment_id=? AND NOT degraded_no_weather", [tree.EXAMPLE])
    if row:
        assert tree.score(tree.EXAMPLE, "normal", 1)["probability"] == pytest.approx(row[0]["calibrated_prob"], abs=0.0005)


def test_lessons_are_rows_the_trees_learned_from():
    yes, no = tree.lesson(tree.EXAMPLE, True), tree.lesson(tree.EXAMPLE, False)
    assert yes["label"] == 1 and yes["outages"] and no["label"] == 0 and not no["outages"]
    trained = db.query_rows("SELECT DISTINCT as_of_date AS d FROM gold.gold_training_set ORDER BY 1")
    assert yes["day"] < str(trained[int(len(trained) * 0.8)]["d"])[:10]


def test_routes():
    from main import app
    http = TestClient(app)
    get = lambda path: http.get(f"/api/inside/{path}")  # noqa: E731
    for path in ("sql", "sql/recorded/0", "data/tables", "data/record?id=OMS-N0000", "data/facts?segment=SEG-0702", "model",
                 "data/fact-rows?segment=SEG-0702&fact=outages_12m", "model/lesson?outage=true&segment=SEG-0702", "model/score?segment=SEG-0702&day=alpha&n=2"):
        r = get(path)
        assert r.status_code == 200, (path, r.text)
        assert "/home/" not in r.text and "/tmp" not in r.text
    for path in ("sql/recorded/99", "data/record?id=OMS-NONE", "data/facts?segment=SEG-9999", "model/score?segment=SEG-0702&n=4999"):
        assert get(path).status_code == 404, path
    assert get("data/facts?segment=x'--").status_code == 422
    assert http.post("/api/inside/sql/check", json={"sql": "DROP TABLE x"}).json()["allowed"] is False
    assert http.post("/api/inside/sql/check", json={"sql": "x" * 2001}).status_code == 422


def test_no_meter_reading_arrives_before_its_day():
    assert db.scalar("SELECT COUNT(*) FROM bronze.bronze_ami_daily WHERE ingested_at <= read_date") == 0
