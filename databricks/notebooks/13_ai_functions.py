# Databricks notebook source
# MAGIC %md
# MAGIC # 13 - AI Functions in SQL
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC LLMs called from plain SQL, batched by Databricks, governed by Unity Catalog and billed per token:
# MAGIC
# MAGIC 1. **`ai_classify`** maps the messy free-text cause codes from the OMS (`tree`, `Veg`, `LTNG`...) to the
# MAGIC    conformed list, and we score it against the rule-based mapping in Silver.
# MAGIC 2. **`ai_query`** writes a two-sentence impact summary for every named storm from the star schema.
# MAGIC 3. **`ai_forecast`** projects daily outages per zone through December (time-series forecasting in SQL).

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
S, G = f"{CATALOG}.lonestar_silver", f"{CATALOG}.lonestar_gold"
LLM = "databricks-meta-llama-3-3-70b-instruct"

# COMMAND ----------

# MAGIC %md ## 1. ai_classify on raw cause text

# COMMAND ----------

spark.sql(f"""CREATE OR REPLACE TABLE {G}.cause_text_ai_check
COMMENT 'AI classification of raw OMS cause text vs the rule-based conformed cause (synthetic)' AS
WITH raw AS (SELECT cause_raw, first(cause_code) AS rule_cause, count(*) AS outages
             FROM {S}.outages WHERE cause_raw IS NOT NULL GROUP BY cause_raw)
SELECT cause_raw, rule_cause, outages,
       ai_classify(concat('Power outage cause code entered by a field crew: ', cause_raw),
                   ARRAY('VEGETATION', 'LIGHTNING', 'EQUIPMENT', 'ANIMAL', 'VEHICLE', 'UNKNOWN')) AS ai_cause
FROM raw""")
chk = spark.table(f"{G}.cause_text_ai_check")
display(chk.orderBy("outages", ascending=False))
agree = chk.selectExpr("sum(CASE WHEN ai_cause = rule_cause THEN outages ELSE 0 END) / sum(outages)").first()[0]
print(f"AI agrees with the rule-based mapping on {agree:.1%} of outages")

# COMMAND ----------

# MAGIC %md ## 2. ai_query: a storm impact summary per storm

# COMMAND ----------

spark.sql(f"""CREATE OR REPLACE TABLE {G}.storm_summaries_ai
COMMENT 'LLM-written storm impact summaries from the star schema (synthetic, advisory)' AS
WITH s AS (
  SELECT st.storm_name, st.start_date, st.end_date, count(*) AS outages, sum(f.customers_affected) AS customers,
         round(sum(f.customer_minutes) / 60) AS customer_hours,
         array_join(slice(array_sort(collect_set(c.cause_code)), 1, 3), ', ') AS causes,
         max_by(z.zone_name, f.customer_minutes) AS worst_zone
  FROM {G}.fact_outage f
  JOIN {G}.dim_storm st USING (storm_key) JOIN {G}.dim_cause c USING (cause_key) JOIN {G}.dim_zone z USING (zone_key)
  WHERE st.storm_key > 0 GROUP BY ALL)
SELECT *, ai_query('{LLM}',
  concat('You write for a fictional electric utility called Lone Star Grid (synthetic data). In two plain sentences, ',
         'summarise the impact of storm ', storm_name, ' (', start_date, ' to ', end_date, '): ', outages,
         ' outages, ', customers, ' customers interrupted, ', customer_hours, ' customer-hours, main causes ', causes,
         ', worst zone ', worst_zone, '. No recommendations.'),
  modelParameters => named_struct('max_tokens', 120)) AS ai_summary
FROM s""")
display(spark.table(f"{G}.storm_summaries_ai").select("storm_name", "outages", "customers", "ai_summary"))

# COMMAND ----------

# MAGIC %md ## 3. ai_forecast
# MAGIC `ai_forecast` runs on the SQL warehouse, so it lives in `databricks/sql/streaming_table_and_mv.sql`
# MAGIC (the task before this one) and writes `lonestar_gold.outage_forecast_ai`.

# COMMAND ----------

display(spark.table(f"{G}.outage_forecast_ai").orderBy("zone_name", "ds").limit(40))
