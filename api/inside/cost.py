"""The layer "Cost, speed and scaling": where the seconds and cents go, what limits them, and what more visitors would change.

Limits and Claude's prices come from the code that uses them. The times were recorded on the live server (cost_recorded.json) or
measured with a limited processor on a development machine (cost_experiments.py). Nothing here calls Claude or scores a line.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from domain import access, answer_cache, assistant, live_quality, llm, planner, planner_eval, pricing, rag_quality

from .runs import _memory

HERE = Path(__file__).parent
MODELS = ("claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5")
THREADS = 40  # the web framework's own default for work that waits (Starlette, through anyio)

# Prices and limits of others, read on the day in CHECKED. They are copied by hand, so the page shows the day and the source.
CHECKED = "2026-12-26"
PLANS = [
    {"id": "free", "name": "Free", "usd": 0, "cpu": 0.1, "memory_mb": 512},
    {"id": "starter", "name": "Starter", "usd": 7, "cpu": 0.5, "memory_mb": 512},
    {"id": "standard", "name": "Standard", "usd": 25, "cpu": 1.0, "memory_mb": 2048},
    {"id": "pro", "name": "Pro", "usd": 85, "cpu": 2.0, "memory_mb": 4096},
]
PLANS_SOURCE = "https://render.com/pricing"
# Claude Sonnet 5.5 and Haiku 5.5 have the same limits, each for itself. Tokens read from the prompt cache do not count as input.
CLAUDE_TIERS = [
    {"name": "Start", "requests": 4_000, "input": 2_000_000, "output": 400_000, "month_usd": 500},
    {"name": "Build", "requests": 10_000, "input": 5_000_000, "output": 1_000_000, "month_usd": 1_000},
    {"name": "Scale", "requests": 13_000, "input": 10_000_000, "output": 2_000_000, "month_usd": 200_000},
]
CLAUDE_TIERS_SOURCE = "https://platform.claude.com/docs/en/api/rate-limits"


def _read(name: str) -> dict[str, Any]:
    return json.loads((HERE / name).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _fixed() -> dict[str, Any]:
    """Everything that stays the same until the next release."""
    by_id = {a["id"]: a for a in rag_quality.recorded_run()["answers"]}
    docs = [by_id[q["id"]] for q in rag_quality.docs_questions()]
    ms = [a["latency_ms"] for a in docs]
    runs = json.loads(planner_eval.FILE.read_text(encoding="utf-8"))
    example = next(r for r in runs["runs"] if r["id"] == "hospitals")
    return {
        "recorded": _read("cost_recorded.json"), "measured": _read("cost_experiments.json"),
        "planner": {**{k: runs["summary"][k] for k in ("paid_runs", "usd_average", "usd_highest", "seconds_average", "seconds_highest")}, "date": runs["recorded_at"][:10],
                    "example": {"goal": example["goal"], "usd": example["score"]["usd"], "seconds": example["score"]["seconds"],
                                "turns": sum(e["event"] == "turn" for e in example["events"])}},
        "test_set": {"answers": len(docs), "date": rag_quality.recorded_run()["run"]["date"], "usd": sum(a["usd"] for a in docs) / len(docs),
                     "half_ms": rag_quality.percentile(ms, 50), "most_ms": rag_quality.percentile(ms, 95),
                     "target_half_ms": rag_quality.TARGETS["p50_ms"][1], "target_most_ms": rag_quality.TARGETS["p95_ms"][1], "target_usd": rag_quality.TARGETS["usd_per_answer"][1]},
        "prices": {"as_of": pricing.AS_OF, "cache_write": pricing.CACHE_WRITE,
                   "models": [{"model": m, "input": p["input"], "output": p["output"], "cache_read": p.get("cache_read")} for m in MODELS for p in [pricing.PRICES[m]]]},
        "others": {"checked": CHECKED, "plans": PLANS, "plans_source": PLANS_SOURCE, "claude": CLAUDE_TIERS, "claude_source": CLAUDE_TIERS_SOURCE},
    }


def overview() -> dict[str, Any]:
    return {
        **_fixed(),
        "limits": {
            "asks": access.ASKS_PER_WINDOW, "minutes": access.WINDOW_S // 60, "daily_usd": access.daily_cap_usd(),
            "planner_run_usd": planner.MAX_USD, "planner_daily_usd": planner.daily_usd(), "planner_turns": planner.MAX_TURNS, "planner_seconds": planner.MAX_SECONDS,
            "timeout_s": llm.TIMEOUT_S, "retries": llm.MAX_RETRIES, "judge_waiting": live_quality.MAX_WAITING, "kept_answers": answer_cache.MAX_ENTRIES, "threads": THREADS, "ask_fixed_tokens": pricing.estimate_tokens(assistant.SYSTEM)},
        "now": {"spent_usd": round(access.spent_today(), 4), "memory_bytes": _memory()},
    }
