"""Do two questions ask the same thing? The safety check behind the similar-meaning half of the answer cache.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

A semantic index finds questions that are about the same thing, but it scores "SAIDI in the last 12 months"
and "SAIDI in the last 6 months" above most honest paraphrases (a neural embedding model did the same). So a close score only nominates a stored question. This check
then decides, and it refuses by default: after dropping filler and folding synonyms, both questions must hold exactly
the same words. One unknown word on either side (another zone, number, metric, page, verb, or a "not") is a miss, which
costs one LLM answer. A wrong match would cost a wrong answer.
"""
from __future__ import annotations

import re

# Words that carry no detail: dropping one never changes which answer is right.
FILLER = set("""a an the of in on at for with by per each every all any some and or as into over so is are was were be been
being do does did done has have had can could would will shall may might i me my we us our you your it its they them
their this that these those there here how what which app application please tell show see give list explain
describe walk through step steps mean meant work happen happens occur get look use used one ones when if me about exactly
actually lone star grid allowed able next up go goes thing things kind take takes place through while define defined handle handled job jobs sees seen""".split())

PHRASES = [(re.compile(p, re.I), r) for p, r in [
    (r"\b(can|do|does|did|is|are|was|were|has|have|could|would|should|will)n[o']?t\b|\bcannot\b", " not "),
    (r"\bhow many\b|\b(total )?number of\b|\bcount\b|\bhow much\b", " howmany "),
    (r"\bcaused by\b|\bdue to\b|\b(did|does|do) (\w+) cause\b", r" \2 "),
    (r"\bhow long\b", " howlong "), (r"\bhow often\b", " howoften "),
    (r"\bwhen (is|are|was|were|did|does|do|will)\b", " whattime "),
    (r"\b(tear|shut|turn|switch)(ing)?\s+(\w+\s+)?(down|off)\b", " teardown "),
    (r"\bturn(ing)?\s+on\b", " "),
    (r"\b(right now|currently|current|at the moment|today|now)\b", " rightnow "),
    (r"\b(more|greater|longer|higher|over|above) than\b|\bover (?=\d)|\babove (?=\d)", " morethan "),
    (r"\b(less|fewer|shorter|lower) than\b|\bunder (?=\d)|\bbelow (?=\d)", " lessthan "),
    (r"\bcost(s|ing)? money\b", " cost "), (r"\bcut[- ]?offs?\b", " threshold "),
    (r"\bhuman[- ]in[- ]the[- ]loop\b|\bhitl\b", " humanloop "), (r"\bdata quality\b", " dq "),
    (r"\b(12|twelve) months?\b|\b(?<!\d )(a|one|1) year\b", " 12 month "),
    (r"\b(allowed|able|permitted) to\b", " "),
]]

SYNONYMS = [  # the first word stands for the rest
    "last past previous", "avoid prevent", "block refuse reject", "cost bill charge", "human person people someone",
    "most top", "highest largest biggest greatest", "lowest smallest", "fewest least", "affected impacted interrupted",
    "vegetation tree veg", "zone area region", "build construct create", "defect problem issue error bug", "make produce",
    "average avg mean_value", "picture image photo", "begin start", "rule principle", "purpose job",
    "not never no without", "repository repo",
]
NUMBERS = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}
IRREGULAR = {"built": "build", "ran": "run", "kept": "keep", "began": "begin", "made": "make", "given": "give",
             "caused": "cause", "causes": "cause", "seen": "see", "shown": "show", "worked": "work"}
# With these words, swapping two items flips the meaning ("Azure instead of AWS"), so order must match too.
ORDERED = re.compile(r"\b(instead|rather|before|after|than|versus|vs|from|to|until|then)\b", re.I)


SUFFIXES = ("ations", "ation", "ating", "ated", "ates", "ate", "ions", "ion", "ness", "ings", "ing", "ied", "ies", "ed",
            "es", "s", "al")


def _stem(w: str) -> str:
    """Crude on purpose: both questions go through it, so only agreement matters."""
    w = IRREGULAR.get(w, w)
    if not w.isalpha():
        return w
    for _ in range(2):  # "versioned" and "versions" both need two passes to reach the same root
        cut = next((x for x in SUFFIXES if w.endswith(x) and len(w) - len(x) >= 4 and not (x == "s" and w.endswith("ss"))),
                   None)
        if cut:
            w = w[: -len(cut)]
    if len(w) > 4 and w[-1] == w[-2]:
        w = w[:-1]
    return w[:-1] if len(w) > 3 and w.endswith("e") else w


_CANON = {_stem(w): _stem(group.split()[0]) for group in SYNONYMS for w in group.split()}
_FILLER = FILLER | {_stem(w) for w in FILLER if len(w) > 4}


def details(question: str) -> list[str]:
    """The words that decide the answer, in order: filler dropped, synonyms and word forms folded."""
    q = re.sub(r"(?<=[a-z])'s\b(?= )", " ", question.replace("’", "'").casefold())
    for pattern, repl in PHRASES:
        q = pattern.sub(repl, q)
    out = []
    for w in re.findall(r"[a-z0-9_]+(?:[-.][a-z0-9_]+)*", q):
        if w in FILLER:
            continue
        w = _stem(NUMBERS.get(w, w))
        if w not in _FILLER:
            out.append(_CANON.get(w, w))
    return out


def same_question(a: str, b: str) -> bool:
    da, db = details(a), details(b)
    if not da or set(da) != set(db):
        return False
    if ORDERED.search(a) or ORDERED.search(b):
        return list(dict.fromkeys(da)) == list(dict.fromkeys(db))
    return True
