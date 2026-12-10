from domain import db, hub, pipeline


def test_quarantine_holds_all_seeded_defects(seeded):
    m = {r["defect"]: r["injected"] for r in db.query_rows("SELECT * FROM meta.seed_manifest")}
    q = {r["reason_code"]: r["n"] for r in db.query_rows(
        "SELECT reason_code, COUNT(*) n FROM silver.silver_quarantine GROUP BY 1")}
    assert q["DUPLICATE_NATURAL_KEY"] == m["oms_duplicates"] + m["sensor_duplicates"]
    assert q["UNKNOWN_SEGMENT"] == m["oms_unknown_segment"] + m["scada_unknown_segment"]
    assert q["NEGATIVE_DURATION"] == m["oms_negative_duration"]
    assert q["FUTURE_TIMESTAMP"] == m["oms_future_timestamp"]
    assert q["OUT_OF_RANGE_METRIC"] == m["ami_out_of_range"] + m["lidar_out_of_range"] + m["pole_out_of_range"]
    assert db.scalar("SELECT COUNT(*) FROM silver.silver_outages WHERE is_late") >= m["oms_late_arrivals"]


def test_never_silently_drops(seeded):
    bronze = db.scalar("SELECT COUNT(*) FROM bronze.bronze_oms_outages")
    silver = db.scalar("SELECT COUNT(*) FROM silver.silver_outages")
    quarantined = db.scalar("SELECT COUNT(*) FROM silver.silver_quarantine WHERE source_table='bronze_oms_outages'")
    assert bronze == silver + quarantined


def test_rebuild_is_idempotent(seeded):
    a = hub.rebuild(pipeline.active_seed())["after"]
    b = hub.rebuild(pipeline.active_seed())["after"]
    assert a == b


def test_cause_codes_conformed(seeded):
    codes = {r["cause_code"] for r in db.query_rows("SELECT DISTINCT cause_code FROM silver.silver_outages")}
    assert codes <= {"VEGETATION", "LIGHTNING", "EQUIPMENT", "ANIMAL", "VEHICLE", "UNKNOWN"}


def test_new_feeds_never_silently_drop(seeded):
    for bronze, silver in (("bronze_lidar_survey", "silver_lidar"), ("bronze_pole_inspections", "silver_pole_inspections"),
                           ("bronze_line_sensor_events", "silver_sensor_events")):
        b = db.scalar(f"SELECT COUNT(*) FROM bronze.{bronze}")
        s = db.scalar(f"SELECT COUNT(*) FROM silver.{silver}")
        q = db.scalar("SELECT COUNT(*) FROM silver.silver_quarantine WHERE source_table=?", [bronze])
        assert b == s + q, bronze
