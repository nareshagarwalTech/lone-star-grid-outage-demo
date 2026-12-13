# Databricks notebook source
# MAGIC %md
# MAGIC # 22 - Parity check, cutover and rollback
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC * `action=check`: every table in dual run needs a parity streak of at least `min_streak` clean rounds. Sets
# MAGIC   the task value `ready`, which the job's condition task reads.
# MAGIC * `action=cutover`: flips the cutover flag and re-points each consumer view from the legacy source to the
# MAGIC   Delta table. `CREATE OR REPLACE VIEW` is atomic, so readers never see a gap and never change their queries.
# MAGIC * `action=rollback`: points the views back at legacy. The legacy source keeps running through the rollback
# MAGIC   window, and dual-run validation can continue until it is decommissioned.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.dropdown("action", "check", ["check", "cutover", "rollback"])
dbutils.widgets.text("min_streak", "2")
CATALOG = dbutils.widgets.get("catalog")
ACTION = dbutils.widgets.get("action")
MIN_STREAK = int(dbutils.widgets.get("min_streak"))

import os
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path.insert(0, f"{repo_root}/databricks/migration")
from migration_lib import TABLES, select_as_target  # noqa: E402

MIG = f"{CATALOG}.lonestar_migration"
rows = [r.asDict() for r in spark.table(f"{MIG}.cutover_control").collect()]

# COMMAND ----------

if ACTION == "check":
    ready = all(r["phase"] in ("dual_run", "cut_over") and r["parity_streak"] >= MIN_STREAK for r in rows)
    for r in rows:
        print(f"{r['table_name']}: phase {r['phase']}, parity streak {r['parity_streak']} (need {MIN_STREAK})")
    dbutils.jobs.taskValues.set(key="ready", value=ready)
    print("Cutover ready:", ready)
else:
    to_delta = ACTION == "cutover"
    for r in rows:
        cfg = TABLES[r["table_name"]]
        if to_delta:
            assert r["parity_streak"] >= MIN_STREAK, f"{r['table_name']} is not at parity; refusing to cut over"
            body = f"SELECT * FROM {r['target_object']}"
            note = "Consumer view: reads the migrated Delta table (cut over)"
        else:
            body = select_as_target(cfg, r["source_object"])
            note = "Consumer view: reads legacy (rolled back)"
        spark.sql(f"CREATE OR REPLACE VIEW {r['consumer_view']} COMMENT '{note}' AS {body}")
        spark.sql(f"""UPDATE {MIG}.cutover_control SET
            phase = '{'cut_over' if to_delta else 'rolled_back'}', read_from = '{'delta' if to_delta else 'legacy'}',
            cutover_ts = {'current_timestamp()' if to_delta else 'cutover_ts'}, updated_ts = current_timestamp()
            WHERE table_name = '{r['table_name']}'""")
        print(f"{r['consumer_view']} -> {'Delta' if to_delta else 'legacy'}; rows visible: "
              f"{spark.table(r['consumer_view']).count()}")

display(spark.table(f"{MIG}.cutover_control"))
