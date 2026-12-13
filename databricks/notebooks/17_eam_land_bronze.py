# Databricks notebook source
# MAGIC %md
# MAGIC # 17 - Work orders from the maintenance system: land and Bronze
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The fictional enterprise asset management system **EAM-X** exports four entities, the way EAM / CMMS
# MAGIC products usually do: the **asset register**, the **failure-code hierarchy** (problem -> cause -> remedy),
# MAGIC **work orders** and **labor transactions**. The generator (`databricks/eam/eam_generator.py`) builds them
# MAGIC from the real Silver segments and outages, so every work order ties to a segment, a feeder, and for
# MAGIC emergency work an outage id.
# MAGIC
# MAGIC * Files land in the UC Volume `lonestar_maint_bronze.eam_landing` as the source would drop them: assets and
# MAGIC   codes as full CSV extracts, work orders as monthly JSON Lines, labor as monthly CSV with US dates.
# MAGIC * **Auto Loader** (`availableNow`) loads each new file once into `*_raw` Bronze tables with `_source_file`,
# MAGIC   `_ingest_ts` and `_rescued_data`. Bronze keeps everything, including the planted defects.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("seed", "42")
dbutils.widgets.dropdown("full_refresh", "true", ["true", "false"])
CATALOG = dbutils.widgets.get("catalog")
SEED = int(dbutils.widgets.get("seed"))
FULL_REFRESH = dbutils.widgets.get("full_refresh") == "true"

BRONZE, SILVER, GOLD = (f"{CATALOG}.lonestar_maint_{s}" for s in ("bronze", "silver", "gold"))
LANDING = f"/Volumes/{CATALOG}/lonestar_maint_bronze/eam_landing"
CHECKPOINTS = f"/Volumes/{CATALOG}/lonestar_maint_bronze/eam_checkpoints"

comments = {
    BRONZE: "Maintenance domain, Bronze: EAM-X exports as received (Lone Star Grid demo, synthetic)",
    SILVER: "Maintenance domain, Silver: conformed assets, failure codes, work orders, labor and migrated tables",
    GOLD: "Maintenance domain, Gold: unified work-order history and asset reliability",
}
if FULL_REFRESH:
    spark.sql(f"DROP SCHEMA IF EXISTS {BRONZE} CASCADE")  # Silver and Gold are rebuilt with CREATE OR REPLACE
for s, c in comments.items():
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS {s} COMMENT '{c}'")
    spark.sql(f"ALTER SCHEMA {s} SET TAGS ('domain' = 'maintenance', 'data' = 'synthetic')")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {BRONZE}.eam_landing COMMENT 'EAM-X export drop zone'")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {BRONZE}.eam_checkpoints COMMENT 'Auto Loader checkpoints and schemas'")

# COMMAND ----------

# MAGIC %md ## Generate the EAM-X export from the real segments and outages

# COMMAND ----------

import csv
import io
import json
import os
import sys
from collections import defaultdict

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path.insert(0, f"{repo_root}/databricks/eam")
from eam_generator import generate  # noqa: E402

segments = [r.asDict() for r in spark.table(f"{CATALOG}.lonestar_silver.segments").select(
    "segment_id", "feeder_id", "zone", "is_overhead", "n_reclosers", "n_switches", "n_transformers",
    "install_year", "seq_on_feeder").collect()]
outages = [r.asDict() for r in spark.table(f"{CATALOG}.lonestar_silver.outages").select(
    "outage_id", "segment_id", "start_ts", "cause_code").collect()]
data = generate(segments, outages, seed=SEED)
print({k: len(v) for k, v in data.items() if isinstance(v, list)}, data["defects"])

# COMMAND ----------


def write_csv(path: str, rows: list[dict]):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(buf.getvalue())


write_csv(f"{LANDING}/assets/eamx_assets_full_20261130.csv", data["assets"])
write_csv(f"{LANDING}/failure_codes/eamx_failure_codes_20261130.csv", data["failure_codes"])

by_month = defaultdict(list)
for wo in data["work_orders"]:
    by_month[wo["REPORTDATE"][:7]].append(wo)
for month, rows in by_month.items():
    os.makedirs(f"{LANDING}/work_orders", exist_ok=True)
    with open(f"{LANDING}/work_orders/eamx_workorders_{month.replace('-', '')}.jsonl", "w") as f:
        f.write("\n".join(json.dumps(r) for r in rows))

wo_month = {wo["WONUM"]: wo["REPORTDATE"][:7] for wo in data["work_orders"]}
lab_month = defaultdict(list)
for lt in data["labor"]:
    lab_month[wo_month.get(lt["WONUM"], "2026-11")].append(lt)
for month, rows in lab_month.items():
    write_csv(f"{LANDING}/labor/eamx_labor_{month.replace('-', '')}.csv", rows)

# The generator's planted-defect counts travel with the data, so Silver can prove it caught every one.
spark.createDataFrame([(k, v) for k, v in data["defects"].items()], "defect STRING, planted INT") \
    .write.mode("overwrite").saveAsTable(f"{BRONZE}.eam_planted_defects")
display(dbutils.fs.ls(LANDING))

# COMMAND ----------

# MAGIC %md ## Auto Loader into Bronze

# COMMAND ----------

from pyspark.sql import functions as F

FEEDS = {"assets": "csv", "failure_codes": "csv", "work_orders": "json", "labor": "csv"}
for feed, fmt in FEEDS.items():
    reader = (spark.readStream.format("cloudFiles")
              .option("cloudFiles.format", fmt)
              .option("cloudFiles.schemaLocation", f"{CHECKPOINTS}/{feed}/schema")
              .option("cloudFiles.inferColumnTypes", "false")  # Bronze keeps source strings; Silver types them
              .option("rescuedDataColumn", "_rescued_data"))
    if fmt == "csv":
        reader = reader.option("header", "true")
    q = (reader.load(f"{LANDING}/{feed}")
         .withColumn("_source_file", F.col("_metadata.file_path"))
         .withColumn("_ingest_ts", F.current_timestamp())
         .writeStream.option("checkpointLocation", f"{CHECKPOINTS}/{feed}/cp")
         .trigger(availableNow=True)
         .toTable(f"{BRONZE}.eamx_{feed}_raw"))
    q.awaitTermination()
    spark.sql(f"COMMENT ON TABLE {BRONZE}.eamx_{feed}_raw IS 'EAM-X {feed} export as received (Auto Loader)'")
    print(feed, spark.table(f"{BRONZE}.eamx_{feed}_raw").count())
