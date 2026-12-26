"""Who may change the demo, how fast a visitor may ask, and how much Claude may cost in one day.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

  passcode  With PRESENTER_PASSCODE set on the API, every request that changes something others see (reset, retrain,
            scoring, failure drills, agent runs, approvals, findings) must carry it, and so must the list of all
            recorded runs, which shows other people's questions. Other reading, asking and trying numbers
            stay open. Without the variable everything is open, as on a laptop. New POST routes are protected unless
            they are listed in OPEN_POSTS.
  visitors  Ask is open to anyone, so each address may ask ASKS_PER_WINDOW questions per WINDOW_S.
  money     One cap for all Claude calls, CLAUDE_DAILY_USD per day (UTC).

This is one shared passcode for one presenter, not a login: there are no users or roles. Counters are in memory, so a
restart clears them, and an address can be faked. A real deployment would put single sign-on in front instead.
"""
from __future__ import annotations

import hmac
import os
import re
import threading
import time
from collections import deque
from datetime import datetime, timezone

HEADER = "x-presenter-passcode"
WINDOW_S = 600
ASKS_PER_WINDOW = 30
WRONG_PER_WINDOW = 10
MAX_ADDRESSES = 5000

# POST routes that change nothing another visitor can see.
OPEN_POSTS = re.compile(r"^/api/(assistant/ask(/stream)?|whatif|playground/run|failures/[^/]+/run|agents/guardrail-test|presenter/check|"
                        r"inside/(ingestion/try|search(/compare)?|prompt|caches/(key|ask|forget)|sql/check|checks/rules))/?$")

# The list of everyone's questions. One trace stays open: its id is random, and only the person who ran it gets it.
PROTECTED_READS = {"/api/traces"}

_lock = threading.Lock()
_asks: dict[str, deque[float]] = {}
_wrong: dict[str, deque[float]] = {}
_spent: dict[str, float] = {}


def passcode() -> str:
    return os.environ.get("PRESENTER_PASSCODE", "").strip()


def protected(method: str, path: str) -> bool:
    if method in ("GET", "HEAD", "OPTIONS"):
        return method != "OPTIONS" and path.rstrip("/") in PROTECTED_READS
    return path.startswith("/api/") and not OPEN_POSTS.match(path)


def matches(given: str | None) -> bool:
    want = passcode()
    return bool(want) and hmac.compare_digest((given or "").encode(), want.encode())


def _take(store: dict[str, deque[float]], who: str, limit: int, now: float) -> bool:
    """Count one more for `who`, unless that goes over the limit."""
    if who not in store and len(store) >= MAX_ADDRESSES:
        for k in [k for k, seen in store.items() if not seen or now - seen[-1] > WINDOW_S]:
            del store[k]
        if len(store) >= MAX_ADDRESSES:
            return False
    seen = store.setdefault(who, deque())
    while seen and now - seen[0] > WINDOW_S:
        seen.popleft()
    if len(seen) >= limit:
        return False
    seen.append(now)
    return True


def why_denied(given: str | None, who: str) -> tuple[int, str] | None:
    """(status, message) when a protected request must stop here, or None when it may go on."""
    if not passcode() or matches(given):
        return None
    if given:
        with _lock:
            if not _take(_wrong, who, WRONG_PER_WINDOW, time.time()):
                return 429, "Too many wrong passcodes. Wait ten minutes and try again."
        return 401, "That presenter passcode is not right."
    return 401, "This needs the presenter passcode."


def may_ask(who: str, given: str | None = None) -> bool:
    if matches(given):
        return True
    with _lock:
        return _take(_asks, who, ASKS_PER_WINDOW, time.time())


def daily_cap_usd() -> float:
    try:
        return float(os.environ.get("CLAUDE_DAILY_USD", "5"))
    except ValueError:
        return 5.0


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def add_spend(usd: float | None) -> None:
    with _lock:
        day = _today()
        for old in [d for d in _spent if d != day]:
            del _spent[old]
        _spent[day] = _spent.get(day, 0.0) + (usd or 0.0)


def spent_today() -> float:
    return _spent.get(_today(), 0.0)


def over_budget() -> str | None:
    """Checked before a run starts. A run that has started may finish, so the day can end slightly over the cap."""
    if spent_today() < daily_cap_usd():
        return None
    return (f"The demo has used its Claude budget for today (${daily_cap_usd():.2f}). It starts again at midnight UTC. "
            "Pages that do not call Claude still work.")


def reset_counters() -> None:
    """For tests."""
    with _lock:
        _asks.clear()
        _wrong.clear()
        _spent.clear()
