"""Refresh the committed inputs of the RAG Quality page.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

  python scripts/rag_quality_run.py sweep --root <repo checkout the corpus was built from>
      Re-chunks the docs at several sizes (and re-fits the semantic index at several dimensions), re-scores search,
      and writes domain/rag_quality_sweeps.json. No LLM call.

  python scripts/rag_quality_run.py ask --base-url https://<api host> --out answers.json
      Asks the running assistant every labelled question and saves the raw answers. This spends API credit
      (about $0.40). The answers still need judging before they can replace domain/rag_quality_run.json.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API))

from domain import rag_quality as rq  # noqa: E402
from domain.rag import HybridIndex  # noqa: E402

CHUNK_SIZES = (600, 1000, 1800, 2600)
DIMENSIONS = (32, 64, 128, 256)
BASE = {"max_chars": 1800, "dimensions": 128}


def score_index(root: str, max_chars: int, dimensions: int) -> dict:
    sys.path.insert(0, str(Path(root) / "databricks" / "rag"))
    import app_docs

    chunks = app_docs.build_corpus(root, max_chars)
    index = HybridIndex([{"doc_id": c["chunk_id"], "title": f"{c['source_path']} {c['section']}", "text": c["text"]}
                         for c in chunks], n_components=dimensions, min_df=2, algorithm="arpack")
    # Chunks bigger than the assistant's read limit only help if the limit grows with them, so let it.
    read = max(rq.READ_CHARS, max_chars) if max_chars > BASE["max_chars"] else rq.READ_CHARS
    qs = rq.docs_questions()
    evidence = rq.evidence_matrix(chunks, qs, read)
    prod = rq.PRODUCTION
    tops = [rq.fuse(*rq.rank_arrays(index, q["q"]), prod["keyword_weight"], prod["rrf_k"], prod["k"]) for q in qs]
    chars = [sum(min(len(chunks[i]["text"]), read) for i in t) for t in tops]
    return {"max_chars": max_chars, "dimensions": dimensions, "chunks": len(chunks),
            "avg_chars_read": round(sum(chars) / len(chars)),
            **{m: round(v, 4) for m, v in rq.aggregate([rq.score_question(e, t) for e, t in zip(evidence, tops)]).items()}}


def sweep(root: str) -> None:
    jobs = [(root, s, BASE["dimensions"]) for s in CHUNK_SIZES]
    jobs += [(root, BASE["max_chars"], d) for d in DIMENSIONS if d != BASE["dimensions"]]
    with cf.ProcessPoolExecutor(4) as ex:
        rows = list(ex.map(score_index, *zip(*jobs)))
    n = len(CHUNK_SIZES)
    base = next(r for r in rows if r["max_chars"] == BASE["max_chars"] and r["dimensions"] == BASE["dimensions"])
    out = {"k": rq.PRODUCTION["k"], "by_chunk_size": rows[:n],
           "by_dimensions": sorted(rows[n:] + [base], key=lambda r: r["dimensions"])}
    (API / "domain" / "rag_quality_sweeps.json").write_text(json.dumps(out, indent=1) + "\n")
    print(json.dumps(out, indent=1))


def ask(base_url: str, out: str) -> None:
    import requests

    def one(q: dict) -> dict:
        r = requests.post(f"{base_url.rstrip('/')}/api/assistant/ask", timeout=170,
                          json={"question": q["q"], "backend": "local", "check": False})
        r.raise_for_status()
        return {"id": q["id"], "q": q["q"], **r.json()}

    with cf.ThreadPoolExecutor(3) as ex:
        rows = list(ex.map(one, rq.labelled_set()))
    Path(out).write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    print(f"{len(rows)} answers -> {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sweep")
    s.add_argument("--root", required=True)
    a = sub.add_parser("ask")
    a.add_argument("--base-url", required=True)
    a.add_argument("--out", required=True)
    args = ap.parse_args()
    sweep(args.root) if args.cmd == "sweep" else ask(args.base_url, args.out)
