"""Record what the "Inside the language model" layer shows from GPT-2 small, so the server never loads a language model.

    cd api && python -m inside.record_llm /path/to/gpt2          (about a minute; needs numpy and `pip install regex`)

The folder holds four files from https://s3.amazonaws.com/models.huggingface.co/bert/: gpt2-pytorch_model.bin (548 MB),
gpt2-vocab.json, gpt2-merges.txt and gpt2-config.json. The passages come from this app's own procedures (domain/rag.py),
so run this again when SOP-001 or SOP-004 changes; a test compares them.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np

from domain import rag

from .gpt2 import GPT2, HEADS, LAYERS, WIDTH, WINDOW, WORDS, softmax

HERE = Path(__file__).resolve()
FILE = HERE.parents[2] / "web" / "public" / "models" / "gpt2" / "saved.json"
TRACE = HERE.parent / "examples" / "trace_docs.json"

VECTORS = [" storm", " line", " crew", " pole"]
SENTENCE = "The crew repaired the line because it was broken"
LENS = ["Strong winds and falling trees cause power", "The capital of Texas is the city of"]
MEANINGS = ["The crew repaired the power line", "The storm broke the pole and the line",
            "The programmer deleted the last line", "The bug was in the code on this line"]
SCORES = ["The capital of Texas is the city of", "A tree fell on the power", "Strong winds and falling trees cause power",
          "Once the wind drops, the repair crew can"]
TEMPERATURES = [round(0.1 * i, 1) for i in range(1, 21)]
TOP_PS = [0.5, 0.7, 0.8, 0.9, 0.95]
KEPT = 60
STORY = "After the storm, the power company"
FOUNDED = "Lone Star Grid is a power company that was founded in"
QUESTION = "What is SAIDI?"
CLEARANCE = "Question: How much clearance is needed from overhead primary conductors?\nAnswer: at least"
GUST = "Question: At what gust speed is de-energization evaluated?\nAnswer: when gusts exceed"


def sop(doc_id: str) -> str:
    return next(d["text"] for d in rag.SOPS if d["doc_id"] == doc_id)


class Recorder:
    def __init__(self, folder: Path):
        self.m = GPT2(folder)
        self.t = self.m.tokens

    def word(self, i: int) -> str:
        return self.t.text([int(i)])

    def top(self, scores: np.ndarray, n: int = 5) -> list[dict]:
        share = softmax(scores)
        return [{"word": self.word(i), "p": round(float(share[i]), 4)} for i in np.argsort(-scores)[:n]]

    def chance(self, scores: np.ndarray, word: str) -> float:
        ids = self.t.encode(word)
        assert len(ids) == 1, word
        return round(float(softmax(scores)[ids[0]]), 4)

    # ---- one part of the file each

    def vectors(self) -> dict:
        table, place = self.m.w["wte.weight"], self.m.w["wpe.weight"]
        unit = table / np.linalg.norm(table, axis=1, keepdims=True)
        out = []
        for w in VECTORS:
            i = self.t.encode(w)[0]
            close = unit @ unit[i]
            near = [j for j in np.argsort(-close)[:9] if j != i][:6]
            out.append({"word": w, "id": i, "numbers": np.round(table[i], 3).tolist(),
                        "near": [{"word": self.word(j), "closeness": round(float(close[j]), 3)} for j in near]})
        return {"words": out, "places": [{"place": p, "numbers": np.round(place[p], 3).tolist()} for p in (1, 5)]}

    def attention(self) -> dict:
        ids, looks = self.t.encode(SENTENCE), []
        self.m.run(ids, looks=looks)
        return {"words": [self.word(i) for i in ids],
                # looks[layer][head][word] = percent given to each word up to and including itself
                "looks": [[[[round(100 * float(h[i, j])) for j in range(i + 1)] for i in range(len(ids))] for h in layer] for layer in looks]}

    def layers(self) -> dict:
        lens = []
        for text in LENS:
            states: list = []
            self.m.run(self.t.encode(text), states=states)
            lens.append({"text": text, "after": [self.top(self.m.scores(s[-1]), 3) for s in states]})
        line, by_layer = self.t.encode(" line")[0], []
        for text in MEANINGS:
            ids, states = self.t.encode(text), []
            self.m.run(ids, states=states)
            assert ids[-1] == line
            by_layer.append([s[-1] / np.linalg.norm(s[-1]) for s in states])
        pairs = [(0, 1), (2, 3), (0, 2), (0, 3), (1, 2), (1, 3)]
        return {"lens": lens, "meanings": {"texts": MEANINGS, "pairs": [
            {"a": a, "b": b, "closeness": [round(float(x @ y), 3) for x, y in zip(by_layer[a], by_layer[b])]} for a, b in pairs]}}

    def scores(self) -> list[dict]:
        """The best scores of each prompt, with what is needed to work out exact shares at every setting of the sliders."""
        out = []
        for text in SCORES:
            s = self.m.next(text)
            order = np.argsort(-s)
            settings = []
            for t in TEMPERATURES:
                share = np.sort(softmax(s / t))[::-1]
                run = np.cumsum(share)
                settings.append({"t": t, "best": round(float(share[0]), 6), "keep": [int(np.searchsorted(run, p) + 1) for p in TOP_PS]})
            out.append({"text": text, "words": [{"word": self.word(i), "score": round(float(s[i]), 3)} for i in order[:KEPT]],
                        "lowest": round(float(s.min()), 2), "settings": settings})
        return out

    def write(self, prompt: str, new: int, temperature: float, seed: int, detail: bool = False) -> dict:
        """Write `new` tokens one at a time, keeping the keys and values of earlier ones."""
        ids, cache = self.t.encode(prompt), []
        rng, state = np.random.default_rng(seed), self.m.run(ids, cache)
        steps = []
        for _ in range(new):
            s = self.m.scores(state[-1])
            share = softmax(s / temperature) if temperature else None
            i = int(rng.choice(WORDS, p=share)) if temperature else int(s.argmax())
            steps.append({"word": self.word(i), "p": self.top(s, 1)[0]["p"] if not temperature else round(float(share[i]), 4),
                          **({"top": [{"word": self.word(j), "p": round(float((share if temperature else softmax(s))[j]), 4)} for j in np.argsort(-s)[:4]]} if detail else {})})
            state = self.m.run([i], cache)
        return {"temperature": temperature, "seed": seed, "steps": steps} if detail else {"temperature": temperature, "seed": seed, "text": "".join(x["word"] for x in steps)}

    def sources(self) -> dict:
        def case(question: str, passage: str | None, words: list[str], label: str) -> dict:
            s = self.m.next(f"{passage}\n\n{question}" if passage else question)
            return {"label": label, "passage": passage, "top": self.top(s), "chances": {w: self.chance(s, w) for w in words}}

        clear, gust = sop("SOP-001"), sop("SOP-004")
        return {
            "clearance": {"question": CLEARANCE, "cases": [
                case(CLEARANCE, None, [" 10", " 25"], "none"), case(CLEARANCE, clear, [" 10", " 25"], "right"),
                case(CLEARANCE, clear.replace("10 feet", "25 feet"), [" 10", " 25"], "wrong")]},
            "gust": {"question": GUST, "cases": [case(GUST, None, [" 40", " 58"], "none"), case(GUST, gust, [" 40", " 58"], "right")]},
        }

    def window(self) -> dict:
        """The passage at the start, other procedures as filler, then the question. When the text is longer than the
        window, its start is cut off, which is what a program has to do before GPT-2 can read it at all."""
        source, question = self.t.encode(sop("SOP-001")), self.t.encode("\n\n" + CLEARANCE)
        filler = self.t.encode("\n\n" + " ".join(d["text"] for d in rag.SOPS if d["doc_id"] != "SOP-001")) * 2
        fits = WINDOW - len(source) - len(question)
        runs = []
        for n in (0, 250, 500, 750, fits, fits + 7, fits + len(source)):
            full = source + filler[:n] + question
            ids = full[-WINDOW:]
            s = self.m.scores(self.m.run(ids)[-1])
            runs.append({"between": n, "tokens": len(full), "cut": len(full) - len(ids), "p": self.chance(s, " 10"), "top": self.top(s, 3)})
        return {"window": WINDOW, "source_tokens": len(source), "runs": runs}

    def prompt_size(self) -> dict:
        """One recorded Ask prompt, counted by GPT-2 and by Claude (the count on the bill)."""
        call = next(c for s in json.loads(TRACE.read_text())["steps"] for c in s.get("calls", []) if c.get("model", "").startswith("claude-sonnet"))
        text = call["system"] + call["user"]
        return {"characters": len(text), "gpt2": len(self.t.encode(text)), "claude": call["usage"]["input_tokens"], "model": call["model"]}

    def tokenized(self) -> list[dict]:
        """Texts with their tokens, to check the page's own tokenizer."""
        texts = ["The storm broke the pole.", "Lone Star Grid", "SEG-0702 had SAIDI of 118.4 minutes", "reclosers and sectionalizers", "तूफान से बिजली गई",
                 "don't  stop\n\nnow 😀", "Ünïcode—dash…"]
        return [{"text": x, "ids": self.t.encode(x)} for x in texts]


def main(folder: Path) -> None:
    r = Recorder(folder)
    out = {
        "model": {"name": "GPT-2 small", "by": "OpenAI", "year": 2019, "layers": LAYERS, "heads": HEADS, "width": WIDTH, "window": WINDOW, "words": WORDS,
                  "weights": sum(int(v.size) for k, v in r.m.w.items() if not k.endswith((".attn.bias", ".masked_bias"))), "bytes": (folder / "gpt2-pytorch_model.bin").stat().st_size},
        "recorded": date.today().isoformat(), "temperatures": TEMPERATURES, "top_ps": TOP_PS,
        "tokenized": r.tokenized(), "vectors": r.vectors(), "attention": r.attention(), "layers": r.layers(), "scores": r.scores(),
        "writing": {"prompt": STORY, "runs": [r.write(STORY, 24, t, seed, detail=True) for t, seed in WRITING]},
        "loop": {"prompt": STORY, **r.write(STORY, 90, 0, 0)},
        "founded": {"prompt": FOUNDED, "top": r.top(r.m.next(FOUNDED), 8), "runs": [r.write(FOUNDED, 26, 0.7, s) for s in FOUNDED_SEEDS]},
        "sources": r.sources(), "window": r.window(),
        "base": {"prompt": QUESTION, **r.write(QUESTION, 40, 0, 0)},
        "prompt_size": r.prompt_size(),
    }
    FILE.parent.mkdir(parents=True, exist_ok=True)
    FILE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"{FILE}: {FILE.stat().st_size:,} bytes")


# The random runs shown. Seeds 1 to 10 were read for the story and 1 to 31 for the founding. Runs that name real people
# or companies were left out, because GPT-2 makes things up about them. The page says so.
WRITING = [(0, 0), (0.7, 5), (0.7, 2), (1.0, 1), (1.0, 8), (1.5, 1), (1.5, 5)]
FOUNDED_SEEDS = [8, 17, 21, 22, 27, 30]

if __name__ == "__main__":
    main(Path(sys.argv[1]))
