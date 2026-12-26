"""Layer 1, document ingestion: how a file becomes chunks, how a chunk becomes 128 numbers, and where both are kept.

The chunks and vectors are the ones Ask searches (domain/assistant.py). Only text that passed the private-notes filter
(databricks/rag/private.py) can appear here, because nothing else is ever stored.
"""
from __future__ import annotations

import importlib
import json
import sys
import time
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

from domain import assistant, prebuilt

# One of the six chunks that the first example of the Search layer sends to Claude.
EXAMPLE = {"path": "databricks/README.md", "chunk_id": "databricks/README.md#006"}
CLOSEST = 5
STRONGEST = 12


# ------------------------------------------------------------------ files and cuts


@lru_cache(maxsize=1)
def _chunker():
    """databricks/rag/app_docs.py, the code that cuts the files, or None where only api/ was deployed."""
    folder = assistant.REPO / "databricks" / "rag"
    if not (folder / "app_docs.py").is_file():
        return None
    sys.path.insert(0, str(folder))
    try:
        return importlib.import_module("app_docs")
    finally:
        sys.path.remove(str(folder))


@lru_cache(maxsize=1)
def _by_file() -> dict[str, list[dict]]:
    """Every indexed file with its chunks. `row` is the chunk's place in the index, the same in every table of it."""
    files: dict[str, list[dict]] = {}
    for row, c in enumerate(assistant.corpus()["chunks"]):
        files.setdefault(c["source_path"], []).append({**c, "row": row})
    return files


def files() -> dict:
    corpus = assistant.corpus()
    return {
        "source": corpus["source"], "chunks": len(corpus["chunks"]), "example": EXAMPLE,
        "files": [{"path": path, "kind": chunks[0]["source_kind"], "chunks": len(chunks),
                   "chars": sum(len(c["text"]) for c in chunks)} for path, chunks in _by_file().items()],
    }


def _recut(path: str, stored: list[dict]) -> dict | None:
    """The same file cut again now. None when this server does not have the file."""
    chunker, source = _chunker(), assistant.REPO / path
    if chunker is None or not source.is_file():
        return None
    raw = source.read_text(encoding="utf-8", errors="replace")
    started = time.perf_counter()
    fresh = chunker.chunk_file(path, raw)
    ms = (time.perf_counter() - started) * 1000
    public = chunker.public_text(raw, stored[0]["source_kind"])
    return {"ms": round(ms, 2), "chunks": len(fresh), "raw_chars": len(raw), "public_chars": len(public),
            "same": [(c["section"], c["text"]) for c in fresh] == [(c["section"], c["text"]) for c in stored]}


def file(path: str) -> dict | None:
    """One file's chunks in order, with the reason for each cut."""
    stored = _by_file().get(path)
    if stored is None:
        return None
    chunks = []
    for c, after in zip(stored, [*stored[1:], None]):
        cut = "end" if after is None else "size" if after["section"] == c["section"] else "section"
        chunks.append({"chunk_id": c["chunk_id"], "row": c["row"], "section": c["section"], "text": c["text"],
                       "chars": len(c["text"]), "cut_after": cut})
    return {"path": path, "kind": stored[0]["source_kind"], "chunks": chunks, "recut": _recut(path, stored)}


# ------------------------------------------------------------------ vectors


@lru_cache(maxsize=1)
def _terms() -> np.ndarray:
    return assistant.index().tfidf.get_feature_names_out()


def _numbers(v: np.ndarray) -> list[float]:
    return [round(float(x), 4) for x in v]


def _word_weights(text: str) -> dict:
    row = assistant.index().tfidf.transform([text])
    order = np.argsort(-row.data, kind="stable")[:STRONGEST]
    return {"nonzero": int(row.nnz), "vocabulary": len(_terms()),
            "strongest": [{"term": str(_terms()[row.indices[i]]), "weight": round(float(row.data[i]), 4)} for i in order]}


def _closest(vector: np.ndarray, skip: int | None = None) -> list[dict]:
    """The nearest stored chunks by cosine. All vectors have length 1, so a dot product is the cosine."""
    chunks, scores = assistant.corpus()["chunks"], assistant.index().doc_vecs @ vector
    best = [int(i) for i in np.argsort(-scores, kind="stable")[:CLOSEST + 1] if i != skip][:CLOSEST]
    return [{"chunk_id": chunks[i]["chunk_id"], "section": chunks[i]["section"], "cosine": round(float(scores[i]), 4)}
            for i in best]


def _strong_positions(vector: np.ndarray, n: int = 3) -> list[dict]:
    """What the largest of the 128 numbers stand for: the words that weigh most in that position."""
    table = assistant.index().svd.components_
    out = []
    for p in np.argsort(-np.abs(vector), kind="stable")[:n]:
        words = np.argsort(-np.abs(table[p]), kind="stable")[:6]
        out.append({"position": int(p) + 1, "value": round(float(vector[p]), 4), "words": [str(_terms()[w]) for w in words]})
    return out


def chunk(chunk_id: str) -> dict | None:
    """One stored chunk with its vector, taken from the index that Ask searches."""
    stored = assistant.corpus()["by_id"].get(chunk_id)
    if stored is None:
        return None
    row = next(c["row"] for c in _by_file()[stored["source_path"]] if c["chunk_id"] == chunk_id)
    index = assistant.index()
    vector, doc = index.doc_vecs[row], index.docs[row]
    return {
        "row": row, "stored": stored, "embedded_text": f"{doc['title']}. {doc['text']}",
        "words": _word_weights(f"{doc['title']}. {doc['text']}"), "vector": _numbers(vector),
        "vector_bytes": int(vector.nbytes), "number_type": str(vector.dtype), "length": round(float(np.linalg.norm(vector)), 4),
        "starts_at_byte": row * int(vector.nbytes), "positions": _strong_positions(vector), "closest": _closest(vector, row),
    }


def try_text(text: str) -> dict:
    """A visitor's own sentence through the same steps. It is answered and forgotten."""
    started = time.perf_counter()
    vector = assistant.embed(text)
    words = _word_weights(text)
    if vector is None:
        return {"words": words, "vector": None, "closest": [], "positions": [], "ms": round((time.perf_counter() - started) * 1000, 1)}
    out = {"words": words, "vector": _numbers(vector), "closest": _closest(vector), "positions": _strong_positions(vector)}
    return {**out, "ms": round((time.perf_counter() - started) * 1000, 1)}


# ------------------------------------------------------------------ storage


def _on_disk(name: str, holds: str, path: Path) -> dict | None:
    if not path.is_file():
        return None
    s = path.stat()
    return {"name": name, "holds": holds, "bytes": s.st_size,
            "written": datetime.fromtimestamp(s.st_mtime, timezone.utc).isoformat(timespec="seconds")}


def storage() -> dict:
    """The files that hold the chunks and vectors, and what the running server keeps in memory. Names only, no paths."""
    index = assistant.index()
    version = json.loads(assistant.SNAPSHOT.read_text(encoding="utf-8")).get("version") if assistant.SNAPSHOT.exists() else None
    disk = [
        _on_disk("assistant_corpus.json", "The text of every chunk, with its file and section", assistant.SNAPSHOT),
        _on_disk("index.pkl", "The vectors, the word counts and the vocabulary", prebuilt.FOLDER / "index.pkl"),
        _on_disk("reranker.pkl", "Word statistics for reranking", prebuilt.FOLDER / "reranker.pkl"),
    ]
    vectors, table = index.doc_vecs, index.svd.components_
    return {
        "version": version, "disk": [d for d in disk if d],
        "memory": [
            {"name": "Chunk vectors", "shape": list(vectors.shape), "bytes": int(vectors.nbytes)},
            {"name": "Table that turns words into 128 numbers", "shape": list(table.shape), "bytes": int(table.nbytes)},
        ],
        "keyword_lists": len(index.bm25.doc_freqs), "vocabulary": len(_terms()),
        "kept_variance": round(float(index.svd.explained_variance_ratio_.sum()), 3),
    }
