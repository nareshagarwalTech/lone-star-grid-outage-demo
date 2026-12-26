"""Measure how the Storm Planner behaves, for the layer "Agent tools and memory", and save the results.

    cd api && python -m inside.agent_experiments        (about a minute, no Claude key needed, nothing is paid for)

Claude's decisions are not made here. They are read from planner_runs.json, the real runs recorded on the live server, and
fed back through the app's own graph, tools and checks. So everything around Claude is the real thing, run again: the
messages, the tool results, the saved states and the pause. One more experiment plants a "Claude" that never finishes.

Each part runs in a process of its own on a throwaway data folder, because the question is often what a new process
still knows.
"""
from __future__ import annotations

import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from typing import Any

FILE = Path(__file__).with_name("agent_experiments.json")
EXAMPLE = "hospitals"
SIZE = {"default": str, "ensure_ascii": False}


def _size(value: Any) -> int:
    return len(json.dumps(value, **SIZE).encode())


def _recorded() -> dict[str, dict]:
    from domain import planner_eval

    return {r["id"]: r for r in json.loads(planner_eval.FILE.read_text())["runs"]}


def _claude(run: dict, turns: int | None = None, crash: bool = False):
    """A stand-in server that answers with the tool calls Claude really made in this run, with their real ids."""
    from domain import stand_in as si

    replies = [si.Reply(stop_reason="tool_use", tools=[{"id": c["id"], "name": c["tool"], "input": {"why": c["why"], **c["input"]}} for c in e["calls"]])
               for e in run["events"] if e["event"] == "turn"][:turns]

    class Recorded(si.StandIn):
        bodies: list[dict] = []

        def handle_request(self, request):
            body = json.loads(request.read())
            if si.caller(body) == "planner":
                if crash and len(self.bodies) == turns:
                    time.sleep(1)  # Claude takes a second or more to answer, so the last state is on disk by then
                    os._exit(9)  # the process ends here, as in a crash or a restart
                self.bodies.append(body)
            return super().handle_request(request)

    return Recorded({"triage": [si.data(is_unsafe=False, category="none", reason="Ordinary planning goal")], "planner": replies})


def _go(run: dict, server) -> list[dict]:
    from domain import llm, planner

    with llm.stand_in(server):
        return list(planner.events(run["goal"], run["storm_id"]))


def _config(thread: str) -> dict:
    return {"configurable": {"thread_id": thread}, "recursion_limit": 80}


# ------------------------------------------------------------------ the parts
def seed() -> dict:
    from domain import pipeline

    pipeline.seed_reset(42)
    return {}


def replay() -> dict:
    """Every recorded run once more. The example is left waiting for a person."""
    from domain import planner

    same = total = 0
    example: dict[str, Any] = {}
    for id, run in _recorded().items():
        if not run["score"]["turns"]:
            continue
        server = _claude(run)
        events = _go(run, server)
        was = [e["result"] for e in run["events"] if e["event"] == "tool_result"]
        now = [e["result"] for e in events if e["event"] == "tool_result"]
        total += len(was)
        same += sum(a == b for a, b in zip(was, now))
        if id != EXAMPLE:
            continue
        thread = events[0]["thread_id"]
        g = planner.graph()
        states = [{"after": h.metadata.get("step"), "next": list(h.next), "messages": len(h.values.get("messages") or []),
                   "bytes": sum(_size(v) for v in h.values.values())} for h in reversed(list(g.get_state_history(_config(thread))))]
        now_state = g.get_state(_config(thread)).values
        example = {"thread": thread, "system": server.bodies[0]["system"], "messages": server.bodies[-1]["messages"] + now_state["messages"][-2:],
                   "states": states, "fields": {k: _size(v) for k, v in now_state.items()}}
    return {"replay": {"calls": total, "same": same}, "example": example}


def _outcome(thread: str) -> dict:
    """What a person gets who approves this run now."""
    from domain import agents, db

    def saved() -> int:
        return db.scalar("SELECT COUNT(*) FROM meta.storm_plans WHERE thread_id=?", [thread]) if db.table_exists("meta", "storm_plans") else 0

    try:
        r = agents.decide(thread, "approve", approver="Example approver")
        return {"status": r["status"], "error": None, "plans_saved": saved()}
    except Exception as e:
        said = "unknown run" if isinstance(e, KeyError) else str(e).replace(thread, "this run")
        return {"status": None, "error": f"{type(e).__name__}: {said}", "plans_saved": saved()}


def approve(thread: str) -> dict:
    """A new process, the same files."""
    first = _outcome(thread)
    return {"first": first, "second": _outcome(thread)}


def crash() -> dict:
    """The process ends while Claude is being asked for its third decision."""
    run = _recorded()[EXAMPLE]
    _go(run, _claude(run, turns=2, crash=True))
    raise SystemExit("The run did not reach its third decision")


def after_crash() -> dict:
    """A new process finds the saved state of the run that was cut off, and tries to go on."""
    from domain import agents, planner

    g = planner.graph()
    row = sqlite3.connect(str(agents.db.DATA_DIR / "langgraph_checkpoints.db")).execute("SELECT thread_id FROM checkpoints ORDER BY checkpoint_id DESC LIMIT 1").fetchone()
    s = next(g.get_state_history(_config(row[0])))
    try:
        for _ in g.stream(None, _config(row[0])):
            pass
        error = None
    except Exception as e:
        error = type(e).__name__
    return {"next": list(s.next), "messages": len(s.values["messages"]), "error": error, "waiting_for_approval": len(agents.list_approvals("PENDING"))}


def stuck() -> dict:
    """A model that asks for the forecast every time and never finishes."""
    from domain import planner
    from domain import stand_in as si

    run = {"goal": "12 crews, hospitals first", "storm_id": "alpha"}
    server = si.StandIn({"triage": [si.data(is_unsafe=False, category="none", reason="Ordinary planning goal")],
                         "planner": [si.use("get_forecast", why="Look at the forecast again.")]})
    events = _go(run, server)
    out = next(e for e in events if e["event"] == "outcome")
    warned = [m for m in planner.graph().get_state(_config(events[0]["thread_id"])).values["messages"] if m["role"] == "user" and isinstance(m["content"], list)]
    at = next(i for i, m in enumerate(warned, 1) if any(b["type"] == "text" for b in m["content"]))
    return {"turns": sum(e["event"] == "turn" for e in events), "tool_calls": sum(e["event"] == "tool_result" for e in events),
            "warned_after": at, "warning": next(b["text"] for b in warned[at - 1]["content"] if b["type"] == "text"), "ended": out["reason"]}


def twice() -> dict:
    """The same goal two times. The first plan is approved before the second run starts."""
    run = _recorded()[EXAMPLE]
    first = _claude(run)
    approved = _outcome(_go(run, first)[0]["thread_id"])
    second = _claude(run)
    second.bodies = []
    _go(run, second)
    return {"first_approved": approved["status"] == "APPROVED", "same_first_request": first.bodies[0] == second.bodies[0],
            "messages_in_first_request": len(second.bodies[0]["messages"])}


BAD_CALLS: list[dict[str, Any]] = [
    {"id": "name", "label": "A tool that does not exist", "tool": "dispatch_crews", "input": {"crews": 12}},
    {"id": "input", "label": "A zone that does not exist", "tool": "find_segments", "input": {"zones": ["Dallas"]}},
    {"id": "order", "label": "Skipping a step", "tool": "build_plan", "input": {"teams": [{"purpose": "All lines", "crews": 12}]}, "fresh": True},
    {"id": "goal", "label": "Changing the goal", "tool": "set_requirements", "input": {"crews": 20, "first_site_types": ["hospital"]}, "fresh": True},
    {"id": "locked", "label": "Weakening the goal later", "tool": "set_requirements", "input": {"crews": 12}},
    {"id": "failed", "label": "Handing over a failed plan", "tool": "submit_plan",
     "input": {"plan_id": "v1", "summary": "Twelve crews patrol the lines where the most customers are expected to lose power."}},
    {"id": "number", "label": "A made-up number", "tool": "submit_plan",
     "input": {"plan_id": "v2", "summary": "One crew patrols the hospital lines first. The plan covers 25,000 expected customers."}},
    {"id": "words", "label": "An order instead of a proposal", "tool": "submit_plan",
     "input": {"plan_id": "v2", "summary": "Dispatch crews to the hospital lines now, then to the lines with the most customers."}},
]


def refusals() -> dict:
    """Bad calls, tried on the real tools. v1 misses the hospital lines and v2 passes."""
    from domain.planner_tools import Toolbox, ToolError

    def ready(fresh: bool) -> Toolbox:
        box = Toolbox("alpha", "12 crews, hospitals first")
        if not fresh:
            box.call("set_requirements", {"crews": 12, "first_site_types": ["hospital"]})
            for teams in ([{"purpose": "All lines", "crews": 12}],
                          [{"purpose": "Hospital lines", "crews": 1, "site_types": ["hospital"]}, {"purpose": "Most customers", "crews": 11}]):
                box.call("build_plan", {"teams": teams})
        return box

    boxes = {fresh: ready(fresh) for fresh in (True, False)}
    out = []
    for b in BAD_CALLS:
        try:
            boxes[b.get("fresh", False)].call(b["tool"], b["input"])
            raise SystemExit(f"{b['id']} was accepted")
        except ToolError as e:
            out.append({k: b[k] for k in ("id", "label", "tool", "input")} | {"answer": str(e)})
    return {"refusals": out}


def mcp() -> dict:
    """The raw messages an outside AI client and this server exchange, over the app's own HTTP route."""
    from fastapi.testclient import TestClient
    from mcp.types import LATEST_PROTOCOL_VERSION

    os.environ["SKIP_BOOTSTRAP"] = "1"
    from domain import mcp_tools
    from main import app

    meta = {"io.modelcontextprotocol/protocolVersion": LATEST_PROTOCOL_VERSION, "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": {"name": "example-client", "version": "1.0.0"}}
    asks = [("List the tools", "tools/list", {}), ("Call one", "tools/call", {"name": "get_forecast", "arguments": {"storm": "alpha"}}),
            ("Ask for a tool that is not offered", "tools/call", {"name": "submit_plan", "arguments": {"storm": "alpha"}})]
    out = []
    with TestClient(app) as http:
        for n, (label, method, params) in enumerate(asks, 1):
            body = {"jsonrpc": "2.0", "id": n, "method": method, "params": {**params, "_meta": meta}}
            head = {"Accept": "application/json, text/event-stream", "Host": "localhost:8000", "MCP-Protocol-Version": LATEST_PROTOCOL_VERSION, "Mcp-Method": method}
            if "name" in params:
                head["Mcp-Name"] = params["name"]
            r = http.post(mcp_tools.PATH, headers=head, json=body)
            out.append({"label": label, "request": body, "status": r.status_code, "answer": r.json()})
    return {"path": mcp_tools.PATH, "protocol": LATEST_PROTOCOL_VERSION, "exchanges": out}


PARTS = {f.__name__: f for f in (seed, replay, approve, crash, after_crash, stuck, twice, refusals, mcp)}


# ------------------------------------------------------------------ running them
def _part(folder: Path, name: str, *args: str) -> dict | None:
    out = folder.parent / f"{folder.name}-{name}.json"
    env = {**os.environ, "DATA_DIR": str(folder), "HUB_DB_PATH": str(folder / "hub.duckdb"), "LLM_MODE": "offline"}
    env.pop("ANTHROPIC_API_KEY", None)
    done = subprocess.run([sys.executable, "-W", "ignore", "-m", "inside.agent_experiments", name, str(out), *args], env=env, cwd=Path(__file__).parents[1])
    if name == "crash":
        if done.returncode != 9:
            raise SystemExit("The planted crash did not happen")
        return None
    done.check_returncode()
    return json.loads(out.read_text(encoding="utf-8"))


def main() -> None:
    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="lsg-agents-") as tmp:
        clean = Path(tmp) / "clean"
        clean.mkdir()
        _part(clean, "seed")

        def copy(name: str) -> Path:
            return Path(shutil.copytree(clean, Path(tmp) / name))

        kept = copy("kept")
        r = _part(kept, "replay")
        thread = r["example"].pop("thread")

        def crashed() -> dict | None:
            _part(folder := copy("cut"), "crash")
            return _part(folder, "after_crash")

        with ThreadPoolExecutor(3) as pool:
            jobs = {"kept": pool.submit(_part, kept, "approve", thread), "lost": pool.submit(_part, copy("lost"), "approve", thread), "middle": pool.submit(crashed),
                    **{name: pool.submit(_part, copy(name), name) for name in ("stuck", "twice", "refusals", "mcp")}}
            d = {name: job.result() for name, job in jobs.items()}
        result = {"recorded": str(date.today()), **r, "restart": {"kept": d["kept"], "lost": d["lost"]["first"], "middle": d["middle"]},
                  "stuck": d["stuck"], "twice": d["twice"], **d["refusals"], "mcp": d["mcp"]}
    FILE.write_text(json.dumps(result, indent=1, **SIZE) + "\n", encoding="utf-8")
    print(f"Saved {FILE.name} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        Path(sys.argv[2]).write_text(json.dumps(PARTS[sys.argv[1]](*sys.argv[3:]), **SIZE), encoding="utf-8")
    else:
        main()
