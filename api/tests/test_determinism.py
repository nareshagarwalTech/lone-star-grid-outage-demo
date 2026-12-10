from domain import db, pipeline, scoring


def _snapshot():
    counts = {t: db.scalar(f"SELECT COUNT(*) FROM {t}") for t in [
        "bronze.bronze_oms_outages", "bronze.bronze_scada_events", "silver.silver_outages",
        "silver.silver_quarantine", "gold.gold_training_set"]}
    top20 = [r["segment_id"] for r in scoring.get_scores("normal", 20)]
    return counts, top20


def test_same_seed_is_deterministic(seeded):
    pipeline.seed_reset(42)
    a = _snapshot()
    pipeline.seed_reset(42)
    b = _snapshot()
    assert a[0] == b[0]
    assert a[1] == b[1]
    assert len(a[1]) == 20


def test_training_budget(seeded):
    from domain import model

    run = model.run_detail(model.active_run_id())
    assert 45_000 <= run["n_rows"] <= 75_000
    assert run["train_seconds"] < 25
