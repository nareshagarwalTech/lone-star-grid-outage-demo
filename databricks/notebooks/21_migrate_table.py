# Databricks notebook source
# MAGIC %md
# MAGIC # 21 - Migrate one table to Delta with no downtime (initial load, incremental MERGE, dual-run validation)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The job's for-each task runs this once per table, **one table at a time** (concurrency 1):
# MAGIC
# MAGIC 1. **Initial load** at a known high-water mark (SQL Server max LSN, or ADX max `ingestion_time`). The consumer
# MAGIC    view keeps reading the legacy source; the phase becomes `dual_run`.
# MAGIC 2. Each **round**, the legacy system keeps taking writes (inserts, updates, deletes, late ADX extents), and the
# MAGIC    notebook applies only the changes after the mark: a **CDC MERGE** (last change per key wins, op 1 deletes)
# MAGIC    or an **insert-only MERGE** on `ingestion_time` for ADX.
# MAGIC 3. **Dual-run validation** compares source and Delta: row counts, an order-independent checksum and a per-key
# MAGIC    hash diff. Round 2 simulates a CDC gap (rows changed while capture was stopped); the diff finds them and a
# MAGIC    keyed **repair MERGE** re-syncs just those rows, then validation runs again.
# MAGIC 4. A clean round adds to the parity streak in `lonestar_migration.cutover_control`; any failure resets it.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("table", "inspection_findings")
dbutils.widgets.text("rounds", "3")
dbutils.widgets.text("seed", "7")
CATALOG = dbutils.widgets.get("catalog")
TABLE = dbutils.widgets.get("table")
ROUNDS = int(dbutils.widgets.get("rounds"))
SEED = int(dbutils.widgets.get("seed"))

import json
import os
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path.insert(0, f"{repo_root}/databricks/migration")
from migration_lib import (TABLES, append_merge_sql, apply_legacy_changes, cdc_merge_sql, checksum_sql,  # noqa: E402
                           key_diff_sql, select_as_target)

cfg = TABLES[TABLE]
LEGACY, MIG = f"{CATALOG}.lonestar_legacy", f"{CATALOG}.lonestar_migration"
SRC = f"{LEGACY}.{cfg['source']}"
TGT, VIEW = f"{CATALOG}.{cfg['target']}", f"{CATALOG}.{cfg['view']}"
for s in ("lonestar_maint_silver", "lonestar_maint_gold"):
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS {CATALOG}.{s}")


def control(**kv):
    sets = ", ".join(f"{k} = {v}" for k, v in kv.items())
    spark.sql(f"UPDATE {MIG}.cutover_control SET {sets}, updated_ts = current_timestamp() WHERE table_name = '{TABLE}'")


def state() -> dict:
    return spark.sql(f"SELECT * FROM {MIG}.cutover_control WHERE table_name = '{TABLE}'").first().asDict()

# COMMAND ----------

# MAGIC %md ## 1. Initial load at a high-water mark; consumers keep reading legacy

# COMMAND ----------

if state()["phase"] in ("not_started", "rolled_back") or not spark.catalog.tableExists(TGT):
    if cfg["pattern"] == "sqlserver_cdc":
        mark = str(spark.sql(f"SELECT max_lsn FROM {LEGACY}.mssql_sys_max_lsn").first()[0])
    else:
        mark = str(spark.sql(f"SELECT max({cfg['watermark']}) FROM {SRC}").first()[0])
    cols = ", ".join(f"{dst} {typ}" for _, dst, typ in cfg["cols"])
    spark.sql(f"""CREATE OR REPLACE TABLE {TGT} ({cols})
                  CLUSTER BY ({', '.join(cfg['key'])})
                  TBLPROPERTIES (delta.enableChangeDataFeed = true)
                  COMMENT 'Migrated from legacy {cfg['pattern']} source {cfg['source']} (synthetic)'""")
    where = "" if cfg["pattern"] == "sqlserver_cdc" else f" WHERE `{cfg['watermark']}` <= TIMESTAMP'{mark}'"
    spark.sql(f"INSERT INTO {TGT} {select_as_target(cfg, SRC + where)}")
    spark.sql(f"CREATE OR REPLACE VIEW {VIEW} COMMENT 'Consumer view: reads legacy until cutover' AS "
              f"{select_as_target(cfg, SRC)}")
    control(phase="'dual_run'", read_from="'legacy'", high_watermark=f"'{mark}'", parity_streak="0")
    print(f"Initial load of {TGT}: {spark.table(TGT).count()} rows at mark {mark}")

# COMMAND ----------

# MAGIC %md ## 2-4. Rounds of live changes, incremental apply and dual-run validation

# COMMAND ----------


def validate(round_no: int, step: str, changes: dict) -> bool:
    src_rel, tgt_rel = select_as_target(cfg, SRC), f"SELECT * FROM {TGT}"
    s, t = spark.sql(checksum_sql(cfg, src_rel)).first(), spark.sql(checksum_sql(cfg, tgt_rel)).first()
    d = spark.sql(key_diff_sql(cfg, src_rel, tgt_rel)).first()
    parity = s.n == t.n and s.checksum == t.checksum and d.missing_in_target == d.extra_in_target == d.mismatched == 0
    spark.sql(f"""INSERT INTO {MIG}.validation_runs VALUES ('{TABLE}', current_timestamp(), {round_no}, '{step}',
      {s.n}, {t.n}, '{s.checksum}', '{t.checksum}', {d.missing_in_target}, {d.extra_in_target}, {d.mismatched},
      {str(parity).lower()}, '{json.dumps(changes)}')""")
    print(f"round {round_no} {step}: src {s.n} tgt {t.n} missing {d.missing_in_target} extra {d.extra_in_target} "
          f"mismatched {d.mismatched} -> {'PARITY' if parity else 'DIFF'}")
    return parity


def repair() -> None:
    """Re-sync only the keys whose row hash differs (or that are missing / extra) from the legacy source."""
    keys = cfg["key"]
    cols = [d for _, d, _ in cfg["cols"]]
    on = " AND ".join(f"t.{k} = s.{k}" for k in keys)
    spark.sql(f"""MERGE INTO {TGT} t USING ({select_as_target(cfg, SRC)}) s ON {on}
      WHEN MATCHED AND xxhash64({', '.join(f"coalesce(CAST(t.{c} AS STRING), '<null>')" for c in cols)})
                    <> xxhash64({', '.join(f"coalesce(CAST(s.{c} AS STRING), '<null>')" for c in cols)})
        THEN UPDATE SET *
      WHEN NOT MATCHED THEN INSERT *
      WHEN NOT MATCHED BY SOURCE THEN DELETE""")


for r in range(1, ROUNDS + 1):
    # The legacy system keeps taking writes while it migrates (no freeze window).
    changes = apply_legacy_changes(spark, CATALOG, TABLE, r, SEED, cdc_gap=(r == 2))
    st = state()
    if cfg["pattern"] == "sqlserver_cdc":
        spark.sql(cdc_merge_sql(cfg, f"{LEGACY}.{cfg['changes']}", TGT, int(st["high_watermark"])))
        mark = str(spark.sql(f"SELECT max_lsn FROM {LEGACY}.mssql_sys_max_lsn").first()[0])
    else:
        spark.sql(append_merge_sql(cfg, SRC, TGT, st["high_watermark"]))
        mark = str(spark.sql(f"SELECT max({cfg['watermark']}) FROM {SRC}").first()[0])
    control(high_watermark=f"'{mark}'")
    ok = validate(r, "after_incremental", changes)
    if not ok:
        repair()
        ok = validate(r, "after_repair", changes)
    streak = state()["parity_streak"] + 1 if ok else 0
    control(parity_streak=str(streak), last_validated_ts="current_timestamp()")

display(spark.sql(f"SELECT * FROM {MIG}.validation_runs WHERE table_name = '{TABLE}' ORDER BY run_ts"))
display(spark.sql(f"SELECT * FROM {MIG}.cutover_control WHERE table_name = '{TABLE}'"))
