# Databricks notebook source
# MAGIC %md
# MAGIC # 02 · Silver as a Lakeflow Declarative Pipeline
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC This notebook declares *what* the Silver tables are; the pipeline works out the order,
# MAGIC dependencies, retries and incremental refresh. Each validated feed has three layers:
# MAGIC
# MAGIC 1. `<feed>_flagged` (private view): typed rows, each tagged with the first rule it breaks.
# MAGIC 2. `<feed>_validated` (private view): **expectations** (`expect_all_or_drop`) drop bad rows,
# MAGIC    and their pass rates show in the pipeline graph and event log.
# MAGIC 3. The Silver table: clean columns only.
# MAGIC
# MAGIC Dropped rows are not lost: `quarantine` keeps each one with its reason code and raw payload.
# MAGIC `assets_history` is built with **AUTO CDC** as SCD type 2, so you can ask what an asset looked
# MAGIC like on the day of an outage.

# COMMAND ----------

from functools import reduce

import dlt
from pyspark.sql import DataFrame, Window
from pyspark.sql import functions as F

CATALOG = spark.conf.get("lonestar.catalog", "workspace")
BRONZE = f"{CATALOG}.lonestar_bronze"
AS_OF = "2026-12-01"  # the demo's "today"


def bronze(feed: str) -> DataFrame:
    return spark.read.table(f"{BRONZE}.{feed}_raw")


# COMMAND ----------

# MAGIC %md ## Reference tables

# COMMAND ----------


@dlt.table(comment="Silver: one row per line segment (asset registry + vegetation attributes)")
@dlt.expect_or_fail("condition_1_to_5", "condition_score BETWEEN 1 AND 5")
@dlt.expect("customers_positive", "customers > 0")
def segments():
    assets = (
        bronze("assets")
        .withColumn("_rn", F.row_number().over(Window.partitionBy("segment_id").orderBy(F.desc("_ingest_ts"))))
        .filter("_rn = 1")
    )
    veg = bronze("vegetation").groupBy("segment_id").agg(
        F.max_by("canopy_density", "trim_date").cast("double").alias("canopy_density"),
        F.max_by("trim_cycle_years", "trim_date").cast("int").alias("trim_cycle_years"),
        F.max_by("corridor_distance_ft", "trim_date").cast("double").alias("corridor_distance_ft"),
    )
    return assets.join(veg, "segment_id", "left").select(
        "segment_id", "feeder_id", "substation_id", "zone",
        F.col("seq_on_feeder").cast("int"), F.col("lat").cast("double"), F.col("lon").cast("double"),
        "geometry", F.col("install_year").cast("int"), "asset_type",
        F.col("condition_score").cast("int"), F.col("is_overhead").cast("int"), "conductor_type",
        F.col("loading_pct").cast("double"), F.col("customers").cast("int"),
        F.col("n_reclosers").cast("int"), F.col("n_switches").cast("int"), F.col("n_transformers").cast("int"),
        "canopy_density", "trim_cycle_years", "corridor_distance_ft",
    )


@dlt.table(comment="Silver: observed weather and 72h forecasts per zone-day")
@dlt.expect("gust_in_range", "obs_wind_gust_mph BETWEEN 0 AND 150")
def weather_daily():
    return bronze("weather").select(
        "zone", F.to_date("obs_date").alias("obs_date"),
        *[F.col(c).cast("double").alias(c) for c in (
            "obs_wind_gust_mph", "obs_rain_mm", "obs_lightning_density", "obs_soil_saturation", "obs_temp_f",
            "fcst_72h_max_gust_mph", "fcst_72h_rain_mm", "fcst_72h_lightning_density")],
        F.col("storm_id").cast("string"),
    )


@dlt.table(comment="Silver: vegetation trim history")
def trims():
    return bronze("vegetation").select("segment_id", F.to_date("trim_date").alias("trim_date")).distinct()


@dlt.table(comment="Silver: field patrol history")
def patrols():
    return bronze("patrols").select("segment_id", F.to_date("patrol_date").alias("patrol_date"), "result").distinct()


@dlt.table(comment="Silver: named historical storms")
def storm_catalog():
    return bronze("storm_catalog").select("storm_id", "storm_name", F.to_date("start_date").alias("start_date"),
                                           F.to_date("end_date").alias("end_date"))


@dlt.table(comment="Silver: line-sensor registry")
def line_sensors():
    known = dlt.read("segments").select("segment_id")
    return bronze("line_sensors").join(known, "segment_id", "inner").select(
        "sensor_id", "segment_id", F.to_date("install_date").alias("install_date"))


# COMMAND ----------

# MAGIC %md
# MAGIC ## Validated feeds
# MAGIC One spec per feed: how to type it, its natural key, and its rules. Each rule is a pass
# MAGIC condition, a reason code for the quarantine, and the expectation name shown in the pipeline UI.

# COMMAND ----------

CAUSE_MAP = {
    "VEGETATION": "VEGETATION", "VEG": "VEGETATION", "TREE CONTACT": "VEGETATION", "TREE": "VEGETATION",
    "LIGHTNING": "LIGHTNING", "LTNG": "LIGHTNING",
    "EQUIPMENT": "EQUIPMENT", "EQUIP FAILURE": "EQUIPMENT", "EQUIP": "EQUIPMENT",
    "ANIMAL": "ANIMAL", "SQUIRREL": "ANIMAL", "ANIMAL CONTACT": "ANIMAL",
    "VEHICLE": "VEHICLE", "CAR-POLE": "VEHICLE", "MVA": "VEHICLE",
}
cause_map = F.create_map(*[F.lit(x) for kv in CAUSE_MAP.items() for x in kv])
raw_cause = F.coalesce(F.col("cause_raw").cast("string"), F.lit(""))
KNOWN = ("known_segment", "UNKNOWN_SEGMENT", "_known IS NOT NULL")

SPECS = {
    "outages": dict(
        source="oms_outages", key="outage_id", dedupe=["outage_id"],
        typed=lambda df: df.withColumn("start_ts", F.col("start_ts").cast("timestamp"))
                           .withColumn("end_ts", F.col("end_ts").cast("timestamp"))
                           .withColumn("ingested_at", F.col("ingested_at").cast("timestamp")),
        rules=[KNOWN, ("non_negative_duration", "NEGATIVE_DURATION", "end_ts >= start_ts"),
               ("not_future", "FUTURE_TIMESTAMP", f"start_ts < TIMESTAMP'{AS_OF}'")],
        select=lambda df: df.select(
            "outage_id", "segment_id", "start_ts", "end_ts",
            F.round((F.unix_timestamp("end_ts") - F.unix_timestamp("start_ts")) / 60, 1).alias("duration_min"),
            F.col("customers_affected").cast("int"), raw_cause.alias("cause_raw"),
            F.coalesce(F.element_at(cause_map, F.upper(F.trim(raw_cause))), F.lit("UNKNOWN")).alias("cause_code"),
            ((F.unix_timestamp("ingested_at") - F.unix_timestamp("end_ts")) > 3 * 86400).alias("is_late"),
            "ingested_at", "_source_file", "_ingest_ts"),
        comment="Silver: sustained outages from OMS, causes conformed, late arrivals flagged",
    ),
    "scada_events": dict(
        source="scada_events", key="event_id", dedupe=["event_id"],
        typed=lambda df: df.withColumn("event_ts", F.col("event_ts").cast("timestamp")),
        rules=[KNOWN, ("not_future", "FUTURE_TIMESTAMP", f"event_ts < TIMESTAMP'{AS_OF}'")],
        select=lambda df: df.select("event_id", "segment_id", "event_ts", "event_type",
                                    F.col("duration_s").cast("double"), F.col("voltage_pu").cast("double"),
                                    F.col("fault_flag").cast("boolean"), "_source_file", "_ingest_ts"),
        comment="Silver: SCADA momentaries, voltage dips and recloser operations",
    ),
    "line_sensor_events": dict(
        source="line_sensor_events", key="sensor_event_id", dedupe=["sensor_event_id"],
        typed=lambda df: df.withColumn("event_ts", F.col("event_ts").cast("timestamp")),
        rules=[KNOWN, ("not_future", "FUTURE_TIMESTAMP", f"event_ts < TIMESTAMP'{AS_OF}'")],
        select=lambda df: df.select("sensor_event_id", "sensor_id", "segment_id", "event_ts", "event_type",
                                    F.col("magnitude").cast("double"), "_source_file", "_ingest_ts"),
        comment="Silver: line-sensor anomalies (partial discharge, fault current, incipient arc)",
    ),
    "ami_daily": dict(
        source="ami_daily", key="concat(segment_id, '|', read_date)", dedupe=None,
        typed=lambda df: df.withColumn("read_date", F.to_date("read_date")),
        rules=[KNOWN, ("metrics_in_range", "OUT_OF_RANGE_METRIC",
                       "ami_coverage_ratio BETWEEN 0 AND 1 AND blink_count >= 0 AND last_gasp_count >= 0")],
        select=lambda df: df.select("segment_id", "read_date", F.col("last_gasp_count").cast("int"),
                                    F.col("blink_count").cast("int"), F.col("voltage_excursions").cast("int"),
                                    F.col("ami_coverage_ratio").cast("double")),
        comment="Silver: daily smart-meter rollups per segment",
    ),
    "lidar_survey": dict(
        source="lidar_survey", key="concat(segment_id, '|', survey_date)", dedupe=None,
        typed=lambda df: df.withColumn("survey_date", F.to_date("survey_date")),
        rules=[KNOWN, ("clearance_non_negative", "OUT_OF_RANGE_METRIC", "min_clearance_ft >= 0")],
        select=lambda df: df.select("flight_id", "segment_id", "survey_date", F.col("min_clearance_ft").cast("double"),
                                    F.col("spans_encroaching").cast("int")),
        comment="Silver: LiDAR vegetation clearance per overhead segment and flight",
    ),
    "pole_inspections": dict(
        source="pole_inspections", key="concat(segment_id, '|', inspection_date)", dedupe=None,
        typed=lambda df: df.withColumn("inspection_date", F.to_date("inspection_date")),
        rules=[KNOWN, ("strength_0_100", "OUT_OF_RANGE_METRIC", "min_remaining_strength_pct BETWEEN 0 AND 100")],
        select=lambda df: df.select("segment_id", "inspection_date", F.col("poles_inspected").cast("int"),
                                    F.col("poles_rejected").cast("int"),
                                    F.col("min_remaining_strength_pct").cast("double")),
        comment="Silver: pole inspections (remaining strength %)",
    ),
}


def flag(df: DataFrame, dedupe, rules) -> DataFrame:
    """Tag each row with the reason code of the first rule it breaks (NULL = clean)."""
    if dedupe:
        df = df.withColumn("_rn", F.row_number().over(Window.partitionBy(*dedupe).orderBy("_ingest_ts", "_source_file")))
        rules = [("unique_key", "DUPLICATE_NATURAL_KEY", "_rn = 1")] + rules
    reason = F.lit(None).cast("string")
    for _, code, ok in reversed(rules):
        reason = F.when(~F.coalesce(F.expr(ok), F.lit(False)), F.lit(code)).otherwise(reason)
    return df.withColumn("_reason", reason)


def all_rules(spec) -> dict[str, str]:
    rules = ([("unique_key", "", "_rn = 1")] if spec["dedupe"] else []) + spec["rules"]
    return {name: ok for name, _, ok in rules}


def declare(name: str, spec: dict) -> None:
    @dlt.view(name=f"{name}_flagged", comment=f"Typed {spec['source']} rows tagged with the first rule each breaks")
    def flagged():
        known = dlt.read("segments").select("segment_id", F.lit(True).alias("_known"))
        df = spec["typed"](bronze(spec["source"])).join(known, "segment_id", "left")
        return flag(df, spec["dedupe"], spec["rules"])

    @dlt.view(name=f"{name}_validated")
    @dlt.expect_all_or_drop(all_rules(spec))
    def validated():
        return dlt.read(f"{name}_flagged")

    @dlt.table(name=name, comment=spec["comment"])
    def table():
        return spec["select"](dlt.read(f"{name}_validated"))


for _name, _spec in SPECS.items():
    declare(_name, _spec)

# COMMAND ----------

# MAGIC %md ## Quarantine and the data-quality scorecard

# COMMAND ----------


@dlt.table(comment="Silver: rows that failed a data-quality rule, with reason code and raw payload")
def quarantine():
    parts = []
    for name, spec in SPECS.items():
        df = dlt.read(f"{name}_flagged").filter("_reason IS NOT NULL")
        payload = [c for c in df.columns if not c.startswith("_")]
        parts.append(df.select(
            F.lit(spec["source"]).alias("source_table"),
            F.expr(spec["key"]).cast("string").alias("raw_key"),
            F.col("_reason").alias("reason_code"),
            F.current_timestamp().alias("quarantined_at"),
            F.to_json(F.struct(*payload)).alias("raw_payload"),
            F.col("_source_file").alias("source_file"),
        ))
    return reduce(DataFrame.unionByName, parts)


@dlt.table(comment="Silver: pass and quarantine counts per validated feed")
def dq_scorecard():
    parts = [
        dlt.read(f"{name}_flagged").agg(
            F.lit(spec["source"]).alias("source_table"),
            F.lit(f"{CATALOG}.lonestar_silver.{name}").alias("silver_table"),
            F.count("*").alias("rows_in"),
            F.sum(F.col("_reason").isNull().cast("long")).alias("rows_passed"),
            F.sum(F.col("_reason").isNotNull().cast("long")).alias("rows_quarantined"),
        )
        for name, spec in SPECS.items()
    ]
    return reduce(DataFrame.unionByName, parts).withColumn(
        "pass_rate_pct", F.round(100.0 * F.col("rows_passed") / F.col("rows_in"), 3))


# COMMAND ----------

# MAGIC %md ## Asset history as SCD type 2 (AUTO CDC)

# COMMAND ----------


@dlt.view(comment="Asset-registry change events, streamed from Bronze")
def asset_changes_feed():
    return spark.readStream.table(f"{BRONZE}.asset_changes_raw").select(
        "segment_id", "feeder_id", "zone", "asset_type", "conductor_type",
        F.col("condition_score").cast("int"), F.col("loading_pct").cast("double"), F.col("customers").cast("int"),
        "change_type", "change_id", F.col("change_ts").cast("timestamp"),
    )


dlt.create_streaming_table(
    "assets_history",
    comment="Silver: asset registry history (SCD type 2 via AUTO CDC); __START_AT/__END_AT bound each version",
)
_auto_cdc = getattr(dlt, "create_auto_cdc_flow", None) or dlt.apply_changes
_auto_cdc(
    target="assets_history",
    source="asset_changes_feed",
    keys=["segment_id"],
    sequence_by=F.col("change_ts"),
    stored_as_scd_type=2,
)
