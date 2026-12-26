"""The evaluation layer: where the test questions come from, how sure each score is, and how far to trust the judge.

The scores themselves come from domain/rag_quality.py, so this page and RAG Quality can never disagree. Only `judge_one`
and `exam` call Claude. Nothing here stores what a visitor types or how a person labels a statement.
"""
from __future__ import annotations

import json
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

from domain import failures, live_quality, llm, planner_eval, rag_quality as rq, text_to_sql
from domain.text_to_sql_eval import SQL_EVAL_QUESTIONS

HERE = Path(__file__).parent
SAVED_EXAM = HERE / "evaluation_exam.json"  # written by record_judge_exam.py from a real run
DRAWS = 2000
EXAM_REUSE_S = 6 * 3600

# Runs without an error and looks right, but joins every line to its outages first, so customers are counted many times.
WRONG_SQL = {2: "SELECT s.zone, SUM(s.customers) FROM silver.silver_outages o JOIN silver.silver_segments s USING (segment_id) GROUP BY 1"}


class NoJudge(RuntimeError):
    pass


# ------------------------------------------------------------------ the questions and their scores


def _answers() -> dict[str, dict]:
    return {a["id"]: a for a in rq.recorded_run()["answers"]}


@lru_cache(maxsize=1)
def _ranges() -> dict[str, tuple[float, float]]:
    """How far each score moves when the same number of questions is drawn again, with repeats, from the ones we have.
    Whole questions are drawn, because the facts and claims of one question stand or fall together."""
    by_id, rows = _answers(), {q["id"]: q for q in rq.questions() if q["kind"] == "docs"}
    parts: dict[str, list[tuple[float, float]]] = {k: [] for k in (
        "recall", "precision", "hit_rate", "mrr", "ndcg", "faithfulness", "groundedness", "correctness", "relevance", "citation_accuracy")}
    for i, r in rows.items():
        s, j = r["scores"], by_id[i]["judge"]
        backed, claims = rq._backed(j)
        parts["recall"].append((sum(f["found"] for f in r["facts"]), len(r["facts"])))
        parts["precision"].append((sum(bool(c["facts"]) for c in r["chunks"]), len(r["chunks"])))
        parts["hit_rate"].append((float(s["mrr"] > 0), 1))
        parts["mrr"].append((s["mrr"], 1))
        parts["ndcg"].append((s["ndcg"], 1))
        parts["faithfulness"].append((backed, claims))
        parts["groundedness"].append((float(backed == claims), 1))
        parts["correctness"].append((sum(j["facts_stated"]), len(j["facts_stated"])))
        parts["relevance"].append((float(j["answers_question"]), 1))
        parts["citation_accuracy"].append((sum(c["verified"] for c in by_id[i]["citations"]), len(by_id[i]["citations"])))
    draws = np.random.default_rng(42).integers(0, len(rows), (DRAWS, len(rows)))
    out = {}
    for key, pairs in parts.items():
        num, den = np.array(pairs, dtype=float).T
        low, high = np.percentile(num[draws].sum(axis=1) / den[draws].sum(axis=1), [2.5, 97.5])
        out[key] = (float(low), float(high))
    return out


def overview() -> dict:
    run, ranges = rq.recorded_run(), _ranges()
    card = [{**r, "low": ranges[r["key"]][0], "high": ranges[r["key"]][1]} if r["key"] in ranges else {**r, "low": None, "high": None}
            for r in rq.scorecard()]
    facts = [f for q in rq.questions() if q["kind"] == "docs" for f in q["facts"]]
    planner = json.loads(planner_eval.FILE.read_text(encoding="utf-8"))
    return {
        "scorecard": card, "k": rq.PRODUCTION["k"],
        "run": {"date": run["run"]["date"], "model": run["answers"][0]["model"], "judge": run["run"]["judge"]},
        "questions": [{"id": q["id"], "q": q["q"], "kind": q["kind"], "facts": len(q.get("facts", []))} for q in rq.labelled_set()],
        "held_out": {"questions": len(rq.held_out_questions()), "facts": sum(len(q["facts"]) for q in rq.held_out_questions())},
        # Of the facts a full answer needs: was it in the passages, and is it in the answer?
        "facts": {f"{a}_{b}": sum(f["found"] == (a == "found") and f["stated"] == (b == "stated") for f in facts)
                  for a in ("found", "missed") for b in ("stated", "unstated")},
        "sql": {"right": sum(q["correct"] for q in rq.sql_run()["questions"]), "date": rq.sql_run()["date"],
                "questions": [q["q"] for q in rq.sql_run()["questions"]]},
        "planner": {"date": planner["recorded_at"][:10], "model": planner["model"], "summary": planner["summary"],
                    "runs": [{"id": r["id"], "goal": r["goal"], "should_end": r["ends"], **{k: r["score"][k] for k in (
                        "ends", "ended_as_expected", "understood", "path", "usd", "comparison")}} for r in planner["runs"]]},
    }


def question(question_id: str) -> dict | None:
    """One labelled question from its answer key to its verdicts."""
    if (t := rq.trace(question_id)) is None:
        return None
    a = _answers()[question_id]
    return {**t, "answer": a["answer"], "citations": a["citations"], "answers_question": a["judge"]["answers_question"]}


@lru_cache(maxsize=1)
def compare() -> dict:
    """The second ranking step off and on, question by question, because an average hides who lost."""
    base, out = {k: v for k, v in rq.PRODUCTION.items() if k != "rerank"}, []
    for name, held_out in (("tuned", False), ("held_out", True)):
        p = rq._prepared(held_out)
        off, on = (rq._score_all(p, **base, rerank=x)[1] for x in (False, True))
        out.append({"set": name, "rows": [
            {"id": q["id"], "q": q["q"], "facts": len(q["facts"]), "off": _brief(a), "on": _brief(b)}
            for q, a, b in zip(p["questions"], off, on)]})
    return {"sets": out}


def _brief(s: dict) -> dict:
    return {"found": sum(s["facts_found"]), "first": s["first_useful_rank"], "mrr": s["mrr"]}


# ------------------------------------------------------------------ questions about numbers


def sql(n: int) -> dict | None:
    """The reference query and the recorded generated one, both run now, and a wrong query where one is prepared."""
    recorded = rq.sql_run()["questions"]
    if not 0 <= n < len(recorded):
        return None
    reference = next(x["sql"] for x in SQL_EVAL_QUESTIONS if x["q"] == recorded[n]["q"])

    def ran(query: str) -> dict:
        r = text_to_sql.run(text_to_sql.validate(query))
        return {"sql": query, "columns": r["columns"], "rows": r["rows"], "row_count": r["row_count"]}

    right = ran(reference)
    tries = [("generated", recorded[n]["sql"])] + ([("wrong", WRONG_SQL[n])] if n in WRONG_SQL else [])
    return {"q": recorded[n]["q"], "reference": right,
            "tries": [{"id": k, **(got := ran(q)), "same": text_to_sql.rows_equal(right, got)} for k, q in tries]}


# ------------------------------------------------------------------ the judge, and who checks it


@lru_cache(maxsize=1)
def _statements() -> dict[str, dict]:
    rows = json.loads((HERE / "evaluation_statements.json").read_text(encoding="utf-8"))["statements"]
    return {r["id"]: {**r, "text": r.get("text", r["claim"]), "changed": "text" in r} for r in rows}


def statements() -> dict:
    """The statements without saying which were changed, so a person can label them blind."""
    asked = {q["id"]: q["q"] for q in rq.labelled_set()}
    return {"statements": [{"id": s["id"], "question": asked[s["question"]], "text": s["text"]} for s in _statements().values()],
            "changed": sum(s["changed"] for s in _statements().values())}


STOP = {"that", "this", "with", "from", "they", "their", "only", "once", "after", "before", "every", "because", "about", "into", "each"}


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9_]+", text.lower()) if (len(w) > 3 or w.isdigit()) and w not in STOP}


def passages(statement_id: str) -> dict | None:
    """What the answer was written from, with the passages that share most words with the statement first."""
    s = _statements().get(statement_id)
    if s is None:
        return None
    words = _words(s["text"])
    out = [{"source": c["source"], "section": c["section"], "text": c["text"].split("\n", 1)[1],
            "shared": len(words & _words(c["text"]))} for c in rq.trace(s["question"])["chunks"]]
    return {"id": s["id"], "words": sorted(words), "passages": sorted(out, key=lambda c: -c["shared"])}


def key() -> dict:
    """Which statements were changed, and what the recorded judge said about the ones that were not."""
    by_id, out = _answers(), []
    for s in _statements().values():
        claim = next(c for c in by_id[s["question"]]["judge"]["claims"] if c["claim"] == s["claim"])
        out.append({"id": s["id"], "changed": s["changed"], "kind": s.get("kind"), "claim": s["claim"],
                    "backed": claim["backed"] and not s["changed"], "why": s.get("why") or claim.get("why")})
    return {"rows": out}


def judge_about() -> dict:
    return {"prompt": live_quality.JUDGE_SYSTEM, "available": llm.mode() in {"live", "mock"}, "model": llm.model_id("fast"),
            "small_exam": failures.judge_status()["result"], "exam": _exam or saved_exam()}


def _evidence(question_id: str) -> str:
    """The same text and layout that the live check gives the judge (assistant._stream_local); a test compares them."""
    return "\n\n".join(f"[{c['source']} § {c['section']}]\n{c['text'].split(chr(10), 1)[1]}" for c in rq.trace(question_id)["chunks"])


def _verdict(s: dict, text: str) -> dict:
    asked = next(q["q"] for q in rq.labelled_set() if q["id"] == s["question"])
    v = live_quality.judge(asked, [], text, _evidence(s["question"]))
    return {"claims": v["claims"], "backed": bool(v["claims"]) and all(c["backed"] for c in v["claims"]), "usd": v["usd"] or 0.0,
            "ms": v["ms"], "model": v["model"]}


def _need_judge() -> None:
    if llm.mode() not in {"live", "mock"}:
        raise NoJudge("The judge needs a Claude key on the server.")


def judge_one(statement_id: str, text: str) -> dict | None:
    """One statement, as given or reworded by the visitor, read by the same judge that checks new answers."""
    _need_judge()
    s = _statements().get(statement_id)
    return None if s is None else _verdict(s, text.strip())


_exam: dict | None = None
_exam_lock = threading.Lock()


def exam() -> dict:
    """All statements through the judge. One paid run serves everyone for some hours."""
    global _exam
    _need_judge()
    with _exam_lock:
        if _exam and time.time() - _exam["at"] < EXAM_REUSE_S:
            return _exam

        def one(s: dict) -> dict:
            try:
                return {"id": s["id"], **_verdict(s, s["text"])}
            except Exception as e:  # one lost call must not lose the others; it is shown as not judged
                return {"id": s["id"], "claims": [], "backed": None, "usd": 0.0, "ms": None, "model": None, "error": type(e).__name__}

        with ThreadPoolExecutor(4) as pool:
            rows = list(pool.map(one, _statements().values()))
        if all(r["backed"] is None for r in rows):
            raise NoJudge("Claude did not answer any of the judge's calls. Try again later.")
        _exam = {"at": time.time(), "ran_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "saved": False,
                 "model": llm.model_id("fast"), "usd": round(sum(r["usd"] for r in rows), 5), "rows": rows}
        return _exam


def saved_exam() -> dict | None:
    """The recorded run, as long as it was about the statements shown now."""
    if not SAVED_EXAM.is_file():
        return None
    run = json.loads(SAVED_EXAM.read_text(encoding="utf-8"))
    texts = {i: s["text"] for i, s in _statements().items()}
    return {**{k: v for k, v in run.items() if k != "texts"}, "saved": True} if run["texts"] == texts else None
