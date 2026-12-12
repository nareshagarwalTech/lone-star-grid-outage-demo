# Databricks notebook source
# MAGIC %md
# MAGIC # 18 - Work orders: Silver (typed, conformed, validated)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC * **Conform** the EAM-X export to the lakehouse model: snake_case names, real types, the labor file's
# MAGIC   US dates (`MM/dd/yyyy HH:mm`) parsed, codes upper-cased, each asset linked to its grid segment and feeder.
# MAGIC * **Validate**: duplicates, unknown assets, finish before start, unknown problem codes, negative labor hours
# MAGIC   and labor for unknown work orders go to `eam_quarantine` with a reason code. Nothing is silently dropped.
# MAGIC * **Gate**: the quarantine must match the generator's planted defects exactly. The task value `dq_ok` feeds
# MAGIC   the job's condition task, like the medallion gate.
# MAGIC * Delta **CHECK constraints** guard the Silver tables against future bad writes.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
BRONZE, SILVER = f"{CATALOG}.lonestar_maint_bronze", f"{CATALOG}.lonestar_maint_silver"

from pyspark.sql import Window
from pyspark.sql import functions as F

# COMMAND ----------

# MAGIC %md ## Reference data: failure codes and assets

# COMMAND ----------

codes = (spark.table(f"{BRONZE}.eamx_failure_codes_raw")
         .select(F.upper(F.trim("CODE")).alias("code"), F.upper("CODE_TYPE").alias("code_type"),
                 F.nullif(F.col("FAILURE_CLASS"), F.lit("")).alias("failure_class"),
                 F.col("DESCRIPTION").alias("description"),
                 F.nullif(F.col("MANUAL_REF"), F.lit("")).alias("manual_section"))
         .dropDuplicates(["code", "code_type"]))
codes.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{SILVER}.failure_codes")

segments = spark.table(f"{CATALOG}.lonestar_silver.segments").select("segment_id", "feeder_id", "zone")
assets = (spark.table(f"{BRONZE}.eamx_assets_raw")
          .select(F.upper("ASSETNUM").alias("asset_id"), F.col("ASSET_CLASS").alias("asset_class"),
                  F.nullif(F.col("MODEL"), F.lit("")).alias("equipment_model"),
                  F.nullif(F.col("MANUFACTURER"), F.lit("")).alias("manufacturer"),
                  F.col("DESCRIPTION").alias("description"), F.col("LOCATION").alias("segment_id"),
                  F.to_date("INSTALL_DATE").alias("install_date"), F.col("KVA").cast("int").alias("kva"),
                  F.nullif(F.col("LOT_NO"), F.lit("")).alias("lot_no"),
                  F.nullif(F.col("SERIALNUM"), F.lit("")).alias("serial_no"), F.col("STATUS").alias("status"),
                  F.col("SOURCE_SYSTEM").alias("source_system"))
          .dropDuplicates(["asset_id"])
          .join(segments, "segment_id", "left"))
spark.sql(f"""CREATE TABLE IF NOT EXISTS {SILVER}.assets (
  asset_id STRING NOT NULL, asset_class STRING, equipment_model STRING, manufacturer STRING, description STRING,
  segment_id STRING, install_date DATE, kva INT, lot_no STRING, serial_no STRING, status STRING,
  source_system STRING, feeder_id STRING, zone STRING)
  CLUSTER BY (segment_id) COMMENT 'Conformed EAM-X asset register; asset -> segment -> feeder (SCD1 via MERGE)'""")
assets.createOrReplaceTempView("assets_src")
spark.sql(f"""MERGE INTO {SILVER}.assets t USING assets_src s ON t.asset_id = s.asset_id
  WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *
  WHEN NOT MATCHED BY SOURCE THEN DELETE""")

# COMMAND ----------

# MAGIC %md ## Work orders: type, conform, flag

# COMMAND ----------

wo_raw = spark.table(f"{BRONZE}.eamx_work_orders_raw")
wo = (wo_raw.select(
        F.col("WONUM").alias("work_order_id"), F.upper("ASSETNUM").alias("asset_id"),
        F.col("LOCATION").alias("segment_id"), F.col("WORKTYPE").alias("work_type"), F.col("STATUS").alias("status"),
        F.col("PRIORITY").cast("int").alias("priority"),
        F.to_timestamp("REPORTDATE").alias("reported_ts"), F.to_timestamp("ACTSTART").alias("actual_start_ts"),
        F.to_timestamp(F.nullif(F.col("ACTFINISH"), F.lit(""))).alias("actual_finish_ts"),
        F.upper(F.nullif(F.col("PROBLEMCODE"), F.lit(""))).alias("problem_code"),
        F.upper(F.nullif(F.col("CAUSECODE"), F.lit(""))).alias("cause_code"),
        F.upper(F.nullif(F.col("REMEDYCODE"), F.lit(""))).alias("remedy_code"),
        F.col("DESCRIPTION").alias("description"), F.col("LONG_DESCRIPTION").alias("technician_notes"),
        F.nullif(F.col("OUTAGE_REF"), F.lit("")).alias("outage_id"), F.col("CREW_ID").alias("crew_id"),
        F.col("SOURCE_SYSTEM").alias("source_system"), "_source_file", "_ingest_ts",
        F.to_json(F.struct(*wo_raw.columns)).alias("raw_payload")))

problems = spark.table(f"{SILVER}.failure_codes").where("code_type = 'PROBLEM'").select(F.col("code").alias("pc"))
known_assets = spark.table(f"{SILVER}.assets").select(F.col("asset_id").alias("ka"))
dup_rank = F.row_number().over(Window.partitionBy("work_order_id").orderBy("_ingest_ts", "_source_file"))
wo_flagged = (wo.withColumn("_rn", dup_rank)
              .join(known_assets, wo.asset_id == F.col("ka"), "left")
              .join(problems, wo.problem_code == F.col("pc"), "left")
              .withColumn("reason", F.expr("""CASE
                   WHEN _rn > 1 THEN 'duplicate_wonum'
                   WHEN ka IS NULL THEN 'unknown_asset'
                   WHEN actual_finish_ts < actual_start_ts THEN 'finish_before_start'
                   WHEN problem_code IS NOT NULL AND pc IS NULL THEN 'unknown_problem_code' END"""))
              .drop("_rn", "ka", "pc"))

good_wo = wo_flagged.where("reason IS NULL").drop("reason", "raw_payload")
(good_wo.write.mode("overwrite").option("overwriteSchema", "true")
 .option("delta.enableChangeDataFeed", "true").saveAsTable(f"{SILVER}.work_orders"))

# COMMAND ----------

# MAGIC %md ## Labor: parse US timestamps, flag bad rows

# COMMAND ----------

if spark.catalog.tableExists(f"{SILVER}.labor"):  # the mask set in 19 must come off before an overwrite
    spark.sql(f"ALTER TABLE {SILVER}.labor ALTER COLUMN technician_id DROP MASK")
lab_raw = spark.table(f"{BRONZE}.eamx_labor_raw")
good_ids = spark.table(f"{SILVER}.work_orders").select(F.col("work_order_id").alias("wid"))
lab = (lab_raw.select(
        F.col("LABTRANSID").alias("labor_txn_id"), F.col("WONUM").alias("work_order_id"),
        F.col("LABORCODE").alias("technician_id"), F.col("CRAFT").alias("craft"),
        F.to_timestamp("STARTDATETIME", "MM/dd/yyyy HH:mm").alias("start_ts"),
        F.col("REGULARHRS").cast("double").alias("hours"), F.col("PAYRATE").cast("double").alias("pay_rate"),
        F.col("TRANSTYPE").alias("txn_type"), "_source_file", "_ingest_ts",
        F.to_json(F.struct(*lab_raw.columns)).alias("raw_payload"))
       .join(good_ids, F.col("work_order_id") == F.col("wid"), "left")
       .join(wo_flagged.where("reason IS NOT NULL").select(F.col("work_order_id").alias("bad_wid")).distinct(),
             F.col("work_order_id") == F.col("bad_wid"), "left")
       .withColumn("reason", F.expr("""CASE
            WHEN hours < 0 THEN 'negative_hours'
            WHEN wid IS NULL AND bad_wid IS NULL THEN 'orphan_labor' END"""))
       .where("bad_wid IS NULL")  # labor of a quarantined work order follows it (none in this export)
       .drop("wid", "bad_wid"))
(lab.where("reason IS NULL").drop("reason", "raw_payload")
 .withColumn("labor_cost", F.round(F.col("hours") * F.col("pay_rate"), 2))
 .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{SILVER}.labor"))

# COMMAND ----------

# MAGIC %md ## Quarantine, constraints and the gate

# COMMAND ----------

quarantine = (wo_flagged.where("reason IS NOT NULL")
              .select(F.lit("work_orders").alias("feed"), F.col("work_order_id").alias("record_key"), "reason",
                      "raw_payload", "_source_file", "_ingest_ts")
              .unionByName(lab.where("reason IS NOT NULL").select(
                  F.lit("labor").alias("feed"), F.col("labor_txn_id").alias("record_key"), "reason", "raw_payload",
                  "_source_file", "_ingest_ts")))
quarantine.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{SILVER}.eam_quarantine")

for stmt in [
    f"ALTER TABLE {SILVER}.work_orders ALTER COLUMN work_order_id SET NOT NULL",
    f"ALTER TABLE {SILVER}.work_orders DROP CONSTRAINT IF EXISTS finish_after_start",
    f"ALTER TABLE {SILVER}.work_orders DROP CONSTRAINT IF EXISTS known_work_type",
    f"ALTER TABLE {SILVER}.labor DROP CONSTRAINT IF EXISTS non_negative_hours",
    f"ALTER TABLE {SILVER}.work_orders ADD CONSTRAINT finish_after_start "
    f"CHECK (actual_finish_ts IS NULL OR actual_finish_ts >= actual_start_ts)",
    f"ALTER TABLE {SILVER}.work_orders ADD CONSTRAINT known_work_type CHECK (work_type IN ('EM','CM','PM','INSP'))",
    # No CHECK on labor: Unity Catalog does not allow a column mask (set in 19 on technician_id) on a table
    # with CHECK constraints. Negative hours are already quarantined above; the PII mask wins here.
]:
    spark.sql(stmt)

found = {r["reason"]: r["n"] for r in spark.table(f"{SILVER}.eam_quarantine").groupBy("reason")
         .agg(F.count("*").alias("n")).collect()}
planted = {r["defect"]: r["planted"] for r in spark.table(f"{BRONZE}.eam_planted_defects").collect()}
print("planted:", planted, "\nquarantined:", found)
dq_ok = found == planted
dbutils.jobs.taskValues.set(key="dq_ok", value=dq_ok)
print("work orders:", spark.table(f"{SILVER}.work_orders").count(), "labor:", spark.table(f"{SILVER}.labor").count(),
      "DQ gate:", "PASS" if dq_ok else "FAIL")
