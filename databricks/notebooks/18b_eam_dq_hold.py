# Databricks notebook source
# MAGIC %md
# MAGIC # 18b - Work-order DQ hold (the "false" branch of the gate)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC Runs only when the work-order quarantine does not match the planted defects. Gold is not published and
# MAGIC this task fails loudly so the on-call person is alerted.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
rows = spark.sql(f"SELECT reason, count(*) n FROM {CATALOG}.lonestar_maint_silver.eam_quarantine GROUP BY 1").collect()
raise RuntimeError(f"Work-order DQ hold: Gold not published. Quarantine by reason: {[r.asDict() for r in rows]}")
