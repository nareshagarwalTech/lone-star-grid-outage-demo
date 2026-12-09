"""Orchestration: seed -> hub rebuild -> train -> normal score (also used for cold-start bootstrap)."""
from __future__ import annotations

import os
import time

from . import audit, db, generators, hub, model, scoring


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
    return out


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
    return not model.artifacts_present()


def bootstrap_if_needed() -> dict | None:
    if needs_bootstrap():
        res = seed_reset(active_seed() if db.db_exists() else default_seed())
        audit.write("BOOTSTRAP", "Cold-start auto-bootstrap completed", {"seconds": res["seconds"]})
        return res
    return None
