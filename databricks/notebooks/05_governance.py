# Databricks notebook source
# MAGIC %md
# MAGIC # 05 · Governance: tags, PII masks, row filters, cost
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC * A restricted schema holds a **synthetic** customer-account table (names, 555-01xx phone
# MAGIC   numbers and street names are generated; none are real).
# MAGIC * Unity Catalog **column masks** hide name and phone unless you're in `lonestar_pii_readers`.
# MAGIC * A **row filter** shows the east storm desk only its three zones unless you're in `lonestar_all_zones`.
# MAGIC   Both rules travel with the table: SQL, notebooks, dashboards and Genie all see the same result.
# MAGIC * **Tags** mark the domain, data class and PII columns, so they can be searched and governed.
# MAGIC * Two views over **system tables** show what each pipeline run cost and the daily credit burn.
# MAGIC
# MAGIC Lineage needs no code: open any Gold table in Catalog Explorer → *Lineage* to trace it back
# MAGIC to the landing files.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("job_id", "")
dbutils.widgets.text("pipeline_id", "")
CATALOG = dbutils.widgets.get("catalog")
JOB_ID = dbutils.widgets.get("job_id")
PIPELINE_ID = dbutils.widgets.get("pipeline_id")
R, S, G = (f"{CATALOG}.lonestar_{s}" for s in ("restricted", "silver", "gold"))

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {R} COMMENT 'Restricted: customer PII (synthetic). Masked and row-filtered.'")

# COMMAND ----------

# MAGIC %md ## Synthetic customer accounts, including critical sites

# COMMAND ----------

spark.sql(f"DROP TABLE IF EXISTS {R}.customer_accounts")
spark.sql(f"""
CREATE TABLE {R}.customer_accounts
COMMENT 'Synthetic customer accounts per segment, incl. critical sites (hospitals, water, medical baseline)'
AS
WITH s AS (SELECT segment_id, feeder_id, zone, least(customers, 25) AS n FROM {S}.segments),
a AS (SELECT s.*, i FROM s LATERAL VIEW explode(sequence(1, n)) e AS i),
names AS (
  SELECT array('Avery','Jordan','Riley','Morgan','Casey','Quinn','Harper','Rowan','Emerson','Sage',
               'Dakota','Reese','Parker','Skyler','Finley','Hayden') AS first,
         array('Calloway','Brightwater','Fairbanks','Holloway','Ridgeway','Stonebrook','Westfall',
               'Ashford','Kingsley','Marlowe','Pembrook','Thornton') AS last,
         array('Mesquite Trail','Bluebonnet Ln','Cypress Bend','Live Oak Dr','Prairie View Rd',
               'Pecan Grove','Magnolia Way','Sabine St') AS street,
         array('HOSPITAL','DIALYSIS_CENTER','WATER_TREATMENT','LIFT_STATION','MEDICAL_BASELINE') AS critical
)
SELECT
  concat('ACCT-', substr(segment_id, 5), '-', lpad(CAST(i AS STRING), 3, '0')) AS account_id,
  segment_id, feeder_id, zone,
  concat(element_at(first, pmod(hash(segment_id, i), 16) + 1), ' ',
         element_at(last, pmod(hash(i, segment_id), 12) + 1)) AS customer_name,
  concat('(713) 555-01', lpad(CAST(pmod(hash(segment_id, i, 7), 100) AS STRING), 2, '0')) AS phone,
  concat(CAST(100 + pmod(hash(segment_id, i, 3), 9800) AS STRING), ' ',
         element_at(street, pmod(hash(segment_id, i, 5), 8) + 1)) AS service_address,
  CASE WHEN pmod(hash(segment_id, i, 11), 100) < 2
       THEN element_at(critical, pmod(hash(segment_id, i, 13), 5) + 1) END AS critical_site_type
FROM a CROSS JOIN names
""")
display(spark.sql(f"SELECT count(*) accounts, count(critical_site_type) critical_sites FROM {R}.customer_accounts"))

# COMMAND ----------

# MAGIC %md ## Column masks and a row filter (Unity Catalog functions)

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE FUNCTION {R}.mask_pii(v STRING) RETURNS STRING
COMMENT 'Shows PII only to lonestar_pii_readers; everyone else sees the last 4 characters'
RETURN CASE WHEN is_account_group_member('lonestar_pii_readers') THEN v
            ELSE concat(repeat('*', greatest(length(v) - 4, 0)), right(v, 4)) END
""")
spark.sql(f"""
CREATE OR REPLACE FUNCTION {R}.east_desk_filter(zone STRING) RETURNS BOOLEAN
COMMENT 'East storm desk sees its 3 zones; lonestar_all_zones sees everything'
RETURN is_account_group_member('lonestar_all_zones') OR zone IN ('Bayou North', 'Gulf Coast East', 'Clear Lake')
""")
for col in ("customer_name", "phone"):
    spark.sql(f"ALTER TABLE {R}.customer_accounts ALTER COLUMN {col} SET MASK {R}.mask_pii")
spark.sql(f"ALTER TABLE {R}.customer_accounts SET ROW FILTER {R}.east_desk_filter ON (zone)")

display(spark.sql(f"SELECT zone, count(*) AS visible_accounts FROM {R}.customer_accounts GROUP BY zone ORDER BY zone"))
display(spark.sql(f"SELECT account_id, zone, customer_name, phone, critical_site_type FROM {R}.customer_accounts "
                  f"WHERE critical_site_type IS NOT NULL LIMIT 5"))

# COMMAND ----------

# MAGIC %md ## Tags

# COMMAND ----------

spark.sql(f"ALTER SCHEMA {R} SET TAGS ('domain' = 'reliability', 'data_class' = 'restricted', 'data_origin' = 'synthetic')")
for col, kind in (("customer_name", "name"), ("phone", "phone"), ("service_address", "address")):
    spark.sql(f"ALTER TABLE {R}.customer_accounts ALTER COLUMN {col} SET TAGS ('pii' = '{kind}')")
spark.sql(f"ALTER TABLE {R}.customer_accounts SET TAGS ('domain' = 'reliability', 'contains_pii' = 'true')")
for t in ("segment_day_features", "training_set", "segment_risk_latest", "kpi_reliability_monthly",
          "kpi_outage_cause", "kpi_storm_impact"):
    if spark.catalog.tableExists(f"{G}.{t}"):
        spark.sql(f"ALTER TABLE {G}.{t} SET TAGS ('domain' = 'reliability', 'layer' = 'gold', 'data_origin' = 'synthetic')")

display(spark.sql(f"""SELECT schema_name, table_name, column_name, tag_name, tag_value
                      FROM {CATALOG}.information_schema.column_tags WHERE schema_name = 'lonestar_restricted'"""))

# COMMAND ----------

# MAGIC %md ## Cost from system tables

# COMMAND ----------

filt = " OR ".join(
    [f"u.usage_metadata.job_id = '{JOB_ID}'"] * bool(JOB_ID)
    + [f"u.usage_metadata.dlt_pipeline_id = '{PIPELINE_ID}'"] * bool(PIPELINE_ID)
) or "false"
price_join = """LEFT JOIN system.billing.list_prices p
  ON u.sku_name = p.sku_name AND u.cloud = p.cloud
 AND u.usage_start_time >= p.price_start_time
 AND (p.price_end_time IS NULL OR u.usage_start_time < p.price_end_time)"""

spark.sql(f"""
CREATE OR REPLACE VIEW {G}.v_pipeline_cost_by_run
COMMENT 'Gold: DBUs and list-price cost of each job run / pipeline update of this demo (system.billing)'
AS SELECT
  coalesce(u.usage_metadata.job_run_id, u.usage_metadata.dlt_update_id) AS run_or_update_id,
  CASE WHEN u.usage_metadata.dlt_pipeline_id IS NOT NULL THEN 'silver pipeline' ELSE 'job task' END AS kind,
  min(u.usage_start_time) AS started, round(sum(u.usage_quantity), 3) AS dbus,
  round(sum(u.usage_quantity * p.pricing.effective_list.default), 2) AS list_cost_usd
FROM system.billing.usage u {price_join}
WHERE {filt}
GROUP BY ALL
""")
spark.sql(f"""
CREATE OR REPLACE VIEW {G}.v_workspace_cost_daily
COMMENT 'Gold: daily DBUs and list-price cost by product for the whole workspace (trial credit burn)'
AS SELECT u.usage_date, u.billing_origin_product AS product, round(sum(u.usage_quantity), 3) AS dbus,
  round(sum(u.usage_quantity * p.pricing.effective_list.default), 2) AS list_cost_usd
FROM system.billing.usage u {price_join}
GROUP BY ALL
""")
display(spark.sql(f"SELECT * FROM {G}.v_workspace_cost_daily ORDER BY usage_date DESC, list_cost_usd DESC LIMIT 20"))
