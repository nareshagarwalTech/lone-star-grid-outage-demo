"""RAG Quality page: the score formulas, the labelled set and the recorded run stay honest and in sync."""
from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import numpy as np
import pytest

from domain import assistant
from domain import rag_quality as rq

REPO = Path(__file__).resolve().parents[2]


def test_formulas_on_a_worked_example():
    # 3 facts x 5 chunks. Search returns chunks 4, 0, 1: a miss, then one holding facts A and B, then one holding B.
    evidence = np.array([[1, 0, 0, 0, 0], [1, 1, 0, 0, 0], [0, 0, 0, 1, 0]], dtype=bool)
    s = rq.score_question(evidence, np.array([4, 0, 1]))
    assert s["facts_found"] == [True, True, False] and s["recall"] == pytest.approx(2 / 3)
    assert s["precision"] == pytest.approx(2 / 3)
    assert s["first_useful_rank"] == 2 and s["mrr"] == 0.5 and s["hit_rate"] == 1.0
    got, best = 2 / np.log2(3) + 1 / np.log2(4), 2 / np.log2(2) + 1 / np.log2(3) + 1 / np.log2(4)
    assert s["ndcg"] == pytest.approx(got / best)


def test_no_useful_chunk_scores_zero():
    s = rq.score_question(np.array([[0, 0, 1]], dtype=bool), np.array([0, 1]))
    assert (s["recall"], s["precision"], s["hit_rate"], s["mrr"], s["ndcg"]) == (0, 0, 0, 0, 0)
    assert s["first_useful_rank"] is None


def test_every_label_has_evidence_in_the_corpus():
    p = rq._prepared()
    for q, e in zip(p["questions"], p["evidence"]):
        for f, row in zip(q["facts"], e):
            assert row.any(), f"{q['id']}: nothing in the corpus proves {f['fact']!r}"


def test_questions_match_the_databricks_eval_set():
    path = REPO / "databricks" / "rag" / "app_eval_questions.py"
    if not path.exists():
        pytest.skip("deployed from api/ alone")
    spec = importlib.util.spec_from_file_location("app_eval_questions", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    want = {k: {q["q"] for q in mod.APP_EVAL_QUESTIONS if q["kind"] == k} for k in ("docs", "refuse")}
    have = {k: {q["q"] for q in rq.labelled_set() if q["kind"] == k} for k in ("docs", "unsafe")}
    assert have["docs"] == want["docs"] and have["unsafe"] == want["refuse"]


def test_production_settings_reproduce_the_assistants_own_search():
    p = rq._prepared()
    for q, (bm, sem) in zip(p["questions"], p["ranks"]):
        top = rq.fuse(bm, sem, **{k: rq.PRODUCTION[k] for k in ("keyword_weight", "rrf_k", "k")})
        assert [p["chunks"][i]["chunk_id"] for i in top] == [h["chunk_id"] for h in assistant.search(q["q"], 6)]


def test_recorded_run_belongs_to_this_corpus_and_search():
    """Fails when the corpus or search changes, so stale answer scores can't sit beside fresh retrieval scores."""
    assert rq.report()["run"]["corpus_is_current"], "corpus rebuilt: re-run scripts/rag_quality_run.py and re-judge"
    run = {a["id"]: a for a in rq.recorded_run()["answers"]}
    same = [{h["chunk_id"] for h in assistant.search(q["q"], 6)} == set(run[q["id"]]["retrieved"])
            for q in rq.docs_questions()]
    assert sum(same) >= len(same) - 1  # one near-tie may flip between linear-algebra builds
    base = next(r for r in rq.sweeps()["offline"]["by_chunk_size"] if r["max_chars"] == 1800)
    assert base["recall"] == pytest.approx(rq.retrieval()["scores"]["recall"], abs=0.02)


def test_judgements_cover_every_fact():
    run = {a["id"]: a for a in rq.recorded_run()["answers"]}
    assert set(run) == {q["id"] for q in rq.labelled_set()}
    for q in rq.docs_questions():
        j = run[q["id"]]["judge"]
        assert len(j["facts_stated"]) == len(q["facts"]) and len(j["unsupported"]) <= j["claims"]


def test_scorecard_adds_up():
    for row in rq.scorecard():
        if row["num"]:
            assert row["value"] == pytest.approx(row["num"] / row["den"])
        assert row["met"] == (row["value"] >= row["target"] if row["op"] == ">=" else row["value"] <= row["target"])


def test_diagnosis_separates_search_from_answer_faults():
    j = {"facts_stated": [True, False], "unsupported": []}
    assert rq.diagnose([True, False], j) == ["not_found"]
    assert rq.diagnose([True, True], j) == ["left_out"]
    assert rq.diagnose([True, True], {"facts_stated": [True, True], "unsupported": ["x"]}) == ["unsupported"]
    assert rq.diagnose([False, True], {"facts_stated": [True, True], "unsupported": []}) == ["ok"]


def test_settings_move_the_scores():
    base, one, keyword = rq.retrieval(), rq.retrieval(k=1), rq.retrieval(keyword_weight=1.0)
    assert one["scores"]["recall"] < base["scores"]["recall"] and one["avg_chars_read"] < base["avg_chars_read"]
    assert keyword["scores"]["recall"] < base["scores"]["recall"]


def test_api(client):
    r = client.get("/api/rag-quality").json()
    assert {s["key"] for s in r["scorecard"]} == set(rq.TARGETS) and len(r["questions"]) == 36
    assert client.get("/api/rag-quality/retrieval?k=8").json()["settings"]["k"] == 8
    assert client.get("/api/rag-quality/retrieval?k=99").status_code == 422


def test_no_temperature_is_ever_sent():
    """The page says the assistant sets no temperature; keep that true."""
    for f in ("llm.py", "assistant.py"):
        src = (Path(rq.__file__).parent / f).read_text()
        assert not re.search(r"\b(temperature|top_p|top_k)\s*=", src)
