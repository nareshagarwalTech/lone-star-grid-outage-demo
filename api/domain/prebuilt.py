"""Slow, repeatable results worked out once on the build machine and loaded at startup.

The search index and the RAG Quality scores need about ten seconds of CPU. On a host with a tenth of a CPU that is
minutes, and long enough for a health check to fail. `save()` runs at the end of the bootstrap that render.yaml calls
during the build. A saved result is used only when its key matches: the same corpus, labels, code and library versions.
"""
from __future__ import annotations

import hashlib
import logging
import os
import pickle
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy
import sklearn

from . import db

HERE = Path(__file__).parent
FOLDER = db.DATA_DIR / "prebuilt"
INPUTS = ("assistant_corpus.json", "rag_quality_set.json", "rag_quality_holdout.json", "rag_quality_sweeps.json",
          "rag.py", "rerank.py", "rag_quality.py", "assistant.py")
log = logging.getLogger("lonestar")


@lru_cache(maxsize=1)
def key() -> str:
    h = hashlib.sha256(f"{numpy.__version__} {sklearn.__version__}".encode())
    for name in INPUTS:
        h.update((HERE / name).read_bytes())
    return h.hexdigest()


def get(name: str, build: Callable[[], Any]) -> Any:
    """The saved result, or a fresh one when nothing usable was saved."""
    path = FOLDER / f"{name}.pkl"
    if os.environ.get("ASSISTANT_CORPUS", "auto") == "auto" and path.is_file():
        try:
            with path.open("rb") as f:
                if pickle.load(f) == key():
                    return pickle.load(f)
        except Exception:
            log.exception("Saved %s can't be read, so it is built again", name)
    return build()


def save() -> None:
    from . import assistant, rag_quality

    results = {"index": assistant.index, "reranker": assistant.reranker, "sweeps": rag_quality.sweeps,
               "reranker_test": rag_quality.reranker_test, "ranks_tuned": rag_quality.ranks,
               "ranks_held_out": lambda: rag_quality.ranks(True)}
    FOLDER.mkdir(parents=True, exist_ok=True)
    for name, result in results.items():
        tmp = FOLDER / f"{name}.tmp"
        with tmp.open("wb") as f:
            pickle.dump(key(), f)
            pickle.dump(result(), f, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, FOLDER / f"{name}.pkl")
