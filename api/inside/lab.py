"""The cache lab: one question through the steps of Ask, with each cache switched on or off by the visitor.

It uses Ask's own search, prompt, matching rules and prices, but keeps its own answers, one small store per visit. So a
switch changes nothing for anyone else, and other people's questions can't turn a miss into a hit. Claude is asked for a
short answer to keep a run near one cent. The question router and the quality check of the real Ask are left out.
"""
from __future__ import annotations

import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field

from domain import access, answer_cache, assistant, llm, pricing
from domain.question_match import same_question

MAX_VISITS, KEEP_S, MAX_KEPT = 60, 1800, 12
MAX_TOKENS = 1500
SHORT = "\n\nAnswer in at most two sentences."


@dataclass
class Visit:
    answers: OrderedDict[str, dict] = field(default_factory=OrderedDict)
    searches: OrderedDict[str, list[dict]] = field(default_factory=OrderedDict)
    seen: float = field(default_factory=time.time)


_lock = threading.Lock()
_visits: OrderedDict[str, Visit] = OrderedDict()


def _visit(session: str) -> Visit:
    now = time.time()
    with _lock:
        for k in [k for k, v in _visits.items() if now - v.seen > KEEP_S]:
            del _visits[k]
        v = _visits.setdefault(session, Visit())
        v.seen = now
        _visits.move_to_end(session)
        while len(_visits) > MAX_VISITS:
            _visits.popitem(last=False)
        return v


def _keep(store: OrderedDict, key: str, value: object) -> None:
    with _lock:
        store[key] = value
        store.move_to_end(key)
        while len(store) > MAX_KEPT:
            store.popitem(last=False)


def forget(session: str) -> None:
    with _lock:
        _visits.pop(session, None)


def _write(system: str, context: str, question: str, cached: bool) -> dict:
    """One Claude call. With `cached`, the prompt is marked for reuse up to the end of the passages."""
    import anthropic

    passages: dict = {"type": "text", "text": f"CONTEXT:\n{context}"}
    if cached:
        passages["cache_control"] = {"type": "ephemeral"}
    client = anthropic.Anthropic(**llm._client_options())
    started, first, text = time.perf_counter(), None, ""
    with client.messages.stream(
            model=llm.model_id("main"), max_tokens=MAX_TOKENS, system=system, output_config={"effort": "low"},
            messages=[{"role": "user", "content": [passages, {"type": "text", "text": f"QUESTION: {question}"}]}]) as stream:
        for piece in stream.text_stream:
            first = first or time.perf_counter()
            text += piece
        final = stream.get_final_message()
    ended = time.perf_counter()
    u = final.usage
    wrote, read = u.cache_creation_input_tokens or 0, u.cache_read_input_tokens or 0
    cost = pricing.cost(llm.model_id("main"), u.input_tokens, u.output_tokens, cache_write_tokens=wrote, cache_read_tokens=read)
    if llm._stand_in.get() is None and cost["usd"]:
        access.add_spend(cost["usd"])
    full = pricing.cost(llm.model_id("main"), u.input_tokens + wrote + read, u.output_tokens)
    return {"text": text, "complete": final.stop_reason == "end_turn", "usage": {
        "model": llm.model_id("main"), "input_tokens": u.input_tokens, "cache_write_tokens": wrote,
        "cache_read_tokens": read, "output_tokens": u.output_tokens, "usd": cost["usd"], "usd_uncached": full["usd"],
        "first_word_ms": round(((first or ended) - started) * 1000)}}


def _same_meaning(visit: Visit, question: str) -> tuple[dict | None, str]:
    """The stored answer to a question that means the same: Ask's two checks, closeness and then details."""
    if not assistant.heuristic_standalone(question):
        return None, "Not compared, because the question may lean on earlier messages."
    vector = assistant.embed(question)
    near = None
    if vector is not None:
        with _lock:
            stored = [a for a in visit.answers.values() if a["vector"] is not None]
        near = max(((float(vector @ a["vector"]), a) for a in stored), key=lambda x: x[0], default=None)
        for score, a in sorted(((float(vector @ a["vector"]), a) for a in stored), key=lambda x: -x[0]):
            if score >= answer_cache.MIN_SIMILARITY and same_question(question, a["question"]):
                return a, f"Matched “{a['question']}”, {score:.0%} similar, and the details agree."
    if near is None:
        return None, "Nothing stored to compare with."
    why = "a detail differs" if near[0] >= answer_cache.MIN_SIMILARITY else "that is too far apart"
    return None, f"Closest stored question: “{near[1]['question']}”, {near[0]:.0%} similar, but {why}."


def run(session: str, question: str, switches: dict[str, bool], before_claude: Callable[[], None]) -> dict:
    """Every step with what its cache did: hit, miss, off, skipped or done. `before_claude` may refuse the paid call."""
    question = question.strip()
    began = time.perf_counter()
    steps: list[dict] = []

    def step(name: str, state: str, note: str, since: float | None = None) -> None:
        steps.append({"id": name, "state": state, "note": note,
                      "ms": None if since is None else round((time.perf_counter() - since) * 1000, 2)})

    def finish(answer: str, by: str, usage: dict | None = None) -> dict:
        for name in ("exact", "similar", "search", "claude"):
            if name not in {s["id"] for s in steps}:
                step(name, "skipped", "Not needed.")
        return {"answer": answer, "answered_by": by, "steps": steps, "usage": usage, "usd": (usage["usd"] or 0.0) if usage else 0.0,
                "ms": round((time.perf_counter() - began) * 1000, 1), "switches": switches}

    if refusal := assistant.guard(question):
        return finish(refusal["message"], "guardrail")
    visit, key = _visit(session), answer_cache._hash(answer_cache.normalise(question))

    t = time.perf_counter()
    if not switches["exact"]:
        step("exact", "off", "Switched off.")
    elif found := visit.answers.get(key):
        step("exact", "hit", "The same question was answered before in this visit.", t)
        return finish(found["answer"], "exact")
    else:
        step("exact", "miss", "This exact question is not stored.", t)

    t = time.perf_counter()
    if not switches["similar"]:
        step("similar", "off", "Switched off.")
    else:
        found, note = _same_meaning(visit, question)
        step("similar", "hit" if found else "miss", note, t)
        if found:
            return finish(found["answer"], "similar")

    t = time.perf_counter()
    hits = visit.searches.get(key) if switches["search"] else None
    if hits:
        step("search", "hit", f"The {len(hits)} passages found before were used again.", t)
    else:
        hits = assistant.search(question, 6)
        chunks = len(assistant.corpus()["chunks"])
        step("search", "miss" if switches["search"] else "off", f"Searched {chunks:,} chunks and kept {len(hits)}.", t)
        _keep(visit.searches, key, hits)

    if llm.mode() != "live":
        step("claude", "unavailable", "No Claude key is set on this server, so no answer was written.")
        return finish("", "nobody")
    before_claude()
    t = time.perf_counter()
    # The visit's name opens the prompt, so another visitor's run can't fill this visit's prompt cache.
    system = f"Lab visit {session[:12]}.\n{assistant.SYSTEM}{SHORT}"
    context = "\n\n".join(f"{h['citation']}\n{h['text'][:1600]}" for h in hits)
    out = _write(system, context, question, switches["prompt"])
    u = out["usage"]
    if not switches["prompt"]:
        step("claude", "off", f"Claude read all {u['input_tokens']:,} prompt tokens at the full price.", t)
    elif u["cache_read_tokens"]:
        step("claude", "hit", f"Claude reused {u['cache_read_tokens']:,} prompt tokens and read {u['input_tokens']:,} new ones.", t)
    elif u["cache_write_tokens"]:
        step("claude", "miss", f"Claude read the prompt and stored {u['cache_write_tokens']:,} tokens of it for 5 minutes.", t)
    else:
        step("claude", "miss", "The prompt was too short for Claude to store.", t)
    known = {assistant.cite(c) for c in assistant.corpus()["chunks"]}
    cited = [m.group(0) for m in assistant.CITATION.finditer(out["text"])]
    if out["complete"] and cited and all(c in known for c in cited):  # the same bar as Ask: only a verified answer is reused
        _keep(visit.answers, key, {"question": question, "answer": out["text"], "vector": assistant.embed(question)})
        kept = True
    else:
        kept = False
    return {**finish(out["text"], "claude", u), "kept": kept}
