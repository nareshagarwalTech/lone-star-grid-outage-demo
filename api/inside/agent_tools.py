"""The layer "Agent tools and memory": the tools as Claude gets them, recorded runs turn by turn, and what was measured around them.

The runs were recorded with real Claude (domain/planner_runs.json). agent_experiments.py made the rest without Claude.
Nothing here calls Claude, scores a line or runs a tool.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from domain import mcp_tools, planner, planner_eval, pricing
from domain.planner_tools import BY_NAME, TOOLS

SAVED = Path(__file__).with_name("agent_experiments.json")
MAX_INPUT = 1500  # characters of a call that a visitor may try


def _turns(run: dict[str, Any], model: str) -> list[dict[str, Any]]:
    """What Claude decided each time, what came back, and the price with and without the prompt cache."""
    results = {e["id"]: e for e in run["events"] if e["event"] == "tool_result"}
    out = []
    for e in (e for e in run["events"] if e["event"] == "turn"):
        t = e["tokens"]
        sent = t["new"] + t["saved"] + t["reused"]
        out.append({"n": e["turn"], "tokens": {**t, "sent": sent},
                    "usd": pricing.cost(model, t["new"], t["written"], cache_write_tokens=t["saved"], cache_read_tokens=t["reused"])["usd"],
                    "usd_no_cache": pricing.cost(model, sent, t["written"])["usd"],
                    "calls": [{"id": c["id"], "tool": c["tool"], "label": c["label"], "why": c["why"], "input": c["input"], "ok": results[c["id"]]["ok"],
                               "failed_check": any(not x["ok"] for x in results[c["id"]]["result"].get("checks", [])), "said": results[c["id"]]["said"]}
                              for c in e["calls"]]})
    return out


@lru_cache(maxsize=1)
def _recorded() -> dict[str, Any]:
    d = json.loads(planner_eval.FILE.read_text(encoding="utf-8"))
    runs = [{"id": r["id"], "goal": r["goal"], "storm": r["storm_id"], "ended": r["score"]["ends"], "usd": r["score"]["usd"], "seconds": r["score"]["seconds"],
             "turns": _turns(r, d["model"]), "against_list": r["score"]["comparison"]} for r in d["runs"]]
    return {"date": d["recorded_at"][:10], "model": d["model"], "summary": d["summary"], "runs": runs}


@lru_cache(maxsize=1)
def _saved() -> dict[str, Any]:
    return json.loads(SAVED.read_text(encoding="utf-8"))


def overview() -> dict[str, Any]:
    schemas = {s["name"]: s for s in planner.TOOL_SCHEMAS}
    saved = _saved()
    price = pricing.PRICES.get(_recorded()["model"], {})
    return {
        "tools": [{"name": t.name, "label": t.label, "ends_run": t.ends_run, "over_mcp": t.name in mcp_tools.READING, "definition": schemas[t.name]} for t in TOOLS],
        "sizes": {"instructions": len(planner.SYSTEM), "tools": len(json.dumps(planner.TOOL_SCHEMAS)), "goal": len(saved["example"]["messages"][0]["content"])},
        "limits": {"turns": planner.MAX_TURNS, "tool_calls": planner.MAX_TOOL_CALLS, "seconds": planner.MAX_SECONDS, "usd": planner.MAX_USD, "daily_usd": planner.daily_usd()},
        "price": {"input": price.get("input"), "output": price.get("output"), "cache_read": price.get("cache_read"), "cache_write": round(price.get("input", 0) * pricing.CACHE_WRITE, 4)},
        "recorded": _recorded(), "saved": saved,
    }


def check(tool: str, text: str) -> dict[str, Any]:
    """Would the tool take this input? The first check of Toolbox.call(), with the words Claude would get. Nothing runs."""
    try:
        args = json.loads(text)
    except json.JSONDecodeError as e:
        return {"accepted": False, "answer": f"This is not JSON: {e.msg}, line {e.lineno}. The Claude API only hands over calls that are."}
    if not isinstance(args, dict):
        return {"accepted": False, "answer": "A call needs named fields, so it starts with { and ends with }."}
    args.pop("why", None)
    try:
        parsed = BY_NAME[tool].input.model_validate(args)
    except ValidationError as e:
        return {"accepted": False, "answer": "The input is not valid. " + " ".join(f"{'.'.join(map(str, x['loc'])) or 'input'}: {x['msg']}." for x in e.errors()[:5])}
    return {"accepted": True, "answer": json.dumps(parsed.model_dump(), ensure_ascii=False)}
