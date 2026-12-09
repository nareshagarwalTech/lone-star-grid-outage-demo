"""Patrol feedback: findings become first-class labels and update real model features."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from . import audit, db, scoring

FINDING_TYPES = {"VEGETATION_ENCROACHMENT", "DAMAGED_EQUIPMENT", "ANIMAL_GUARD_MISSING", "NO_ISSUE_FOUND", "OTHER"}


def _effects(finding_type: str, severity: int, f: dict) -> dict:
    """Return the feature updates implied by a finding (applied to Silver + Gold)."""
    sev = max(1, min(5, int(severity)))
    upd: dict[str, float] = {}
    if finding_type == "VEGETATION_ENCROACHMENT":
        upd["canopy_density"] = min(0.99, f["canopy_density"] + 0.06 * sev)
        upd["trim_overdue_years"] = f["trim_overdue_years"] + 0.4 * sev
        upd["years_since_trim"] = f["years_since_trim"] + 0.4 * sev
    elif finding_type in {"DAMAGED_EQUIPMENT", "ANIMAL_GUARD_MISSING"}:
        upd["condition_score"] = min(5.0, f["condition_score"] + (1.0 if sev < 4 else 2.0))
    elif finding_type == "NO_ISSUE_FOUND":
        upd["days_since_clean_patrol"] = 0.0
        if f["condition_score"] >= 4:
            upd["condition_score"] = f["condition_score"] - 1.0
        upd["trim_overdue_years"] = round(f["trim_overdue_years"] * 0.5, 3)
    return upd


def _apply(segment_id: str, upd: dict) -> None:
    if not upd:
        return
    sets = ", ".join(f"{k}=?" for k in upd)
    with db.locked() as c:
        c.execute(f"UPDATE gold.gold_segment_features SET {sets} WHERE segment_id=?", [*upd.values(), segment_id])
        if "canopy_density" in upd:
            c.execute("UPDATE silver.silver_segments SET canopy_density=? WHERE segment_id=?",
                      [upd["canopy_density"], segment_id])
        if "condition_score" in upd:
            c.execute("UPDATE silver.silver_segments SET condition_override=? WHERE segment_id=?",
                      [upd["condition_score"], segment_id])


def _features(segment_id: str) -> dict:
    rows = db.query_rows("SELECT * FROM gold.gold_segment_features WHERE segment_id=?", [segment_id])
    if not rows:
        raise KeyError(segment_id)
    return rows[0]


def submit_finding(segment_id: str, finding_type: str, severity: int, notes: str = "", crew_id: str = "Crew-01") -> dict:
    if finding_type not in FINDING_TYPES:
        raise ValueError(f"finding_type must be one of {sorted(FINDING_TYPES)}")
    mode = db.get_state("mode", "normal") or "normal"
    with db.WRITE_LOCK:
        f = _features(segment_id)
        before = db.query_rows("SELECT * FROM gold.gold_scores WHERE mode=? AND segment_id=?", [mode, segment_id])
        if not before:
            raise KeyError(segment_id)
        b = before[0]
        upd = _effects(finding_type, severity, f)
        _apply(segment_id, upd)
        after = scoring.rescore_segment(segment_id, mode)
        label_id = f"LBL-{uuid.uuid4().hex[:8]}"
        db.execute(
            "INSERT INTO gold.gold_patrol_labels VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            [label_id, datetime.now(timezone.utc).replace(tzinfo=None), segment_id, finding_type, int(severity),
             notes, crew_id, mode, b["calibrated_prob"], after["calibrated_prob"], b["band"], after["band"]])
    result = {
        "label_id": label_id, "segment_id": segment_id, "finding_type": finding_type, "mode": mode,
        "feature_updates": {k: {"before": f[k], "after": v} for k, v in upd.items()},
        "before_score": b["calibrated_prob"], "after_score": after["calibrated_prob"],
        "before_band": b["band"], "after_band": after["band"],
        "before_reasons": json.loads(b["top_reasons"]), "after_reasons": after["top_reasons"],
        "before_shap": json.loads(b["shap_json"]), "after_shap": after["shap"],
    }
    audit.write("PATROL_FINDING", f"{finding_type} on {segment_id}: {b['band']} -> {after['band']}",
                {k: result[k] for k in ["label_id", "segment_id", "finding_type", "mode", "before_score",
                                        "after_score", "before_band", "after_band", "feature_updates"]},
                actor=crew_id)
    return result


def reapply_label_effects() -> int:
    """After a hub rebuild, re-apply prior findings so captured field truth is not lost."""
    if not db.table_exists("gold", "gold_patrol_labels"):
        return 0
    labels = db.query_rows("SELECT * FROM gold.gold_patrol_labels ORDER BY created_at")
    for lb in labels:
        f = _features(lb["segment_id"])
        _apply(lb["segment_id"], _effects(lb["finding_type"], lb["severity"], f))
    return len(labels)


def list_labels(limit: int = 200) -> list[dict]:
    return db.query_rows("SELECT * FROM gold.gold_patrol_labels ORDER BY created_at DESC LIMIT ?", [limit])
