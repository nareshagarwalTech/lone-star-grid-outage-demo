"""Critical-load registry: the *consequence* side of patrol priority.

The LightGBM model answers "how likely is this segment to fail?". It must not know
that a hospital sits downstream, because a hospital does not make a pole weaker.
This module answers the other question, "how bad would it be if it failed?", and
is applied only in the business ranking layer after the model (scoring.patrol_plan).

Everything here is fictional and deterministic (seed 42). No DuckDB table is
needed: segment ids follow the fixed topology numbering in topology.py.
"""
from __future__ import annotations

import os

import numpy as np

from .topology import FEEDERS_PER_SUB, SEGMENTS_PER_FEEDER

# Priority weight per critical-load type (multiplies calibrated_prob x customers).
WEIGHTS: dict[str, float] = {
    "hospital": float(os.getenv("CRIT_WEIGHT_HOSPITAL", 10)),
    "life_support": float(os.getenv("CRIT_WEIGHT_LIFE_SUPPORT", 10)),
    "emergency_911": float(os.getenv("CRIT_WEIGHT_911", 8)),
    "water": float(os.getenv("CRIT_WEIGHT_WATER", 5)),
    "shelter": float(os.getenv("CRIT_WEIGHT_SHELTER", 3)),
}
TYPE_LABEL = {
    "hospital": "Hospital", "life_support": "Life-support customers", "emergency_911": "911 dispatch",
    "water": "Water / wastewater", "shelter": "Emergency shelter",
}
# Critical segments join the patrol list at this probability (normal segments need scoring.FLAG_THRESHOLD).
CRITICAL_THRESHOLD = float(os.getenv("CRIT_FLAG_THRESHOLD", 0.10))
# Crews held back for critical-load segments only (unused slots return to the general pool).
DEFAULT_RESERVED_CREWS = int(os.getenv("CRIT_RESERVED_CREWS", 1))
# A fault on the site's own segment or the next N upstream segments (back to the nearest
# sectionalizing switch) drops the site; faults further upstream can be switched around.
UPSTREAM_SPAN = 2

# Fictional Tier-1 facilities, one per feeder.
SITES: list[dict] = [
    {"feeder_id": "SUB-07-F2", "name": "Bayport Regional Hospital", "type": "hospital"},
    {"feeder_id": "SUB-01-F3", "name": "North Bayou Medical Center", "type": "hospital"},
    {"feeder_id": "SUB-03-F4", "name": "Katy Prairie Home Dialysis Cluster", "type": "life_support"},
    {"feeder_id": "SUB-05-F2", "name": "Pinewood Heights 911 Dispatch Center", "type": "emergency_911"},
    {"feeder_id": "SUB-08-F1", "name": "Clear Lake Water Pump Station 3", "type": "water"},
    {"feeder_id": "SUB-02-F1", "name": "Cypress Creek Water Treatment", "type": "water"},
    {"feeder_id": "SUB-06-F4", "name": "Spring Woods Wastewater Lift Station", "type": "water"},
    {"feeder_id": "SUB-04-F2", "name": "Sugar Land Emergency Shelter", "type": "shelter"},
]


def _segment_id(feeder_id: str, seq: int) -> str:
    sub = int(feeder_id[4:6]) - 1
    fdr = int(feeder_id.split("-F")[1]) - 1
    return f"SEG-{sub * FEEDERS_PER_SUB * SEGMENTS_PER_FEEDER + fdr * SEGMENTS_PER_FEEDER + seq:04d}"


def _build() -> dict[str, dict]:
    rng = np.random.default_rng(42)
    out: dict[str, dict] = {}
    for site in SITES:
        site_seq = int(rng.integers(6, SEGMENTS_PER_FEEDER - 4))
        for seq in range(site_seq - UPSTREAM_SPAN, site_seq + 1):
            out[_segment_id(site["feeder_id"], seq)] = {
                "critical_site": site["name"], "critical_type": site["type"],
                "critical_label": TYPE_LABEL[site["type"]], "criticality_weight": WEIGHTS[site["type"]],
                "critical_role": "serves the site" if seq == site_seq else f"{site_seq - seq} segment(s) upstream of the site",
            }
    return out


SEGMENTS: dict[str, dict] = _build()
CRITICAL_LOAD_FEEDERS: dict[str, str] = {s["feeder_id"]: s["name"] for s in SITES}


def for_segment(segment_id: str) -> dict | None:
    return SEGMENTS.get(segment_id)


def registry() -> dict:
    return {
        "weights": WEIGHTS, "critical_threshold": CRITICAL_THRESHOLD,
        "default_reserved_crews": DEFAULT_RESERVED_CREWS, "upstream_span": UPSTREAM_SPAN,
        "sites": [s | {"label": TYPE_LABEL[s["type"]], "weight": WEIGHTS[s["type"]],
                       "segments": sorted(k for k, v in SEGMENTS.items() if v["critical_site"] == s["name"])}
                  for s in SITES],
    }
