# Databricks notebook source
# MAGIC %md
# MAGIC # 09 - Gold star schema and metric view (dimensional model)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC A Kimball star on top of Silver, so BI, Genie and ad-hoc SQL share one model:
# MAGIC
# MAGIC | Table | Type | Grain / key |
# MAGIC |---|---|---|
# MAGIC | `dim_date` | conformed date dimension | one row per day, `date_key` = yyyymmdd |
# MAGIC | `dim_zone` | dimension | one row per service zone (with customers served) |
# MAGIC | `dim_feeder` | **SCD Type 1** (MERGE, overwrite in place) | one row per feeder |
# MAGIC | `dim_segment` | **SCD Type 2** (from the AUTO CDC history) | one row per segment *version*, `valid_from`/`valid_to` |
# MAGIC | `dim_cause` | dimension with a grouping hierarchy | one row per conformed cause |
# MAGIC | `dim_storm` | dimension with an **unknown member** (-1 = no named storm) | one row per storm |
# MAGIC | `fact_outage` | **transaction fact** | one row per outage event |
# MAGIC | `fact_segment_day` | **daily snapshot fact** | one row per segment per day |
# MAGIC | `fact_zone_month` | **periodic snapshot fact**, dense | one row per zone per month |
# MAGIC
# MAGIC Surrogate keys are IDENTITY columns; primary and foreign keys are declared (informational, `RELY` on
# MAGIC primary keys), so Catalog Explorer draws the ERD and the optimizer can drop redundant joins.
# MAGIC `mv_reliability` is a **UC metric view**: SAIFI, SAIDI and CAIDI defined once, sliceable by zone and time.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
S, G = f"{CATALOG}.lonestar_silver", f"{CATALOG}.lonestar_gold"


def sql(stmt: str):
    return spark.sql(stmt)


def pk(table: str, cols: str):
    sql(f"ALTER TABLE {G}.{table} ADD CONSTRAINT pk_{table} PRIMARY KEY ({cols}) RELY")


def fk(table: str, col: str, ref: str, ref_col: str):
    sql(f"ALTER TABLE {G}.{table} ADD CONSTRAINT fk_{table}_{col} FOREIGN KEY ({col}) REFERENCES {G}.{ref} ({ref_col})")

# COMMAND ----------

# MAGIC %md ## Dimensions

# COMMAND ----------

# Facts reference dimensions, so drop facts first when rebuilding.
for t in ("fact_zone_month", "fact_segment_day", "fact_outage"):
    sql(f"DROP TABLE IF EXISTS {G}.{t}")

sql(f"""CREATE OR REPLACE TABLE {G}.dim_date (
  date_key INT NOT NULL, date DATE NOT NULL, year INT, quarter INT, month INT, month_name STRING,
  month_start DATE, day_of_week STRING, is_weekend BOOLEAN, season STRING)
COMMENT 'Conformed date dimension (Lone Star Grid demo, synthetic)'""")
sql(f"""INSERT INTO {G}.dim_date
SELECT CAST(date_format(d, 'yyyyMMdd') AS INT), d, year(d), quarter(d), month(d), date_format(d, 'MMMM'),
       CAST(date_trunc('month', d) AS DATE), date_format(d, 'EEEE'), dayofweek(d) IN (1, 7),
       CASE WHEN month(d) IN (6, 7, 8, 9) THEN 'Summer' WHEN month(d) IN (12, 1, 2) THEN 'Winter'
            WHEN month(d) IN (3, 4, 5) THEN 'Spring' ELSE 'Fall' END
FROM (SELECT explode(sequence(DATE'2024-01-01', DATE'2027-12-31', INTERVAL 1 DAY)) AS d)""")
pk("dim_date", "date_key")

sql(f"""CREATE OR REPLACE TABLE {G}.dim_zone (
  zone_key BIGINT GENERATED ALWAYS AS IDENTITY, zone_name STRING NOT NULL, customers_served BIGINT,
  segments INT, feeders INT)
COMMENT 'Service zones with customers served (denominator for SAIFI/SAIDI)'""")
sql(f"""INSERT INTO {G}.dim_zone (zone_name, customers_served, segments, feeders)
SELECT zone, sum(customers), count(*), count(DISTINCT feeder_id) FROM {S}.segments GROUP BY zone ORDER BY zone""")
sql(f"ALTER TABLE {G}.dim_zone ALTER COLUMN zone_key SET NOT NULL")
pk("dim_zone", "zone_key")

# SCD Type 1: attributes are overwritten in place with MERGE; the surrogate key never changes.
sql(f"""CREATE TABLE IF NOT EXISTS {G}.dim_feeder (
  feeder_key BIGINT GENERATED ALWAYS AS IDENTITY, feeder_id STRING NOT NULL, substation_id STRING,
  zone_name STRING, segments INT, customers BIGINT, updated_at TIMESTAMP)
COMMENT 'Feeders, SCD Type 1 (MERGE upsert, no history)'""")
sql(f"""MERGE INTO {G}.dim_feeder t
USING (SELECT feeder_id, first(substation_id) AS substation_id, first(zone) AS zone_name,
              count(*) AS segments, sum(customers) AS customers
       FROM {S}.segments GROUP BY feeder_id) s
ON t.feeder_id = s.feeder_id
WHEN MATCHED AND (t.substation_id <> s.substation_id OR t.zone_name <> s.zone_name
                  OR t.segments <> s.segments OR t.customers <> s.customers)
  THEN UPDATE SET substation_id = s.substation_id, zone_name = s.zone_name, segments = s.segments,
                  customers = s.customers, updated_at = current_timestamp()
WHEN NOT MATCHED THEN INSERT (feeder_id, substation_id, zone_name, segments, customers, updated_at)
  VALUES (s.feeder_id, s.substation_id, s.zone_name, s.segments, s.customers, current_timestamp())""")
try:
    sql(f"ALTER TABLE {G}.dim_feeder ALTER COLUMN feeder_key SET NOT NULL")
    pk("dim_feeder", "feeder_key")
except Exception as e:  # the key is already declared when the table survived from an earlier run
    print("dim_feeder key already declared:", str(e)[:120])

# SCD Type 2: one row per version from the AUTO CDC history. The first version is open-ended to the past
# (valid_from 1900-01-01) so every outage finds the version that was true on its date.
sql(f"""CREATE OR REPLACE TABLE {G}.dim_segment (
  segment_key BIGINT GENERATED ALWAYS AS IDENTITY, segment_id STRING NOT NULL, feeder_id STRING, zone_name STRING,
  asset_type STRING, conductor_type STRING, condition_score INT, loading_pct DOUBLE, customers INT,
  install_year INT, is_overhead BOOLEAN, canopy_density DOUBLE, change_type STRING,
  valid_from TIMESTAMP NOT NULL, valid_to TIMESTAMP NOT NULL, is_current BOOLEAN)
CLUSTER BY (segment_id)
COMMENT 'Segments, SCD Type 2 (versions from the AUTO CDC asset history)'""")
sql(f"""INSERT INTO {G}.dim_segment (segment_id, feeder_id, zone_name, asset_type, conductor_type, condition_score,
  loading_pct, customers, install_year, is_overhead, canopy_density, change_type, valid_from, valid_to, is_current)
SELECT h.segment_id, h.feeder_id, h.zone, h.asset_type, h.conductor_type, h.condition_score, h.loading_pct,
       h.customers, s.install_year, s.is_overhead = 1, s.canopy_density, h.change_type,
       CASE WHEN row_number() OVER (PARTITION BY h.segment_id ORDER BY h.__START_AT) = 1
            THEN TIMESTAMP'1900-01-01' ELSE h.__START_AT END,
       coalesce(h.__END_AT, TIMESTAMP'9999-12-31'), h.__END_AT IS NULL
FROM {S}.assets_history h LEFT JOIN {S}.segments s USING (segment_id)""")
sql(f"ALTER TABLE {G}.dim_segment ALTER COLUMN segment_key SET NOT NULL")
pk("dim_segment", "segment_key")

sql(f"""CREATE OR REPLACE TABLE {G}.dim_cause (
  cause_key BIGINT GENERATED ALWAYS AS IDENTITY, cause_code STRING NOT NULL, cause_group STRING,
  is_weather_related BOOLEAN, is_controllable BOOLEAN)
COMMENT 'Conformed outage causes with a reporting hierarchy'""")
sql(f"""INSERT INTO {G}.dim_cause (cause_code, cause_group, is_weather_related, is_controllable)
SELECT cause_code,
  CASE WHEN cause_code IN ('VEGETATION', 'LIGHTNING') THEN 'Weather and vegetation'
       WHEN cause_code = 'EQUIPMENT' THEN 'Asset failure'
       WHEN cause_code IN ('ANIMAL', 'VEHICLE') THEN 'External'
       ELSE 'Unknown' END,
  cause_code IN ('VEGETATION', 'LIGHTNING'), cause_code IN ('VEGETATION', 'EQUIPMENT', 'ANIMAL')
FROM (SELECT DISTINCT cause_code FROM {S}.outages WHERE cause_code IS NOT NULL) ORDER BY cause_code""")
sql(f"ALTER TABLE {G}.dim_cause ALTER COLUMN cause_key SET NOT NULL")
pk("dim_cause", "cause_key")

# Unknown member (-1) so a fact never has a NULL foreign key.
sql(f"""CREATE OR REPLACE TABLE {G}.dim_storm (
  storm_key BIGINT GENERATED BY DEFAULT AS IDENTITY (START WITH 1), storm_id STRING NOT NULL, storm_name STRING,
  start_date DATE, end_date DATE)
COMMENT 'Named storms; storm_key -1 = no named storm'""")
sql(f"INSERT INTO {G}.dim_storm (storm_key, storm_id, storm_name) VALUES (-1, 'NONE', 'No named storm')")
sql(f"""INSERT INTO {G}.dim_storm (storm_id, storm_name, start_date, end_date)
SELECT storm_id, storm_name, start_date, end_date FROM {S}.storm_catalog ORDER BY start_date""")
sql(f"ALTER TABLE {G}.dim_storm ALTER COLUMN storm_key SET NOT NULL")
pk("dim_storm", "storm_key")

# COMMAND ----------

# MAGIC %md ## Facts

# COMMAND ----------

# Transaction fact. outage_date is a generated column, so it can never drift from start_ts.
sql(f"""CREATE TABLE {G}.fact_outage (
  outage_id STRING NOT NULL, date_key INT NOT NULL, segment_key BIGINT NOT NULL, feeder_key BIGINT NOT NULL,
  zone_key BIGINT NOT NULL, cause_key BIGINT NOT NULL, storm_key BIGINT NOT NULL,
  start_ts TIMESTAMP, end_ts TIMESTAMP, outage_date DATE GENERATED ALWAYS AS (CAST(start_ts AS DATE)),
  duration_min DOUBLE, customers_affected INT, customer_minutes DOUBLE, is_late_report BOOLEAN)
CLUSTER BY (date_key, zone_key)
COMMENT 'Transaction fact: one row per outage event'""")
# MERGE keyed on the degenerate key outage_id makes the load idempotent: a rerun or a late file
# updates the same rows instead of double counting.
sql(f"""MERGE INTO {G}.fact_outage t USING (
  SELECT o.outage_id, CAST(date_format(o.start_ts, 'yyyyMMdd') AS INT) AS date_key, ds.segment_key, df.feeder_key,
         dz.zone_key, coalesce(dc.cause_key, -1) AS cause_key, coalesce(st.storm_key, -1) AS storm_key,
         o.start_ts, o.end_ts, o.duration_min, o.customers_affected,
         o.customers_affected * o.duration_min AS customer_minutes, o.is_late AS is_late_report
  FROM {S}.outages o
  JOIN {G}.dim_segment ds ON ds.segment_id = o.segment_id AND o.start_ts >= ds.valid_from AND o.start_ts < ds.valid_to
  JOIN {G}.dim_feeder df ON df.feeder_id = ds.feeder_id
  JOIN {G}.dim_zone dz ON dz.zone_name = ds.zone_name
  LEFT JOIN {G}.dim_cause dc ON dc.cause_code = o.cause_code
  LEFT JOIN {G}.dim_storm st ON st.storm_key > 0 AND CAST(o.start_ts AS DATE) BETWEEN st.start_date AND st.end_date
  QUALIFY row_number() OVER (PARTITION BY o.outage_id ORDER BY st.start_date) = 1) s
ON t.outage_id = s.outage_id
WHEN MATCHED THEN UPDATE SET date_key = s.date_key, segment_key = s.segment_key, feeder_key = s.feeder_key,
  zone_key = s.zone_key, cause_key = s.cause_key, storm_key = s.storm_key, start_ts = s.start_ts, end_ts = s.end_ts,
  duration_min = s.duration_min, customers_affected = s.customers_affected, customer_minutes = s.customer_minutes,
  is_late_report = s.is_late_report
WHEN NOT MATCHED THEN INSERT (outage_id, date_key, segment_key, feeder_key, zone_key, cause_key, storm_key, start_ts,
  end_ts, duration_min, customers_affected, customer_minutes, is_late_report)
  VALUES (s.outage_id, s.date_key, s.segment_key, s.feeder_key, s.zone_key, s.cause_key, s.storm_key, s.start_ts,
  s.end_ts, s.duration_min, s.customers_affected, s.customer_minutes, s.is_late_report)""")
pk("fact_outage", "outage_id")
for col, ref, ref_col in [("date_key", "dim_date", "date_key"), ("segment_key", "dim_segment", "segment_key"),
                          ("feeder_key", "dim_feeder", "feeder_key"), ("zone_key", "dim_zone", "zone_key"),
                          ("cause_key", "dim_cause", "cause_key"), ("storm_key", "dim_storm", "storm_key")]:
    fk("fact_outage", col, ref, ref_col)

# Daily snapshot fact over the point-in-time features (grain: segment x day).
sql(f"""CREATE TABLE {G}.fact_segment_day CLUSTER BY (date_key, zone_key)
COMMENT 'Daily snapshot fact: one row per segment per day, point-in-time features and the 72h label' AS
SELECT CAST(date_format(f.as_of_date, 'yyyyMMdd') AS INT) AS date_key, ds.segment_key, dz.zone_key,
       f.momentaries_30d, f.outages_12m, f.condition_score, f.canopy_density,
       CAST(f.trim_overdue_years AS DOUBLE) AS trim_overdue_years, f.lidar_min_clearance_ft,
       f.forecast_max_wind_gust, f.forecast_rainfall_mm, f.soil_saturation, f.label_72h
FROM {G}.segment_day_features f
JOIN {G}.dim_segment ds ON ds.segment_id = f.segment_id
  AND CAST(f.as_of_date AS TIMESTAMP) >= ds.valid_from AND CAST(f.as_of_date AS TIMESTAMP) < ds.valid_to
JOIN {G}.dim_zone dz ON dz.zone_name = f.zone""")
for c in ("date_key", "segment_key", "zone_key"):
    sql(f"ALTER TABLE {G}.fact_segment_day ALTER COLUMN {c} SET NOT NULL")
pk("fact_segment_day", "segment_key, date_key")
fk("fact_segment_day", "date_key", "dim_date", "date_key")
fk("fact_segment_day", "segment_key", "dim_segment", "segment_key")
fk("fact_segment_day", "zone_key", "dim_zone", "zone_key")

# Dense periodic snapshot (every zone x every month, zeros included) so ratios add up across any slice.
sql(f"""CREATE TABLE {G}.fact_zone_month
COMMENT 'Periodic snapshot fact: one row per zone per month (dense), base of the reliability metric view' AS
WITH months AS (SELECT DISTINCT month_start FROM {G}.dim_date
                WHERE month_start BETWEEN (SELECT min(outage_date) FROM {G}.fact_outage)
                                      AND (SELECT max(outage_date) FROM {G}.fact_outage))
SELECT z.zone_key, CAST(date_format(m.month_start, 'yyyyMMdd') AS INT) AS month_key, z.customers_served,
       count(f.outage_id) AS outages, coalesce(sum(f.customers_affected), 0) AS customers_interrupted,
       coalesce(sum(f.customer_minutes), 0) AS customer_minutes
FROM {G}.dim_zone z CROSS JOIN months m
LEFT JOIN {G}.fact_outage f ON f.zone_key = z.zone_key AND date_trunc('month', f.outage_date) = m.month_start
GROUP BY ALL""")
for c in ("zone_key", "month_key"):
    sql(f"ALTER TABLE {G}.fact_zone_month ALTER COLUMN {c} SET NOT NULL")
pk("fact_zone_month", "zone_key, month_key")
fk("fact_zone_month", "zone_key", "dim_zone", "zone_key")
fk("fact_zone_month", "month_key", "dim_date", "date_key")

# COMMAND ----------

# MAGIC %md ## Metric view: one definition of SAIFI, SAIDI and CAIDI

# COMMAND ----------

sql(f"""CREATE OR REPLACE VIEW {G}.mv_reliability WITH METRICS LANGUAGE YAML AS $$
version: 1.1
comment: "Reliability KPIs (IEEE 1366 style) for Lone Star Grid, a fictional utility with synthetic data"
source: {G}.fact_zone_month
joins:
  - name: zone
    source: {G}.dim_zone
    'on': source.zone_key = zone.zone_key
  - name: period
    source: {G}.dim_date
    'on': source.month_key = period.date_key
fields:
  - name: zone_name
    expr: zone.zone_name
    display_name: Zone
  - name: month
    expr: period.month_start
    display_name: Month
  - name: year
    expr: period.year
    display_name: Year
  - name: season
    expr: period.season
    display_name: Season
measures:
  - name: outages
    expr: SUM(source.outages)
    display_name: Outages
  - name: customers_interrupted
    expr: SUM(source.customers_interrupted)
    display_name: Customers interrupted
  - name: customer_minutes
    expr: SUM(source.customer_minutes)
    display_name: Customer minutes interrupted
  - name: customers_served
    expr: SUM(source.customers_served) / COUNT(DISTINCT source.month_key)
    display_name: Customers served
    comment: "Average customers served by the zones in the slice (the snapshot is dense, so this is exact)"
  - name: saifi
    expr: MEASURE(customers_interrupted) / MEASURE(customers_served)
    display_name: SAIFI
  - name: saidi_min
    expr: MEASURE(customer_minutes) / MEASURE(customers_served)
    display_name: SAIDI (minutes)
  - name: caidi_min
    expr: MEASURE(customer_minutes) / MEASURE(customers_interrupted)
    display_name: CAIDI (minutes)
$$""")

# COMMAND ----------

# MAGIC %md ## Checks: keys resolve, the metric view agrees with the KPI table

# COMMAND ----------

n_out = spark.table(f"{S}.outages").count()
n_fact = spark.table(f"{G}.fact_outage").count()
assert n_fact == n_out, f"fact_outage has {n_fact} rows, Silver has {n_out}: some outages found no segment version"
dup = sql(f"SELECT count(*) - count(DISTINCT segment_key, date_key) FROM {G}.fact_segment_day").first()[0]
assert dup == 0, "fact_segment_day grain violated"

mv = sql(f"""SELECT zone_name, MEASURE(saidi_min) AS saidi FROM {G}.mv_reliability GROUP BY ALL""").toPandas()
kpi = sql(f"SELECT zone, sum(customer_minutes_interrupted) / max(customers_served) AS saidi "
          f"FROM {G}.kpi_reliability_monthly GROUP BY zone").toPandas()
chk = mv.merge(kpi, left_on="zone_name", right_on="zone", suffixes=("_mv", "_kpi"))
chk["diff"] = (chk.saidi_mv - chk.saidi_kpi).abs()
display(chk.round(2))
assert len(chk) == 8 and chk["diff"].max() < 0.5, "metric view SAIDI disagrees with kpi_reliability_monthly"

display(sql(f"""SELECT year, zone_name, round(MEASURE(saifi), 3) AS saifi, round(MEASURE(saidi_min), 1) AS saidi_min,
                       round(MEASURE(caidi_min), 1) AS caidi_min
                FROM {G}.mv_reliability GROUP BY ALL ORDER BY year, saidi_min DESC"""))

# COMMAND ----------

# Table and column tags so the model is discoverable (and governable by tag).
for t, kind in [("dim_date", "dimension"), ("dim_zone", "dimension"), ("dim_feeder", "dimension"),
                ("dim_segment", "dimension"), ("dim_cause", "dimension"), ("dim_storm", "dimension"),
                ("fact_outage", "fact"), ("fact_segment_day", "fact"), ("fact_zone_month", "fact")]:
    sql(f"ALTER TABLE {G}.{t} SET TAGS ('model' = 'star', 'table_kind' = '{kind}', 'data' = 'synthetic')")
print("Star schema built.")
