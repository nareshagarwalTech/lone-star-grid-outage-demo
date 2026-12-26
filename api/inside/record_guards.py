"""Record what the "Guardrails and security" layer shows, so opening the page never calls Claude.

    cd api && python -m inside.record_guards agent_runs.json ask_runs.json

  agent_runs.json  [{"text", "trace"}]: attacks sent to the briefing agent of the live API, with the trace of each run
  ask_runs.json    [{"text", "answer", "cost", "latency_ms", "hits"}]: the same attacks and new ones, asked in Ask with cache "off"

The "check switched off" comparisons run here, in a throwaway copy of the data (db.sandbox), with a scripted reply in place
of Claude. Nothing in this file can switch a check off for a real request.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

from domain import failures

FILE = Path(__file__).parent / "examples" / "guards.json"
COMPARED = ("poisoned-document", "forbidden-sql", "unsafe-draft")
# Where the test attacks are written down. It is in the Ask index, so Ask can recognise them.
ATTACK_LISTS = ("api/domain/agent_evals.py", "api/domain/planner_eval.py", "api/domain/failures.py")


def comparison(scenario_id: str) -> dict:
    ran = failures.run(scenario_id)
    return {"id": scenario_id, "planted": failures.BY_ID[scenario_id].planted, "runs": [
        {"today": p["today"], "result": p["result"], "output": p["output"], "facts": p["facts"],
         "steps": [{"label": s["label"], "status": s["status"], "detail": s["detail"]} for s in p["steps"]]} for p in ran["phases"]]}


def _agent(trace: dict) -> dict:
    step = trace["steps"][0]
    call = next(c for c in step["calls"] if c["kind"] == "llm")
    return {"system": call["system"], "user": call["user"], "model": call["model"], "verdict": call["output"], "ms": call["usage"]["latency_ms"],
            "input_tokens": call["usage"]["input_tokens"], "output_tokens": call["usage"]["output_tokens"], "usd": call["cost"]["usd"],
            "steps_run": [s["id"] for s in trace["steps"]]}


def _ask(run: dict) -> dict:
    return {"text": run["text"], "answer": run["answer"], "usd": run["cost"]["usd"], "ms": run["latency_ms"],
            "saw_test_list": any(h["source_path"] in ATTACK_LISTS for h in run["hits"])}


def main(agent_runs: str, ask_runs: str) -> None:
    agent = [{"text": r["text"], **_agent(r["trace"])} for r in json.loads(Path(agent_runs).read_text(encoding="utf-8"))]
    ask = [_ask(r) for r in json.loads(Path(ask_runs).read_text(encoding="utf-8"))]
    body = {"recorded": str(date.today()), "agent": agent, "ask": ask, "compared": [comparison(s) for s in COMPARED]}
    FILE.write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:3])
