"""Layer "Embeddings": the same chunks as neural vectors, how a vector database keeps them, and how it searches faster.

Ask does not use any of this. It searches by words and by the word-count vectors of domain/rag.py. The neural vectors here
were made ahead of time by build_vectors.py and are saved in saved_vectors/, because the model does not fit in this
server's memory. A visitor's own question is turned into a vector in the browser and arrives here as 384 numbers.
"""
from __future__ import annotations

import hashlib
import heapq
import json
import sqlite3
import time
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

import numpy as np

from domain import assistant, rag_quality

from . import search
from .ingestion import _by_file, _numbers

FOLDER = Path(__file__).parent / "saved_vectors"
SIZE = 384
LIMIT = 256  # tokens the model reads; the rest of a longer chunk is not seen
SENT = search.SENT
SHOWN = 400  # characters of a chunk shown in a list


class NoVector(ValueError):
    """The question is not one of the saved ones and came without its vector."""


# ------------------------------------------------------------------ saved files


def embedded_text(chunk: dict) -> str:
    """What is turned into numbers: the same text as for Ask's own vectors (domain/assistant.py, domain/rag.py)."""
    return f"{chunk['source_path']} {chunk['section']}. {chunk['text']}"


def corpus_key() -> str:
    return hashlib.sha256("\n".join(embedded_text(c) for c in assistant.corpus()["chunks"]).encode()).hexdigest()[:16]


def test_questions() -> list[dict]:
    """Every labelled question with a known answer: the 27 used for tuning, then the 16 held back."""
    return [*rag_quality.docs_questions(), *rag_quality.held_out_questions()]


@lru_cache(maxsize=1)
def facts() -> dict:
    return json.loads((FOLDER / "saved.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def saved() -> dict[str, np.ndarray]:
    """Every array, in memory once it is asked for (about 3 MB)."""
    with np.load(FOLDER / "vectors.npz") as z:
        out = {name: z[name] for name in z.files}
    for name in ("chunks", "questions", "pieces"):
        v = out[name].astype(np.float32)
        out[name] = v / np.linalg.norm(v, axis=1, keepdims=True)
    return out


def row_of(chunk_id: str) -> int | None:
    stored = assistant.corpus()["by_id"].get(chunk_id)
    return None if stored is None else next(c["row"] for c in _by_file()[stored["source_path"]] if c["chunk_id"] == chunk_id)


def _question(text: str, vector: list[float] | None) -> np.ndarray:
    if vector is not None:
        v = np.array(vector, dtype=np.float32)
        length = float(np.linalg.norm(v))
        if v.shape != (SIZE,) or not np.isfinite(length) or length < 1e-6:
            raise NoVector(f"A question vector has {SIZE} numbers.")
        return v / length
    if text not in facts()["questions"]:
        raise NoVector("This question has no saved vector. The browser has to make one first.")
    return saved()["questions"][facts()["questions"].index(text)]


def _places(scores: np.ndarray) -> np.ndarray:
    """1-based place of every chunk, best first."""
    out = np.empty(len(scores), dtype=np.int32)
    out[np.argsort(-scores, kind="stable")] = np.arange(1, len(scores) + 1)
    return out


def _word_places(text: str) -> tuple[np.ndarray, np.ndarray]:
    return rag_quality.rank_arrays(assistant.index(), text)


# ------------------------------------------------------------------ one question, two kinds of vector


def about() -> dict:
    """What was saved, when, and the measurements that need the model itself."""
    f = facts()
    tokens = np.array(f["tokens"])
    scale = json.loads((FOLDER / "scale.json").read_text(encoding="utf-8"))
    whole = saved()["questions"][0]
    pieces = saved()["pieces"] @ whole
    missed = row_of(search._missed_chunk())
    others = np.delete(saved()["chunks"] @ whole, missed)
    return {
        "made": f["made"], "current": f["corpus"] == corpus_key(), "chunks": len(tokens), "size": SIZE, "limit": LIMIT,
        "questions": f["questions"], "missed": search.MISSED, "example": search.EXAMPLE,
        "typical_tokens": int(np.median(tokens)), "too_long": int((tokens > LIMIT).sum()),
        "bytes": len(tokens) * SIZE * 4, "word_size": int(assistant.index().doc_vecs.shape[1]),
        "averaged": {
            "id": search._missed_chunk(), "place": int((others > float(saved()["chunks"][missed] @ whole)).sum()) + 1,
            "cosine": round(float(saved()["chunks"][missed] @ whole), 3),
            "pieces": [{**p, "cosine": round(float(c), 3), "place": int((others > c).sum()) + 1} for p, c in zip(f["pieces"], pieces)]},
        "same_word": f["same_word"], "look_alikes": f["look_alikes"], "scores": f["scores"], "compressed": f["compressed"], "scale": scale,
    }


def _direct_answer() -> str:
    """The chunk that answers the missed question in the plainest words, found by its text because numbers move."""
    return next(c["chunk_id"] for c in assistant.corpus()["chunks"] if "one lock for reads and writes, so requests take turns" in c["text"])


def _tokens(text: str) -> list[str] | None:
    return facts()["question_tokens"][facts()["questions"].index(text)] if text in facts()["questions"] else None


def compare_search(text: str, vector: list[float] | None) -> dict:
    """The six closest chunks by each kind of vector, and where each of them stands in the other list."""
    asked = _question(text, vector)
    words, counts = _word_places(text)
    started = time.perf_counter()
    close = saved()["chunks"] @ asked
    ms = (time.perf_counter() - started) * 1000
    neural, chunks = _places(close), assistant.corpus()["chunks"]
    sent = [h["chunk_id"] for h in assistant.search(text, SENT)]

    def card(row: int) -> dict:
        c = chunks[row]
        return {"id": c["chunk_id"], "section": c["section"], "text": c["text"][:SHOWN], "cut": len(c["text"]) > SHOWN, "words": int(words[row]),
                "counts": int(counts[row]), "neural": int(neural[row]), "cosine": round(float(close[row]), 4), "sent": c["chunk_id"] in sent}

    best = lambda places: [card(int(r)) for r in np.argsort(places, kind="stable")[:SENT]]  # noqa: E731
    no_words = assistant.embed(text) is None
    answers = [card(row_of(i)) for i in (_direct_answer(), search._missed_chunk())] if text == search.MISSED else []
    return {"question": text, "from_browser": vector is not None, "tokens": _tokens(text), "vector": _numbers(asked), "ms": round(ms, 2),
            "by_counts": [] if no_words else best(counts), "by_neural": best(neural), "answers": answers, "chunks": len(chunks)}


def compare_pair(text: str, vector: list[float] | None, chunk_id: str) -> dict | None:
    """The question beside one chunk, in both kinds of numbers."""
    row = row_of(chunk_id)
    if row is None:
        return None
    asked, stored = _question(text, vector), saved()["chunks"][row]
    each = asked * stored
    top = np.argsort(-np.abs(each), kind="stable")[:search.SHARED]
    return {"counts": search.compare(text, chunk_id), "tokens": facts()["tokens"][row], "neural": {
        "chunk_id": chunk_id, "question": _numbers(asked), "chunk": _numbers(stored), "cosine": round(float(each.sum()), 4),
        "top": [{"position": int(p) + 1, "question": round(float(asked[p]), 4), "chunk": round(float(stored[p]), 4),
                 "product": round(float(each[p]), 4)} for p in top],
        "rest": round(float(each.sum() - each[top].sum()), 4)}}


# ------------------------------------------------------------------ the vectors as a database table

TABLE = FOLDER / "vectors.sqlite"


@contextmanager
def _database():
    """The saved table, opened read-only for one visit. SQLite, because a second DuckDB took 28 MB of a nearly full server.

    SQLite has no function for closeness, so it gets one here, as the pgvector extension gives one to Postgres."""
    con = sqlite3.connect(f"{TABLE.as_uri()}?mode=ro&immutable=1", uri=True)
    try:
        con.create_function("closeness", 2, lambda a, b: float(np.dot(np.frombuffer(a, np.float32), np.frombuffer(b, np.float32))), deterministic=True)
        yield con
    finally:
        con.close()


SQL = {
    "all": f"SELECT chunk_id, kind, closeness(embedding, :question) AS closeness\nFROM chunks\nORDER BY closeness DESC\nLIMIT {SENT}",
    "inside": f"SELECT chunk_id, kind, closeness(embedding, :question) AS closeness\nFROM chunks\nWHERE kind = :kind\nORDER BY closeness DESC\nLIMIT {SENT}",
    "after": f"SELECT * FROM (\n  SELECT chunk_id, kind, closeness(embedding, :question) AS closeness\n  FROM chunks\n  ORDER BY closeness DESC\n  LIMIT {SENT}\n)\nWHERE kind = :kind",
}


def query(text: str, vector: list[float] | None, kind: str | None, when: str) -> dict:
    """The same search written as SQL and run by a database, with its own account of what it read."""
    asked = _question(text, vector)
    sql = SQL["all" if kind is None else when]
    given = {"question": asked.tobytes(), "kind": kind}
    with _database() as con:
        started = time.perf_counter()
        rows = con.execute(sql, given).fetchall()
        ms = (time.perf_counter() - started) * 1000
        plan = [r[3] for r in con.execute(f"EXPLAIN QUERY PLAN {sql}", given)]
        row = con.execute("SELECT chunk_id, kind, embedding FROM chunks WHERE chunk_id = ?", [rows[0][0] if rows else search._missed_chunk()]).fetchone()
        kinds = con.execute("SELECT kind, count(*) FROM chunks GROUP BY kind ORDER BY 2 DESC").fetchall()
    return {"sql": sql, "rows": [{"chunk_id": r[0], "kind": r[1], "closeness": round(r[2], 4)} for r in rows],
            "ms": round(ms, 1), "file_bytes": TABLE.stat().st_size, "plan": plan, "kinds": [{"kind": k, "chunks": n} for k, n in kinds],
            "row": {"chunk_id": row[0], "kind": row[1], "embedding": _numbers(np.frombuffer(row[2], np.float32))}}


# ------------------------------------------------------------------ approximate search


def _walk(asked: np.ndarray, width: int) -> tuple[list[int], list[dict], list[int]]:
    """HNSW search over the saved graph. Returns the chunks found, every move, and every chunk that was compared.

    Upper levels hold few chunks and are crossed by always moving to a closer neighbour. On the ground level the search
    keeps the best `width` chunks so far and stops when the closest one not yet opened is worse than all of them.
    """
    s = saved()
    table, links = s["chunks"], s["links"]
    known: dict[int, float] = {}
    order: list[int] = []

    def close(row: int) -> float:
        if row not in known:
            known[row] = float(table[row] @ asked)
            order.append(row)
        return known[row]

    at, moves = int(s["entry"]), []
    close(at)
    for level in range(len(links) - 1, 0, -1):
        moves.append({"level": level, "row": at, "cosine": round(known[at], 4)})
        while True:
            near = [int(n) for n in links[level, at] if n >= 0]
            best = max(near, key=close, default=at)
            if close(best) <= known[at]:
                break
            at = best
            moves.append({"level": level, "row": at, "cosine": round(known[at], 4)})
    seen, waiting, kept = {at}, [(-known[at], at)], [(known[at], at)]
    while waiting:
        c, row = heapq.heappop(waiting)
        if -c < kept[0][0] and len(kept) >= width:
            break
        moves.append({"level": 0, "row": row, "cosine": round(-c, 4)})
        for n in (int(n) for n in links[0, row] if n >= 0):
            if n in seen:
                continue
            seen.add(n)
            value = close(n)
            if len(kept) < width or value > kept[0][0]:
                heapq.heappush(waiting, (-value, n))
                heapq.heappush(kept, (value, n))
                if len(kept) > width:
                    heapq.heappop(kept)
    return [row for _, row in sorted(kept, reverse=True)][:SENT], moves, order


def walk(text: str, vector: list[float] | None, width: int) -> dict:
    """The six closest chunks found through the graph, beside the true six from comparing every chunk."""
    asked = _question(text, vector)
    chunks, close = assistant.corpus()["chunks"], saved()["chunks"] @ asked
    exact = [int(r) for r in np.argsort(-close, kind="stable")[:SENT]]
    found, moves, compared = _walk(asked, width)
    name = lambda r: {"row": r, "id": chunks[r]["chunk_id"], "section": chunks[r]["section"], "cosine": round(float(close[r]), 4)}  # noqa: E731
    return {"width": width, "total": len(chunks), "compared": compared, "moves": [{**m, "id": chunks[m["row"]]["chunk_id"]} for m in moves],
            "found": [name(r) for r in found], "exact": [{**name(r), "found": r in found} for r in exact]}


def flat_map() -> dict:
    """A flat picture of the vectors, and the size of each level of the graph."""
    s = saved()
    return {"points": [[round(float(x), 3), round(float(y), 3)] for x, y in s["map"]],
            "levels": [int((s["levels"] >= level).sum()) for level in range(len(s["links"]))],
            "links": int((s["links"][0] >= 0).sum())}


# ------------------------------------------------------------------ measurements, saved by build_vectors.py


def scores() -> list[dict]:
    """The test questions searched in six ways. A fact is found when one of the six chunks sent to Claude holds it."""
    out = []
    table = saved()["chunks"]
    for held in (False, True):
        p = rag_quality._prepared(held)
        for stage, weight, again in (("alone", 0.0, False), ("with_words", 0.5, False), ("full", 0.5, True)):
            for kind in ("counts", "neural"):
                per = []
                for q, (words, counts), evidence in zip(p["questions"], p["ranks"], p["evidence"]):
                    by = counts if kind == "counts" else _places(table @ _question(q["q"], None))
                    top = rag_quality.fuse(words, by, weight, rag_quality.RRF_K, SENT, again, q["q"])
                    per.append(rag_quality.score_question(evidence, top))
                out.append({"held_back": held, "stage": stage, "vectors": kind, "questions": len(per),
                            "found": sum(sum(x["facts_found"]) for x in per), "facts": sum(len(x["facts_found"]) for x in per),
                            "hit": sum(x["first_useful_rank"] is not None for x in per)})
    return out


def compressed() -> list[dict]:
    """How many of the true closest six are still found when each number takes less room."""
    v, asked = saved()["chunks"], saved()["questions"]
    true = [set(np.argsort(-(v @ q), kind="stable")[:SENT].tolist()) for q in asked]
    largest = np.abs(v).max(axis=0)
    scale = np.where(largest > 0, largest, 1) / 127  # two of the 384 numbers are 0 in every chunk
    small = np.round(v / scale).astype(np.int8)
    bits, asked_bits = v > 0, asked > 0
    differ = lambda q: (bits != q).sum(axis=1)  # noqa: E731
    first = [np.argsort(differ(q), kind="stable") for q in asked_bits]
    again = [near[:10 * SENT][np.argsort(-(v[near[:10 * SENT]] @ q), kind="stable")] for near, q in zip(first, asked)]
    ways = [
        ("float32", 4.0, true),
        ("int8", 1.0, [np.argsort(-((small * scale) @ q), kind="stable") for q in asked]),
        ("bit", 0.125, first), ("bit_rescored", 0.125, again)]
    return [{"way": way, "bytes_per_vector": int(SIZE * size),
             "kept": round(float(np.mean([len(t & set(list(r)[:SENT])) / SENT for t, r in zip(true, got)])), 3)} for way, size, got in ways]
