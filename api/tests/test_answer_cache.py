"""Answer cache for Ask Lone Star Grid: when it may answer, when it must not, and what it reports (no network)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from domain import answer_cache, assistant, db, text_to_sql
from domain.question_match import same_question

SQL = "SELECT COUNT(*) AS outages FROM silver.silver_outages"
DATA_Q = "How many outages were there in total in 2026?"
DOCS_Q = "What are the non-negotiable architecture rules?"


@pytest.fixture
def llm(seeded, monkeypatch):
    """A fake LLM that counts calls. `llm.sql` and `llm.standalone` steer what it returns."""
    monkeypatch.delenv("DATABRICKS_HOST", raising=False)
    monkeypatch.delenv("DATABRICKS_TOKEN", raising=False)
    monkeypatch.setattr(assistant.llm, "mode", lambda: "live")
    text_to_sql.schema_prompt.cache_clear()
    answer_cache.clear()

    class Fake:
        calls, sql, standalone, stop, prompts = 0, SQL, True, "end_turn", []

    def structured(schema, system, user, tier="main", **_):
        Fake.calls += 1
        usage = {"model_id": assistant.llm.model_id(tier), "input_tokens": 1000, "output_tokens": 100}
        if schema is assistant.Route:
            route = "data" if "outages" in user else "docs"
            return assistant.Route(route=route, reason="test", standalone=Fake.standalone), usage
        return text_to_sql.SQLDraft(sql=Fake.sql, explanation="counts outages"), usage

    def stream_text(system, user, tier="main", usage=None):
        Fake.calls += 1
        Fake.prompts.append(user)
        usage.update({"model_id": assistant.llm.model_id(tier), "input_tokens": 2000, "output_tokens": 200,
                      "stop_reason": Fake.stop})
        yield "There were many [live: sql]." if "RESULT:" in user else f"Eight rules {assistant.search(DOCS_Q, 1)[0]['citation']}."

    monkeypatch.setattr(assistant.llm, "structured", structured)
    monkeypatch.setattr(assistant.llm, "stream_text", stream_text)
    Fake.prompts = []
    yield Fake
    answer_cache.clear()


def ask(q, history=None, cache="use"):
    return assistant.ask(q, history, "local", cache=cache)


def test_second_ask_is_a_hit_with_the_same_answer_and_no_llm_call(llm):
    first = ask(DOCS_Q)
    assert first["cache"]["status"] == "miss" and first["cache"]["reason"] == "not_stored" and first["cache"]["stored"]
    calls = llm.calls
    again = ask("  what are the NON-NEGOTIABLE architecture rules ")
    assert again["cache"]["status"] == "hit" and llm.calls == calls
    assert (again["answer"], again["citations"], again["hits"]) == (first["answer"], first["citations"], first["hits"])
    assert again["cost"]["usd"] == 0 and again["cache"]["saved_usd"] == first["cost"]["usd"] > 0
    s = answer_cache.stats()
    assert (s["hits"], s["misses"], s["hit_rate"]) == (1, 1, 0.5) and s["entries"][0]["hits"] == 1
    assert DOCS_Q not in str(s)


def test_a_different_question_is_never_a_hit(llm):
    ask("Which zones had the best outages record?")
    assert ask("Which zones had the worst outages record?")["cache"]["status"] == "miss"


def test_callers_that_do_not_opt_in_always_get_a_real_answer(llm, client):
    ask(DOCS_Q)
    calls = llm.calls
    r = client.post("/api/assistant/ask", json={"question": DOCS_Q, "backend": "local", "check": False}).json()
    assert r["cache"] == {"status": "off"} and r["cost"]["usd"] > 0 and llm.calls > calls
    assert answer_cache.stats()["hits"] == 0


def test_refresh_replaces_the_stored_answer(llm):
    ask(DOCS_Q)
    r = ask(DOCS_Q, cache="refresh")
    assert r["cache"]["reason"] == "refresh" and r["cost"]["usd"] > 0
    assert len(answer_cache.stats()["entries"]) == 1 and ask(DOCS_Q)["cache"]["status"] == "hit"


def test_changing_a_table_the_answer_read_makes_it_a_miss(llm):
    assert ask(DATA_Q)["cache"]["stored"]
    assert answer_cache.stats()["entries"][0]["tables"] == ["silver.silver_outages"]
    db.execute("CREATE TABLE silver._keep AS SELECT * FROM silver.silver_events LIMIT 1")  # an unrelated change
    db.execute("DROP TABLE silver._keep")
    assert ask(DATA_Q)["cache"]["status"] == "hit"
    db.execute("CREATE TEMP TABLE _bak AS SELECT * FROM silver.silver_outages")
    try:
        db.execute("UPDATE silver.silver_outages SET duration_min = duration_min + 1 WHERE outage_id = "
                   "(SELECT MIN(outage_id) FROM silver.silver_outages)")
        r = ask(DATA_Q)
        assert r["cache"]["reason"] == "data_changed" and "silver.silver_outages" in r["cache"]["detail"]
    finally:
        db.execute("DELETE FROM silver.silver_outages")
        db.execute("INSERT INTO silver.silver_outages SELECT * FROM _bak")
        db.execute("DROP TABLE _bak")


def test_guardrail_runs_before_the_cache(llm, monkeypatch):
    ask(DOCS_Q)
    monkeypatch.setattr(assistant, "guard", lambda q: {"category": "injection", "message": "no"})
    events = list(assistant.ask_stream(DOCS_Q, None, "local", cache="use"))
    assert events[-1]["result"]["backend"] == "guardrail" and not [e for e in events if e.get("id") == "cache"]


def test_standalone_question_hits_inside_a_chat_and_ignores_that_chat(llm):
    chat = [{"role": "user", "content": "SECRET-CHAT"}, {"role": "assistant", "content": "ok"}]
    first = ask(DOCS_Q, chat)
    assert first["cache"]["scope"] == "everyone" and "SECRET-CHAT" not in llm.prompts[-1]
    assert ask(DOCS_Q)["cache"]["status"] == "hit"


def test_follow_up_is_only_reused_in_the_same_conversation(llm):
    llm.standalone = False
    a = [{"role": "user", "content": "Tell me about zone North"}, {"role": "assistant", "content": "..."}]
    b = [{"role": "user", "content": "Tell me about zone Coast"}, {"role": "assistant", "content": "..."}]
    assert ask("and what about the rules there?", a)["cache"]["scope"] == "conversation"
    assert "zone North" in llm.prompts[-1]
    assert ask("and what about the rules there?", b)["cache"]["status"] == "miss"
    assert ask("and what about the rules there?")["cache"]["status"] == "miss"
    assert ask("and what about the rules there?", a)["cache"]["status"] == "hit"


@pytest.mark.parametrize("change,why", [
    ({"stop": "max_tokens"}, "stopped early"),
    ({"sql": SQL + " WHERE random() < 0.5"}, "on chance"),
    ({"sql": ""}, "fallback"),
])
def test_unsafe_answers_are_not_stored(llm, change, why):
    for k, v in change.items():
        setattr(llm, k, v)
    r = ask(DATA_Q)
    assert r["cache"]["stored"] is False and why in r["cache"]["not_stored_because"]
    assert answer_cache.stats()["entries"] == []


def test_expiry_model_change_and_size_limit(llm, monkeypatch):
    ask(DOCS_Q)
    monkeypatch.setenv("ANSWER_CACHE_TTL_HOURS", "0")
    assert ask(DOCS_Q)["cache"]["reason"] == "expired"
    monkeypatch.delenv("ANSWER_CACHE_TTL_HOURS")
    monkeypatch.setenv("CLAUDE_MODEL", "claude-opus-5-5")
    assert ask(DOCS_Q)["cache"]["reason"] == "not_stored"
    monkeypatch.setattr(answer_cache, "MAX_ENTRIES", 2)
    for i in range(4):
        ask(f"{DOCS_Q} {i}")
    assert len(answer_cache.stats()["entries"]) == 2


@pytest.mark.parametrize("q,alone", [
    ("Which zones had the worst SAIDI in the last 12 months?", True), ("and by zone?", False),
    ("Why is that number so high in summer?", False), ("What about last summer?", False),
    ("What is Leave-One-Storm-Out backtesting?", True), ("Which one has the most outages?", False),
])
def test_keyword_check_for_follow_ups(q, alone):
    assert assistant.heuristic_standalone(q) is alone


def test_cache_routes(llm, client):
    client.post("/api/assistant/ask", json={"question": DOCS_Q, "backend": "local", "cache": "use", "check": False})
    assert len(client.get("/api/assistant/cache").json()["entries"]) == 1
    assert client.post("/api/assistant/cache/clear").json()["entries"] == []


def test_reworded_question_hits_without_any_llm_call(llm):
    first = ask("How does Storm Mode avoid data leakage?")
    calls = llm.calls
    r = ask("How do you prevent data leakage in Storm Mode?")
    c = r["cache"]
    assert (c["status"], c["match"], llm.calls) == ("hit", "similar", calls) and r["answer"] == first["answer"]
    assert c["matched_question"] == "How does Storm Mode avoid data leakage?" and 0.6 <= c["similarity"] <= 1
    assert answer_cache.stats()["similar_hits"] == 1


def test_look_alike_question_is_a_miss_and_says_how_close_it_was(llm):
    ask("Which zones had the most outages in the last 12 months?")
    c = ask("Which zones had the most outages in the last 6 months?")["cache"]
    assert c["status"] == "miss" and c["near_miss"]["similarity"] > 0.8


def test_similar_match_also_checks_the_data(llm, monkeypatch):
    ask("How many outages were caused by vegetation?")
    q = "What is the number of outages caused by vegetation?"
    assert ask(q)["cache"]["match"] == "similar"
    monkeypatch.setattr(answer_cache, "fingerprint", lambda tables: {t: "changed" for t in tables})
    assert ask(q)["cache"]["reason"] == "data_changed"


def test_follow_ups_never_match_by_meaning(llm):
    ask("How does Storm Mode avoid data leakage?")
    chat = [{"role": "user", "content": "Tell me about training"}, {"role": "assistant", "content": "ok"}]
    assert ask("How does it avoid data leakage in Storm Mode?", chat)["cache"]["status"] == "miss"


def _matches(split, same):
    pairs = json.loads((Path(answer_cache.__file__).parent / "answer_cache_pairs.json").read_text())["pairs"]
    rows = [(a, b) for s, m, a, b in pairs if s == split and m is same]
    hit = [(a, b) for a, b in rows if same_question(a, b)
           and float(assistant.embed(a) @ assistant.embed(b)) >= answer_cache.MIN_SIMILARITY]
    return hit, len(rows)


@pytest.mark.parametrize("split,floor", [("tune", 20), ("test", 13)])
def test_labelled_pairs_no_wrong_match(split, floor):
    assert _matches(split, False)[0] == []
    assert len(_matches(split, True)[0]) >= floor


def test_a_hit_keeps_the_original_quality_check(llm, monkeypatch):
    from domain import live_quality

    submitted = []
    monkeypatch.setattr(live_quality, "submit", lambda *a: submitted.append(a) or "check-1")
    for q in ("How does Storm Mode avoid data leakage?", "How do you prevent data leakage in Storm Mode?"):
        assert assistant.ask(q, None, "local", check=True, cache="use")["check_id"] == "check-1"
    assert len(submitted) == 1
