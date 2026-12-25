"""A very small language model of our own, run with and without a KV cache.

Claude's KV cache is inside Anthropic's servers and can't be switched off. This one can. The model has the same kind of
attention, but its weights are random, so the words it picks mean nothing. The arithmetic, the times and the bytes are real.
"""
from __future__ import annotations

import time
from functools import lru_cache

import numpy as np

LAYERS, HEADS, WIDTH, WORDS = 2, 4, 128, 500
HEAD = WIDTH // HEADS
MAX_LENGTH = 256


@lru_cache(maxsize=1)
def _weights() -> dict:
    rng = np.random.default_rng(42)

    def matrix(rows: int, cols: int) -> np.ndarray:
        return (rng.standard_normal((rows, cols)) / np.sqrt(cols)).astype(np.float64)

    return {"words": matrix(WORDS, WIDTH) * np.sqrt(WIDTH), "places": matrix(MAX_LENGTH, WIDTH) * np.sqrt(WIDTH),
            "pick": matrix(WORDS, WIDTH),
            "layers": [{k: matrix(WIDTH, WIDTH) for k in ("query", "key", "value", "out", "feed")} for _ in range(LAYERS)]}


def _norm(x: np.ndarray) -> np.ndarray:
    return (x - x.mean(-1, keepdims=True)) / (x.std(-1, keepdims=True) + 1e-6)


def _split(x: np.ndarray) -> np.ndarray:
    return x.reshape(len(x), HEADS, HEAD).transpose(1, 0, 2)


def _forward(tokens: list[int], start: int, cache: list[dict] | None) -> int:
    """Read `tokens`, which begin at position `start`, and pick the next word. `cache` holds the keys and values of
    every earlier token and grows by the new ones."""
    w = _weights()
    x = w["words"][tokens] + w["places"][start:start + len(tokens)]
    for n, layer in enumerate(w["layers"]):
        h = _norm(x)
        q, k, v = (_split(h @ layer[name]) for name in ("query", "key", "value"))
        if cache is not None:
            if cache[n]:
                k, v = np.concatenate([cache[n]["k"], k], axis=1), np.concatenate([cache[n]["v"], v], axis=1)
            cache[n].update(k=k, v=v)
        scores = q @ k.transpose(0, 2, 1) / np.sqrt(HEAD)
        later = np.arange(k.shape[1])[None, :] > (start + np.arange(len(tokens)))[:, None]
        scores[:, later] = -np.inf  # a word can't look at words after it
        share = np.exp(scores - scores.max(-1, keepdims=True))
        share /= share.sum(-1, keepdims=True)
        x = x + (share @ v).transpose(1, 0, 2).reshape(len(tokens), WIDTH) @ layer["out"]
        x = x + np.tanh(_norm(x) @ layer["feed"])
    return int(np.argmax(_norm(x[-1]) @ w["pick"].T))


def run(cached: bool, prompt: int = 96, new: int = 48) -> dict:
    """Write `new` words after a prompt of `prompt` words, and time each one."""
    tokens = [int(t) for t in np.random.default_rng(7).integers(0, WORDS, prompt)]
    cache: list[dict] | None = [{} for _ in range(LAYERS)] if cached else None
    _forward(tokens, 0, None)  # an untimed warm-up, so the first word is not charged for loading the weights
    words, read = [], []
    began = time.perf_counter()
    for n in range(new):
        fresh = tokens[-1:] if cached and n else tokens  # the first word always needs the whole prompt
        started = time.perf_counter()
        word = _forward(fresh, len(tokens) - len(fresh), cache)
        words.append({"ms": round((time.perf_counter() - started) * 1000, 3), "read": len(fresh)})
        read.append(len(fresh))
        tokens.append(word)
    held = sum(c["k"].nbytes + c["v"].nbytes for c in cache) if cache else 0
    return {"on": cached, "ms": round((time.perf_counter() - began) * 1000, 2), "tokens_read": sum(read), "steps": words,
            "written": tokens[prompt:], "cache_bytes": held, "prompt": prompt, "new": new,
            "model": {"layers": LAYERS, "heads": HEADS, "width": WIDTH}}
