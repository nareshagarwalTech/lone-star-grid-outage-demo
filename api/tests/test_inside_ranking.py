"""Inside the System, layer "Reranking and rewriting": saved results belong to today's index and can be made again."""
import json

import numpy as np
import pytest
from fastapi.testclient import TestClient

from domain import assistant, claude_order, llm, rag_quality as rq
from inside import ranking, search, vectors


def test_saved_results_belong_to_this_index():
    """Fails when the Ask index was rebuilt: run build_ranking.py, and record_ranking.py for the Claude results."""
    assert ranking.saved()["corpus"] == vectors.corpus_key(), "index rebuilt: run python -m inside.build_ranking"
    if ranking.CLAUDE.is_file():
        assert ranking.recorded(), "index rebuilt: run python -m inside.record_ranking, then build_ranking"


def test_what_the_page_says_in_words_is_still_true():
    """Sentences that are not worked out from the saved results."""
    rows = {r["id"]: r for r in ranking.saved()["orders"]}
    assert all(x["evidence"].any(axis=1).all() for x in ranking._labelled().values())  # every fact is in some passage
    assert rows["D08"]["ways"]["merged"]["found"] == 0 and rows["D08"]["ways"]["second"]["first"] == 1  # the opening example
    assert rows["D04"]["in_pool"] == 0
    merged = ranking._merged([search.MISSED])[1].tolist()
    assert all(merged.index(ranking._numbers()[c]) + 1 > 100 for c in (vectors._direct_answer(), search._missed_chunk()))
    total = lambda rs, way: sum(r["ways"][way]["found"] for r in rs)  # noqa: E731
    split, expand = ranking.saved()["ways"]["split"], ranking.saved()["ways"]["expand"]
    assert total(split, "claude_12") > max(total(split, "whole_12"), total(split, "claude")) > total(split, "whole")
    assert total(expand, "phrasings") < total(expand, "plain") < total(expand, "passage")
    # The small model's lead: not certain for the first useful passage, clear for the order of all six. The large one leads on both.
    gains = ranking.saved()["gains"]
    zero_inside = lambda way, score: gains[way][score][1] < 0 < gains[way][score][2]  # noqa: E731
    assert zero_inside("cross", "mrr") and zero_inside("cross", "ndcg") and zero_inside("rank_fast", "mrr")
    assert gains["rank_fast"]["mrr"][0] > 0 and gains["rank_fast"]["ndcg"][1] > 0 and gains["rank_main"]["mrr"][1] > 0
    found = {way: sum(r["ways"][way]["found"] for r in rows.values()) for way in ("rank_fast", "rank_main")}
    assert abs(found["rank_fast"] - found["rank_main"]) <= 2
    assert any("storm model" in t for t in ranking._row("follow", "F11")["texts"])
    assert next(w["found"] for w in ranking.variants("expand", "D04")["ways"] if w["way"] == "passage") == [True, True]


def _same(now: list[dict], before: list[dict]) -> None:
    """Every way is there for every question. A near-tie may flip, so the totals may differ by one fact."""
    assert [(r["id"], list(r["ways"])) for r in now] == [(r["id"], list(r["ways"])) for r in before]
    for way in now[0]["ways"]:
        assert abs(sum(r["ways"][way]["found"] for r in now) - sum(r["ways"][way]["found"] for r in before)) <= 1, way


def test_saved_scores_can_be_made_again():
    _same(ranking.score_orders(), ranking.saved()["orders"])
    for task in ("follow", "split", "filter"):
        _same(ranking.score_ways(task), ranking.saved()["ways"][task])


def test_the_second_look_here_is_the_one_ask_uses():
    text = ranking._labelled()["D08"]["q"]
    sent = [h["chunk_id"] for h in assistant.search(text, ranking.SENT)]
    d = ranking.pool(text)
    assert [p["id"] for p in sorted(d["passages"], key=lambda p: p["second"])][: ranking.SENT] == sent
    assert [p["merged"] for p in d["passages"]] == list(range(1, 31))
    one = d["passages"][0]
    assert sum(d["weights"][k] * v for k, v in one["signals"].items()) == pytest.approx(one["points"], abs=0.001)


def test_totals_agree_with_the_rag_quality_page():
    rows = [r["ways"]["second"] for r in ranking.score_orders() if not r["held"]]
    scores = rq.retrieval()
    assert sum(r["found"] for r in rows) == scores["facts_found"]
    assert np.mean([1 / r["first"] if r["first"] else 0 for r in rows]) == pytest.approx(scores["scores"]["mrr"])


def test_a_search_with_two_texts_and_the_same_text_twice_agree():
    q = ranking._labelled()["D05"]["q"]
    assert ranking._search([q, q], q) == ranking._search([q], q)


def test_filters_keep_only_their_kind():
    ways = {w["way"]: w["passages"] for w in ranking.variants("filter", "D14")["ways"]}
    assert {p["kind"] for p in ways["markdown"]} == {"markdown"} and {p["kind"] for p in ways["guides"]} <= {"markdown", "ts"}
    assert not {p["kind"] for p in ways["code"]} & {"markdown", "ts"}
    guides = [h["chunk_id"] for h in assistant.search(ranking._labelled()["D14"]["q"], ranking.SENT, "guides")]
    assert [p["id"] for p in ways["guides"]] == guides


def test_claude_orders_and_rewrites(monkeypatch):
    monkeypatch.setattr(ranking, "recorded", lambda: {})
    seen = []

    def stand_in(schema, system, user, tier):
        seen.append((system, user, tier))
        info = {"model_id": llm.model_id(tier), "input_tokens": 1000, "output_tokens": 10}
        if schema is claude_order.Order:
            return schema(best=[3, 3, 99, 1]), info
        if schema is assistant.Route:
            return schema(route="docs", reason="", standalone=False, search_query="A full question?"), info
        return schema(texts=["One?", " ", "Two?"]), info

    llm.set_override(stand_in)
    ranking._runs.clear()
    try:
        row = ranking.rank_now("D08")
        listed = sorted(int(i) for i in ranking._merged([ranking._labelled()["D08"]["q"]])[1][: ranking.POOL])
        assert row["order"] == [assistant.corpus()["chunks"][listed[n]]["chunk_id"] for n in (2, 0)]  # repeats and unknown numbers are dropped
        assert row["usd"] > 0 and "PASSAGE 30\n" in seen[0][1] and seen[0][2] == "fast"
        follow = ranking.run("follow")
        assert [r["texts"] for r in follow["rows"]] == [["A full question?"]] * 12 and seen[-1][0] == assistant.ROUTER_SYSTEM
        calls = len(seen)
        assert ranking.run("follow") is follow and len(seen) == calls  # one paid run serves everyone
        assert ranking.run("split")["rows"][0]["texts"] == ["One?", "Two?"]
    finally:
        llm.set_override(None)
        ranking._runs.clear()


def test_routes(monkeypatch):
    from main import app

    client = TestClient(app)
    about = client.get("/api/inside/ranking").json()
    assert about["current"] and len(about["orders"]) == 43 and len(about["follow_ups"]) == 12
    d = client.get("/api/inside/ranking/question", params={"id": "D08"}).json()
    assert len(d["passages"]) == 30 and d["passages"][0]["cross"] and len(json.dumps(d)) < 80_000
    assert client.get("/api/inside/ranking/question", params={"id": "X1"}).status_code == 404
    typed = client.post("/api/inside/ranking/pool", json={"text": "zzqx"}).json()
    assert len(typed["passages"]) == 30 and typed["facts"] is None
    assert client.get("/api/inside/ranking/ways", params={"task": "follow", "id": "F01"}).status_code == 200
    assert client.get("/api/inside/ranking/ways", params={"task": "follow", "id": "D01"}).status_code == 404
    assert client.post("/api/inside/ranking/claude", json={"id": "X1"}).status_code == 404
    monkeypatch.setattr(llm, "mode", lambda: "unconfigured")
    assert client.post("/api/inside/ranking/claude", json={"id": "D08"}).status_code == 409
