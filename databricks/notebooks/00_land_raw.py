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
    # Rebuild from scratch so a rerun is deterministic. Silver belongs to the declarative pipeline,
    # which rebuilds it with a full refresh; the ML schema (registered model versions) is kept.
    for s in (GOLD, BRONZE):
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

# The bundle syncs the repo, so the app's own generator sits at <bundle root>/api/domain.
nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path.insert(0, f"{repo_root}/api")

from domain.generators import generate  # noqa: E402

bronze, manifest = generate(SEED)
{k: len(v) for k, v in bronze.items()}

# COMMAND ----------

# MAGIC %md
# MAGIC ## Asset-registry change feed (for SCD2 history)
# MAGIC The asset system exports changes, not snapshots: an initial load, then condition downgrades,
# MAGIC load changes and reconductoring jobs over two years. Some changes arrive out of order, which
# MAGIC AUTO CDC in the Silver pipeline sorts out by `change_ts`.

# COMMAND ----------

import numpy as np
import pandas as pd

rng = np.random.default_rng(SEED + 101)
cols = ["segment_id", "feeder_id", "zone", "asset_type", "conductor_type", "condition_score", "loading_pct", "customers"]
cur = bronze["bronze_assets"][cols].copy()
# Start from an earlier, better state so the history ends at today's registry values.
start = cur.copy()
start["condition_score"] = np.maximum(1, cur.condition_score - (rng.random(len(cur)) < 0.25))
start["loading_pct"] = (cur.loading_pct * rng.uniform(0.9, 1.0, len(cur))).round(1)
changes = [start.assign(change_ts=pd.Timestamp("2024-12-01 06:00"), change_type="INITIAL_LOAD")]
for i in np.nonzero((start.condition_score != cur.condition_score).values)[0]:
    changes.append(cur.iloc[[i]].assign(change_ts=pd.Timestamp("2024-12-01") + pd.Timedelta(days=int(rng.integers(30, 720))),
                                        change_type="CONDITION_DOWNGRADE", loading_pct=start.loading_pct.iat[i]))
moved = rng.choice(len(cur), 150, replace=False)
for i in moved:
    changes.append(cur.iloc[[i]].assign(change_ts=pd.Timestamp("2026-11-29") + pd.Timedelta(hours=int(rng.integers(0, 24))),
                                        change_type="LOAD_UPDATE"))
asset_changes = pd.concat(changes, ignore_index=True).sort_values("change_ts").reset_index(drop=True)
asset_changes["change_id"] = [f"AC-{k:06d}" for k in range(len(asset_changes))]
# Out-of-order arrival: 30 changes are exported a month late.
asset_changes["exported_at"] = asset_changes.change_ts + pd.Timedelta(hours=2)
late = rng.choice(len(asset_changes), 30, replace=False)
asset_changes.loc[late, "exported_at"] += pd.Timedelta(days=30)
asset_changes["source_system"] = "GIS_EAM_CDC"
bronze["bronze_asset_changes"] = asset_changes
asset_changes.change_type.value_counts()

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
    "asset_changes": ("bronze_asset_changes", "json", "exported_at"),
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
