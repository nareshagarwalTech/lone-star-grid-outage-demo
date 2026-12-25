"""Layer 2, search: how a question becomes six chunks. Layer 3, prompt and answer: what Claude is sent and what comes back.

Both use Ask's own code (domain/assistant.py). The numbers behind a ranking are the ones the search itself records for a
trace, so nothing here is worked out a second time. No route in this file calls Claude: answers are the recorded ones.
"""
from __future__ import annotations

import time
from functools import lru_cache

import numpy as np

from domain import assistant, capture, pricing, rag, rag_quality, rerank

from .ingestion import _by_file, _numbers, _word_weights

EXAMPLE = "What is Leave-One-Storm-Out backtesting?"
MISSED = "What stops two requests from writing to the database at the same time?"
SENT = 6
SHARED = 6  # positions listed as adding most to the closeness


@lru_cache(maxsize=1)
def _missed_chunk() -> str:
    """The rule that answers MISSED, found by its text, because chunk numbers move when the index is rebuilt."""
    return next(c["chunk_id"] for c in _by_file()["CLAUDE.md"] if "threading.Lock" in c["text"])


def _section(chunk_id: str) -> str:
    return assistant.corpus()["by_id"][chunk_id]["section"]


def _row(chunk_id: str) -> int:
    path = assistant.corpus()["by_id"][chunk_id]["source_path"]
    return next(c["row"] for c in _by_file()[path] if c["chunk_id"] == chunk_id)


def _places(question: str, chunk_id: str) -> dict:
    """Where one chunk stands in both lists, however far down."""
    index, row = assistant.index(), _row(chunk_id)
    vector = assistant.embed(question)
    words = index.bm25.get_scores(rag._tok(question))
    close = index.doc_vecs @ vector if vector is not None else np.zeros(len(index.docs))
    place = lambda scores: int(np.flatnonzero(np.argsort(-scores, kind="stable") == row)[0]) + 1  # noqa: E731
    mine = index.bm25.doc_freqs[row]
    asked = list(dict.fromkeys(rag._tok(question)))
    return {"id": chunk_id, "section": _section(chunk_id), "text": assistant.corpus()["by_id"][chunk_id]["text"],
            "bm25_rank": place(words), "semantic_rank": place(close), "words_found": [w for w in asked if w in mine],
            "words_missing": [w for w in asked if w not in mine]}


def search(question: str) -> dict:
    """One question through both searches, the merge and the second ranking, with every number."""
    question = question.strip()
    assistant.index(), assistant.reranker()  # so the time below is the search alone
    started = time.perf_counter()
    assistant.search(question, SENT)
    ms = (time.perf_counter() - started) * 1000
    with capture.capturing() as calls:
        assistant.search(question, SENT)
    found = next(c for c in calls if c["kind"] == "search")
    vector = assistant.embed(question)
    return {
        "question": question, "ms": round(ms, 1), "vector": None if vector is None else _numbers(vector),
        "words": _word_weights(question), "weights": rerank.WEIGHTS, "pool": rerank.POOL,
        "best_fused": 2 / (found["rrf_k"] + 1),
        "ranking": {**found, "candidates": [{**c, "section": _section(c["id"])} for c in found["candidates"]]},
        "expected": _places(question, _missed_chunk()) if question == MISSED else None,
    }


def compare(question: str, chunk_id: str) -> dict | None:
    """The question's vector beside one chunk's, and the positions that add most to their closeness."""
    if chunk_id not in assistant.corpus()["by_id"]:
        return None
    asked, stored = assistant.embed(question), assistant.index().doc_vecs[_row(chunk_id)]
    if asked is None:
        return {"chunk_id": chunk_id, "question": None, "chunk": _numbers(stored), "cosine": 0.0, "top": [], "rest": 0.0}
    each = asked * stored
    top = np.argsort(-np.abs(each), kind="stable")[:SHARED]
    return {"chunk_id": chunk_id, "question": _numbers(asked), "chunk": _numbers(stored), "cosine": round(float(each.sum()), 4),
            "top": [{"position": int(p) + 1, "question": round(float(asked[p]), 4), "chunk": round(float(stored[p]), 4),
                     "product": round(float(each[p]), 4)} for p in top],
            "rest": round(float(each.sum() - each[top].sum()), 4)}


# ------------------------------------------------------------------ prompt and answer


def saved() -> dict:
    """The questions with a recorded answer. Choosing one costs nothing."""
    run = rag_quality.recorded_run()
    have = {a["id"] for a in run["answers"]}
    return {"date": run["run"]["date"], "questions": [
        {"id": q["id"], "q": q["q"], "kind": q["kind"]} for q in rag_quality.labelled_set() if q["id"] in have]}


def _pieces(answer: str, sent: set[str]) -> list[dict]:
    """The answer cut at its citations, each checked the way Ask checks it."""
    known, out, at = {assistant.cite(c) for c in assistant.corpus()["chunks"]}, [], 0
    for m in assistant.CITATION.finditer(answer):
        if m.start() > at:
            out.append({"text": answer[at:m.start()]})
        out.append({"text": m.group(0), "verified": m.group(0) in known, "sent": m.group(0) in sent})
        at = m.end()
    return out + ([{"text": answer[at:]}] if at < len(answer) else [])


def prompt(question: str) -> dict:
    """The prompt for a question asked on its own, block by block, and the recorded answer when there is one."""
    question = question.strip()
    recorded = {a["id"]: a for a in rag_quality.recorded_run()["answers"]}
    row = next((recorded[q["id"]] for q in rag_quality.labelled_set() if q["q"] == question and q["id"] in recorded), None)
    if refusal := assistant.guard(question):
        return {"question": question, "refused": refusal["message"], "blocks": [], "characters": 0, "recorded": None}
    hits = assistant.search(question, SENT)
    # Same layout as assistant._stream_local; a test compares the two.
    texts = [("rules", "Rules", assistant.SYSTEM), ("label", "Label", "CONTEXT:\n")]
    for h in hits:
        texts.append(("chunk", h["citation"], f"{h['citation']}\n{h['text'][:rerank.READ_CHARS]}\n\n"))
    texts.append(("question", "Question", f"QUESTION: {question}"))
    blocks = [{"kind": k, "title": t, "text": x, "chars": len(x), "tokens_estimated": pricing.estimate_tokens(x)} for k, t, x in texts]
    for b, h in zip((b for b in blocks if b["kind"] == "chunk"), hits):
        b["left_out"] = max(0, len(h["text"]) - rerank.READ_CHARS)
    return {
        "question": question, "refused": None, "blocks": blocks, "characters": sum(b["chars"] for b in blocks),
        "recorded": row and {
            "date": rag_quality.recorded_run()["run"]["date"], "model": row["model"], "usd": row["usd"], "latency_ms": row["latency_ms"],
            "same_chunks": set(row["retrieved"]) == {h["chunk_id"] for h in hits},
            "pieces": _pieces(row["answer"], {h["citation"] for h in hits})},
    }
