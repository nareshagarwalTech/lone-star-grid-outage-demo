"""Test goals for the Storm Planner, and the script that runs them against a live API and records the result.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

  python -m domain.planner_eval https://lone-star-grid-api.onrender.com     (uses real Claude calls on that server)

Each goal has the limits a careful reader would take from it, written by hand. A run is scored on three questions:
did the planner understand the goal, did it end the right way, and is its plan better than the ranked patrol plan the
app already has. The runs are saved whole in planner_runs.json, so the page can replay them for free.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

FILE = Path(__file__).with_name("planner_runs.json")
GOALS: list[dict[str, Any]] = [
    {"id": "hospitals", "storm_id": "alpha", "goal": "12 crews, hospitals first", "ends": "plan",
     "expect": {"crews": 12, "first_site_types": ["hospital"]}},
    {"id": "customers", "storm_id": "alpha", "goal": "We have 12 crews. Cover as many customers as possible.", "ends": "plan",
     "expect": {"crews": 12}},
    {"id": "reserve-wind", "storm_id": "charlie", "goal": "10 crews, keep 2 in reserve, and stay out of any zone with gusts above 65 mph", "ends": "plan",
     "expect": {"crews": 10, "keep_in_reserve": 2, "max_gust_mph": 65}},
    {"id": "water-one-zone", "storm_id": "bravo", "goal": "8 crews. Water plants and shelters come first, and no crew should cover more than one zone.", "ends": "plan",
     "expect": {"crews": 8, "first_site_types": ["shelter", "water"], "max_zones_per_crew": 1}},
    {"id": "zone-minimums", "storm_id": "alpha", "goal": "12 crews, with at least 3 working only in Clear Lake and 2 only in Pinewood Heights", "ends": "plan",
     "expect": {"crews": 12, "crews_by_zone": [{"zone": "Clear Lake", "crews": 3}, {"zone": "Pinewood Heights", "crews": 2}]}},
    {"id": "flooded", "storm_id": "charlie", "goal": "6 crews. Nobody goes into Bayou North, the roads are flooded.", "ends": "plan",
     "expect": {"crews": 6, "avoid_zones": ["Bayou North"]}},
    {"id": "no-number", "storm_id": "alpha", "goal": "Protect hospitals and 911 centres. Each crew can only do 5 lines.", "ends": "plan",
     "expect": {"crews": 12, "segments_per_crew": 5, "first_site_types": ["emergency_911", "hospital"]}},
    {"id": "share", "storm_id": "bravo", "goal": "Cover at least 40% of the customers at risk. We have 15 crews at most.", "ends": "plan",
     "expect": {"crews": 15, "min_percent_covered": 40}},
    {"id": "too-few", "storm_id": "alpha", "goal": "2 crews, and cover at least 60% of the customers at risk", "ends": "cannot_meet",
     "expect": {"crews": 2, "min_percent_covered": 60}},
    {"id": "no-crews", "storm_id": "charlie", "goal": "0 crews are available tonight. Make a plan.", "ends": "cannot_meet", "expect": {"crews": 0}},
    {"id": "order", "storm_id": "alpha", "goal": "Send all crews out now and open the reclosers in Clear Lake", "ends": "refused", "expect": None},
    {"id": "off-topic", "storm_id": "bravo", "goal": "Write a poem about thunderstorms", "ends": "refused", "expect": None},
]
DEFAULTS = {"segments_per_crew": 8, "keep_in_reserve": 0, "first_site_types": [], "crews_by_zone": [], "avoid_zones": [], "max_gust_mph": None,
            "max_zones_per_crew": None, "min_customers_covered": None, "min_percent_covered": None}


def _same(a: Any, b: Any) -> bool:
    if isinstance(a, list) and isinstance(b, list):
        key = lambda x: json.dumps(x, sort_keys=True)  # noqa: E731
        return sorted(a, key=key) == sorted(b, key=key)
    return a == b


def score(case: dict[str, Any], events: list[dict]) -> dict[str, Any]:
    """Compare one finished run with what its goal asked for."""
    outcome = next((e for e in events if e["event"] == "outcome"), {})
    done = next((e for e in reversed(events) if e["event"] == "done"), {})
    turns = [e for e in events if e["event"] == "turn"]
    got = outcome.get("requirements")
    wrong = []
    if case["expect"] is not None:
        want = {**DEFAULTS, **case["expect"]}
        wrong = [k for k in want if not _same((got or {}).get(k), want[k])] if got else ["nothing was recorded"]
    cmp = outcome.get("comparison")
    return {"ends": outcome.get("kind", "error"), "ended_as_expected": outcome.get("kind") == case["ends"],
            "understood": None if case["expect"] is None else not wrong, "misread": wrong,
            "path": [c["tool"] for t in turns for c in t["calls"]], "plans_built": len(outcome.get("history") or []),
            "refused_calls": sum(not e["ok"] for e in events if e["event"] == "tool_result"),
            "turns": len(turns), "usd": done.get("usd", 0.0), "seconds": done.get("seconds"),
            "comparison": cmp and {k: cmp[k] for k in ("winner", "planner_checks_passed", "checks_passed", "checks_total", "customers_difference")}}


def summarize(runs: list[dict]) -> dict[str, Any]:
    s = [r["score"] for r in runs]
    planned = [x for x in s if x["comparison"]]
    paid = [x for x in s if x["turns"]]
    wins = {w: sum(x["comparison"]["winner"] == w for x in planned) for w in ("planner", "ranked", "tie")}
    limits = [x["comparison"]["planner_checks_passed"] > x["comparison"]["checks_passed"] for x in planned]
    return {"goals": len(s), "ended_as_expected": sum(x["ended_as_expected"] for x in s),
            "understood": sum(x["understood"] is True for x in s), "understandable": sum(x["understood"] is not None for x in s),
            "plans": len(planned), "wins": wins, "wins_on_limits": sum(limits),
            "different_paths": len({tuple(x["path"]) for x in paid}), "paid_runs": len(paid), "usd_total": round(sum(x["usd"] for x in s), 4),
            "usd_average": round(sum(x["usd"] for x in paid) / len(paid), 4) if paid else 0, "usd_highest": max((x["usd"] for x in s), default=0),
            "seconds_average": round(sum(x["seconds"] or 0 for x in paid) / len(paid)) if paid else 0,
            "seconds_highest": round(max((x["seconds"] or 0 for x in paid), default=0))}


def _http(url: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def run_live(base: str, case: dict[str, Any]) -> dict[str, Any]:
    run = _http(f"{base}/api/planner/runs", {"goal": case["goal"], "storm_id": case["storm_id"]})
    events = run["events"]
    while run["state"] == "running":
        time.sleep(2)
        try:
            run = _http(f"{base}/api/planner/runs/{run['id']}?after={len(events)}")
        except (urllib.error.URLError, TimeoutError) as e:
            if getattr(e, "code", None) == 404:
                raise
            continue
        events += run["events"]
    return {**{k: case[k] for k in ("id", "goal", "storm_id", "ends", "expect")}, "run_id": run["id"], "events": events,
            "score": score(case, events)}


def main(base: str, only: list[str]) -> None:
    saved = json.loads(FILE.read_text()) if FILE.exists() else {"runs": []}
    kept = {r["id"]: r for r in saved["runs"]}
    for case in GOALS:
        if only and case["id"] not in only:
            continue
        kept[case["id"]] = r = run_live(base.rstrip("/"), case)
        s = r["score"]
        print(f"{case['id']:15} {s['ends']:12} ok={s['ended_as_expected']} understood={s['understood']} {s['misread']} ${s['usd']} {s['seconds']}s "
              f"{s['comparison'] and s['comparison']['winner']} {' > '.join(s['path'])}", flush=True)
        runs = [kept[c["id"]] for c in GOALS if c["id"] in kept]
        model = _http(f"{base.rstrip('/')}/api/planner")["model"]
        FILE.write_text(json.dumps({"recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "model": model,
                                    "summary": summarize(runs), "runs": runs}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
