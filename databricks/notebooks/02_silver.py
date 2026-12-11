# Databricks notebook source
# MAGIC %md
# MAGIC # 02 · Silver: typed, deduplicated, validated
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC Each Bronze feed is cast to proper types and checked against data-quality rules. A row that
# MAGIC breaks a rule is **not dropped silently**: it goes to `silver.quarantine` with a reason code and
# MAGIC its raw payload, so a data steward can fix and replay it. Clean tables get Delta `CHECK`
# MAGIC constraints so a bad write fails instead of polluting Silver later.
# MAGIC
# MAGIC | Rule | Reason code |
# MAGIC |---|---|
# MAGIC | Same natural key seen twice | `DUPLICATE_NATURAL_KEY` |
# MAGIC | Segment not in the asset registry | `UNKNOWN_SEGMENT` |
# MAGIC | Outage ends before it starts | `NEGATIVE_DURATION` |
# MAGIC | Timestamp after the as-of date | `FUTURE_TIMESTAMP` |
# MAGIC | Reading outside its physical range | `OUT_OF_RANGE_METRIC` |

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
BRONZE, SILVER = f"{CATALOG}.lonestar_bronze", f"{CATALOG}.lonestar_silver"
AS_OF = "2026-12-01"  # the demo's "today"

from functools import reduce

from pyspark.sql import DataFrame, Window
from pyspark.sql import functions as F


def bronze(feed: str) -> DataFrame:
    return spark.table(f"{BRONZE}.{feed}_raw")


def save(df: DataFrame, name: str, comment: str) -> None:
    (df.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{SILVER}.{name}"))
    spark.sql(f"COMMENT ON TABLE {SILVER}.{name} IS '{comment}'")


def constrain(name: str, checks: dict[str, str]) -> None:
    for cname, expr in checks.items():
        spark.sql(f"ALTER TABLE {SILVER}.{name} DROP CONSTRAINT IF EXISTS {cname}")
        spark.sql(f"ALTER TABLE {SILVER}.{name} ADD CONSTRAINT {cname} CHECK ({expr})")


quarantine_parts: list[DataFrame] = []
summary: list[tuple] = []


def apply_rules(df: DataFrame, source: str, key_expr: str, rules: list[tuple[str, str]],
                dedupe_on: list[str] | None = None) -> DataFrame:
    """Tag each row with the first rule it breaks; route tagged rows to quarantine, return the rest."""
    if dedupe_on:
        w = Window.partitionBy(*dedupe_on).orderBy("_ingest_ts", "_source_file")
        df = df.withColumn("_rn", F.row_number().over(w))
        rules = [("DUPLICATE_NATURAL_KEY", "_rn > 1")] + rules
    reason = F.lit(None).cast("string")
    for code, bad_when in reversed(rules):
        reason = F.when(F.expr(bad_when), F.lit(code)).otherwise(reason)
    df = df.withColumn("_reason", reason)
    payload_cols = [c for c in df.columns if not c.startswith("_")]
    bad = df.filter("_reason IS NOT NULL").select(
        F.lit(source).alias("source_table"),
        F.expr(key_expr).cast("string").alias("raw_key"),
        F.col("_reason").alias("reason_code"),
        F.current_timestamp().alias("quarantined_at"),
        F.to_json(F.struct(*payload_cols)).alias("raw_payload"),
        F.col("_source_file").alias("source_file"),
    )
    quarantine_parts.append(bad)
    good = df.filter("_reason IS NULL").drop("_rn", "_reason")
    return good


# COMMAND ----------

# MAGIC %md ## Segments (asset registry + vegetation attributes)

# COMMAND ----------

assets = (
    bronze("assets")
    .withColumn("_rn", F.row_number().over(Window.partitionBy("segment_id").orderBy(F.desc("_ingest_ts"))))
    .filter("_rn = 1")
)
veg_static = bronze("vegetation").groupBy("segment_id").agg(
    F.max_by("canopy_density", "trim_date").cast("double").alias("canopy_density"),
    F.max_by("trim_cycle_years", "trim_date").cast("int").alias("trim_cycle_years"),
    F.max_by("corridor_distance_ft", "trim_date").cast("double").alias("corridor_distance_ft"),
)
segments = assets.join(veg_static, "segment_id", "left").select(
    "segment_id", "feeder_id", "substation_id", "zone",
    F.col("seq_on_feeder").cast("int"), F.col("lat").cast("double"), F.col("lon").cast("double"),
    "geometry", F.col("install_year").cast("int"), "asset_type",
    F.col("condition_score").cast("int"), F.col("is_overhead").cast("int"), "conductor_type",
    F.col("loading_pct").cast("double"), F.col("customers").cast("int"),
    F.col("n_reclosers").cast("int"), F.col("n_switches").cast("int"), F.col("n_transformers").cast("int"),
    "canopy_density", "trim_cycle_years", "corridor_distance_ft",
)
save(segments, "segments", "Silver: one row per line segment (assets + vegetation attributes)")
constrain("segments", {"condition_1_to_5": "condition_score BETWEEN 1 AND 5",
                       "customers_positive": "customers > 0"})
known = spark.table(f"{SILVER}.segments").select("segment_id", F.lit(True).alias("_known"))

# COMMAND ----------

# MAGIC %md ## Event feeds: OMS outages, SCADA, line-sensor events

# COMMAND ----------

CAUSE_MAP = {
    "VEGETATION": "VEGETATION", "VEG": "VEGETATION", "TREE CONTACT": "VEGETATION", "TREE": "VEGETATION",
    "LIGHTNING": "LIGHTNING", "LTNG": "LIGHTNING",
    "EQUIPMENT": "EQUIPMENT", "EQUIP FAILURE": "EQUIPMENT", "EQUIP": "EQUIPMENT",
    "ANIMAL": "ANIMAL", "SQUIRREL": "ANIMAL", "ANIMAL CONTACT": "ANIMAL",
    "VEHICLE": "VEHICLE", "CAR-POLE": "VEHICLE", "MVA": "VEHICLE",
}
cause_map = F.create_map(*[F.lit(x) for kv in CAUSE_MAP.items() for x in kv])

oms = (
    bronze("oms_outages")
    .withColumn("start_ts", F.col("start_ts").cast("timestamp"))
    .withColumn("end_ts", F.col("end_ts").cast("timestamp"))
    .withColumn("ingested_at", F.col("ingested_at").cast("timestamp"))
    .join(known, "segment_id", "left")
)
oms = apply_rules(oms, "oms_outages", "outage_id", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("NEGATIVE_DURATION", "end_ts < start_ts"),
    ("FUTURE_TIMESTAMP", f"start_ts >= TIMESTAMP'{AS_OF}'"),
], dedupe_on=["outage_id"])
outages = oms.select(
    "outage_id", "segment_id", "start_ts", "end_ts",
    F.round((F.unix_timestamp("end_ts") - F.unix_timestamp("start_ts")) / 60, 1).alias("duration_min"),
    F.col("customers_affected").cast("int"),
    F.coalesce(F.col("cause_raw").cast("string"), F.lit("")).alias("cause_raw"),
    F.coalesce(F.element_at(cause_map, F.upper(F.trim(F.coalesce(F.col("cause_raw").cast("string"), F.lit(""))))),
               F.lit("UNKNOWN")).alias("cause_code"),
    ((F.unix_timestamp("ingested_at") - F.unix_timestamp("end_ts")) > 3 * 86400).alias("is_late"),
    "ingested_at", "_source_file", "_ingest_ts",
)
save(outages, "outages", "Silver: sustained outages from OMS, causes conformed, late arrivals flagged")
constrain("outages", {"non_negative_duration": "end_ts >= start_ts",
                      "not_future": f"start_ts < TIMESTAMP'{AS_OF}'"})

scada = (
    bronze("scada_events")
    .withColumn("event_ts", F.col("event_ts").cast("timestamp"))
    .join(known, "segment_id", "left")
)
scada = apply_rules(scada, "scada_events", "event_id", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("FUTURE_TIMESTAMP", f"event_ts >= TIMESTAMP'{AS_OF}'"),
], dedupe_on=["event_id"])
save(scada.select("event_id", "segment_id", "event_ts", "event_type",
                  F.col("duration_s").cast("double"), F.col("voltage_pu").cast("double"),
                  F.col("fault_flag").cast("boolean"), "_source_file", "_ingest_ts"),
     "scada_events", "Silver: SCADA momentaries, voltage dips and recloser operations")

sensor_events = (
    bronze("line_sensor_events")
    .withColumn("event_ts", F.col("event_ts").cast("timestamp"))
    .join(known, "segment_id", "left")
)
sensor_events = apply_rules(sensor_events, "line_sensor_events", "sensor_event_id", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("FUTURE_TIMESTAMP", f"event_ts >= TIMESTAMP'{AS_OF}'"),
], dedupe_on=["sensor_event_id"])
save(sensor_events.select("sensor_event_id", "sensor_id", "segment_id", "event_ts", "event_type",
                          F.col("magnitude").cast("double"), "_source_file", "_ingest_ts"),
     "line_sensor_events", "Silver: line-sensor anomalies (partial discharge, fault current, incipient arc)")

# COMMAND ----------

# MAGIC %md ## Telemetry and inspections: AMI, weather, LiDAR, poles, sensors, trims, patrols

# COMMAND ----------

ami = bronze("ami_daily").withColumn("read_date", F.to_date("read_date")).join(known, "segment_id", "left")
ami = apply_rules(ami, "ami_daily", "concat(segment_id, '|', read_date)", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("OUT_OF_RANGE_METRIC", "NOT (ami_coverage_ratio BETWEEN 0 AND 1 AND blink_count >= 0 AND last_gasp_count >= 0)"),
])
save(ami.select("segment_id", "read_date", F.col("last_gasp_count").cast("int"), F.col("blink_count").cast("int"),
                F.col("voltage_excursions").cast("int"), F.col("ami_coverage_ratio").cast("double")),
     "ami_daily", "Silver: daily smart-meter rollups per segment")
constrain("ami_daily", {"coverage_0_1": "ami_coverage_ratio BETWEEN 0 AND 1", "blinks_non_negative": "blink_count >= 0"})

weather = bronze("weather").select(
    "zone", F.to_date("obs_date").alias("obs_date"),
    *[F.col(c).cast("double").alias(c) for c in (
        "obs_wind_gust_mph", "obs_rain_mm", "obs_lightning_density", "obs_soil_saturation", "obs_temp_f",
        "fcst_72h_max_gust_mph", "fcst_72h_rain_mm", "fcst_72h_lightning_density")],
    F.col("storm_id").cast("string"),
)
save(weather, "weather_daily", "Silver: observed weather and 72h forecasts per zone-day")

lidar = bronze("lidar_survey").withColumn("survey_date", F.to_date("survey_date")).join(known, "segment_id", "left")
lidar = apply_rules(lidar, "lidar_survey", "concat(segment_id, '|', survey_date)", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("OUT_OF_RANGE_METRIC", "min_clearance_ft < 0"),
])
save(lidar.select("flight_id", "segment_id", "survey_date", F.col("min_clearance_ft").cast("double"),
                  F.col("spans_encroaching").cast("int")),
     "lidar_survey", "Silver: LiDAR vegetation clearance per overhead segment and flight")
constrain("lidar_survey", {"clearance_non_negative": "min_clearance_ft >= 0"})

poles = bronze("pole_inspections").withColumn("inspection_date", F.to_date("inspection_date")).join(known, "segment_id", "left")
poles = apply_rules(poles, "pole_inspections", "concat(segment_id, '|', inspection_date)", [
    ("UNKNOWN_SEGMENT", "_known IS NULL"),
    ("OUT_OF_RANGE_METRIC", "NOT (min_remaining_strength_pct BETWEEN 0 AND 100)"),
])
save(poles.select("segment_id", "inspection_date", F.col("poles_inspected").cast("int"),
                  F.col("poles_rejected").cast("int"), F.col("min_remaining_strength_pct").cast("double")),
     "pole_inspections", "Silver: pole inspections (remaining strength %)")
constrain("pole_inspections", {"strength_0_100": "min_remaining_strength_pct BETWEEN 0 AND 100"})

save(bronze("line_sensors").join(known, "segment_id", "inner")
     .select("sensor_id", "segment_id", F.to_date("install_date").alias("install_date")),
     "line_sensors", "Silver: line-sensor registry")
save(bronze("vegetation").select("segment_id", F.to_date("trim_date").alias("trim_date")).distinct(),
     "trims", "Silver: vegetation trim history")
save(bronze("patrols").select("segment_id", F.to_date("patrol_date").alias("patrol_date"), "result").distinct(),
     "patrols", "Silver: field patrol history")
save(bronze("storm_catalog").select("storm_id", "storm_name", F.to_date("start_date").alias("start_date"),
                                     F.to_date("end_date").alias("end_date")),
     "storm_catalog", "Silver: named historical storms")

# COMMAND ----------

# MAGIC %md ## Quarantine and the data-quality scorecard

# COMMAND ----------

quarantine = reduce(DataFrame.unionByName, quarantine_parts)
save(quarantine, "quarantine", "Silver: rows that failed a data-quality rule, with reason and raw payload")

q = spark.table(f"{SILVER}.quarantine")
display(q.groupBy("source_table", "reason_code").count().orderBy("source_table", "reason_code"))

# COMMAND ----------

checked = {
    "oms_outages": "outages", "scada_events": "scada_events", "line_sensor_events": "line_sensor_events",
    "ami_daily": "ami_daily", "lidar_survey": "lidar_survey", "pole_inspections": "pole_inspections",
}
q_counts = {r.source_table: r["count"] for r in q.groupBy("source_table").count().collect()}
rows = []
for src, tgt in checked.items():
    passed = spark.table(f"{SILVER}.{tgt}").count()
    bad = q_counts.get(src, 0)
    rows.append((src, f"{SILVER}.{tgt}", passed + bad, passed, bad, round(100.0 * passed / (passed + bad), 3)))
scorecard = spark.createDataFrame(
    rows, "source_table string, silver_table string, rows_in long, rows_passed long, rows_quarantined long, pass_rate_pct double")
save(scorecard, "dq_scorecard", "Silver: pass/quarantine counts per validated feed")
display(spark.table(f"{SILVER}.dq_scorecard"))

# COMMAND ----------

# MAGIC %md ## Check Silver caught every planted defect

# COMMAND ----------

expected = {
    ("oms_outages", "DUPLICATE_NATURAL_KEY"): 25, ("oms_outages", "UNKNOWN_SEGMENT"): 15,
    ("oms_outages", "NEGATIVE_DURATION"): 10, ("oms_outages", "FUTURE_TIMESTAMP"): 10,
    ("scada_events", "UNKNOWN_SEGMENT"): 8, ("ami_daily", "OUT_OF_RANGE_METRIC"): 12,
    ("lidar_survey", "OUT_OF_RANGE_METRIC"): 6, ("line_sensor_events", "DUPLICATE_NATURAL_KEY"): 7,
    ("pole_inspections", "OUT_OF_RANGE_METRIC"): 4,
}
got = {(r.source_table, r.reason_code): r["count"] for r in q.groupBy("source_table", "reason_code").count().collect()}
mismatch = {k: (v, got.get(k, 0)) for k, v in expected.items() if got.get(k, 0) != v}
extra = {k: v for k, v in got.items() if k not in expected}
print("expected vs caught mismatches:", mismatch or "none", "| unexpected:", extra or "none")
assert not mismatch and not extra, "Silver DQ did not match the planted-defect manifest"
