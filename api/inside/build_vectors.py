"""Makes the saved files behind the "Embeddings" layer: api/inside/saved_vectors/. Run it after the Ask index is rebuilt.

    pip install onnxruntime "tokenizers<1" hnswlib      # not needed by the API itself
    cd api && python -m inside.build_vectors

It turns every chunk and every test question into 384 numbers with the model file that the browser also uses
(web/public/models/minilm), builds the search graph, and scores search with and without the neural vectors.
Takes about a minute. The scale measurements are separate (measure_scale.py), because they need a 3 GB download.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.decomposition import PCA
from sklearn.manifold import TSNE

from domain import answer_cache, assistant, rag_quality

from . import search, vectors

MODEL = Path(__file__).resolve().parents[2] / "web" / "public" / "models" / "minilm"
LINKS = 8  # graph links per chunk and level (twice as many on the ground level)
CANDIDATES = 200  # how widely the graph looks for neighbours while it is built
SAME_WORD = ["The storm broke the power line.", "The crew repaired the overhead line.", "Read the first line of the file."]


class Model:
    def __init__(self) -> None:
        import onnxruntime
        from tokenizers import BertWordPieceTokenizer

        self.run = onnxruntime.InferenceSession(str(MODEL / "model.onnx"), providers=["CPUExecutionProvider"]).run
        self.words = BertWordPieceTokenizer(str(MODEL / "vocab.txt"), lowercase=True)

    def tokens(self, text: str) -> list[str]:
        """All tokens, before the cut at the model's limit."""
        return self.words.encode(text).tokens

    def _ids(self, text: str) -> list[int]:
        ids = self.words.encode(text).ids
        return ids if len(ids) <= vectors.LIMIT else [*ids[: vectors.LIMIT - 1], ids[-1]]

    def per_token(self, text: str) -> np.ndarray:
        ids = np.array([self._ids(text)], dtype=np.int64)
        return self.run(None, {"input_ids": ids, "attention_mask": np.ones_like(ids), "token_type_ids": np.zeros_like(ids)})[0][0]

    def embed(self, texts: list[str]) -> np.ndarray:
        """One text at a time, as the browser does it, so that padding can't change a value."""
        out = np.stack([self.per_token(t).mean(axis=0) for t in texts])
        return (out / np.linalg.norm(out, axis=1, keepdims=True)).astype(np.float32)


def graph(table: np.ndarray) -> dict[str, np.ndarray]:
    """An HNSW graph made by hnswlib, read out as plain lists of links so that a search can be followed step by step."""
    import hnswlib

    h = hnswlib.Index("ip", table.shape[1])
    h.init_index(len(table), ef_construction=CANDIDATES, M=LINKS, random_seed=7)
    h.set_num_threads(1)
    h.add_items(table)
    s = h.__getstate__()[0]
    n, width = len(table), 2 * LINKS
    row = s["data_level0"].view(np.uint8).reshape(n, s["size_data_per_element"])
    label = row[:, s["label_offset"]: s["label_offset"] + 8].copy().view(np.uint64).ravel().astype(int)
    levels = s["element_levels"]
    links = np.full((int(levels.max()) + 1, n, width), -1, dtype=np.int16)
    start = s["offset_level0"]
    for i in range(n):
        near = row[i, start: start + 4 + 4 * width].copy().view(np.uint32)
        links[0, label[i], : near[0] & 0xFFFF] = label[near[1: 1 + (near[0] & 0xFFFF)]]
    upper, at, size = s["link_lists"].view(np.uint8), 0, s["size_links_per_element"]
    for i in range(n):
        for level in range(1, int(levels[i]) + 1):
            near = upper[at: at + size].copy().view(np.uint32)
            links[level, label[i], : near[0] & 0xFFFF] = label[near[1: 1 + (near[0] & 0xFFFF)]]
            at += size
    assert at == len(upper)
    of = np.zeros(n, dtype=np.int8)
    of[label] = levels
    return {"links": links, "levels": of, "entry": np.array(label[s["enterpoint_node"]])}


def flat_map(table: np.ndarray) -> np.ndarray:
    """Two numbers per chunk, for drawing only."""
    xy = TSNE(2, metric="cosine", init="pca", perplexity=30, random_state=7).fit_transform(PCA(50, random_state=7).fit_transform(table))
    low, high = xy.min(axis=0), xy.max(axis=0)
    return ((xy - low) / (high - low)).astype(np.float32)


def database(table: np.ndarray) -> None:
    """The same vectors as a database table, one row per chunk."""
    vectors.TABLE.unlink(missing_ok=True)
    con = sqlite3.connect(vectors.TABLE)
    con.execute("CREATE TABLE chunks (chunk_id TEXT PRIMARY KEY, kind TEXT NOT NULL, embedding BLOB NOT NULL)")
    con.executemany("INSERT INTO chunks VALUES (?, ?, ?)", [
        (c["chunk_id"], c["source_kind"], v.astype(np.float32).tobytes()) for c, v in zip(assistant.corpus()["chunks"], table)])
    con.commit()
    con.close()


def rule_pieces(m: Model) -> list[dict]:
    """The chunk that search misses, cut into the separate rules it holds."""
    row = vectors.row_of(search._missed_chunk())
    lines = [x.strip().lstrip("- ") for x in assistant.corpus()["chunks"][row]["text"].split("\n")]
    pieces = [x for x in lines if x and not x.startswith("CLAUDE.md")]
    return [{"text": p, "vector": v} for p, v in zip(pieces, m.embed(pieces))]


def look_alikes(m: Model) -> dict:
    """The answer cache's test pairs, with the neural cosine of each. Same meaning or a different question?"""
    pairs = [p for p in json.loads((Path(answer_cache.__file__).parent / "answer_cache_pairs.json").read_text(encoding="utf-8"))["pairs"] if p[0] == "test"]
    a, b = m.embed([p[2] for p in pairs]), m.embed([p[3] for p in pairs])
    return {"pairs": [{"same": p[1], "a": p[2], "b": p[3], "cosine": round(float(x @ y), 3)} for p, x, y in zip(pairs, a, b)]}


def same_word(m: Model) -> dict:
    """The model's numbers for the word "line" in three sentences, before they are averaged."""
    v = []
    for s in SAME_WORD:
        one = m.per_token(s)[m.tokens(s).index("line")]
        v.append(one / np.linalg.norm(one))
    return {"word": "line", "sentences": SAME_WORD, "cosine": [[round(float(a @ b), 2) for b in v] for a in v]}


def main() -> None:
    m, chunks, folder = Model(), assistant.corpus()["chunks"], vectors.FOLDER
    texts = [vectors.embedded_text(c) for c in chunks]
    table = m.embed(texts)
    asked = list(dict.fromkeys([search.MISSED, search.EXAMPLE, *(q["q"] for q in vectors.test_questions())]))
    folder.mkdir(exist_ok=True)
    pieces = rule_pieces(m)
    np.savez_compressed(folder / "vectors.npz", chunks=table.astype(np.float16), questions=m.embed(asked).astype(np.float16),
                        pieces=np.stack([p.pop("vector") for p in pieces]).astype(np.float16), map=flat_map(table), **graph(table))
    vectors.saved.cache_clear()
    database(vectors.saved()["chunks"])
    out = {
        "made": date.today().isoformat(), "corpus": vectors.corpus_key(), "questions": asked,
        "tokens": [len(m.tokens(t)) for t in texts], "question_tokens": [m.tokens(q) for q in asked],
        "pieces": pieces, "same_word": same_word(m), "look_alikes": look_alikes(m),
    }
    (folder / "saved.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    vectors.facts.cache_clear()
    out["scores"], out["compressed"] = vectors.scores(), vectors.compressed()
    (folder / "saved.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: out[k] for k in ("scores", "compressed", "same_word")}, indent=1))


if __name__ == "__main__":
    main()
