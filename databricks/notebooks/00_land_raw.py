# Databricks notebook source
# MAGIC %md
# MAGIC # 00 · Land raw files
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC Simulates source systems dropping files into cloud storage. The seeded generator from the app
# MAGIC (`api/domain/generators.py`, copied next to this notebook as `lsg_gen/`) builds 2 years of
# MAGIC synthetic feeds for 1,200 line segments. Each feed lands in a Unity Catalog **Volume** as CSV or
# MAGIC JSON, split into monthly drops so Auto Loader has many files to pick up.
# MAGIC
# MAGIC The generator also plants known defects (duplicates, unknown segments, negative durations,
# MAGIC future timestamps, out-of-range readings). Silver must catch every one of them.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("seed", "42")
dbutils.widgets.dropdown("full_refresh", "true", ["true", "false"])

CATALOG = dbutils.widgets.get("catalog")
SEED = int(dbutils.widgets.get("seed"))
FULL_REFRESH = dbutils.widgets.get("full_refresh") == "true"

BRONZE, SILVER, GOLD, ML = (f"{CATALOG}.lonestar_{s}" for s in ("bronze", "silver", "gold", "ml"))
LANDING = f"/Volumes/{CATALOG}/lonestar_bronze/raw_landing"

# COMMAND ----------

# MAGIC %md ## Schemas and the landing Volume

# COMMAND ----------

if FULL_REFRESH:
    # Rebuild everything from scratch so a rerun is deterministic. The ML schema (registered
    # model versions) is kept.
    for s in (GOLD, SILVER, BRONZE):
        spark.sql(f"DROP SCHEMA IF EXISTS {s} CASCADE")

comments = {
    BRONZE: "Raw feeds as received, append-only, with ingest metadata (Lone Star Grid demo, synthetic)",
    SILVER: "Typed, deduplicated, validated; bad rows go to quarantine (Lone Star Grid demo, synthetic)",
    GOLD: "Point-in-time features per segment-day, training set, KPIs (Lone Star Grid demo, synthetic)",
    ML: "Registered models for the Lone Star Grid demo",
}
for s, c in comments.items():
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS {s} COMMENT '{c}'")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {BRONZE}.raw_landing COMMENT 'Landing zone for raw source drops'")

# COMMAND ----------

# MAGIC %md ## Generate the synthetic feeds

# COMMAND ----------

import os
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
nb_dir = os.path.dirname(nb_path)
if not nb_dir.startswith("/Workspace"):
    nb_dir = "/Workspace" + nb_dir
sys.path.insert(0, nb_dir)

from lsg_gen.generators import generate  # noqa: E402

bronze, manifest = generate(SEED)
{k: len(v) for k, v in bronze.items()}

# COMMAND ----------

# MAGIC %md ## Write monthly drops to the Volume
# MAGIC Event feeds arrive as JSON lines (like an API or message export), reference data as CSV.

# COMMAND ----------

import pandas as pd

# feed name -> (generator table, file format, column used to split into monthly drops or None)
FEEDS = {
    "assets": ("bronze_assets", "csv", None),
    "vegetation": ("bronze_vegetation", "csv", None),
    "patrols": ("bronze_patrol_history", "csv", None),
    "storm_catalog": ("bronze_storm_catalog", "csv", None),
    "line_sensors": ("bronze_line_sensors", "csv", None),
    "lidar_survey": ("bronze_lidar_survey", "csv", None),
    "pole_inspections": ("bronze_pole_inspections", "csv", None),
    "weather": ("bronze_weather", "csv", "obs_date"),
    "ami_daily": ("bronze_ami_daily", "csv", "read_date"),
    "oms_outages": ("bronze_oms_outages", "json", "start_ts"),
    "scada_events": ("bronze_scada_events", "json", "event_ts"),
    "line_sensor_events": ("bronze_line_sensor_events", "json", "event_ts"),
}

if FULL_REFRESH:
    dbutils.fs.rm(LANDING, True)  # files and Auto Loader checkpoints


def write(df: pd.DataFrame, path: str, fmt: str) -> None:
    # ingested_at / source_system describe the source system's export; keep them as plain columns.
    if fmt == "csv":
        df.to_csv(path, index=False)
    else:
        df.to_json(path, orient="records", lines=True, date_format="iso")


landed = []
for feed, (table, fmt, split_col) in FEEDS.items():
    df = bronze[table]
    folder = f"{LANDING}/{feed}"
    os.makedirs(folder, exist_ok=True)
    if split_col is None:
        write(df, f"{folder}/{feed}_2026-12-01.{fmt}", fmt)
        landed.append((feed, fmt, 1, len(df)))
    else:
        months = pd.to_datetime(df[split_col]).dt.strftime("%Y-%m")
        for m, part in df.groupby(months):
            write(part, f"{folder}/{feed}_{m}.{fmt}", fmt)
        landed.append((feed, fmt, months.nunique(), len(df)))

display(spark.createDataFrame(landed, "feed string, format string, files int, rows long"))

# COMMAND ----------

# MAGIC %md ## Planted defects (the answer key Silver is checked against)

# COMMAND ----------

display(spark.createDataFrame(sorted(manifest.items()), "defect string, expected_count long"))
dbutils.jobs.taskValues.set("manifest", manifest)
