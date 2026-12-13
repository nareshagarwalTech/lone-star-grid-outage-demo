# Databricks notebook source
# MAGIC %md
# MAGIC # 20 - Legacy sources for the migration demo (simulated SQL Server CDC and ADX)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC There is no SQL Server or Azure Data Explorer in the demo workspace, so this notebook builds stand-ins with
# MAGIC the same shape in `lonestar_legacy`:
# MAGIC
# MAGIC * `mssql_dbo_inspection_findings`: an OLTP table, and `mssql_cdc_dbo_inspection_findings_ct`, its SQL Server
# MAGIC   **CDC change table** (`__$start_lsn`, `__$seqval`, `__$operation` 1 delete, 2 insert, 3/4 update images),
# MAGIC   plus `mssql_sys_max_lsn` (what `sys.fn_cdc_get_max_lsn()` returns).
# MAGIC * `adx_feeder_telemetry`: an append-only ADX table with `ingestion_time`, 15-minute feeder load and voltage.
# MAGIC
# MAGIC In production the migration notebook reads the real tables through **Lakehouse Federation** (a SQL Server
# MAGIC connection and foreign catalog) or a JDBC/ADX connector; only the source names in `migration_lib.TABLES` change.
# MAGIC It also resets the migration control tables so the job is repeatable.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("seed", "7")
CATALOG = dbutils.widgets.get("catalog")
SEED = int(dbutils.widgets.get("seed"))

import os
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path.insert(0, f"{repo_root}/databricks/migration")
from migration_lib import TABLES, create_legacy_sources  # noqa: E402

# COMMAND ----------

create_legacy_sources(spark, CATALOG, SEED)

MIG = f"{CATALOG}.lonestar_migration"
spark.sql(f"CREATE SCHEMA IF NOT EXISTS {MIG} COMMENT 'Migration control plane: cutover flags and dual-run validation log'")
spark.sql(f"""CREATE OR REPLACE TABLE {MIG}.cutover_control (
  table_name STRING NOT NULL, pattern STRING, source_object STRING, target_object STRING, consumer_view STRING,
  phase STRING COMMENT 'not_started | initial_load | dual_run | cut_over | rolled_back',
  read_from STRING COMMENT 'legacy | delta: where the consumer view points',
  high_watermark STRING COMMENT 'Last applied SQL Server LSN or ADX ingestion_time',
  parity_streak INT, last_validated_ts TIMESTAMP, cutover_ts TIMESTAMP, updated_ts TIMESTAMP)
  COMMENT 'One row per migrated table: the cutover flag and high-water mark'""")
spark.sql(f"""CREATE OR REPLACE TABLE {MIG}.validation_runs (
  table_name STRING, run_ts TIMESTAMP, round INT, step STRING, src_rows BIGINT, tgt_rows BIGINT,
  src_checksum STRING, tgt_checksum STRING, missing_in_target BIGINT, extra_in_target BIGINT, mismatched BIGINT,
  parity BOOLEAN, source_changes STRING)
  COMMENT 'Dual-run validation: counts, checksums and key diffs between legacy and Delta, every round'""")
for name, cfg in TABLES.items():
    spark.sql(f"DROP TABLE IF EXISTS {CATALOG}.{cfg['target']}")
    spark.sql(f"""INSERT INTO {MIG}.cutover_control VALUES ('{name}', '{cfg['pattern']}',
      '{CATALOG}.lonestar_legacy.{cfg['source']}', '{CATALOG}.{cfg['target']}', '{CATALOG}.{cfg['view']}',
      'not_started', 'legacy', NULL, 0, NULL, NULL, current_timestamp())""")
display(spark.sql(f"SELECT 'inspection_findings' t, count(*) n FROM {CATALOG}.lonestar_legacy.mssql_dbo_inspection_findings "
                  f"UNION ALL SELECT 'feeder_telemetry', count(*) FROM {CATALOG}.lonestar_legacy.adx_feeder_telemetry"))
