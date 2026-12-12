# Databricks notebook source
# MAGIC %md
# MAGIC # 19 - Work orders: Gold (unified work-order history) and governance
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC * `work_order_history`: one row per work order with the asset, equipment model, segment, feeder, zone,
# MAGIC   decoded problem / cause / remedy, the manual section for the problem code, labor hours and cost, time on
# MAGIC   site, the linked outage and a **repeat-failure** flag (same asset and problem within 180 days).
# MAGIC * `asset_reliability`: per asset, failures, mean time between failures, last problem, labor spent, and the
# MAGIC   segment's latest calibrated 72h outage risk from the outage model (`lonestar_gold.segment_risk_latest`).
# MAGIC * **Unity Catalog governance**: table and column comments, tags (domain, source system, PII on technician
# MAGIC   ids), a column mask on the technician id for non-supervisors, and lineage captured automatically.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
SILVER, GOLD = f"{CATALOG}.lonestar_maint_silver", f"{CATALOG}.lonestar_maint_gold"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE {GOLD}.work_order_history
CLUSTER BY (asset_id, reported_ts)
COMMENT 'Unified work-order history from EAM-X, tied to grid assets, segments, feeders and outages (synthetic)'
AS
WITH lab AS (
  SELECT work_order_id, round(sum(hours), 2) AS labor_hours, round(sum(labor_cost), 2) AS labor_cost,
         count(*) AS labor_lines, concat_ws(',', sort_array(collect_set(craft))) AS crafts
  FROM {SILVER}.labor GROUP BY work_order_id),
base AS (
  SELECT w.work_order_id, w.work_type, w.status, w.priority, w.reported_ts, w.actual_start_ts, w.actual_finish_ts,
         round((unix_timestamp(w.actual_finish_ts) - unix_timestamp(w.actual_start_ts)) / 3600, 2) AS hours_on_site,
         round((unix_timestamp(w.actual_start_ts) - unix_timestamp(w.reported_ts)) / 3600, 2) AS hours_to_start,
         w.asset_id, a.asset_class, a.equipment_model, a.lot_no, a.kva, a.install_date,
         a.segment_id, a.feeder_id, a.zone,
         w.problem_code, p.description AS problem, p.manual_section,
         w.cause_code, c.description AS cause, w.remedy_code, r.description AS remedy,
         w.description, w.technician_notes, w.outage_id, w.crew_id,
         coalesce(l.labor_hours, 0) AS labor_hours, coalesce(l.labor_cost, 0) AS labor_cost,
         coalesce(l.labor_lines, 0) AS labor_lines, l.crafts, w.source_system
  FROM {SILVER}.work_orders w
  JOIN {SILVER}.assets a USING (asset_id)
  LEFT JOIN {SILVER}.failure_codes p ON p.code = w.problem_code AND p.code_type = 'PROBLEM'
  LEFT JOIN {SILVER}.failure_codes c ON c.code = w.cause_code AND c.code_type = 'CAUSE'
  LEFT JOIN {SILVER}.failure_codes r ON r.code = w.remedy_code AND r.code_type = 'REMEDY'
  LEFT JOIN lab l USING (work_order_id))
SELECT *,
  problem_code IS NOT NULL AND
  lag(reported_ts) OVER (PARTITION BY asset_id, problem_code ORDER BY reported_ts) >= reported_ts - INTERVAL 180 DAYS
    AS is_repeat_failure
FROM base""")

spark.sql(f"""
CREATE OR REPLACE TABLE {GOLD}.asset_reliability
COMMENT 'Per-asset failures, MTBF, labor and the segment 72h outage risk (synthetic)'
AS
WITH f AS (
  SELECT asset_id, reported_ts, problem_code,
         datediff(reported_ts, lag(reported_ts) OVER (PARTITION BY asset_id ORDER BY reported_ts)) AS gap_days
  FROM {GOLD}.work_order_history WHERE work_type IN ('EM', 'CM') AND problem_code IS NOT NULL),
agg AS (
  SELECT asset_id, count(*) AS failures, round(avg(gap_days), 1) AS mtbf_days, max(reported_ts) AS last_failure_ts,
         max_by(problem_code, reported_ts) AS last_problem_code,
         mode(problem_code) AS most_common_problem
  FROM f GROUP BY asset_id),
lab AS (SELECT asset_id, sum(labor_hours) AS labor_hours, sum(labor_cost) AS labor_cost,
               count(*) AS work_orders, sum(CAST(is_repeat_failure AS INT)) AS repeat_failures
        FROM {GOLD}.work_order_history GROUP BY asset_id)
SELECT a.asset_id, a.asset_class, a.equipment_model, a.lot_no, a.segment_id, a.feeder_id, a.zone,
       coalesce(agg.failures, 0) AS failures, agg.mtbf_days, agg.last_failure_ts, agg.last_problem_code,
       agg.most_common_problem, coalesce(lab.work_orders, 0) AS work_orders,
       coalesce(lab.repeat_failures, 0) AS repeat_failures,
       round(coalesce(lab.labor_hours, 0), 1) AS labor_hours, round(coalesce(lab.labor_cost, 0), 0) AS labor_cost,
       r.risk_probability AS segment_risk_72h, r.risk_tier AS segment_risk_tier
FROM {SILVER}.assets a
LEFT JOIN agg USING (asset_id) LEFT JOIN lab USING (asset_id)
LEFT JOIN {CATALOG}.lonestar_gold.segment_risk_latest r ON r.segment_id = a.segment_id""")

display(spark.sql(f"""SELECT equipment_model, problem_code, count(*) AS work_orders,
  sum(CAST(is_repeat_failure AS INT)) AS repeats, round(avg(labor_hours), 1) AS avg_hours
  FROM {GOLD}.work_order_history WHERE problem_code IS NOT NULL GROUP BY ALL ORDER BY work_orders DESC LIMIT 15"""))

# COMMAND ----------

# MAGIC %md ## Governance: comments, tags, PII mask

# COMMAND ----------

cols = {
    "work_order_id": "EAM-X work order number (WONUM)",
    "work_type": "EM emergency, CM corrective, PM preventive, INSP inspection",
    "manual_section": "Equipment manual section for this problem code, e.g. MRA-R27 4.4",
    "is_repeat_failure": "Same asset and problem code within the previous 180 days",
    "outage_id": "Linked outage in lonestar_silver.outages for emergency work",
    "technician_notes": "Free-text notes written by the field technician",
}
for c, txt in cols.items():
    spark.sql(f"ALTER TABLE {GOLD}.work_order_history ALTER COLUMN {c} COMMENT '{txt}'")
for t in ("work_order_history", "asset_reliability"):
    spark.sql(f"ALTER TABLE {GOLD}.{t} SET TAGS ('domain' = 'maintenance', 'source_system' = 'EAM-X', "
              f"'layer' = 'gold', 'data' = 'synthetic', 'certified' = 'true')")
for t in ("assets", "work_orders", "labor", "failure_codes"):
    spark.sql(f"ALTER TABLE {SILVER}.{t} SET TAGS ('domain' = 'maintenance', 'source_system' = 'EAM-X', "
              f"'layer' = 'silver', 'data' = 'synthetic')")
spark.sql(f"ALTER TABLE {SILVER}.labor ALTER COLUMN technician_id SET TAGS ('pii' = 'employee_id')")

# Technician ids are employee identifiers: only maintenance supervisors see them in the clear.
spark.sql(f"""CREATE OR REPLACE FUNCTION {SILVER}.mask_employee_id(v STRING) RETURNS STRING
  COMMENT 'Shows employee ids only to the maintenance_supervisors group'
  RETURN CASE WHEN is_account_group_member('maintenance_supervisors') THEN v ELSE concat('L-', '***') END""")
spark.sql(f"ALTER TABLE {SILVER}.labor ALTER COLUMN technician_id SET MASK {SILVER}.mask_employee_id")
display(spark.sql(f"SELECT technician_id, craft, hours FROM {SILVER}.labor LIMIT 3"))
