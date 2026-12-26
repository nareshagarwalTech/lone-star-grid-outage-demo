"""Layer 4, caches: the small ones that cost nothing to try, and the ways a cache can be wrong.

Each `try_*` does the same work with its cache off or on and returns the measured time. Times are the middle of several
runs, because one run on a busy server says little.
"""
from __future__ import annotations

import json
import pickle
import statistics
import threading
import time
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

from domain import answer_cache, assistant, db, prebuilt, rerank, text_to_sql
from domain.question_match import same_question

from . import kv

QUESTION = "What is Leave-One-Storm-Out backtesting?"
SQL = ("SELECT s.zone AS zone, COUNT(o.outage_id) AS outages FROM silver.silver_outages o "
       "JOIN silver.silver_segments s ON o.segment_id = s.segment_id GROUP BY s.zone ORDER BY outages DESC")
BACKEND = "auto"  # what the Ask page sends
VERSION_COVERS = ["the indexed text", "the second ranking step", "the prompts", "both Claude models", "the backend settings"]
RECORDED = json.loads((Path(__file__).parent / "recorded_build.json").read_text(encoding="utf-8"))
_disk = threading.Lock()  # one 13 MB load at a time: the free server has little memory


def _middle(work: Callable[[], Any], times: int = 5) -> tuple[float, Any]:
    took, out = [], None
    for _ in range(times):
        started = time.perf_counter()
        out = work()
        took.append((time.perf_counter() - started) * 1000)
    return round(statistics.median(took), 4), out


def _key(text: str) -> str:
    return answer_cache._hash(answer_cache.normalise(text))


def _result(on: bool, ms: float, did: str, **more: Any) -> dict:
    return {"on": on, "ms": ms, "did": did, **more}


def try_embedding(on: bool) -> dict:
    fresh = assistant.embed(QUESTION)
    if not on:
        ms, _ = _middle(lambda: assistant.embed(QUESTION))
        return _result(on, ms, "Weighed the words and reduced them to 128 numbers.", input=QUESTION)
    store = {_key(QUESTION): fresh}
    ms, _ = _middle(lambda: store[_key(QUESTION)])
    return _result(on, ms, "Found the 128 numbers under the question's key.", input=QUESTION)


def try_search(on: bool) -> dict:
    fresh = assistant.search(QUESTION, 6)
    if not on:
        ms, _ = _middle(lambda: assistant.search(QUESTION, 6))
        return _result(on, ms, f"Compared the question with {len(assistant.corpus()['chunks']):,} chunks and ranked them.", input=QUESTION)
    store = {_key(QUESTION): fresh}
    ms, _ = _middle(lambda: store[_key(QUESTION)])
    return _result(on, ms, "Found the 6 ranked passages under the question's key.", input=QUESTION)


def try_sql(on: bool) -> dict:
    tables = text_to_sql.tables_used(SQL)
    if not on:
        ms, rows = _middle(lambda: db.query_rows(SQL))
        return _result(on, ms, "Ran the query on the tables.", input=SQL, rows=rows)
    kept, stored_at = db.query_rows(SQL), answer_cache.fingerprint(tables)
    ms, rows = _middle(lambda: kept if answer_cache.fingerprint(tables) == stored_at else None)
    return _result(on, ms, "Checked that both tables are unchanged, then returned the stored rows.", input=SQL, rows=rows)


def try_index(on: bool) -> dict:
    if on:
        assistant.index()
        ms, _ = _middle(assistant.index)
        return _result(on, ms, "The index was already in memory.", recorded=RECORDED)
    path = prebuilt.FOLDER / "index.pkl"
    if not path.is_file():
        return _result(on, 0.0, "This server has no saved index to load.", recorded=RECORDED, available=False)

    def load() -> int:
        with path.open("rb") as f:
            pickle.load(f)
            return len(pickle.load(f).docs)

    with _disk:
        ms, chunks = _middle(load, 1)
    return _result(on, ms, f"Read the saved index of {chunks:,} chunks from disk again.", recorded=RECORDED)


TRIES: dict[str, Callable[[bool], dict]] = {
    "embedding": try_embedding, "search": try_search, "sql": try_sql, "index": try_index, "kv": kv.run}


# ------------------------------------------------------------------ when a cache is wrong


@lru_cache(maxsize=1)
def look_alikes() -> dict:
    """The labelled question pairs with how close they are and what the detail check says."""
    data = json.loads((Path(answer_cache.__file__).parent / "answer_cache_pairs.json").read_text(encoding="utf-8"))
    rows = []
    for split, same, stored, asked in data["pairs"]:
        if split != "test":
            continue
        a, b = assistant.embed(stored), assistant.embed(asked)
        rows.append({"stored": stored, "asked": asked, "same": same, "details_agree": same_question(asked, stored),
                     "similarity": round(float(a @ b), 4) if a is not None and b is not None else 0.0})
    return {"pairs": rows, "used_similarity": answer_cache.MIN_SIMILARITY, "labelled_by": "Claude, not a person"}


def stale(check: bool) -> dict:
    """Store an answer, add one outage, ask again. All in a private copy of the data that is thrown away."""
    sql = "SELECT COUNT(*) AS outages FROM silver.silver_outages"
    tables = text_to_sql.tables_used(sql)
    with db.sandbox(copy=("silver.silver_outages",)):
        stored, stored_at = db.query_rows(sql)[0]["outages"], answer_cache.fingerprint(tables)
        db.execute("INSERT INTO silver.silver_outages SELECT * REPLACE ('OMS-LAB-1' AS outage_id) "
                   "FROM silver.silver_outages ORDER BY outage_id LIMIT 1")
        truth, now = db.query_rows(sql)[0]["outages"], answer_cache.fingerprint(tables)
    dropped = check and now != stored_at
    return {"check": check, "sql": sql, "stored": stored, "truth": truth, "served": truth if dropped else stored,
            "wrong": not dropped, "fingerprint_before": stored_at[tables[0]], "fingerprint_after": now[tables[0]]}


# ------------------------------------------------------------------ right now


def key(question: str) -> dict:
    """How Ask names a stored answer: the cleaned question, the backend and everything that shapes an answer, hashed.

    It does not say whether that answer is stored, because visitors share the cache."""
    clean, version = answer_cache.normalise(question), assistant._cache_version()
    return {"question": question, "normalised": clean, "backend": BACKEND, "version": version[:12], "version_covers": VERSION_COVERS,
            "input": json.dumps([version[:12] + "…", BACKEND, clean], ensure_ascii=False),
            "key": answer_cache._hash(version, BACKEND, clean),
            "own_only": not assistant.heuristic_standalone(question)}


def status() -> dict:
    """What each real cache of the running server holds. Counts only, because visitors share them."""
    answers, stems = answer_cache.stats(), rerank._words.cache_info()
    return {
        "answers": {"entries": len(answers["entries"]), "max": answers["max_entries"], "hits": answers["hits"],
                    "similar_hits": answers["similar_hits"], "misses": answers["misses"], "ttl_hours": answers["ttl_hours"]},
        "briefings": db.scalar("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='meta' AND table_name='agent_cache'")
        and db.scalar("SELECT COUNT(*) FROM meta.agent_cache"),
        "index_in_memory": assistant._build_index.cache_info().currsize == 1,
        "word_lists": {"entries": stems.currsize, "max": stems.maxsize, "hits": stems.hits, "misses": stems.misses},
    }
