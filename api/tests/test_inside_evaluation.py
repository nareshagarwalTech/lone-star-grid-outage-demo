"""The evaluation layer: its numbers add up, its planted statements are what they claim to be, and the judge gets what it gets live."""
from __future__ import annotations

import re
from pathlib import Path

import pytest

from domain import assistant, live_quality as lq, llm, rag_quality as rq
from inside import evaluation as ev

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture()
def judge(monkeypatch):
    seen = []

    def fake(schema, system, user, tier):
        seen.append((system, user, tier))
        return lq.Verdict(claims=[lq.Claim(claim="x", backed="GPU" not in user.split("<answer>")[1])], answers_question=True,
                          declined=False), {"input_tokens": 1000, "output_tokens": 100}

    monkeypatch.setattr(llm, "_override", fake)
    monkeypatch.setattr(ev, "_exam", None)
    return seen


def test_scores_are_the_ones_on_rag_quality_and_sit_inside_their_range():
    o, card = ev.overview(), {r["key"]: r for r in rq.scorecard()}
    for r in o["scorecard"]:
        assert r["value"] == card[r["key"]]["value"]
        if r["low"] is not None:
            assert 0 <= r["low"] <= r["value"] <= r["high"] <= 1
    f = o["facts"]
    assert sum(f.values()) == card["recall"]["den"]
    assert f["found_stated"] + f["found_unstated"] == card["recall"]["num"]
    assert f["found_stated"] + f["missed_stated"] == card["correctness"]["num"]


def test_compare_matches_the_reranker_test():
    for mine, theirs in zip(ev.compare()["sets"], rq.reranker_test()["sets"]):
        for side in ("off", "on"):
            assert sum(r[side]["mrr"] for r in mine["rows"]) / len(mine["rows"]) == pytest.approx(theirs[side]["mrr"])
            assert sum(r[side]["found"] for r in mine["rows"]) / theirs["facts"] == pytest.approx(theirs[side]["recall"])


def test_statements_come_from_the_recorded_answers():
    rows = ev._statements()
    assert len(rows) == 20 and len({s["question"] for s in rows.values()}) == 20
    changed = [s for s in rows.values() if s["changed"]]
    assert len(changed) == 10 and all(s["kind"] and s["why"] and s["text"] != s["claim"] for s in changed)
    key = {r["id"]: r for r in ev.key()["rows"]}  # raises if a claim is no longer in the recorded run
    assert not any(key[s["id"]]["backed"] for s in changed)
    assert [i for i, r in key.items() if not r["backed"] and not r["changed"]] == ["S09"]


def test_answers_the_page_talks_about_still_show_what_it_says():
    rows = {q["id"]: q for q in rq.questions()}
    assert rows["D04"]["scores"]["faithfulness"] == 1 and rows["D04"]["scores"]["correctness"] == 0
    assert any(f["stated"] and not f["found"] for f in rows["D07"]["facts"])
    assert rows["D26"]["judge"]["unsupported"]


def test_labelling_is_blind():
    shown = ev.statements()
    assert all(set(s) == {"id", "question", "text"} for s in shown["statements"])
    p = ev.passages("S19")
    assert set(p) == {"id", "words", "passages"} and len(p["passages"]) == rq.PRODUCTION["k"]
    assert [c["shared"] for c in p["passages"]] == sorted((c["shared"] for c in p["passages"]), reverse=True)


def test_judge_reads_what_the_live_check_reads(judge, monkeypatch, tmp_path):
    monkeypatch.setattr(lq.db, "DATA_DIR", tmp_path)
    ev.judge_one("S19", "It runs on a CPU")
    system, user, tier = judge[-1]
    assert system == ev.judge_about()["prompt"] and tier == "fast"
    hits = assistant.search(next(q["q"] for q in rq.labelled_set() if q["id"] == "D21"), 6)
    assert "\n\n".join(f"{h['citation']}\n{h['text'][:1600]}" for h in hits) in user


def test_exam_is_run_once_and_shared(judge):
    first = ev.exam()
    assert len(judge) == 20 and {r["id"]: r["backed"] for r in first["rows"]}["S19"] is False
    assert ev.exam() is first and len(judge) == 20


def test_sql_scores_the_result_and_not_the_wording(seeded):
    for n in range(8):
        got = {t["id"]: t["same"] for t in ev.sql(n)["tries"]}
        assert got.pop("generated") is True and not any(got.values())
    assert ev.sql(8) is None


def test_api(client, judge):
    for path in ("", "/compare", "/judge", "/statements", "/key", "/question?id=D07", "/passages?id=S01", "/sql/2"):
        assert client.get(f"/api/inside/evaluation{path}").status_code == 200, path
    for path in ("/question?id=S01", "/passages?id=nope", "/sql/99"):
        assert client.get(f"/api/inside/evaluation{path}").status_code == 404, path
    assert client.post("/api/inside/evaluation/judge", json={"id": "S19", "text": "On a GPU"}).json()["backed"] is False
    assert client.post("/api/inside/evaluation/judge", json={"id": "zz", "text": "On a GPU"}).status_code == 404


def test_without_a_key_the_judge_says_so(client, monkeypatch):
    monkeypatch.setattr(llm, "mode", lambda: "offline")
    assert client.post("/api/inside/evaluation/exam").status_code == 409


def test_every_build_check_named_on_the_page_exists():
    named = re.findall(r'test: "(\w+)::(\w+)"', (ROOT / "web/lib/insideEvaluation.ts").read_text())
    assert len(named) >= 6
    for file, test in named:
        assert f"def {test}(" in (ROOT / "api/tests" / f"{file}.py").read_text(), test
