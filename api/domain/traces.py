"""Step-by-step traces: what went into each step of a run, what happened inside it, and what came out.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Covers the two flows that make a chain of calls: a question to Ask Lone Star Grid (domain/assistant.py) and a LangGraph
agent run (domain/agents.py). Values are recorded from the real run as it happens (domain/capture.py), never rebuilt.

A trace holds the prompts, SQL, search scores and results of one run. Contact details and keys are masked, long text is
cut, and environment variables are never read here. Anyone with the link can open a trace. The list leaves out runs that
a guardrail refused, because their text is often something that should not be on show.

Traces live in their own SQLite file, so "Reset Demo" keeps them. On a host with no permanent disk they are lost when the
server restarts. Runs of a failure scenario (domain/failures.py) are kept apart from real ones: they are marked
`planted`, open only by their link, and never push a real run out. A recording problem is logged and never costs anyone their answer.
"""
from __future__ import annotations

import json
import logging
import re
import sqlite3
import threading
import time
import uuid
import zlib
from contextlib import closing, contextmanager, nullcontext
from datetime import datetime, timezone
from typing import Any, ContextManager, Iterator

from . import capture, db, pricing

log = logging.getLogger("lonestar")
KEEP = 150  # newest traces kept
MAX_TEXT = 24_000  # characters kept of any one text
MAX_ITEMS = 60  # entries kept of any one list
MAX_BODY = 1_500_000  # characters of JSON in one trace
_LOCK = threading.Lock()

# Where each step's code is, checked by tests/test_traces.py. A step id may carry a suffix ("sql-run-retry", "tool-ab12").
CODE: dict[str, tuple[str, str]] = {
    "guardrail": ("assistant", "guard"), "cache": ("answer_cache", "lookup"), "cache-save": ("answer_cache", "store"),
    "route": ("assistant", "ask_stream"), "route-question": ("assistant", "_route"), "index": ("rag", "HybridIndex"),
    "retrieve": ("rag", "HybridIndex"), "order": ("claude_order", "order"), "sql-generate": ("text_to_sql", "generate"),
    "sql-validate": ("text_to_sql", "validate"), "sql-run": ("text_to_sql", "run"), "sql": ("assistant", "_stream_sql"),
    "generate": ("llm", "stream_text"), "verify": ("assistant", "ask_stream"), "endpoint": ("assistant", "_stream_databricks"),
    "cut-off": ("assistant", "ask_stream"), "answer-check": ("guardrails", "check_answer"),
    "tool": ("assistant", "_stream_databricks"), "llm": ("assistant", "_stream_databricks"),
    "quality": ("live_quality", "judge"),
}


# Steps that run more than once by design, so a second run is not a retry.
NOT_RETRIES = ("human_approval_gate", "route-question", "choose_next", "use_tools")


def code_for(kind: str, step_id: str) -> str | None:
    if kind == "agent":
        if step_id in ("check_goal", "choose_next", "use_tools", "save_plan"):
            return f"api/domain/planner.py · {step_id}()"
        return f"api/domain/agents.py · {step_id}()"
    name = next((k for k in sorted(CODE, key=len, reverse=True) if step_id == k or step_id.startswith(k + "-")), None)
    return f"api/domain/{CODE[name][0]}.py · {CODE[name][1]}" if name else None


def _clean(x: Any) -> Any:
    """JSON-safe, masked and cut to size."""
    from .live_quality import mask  # imports the scoring code, which imports the assistant

    if x is None or isinstance(x, (bool, int)):
        return x
    if isinstance(x, float):
        return x if x == x and abs(x) != float("inf") else None
    if isinstance(x, dict):
        return {str(k): _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple, set)):
        items = list(x)
        return [_clean(v) for v in items[:MAX_ITEMS]] + (
            [f"… {len(items) - MAX_ITEMS} more not kept"] if len(items) > MAX_ITEMS else [])
    s = str(x)
    return mask(s if len(s) <= MAX_TEXT else s[:MAX_TEXT] + f"\n… {len(s) - MAX_TEXT:,} more characters not kept")


def _words(text: str) -> set[str]:
    return {w for p in (r"[a-z0-9]+", r"[a-z0-9_]+(?:[-.][a-z0-9_]+)*") for w in re.findall(p, text.casefold())}


def _strings(x: Any) -> Iterator[str]:
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from _strings(v)
    elif isinstance(x, (list, tuple)):
        for v in x:
            yield from _strings(v)


def _hide_pieces(x: Any, pieces: set[str]) -> Any:
    """Search and cache steps list a question word by word, so the parts of a masked email or key must go too."""
    if isinstance(x, dict):
        return {k: _hide_pieces(v, pieces) for k, v in x.items()}
    if isinstance(x, list):
        return [_hide_pieces(v, pieces) for v in x]
    return "[hidden]" if isinstance(x, str) and len(x) <= 80 and _words(x) & pieces else x


def _private(body: dict) -> dict:
    from .live_quality import mask

    clean = _clean(body)
    pieces: set[str] = set()
    for s in _strings(body):
        if s != (m := mask(s)):
            pieces |= _words(s) - _words(m)
    if pieces:
        for s in clean["steps"]:
            s["calls"] = [_hide_pieces(c, pieces) if c["kind"] in ("search", "lookup") else c for c in s["calls"]]
    return clean


def _priced(call: dict) -> dict:
    """Add the token count and cost working to an LLM call."""
    if call.get("kind") != "llm" or call.get("cost") or call.get("error"):
        return call
    u = call.get("usage") or {}
    model, tin = u.get("model_id") or call.get("model"), u.get("input_tokens")
    if "offline" in str(model):
        return call
    if tin:
        cost = pricing.cost(model, tin, u.get("output_tokens", 0))
    else:
        out = call.get("output")
        cost = pricing.cost(model, pricing.estimate_tokens(str(call.get("system")) + str(call.get("user")), model),
                            pricing.estimate_tokens(out if isinstance(out, str) else json.dumps(out, default=str), model), True)
    return {**call, "cost": cost}


class Recorder:
    """Builds one trace. Every public method swallows its own errors: recording must never break the run."""

    def __init__(self, kind: str, title: str, id: str | None = None, body: dict | None = None):
        self.id: str | None = id or uuid.uuid4().hex[:16]
        self._t0 = time.time()
        self._saved = False
        self.body: dict[str, Any] = body or {
            "id": self.id, "kind": kind, "title": title, "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "status": "running", "outcome": None, "active_ms": 0, "steps": [], "facts": {}}
        self._base_ms: int = self.body["active_ms"]
        self._pending: dict[str, dict] = {}

    def _now(self) -> int:
        return self._base_ms + int((time.time() - self._t0) * 1000)

    def _last(self, step_id: str) -> dict | None:
        return next((s for s in reversed(self.body["steps"]) if s["id"] == step_id), None)

    def step(self, step_id: str, label: str, status: str, summary: str = "", ms: int | None = None, **data: Any) -> None:
        """Start or finish a step. A step that already finished and is reported again was run again: it gets its own row."""
        try:
            s = self._last(step_id)
            if s is None or s["status"] != "running":
                attempt = 1 + sum(x["id"] == step_id for x in self.body["steps"])
                s = {"n": len(self.body["steps"]) + 1, "id": step_id, "attempt": attempt, "label": label,
                     "at_ms": max(0, self._now() - (ms or 0)), "code": code_for(self.body["kind"], step_id),
                     "input": {}, "output": {}, "calls": [], "next": None}
                self.body["steps"].append(s)
            s.update({"label": label, "status": status, "summary": summary, "ms": ms})
            self._merge(s, {**self._pending.pop(step_id, {}), **{k: v for k, v in data.items() if v is not None}})
        except Exception:
            log.exception("trace: could not record a step")

    @staticmethod
    def _merge(s: dict, data: dict) -> None:
        for k, v in data.items():
            if k in ("input", "output"):
                s[k] = {**s[k], **v}
            elif k == "calls":
                s[k] = [*s[k], *v]
            else:
                s[k] = v

    def add(self, step_id: str, **data: Any) -> None:
        """Attach input, output, calls or next to the running step, or to the next one reported with this id."""
        try:
            s = self._last(step_id)
            if s is not None and s["status"] == "running":
                self._merge(s, data)
            else:
                p = self._pending.setdefault(step_id, {"input": {}, "output": {}, "calls": []})
                self._merge(p, data)
        except Exception:
            log.exception("trace: could not record details")

    def after(self, step_id: str, to: str, why: str) -> None:
        """The branch taken once this step was done, and the reason."""
        s = self._last(step_id)
        if s is not None:
            s["next"] = {"to": to, "why": why}

    def skip(self, step_id: str, label: str, why: str) -> None:
        self.step(step_id, label, "skipped", why)

    @contextmanager
    def _capture(self, step_id: str) -> Iterator[None]:
        with capture.capturing() as calls:
            try:
                yield
            finally:
                self.add(step_id, calls=calls)

    def capture(self, step_id: str) -> ContextManager[None]:
        """Attach every call made inside the block to a step. Never yield to a caller from inside it."""
        return self._capture(step_id)

    def llm(self, step_id: str, system: str, user: str, output: str, usage: dict, tier: str = "main") -> None:
        """A streamed LLM call (domain/llm.py stream_text), recorded once the text is complete."""
        self.add(step_id, calls=[{"kind": "llm", "model": usage.get("model_id"), "tier": tier, "system": system,
                                  "user": user, "output": output, "usage": dict(usage), "streamed": True,
                                  "max_tokens": usage.get("max_tokens"),
                                  **({"error": usage["error"]} if usage.get("error") else {})}])

    def observe(self, ev: dict) -> None:
        """Follow the assistant's own step events, so the trace holds exactly the steps the chat shows."""
        if ev.get("event") == "step":
            self.step(ev["id"], ev["label"], ev["status"], ev["detail"], ev["ms"])

    def finish(self, status: str, outcome: str | None = None, **facts: Any) -> None:
        self.body["status"], self.body["outcome"] = status, outcome
        self.body["facts"].update(facts)
        self.save()

    def close(self) -> None:
        """The run ended without a result: the visitor left, or an error stopped it."""
        if not self._saved:
            self.finish("stopped", "The run ended before it finished.")

    def save(self) -> None:
        self._saved = True
        try:
            box = db.current_sandbox()
            if box:
                self.body["facts"]["planted"] = True
                box.extras["trace_id"] = self.id
            self.body["active_ms"] = self._now()
            for s in self.body["steps"]:
                if s["status"] == "running":
                    s["status"] = "failed" if self.body["status"] == "failed" else "stopped"
                s["calls"] = [_priced(c) for c in s["calls"]]
            body = _private(self.body)
            costs = [c["cost"] for s in body["steps"] for c in s["calls"] if c.get("cost")]
            body["cost"] = pricing.total(costs)
            raw = json.dumps(body, default=str)
            for s in body["steps"] if len(raw) > MAX_BODY else []:
                s.update({"input": {}, "output": {}, "calls": [], "too_large": True})
                raw = json.dumps(body, default=str)
            listed = int(body["status"] != "blocked" and not box)
            with _LOCK, closing(_connect()) as c, c:
                c.execute("INSERT OR REPLACE INTO traces VALUES (?,?,?,?,?,?)",
                          (self.id, body["kind"], body["created"], listed,
                           json.dumps(_summary(body)), zlib.compress(raw.encode())))
                c.execute("DELETE FROM traces WHERE listed=? AND id NOT IN (SELECT id FROM traces WHERE listed=? "
                          "ORDER BY created DESC, rowid DESC LIMIT ?)", (listed, listed, KEEP))
        except Exception:
            log.exception("trace: could not save")


class _Off(Recorder):
    """Used when nobody asked for a trace (evals, scripts): same calls, nothing kept."""

    def __init__(self) -> None:
        self.id = None

    def step(self, *a: Any, **k: Any) -> None: ...
    def add(self, *a: Any, **k: Any) -> None: ...
    def after(self, *a: Any, **k: Any) -> None: ...
    def save(self) -> None: ...
    def finish(self, *a: Any, **k: Any) -> None: ...
    def close(self) -> None: ...

    def capture(self, step_id: str) -> ContextManager[None]:
        return nullcontext()


OFF = _Off()


def _summary(body: dict) -> dict:
    """The list row. `marks` says what did not go straight through, with the first step where it happened."""
    marks: dict[str, int] = {}
    for s in body["steps"]:
        if s["status"] in ("failed", "blocked", "warning"):
            marks.setdefault(s["status"], s["n"])
        if s["attempt"] > 1 and s["id"] not in NOT_RETRIES or s["id"].endswith("-retry"):
            marks.setdefault("retried", s["n"])
        if any(c.get("error") for c in s["calls"]):
            marks.setdefault("call failed", s["n"])
    if body["facts"].get("fallback"):
        marks["fallback"] = next((s["n"] for s in body["steps"] if s["status"] in ("failed", "warning")), 1)
    return {"id": body["id"], "kind": body["kind"], "title": body["title"][:300], "created": body["created"],
            "status": body["status"], "outcome": body["outcome"], "active_ms": body["active_ms"],
            "steps": sum(s["status"] != "skipped" for s in body["steps"]), "llm_calls": body["cost"]["calls"],
            "usd": body["cost"]["usd"], "marks": marks, "cache": body["facts"].get("cache")}


def _connect() -> sqlite3.Connection:
    db.DATA_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(db.DATA_DIR / "traces.db", timeout=10)
    c.execute("PRAGMA synchronous=OFF")  # losing the last trace in a crash is fine; slowing an answer is not
    c.execute("CREATE TABLE IF NOT EXISTS traces (id TEXT PRIMARY KEY, kind TEXT, created TEXT, listed INTEGER, "
              "summary TEXT, body BLOB)")
    return c


def recent(kind: str | None = None, limit: int = 50) -> dict:
    with _LOCK, closing(_connect()) as c:
        rows = c.execute("SELECT summary FROM traces WHERE listed=1 AND (? IS NULL OR kind=?) "
                         "ORDER BY created DESC, rowid DESC LIMIT ?", (kind, kind, limit)).fetchall()
    return {"keep": KEEP, "traces": [json.loads(r[0]) for r in rows]}


def _load(trace_id: str) -> dict | None:
    with _LOCK, closing(_connect()) as c:
        r = c.execute("SELECT body FROM traces WHERE id=?", (trace_id,)).fetchone()
    return json.loads(zlib.decompress(r[0])) if r else None


def get(trace_id: str) -> dict | None:
    body = _load(trace_id)
    if body and body["facts"].get("check_id"):
        body["steps"].append(_quality_step(body))
    return body


def resume(trace_id: str, title: str) -> Recorder:
    """Carry on a trace that paused for a person. If its first half is gone, say so and start a new one."""
    body = None
    try:
        body = _load(trace_id)
    except Exception:
        log.exception("trace: could not load")
    rec = Recorder("agent", title, trace_id, body)
    if body is None:
        rec.body["facts"]["first_half_missing"] = True
    return rec


def _quality_step(body: dict) -> dict:
    """The judge runs after the answer was sent, so its result is read when the trace is opened."""
    from . import live_quality

    check_id = body["facts"]["check_id"]
    row = live_quality.get(check_id)
    j = (row or {}).get("judge")
    status = ("done" if all(c["backed"] for c in j["claims"]) else "warning") if j else "running" if row and row["status"] == "checking" else "skipped"
    summary = ("The judge is still reading the answer. Refresh in a few seconds." if status == "running" else
               (row or {}).get("note") or "This score is no longer stored." if not j else
               f"{sum(c['backed'] for c in j['claims'])} of {len(j['claims'])} claims are backed by the evidence.")
    sent = ""
    if j:  # the same layout as live_quality.judge; earlier chat turns are not stored with the answer
        sent = (f"<evidence>\n{row['evidence'] or '(not stored for this answer)'}\n</evidence>\n\n"
                f"<question>\n{row['question']}\n</question>\n\n<answer>\n{row['answer']}\n</answer>")
    call = [] if not j else [{
        "kind": "llm", "model": j["model"], "tier": "fast", "system": live_quality.JUDGE_SYSTEM,
        "user": sent,
        "output": {k: j[k] for k in ("claims", "answers_question", "declined")}, "usage": {"latency_ms": j["ms"]},
        "usd": j["usd"]}]
    return {"n": len(body["steps"]) + 1, "id": "quality", "attempt": 1, "label": "Live quality check", "at_ms": None,
            "code": code_for("ask", "quality"), "status": status, "summary": summary, "ms": (j or {}).get("ms"),
            "input": {"check id": check_id}, "output": {"scores": row["scores"]} if j else {}, "calls": call, "next": None,
            "background": True}
