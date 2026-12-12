-- Lone Star Grid — Demo Utility. Synthetic demo data — fictional utility. Not an EY or Eversource system.
-- Streaming table and materialized view written in plain SQL (runs as a SQL task on the serverless warehouse).
-- Each statement creates a small serverless pipeline behind the scenes; nothing is scheduled, so it costs
-- nothing between demos. Catalog is fixed to `workspace` (the bundle's default catalog variable).

-- 1. Streaming table: incremental, exactly-once ingest of the raw OMS files straight from the Volume.
--    A rerun reads only files it has not seen (the same guarantee as Auto Loader, in one SQL statement).
--    The medallion job's full refresh recreates the landing Volume, which invalidates the stream's checkpoint,
--    so the demo starts the table fresh each run. Run the CREATE again without the DROP to see an
--    incremental refresh that loads nothing new.
DROP TABLE IF EXISTS workspace.lonestar_dev.oms_outages_stream;
CREATE OR REFRESH STREAMING TABLE workspace.lonestar_dev.oms_outages_stream
  COMMENT 'Raw OMS outage exports, ingested incrementally from the landing Volume (SQL streaming table)'
AS SELECT *, _metadata.file_path AS source_file, current_timestamp() AS _loaded_at
FROM STREAM read_files('/Volumes/workspace/lonestar_bronze/raw_landing/oms_outages/', format => 'json');

-- 2. Materialized view: precomputed daily outages per zone, refreshed incrementally when the facts change.
CREATE OR REPLACE MATERIALIZED VIEW workspace.lonestar_gold.mv_daily_outages_by_zone
  COMMENT 'Daily outages, customers and customer-minutes per zone (materialized view over the star)'
AS SELECT z.zone_name, d.date, d.season, count(*) AS outages, sum(f.customers_affected) AS customers_interrupted,
          sum(f.customer_minutes) AS customer_minutes
FROM workspace.lonestar_gold.fact_outage f
JOIN workspace.lonestar_gold.dim_zone z ON z.zone_key = f.zone_key
JOIN workspace.lonestar_gold.dim_date d ON d.date_key = f.date_key
GROUP BY ALL;

-- 3. ai_forecast: daily outages per zone projected through December, straight from the materialized view.
CREATE OR REPLACE TABLE workspace.lonestar_gold.outage_forecast_ai
  COMMENT 'ai_forecast of daily outages per zone through 2026-12-31 (synthetic)'
AS SELECT * FROM ai_forecast(
  TABLE(SELECT zone_name, date AS ds, outages FROM workspace.lonestar_gold.mv_daily_outages_by_zone
        WHERE date >= DATE'2026-01-01'),
  horizon => DATE'2026-12-31', time_col => 'ds', value_col => 'outages', group_col => 'zone_name');

-- 4. Proof: both are queryable like tables.
SELECT 'oms_outages_stream' AS object, count(*) AS row_count FROM workspace.lonestar_dev.oms_outages_stream
UNION ALL
SELECT 'mv_daily_outages_by_zone', count(*) FROM workspace.lonestar_gold.mv_daily_outages_by_zone;
