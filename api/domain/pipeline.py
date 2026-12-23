"""Orchestration: seed -> hub rebuild -> train -> normal score (also used for cold-start bootstrap)."""
from __future__ import annotations

import os
import shutil
import time

from . import audit, db, generators, hub, model, prebuilt, scoring


BASELINE_PATH = db.DATA_DIR / "baseline" / "hub.duckdb"


def default_seed() -> int:
    return int(os.environ.get("SEED", "42"))


def active_seed() -> int:
    return int(db.get_state("active_seed", str(default_seed())) or default_seed())


def seed_reset(seed: int | None = None, full: bool = True) -> dict:
    seed = default_seed() if seed is None else int(seed)
    t0 = time.time()
    with db.WRITE_LOCK:
        bronze, manifest = generators.generate(seed)
        db.drop_data_schemas()
        hub.load_bronze(bronze, manifest)
        del bronze
        db.set_state("active_seed", str(seed))
        db.set_state("mode", "normal")
        db.set_state("weather_degraded", "false")
        db.set_state("gis_corrupted", "false")
        audit.write("SEED_RESET", f"Synthetic data regenerated with SEED={seed}", {"seed": seed, "manifest": manifest})
        out: dict = {"seed": seed, "manifest": manifest}
        if full:
            rb = hub.rebuild(seed)
            audit.write("HUB_REBUILD", "Bronze -> Silver -> Gold rebuilt", {"gold": rb["gold"], "silver": rb["silver"]})
            tr = model.train(seed)
            audit.write("MODEL_TRAIN", f"Trained {tr['run_id']} in {tr['train_seconds']}s",
                        {"run_id": tr["run_id"], "champion": tr["champion"], "n_rows": tr["n_rows"]})
            sc = scoring.score("normal")
            audit.write("SCORING_RUN", f"Normal-day scoring: {sc['flagged']} flagged", sc)
            out.update({"rebuild": {"seconds": rb["seconds"], "gold": rb["gold"]},
                        "train": {"run_id": tr["run_id"], "seconds": tr["train_seconds"]},
                        "score": sc})
    out["seconds"] = round(time.time() - t0, 2)
    if full:
        snapshot_baseline()
    return out


def snapshot_baseline() -> bool:
    """Copy the freshly bootstrapped hub (normal day, active model) aside so Reset Demo can
    restore it in about a second instead of regenerating + retraining (minutes on a small CPU)."""
    with db.WRITE_LOCK:
        if db.get_state("mode", "normal") != "normal" or not model.artifacts_present():
            return False
        if db.get_state("weather_degraded", "false") == "true" or db.get_state("gis_corrupted", "false") == "true":
            return False
        db.execute("CHECKPOINT")
        db.close()
        BASELINE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = BASELINE_PATH.with_suffix(".tmp")
        shutil.copy2(db.DB_PATH, tmp)
        os.replace(tmp, BASELINE_PATH)
    return True


def quick_reset() -> dict:
    """Restore the baseline snapshot: normal-day scores, the baseline model, failure toggles off.
    Falls back to a full regenerate + retrain only when no usable snapshot exists."""
    t0 = time.time()
    if not BASELINE_PATH.exists():
        return {**seed_reset(None, full=True), "quick": False}
    with db.WRITE_LOCK:
        audit_hist = db.query_df("SELECT * FROM meta.audit_log")
        db.close()
        wal = db.DB_PATH.with_name(db.DB_PATH.name + ".wal")
        if wal.exists():
            wal.unlink()
        shutil.copy2(BASELINE_PATH, db.DB_PATH)
        model._ARTIFACT_CACHE.clear()
        with db.locked() as c:  # keep the audit trail across resets, as the full reset does
            c.register("audit_hist", audit_hist)
            c.execute("DELETE FROM meta.audit_log")
            c.execute("INSERT INTO meta.audit_log SELECT * FROM audit_hist")
            c.unregister("audit_hist")
        if not model.artifacts_present() or not model.has_current_metrics():
            ok = False
        else:
            ok = True
            audit.write("SEED_RESET", "Demo reset to the baseline snapshot (no retrain)",
                        {"seed": active_seed(), "quick": True})
    if not ok:
        return {**seed_reset(None, full=True), "quick": False}
    return {"seed": active_seed(), "quick": True, "model_version": model.active_run_id(),
            "seconds": round(time.time() - t0, 2)}


def needs_bootstrap() -> bool:
    if not db.db_exists():
        return True
    try:
        if not db.table_exists("gold", "gold_scores"):
            return True
        if not db.scalar("SELECT COUNT(*) FROM gold.gold_scores"):
            return True
    except Exception:
        return True
    return not model.artifacts_present() or not model.has_current_metrics()


def bootstrap_if_needed(prebuild: bool = True) -> dict | None:
    """`prebuild` also saves the search index, so the server can load it. The server itself never waits for that."""
    if needs_bootstrap():
        res = seed_reset(active_seed() if db.db_exists() else default_seed())
        audit.write("BOOTSTRAP", "Cold-start auto-bootstrap completed", {"seconds": res["seconds"]})
        if prebuild:
            prebuilt.save()
        return res
    if not BASELINE_PATH.exists():
        snapshot_baseline()
    return None
