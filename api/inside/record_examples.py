"""Record the example runs that Inside the System always has, so the page never depends on what visitors ran.

    cd api && python -m inside.record_examples docs.json data.json

The two files are traces of real questions, saved from GET /api/traces/{id} on the live API. The briefing runs here, in a
throwaway copy of the data, through the real graph up to the approval and on to the end. Without a Claude key the app's
own template writes the draft, and the saved file says so.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

from domain import agents, db, llm, scoring, traces

FOLDER = Path(__file__).parent / "examples"
PREVIEW = 700
APPROVER = "Example approver"


def _state(values: dict) -> dict:
    out = {}
    for k, v in values.items():
        text = json.dumps(v, default=str, ensure_ascii=False)
        out[k] = {"bytes": len(text.encode()), "text": text[:PREVIEW], "cut": len(text) > PREVIEW}
    return out


def briefing() -> tuple[dict, dict]:
    """(the saved states, the trace) of one Storm Alpha briefing that a person approves."""
    with db.sandbox(("gold.gold_scores",)):
        db.append_df("gold.gold_scores", scoring._score_frame(scoring.build_scoring_frame("alpha"), "alpha", "example"))
        events = list(agents.run_events("briefing", "Prepare the storm briefing for scenario alpha.", "alpha", bypass_cache=True))
        thread = events[0]["thread_id"]
        waiting = len(list(agents._graph("briefing").get_state_history({"configurable": {"thread_id": thread}})))
        agents.decide(thread, "approve", approver=APPROVER)
        history = list(agents._graph("briefing").get_state_history({"configurable": {"thread_id": thread}}))
        trace = traces.get(thread)
    trace["facts"].pop("planted", None)  # a real run on a copy of the data, not a failure scenario
    saved, before = [], {}
    for h in reversed(history):
        state = _state(h.values)
        saved.append({"after": before.get("next"), "next": list(h.next), "changed": [k for k in state if state[k] != before.get("state", {}).get(k)],
                      "state": state, "bytes": sum(s["bytes"] for s in state.values())})
        before = {"next": list(h.next), "state": state}
    return {"recorded": str(date.today()), "llm": llm.mode(), "graph": "briefing", "storm": "alpha", "paused_at": waiting - 1, "saved": saved}, trace


def main(docs: str, data: str) -> None:
    FOLDER.mkdir(exist_ok=True)
    states, trace = briefing()
    for name, body in (("briefing_states", states), ("trace_briefing", trace), ("trace_docs", json.loads(Path(docs).read_text(encoding="utf-8"))),
                       ("trace_data", json.loads(Path(data).read_text(encoding="utf-8")))):
        (FOLDER / f"{name}.json").write_text(json.dumps(body, ensure_ascii=False, indent=1, default=str) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:3])
