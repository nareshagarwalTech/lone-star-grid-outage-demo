# Databricks notebook source
# MAGIC %md
# MAGIC # 01 · Bronze: Auto Loader ingest
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC One Delta table per feed, stored exactly as received. **Auto Loader** (`cloudFiles`) watches each
# MAGIC landing folder, loads each new file once (checkpointed), infers and evolves the schema, and keeps
# MAGIC anything that doesn't fit in `_rescued_data`. Every row gets `_source_file` and `_ingest_ts`, so
# MAGIC Silver can always be replayed from here. `availableNow` processes what's there, then stops
# MAGIC (no always-on compute).

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
BRONZE = f"{CATALOG}.lonestar_bronze"
LANDING = f"/Volumes/{CATALOG}/lonestar_bronze/raw_landing"

FEEDS = {
    "assets": "csv", "vegetation": "csv", "patrols": "csv", "storm_catalog": "csv",
    "line_sensors": "csv", "lidar_survey": "csv", "pole_inspections": "csv",
    "weather": "csv", "ami_daily": "csv",
    "oms_outages": "json", "scada_events": "json", "line_sensor_events": "json", "asset_changes": "json",
}

# COMMAND ----------

from pyspark.sql import functions as F

results = []
for feed, fmt in FEEDS.items():
    chk = f"{LANDING}/_checkpoints/{feed}"
    reader = (
        spark.readStream.format("cloudFiles")
        .option("cloudFiles.format", fmt)
        .option("cloudFiles.schemaLocation", f"{chk}/schema")
        .option("cloudFiles.inferColumnTypes", "true")
    )
    if fmt == "csv":
        reader = reader.option("header", "true")
    stream = reader.load(f"{LANDING}/{feed}").select(
        "*",
        F.col("_metadata.file_path").alias("_source_file"),
        F.current_timestamp().alias("_ingest_ts"),
    )
    query = (
        stream.writeStream.option("checkpointLocation", f"{chk}/stream")
        .option("mergeSchema", "true")
        .trigger(availableNow=True)
        .toTable(f"{BRONZE}.{feed}_raw")
    )
    query.awaitTermination()
    n = spark.table(f"{BRONZE}.{feed}_raw").count()
    files = spark.table(f"{BRONZE}.{feed}_raw").select("_source_file").distinct().count()
    spark.sql(f"COMMENT ON TABLE {BRONZE}.{feed}_raw IS 'Bronze: raw {feed} feed via Auto Loader ({fmt}), append-only'")
    results.append((f"{BRONZE}.{feed}_raw", fmt, files, n))

display(spark.createDataFrame(results, "table string, format string, files_loaded int, rows long"))

# COMMAND ----------

# MAGIC %md Rerun this notebook without new files and nothing is loaded twice: the checkpoint remembers every file.
