# Databricks notebook source
# MAGIC %md
# MAGIC # 03a - Data-quality check (feeds an if/else gate in the job)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The generator plants a known set of defects. This task compares the Silver quarantine with that answer
# MAGIC key and publishes `dq_ok` as a task value. The job's **condition task** reads it: `true` builds Gold,
# MAGIC `false` routes to `dq_hold`, which stops publishing and says why. Nothing downstream runs on bad data.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
S = f"{CATALOG}.lonestar_silver"

# COMMAND ----------

expected = {
    ("oms_outages", "DUPLICATE_NATURAL_KEY"): 25, ("oms_outages", "UNKNOWN_SEGMENT"): 15,
    ("oms_outages", "NEGATIVE_DURATION"): 10, ("oms_outages", "FUTURE_TIMESTAMP"): 10,
    ("scada_events", "UNKNOWN_SEGMENT"): 8, ("ami_daily", "OUT_OF_RANGE_METRIC"): 12,
    ("lidar_survey", "OUT_OF_RANGE_METRIC"): 6, ("line_sensor_events", "DUPLICATE_NATURAL_KEY"): 7,
    ("pole_inspections", "OUT_OF_RANGE_METRIC"): 4,
}
q = spark.table(f"{S}.quarantine").groupBy("source_table", "reason_code").count()
got = {(r.source_table, r.reason_code): r["count"] for r in q.collect()}
mismatch = {k: (v, got.get(k, 0)) for k, v in expected.items() if got.get(k, 0) != v}
extra = {k: v for k, v in got.items() if k not in expected}
print(f"quarantined {sum(got.values())} rows; mismatches: {mismatch or 'none'}; unexpected: {extra or 'none'}")
dq_ok = not mismatch and not extra
dbutils.jobs.taskValues.set(key="dq_ok", value="true" if dq_ok else "false")
dbutils.jobs.taskValues.set(key="quarantined", value=sum(got.values()))
dbutils.jobs.taskValues.set(key="dq_detail", value=str({"mismatch": mismatch, "unexpected": extra})[:900])
display(spark.table(f"{S}.dq_scorecard"))

# COMMAND ----------

