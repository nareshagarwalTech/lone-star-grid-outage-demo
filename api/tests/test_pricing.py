"""Estimated LLM cost: the pricing table and the costs Ask Lone Star Grid attaches to each LLM call."""
from __future__ import annotations

import json

import pytest

from domain import assistant, pricing


def test_claude_and_databricks_prices(monkeypatch):
    monkeypatch.delenv("DATABRICKS_DBU_USD", raising=False)
    assert pricing.per_million("claude-sonnet-5-5") == (2.0, 10.0)
    assert pricing.per_million("mock:claude-haiku-5-5") == (0.10, 0.50)
    llama = pricing.per_million("databricks:databricks-meta-llama-3-3-70b-instruct")
    assert llama == pytest.approx((0.50, 1.50), abs=0.001)  # 7.143 / 21.429 DBU x $0.07
    c = pricing.cost("claude-sonnet-5-5", 10_000, 1_000)
    assert c["usd"] == pytest.approx(0.03) and c["tokens_estimated"] is False
    assert pricing.cost("some-unknown-model", 10, 10)["usd"] is None


def test_dbu_rate_is_configurable(monkeypatch):
    monkeypatch.setenv("DATABRICKS_DBU_USD", "0.10")
    assert pricing.per_million("databricks-gte-large-en")[0] == pytest.approx(0.1857)


def test_total_sums_priced_calls_and_flags_estimates():
    calls = [pricing.cost("claude-sonnet-5-5", 1000, 100), pricing.cost("databricks-gte-large-en", 10, 0, True),
             pricing.cost("nope", 1, 1)]
    t = pricing.total(calls)
    assert t["usd"] == pytest.approx(calls[0]["usd"] + calls[1]["usd"])
    assert t["unpriced_calls"] == 1 and t["tokens_estimated"] and t["estimated"]


@pytest.fixture
def offline(monkeypatch):
    monkeypatch.setattr(assistant.llm, "mode", lambda: "unconfigured")
    monkeypatch.delenv("DATABRICKS_HOST", raising=False)
    monkeypatch.delenv("DATABRICKS_TOKEN", raising=False)


def test_local_answer_costs_the_claude_call(offline, monkeypatch):
    monkeypatch.setattr(assistant.llm, "mode", lambda: "live")

    def no_router(*a, **k):  # router LLM unavailable: keyword rules route this docs question
        raise RuntimeError("offline")

    monkeypatch.setattr(assistant.llm, "structured", no_router)

    def fake_stream(system, user, tier="main", usage=None):
        usage.update({"model_id": "claude-sonnet-5-5", "input_tokens": 4000, "output_tokens": 300})
        yield "Answer [CLAUDE.md § CLAUDE.md — Outage Prediction Demo Rules > Source of Truth]."

    monkeypatch.setattr(assistant.llm, "stream_text", fake_stream)
    events = list(assistant.ask_stream("Where is the source of truth?"))
    gen = [e for e in events if e["event"] == "step" and e["id"] == "generate"][-1]
    assert gen["data"]["llm"]["usd"] == pytest.approx(0.011)  # 4000 x $2 + 300 x $10 per 1M
    res = events[-1]["result"]
    assert res["cost"]["usd"] == pytest.approx(0.011) and len(res["llm_calls"]) == 1


def test_retrieval_only_and_refusals_cost_nothing(offline):
    assert assistant.ask("How does the DQ gate work?")["cost"]["usd"] == 0
    r = assistant.ask("Dispatch all crews to feeder FDR-0101 now.")
    assert r["cost"]["usd"] == 0 and r["llm_calls"] == []


def test_databricks_turns_and_embedding_are_costed(offline, monkeypatch):
    import requests

    monkeypatch.setenv("DATABRICKS_HOST", "https://example.cloud.databricks.com")
    monkeypatch.setenv("DATABRICKS_TOKEN", "test-token")
    cite = "[CLAUDE.md § CLAUDE.md — Outage Prediction Demo Rules > Source of Truth]"
    events = [
        {"type": "response.output_item.done", "custom_outputs": {"llm_call": {
            "turn": 1, "model": "databricks-meta-llama-3-3-70b-instruct", "input_tokens": 2000, "output_tokens": 40,
            "tokens_estimated": False, "decision": "tool calls: search_app_docs"}},
         "item": {"type": "function_call", "call_id": "c1", "name": "search_app_docs",
                  "arguments": '{"query": "source of truth"}'}},
        {"type": "response.output_item.done", "item": {"type": "function_call_output", "call_id": "c1",
                                                       "output": json.dumps([{"citation": cite, "text": "..."}])}},
        {"type": "response.output_text.delta", "item_id": "m1", "delta": f"BUILD_SPEC.md {cite}."},
        {"type": "response.output_item.done", "custom_outputs": {"llm_call": {
            "turn": 2, "model": "databricks-meta-llama-3-3-70b-instruct", "input_tokens": 5000, "output_tokens": 200,
            "tokens_estimated": False, "decision": "wrote the answer"}},
         "item": {"type": "message", "id": "m1", "content": [{"type": "output_text", "text": f"BUILD_SPEC.md {cite}."}]}},
    ]

    class Resp:
        status_code = 200

        def iter_lines(self):
            for ev in events:
                yield f"data: {json.dumps(ev)}"

    monkeypatch.setattr(requests, "post", lambda url, **kw: Resp())
    out = list(assistant.ask_stream("Where is the source of truth?"))
    steps = {e["id"]: e for e in out if e["event"] == "step"}
    assert steps["llm-1"]["data"]["llm"]["usd"] == pytest.approx((2000 * 0.5 + 40 * 1.5) / 1e6, rel=0.01)
    assert steps["tool-c1"]["data"]["llm"]["label"].startswith("GTE Large")
    assert steps["generate"]["data"]["llm"]["output_tokens"] == 200
    res = out[-1]["result"]
    assert len(res["llm_calls"]) == 3 and res["cost"]["usd"] > 0 and res["backend"] == "databricks"


def test_pricing_route(client):
    r = client.get("/api/assistant/pricing").json()
    assert {m["model"] for m in r["models"]} >= {"claude-sonnet-5-5", "databricks-meta-llama-3-3-70b-instruct"}
    assert all(m["source"].startswith("https://") for m in r["models"])
