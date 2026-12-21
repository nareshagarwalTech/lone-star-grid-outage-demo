"""Answer cache for Ask Lone Star Grid: a key-value layer in front of retrieval, SQL and the LLM.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

  key    a hash of the normalised question, the backend, and the version of everything that shapes an answer (corpus,
         prompts, models). A follow-up such as "and by zone?" also carries its conversation in the key.
  value  the finished answer with its citations, original cost and original latency.

The match is exact (after case, spacing and end punctuation), never "similar": "worst SAIDI" and "best SAIDI" look alike
to a similarity search and need opposite answers.

A stored data answer also remembers a fingerprint of every table its SQL read, taken just before the query ran. A lookup
recomputes them, so any change to those tables (Reset Demo, patrol feedback, new scores) is a miss, whoever made it.

Entries live in this process only: a restart, a deploy or the free host going to sleep empties the cache.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import unicodedata
from collections import Counter, OrderedDict
from dataclasses import dataclass, field
from typing import Any

from . import db

MAX_ENTRIES = 200
VOLATILE_SQL = re.compile(r"\b(now|today|current_date|current_time|current_timestamp|get_current_time(stamp)?|"
                          r"localtime(stamp)?|random|uuid|gen_random_uuid|using\s+sample|tablesample)\b", re.I)


def ttl_s() -> float:
    return float(os.environ.get("ANSWER_CACHE_TTL_HOURS", "24")) * 3600


@dataclass
class Entry:
    key: str
    result: dict[str, Any]
    shared: bool  # True: answers this question for anyone. False: only inside the same conversation.
    tables: dict[str, str]
    created: float = field(default_factory=time.time)
    hits: int = 0
    saved_usd: float = 0.0
    saved_ms: int = 0


@dataclass
class Lookup:
    status: str  # hit | miss
    reason: str  # stored_answer | not_stored | data_changed | expired | refresh
    detail: str
    shared_key: str
    chat_key: str
    entry: Entry | None = None


_lock = threading.Lock()
_entries: OrderedDict[str, Entry] = OrderedDict()  # least recently used first
_reasons: Counter[str] = Counter()
_totals = {"hits": 0, "misses": 0, "saved_usd": 0.0, "saved_ms": 0}
_since = time.time()


def normalise(question: str) -> str:
    q = unicodedata.normalize("NFKC", question).casefold()
    return " ".join(q.split()).rstrip(" ?!.")


def _hash(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:16]


def fingerprint(tables: list[str]) -> dict[str, str]:
    """Row count and content hash per table (a few ms each). Names come from the text-to-SQL allow-list."""
    out = {}
    for t in sorted(set(tables)):
        row = db.query_rows(f"SELECT COUNT(*) AS n, CAST(SUM(HASH(x)) AS VARCHAR) AS h FROM {t} x")[0]
        out[t] = f"{row['n']}:{row['h']}"
    return out


def _changed_tables(entry: Entry) -> list[str]:
    try:
        now = fingerprint(list(entry.tables))
    except Exception:  # a table is missing, for example in the middle of a reset: never serve on a guess
        return sorted(entry.tables)
    return [t for t, fp in entry.tables.items() if now[t] != fp]


def lookup(question: str, history: list[dict], backend: str, version: str, refresh: bool = False) -> Lookup:
    q = normalise(question)
    shared_key = _hash(version, backend, q)
    chat_key = _hash(version, backend, q, [[m["role"], m["content"]] for m in history])
    miss = ("not_stored", "No stored answer for this question yet.")
    if refresh:
        miss = ("refresh", "You asked for a fresh answer, so the stored one was skipped.")
    else:
        for key in (shared_key, chat_key):
            with _lock:
                entry = _entries.get(key)
            if entry is None:
                continue
            if time.time() - entry.created > ttl_s():
                miss = ("expired", f"The stored answer was older than {ttl_s() / 3600:g} hours, so it was dropped.")
            elif changed := _changed_tables(entry):
                miss = ("data_changed", f"The data behind the stored answer changed ({', '.join(changed)}), "
                                        "so it was dropped.")
            else:
                return Lookup("hit", "stored_answer", "Same question, and nothing it depends on has changed.",
                              shared_key, chat_key, entry)
            with _lock:
                if _entries.get(key) is entry:
                    del _entries[key]
    with _lock:
        _totals["misses"] += 1
        _reasons[miss[0]] += 1
    return Lookup("miss", *miss, shared_key, chat_key)


def record_hit(entry: Entry, latency_ms: int) -> dict:
    """Count a hit and return what it saved against generating the same answer the first time."""
    usd = entry.result["cost"]["usd"]
    ms = max(0, entry.result["latency_ms"] - latency_ms)
    with _lock:
        entry.hits += 1
        entry.saved_usd += usd
        entry.saved_ms += ms
        _totals["hits"] += 1
        _totals["saved_usd"] += usd
        _totals["saved_ms"] += ms
        if entry.key in _entries:
            _entries.move_to_end(entry.key)
        return {"status": "hit", "key": entry.key, "scope": "everyone" if entry.shared else "conversation",
                "age_s": int(time.time() - entry.created), "hits": entry.hits, "saved_usd": usd, "saved_ms": ms,
                "original_latency_ms": entry.result["latency_ms"]}


def store(look: Lookup, result: dict, shared: bool, tables: dict[str, str]) -> Entry:
    key = look.shared_key if shared else look.chat_key
    entry = Entry(key=key, result=result, shared=shared, tables=tables)
    with _lock:
        _entries[key] = entry
        _entries.move_to_end(key)
        while len(_entries) > MAX_ENTRIES:
            _entries.popitem(last=False)
    return entry


def clear() -> None:
    global _since
    with _lock:
        _entries.clear()
        _reasons.clear()
        _totals.update({"hits": 0, "misses": 0, "saved_usd": 0.0, "saved_ms": 0})
        _since = time.time()


def stats() -> dict:
    """Counters and entries, newest first. Question text is left out: visitors share this cache."""
    now = time.time()
    with _lock:
        n = _totals["hits"] + _totals["misses"]
        rows = [{"key": e.key, "route": e.result.get("route"), "scope": "everyone" if e.shared else "conversation",
                 "tables": sorted(e.tables), "age_s": int(now - e.created), "hits": e.hits,
                 "saved_usd": round(e.saved_usd, 6), "saved_ms": e.saved_ms}
                for e in sorted(_entries.values(), key=lambda e: -e.created)]
        return {"hits": _totals["hits"], "misses": _totals["misses"],
                "hit_rate": _totals["hits"] / n if n else None, "miss_reasons": dict(_reasons),
                "saved_usd": round(_totals["saved_usd"], 6), "saved_ms": _totals["saved_ms"],
                "since_s": int(now - _since), "max_entries": MAX_ENTRIES, "ttl_hours": ttl_s() / 3600,
                "entries": rows}
