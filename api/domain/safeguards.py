"""Switches that let the failure scenarios show what a safeguard is worth.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Every safeguard is always on for real requests. domain/failures.py can turn one off for a single run, and only inside a
throwaway copy of the data (db.sandbox), to show the same failure with and without it. No API parameter reaches this.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Iterator

from . import db

NAMES = {
    "llm_fallback": "Carry on without Claude when Claude fails",
    "cut_off_notice": "Say so when an answer stops at its length limit",
    "answer_check": "Check a finished Ask answer for orders to act",
    "output_guardrail": "Check an agent draft for actions it may not order",
    "missing_feed_check": "Switch to the no-weather model when the forecast is blank",
    "sql_validator": "Check SQL written by Claude before it runs",
}
_off: ContextVar[frozenset[str]] = ContextVar("lsg_safeguards_off", default=frozenset())


def on(name: str) -> bool:
    return name not in _off.get()


@contextmanager
def without(*names: str) -> Iterator[None]:
    if db.current_sandbox() is None:
        raise RuntimeError("A safeguard can only be switched off inside a sandbox")
    if unknown := set(names) - set(NAMES):
        raise ValueError(f"Unknown safeguards: {sorted(unknown)}")
    token = _off.set(_off.get() | set(names))
    try:
        yield
    finally:
        _off.reset(token)
