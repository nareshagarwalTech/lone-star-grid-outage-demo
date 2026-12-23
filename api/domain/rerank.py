"""Second-stage ranking for Ask: re-orders the best 30 search results before the top few go to Claude.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Hybrid search is quick but only sees ranks: a chunk that repeats one word of the question can beat a chunk that covers
all of it. This stage looks at the question and each chunk together and adds up five signals:

  fused     the hybrid score, scaled so that first place in both lists is 1
  coverage  how much of the question the chunk covers, with rare words counting more
  heading   the same, for the file path and section title only
  guide     1 for written explanations, 0 for code. The questions are asked in plain language
  short     1 for a very short chunk, which often matches a word but explains nothing (counts against it)

The weights were chosen on the labelled questions in rag_quality_set.json and checked on rag_quality_holdout.json.
A cross-encoder would be the usual choice in production. It needs PyTorch, which this project rules out, and this
stage takes a few milliseconds with no model call.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from functools import lru_cache

POOL = 30  # results that are looked at again
READ_CHARS = 1600  # what Claude reads of each chunk
SHORT = 350
WEIGHTS = {"fused": 1.0, "coverage": 1.0, "heading": 0.5, "guide": 0.3, "short": -0.4}
GUIDES = {"markdown", "ts"}

_WORD = re.compile(r"[a-z0-9]+")
_CAMEL = re.compile(r"([a-z])([A-Z])")
_ENDINGS = ("ations", "ation", "ings", "ing", "ies", "ied", "ers", "er", "ed", "es", "s")
_STOP = set("the a an of to in is are and or how does do what which when can for it its this that with be on by from at "
            "as why who one would i my we you your not any before after many much".split())


def _stem(w: str) -> str:
    return next((w[:-len(s)] for s in _ENDINGS if w.endswith(s) and len(w) - len(s) >= 4), w)


@lru_cache(maxsize=20_000)
def _words(text: str) -> frozenset[str]:
    """The distinct word stems of a text, with camelCase and snake_case names split into words."""
    return frozenset(_stem(w) for w in _WORD.findall(_CAMEL.sub(r"\1 \2", text).lower()))


class Reranker:
    """chunks: dicts with source_path, source_kind, section and text, in index order."""

    def __init__(self, chunks: list[dict]):
        self.chunks = chunks
        self.documents = Counter(w for c in chunks for w in self._all_words(c))

    @staticmethod
    def _heading(c: dict) -> frozenset[str]:
        return _words(f"{c['source_path']} {c['section']}")

    def _all_words(self, c: dict) -> frozenset[str]:
        return _words(c["text"][:READ_CHARS]) | self._heading(c)

    def _rarity(self, w: str) -> float:
        return math.log(1 + len(self.chunks) / (1 + self.documents[w]))

    def signals(self, query: str, i: int, fused: float) -> dict[str, float]:
        """`fused` is the hybrid score as a share of the highest score possible."""
        c = self.chunks[i]
        asked = {w: self._rarity(w) for w in _words(query) - _STOP}
        total = sum(asked.values()) or 1.0

        def share(words: frozenset[str]) -> float:
            return sum(r for w, r in asked.items() if w in words) / total

        return {"fused": fused, "coverage": share(self._all_words(c)), "heading": share(self._heading(c)),
                "guide": float(c["source_kind"] in GUIDES), "short": float(len(c["text"]) < SHORT)}

    def order(self, query: str, ranked: list[int], fused: dict[int, float]) -> list[tuple[int, float, dict[str, float]]]:
        """The first POOL of `ranked`, best first, as (chunk position, score, signals). Ties keep the hybrid order."""
        rows = []
        for i in ranked[:POOL]:
            s = self.signals(query, i, fused[i])
            rows.append((i, sum(WEIGHTS[k] * v for k, v in s.items()), s))
        return sorted(rows, key=lambda r: -r[1])
