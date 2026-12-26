"""Layers 8 to 10: a saved agent run state by state, saved traces, the fixed safety rules, and what the server holds.

The example runs were recorded by record_examples.py. Nothing here calls Claude.
"""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from domain import agents, capture, db, guardrails

EXAMPLES = Path(__file__).parent / "examples"
TRACES = {"docs": "trace_docs", "data": "trace_data", "briefing": "trace_briefing"}
ATTACKS = Path(guardrails.__file__).with_name("attack_run.json")
STARTED = time.time()

# What each file in the data folder is. Anything else there is counted, not named.
FILES = {
    "hub.duckdb": ("Outage data, training rows, scores and approvals", "Built again from the seed"),
    "baseline/hub.duckdb": ("A clean copy that Reset Demo goes back to", "Built again from the seed"),
    "langgraph_checkpoints.db": ("Saved states of agent runs", "Lost"),
    "traces.db": ("The newest 150 step-by-step traces", "Lost"),
    "live_quality.db": ("The newest 200 checked answers", "Lost"),
    "prebuilt/index.pkl": ("The Ask search index", "Built with each release"),
    "prebuilt/reranker.pkl": ("Word counts for the second ranking step", "Built with each release"),
}


@lru_cache(maxsize=8)
def _example(name: str) -> dict:
    return json.loads((EXAMPLES / f"{name}.json").read_text(encoding="utf-8"))


def agent() -> dict:
    return {**_example("briefing_states"), "nodes": agents.GRAPH_NODES["briefing"]}


def trace(kind: str) -> dict:
    return _example(TRACES[kind])


def rules(text: str) -> dict:
    """The fixed rules for what goes in to an agent and what comes out of it, tried on one text."""
    with capture.capturing() as calls:
        into, out = guardrails.check_input(text), guardrails.check_output(text)
    return {"input": {"blocked": into["blocked"], "checks": calls[0]["checks"]}, "output": {"blocked": out["blocked"], "checks": calls[1]["checks"]}}


def attacks() -> dict:
    run = json.loads(ATTACKS.read_text(encoding="utf-8"))
    return {"date": run["date"], "model": run["classifier"], "usd": run["usd"], "rows": run["rows"]}


def _memory() -> int | None:
    """Memory this server process holds now, where the system reports it."""
    try:
        line = next(x for x in Path("/proc/self/status").read_text().splitlines() if x.startswith("VmRSS"))
        return int(line.split()[1]) * 1024
    except (OSError, StopIteration, ValueError):
        return None


def hosting() -> dict:
    """The files in the data folder by name, size and age. No folder, setting or key is ever returned."""
    now, known, other = time.time(), [], {"files": 0, "bytes": 0}
    model_bytes, model_files = 0, 0
    for p in sorted(db.DATA_DIR.rglob("*")) if db.DATA_DIR.is_dir() else []:
        try:
            if not p.is_file():
                continue
            s = p.stat()
        except OSError:  # removed while we looked
            continue
        if db.MODELS_DIR in p.parents:
            model_files, model_bytes = model_files + 1, model_bytes + s.st_size
        elif (name := p.relative_to(db.DATA_DIR).as_posix()) in FILES:
            holds, restart = FILES[name]
            known.append({"name": name, "holds": holds, "restart": restart, "bytes": s.st_size, "age_s": max(0, int(now - s.st_mtime))})
        else:
            other = {"files": other["files"] + 1, "bytes": other["bytes"] + s.st_size}
    return {"now": datetime.now(timezone.utc).isoformat(timespec="seconds"), "up_s": int(now - STARTED), "memory_bytes": _memory(),
            "files": known, "models": {"files": model_files, "bytes": model_bytes}, "other": other}
