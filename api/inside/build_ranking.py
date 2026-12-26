"""Makes ranking_saved.json, the measurements of the layer "Reranking and rewriting". Run it after the Ask index is
rebuilt, and after record_ranking.py has saved new Claude results.

    pip install onnxruntime "tokenizers<1"      # not needed by the API itself
    cd api && python -m inside.build_ranking    # about a minute

The cross-encoder is the file the browser uses too (build_cross_encoder.py makes it). One processor core, one passage at a time.
"""
from __future__ import annotations

import json
import time
from datetime import date
from pathlib import Path

import numpy as np

from domain import assistant, rag_quality as rq

from . import ranking, vectors

MODELS = Path(__file__).resolve().parents[2] / "web" / "public" / "models"
LIMIT = 512  # tokens the model reads, question and passage together


class CrossEncoder:
    def __init__(self) -> None:
        import onnxruntime
        from tokenizers import BertWordPieceTokenizer

        one_core = onnxruntime.SessionOptions()
        one_core.intra_op_num_threads = 1
        self.model = onnxruntime.InferenceSession(str(MODELS / "cross-encoder" / "model.onnx"), one_core, providers=["CPUExecutionProvider"])
        self.words = BertWordPieceTokenizer(str(MODELS / "minilm" / "vocab.txt"), lowercase=True)
        self.words.enable_truncation(LIMIT, strategy="only_second")

    def score(self, question: str, passage: str) -> float:
        e = self.words.encode(question, passage)
        feeds = {"input_ids": np.array([e.ids], dtype=np.int64), "token_type_ids": np.array([e.type_ids], dtype=np.int64)}
        return float(self.model.run(None, feeds)[0][0, 0])


def main() -> None:
    model, chunks, cross, times = CrossEncoder(), assistant.corpus()["chunks"], {}, []
    for item, x in ranking._labelled().items():
        pool = ranking._merged([x["q"]])[1][:ranking.POOL]
        started = time.perf_counter()
        cross[item] = [round(model.score(x["q"], rq._as_read(chunks[i])), 3) for i in pool]
        times.append((time.perf_counter() - started) * 1000)
    out = {"made": date.today().isoformat(), "corpus": vectors.corpus_key(), "cross_ms": round(float(np.median(times))), "cross": cross}
    ranking.SAVED.write_text(json.dumps(out), encoding="utf-8")
    ranking.saved.cache_clear()
    out["orders"] = ranking.score_orders()
    out["gains"] = ranking.gains(out["orders"])
    out["ways"] = {task: ranking.score_ways(task) for task in ("follow", "split", "expand", "filter")}
    ranking.SAVED.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(summary(out))


def summary(out: dict) -> str:
    lines = []
    for name, rows in (("orders", out["orders"]), *out["ways"].items()):
        for way in rows[0]["ways"]:
            for held in sorted({r["held"] for r in rows}):
                got = [r["ways"][way] for r in rows if r["held"] == held]
                lines.append(f"{name:7} {way:12} {'held' if held else 'main'} {sum(g['found'] for g in got):3}/{sum(g['facts'] for g in got):3} "
                             f"MRR {np.mean([1 / g['first'] if g['first'] else 0 for g in got]):.3f} nDCG {np.mean([g['ndcg'] for g in got]):.3f}")
    return "\n".join(lines)


if __name__ == "__main__":
    main()
