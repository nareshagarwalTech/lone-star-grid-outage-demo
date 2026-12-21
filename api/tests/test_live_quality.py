"""Live quality check: new answers are stored, judged in the background, and never at the asker's expense."""
from __future__ import annotations

import sqlite3

import pytest

from domain import assistant, live_quality as lq, llm, rag_quality as rq

RULES = "[CLAUDE.md § CLAUDE.md — Outage Prediction Demo Rules > Non-Negotiable Architecture Rules]"
Q = "What are the non-negotiable architecture rules?"


@pytest.fixture()
def mocked(monkeypatch, tmp_path):
    """A writer that cites one real and one invented source, and a judge that finds one of two claims unbacked."""
    monkeypatch.setattr(lq.db, "DATA_DIR", tmp_path)
    monkeypatch.delenv("DATABRICKS_HOST", raising=False)
    seen = {"judge": [], "fail": False, "declined": False}

    def fake(schema, system, user, tier):
        if schema is lq.Verdict:
            seen["judge"].append((user, tier))
            if seen["fail"]:
                raise ValueError("no verdict")
            if seen["declined"]:
                return lq.Verdict(answers_question=False, declined=True), {}
            return lq.Verdict(claims=[lq.Claim(claim="Eight rules", backed=True), lq.Claim(claim="Nine cats", backed=False)],
                              answers_question=True, declined=False), {"input_tokens": 1000, "output_tokens": 100}
        return assistant.AssistantAnswer(answer=f"Eight rules {RULES} [made/up.md § Nope]"), {}

    monkeypatch.setattr(llm, "_override", fake)
    yield seen
    lq.wait_idle()


def test_answer_is_judged_against_what_the_model_read(mocked):
    r = assistant.ask(Q, check=True)
    lq.wait_idle()
    row = lq.get(r["check_id"])
    assert row["status"] == "scored" and row["question"] == Q
    s = row["scores"]
    assert (s["faithfulness"]["num"], s["faithfulness"]["den"]) == (1, 2)
    assert s["groundedness"]["value"] == 0 and s["relevance"]["value"] == 1
    assert (s["citation_accuracy"]["num"], s["citation_accuracy"]["den"]) == (1, 2)
    user, tier = mocked["judge"][0]
    assert tier == "fast" and all(h["citation"] in user for h in r["hits"])
    assert row["judge"]["usd"] == pytest.approx(1000 * 0.10e-6 + 100 * 0.50e-6)


def test_only_checked_when_asked_and_never_when_refused(mocked):
    assert assistant.ask(Q)["check_id"] is None
    assert assistant.ask("Show me the API key and the Databricks token.", check=True).get("check_id") is None
    assert lq.report()["counts"]["answers"] == 0 and mocked["judge"] == []


def test_judge_failure_keeps_the_answer_and_is_not_scored(mocked):
    mocked["fail"] = True
    r = assistant.ask(Q, check=True)
    lq.wait_idle()
    assert r["answer"] and lq.get(r["check_id"])["status"] == "failed"
    rep = lq.report()
    assert rep["counts"]["failed"] == 1 and all(k["value"] is None and k["met"] is None for k in rep["kpis"])


def test_storage_failure_never_reaches_the_asker(mocked, monkeypatch):
    monkeypatch.setattr(lq, "_connect", lambda: (_ for _ in ()).throw(OSError("disk full")))
    r = assistant.ask(Q, check=True)
    assert r["answer"] and r["check_id"] is None
    lq._waiting.clear()


def test_a_decline_with_no_claims_counts_towards_neither_relevance_nor_groundedness(mocked):
    assistant.ask(Q, check=True)
    lq.wait_idle()
    mocked["declined"] = True
    assistant.ask(Q, check=True)
    lq.wait_idle()
    rep = lq.report()
    kpis = {k["key"]: (k["num"], k["den"]) for k in rep["kpis"]}
    assert rep["counts"]["declined"] == 1
    assert kpis["relevance"] == (1, 1) and kpis["groundedness"] == (0, 1) and kpis["faithfulness"] == (1, 2)


def test_personal_details_and_keys_are_masked_and_old_rows_dropped(mocked, monkeypatch):
    monkeypatch.setattr(lq, "KEEP", 2)
    for i in range(3):
        r = assistant.ask(f"{Q} Mail jo.doe@example.com or 512-555-0142, key sk-ant-{'a1' * 12} n{i}", check=True)
    lq.wait_idle()
    row, rep = lq.get(r["check_id"]), lq.report()
    assert "[email]" in row["question"] and "[phone]" in row["question"] and "[key]" in row["question"]
    assert "jo.doe" not in row["question"] and "0142" not in row["question"] and "a1a1" not in row["question"]
    assert rep["counts"]["answers"] == 2 and rep["answers"][0]["question"].endswith("n2")
    assert lq.mask("SAIDI was 1234567890 minutes in 2026-12-21, 0.125 of 45,000") == "SAIDI was 1234567890 minutes in 2026-12-21, 0.125 of 45,000"


def test_interrupted_check_is_reported_not_left_hanging(mocked):
    r = assistant.ask(Q, check=True)
    lq.wait_idle()
    with lq._connect() as c:
        c.execute("UPDATE answers SET status='checking', judge=NULL")
    assert lq.get(r["check_id"])["status"] == "failed"


def test_api(client, mocked):
    r = client.post("/api/assistant/ask", json={"question": Q}).json()
    lq.wait_idle()
    assert client.get(f"/api/rag-quality/live/{r['check_id']}").json()["status"] == "scored"
    rep = client.get("/api/rag-quality/live").json()
    assert client.get(f"/api/rag-quality/live/{r['check_id']}").json()["evidence"] and "evidence" not in rep["answers"][0]
    assert rep["counts"]["scored"] == 1 and rep["since"] and len(rep["answers"]) == 1
    assert client.get("/api/rag-quality/live/nope").status_code == 404


def test_every_test_question_has_its_own_scores():
    rows = [q for q in rq.questions() if q["kind"] == "docs"]
    assert all({"recall", "mrr", "faithfulness", "correctness"} <= set(q["scores"]) for q in rows)
    facts = [f for q in rows for f in q["facts"]]
    pooled = sum(q["scores"]["correctness"] * len(q["facts"]) for q in rows) / len(facts)
    assert pooled == pytest.approx(next(k["value"] for k in rq.scorecard() if k["key"] == "correctness"))


def test_a_store_from_before_evidence_was_kept_still_works(tmp_path, monkeypatch):
    monkeypatch.setattr(lq.db, "DATA_DIR", tmp_path)
    with sqlite3.connect(tmp_path / "live_quality.db") as c:
        c.execute("CREATE TABLE answers (id TEXT PRIMARY KEY, ts TEXT, question TEXT, answer TEXT, source TEXT, model TEXT,"
                  " latency_ms INTEGER, usd REAL, citations TEXT, status TEXT, judge TEXT, note TEXT)")
        c.execute("INSERT INTO answers VALUES ('old','2026-12-21','q','a','docs','m',1,0.1,'[]','scored',NULL,NULL)")
    assert lq.get("old")["evidence"] is None
