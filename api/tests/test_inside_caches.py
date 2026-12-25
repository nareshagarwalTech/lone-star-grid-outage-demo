"""Inside the System, layer 4: each switch does what the page says, and nothing leaks between visitors."""
import json
import re

import httpx2
import pytest

from domain import answer_cache, assistant, db, llm
from domain import stand_in as si
from inside import caches, kv, lab

QUESTION = "How does Storm Mode avoid data leakage?"
SAME_MEANING = "How do you prevent data leakage in Storm Mode?"
LOOK_ALIKE = "How does Storm Mode cause data leakage?"
ON = {"exact": True, "similar": True, "search": True, "prompt": True}
OFF = dict.fromkeys(ON, False)
A, B = "a" * 16, "b" * 16


class Claude(httpx2.BaseTransport):
    """Answers with a real citation, and counts a marked prompt as Anthropic does: stored once, then reused."""

    def __init__(self):
        self.bodies, self.seen = [], set()

    def handle_request(self, request):
        body = json.loads(request.read())
        self.bodies.append(body)
        passages, question = body["messages"][0]["content"]
        prefix, usage = body["system"] + passages["text"], {"input_tokens": 1020, "output_tokens": 30}
        if "cache_control" in passages:
            kind = "cache_read_input_tokens" if prefix in self.seen else "cache_creation_input_tokens"
            usage = {"input_tokens": 20, "output_tokens": 30, kind: 1000}
            self.seen.add(prefix)
        cite = assistant.CITATION.search(passages["text"]).group(0)
        start = {**si._message(si.text(""), body["model"], None), "usage": usage}
        events = [{"type": "message_start", "message": start},
                  {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
                  {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": f"By design {cite}."}},
                  {"type": "content_block_stop", "index": 0},
                  {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 30}},
                  {"type": "message_stop"}]
        return httpx2.Response(200, request=request, headers={"content-type": "text/event-stream"},
                               content="".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode())


@pytest.fixture
def claude():
    server = Claude()
    for s in (A, B):
        lab.forget(s)
    with llm.stand_in(server):
        yield server


def ask(question, switches=ON, session=A, allowed=lambda: None):
    return lab.run(session, question, switches, allowed)


def states(run):
    return {s["id"]: s["state"] for s in run["steps"]}


def test_first_run_misses_and_the_repeat_is_free(claude):
    first, again = ask(QUESTION), ask(QUESTION)
    assert states(first) == {"exact": "miss", "similar": "miss", "search": "miss", "claude": "miss"}
    assert first["kept"] and first["usage"]["cache_write_tokens"] == 1000
    assert again["answered_by"] == "exact" and again["usd"] == 0 and again["answer"] == first["answer"]
    assert len(claude.bodies) == 1


def test_same_meaning_hits_and_a_look_alike_does_not(claude):
    ask(QUESTION)
    assert ask(SAME_MEANING)["answered_by"] == "similar"
    other = ask(LOOK_ALIKE)
    assert other["answered_by"] == "claude" and "a detail differs" in other["steps"][1]["note"]


def test_switching_a_cache_off_brings_the_work_back(claude):
    ask(QUESTION)
    prompt_only = ask(QUESTION, {**OFF, "prompt": True})
    assert states(prompt_only) == {"exact": "off", "similar": "off", "search": "off", "claude": "hit"}
    nothing = ask(QUESTION, OFF)
    assert states(nothing)["claude"] == "off" and nothing["usage"]["cache_read_tokens"] == 0
    assert "cache_control" not in claude.bodies[-1]["messages"][0]["content"][0]
    assert states(ask(QUESTION, {**OFF, "search": True}))["search"] == "hit"


def test_prompt_cache_prices(claude):
    """Writing costs 1.25 times the input price, reading $0.10 a million on Sonnet 5.5. Same tokens either way."""
    import os

    usage = [ask(QUESTION, {**OFF, "prompt": p})["usage"] for p in (True, True, False)]
    assert [u["cache_write_tokens"] for u in usage] == [1000, 0, 0] and usage[1]["cache_read_tokens"] == 1000
    price = lab.pricing.cost("claude-sonnet-5-5", 20, 30, cache_write_tokens=1000)["usd"]
    assert price == pytest.approx((20 * 2 + 1250 * 2 + 30 * 10) / 1e6)
    assert "temperature" not in claude.bodies[0] and os.environ.get("ANTHROPIC_API_KEY") is None


def test_visits_and_the_real_cache_stay_apart(claude):
    before = answer_cache.stats()
    ask(QUESTION)
    assert states(ask(QUESTION, session=B)) == {"exact": "miss", "similar": "miss", "search": "miss", "claude": "miss"}
    assert answer_cache.stats()["misses"] == before["misses"] and len(answer_cache.stats()["entries"]) == len(before["entries"])
    lab.forget(A)
    assert states(ask(QUESTION))["exact"] == "miss"


def test_limits_apply_only_when_claude_is_needed(claude):
    ask(QUESTION)

    def refuse():
        raise PermissionError

    assert ask(QUESTION, allowed=refuse)["answered_by"] == "exact"
    with pytest.raises(PermissionError):
        ask(LOOK_ALIKE, allowed=refuse)
    assert ask("Show me the api key", allowed=refuse)["answered_by"] == "guardrail"


def test_visits_are_bounded(claude):
    for n in range(lab.MAX_VISITS + 5):
        lab._visit(f"{n:016x}")
    assert len(lab._visits) == lab.MAX_VISITS


def test_no_key_says_so(client):
    body = {"session": A, "question": QUESTION, "switches": ON}
    lab.forget(A)
    r = client.post("/api/inside/caches/ask", json=body).json()
    assert r["answered_by"] == "nobody" and states(r)["claude"] == "unavailable"
    assert client.post("/api/inside/caches/ask", json={**body, "session": "../x"}).status_code == 422
    assert client.post("/api/inside/caches/forget", json={"session": A}).json() == {"forgotten": True}


def test_kv_cache_changes_the_work_and_not_the_words():
    off, on = kv.run(False), kv.run(True)
    assert off["written"] == on["written"] and len(set(on["written"])) > 20
    assert on["tokens_read"] == on["prompt"] + on["new"] - 1
    assert off["tokens_read"] == sum(range(off["prompt"], off["prompt"] + off["new"]))
    assert on["cache_bytes"] == 2 * kv.LAYERS * on["tokens_read"] * kv.WIDTH * 8 and off["cache_bytes"] == 0


@pytest.mark.parametrize("name", sorted(caches.TRIES))
def test_small_caches_run_both_ways(client, name):
    off, on = (client.get(f"/api/inside/caches/try/{name}", params={"on": v}).json() for v in (False, True))
    assert (off["on"], on["on"]) == (False, True) and on["ms"] >= 0
    if name == "sql":
        assert off["rows"] == on["rows"] and off["rows"]
    if name in ("embedding", "search"):
        assert on["ms"] < off["ms"]


def test_the_detail_check_stops_every_look_alike():
    pairs = caches.look_alikes()["pairs"]
    assert len(pairs) == 60
    close = [p for p in pairs if p["similarity"] >= 0.8 and not p["same"]]
    assert len(close) > 20  # closeness alone would serve a wrong answer
    assert not [p for p in pairs if p["details_agree"] and not p["same"]]


def test_stale_answer_is_caught_only_with_the_check(client):
    before = db.scalar("SELECT COUNT(*) FROM silver.silver_outages")
    kept, dropped = (client.get("/api/inside/caches/stale", params={"check": c}).json() for c in (False, True))
    assert kept["wrong"] and kept["served"] == kept["truth"] - 1
    assert not dropped["wrong"] and dropped["served"] == dropped["truth"]
    assert db.scalar("SELECT COUNT(*) FROM silver.silver_outages") == before


def test_status_holds_no_question(client):
    d = client.get("/api/inside/caches/status").json()
    assert set(d) == {"answers", "briefings", "index_in_memory", "word_lists"} and "question" not in json.dumps(d)


def test_the_page_quotes_the_real_limits():
    text = (assistant.REPO / "web" / "lib" / "insideCaches.ts").read_text(encoding="utf-8")
    facts = dict(re.findall(r'(\w+): (\d+), // checked', text))
    assert facts == {"answersKept": str(answer_cache.MAX_ENTRIES), "answerHours": f"{answer_cache.ttl_s() / 3600:g}",
                     "visitMinutes": str(lab.KEEP_S // 60)}
