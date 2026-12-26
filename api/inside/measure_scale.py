"""Measures exact against approximate search at growing sizes. Writes saved_vectors/scale.json, one size per run.

    pip install hnswlib
    curl -O https://storage.googleapis.com/ann-filtered-benchmark/datasets/arxiv_no_filters.tar.gz   # 3 GB, vectors.npy inside
    cd api && python -m inside.measure_scale vectors.npy 1751 10000 100000 1000000

The vectors are 2.1 million paper titles from arXiv, made with the same model as this layer's own (all-MiniLM-L6-v2, 384
numbers) and published by Qdrant for speed tests. Both searches come from hnswlib and use one processor core, so the
difference is the method and not the library. The million needs about 7 GB of memory and five minutes.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np

OUT = Path(__file__).parent / "saved_vectors" / "scale.json"
ASKED, CLOSEST, WIDTHS = 200, 10, (10, 20, 50, 100, 200, 400)


def measure(source: np.ndarray, n: int) -> dict:
    import hnswlib

    rows = np.random.default_rng(0).permutation(len(source))[: n + ASKED]
    unit = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)  # noqa: E731
    table = unit(np.asarray(source[np.sort(rows[ASKED:])], dtype=np.float32))
    asked = unit(np.asarray(source[np.sort(rows[:ASKED])], dtype=np.float32))

    def run(index) -> tuple[list[set], float]:
        found, took = [], []
        for q in asked:
            started = time.perf_counter()
            labels = index.knn_query(q, CLOSEST)[0][0]
            took.append(time.perf_counter() - started)
            found.append(set(labels.tolist()))
        return found, float(np.median(took)) * 1000

    exact = hnswlib.BFIndex("ip", table.shape[1])
    exact.init_index(n)
    exact.add_items(table)
    exact.set_num_threads(1)
    true, exact_ms = run(exact)
    del exact
    graph = hnswlib.Index("ip", table.shape[1])
    graph.init_index(n, ef_construction=200, M=16, random_seed=0)
    started = time.perf_counter()
    graph.add_items(table, num_threads=4)
    built = time.perf_counter() - started
    out = {"n": n, "exact_ms": round(exact_ms, 3), "build_s": round(built, 1), "index_mb": round(graph.index_file_size() / 1e6, 1),
           "vectors_mb": round(table.nbytes / 1e6, 1), "widths": []}
    graph.set_num_threads(1)
    for width in WIDTHS:
        graph.set_ef(width)
        run(graph)  # once to warm up
        found, ms = run(graph)
        out["widths"].append({"width": width, "ms": round(ms, 3), "found": round(float(np.mean([len(a & b) / CLOSEST for a, b in zip(found, true)])), 3)})
    return out


def main(path: str, *sizes: str) -> None:
    source = np.load(path, mmap_mode="r")
    saved = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    rows = {r["n"]: r for r in saved.get("rows", [])}
    for n in map(int, sizes):
        rows[n] = measure(source, n)
        OUT.write_text(json.dumps({"measured": time.strftime("%Y-%m-%d"), "asked": ASKED, "closest": CLOSEST, "size": int(source.shape[1]),
                                   "source": "arXiv paper titles", "rows": [rows[k] for k in sorted(rows)]}, indent=1) + "\n", encoding="utf-8")
        print(json.dumps(rows[n]))


if __name__ == "__main__":
    main(*sys.argv[1:])
