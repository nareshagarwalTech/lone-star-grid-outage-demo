# Databricks notebook source
# MAGIC %md
# MAGIC # 10 - Backfill one month (run by a for-each task)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The `ops_demos` job fans this notebook out over a list of months with a **for-each task**, a few in
# MAGIC parallel. Each run recomputes one month of the zone-month snapshot and swaps it in with
# MAGIC `INSERT INTO ... REPLACE WHERE`, so a backfill is **idempotent**: rerunning a month replaces that month
# MAGIC and never double counts. Totals are checked before and after.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("month", "2026-11")
CATALOG = dbutils.widgets.get("catalog")
MONTH = dbutils.widgets.get("month")  # yyyy-MM
G = f"{CATALOG}.lonestar_gold"
month_key = int(MONTH.replace("-", "") + "01")


def month_total():
    return spark.sql(f"SELECT count(*) AS rows, sum(customer_minutes) AS cm FROM {G}.fact_zone_month "
                     f"WHERE month_key = {month_key}").first()

# COMMAND ----------

before = month_total()
spark.sql(f"""
INSERT INTO {G}.fact_zone_month REPLACE WHERE month_key = {month_key}
SELECT z.zone_key, {month_key} AS month_key, z.customers_served,
       count(f.outage_id) AS outages, coalesce(sum(f.customers_affected), 0) AS customers_interrupted,
       coalesce(sum(f.customer_minutes), 0) AS customer_minutes
FROM {G}.dim_zone z
LEFT JOIN {G}.fact_outage f ON f.zone_key = z.zone_key AND date_format(f.outage_date, 'yyyy-MM') = '{MONTH}'
GROUP BY ALL""")
after = month_total()
print(f"{MONTH}: before {before.rows} rows / {before.cm} customer-minutes, after {after.rows} / {after.cm}")
assert after.rows == spark.table(f"{G}.dim_zone").count(), "one row per zone expected"
assert before.rows == 0 or abs((before.cm or 0) - (after.cm or 0)) < 1e-6, "backfill changed a settled month"
dbutils.jobs.taskValues.set(key="customer_minutes", value=float(after.cm or 0))
