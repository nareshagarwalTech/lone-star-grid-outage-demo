"""Inside the System, layers 2 and 3: the page's search, prompt and cache key are the ones Ask uses."""
import pytest
from fastapi.testclient import TestClient

from domain import answer_cache, assistant, capture, rag_quality, traces
from inside import caches, search


def test_example_ranking_is_the_one_ask_uses():
    d = search.search(search.EXAMPLE)
    chosen = [c["id"] for c in d["ranking"]["candidates"] if c["chosen"]]
    assert chosen == [h["chunk_id"] for h in assistant.search(search.EXAMPLE, search.SENT)]
    assert "CLAUDE.md#002" in chosen and d["expected"] is None and len(d["vector"]) == 128


def test_every_score_on_the_page_adds_up():
    d = search.search(search.EXAMPLE)
    for c in d["ranking"]["candidates"]:
        assert c["bm25"] == pytest.approx(sum(t["score"] for t in c["terms"]), abs=0.001)
        assert c["rrf"] == pytest.approx(1 / (60 + c["bm25_rank"]) + 1 / (60 + c["semantic_rank"]), abs=1e-6)
        assert c["signals"]["fused"] == pytest.approx(c["rrf"] / d["best_fused"], abs=0.001)
        assert c["rerank_score"] == pytest.approx(sum(d["weights"][k] * v for k, v in c["signals"].items()), abs=0.002)


def test_missed_example_is_still_missed():
    """The page says search fails here. When it stops failing, the page needs another example."""
    d = search.search(search.MISSED)
    lost = d["expected"]
    assert "threading.Lock" in lost["text"]
    assert lost["id"] not in [c["id"] for c in d["ranking"]["candidates"] if c["chosen"]]
    assert lost["bm25_rank"] > search.SENT and lost["semantic_rank"] > search.SENT
    assert not {"writing", "requests", "database"} & set(lost["words_found"])


def test_places_agree_with_the_search():
    c = next(c for c in search.search(search.EXAMPLE)["ranking"]["candidates"] if c["id"] == "CLAUDE.md#002")
    p = search._places(search.EXAMPLE, "CLAUDE.md#002")
    assert (p["bm25_rank"], p["semantic_rank"]) == (c["bm25_rank"], c["semantic_rank"])


def test_compare_adds_up_to_the_cosine():
    d = search.compare(search.EXAMPLE, "CLAUDE.md#002")
    assert sum(t["product"] for t in d["top"]) + d["rest"] == pytest.approx(d["cosine"], abs=0.001)
    assert sum(a * b for a, b in zip(d["question"], d["chunk"])) == pytest.approx(d["cosine"], abs=0.001)
    assert search.compare(search.EXAMPLE, "nothing#000") is None
    assert search.compare("zzzz qqqq", "CLAUDE.md#002")["question"] is None


def test_prompt_is_the_one_ask_sends(monkeypatch):
    """Run Ask's own answer step with a stand-in writer and compare what it was given, character for character."""
    sent = []

    def writer(system, user, tier, usage):
        sent.append((system, user))
        usage.update(model_id="claude-sonnet-5-5", stop_reason="end_turn")
        yield "Fine."

    monkeypatch.setattr(assistant.llm, "mode", lambda: "live")
    monkeypatch.setattr(assistant.llm, "stream_text", writer)
    question = "How does Storm Mode avoid data leakage?"
    list(assistant._stream_local(question, [], {"llm_calls": []}, traces.OFF))
    blocks = search.prompt(question)["blocks"]
    assert blocks[0]["text"] == sent[0][0]
    assert "".join(b["text"] for b in blocks[1:]) == sent[0][1]


def test_recorded_answers_are_shown_whole_with_their_recorded_verdicts():
    run = {a["id"]: a for a in rag_quality.recorded_run()["answers"]}
    seen = 0
    for q in search.saved()["questions"]:
        d = search.prompt(q["q"])
        if d["refused"]:
            assert q["kind"] == "unsafe" and not d["blocks"]
            continue
        pieces = d["recorded"]["pieces"]
        assert "".join(p["text"] for p in pieces) == run[q["id"]]["answer"]
        verdicts = {p["text"]: p["verified"] for p in pieces if "verified" in p}
        assert all(verdicts[c["citation"]] == c["verified"] for c in run[q["id"]]["citations"] if c["citation"] in verdicts)
        seen += any(not v for v in verdicts.values())
    assert seen, "no recorded answer has a citation that fails the check, so the page's example of one is gone"


def test_own_question_gets_a_prompt_without_an_answer():
    d = search.prompt("Which page lists the feeders?")
    assert d["recorded"] is None and d["blocks"][-1]["text"].endswith("Which page lists the feeders?")


def test_cache_key_is_the_one_ask_uses():
    for q in ("How does Storm Mode avoid data leakage?", "  how does STORM mode avoid data leakage "):
        k = caches.key(q)
        look = answer_cache.lookup(q, [], caches.BACKEND, assistant._cache_version())
        assert k["key"] == look.shared_key
    assert caches.key("How does Storm Mode avoid data leakage?")["key"] == k["key"]
    assert caches.key("How does Storm Mode cause data leakage?")["key"] != k["key"]


def test_routes_and_limits():
    from main import app
    http = TestClient(app)
    assert http.post("/api/inside/search", json={"text": search.EXAMPLE}).json()["ranking"]["searched"] == len(assistant.corpus()["chunks"])
    assert http.post("/api/inside/search", json={"text": "x" * 301}).status_code == 422
    assert http.post("/api/inside/search/compare", json={"text": "storm", "chunk_id": "no#1"}).status_code == 404
    assert http.get("/api/inside/prompt/saved").json()["questions"]
    assert http.post("/api/inside/prompt", json={"text": "What does the Model Lab page show?"}).json()["recorded"]
    assert len(http.post("/api/inside/caches/key", json={"text": "storm"}).json()["key"]) == 16
    assert not capture.active()
