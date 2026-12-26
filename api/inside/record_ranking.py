"""Run the Claude tests of the layer "Reranking and rewriting" on a live server and save the results.

  cd api && python -m inside.record_ranking https://<api host> [task ...]      (real Claude calls on that server, under $2 for all)
  python -m inside.build_ranking                                               (then score them)

Tasks that are already saved for today's index are returned as they are and cost nothing.
"""
from __future__ import annotations

import json
import sys

import requests

from . import ranking, vectors

if __name__ == "__main__":
    host, tasks = sys.argv[1].rstrip("/"), sys.argv[2:] or list(ranking.TASKS)
    done = dict(ranking.recorded())
    for task in tasks:
        r = requests.post(f"{host}/api/inside/ranking/run", json={"task": task}, timeout=900)
        r.raise_for_status()
        got = r.json()
        if got["corpus"] != vectors.corpus_key():
            sys.exit("Not saved: the server has another index than this checkout.")
        if lost := [x["id"] for x in got["rows"] if "error" in x]:
            sys.exit(f"{task} not saved: no answer for {', '.join(lost)}. Tasks before it are saved.")
        done[task] = {k: got[k] for k in ("model", "made", "usd", "rows")}
        ranking.CLAUDE.write_text(json.dumps({"corpus": vectors.corpus_key(), "tasks": done}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{task}: {len(got['rows'])} saved, ${got['usd']}")
