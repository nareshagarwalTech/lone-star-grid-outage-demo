"""GPT-2 small (OpenAI, 2019, open weights) in plain numpy, for making the saved values of the language model layer.

It runs on a developer's machine only (see record_llm.py). The server never loads it: the weights are 548 MB.
"""
from __future__ import annotations

import io
import json
import pickle
import struct
from collections import OrderedDict
from pathlib import Path
from typing import Any

import numpy as np

LAYERS, HEADS, WIDTH, WINDOW, WORDS = 12, 12, 768, 1024, 50257
HEAD = WIDTH // HEADS


def read_weights(path: Path) -> dict[str, np.ndarray]:
    """Read PyTorch's older file format without PyTorch. Only tensors are built, so the file can't run code."""
    kinds = {"FloatStorage": np.dtype("<f4"), "ByteStorage": np.dtype("u1")}

    class Reader(pickle.Unpickler):
        def find_class(self, module: str, name: str) -> Any:
            if (module, name) == ("collections", "OrderedDict"):
                return OrderedDict
            if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
                return lambda storage, start, shape, strides, *_: (storage, start, shape, strides)
            if module == "torch" and name in kinds:
                return name
            raise pickle.UnpicklingError(f"{module}.{name} is not expected in a weights file")

        def persistent_load(self, pid: Any) -> Any:
            return pid[1], pid[2]

    data = path.read_bytes()
    stream = io.BytesIO(data)
    for _ in range(3):  # the magic number, the format version and the machine's number sizes
        pickle.Unpickler(stream).load()
    tensors, order = Reader(stream).load(), pickle.Unpickler(stream).load()
    at, storages = stream.tell(), {}
    kind_of = {key: kinds[kind] for (kind, key), *_ in tensors.values()}
    for key in order:
        count = struct.unpack("<q", data[at:at + 8])[0]
        storages[key] = np.frombuffer(data, kind_of[key], count, at + 8)
        at += 8 + count * kind_of[key].itemsize
    out = {}
    for name, ((_, key), start, shape, strides) in tensors.items():
        flat = storages[key][start:]
        out[name] = np.lib.stride_tricks.as_strided(flat, shape, [s * flat.itemsize for s in strides]).copy()
    return out


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(-1, keepdims=True))
    return e / e.sum(-1, keepdims=True)


class Tokens:
    """GPT-2's own word list and merge rules."""

    def __init__(self, folder: Path):
        import regex

        self.ids = json.loads((folder / "gpt2-vocab.json").read_text())
        rules = (folder / "gpt2-merges.txt").read_text().split("\n")[1:-1]
        self.rank = {tuple(r.split()): i for i, r in enumerate(rules)}
        plain = [*range(33, 127), *range(161, 173), *range(174, 256)]
        letters = plain + [b for b in range(256) if b not in plain]
        self.letter = {b: chr(b if i < len(plain) else 256 + i - len(plain)) for i, b in enumerate(letters)}
        self.byte = {c: b for b, c in self.letter.items()}
        self.name = {i: t for t, i in self.ids.items()}
        self.cut = regex.compile(r"'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+")

    def encode(self, text: str) -> list[int]:
        out = []
        for word in self.cut.findall(text):
            parts = [self.letter[b] for b in word.encode()]
            while len(parts) > 1:
                best = min(range(len(parts) - 1), key=lambda i: self.rank.get((parts[i], parts[i + 1]), 1 << 30))
                if (parts[best], parts[best + 1]) not in self.rank:
                    break
                parts[best:best + 2] = [parts[best] + parts[best + 1]]
            out += [self.ids[p] for p in parts]
        return out

    def text(self, ids: list[int]) -> str:
        return b"".join(b"<|endoftext|>" if i == WORDS - 1 else bytes(self.byte[c] for c in self.name[i]) for i in ids).decode("utf-8", "replace")


class GPT2:
    def __init__(self, folder: Path):
        self.w = read_weights(folder / "gpt2-pytorch_model.bin")
        self.tokens = Tokens(folder)

    def _norm(self, x: np.ndarray, name: str) -> np.ndarray:
        x = x - x.mean(-1, keepdims=True)
        return x / np.sqrt((x * x).mean(-1, keepdims=True) + 1e-5) * self.w[f"{name}.weight"] + self.w[f"{name}.bias"]

    def _linear(self, x: np.ndarray, name: str) -> np.ndarray:
        return x @ self.w[f"{name}.weight"] + self.w[f"{name}.bias"]

    def run(self, ids: list[int], cache: list[tuple] | None = None, looks: list | None = None, states: list | None = None) -> np.ndarray:
        """The state of every new token after the last layer. `cache` keeps the keys and values of earlier tokens and
        grows. `looks` collects the attention of every layer, `states` the state before and after every layer."""
        start = cache[0][0].shape[1] if cache else 0
        if start + len(ids) > WINDOW:
            raise ValueError(f"{start + len(ids)} tokens do not fit in a window of {WINDOW}")
        x = self.w["wte.weight"][ids] + self.w["wpe.weight"][start:start + len(ids)]
        if states is not None:
            states.append(x)
        for n in range(LAYERS):
            split = [t.reshape(len(ids), HEADS, HEAD).transpose(1, 0, 2) for t in np.split(self._linear(self._norm(x, f"h.{n}.ln_1"), f"h.{n}.attn.c_attn"), 3, -1)]
            q, k, v = split
            if cache is not None:
                if len(cache) > n:
                    k, v = np.concatenate([cache[n][0], k], 1), np.concatenate([cache[n][1], v], 1)
                    cache[n] = (k, v)
                else:
                    cache.append((k, v))
            score = q @ k.transpose(0, 2, 1) / HEAD**0.5
            score[:, np.arange(k.shape[1])[None] > (start + np.arange(len(ids)))[:, None]] = -1e10
            share = softmax(score)
            if looks is not None:
                looks.append(share)
            x = x + self._linear((share @ v).transpose(1, 0, 2).reshape(len(ids), WIDTH), f"h.{n}.attn.c_proj")
            h = self._linear(self._norm(x, f"h.{n}.ln_2"), f"h.{n}.mlp.c_fc")
            x = x + self._linear(0.5 * h * (1 + np.tanh((2 / np.pi) ** 0.5 * (h + 0.044715 * h * h * h))), f"h.{n}.mlp.c_proj")
            if states is not None:
                states.append(x)
        return x

    def scores(self, state: np.ndarray) -> np.ndarray:
        """One score for each of the 50,257 tokens."""
        return (self._norm(state, "ln_f") @ self.w["wte.weight"].T).astype(np.float64)

    def next(self, text: str) -> np.ndarray:
        return self.scores(self.run(self.tokens.encode(text))[-1])
