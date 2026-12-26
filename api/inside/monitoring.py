"""The layer "Drift and monitoring": what the app's own checks saw on past days, and what they miss.

The replay takes minutes of computing, so its results are saved in monitoring_experiments.json (made by
monitoring_experiments.py) and the page labels them as saved. They stay on disk between requests: this layer keeps
nothing in the server's memory.
"""
from __future__ import annotations

import json
from pathlib import Path

from domain import db, drift, llm
from domain.rag_quality import recorded_run

FILE = Path(__file__).with_name("monitoring_experiments.json")


def overview() -> dict:
    """The saved replay, whether it still belongs to the app's data, and the limits the app uses today."""
    saved = json.loads(FILE.read_text())
    now = db.query_rows("SELECT COUNT(*) AS rows, SUM(label) AS yes FROM gold.gold_training_set")[0]
    seed = int(db.get_state("active_seed", "42") or 42)
    return {"saved": saved, "saved_fits": (saved["rows"], saved["yes"], saved["seed"]) == (int(now["rows"]), int(now["yes"]), seed),
            "watch": drift.PSI_AMBER, "act": drift.PSI_RED,
            "claude": {"now": llm.model_id("main"), "judge": llm.model_id("fast"), "live": llm.mode() == "live",
                       "tested": recorded_run()["answers"][0]["model"], "tested_on": recorded_run()["run"]["date"]}}
