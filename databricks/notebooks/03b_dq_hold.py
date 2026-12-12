# Databricks notebook source
# MAGIC %md
# MAGIC # 03b - DQ hold (the "false" branch of the gate)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC Runs only when `dq_check` finds the quarantine does not match the expected defects. Gold, the model
# MAGIC and the star schema are skipped, and this task fails loudly so the on-call person is alerted.

# COMMAND ----------

detail = dbutils.jobs.taskValues.get(taskKey="dq_check", key="dq_detail", default="n/a", debugValue="n/a")
quarantined = dbutils.jobs.taskValues.get(taskKey="dq_check", key="quarantined", default=-1, debugValue=-1)
raise RuntimeError(f"DQ hold: Gold not published. Quarantined {quarantined} rows; differences from the "
                   f"expected defects: {detail}")
