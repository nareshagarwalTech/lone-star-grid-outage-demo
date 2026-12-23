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
        top = rq.fuse(bm, sem, **rq.PRODUCTION, query=q["q"])
        assert [p["chunks"][i]["chunk_id"] for i in top] == [h["chunk_id"] for h in assistant.search(q["q"], 6)]


def test_reranker_helps_on_questions_it_was_not_tuned_on():
    """The reason it is on: the useful passage comes first more often, and no facts are lost. On these questions it does
    not find more facts, and the pages say so. If this fails after an index change, choose the weights again or switch it off."""
    held = next(x for x in rq.reranker_test()["sets"] if x["set"] == "held_out")
    assert held["on"]["recall"] >= held["off"]["recall"]
    for m in ("mrr", "ndcg"):
        assert held["on"][m] > held["off"][m]


def test_every_held_out_label_has_evidence_in_the_corpus():
    p = rq._prepared(True)
    for q, e in zip(p["questions"], p["evidence"]):
        for f, row in zip(q["facts"], e):
            assert row.any(), f"{q['id']}: nothing in the corpus proves {f['fact']!r}"
    assert not {q["q"] for q in p["questions"]} & {q["q"] for q in rq.labelled_set()}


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
        assert len(j["facts_stated"]) == len(q["facts"]) and all(c["claim"] for c in j["claims"])
        assert all(c["backed"] or c["why"] for c in j["claims"])


def test_scorecard_adds_up():
    for row in rq.scorecard():
        if row["num"]:
            assert row["value"] == pytest.approx(row["num"] / row["den"])
        assert row["met"] == (row["value"] >= row["target"] if row["op"] == ">=" else row["value"] <= row["target"])


def test_diagnosis_separates_search_from_answer_faults():
    j = {"facts_stated": [True, False], "claims": [{"claim": "a", "backed": True}]}
    assert rq.diagnose([True, False], j) == ["not_found"]
    assert rq.diagnose([True, True], j) == ["left_out"]
    assert rq.diagnose([True, True], {"facts_stated": [True, True], "claims": [{"claim": "x", "backed": False}]}) == ["unsupported"]
    assert rq.diagnose([False, True], {"facts_stated": [True, True], "claims": [{"claim": "a", "backed": True}]}) == ["ok"]


def test_settings_move_the_scores():
    base, one, keyword = rq.retrieval(), rq.retrieval(k=1), rq.retrieval(keyword_weight=1.0)
    assert one["scores"]["recall"] < base["scores"]["recall"] and one["avg_chars_read"] < base["avg_chars_read"]
    # With the reranker on, keywords alone find about as many facts. They still put the useful passage lower.
    assert keyword["scores"]["mrr"] < base["scores"]["mrr"]


def test_every_trace_adds_up_to_the_score_shown():
    """Redo each question's arithmetic from its trace alone, then roll the questions up to the scorecard."""
    card, shown = {r["key"]: r for r in rq.scorecard()}, {q["id"]: q for q in rq.report()["questions"]}
    traces = [rq.trace(q["id"]) for q in rq.docs_questions()]
    for t in traces:
        s, cs = shown[t["id"]]["scores"], t["chunks"]
        found = {f for c in cs for f in c["facts"]}
        assert [f["found"] for f in t["facts"]] == [i in found for i in range(len(t["facts"]))]
        assert s["recall"] == pytest.approx(len(found) / len(t["facts"]))
        assert s["precision"] == pytest.approx(sum(c["gain"] > 0 for c in cs) / t["k"])
        first = next((c["rank"] for c in cs if c["gain"]), None)
        assert s["mrr"] == pytest.approx(1 / first if first else 0)
        assert s["ndcg"] == pytest.approx(sum(c["gain"] / c["discount"] for c in cs) / sum(i["value"] for i in t["ideal"]))
        assert s["faithfulness"] == pytest.approx(sum(c["backed"] for c in t["claims"]) / len(t["claims"]))
        assert [c["rerank_score"] for c in cs] == sorted((c["rerank_score"] for c in cs), reverse=True)
        for c in cs:
            assert c["rerank_score"] == pytest.approx(sum(t["weights"][n] * v for n, v in c["signals"].items()))
        for c in cs:  # every fact a chunk is credited with can be pointed at in the text shown
            assert {m["fact"] for m in c["marks"]} == set(c["facts"]) and all(m["end"] <= len(c["text"]) for m in c["marks"])
        for f in t["facts"]:
            assert f["found"] == (f["best_position"] is not None and f["best_position"] <= t["k"])
    assert card["recall"]["num"] == sum(f["found"] for t in traces for f in t["facts"])
    assert card["precision"]["num"] == sum(c["gain"] > 0 for t in traces for c in t["chunks"])
    assert card["ndcg"]["num"] == pytest.approx(sum(t["dcg"] / t["ideal_dcg"] for t in traces))
    assert card["faithfulness"]["num"] == sum(c["backed"] for t in traces for c in t["claims"])


def test_api(client):
    r = client.get("/api/rag-quality").json()
    assert {s["key"] for s in r["scorecard"]} == set(rq.TARGETS) and len(r["questions"]) == 36
    assert client.get("/api/rag-quality/retrieval?k=8").json()["settings"]["k"] == 8
    assert client.get("/api/rag-quality/retrieval?k=99").status_code == 422
    assert client.get("/api/rag-quality/questions/D09").json()["ideal_dcg"] == pytest.approx(rq.trace("D09")["ideal_dcg"])
    assert client.get("/api/rag-quality/questions/nope").status_code == 404


def test_no_temperature_is_ever_sent():
    """The page says the assistant sets no temperature; keep that true."""
    for f in ("llm.py", "assistant.py"):
        src = (Path(rq.__file__).parent / f).read_text()
        assert not re.search(r"\b(temperature|top_p|top_k)\s*=", src)
