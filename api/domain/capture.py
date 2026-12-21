"""Record the calls one step makes (LLM, SQL, search, rules, arithmetic), so a trace can show real inputs and outputs.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

The code that makes a call reports it with `record(...)`. Outside a `with capturing()` block that is one cheap check
and nothing is kept, so ordinary requests, evals and scripts are unaffected. A ContextVar keeps two requests running at
the same time apart.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator

_calls: ContextVar[list[dict[str, Any]] | None] = ContextVar("captured_calls", default=None)


def active() -> bool:
    return _calls.get() is not None


def record(kind: str, **data: Any) -> None:
    """kind: llm | sql | search | rules | checks | math | lookup"""
    calls = _calls.get()
    if calls is not None:
        calls.append({"kind": kind, **data})


@contextmanager
def capturing() -> Iterator[list[dict[str, Any]]]:
    """Collect every call recorded inside the block. Do not `yield` to a caller from inside it: a generator can be
    resumed on another thread, where the ContextVar has a different value."""
    calls: list[dict[str, Any]] = []
    token = _calls.set(calls)
    try:
        yield calls
    finally:
        _calls.reset(token)
