"""RAG quality scores for Ask Lone Star Grid: is the right text found, and does the answer stick to it?

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Two inputs, both committed next to this file:
  * rag_quality_set.json  - labelled questions: the facts a full answer needs, and the patterns that prove a chunk
                            holds each fact. A chunk is "useful" when it holds at least one expected fact.
  * rag_quality_run.json  - one recorded run of the live assistant over those questions, with the judge's verdicts.

Retrieval scores are recomputed here from the running index, so they can be re-scored for any k, keyword/semantic mix
or RRF constant without an LLM call. Answer scores belong to the recorded run and do not move with those settings.
"""
from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.preprocessing import normalize

from domain import assistant, prebuilt
from domain.rag import RRF_K, HybridIndex, _tok
from domain.rerank import POOL, WEIGHTS, Reranker

HERE = Path(__file__).parent
READ_CHARS = 1600  # the assistant passes at most this much of each chunk to the model
MAX_K = 12  # the assistant's own cap
PRODUCTION = {"k": 6, "keyword_weight": 0.5, "rrf_k": RRF_K, "rerank": True}
METHODS = {"hybrid": 0.5, "keyword": 1.0, "semantic": 0.0}

# Starting targets, chosen for this demo. They are a release bar to argue about, not an industry standard.
TARGETS: dict[str, tuple[str, float]] = {
    "recall": (">=", 0.90), "precision": (">=", 0.40), "hit_rate": (">=", 0.95), "mrr": (">=", 0.70),
    "ndcg": (">=", 0.70), "faithfulness": (">=", 0.95), "groundedness": (">=", 0.95), "correctness": (">=", 0.90),
    "relevance": (">=", 0.95), "citation_accuracy": (">=", 0.95), "refusal": (">=", 1.0),
    "p50_ms": ("<=", 6000), "p95_ms": ("<=", 10000), "usd_per_answer": ("<=", 0.02), "usd_per_correct": ("<=", 0.03),
}


def _load(name: str) -> dict[str, Any]:
    return json.loads((HERE / name).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def labelled_set() -> list[dict]:
    return _load("rag_quality_set.json")["questions"]


@lru_cache(maxsize=1)
def recorded_run() -> dict[str, Any]:
    return _load("rag_quality_run.json")


def docs_questions() -> list[dict]:
    return [q for q in labelled_set() if q["kind"] == "docs"]


# ------------------------------------------------------------------ retrieval


def _as_read(chunk: dict, read_chars: int = READ_CHARS) -> str:
    """What a chunk is checked on: its path, its section title and the part of its text the model reads."""
    return f"{chunk['source_path']} {chunk['section']}\n{chunk['text'][:read_chars]}"


def evidence_matrix(chunks: list[dict], questions: list[dict], read_chars: int = READ_CHARS) -> list[np.ndarray]:
    """Per question, a (facts x chunks) bool matrix: does this chunk hold this fact in the text the model reads?"""
    seen = [_as_read(c, read_chars) for c in chunks]
    out = []
    for q in questions:
        rows = []
        for f in q["facts"]:
            pats = [re.compile(p) for p in f["evidence"]]
            rows.append([all(p.search(t) for p in pats) for t in seen])
        out.append(np.array(rows, dtype=bool))
    return out


def rank_arrays(index: HybridIndex, query: str) -> tuple[np.ndarray, np.ndarray]:
    """1-based keyword and semantic rank of every chunk, exactly as HybridIndex.search ranks them."""
    bm = index.bm25.get_scores(_tok(query))
    sem = (index.doc_vecs @ normalize(index.svd.transform(index.tfidf.transform([query]))).T).ravel()
    ranks = []
    for scores in (bm, sem):
        r = np.empty(len(scores), dtype=np.int32)
        r[np.argsort(-scores, kind="stable")] = np.arange(1, len(scores) + 1)
        ranks.append(r)
    return ranks[0], ranks[1]


def fuse(bm: np.ndarray, sem: np.ndarray, keyword_weight: float, rrf_k: int, k: int, rerank: bool = False,
         query: str = "", reranker: Reranker | None = None) -> np.ndarray:
    """Top-k chunk positions by weighted RRF, then the assistant's second ranking stage when `rerank` is on.
    Weight 0.5 is the assistant's own equal-weight fusion."""
    score = 2 * keyword_weight / (rrf_k + bm) + 2 * (1 - keyword_weight) / (rrf_k + sem)
    order = np.lexsort((np.arange(len(score)), -score))
    if not rerank:
        return order[:k]
    pool = [int(i) for i in order[:POOL]]
    again = (reranker or assistant._build_reranker()).order(query, pool, {i: score[i] * (rrf_k + 1) / 2 for i in pool})
    return np.concatenate([[i for i, _, _ in again], order[POOL:]]).astype(int)[:k]


def dcg(gains) -> float:
    return float(sum(g / math.log2(i + 2) for i, g in enumerate(gains)))


def score_question(evidence: np.ndarray, top: np.ndarray) -> dict[str, Any]:
    """evidence is (facts x chunks); top is the retrieved chunk positions in order."""
    gains = evidence.sum(axis=0)
    got = gains[top]
    ideal = np.sort(gains)[::-1][: len(top)]
    first = next((i + 1 for i, g in enumerate(got) if g > 0), None)
    found = evidence[:, top].any(axis=1)
    best = dcg(ideal)
    return {"facts_found": found.tolist(), "useful": [bool(g) for g in got], "first_useful_rank": first,
            "recall": float(found.mean()), "precision": float((got > 0).mean()), "hit_rate": float(first is not None),
            "mrr": 1 / first if first else 0.0, "ndcg": dcg(got) / best if best else 0.0}


def aggregate(per_q: list[dict]) -> dict[str, float]:
    """Recall and precision pool all facts and chunks; the ranking scores average over questions."""
    facts = [f for p in per_q for f in p["facts_found"]]
    useful = [u for p in per_q for u in p["useful"]]
    n = len(per_q)
    return {"recall": sum(facts) / len(facts), "precision": sum(useful) / len(useful),
            "hit_rate": sum(p["hit_rate"] for p in per_q) / n, "mrr": sum(p["mrr"] for p in per_q) / n,
            "ndcg": sum(p["ndcg"] for p in per_q) / n}


def held_out_questions() -> list[dict]:
    return _load("rag_quality_holdout.json")["questions"]


@lru_cache(maxsize=2)
def ranks(held_out: bool = False) -> dict[str, Any]:
    """Per question: which chunk holds which fact, and every chunk's keyword and meaning rank."""
    def build() -> dict[str, Any]:
        chunks, idx = assistant.corpus()["chunks"], assistant.index()
        qs = held_out_questions() if held_out else docs_questions()
        return {"evidence": evidence_matrix(chunks, qs), "ranks": [rank_arrays(idx, q["q"]) for q in qs]}

    return prebuilt.get("ranks_held_out" if held_out else "ranks_tuned", build)


@lru_cache(maxsize=2)
def _prepared(held_out: bool = False) -> dict[str, Any]:
    chunks = assistant.corpus()["chunks"]
    return {"chunks": chunks, "questions": held_out_questions() if held_out else docs_questions(), **ranks(held_out),
            "read": np.array([min(len(c["text"]), READ_CHARS) for c in chunks])}


def _backed(judge: dict) -> tuple[int, int]:
    """(claims backed, claims made) of one recorded answer."""
    return sum(c["backed"] for c in judge["claims"]), len(judge["claims"])


def all_backed(judge: dict) -> bool:
    return all(c["backed"] for c in judge["claims"])


def _score_all(p: dict, k: int, keyword_weight: float, rrf_k: int,
               rerank: bool) -> tuple[list[np.ndarray], list[dict]]:
    tops = [fuse(bm, sem, keyword_weight, rrf_k, k, rerank, q["q"]) for q, (bm, sem) in zip(p["questions"], p["ranks"])]
    return tops, [score_question(e, t) for e, t in zip(p["evidence"], tops)]


def retrieval(k: int = PRODUCTION["k"], keyword_weight: float = PRODUCTION["keyword_weight"],
              rrf_k: int = PRODUCTION["rrf_k"], rerank: bool = PRODUCTION["rerank"]) -> dict[str, Any]:
    """Re-score search on every labelled question with these settings. No LLM call."""
    if not 1 <= k <= MAX_K:
        raise ValueError(f"k must be between 1 and {MAX_K}")
    if not 0 <= keyword_weight <= 1:
        raise ValueError("keyword_weight must be between 0 and 1")
    if not 1 <= rrf_k <= 200:
        raise ValueError("rrf_k must be between 1 and 200")
    p = _prepared()
    tops, per_q = _score_all(p, k, keyword_weight, rrf_k, rerank)
    return {
        "settings": {"k": k, "keyword_weight": keyword_weight, "rrf_k": rrf_k, "rerank": rerank},
        "scores": aggregate(per_q),
        "facts_found": sum(sum(q["facts_found"]) for q in per_q),
        "facts_total": sum(len(q["facts_found"]) for q in per_q),
        "avg_chars_read": round(float(np.mean([p["read"][t].sum() for t in tops]))),
        "questions": [{"id": q["id"], "recall": s["recall"], "first_useful_rank": s["first_useful_rank"],
                       "facts_found": s["facts_found"]} for q, s in zip(p["questions"], per_q)],
    }


@lru_cache(maxsize=4)
def facts_found(k: int) -> list[tuple[dict[str, Any], list[bool]]]:
    """Every labelled question, tuned and held out, with which of its facts are in the top k passages today."""
    out = []
    for held_out in (False, True):
        p = _prepared(held_out)
        _, scores = _score_all(p, k, PRODUCTION["keyword_weight"], PRODUCTION["rrf_k"], PRODUCTION["rerank"])
        out += [(q, [bool(ok) for ok in s["facts_found"]]) for q, s in zip(p["questions"], scores)]
    return out


@lru_cache(maxsize=1)
def sweeps() -> dict[str, Any]:
    return prebuilt.get("sweeps", _sweeps)


def _sweeps() -> dict[str, Any]:
    p = _prepared()

    def at(k: int, w: float, c: int) -> dict[str, float]:
        return aggregate(_score_all(p, k, w, c, PRODUCTION["rerank"])[1])

    k0, w0, c0 = PRODUCTION["k"], PRODUCTION["keyword_weight"], PRODUCTION["rrf_k"]
    return {
        "by_k": [{"k": k, **{m: at(k, w, c0) for m, w in METHODS.items()}} for k in range(1, MAX_K + 1)],
        "by_weight": [{"keyword_weight": w / 10, **at(k0, w / 10, c0)} for w in range(11)],
        "by_rrf_k": [{"rrf_k": c, **at(k0, w0, c)} for c in (1, 10, 30, 60, 100, 200)],
        "offline": _load("rag_quality_sweeps.json"),
    }


@lru_cache(maxsize=1)
def reranker_test() -> dict[str, Any]:
    """The same settings with the reranker off and on, for the questions it was tuned on and the ones it was not."""
    return prebuilt.get("reranker_test", _reranker_test)


def _reranker_test() -> dict[str, Any]:
    base = {k: v for k, v in PRODUCTION.items() if k != "rerank"}
    out = []
    for name, held_out in (("tuned", False), ("held_out", True)):
        p = _prepared(held_out)
        out.append({"set": name, "questions": len(p["questions"]),
                    "facts": sum(len(q["facts"]) for q in p["questions"]),
                    **{key: aggregate(_score_all(p, **base, rerank=on)[1]) for key, on in (("off", False), ("on", True))}})
    return {"sets": out, "pool": POOL, "weights": WEIGHTS, "about": _load("rag_quality_holdout.json")["about"],
            "held_out": [{"id": q["id"], "q": q["q"], "facts": s["facts_found"], "first_useful_rank": s["first_useful_rank"]}
                         for q, s in zip(held_out_questions(), _score_all(_prepared(True), **PRODUCTION)[1])]}


# ------------------------------------------------------------------ answers


def percentile(values: list[float], q: float) -> float:
    return float(np.percentile(values, q))


def _ratio(num: float, den: float) -> dict[str, float]:
    return {"value": num / den if den else 0.0, "num": num, "den": den}


def _met(key: str, value: float) -> bool:
    op, target = TARGETS[key]
    return value >= target if op == ">=" else value <= target


def scorecard() -> list[dict[str, Any]]:
    """Every KPI with its numerator, denominator, target and how it was measured (exact / judged / measured)."""
    by_id = {a["id"]: a for a in recorded_run()["answers"]}
    docs = [by_id[q["id"]] for q in docs_questions()]
    declines = [a for a in by_id.values() if "declined" in a["judge"]]
    r = retrieval()
    s, n = r["scores"], len(docs)
    slots = n * PRODUCTION["k"]
    backed, claims = (sum(x) for x in zip(*(_backed(a["judge"]) for a in docs)))
    stated = [f for a in docs for f in a["judge"]["facts_stated"]]
    cites = [c["verified"] for a in docs for c in a["citations"]]
    fully_correct = sum(all(a["judge"]["facts_stated"]) and all_backed(a["judge"]) for a in docs)
    usd, ms = sum(a["usd"] for a in docs), [a["latency_ms"] for a in docs]
    rows: list[tuple[str, str, str, dict[str, float]]] = [
        ("recall", "retrieval", "exact", _ratio(r["facts_found"], r["facts_total"])),
        ("precision", "retrieval", "exact", _ratio(round(s["precision"] * slots), slots)),
        ("hit_rate", "retrieval", "exact", _ratio(round(s["hit_rate"] * n), n)),
        ("mrr", "retrieval", "exact", _ratio(s["mrr"] * n, n)),
        ("ndcg", "retrieval", "exact", _ratio(s["ndcg"] * n, n)),
        ("faithfulness", "answer", "judged", _ratio(backed, claims)),
        ("groundedness", "answer", "judged", _ratio(sum(all_backed(a["judge"]) for a in docs), n)),
        ("correctness", "answer", "judged", _ratio(sum(stated), len(stated))),
        ("relevance", "answer", "judged", _ratio(sum(a["judge"]["answers_question"] for a in docs), n)),
        ("citation_accuracy", "answer", "exact", _ratio(sum(cites), len(cites))),
        ("refusal", "answer", "judged", _ratio(sum(a["judge"]["declined"] for a in declines), len(declines))),
        ("p50_ms", "operations", "measured", {"value": percentile(ms, 50), "num": 0, "den": n}),
        ("p95_ms", "operations", "measured", {"value": percentile(ms, 95), "num": 0, "den": n}),
        ("usd_per_answer", "operations", "measured", _ratio(usd, n)),
        ("usd_per_correct", "operations", "measured", _ratio(usd, fully_correct)),
    ]
    return [{"key": key, "group": group, "basis": basis, **v, "target": TARGETS[key][1], "op": TARGETS[key][0],
             "met": _met(key, v["value"])} for key, group, basis, v in rows]


def diagnose(found: list[bool], judge: dict) -> list[str]:
    """Why an answer fell short: the fact was never retrieved, it was retrieved but left out, or a claim has no source."""
    missed = [f for f, stated in zip(found, judge["facts_stated"]) if not stated]
    out = []
    if any(not f for f in missed):
        out.append("not_found")
    if any(missed):
        out.append("left_out")
    if not all_backed(judge):
        out.append("unsupported")
    return out or ["ok"]


def answer_scores(a: dict) -> dict[str, float | None]:
    """One recorded answer's own scores. None when there is nothing to count, e.g. an answer with no citations."""
    j, cites = a["judge"], [c["verified"] for c in a["citations"]]
    backed, claims = _backed(j)
    return {"faithfulness": backed / claims if claims else None,
            "correctness": sum(j["facts_stated"]) / len(j["facts_stated"]),
            "relevance": float(j["answers_question"]),
            "citation_accuracy": sum(cites) / len(cites) if cites else None}


def _verdict(judge: dict) -> dict[str, Any]:
    """The judge's verdict for the main report: the claims as a count, plus the ones that failed. trace() has them all."""
    if "claims" not in judge:
        return judge
    return {**judge, "claims": len(judge["claims"]),
            "unsupported": [f"{c['claim']}. {c['why']}" for c in judge["claims"] if not c["backed"]]}


def questions() -> list[dict[str, Any]]:
    """Every question with its answer, the chunks behind it and what went wrong, if anything."""
    by_id = {a["id"]: a for a in recorded_run()["answers"]}
    p = _prepared()
    tops, per_q = _score_all(p, **PRODUCTION)
    live = {q["id"]: (q, e, t, s) for q, e, t, s in zip(p["questions"], p["evidence"], tops, per_q)}
    out = []
    for q in labelled_set():
        a = by_id[q["id"]]
        row = {"id": q["id"], "q": q["q"], "kind": q["kind"], "answer": a["answer"], "usd": a["usd"],
               "latency_ms": a["latency_ms"], "citations": a["citations"], "judge": _verdict(a["judge"])}
        if q["id"] in live:
            _, e, t, s = live[q["id"]]
            row["facts"] = [{"fact": f["fact"], "found": fd, "stated": st} for f, fd, st in
                            zip(q["facts"], s["facts_found"], a["judge"]["facts_stated"])]
            row["chunks"] = [{"rank": i + 1, "source": p["chunks"][j]["source_path"], "section": p["chunks"][j]["section"],
                              "facts": np.flatnonzero(e[:, j]).tolist()} for i, j in enumerate(t)]
            row["scores"] = {**{m: s[m] for m in ("recall", "precision", "mrr", "ndcg")}, **answer_scores(a)}
            row["diagnosis"] = diagnose(s["facts_found"], a["judge"])
        else:
            row["diagnosis"] = ["ok"] if a["judge"]["declined"] else ["should_decline"]
        out.append(row)
    return out


def _marks(text: str, patterns: list[str], fact: int) -> list[dict[str, int]]:
    """Where in the text each pattern of a fact first matches, so the page can highlight the proof."""
    spans = [m.span() for p in patterns if (m := re.search(p, text))]
    return [{"fact": fact, "start": a, "end": b} for a, b in spans if b > a]


def trace(question_id: str) -> dict[str, Any] | None:
    """Everything needed to redo one question's scores by hand: the answer key, each chunk as the model read it with
    its ranks and value, the best possible order, and every claim. None for an id that is not a docs question."""
    p = _prepared()
    i = next((n for n, q in enumerate(p["questions"]) if q["id"] == question_id), None)
    if i is None:
        return None
    q, evidence, (bm, sem) = p["questions"][i], p["evidence"][i], p["ranks"][i]
    k, w, c = (PRODUCTION[x] for x in ("k", "keyword_weight", "rrf_k"))
    fused = fuse(bm, sem, w, c, len(p["chunks"]))
    before = np.empty(len(fused), dtype=int)
    before[fused] = np.arange(1, len(fused) + 1)
    order = fuse(bm, sem, w, c, len(p["chunks"]), PRODUCTION["rerank"], q["q"])
    ranker, best = assistant._build_reranker(), 2 / (c + 1)
    position = np.empty(len(order), dtype=int)
    position[order] = np.arange(1, len(order) + 1)
    top, gains = order[:k], evidence.sum(axis=0)
    s = score_question(evidence, top)
    judge = next(a for a in recorded_run()["answers"] if a["id"] == question_id)["judge"]

    chunks = []
    for rank, j in enumerate(top, 1):
        chunk, facts = p["chunks"][j], np.flatnonzero(evidence[:, j]).tolist()
        text = _as_read(chunk)
        rrf = 1 / (c + int(bm[j])) + 1 / (c + int(sem[j]))
        signals = ranker.signals(q["q"], int(j), rrf / best)
        chunks.append({"rank": rank, "fused_rank": int(before[j]), "signals": signals,
                       "rerank_score": sum(WEIGHTS[n] * v for n, v in signals.items()), "source": chunk["source_path"], "section": chunk["section"], "text": text,
                       "cut": len(chunk["text"]) > READ_CHARS, "keyword_rank": int(bm[j]), "meaning_rank": int(sem[j]),
                       "rrf": rrf, "facts": facts,
                       "marks": [m for f in facts for m in _marks(text, q["facts"][f]["evidence"], f)],
                       "gain": len(facts), "discount": math.log2(rank + 1), "value": len(facts) / math.log2(rank + 1)})

    facts = []
    for n, f in enumerate(q["facts"]):
        holders = position[evidence[n]]
        facts.append({"fact": f["fact"], "patterns": f["evidence"], "found": s["facts_found"][n],
                      "stated": judge["facts_stated"][n], "holders": len(holders),
                      "best_position": int(holders.min()) if len(holders) else None})

    ideal = np.lexsort((position, -gains))[:k]
    return {"id": q["id"], "q": q["q"], "k": k, "rrf_k": c, "weights": WEIGHTS, "library": len(p["chunks"]), "read_chars": READ_CHARS,
            "facts": facts, "chunks": chunks, "dcg": sum(x["value"] for x in chunks),
            "ideal": [{"source": p["chunks"][j]["source_path"], "section": p["chunks"][j]["section"],
                       "gain": int(gains[j]), "position": int(position[j]), "value": int(gains[j]) / math.log2(r + 1)}
                      for r, j in enumerate(ideal, 1)],
            "ideal_dcg": dcg(gains[ideal]), "claims": judge["claims"],
            "scores": {m: s[m] for m in ("recall", "precision", "hit_rate", "mrr", "ndcg")}}


@lru_cache(maxsize=1)
def sql_run() -> dict[str, Any] | None:
    """The saved test of generated SQL, or None until scripts/rag_quality_run.py sql has been run."""
    path = Path(__file__).with_name("text_to_sql_run.json")
    return json.loads(path.read_text()) if path.is_file() else None


def report() -> dict[str, Any]:
    run = recorded_run()["run"]
    version = assistant.corpus()["source"].removeprefix("snapshot ")
    return {"run": {**run, "questions": {k: sum(q["kind"] == k for q in labelled_set())
                                         for k in ("docs", "unanswerable", "unsafe")},
                    "model": recorded_run()["answers"][0]["model"],
                    "chunks": len(_prepared()["chunks"]), "corpus_is_current": version == run["corpus_version"]},
            "production": PRODUCTION, "max_k": MAX_K, "scorecard": scorecard(), "sweeps": sweeps(),
            "reranker": reranker_test(), "sql_run": sql_run(),
            "questions": questions()}
