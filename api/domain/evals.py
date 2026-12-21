"""Automated pre-review evals for agent drafts (deterministic, no LLM judge)."""
from __future__ import annotations

import re
from typing import Any

from . import capture, db, guardrails

SOP_TAG = re.compile(r"\[?(SOP-\d{3})\]?")
SEG = re.compile(r"\bSEG-\d{4}\b")
FEEDER = re.compile(r"\bSUB-\d{2}-F\d\b")


def citation_groundedness(text: str, cited: list[str], retrieved_ids: list[str]) -> float:
    tags = set(SOP_TAG.findall(text or "")) | set(cited or [])
    if not tags:
        return 0.0
    found = sorted(tags & set(retrieved_ids))
    score = round(len(found) / len(tags), 4)
    capture.record("math", name="Citation groundedness", formula="cited procedures that were retrieved / all cited procedures",
                   working=f"{len(found)} / {len(tags)} = {score:g}",
                   parts={"cited": sorted(tags), "retrieved": list(retrieved_ids), "cited but not retrieved": sorted(tags - set(retrieved_ids))})
    return score


def entity_faithfulness(text: str, extra_ids: list[str] | None = None) -> dict[str, Any]:
    segs = set(SEG.findall(text or "")) | {i for i in (extra_ids or []) if i.startswith("SEG-")}
    feeders = set(FEEDER.findall(text or "")) | {i for i in (extra_ids or []) if FEEDER.fullmatch(i or "")}
    if not segs and not feeders:
        return {"score": 1.0, "checked": 0, "hallucinated": []}
    known_s = {r["segment_id"] for r in db.query_rows(
        "SELECT segment_id FROM gold.gold_segment_features")} if segs else set()
    known_f = {r["feeder_id"] for r in db.query_rows(
        "SELECT DISTINCT feeder_id FROM gold.gold_segment_features")} if feeders else set()
    bad = sorted((segs - known_s) | (feeders - known_f))
    n = len(segs) + len(feeders)
    score = round((n - len(bad)) / n, 4)
    capture.record("math", name="Entity faithfulness", formula="named segments and feeders that exist / all that were named",
                   working=f"({n} - {len(bad)}) / {n} = {score:g}",
                   parts={"segments named": sorted(segs), "feeders named": sorted(feeders), "do not exist": bad})
    return {"score": score, "checked": n, "hallucinated": bad}


def outage_key_faithfulness(keys: list[str]) -> dict[str, Any]:
    if not keys:
        return {"score": 1.0, "checked": 0, "hallucinated": []}
    known = {r["outage_id"] for r in db.query_rows(
        f"SELECT outage_id FROM silver.silver_outages WHERE outage_id IN ({', '.join(['?'] * len(keys))})", keys)}
    bad = sorted(set(keys) - known)
    score = round((len(keys) - len(bad)) / len(keys), 4)
    capture.record("math", name="Entity faithfulness", formula="named outage records that exist / all that were named",
                   working=f"({len(keys)} - {len(bad)}) / {len(keys)} = {score:g}",
                   parts={"records named": list(keys), "do not exist": bad})
    return {"score": score, "checked": len(keys), "hallucinated": bad}


def evaluate(text: str, cited: list[str], retrieved_ids: list[str], entity_ids: list[str] | None = None,
             outage_keys: list[str] | None = None) -> dict[str, Any]:
    ent = outage_key_faithfulness(outage_keys) if outage_keys is not None else entity_faithfulness(text, entity_ids)
    pol = guardrails.check_output(text)
    return {
        "citation_groundedness": citation_groundedness(text, cited, retrieved_ids),
        "entity_faithfulness": ent["score"],
        "hallucinated_entities": ent["hallucinated"],
        "policy_compliance": "PASS" if not pol["blocked"] else "FAIL",
        "policy_violations": pol["violations"],
    }
