"""Run the 20 statements through the judge on a live server and save the result for the evaluation layer.

  cd api && python -m inside.record_judge_exam https://<api host>      (real Claude calls on that server, about $0.01)
"""
from __future__ import annotations

import json
import sys

import requests

from . import evaluation

if __name__ == "__main__":
    r = requests.post(f"{sys.argv[1].rstrip('/')}/api/inside/evaluation/exam", timeout=300)
    r.raise_for_status()
    run = r.json()
    lost = [x["id"] for x in run["rows"] if x["backed"] is None]
    if lost:
        sys.exit(f"Not saved: {', '.join(lost)} were not judged. Run it again.")
    texts = {i: s["text"] for i, s in evaluation._statements().items()}
    evaluation.SAVED_EXAM.write_text(json.dumps({**run, "texts": texts}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"saved, ${run['usd']}")
