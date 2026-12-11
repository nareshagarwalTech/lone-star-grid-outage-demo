# Databricks notebook source
# MAGIC %md
# MAGIC # 03 · Gold: features per segment-day, training set, KPIs
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC * `gold.segment_day_features`: 26 **point-in-time** features for every segment on every day.
# MAGIC   Every history window ends the day **before** `as_of_date` (`... AND 1 PRECEDING`), so a feature
# MAGIC   never sees the outage it is trying to predict. Weather uses only the 72-hour **forecast** issued
# MAGIC   that day, never the observed weather.
# MAGIC * Label `label_72h`: did the segment have a sustained outage in `[as_of_date, as_of_date + 3 days)`?
# MAGIC * `gold.training_set`: 3-day cadence + every storm window + all positives, quiet days sampled at 15%
# MAGIC   (with `sample_weight`), about 45k rows.
# MAGIC * `gold.kpi_*`: SAIFI / SAIDI / CAIDI by zone and month, outage causes, storm impact.
# MAGIC * `segment_day_features` uses **liquid clustering** on `(as_of_date, zone)` instead of partitions.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
S, G = f"{CATALOG}.lonestar_silver", f"{CATALOG}.lonestar_gold"
START, LAST_DAY, LAST_LABEL_DAY = "2024-12-01", "2026-11-30", "2026-11-27"


def ctas(name: str, comment: str, sql: str, cluster_by: str = "") -> None:
    cluster = f"CLUSTER BY ({cluster_by})" if cluster_by else ""
    spark.sql(f"CREATE OR REPLACE TABLE {G}.{name} {cluster} COMMENT '{comment}' AS {sql}")
    print(f"{G}.{name}: {spark.table(f'{G}.{name}').count():,} rows")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gate: Silver caught every planted defect
# MAGIC The generator plants a known set of defects. Gold is built only if the Silver pipeline's
# MAGIC quarantine matches that answer key exactly.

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
assert not mismatch and not extra, "Silver DQ did not match the planted-defect manifest"
display(spark.table(f"{S}.dq_scorecard"))

# COMMAND ----------

# MAGIC %md ## Point-in-time features per segment-day

# COMMAND ----------

ctas("segment_day_features", "Gold: point-in-time features + 72h outage label per segment-day", f"""
WITH days AS (
  SELECT d AS as_of_date, datediff(d, DATE'{START}') AS day_num
  FROM (SELECT explode(sequence(DATE'{START}', DATE'{LAST_DAY}')) AS d)
),
grid AS (SELECT s.*, d.as_of_date, d.day_num FROM {S}.segments s CROSS JOIN days d),
mom AS (SELECT segment_id, to_date(event_ts) AS dt, count(*) AS n FROM {S}.scada_events
        WHERE event_type = 'MOMENTARY' GROUP BY 1, 2),
outg AS (SELECT segment_id, to_date(start_ts) AS dt, count(*) AS n FROM {S}.outages GROUP BY 1, 2),
sens AS (SELECT segment_id, to_date(event_ts) AS dt, count(*) AS n FROM {S}.line_sensor_events GROUP BY 1, 2),
trim_in AS (SELECT DISTINCT segment_id, trim_date AS dt FROM {S}.trims WHERE trim_date >= DATE'{START}'),
trim_pre AS (SELECT segment_id, max(trim_date) AS pre FROM {S}.trims WHERE trim_date < DATE'{START}' GROUP BY 1),
pat_in AS (SELECT DISTINCT segment_id, patrol_date AS dt FROM {S}.patrols
           WHERE result = 'CLEAN' AND patrol_date >= DATE'{START}'),
pat_pre AS (SELECT segment_id, max(patrol_date) AS pre FROM {S}.patrols
            WHERE result = 'CLEAN' AND patrol_date < DATE'{START}' GROUP BY 1),
lid_in AS (SELECT segment_id, survey_date AS dt, min(min_clearance_ft) AS v FROM {S}.lidar_survey
           WHERE survey_date >= DATE'{START}' GROUP BY 1, 2),
lid_pre AS (SELECT segment_id, min_by(min_clearance_ft, -datediff(survey_date, DATE'{START}')) AS pre
            FROM {S}.lidar_survey WHERE survey_date < DATE'{START}' GROUP BY 1),
pole_in AS (SELECT segment_id, inspection_date AS dt, min(min_remaining_strength_pct) AS v FROM {S}.pole_inspections
            WHERE inspection_date >= DATE'{START}' GROUP BY 1, 2),
pole_pre AS (SELECT segment_id, min_by(min_remaining_strength_pct, -datediff(inspection_date, DATE'{START}')) AS pre
             FROM {S}.pole_inspections WHERE inspection_date < DATE'{START}' GROUP BY 1),
base AS (
  SELECT g.*,
    coalesce(mom.n, 0) AS mom_n, coalesce(outg.n, 0) AS out_n, coalesce(sens.n, 0) AS sens_n,
    a.blink_count, a.last_gasp_count, a.ami_coverage_ratio,
    CASE WHEN ti.dt IS NOT NULL THEN g.as_of_date END AS trim_dt,
    CASE WHEN pi.dt IS NOT NULL THEN g.as_of_date END AS patrol_dt,
    li.v AS lidar_v, po.v AS pole_v,
    tp.pre AS trim_pre, pp.pre AS patrol_pre, lp.pre AS lidar_pre, op.pre AS pole_pre,
    ls.install_date AS sensor_install_date
  FROM grid g
  LEFT JOIN mom ON mom.segment_id = g.segment_id AND mom.dt = g.as_of_date
  LEFT JOIN outg ON outg.segment_id = g.segment_id AND outg.dt = g.as_of_date
  LEFT JOIN sens ON sens.segment_id = g.segment_id AND sens.dt = g.as_of_date
  LEFT JOIN {S}.ami_daily a ON a.segment_id = g.segment_id AND a.read_date = g.as_of_date
  LEFT JOIN trim_in ti ON ti.segment_id = g.segment_id AND ti.dt = g.as_of_date
  LEFT JOIN pat_in pi ON pi.segment_id = g.segment_id AND pi.dt = g.as_of_date
  LEFT JOIN lid_in li ON li.segment_id = g.segment_id AND li.dt = g.as_of_date
  LEFT JOIN pole_in po ON po.segment_id = g.segment_id AND po.dt = g.as_of_date
  LEFT JOIN trim_pre tp ON tp.segment_id = g.segment_id
  LEFT JOIN pat_pre pp ON pp.segment_id = g.segment_id
  LEFT JOIN lid_pre lp ON lp.segment_id = g.segment_id
  LEFT JOIN pole_pre op ON op.segment_id = g.segment_id
  LEFT JOIN {S}.line_sensors ls ON ls.segment_id = g.segment_id
),
feeder_out AS (
  SELECT feeder_id, as_of_date,
    sum(sum(out_n)) OVER (PARTITION BY feeder_id ORDER BY day_num RANGE BETWEEN 365 PRECEDING AND 1 PRECEDING)
      / count(*) AS feeder_outage_rate_12m
  FROM base GROUP BY feeder_id, as_of_date, day_num
),
win AS (
  SELECT b.*,
    sum(mom_n) OVER w7 AS momentaries_7d, sum(mom_n) OVER w30 AS momentaries_30d, sum(mom_n) OVER w90 AS momentaries_90d,
    sum(out_n) OVER w365 AS outages_12m,
    max(CASE WHEN out_n > 0 THEN day_num END) OVER wall AS last_outage_day,
    avg(blink_count) OVER w30 AS ami_blink_rate_30d, sum(last_gasp_count) OVER w30 AS ami_last_gasp_30d,
    avg(ami_coverage_ratio) OVER w30 AS ami_coverage_30d,
    sum(sens_n) OVER w30 AS sensor_anomalies_30d,
    coalesce(max(trim_dt) OVER wall, trim_pre) AS last_trim,
    coalesce(max(patrol_dt) OVER wall, patrol_pre) AS last_patrol,
    coalesce(last(lidar_v, true) OVER wall, lidar_pre) AS last_lidar,
    coalesce(last(pole_v, true) OVER wall, pole_pre) AS last_pole,
    CASE WHEN as_of_date <= DATE'{LAST_LABEL_DAY}'
         THEN CAST(sum(out_n) OVER (PARTITION BY segment_id ORDER BY day_num RANGE BETWEEN CURRENT ROW AND 2 FOLLOWING) > 0 AS INT)
    END AS label_72h
  FROM base b
  WINDOW
    w7 AS (PARTITION BY segment_id ORDER BY day_num RANGE BETWEEN 7 PRECEDING AND 1 PRECEDING),
    w30 AS (PARTITION BY segment_id ORDER BY day_num RANGE BETWEEN 30 PRECEDING AND 1 PRECEDING),
    w90 AS (PARTITION BY segment_id ORDER BY day_num RANGE BETWEEN 90 PRECEDING AND 1 PRECEDING),
    w365 AS (PARTITION BY segment_id ORDER BY day_num RANGE BETWEEN 365 PRECEDING AND 1 PRECEDING),
    wall AS (PARTITION BY segment_id ORDER BY day_num ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
)
SELECT
  w.segment_id, w.feeder_id, w.substation_id, w.zone, w.as_of_date,
  coalesce(w.momentaries_7d, 0) AS momentaries_7d,
  coalesce(w.momentaries_30d, 0) AS momentaries_30d,
  coalesce(w.momentaries_90d, 0) AS momentaries_90d,
  least(coalesce(w.day_num - w.last_outage_day, 730), 730) AS days_since_last_outage,
  coalesce(w.outages_12m, 0) AS outages_12m,
  coalesce(f.feeder_outage_rate_12m, 0) AS feeder_outage_rate_12m,
  year(w.as_of_date) - w.install_year AS asset_age_years,
  w.condition_score, w.is_overhead, w.loading_pct,
  coalesce(w.ami_blink_rate_30d, 0) AS ami_blink_rate_30d,
  coalesce(w.ami_last_gasp_30d, 0) AS ami_last_gasp_30d,
  coalesce(w.ami_coverage_30d, 1.0) AS ami_coverage_ratio,
  CAST(coalesce(w.sensor_install_date < w.as_of_date, false) AS INT) AS line_sensor_installed,
  coalesce(w.sensor_anomalies_30d, 0) AS sensor_anomalies_30d,
  CASE WHEN w.is_overhead = 1 THEN coalesce(w.last_pole, 100.0) ELSE 100.0 END AS pole_min_strength_pct,
  w.canopy_density,
  round(datediff(w.as_of_date, w.last_trim) / 365.0, 3) AS years_since_trim,
  round(greatest(datediff(w.as_of_date, w.last_trim) / 365.0 - w.trim_cycle_years, 0), 3) AS trim_overdue_years,
  CASE WHEN w.is_overhead = 1 THEN coalesce(w.last_lidar, 25.0) ELSE 25.0 END AS lidar_min_clearance_ft,
  least(coalesce(datediff(w.as_of_date, w.last_patrol), 730), 730) AS days_since_clean_patrol,
  wx.fcst_72h_max_gust_mph AS forecast_max_wind_gust,
  wx.fcst_72h_rain_mm AS forecast_rainfall_mm,
  wx.fcst_72h_lightning_density AS forecast_lightning_density,
  coalesce(wy.obs_soil_saturation, 0.4) AS soil_saturation,
  CAST(floor((month(w.as_of_date) % 12) / 3) AS INT) AS season_idx,
  w.label_72h
FROM win w
LEFT JOIN feeder_out f ON f.feeder_id = w.feeder_id AND f.as_of_date = w.as_of_date
LEFT JOIN {S}.weather_daily wx ON wx.zone = w.zone AND wx.obs_date = w.as_of_date
LEFT JOIN {S}.weather_daily wy ON wy.zone = w.zone AND wy.obs_date = date_sub(w.as_of_date, 1)
""", cluster_by="as_of_date, zone")  # liquid clustering: no partitions to manage

# COMMAND ----------

# MAGIC %md ## Training set

# COMMAND ----------

ctas("training_set", "Gold: model training rows (3-day cadence + storm windows, quiet days sampled 15%)", f"""
WITH storm_days AS (
  SELECT DISTINCT storm_id, d AS as_of_date FROM {S}.storm_catalog
  LATERAL VIEW explode(sequence(date_sub(start_date, 2), end_date)) e AS d
),
cand AS (
  SELECT f.*, sd.storm_id,
    datediff(f.as_of_date, DATE'{START}') AS day_num
  FROM {G}.segment_day_features f
  LEFT JOIN storm_days sd ON sd.as_of_date = f.as_of_date
  WHERE f.label_72h IS NOT NULL AND f.as_of_date >= date_add(DATE'{START}', 90)
)
SELECT * EXCEPT (day_num),
  CAST(CASE WHEN storm_id IS NULL AND label_72h = 0 THEN 1 / 0.15 ELSE 1.0 END AS DOUBLE) AS sample_weight
FROM cand
WHERE (day_num % 3 = 0 OR storm_id IS NOT NULL)
  AND (storm_id IS NOT NULL OR label_72h = 1 OR pmod(hash(segment_id, as_of_date), 100) < 15)
""")
display(spark.sql(f"SELECT count(*) rows, sum(label_72h) positives, round(avg(label_72h), 4) pos_rate, "
                  f"count(DISTINCT storm_id) storms FROM {G}.training_set"))

# COMMAND ----------

# MAGIC %md ## Reliability KPIs (SAIFI, SAIDI, CAIDI), causes, storm impact

# COMMAND ----------

ctas("kpi_reliability_monthly", "Gold: SAIFI/SAIDI/CAIDI by zone and month", f"""
WITH served AS (SELECT zone, sum(customers) AS customers_served FROM {S}.segments GROUP BY zone),
o AS (
  SELECT s.zone, date_trunc('month', o.start_ts) AS month, count(*) AS outages,
         sum(o.customers_affected) AS customers_interrupted,
         sum(o.customers_affected * o.duration_min) AS customer_minutes_interrupted
  FROM {S}.outages o JOIN {S}.segments s USING (segment_id) GROUP BY 1, 2
)
SELECT o.zone, CAST(o.month AS DATE) AS month, served.customers_served, o.outages,
  o.customers_interrupted, round(o.customer_minutes_interrupted) AS customer_minutes_interrupted,
  round(o.customers_interrupted / served.customers_served, 4) AS saifi,
  round(o.customer_minutes_interrupted / served.customers_served, 2) AS saidi_min,
  round(o.customer_minutes_interrupted / o.customers_interrupted, 1) AS caidi_min
FROM o JOIN served USING (zone)
""")

ctas("kpi_outage_cause", "Gold: outage counts, duration and customers by conformed cause", f"""
SELECT cause_code, count(*) AS outages, round(avg(duration_min), 1) AS avg_duration_min,
  sum(customers_affected) AS customers_interrupted,
  round(100 * count(*) / sum(count(*)) OVER (), 1) AS pct_of_outages,
  sum(CAST(is_late AS INT)) AS late_reports
FROM {S}.outages GROUP BY cause_code
""")

ctas("kpi_storm_impact", "Gold: outage impact of each named storm", f"""
SELECT c.storm_id, c.storm_name, c.start_date, c.end_date, count(o.outage_id) AS outages,
  sum(o.customers_affected) AS customers_interrupted,
  round(sum(o.customers_affected * o.duration_min) / 60) AS customer_hours_interrupted
FROM {S}.storm_catalog c
LEFT JOIN {S}.outages o ON to_date(o.start_ts) BETWEEN c.start_date AND c.end_date
GROUP BY ALL
""")

display(spark.sql(f"""SELECT zone, round(sum(saifi), 3) AS saifi_2y, round(sum(saidi_min), 1) AS saidi_min_2y
                      FROM {G}.kpi_reliability_monthly GROUP BY zone ORDER BY saidi_min_2y DESC"""))
