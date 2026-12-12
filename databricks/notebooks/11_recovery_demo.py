# Databricks notebook source
# MAGIC %md
# MAGIC # 11 - Recovery: time travel, RESTORE and shallow CLONE
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC 1. **Shallow CLONE** `fact_outage` into a `lonestar_dev` schema: a dev copy in seconds, no data copied.
# MAGIC 2. Simulate a **bad load** on the clone (durations multiplied by 60, as if a feed switched to seconds).
# MAGIC 3. **Time travel**: compare SAIDI-style totals at the version before the bad load and now.
# MAGIC 4. **RESTORE** the table to that version and prove the totals match again.
# MAGIC
# MAGIC Everything happens on the dev clone, so the Gold tables the dashboard reads are never touched.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
G, DEV = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_dev"
spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DEV} COMMENT 'Dev sandbox: clones of Gold for safe experiments (synthetic)'")
spark.sql(f"CREATE OR REPLACE TABLE {DEV}.fact_outage SHALLOW CLONE {G}.fact_outage")


def totals(version=None):
    t = f"{DEV}.fact_outage" + (f" VERSION AS OF {version}" if version is not None else "")
    return spark.sql(f"SELECT count(*) AS outages, round(sum(customer_minutes)) AS cm FROM {t}").first()


good_version = spark.sql(f"DESCRIBE HISTORY {DEV}.fact_outage LIMIT 1").first()["version"]
good = totals()
print("after clone:", good)

# COMMAND ----------

# The bad load: one zone's durations arrive in seconds instead of minutes.
spark.sql(f"""UPDATE {DEV}.fact_outage
              SET duration_min = duration_min * 60, customer_minutes = customer_minutes * 60
              WHERE zone_key = 1""")
bad = totals()
print("after bad load:", bad, "| time travel to version", good_version, "->", totals(good_version))
assert bad.cm > good.cm

# COMMAND ----------

display(spark.sql(f"DESCRIBE HISTORY {DEV}.fact_outage").select("version", "timestamp", "operation",
                                                                 "operationMetrics"))
spark.sql(f"RESTORE TABLE {DEV}.fact_outage TO VERSION AS OF {good_version}")
restored = totals()
print("after RESTORE:", restored)
assert restored.cm == good.cm and restored.outages == good.outages, "RESTORE did not bring the data back"
print("Recovered: the bad load is undone without reloading anything.")
