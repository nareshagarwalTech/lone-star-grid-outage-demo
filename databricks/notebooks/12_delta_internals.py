# Databricks notebook source
# MAGIC %md
# MAGIC # 12 - Delta Lake internals: layout, maintenance and open formats
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC Everything runs on copies in `lonestar_dev`, so the Gold tables the dashboard reads are never touched.
# MAGIC
# MAGIC | # | Concept | What you see |
# MAGIC |---|---|---|
# MAGIC | 1 | Small files and **OPTIMIZE + Z-order** | file count before/after, files skipped by a filter |
# MAGIC | 2 | **Liquid clustering** and **CLUSTER BY AUTO** | the modern replacement for partitions and Z-order |
# MAGIC | 3 | **Predictive optimization** | Databricks runs OPTIMIZE/VACUUM/ANALYZE for you |
# MAGIC | 4 | **Deletion vectors** | a DELETE marks rows instead of rewriting files; REORG purges later |
# MAGIC | 5 | **VACUUM** | removes files no version needs (dry run) |
# MAGIC | 6 | **UniForm (Iceberg)** | the same Delta table readable by Iceberg engines |
# MAGIC | 7 | **Photon** | the vectorised engine in the physical plan |
# MAGIC | 8 | **Data skipping & file statistics** | files a filter must read vs skip, before and after Z-order |
# MAGIC | 9 | **ACID & the transaction log** | every commit in `DESCRIBE HISTORY`; a failed write leaves nothing behind |
# MAGIC | 10 | **Schema enforcement & evolution** | a bad append is rejected; `mergeSchema` adds a column on purpose |
# MAGIC | 11 | **Managed vs external tables** | `DESCRIBE EXTENDED` type; DROP deletes managed data but not external files |

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("external_location_url", "")  # e.g. s3://lonestar-external/demo (empty = explain only)
CATALOG = dbutils.widgets.get("catalog")
EXT_URL = dbutils.widgets.get("external_location_url").rstrip("/")
G, DEV = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_dev"
spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DEV} COMMENT 'Dev sandbox for engineering demos (synthetic)'")
results = []


def detail(t):
    d = spark.sql(f"DESCRIBE DETAIL {t}").first()
    return {"files": d.numFiles, "mb": round(d.sizeInBytes / 1e6, 2), "clustering": d.clusteringColumns}


def last_metrics(t):
    return spark.sql(f"DESCRIBE HISTORY {t} LIMIT 1").first().operationMetrics


def note(concept, status, evidence):
    results.append((concept, status, str(evidence)[:300]))
    print(f"{concept}: {status} | {evidence}")

# COMMAND ----------

# MAGIC %md ## 1. Small files, then OPTIMIZE with Z-order

# COMMAND ----------

T1 = f"{DEV}.outage_small_files"
(spark.table(f"{G}.fact_outage").repartition(200)  # simulate a feed that writes many tiny files
 .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(T1))
before = detail(T1)
# Small target file size so the compacted table is still several files and data skipping has something to skip.
spark.sql(f"ALTER TABLE {T1} SET TBLPROPERTIES ('delta.targetFileSize' = '32kb')")
FILTER = {"zone_key": (3, 3), "date_key": (20260101, 20260331)}  # one zone, one quarter


def skipping(t):
    """Files a filter must read vs skip, from each file's min/max (the same statistics Delta keeps per file
    in the transaction log and uses for data skipping)."""
    stats = spark.sql(f"""SELECT _metadata.file_path AS f, min(zone_key) AS zmin, max(zone_key) AS zmax,
                                min(date_key) AS dmin, max(date_key) AS dmax FROM {t} GROUP BY 1""").collect()
    (zlo, zhi), (dlo, dhi) = FILTER["zone_key"], FILTER["date_key"]
    must = [r for r in stats if r.zmax >= zlo and r.zmin <= zhi and r.dmax >= dlo and r.dmin <= dhi]
    return {"files": len(stats), "read": len(must), "skipped": len(stats) - len(must)}


skip_before = skipping(T1)
spark.sql(f"OPTIMIZE {T1} ZORDER BY (date_key, zone_key)")
after = detail(T1)
skip_after = skipping(T1)
note("OPTIMIZE + Z-order", "built", f"files {before['files']} -> {after['files']}; {last_metrics(T1).get('numRemovedFiles')} removed")

# COMMAND ----------

# MAGIC %md ## 2. Liquid clustering and CLUSTER BY AUTO

# COMMAND ----------

T2 = f"{DEV}.outage_liquid"
spark.sql(f"CREATE OR REPLACE TABLE {T2} CLUSTER BY (date_key, zone_key) AS SELECT * FROM {G}.fact_outage")
spark.sql(f"OPTIMIZE {T2}")  # incremental: only re-clusters what changed
note("Liquid clustering", "built", detail(T2))
try:
    spark.sql(f"ALTER TABLE {T2} CLUSTER BY AUTO")  # Databricks picks keys from the query history
    note("CLUSTER BY AUTO", "built", spark.sql(f"SHOW TBLPROPERTIES {T2}")
         .where("key LIKE '%clustering%'").collect())
except Exception as e:
    note("CLUSTER BY AUTO", "not available here", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## 3. Predictive optimization

# COMMAND ----------

try:
    spark.sql(f"ALTER SCHEMA {G} ENABLE PREDICTIVE OPTIMIZATION")
    po = [r for r in spark.sql(f"DESCRIBE SCHEMA EXTENDED {G}").collect()
          if "redictive" in str(r[0])]
    note("Predictive optimization", "built", po)
except Exception as e:
    note("Predictive optimization", "not available here", str(e)[:200])
try:
    display(spark.sql(f"""SELECT table_name, operation_type, operation_status, start_time
        FROM system.storage.predictive_optimization_operations_history
        WHERE catalog_name = '{CATALOG}' ORDER BY start_time DESC LIMIT 20"""))
except Exception as e:
    print("history table not readable yet:", str(e)[:150])

# COMMAND ----------

# MAGIC %md ## 4. Deletion vectors

# COMMAND ----------

T3 = f"{DEV}.outage_dv"
spark.sql(f"""CREATE OR REPLACE TABLE {T3} TBLPROPERTIES ('delta.enableDeletionVectors' = 'true')
              AS SELECT * FROM {G}.fact_outage""")
files_before = detail(T3)["files"]
spark.sql(f"DELETE FROM {T3} WHERE is_late_report")  # e.g. a late-report purge
m = last_metrics(T3)
note("Deletion vectors", "built",
     f"deleted {m.get('numDeletedRows')} rows, DVs added {m.get('numDeletionVectorsAdded')}, "
     f"files rewritten {m.get('numAddedFiles', '0')} (files before {files_before})")
spark.sql(f"REORG TABLE {T3} APPLY (PURGE)")  # rewrite later, off the critical path

# COMMAND ----------

# MAGIC %md ## 5. VACUUM (dry run)

# COMMAND ----------

dry = spark.sql(f"VACUUM {T1} DRY RUN")
note("VACUUM", "built", f"{dry.count()} files older than the 7-day retention would be removed")

# COMMAND ----------

# MAGIC %md ## 6. UniForm: one copy of the data, readable as Iceberg

# COMMAND ----------

T4 = f"{G}.zone_month_iceberg"
try:
    spark.sql(f"""CREATE OR REPLACE TABLE {T4}
        TBLPROPERTIES ('delta.enableDeletionVectors' = 'false', 'delta.enableIcebergCompatV2' = 'true',
                       'delta.universalFormat.enabledFormats' = 'iceberg')
        COMMENT 'Zone-month reliability snapshot exposed to Iceberg clients through UniForm (synthetic)'
        AS SELECT z.zone_name, f.month_key, f.customers_served, f.outages, f.customers_interrupted, f.customer_minutes
           FROM {G}.fact_zone_month f JOIN {G}.dim_zone z USING (zone_key)""")
    props = {r.key: r.value for r in spark.sql(f"SHOW TBLPROPERTIES {T4}").collect()}
    note("UniForm Iceberg", "built", {k: v for k, v in props.items() if "iceberg" in k.lower() or "universal" in k})
except Exception as e:
    note("UniForm Iceberg", "not available here", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## 7. Photon in the physical plan

# COMMAND ----------

plan = spark.sql(f"""EXPLAIN FORMATTED SELECT zone_key, sum(customer_minutes) FROM {G}.fact_outage
                     WHERE date_key >= 20260101 GROUP BY zone_key""").first()[0]
photon_ops = sorted({w for w in plan.replace("(", " ").split() if w.startswith("Photon")})
note("Photon", "built" if photon_ops else "explained", photon_ops or "Photon operators not shown on this compute")

# COMMAND ----------

# MAGIC %md ## 8. Data skipping and file-level statistics
# MAGIC Delta keeps min/max/null counts for each file in the transaction log. A query with a filter on
# MAGIC `zone_key` and `date_key` skips every file whose range can't match. Z-order puts nearby values in the
# MAGIC same files, so far more files can be skipped after it than in the 200 random small files before.

# COMMAND ----------

print(f"filter {FILTER}")
print("before Z-order:", skip_before)
print("after Z-order: ", skip_after)
note("Data skipping", "built",
     f"before Z-order: read {skip_before['read']} of {skip_before['files']} files; "
     f"after: read {skip_after['read']} of {skip_after['files']} (skipped {skip_after['skipped']})")
display(spark.sql(f"""SELECT count(*) AS rows, sum(customer_minutes) AS customer_minutes FROM {T1}
                      WHERE zone_key = 3 AND date_key BETWEEN 20260101 AND 20260331"""))

# COMMAND ----------

# MAGIC %md ## 9. ACID and the transaction log
# MAGIC Every write is one atomic commit (a JSON file in `_delta_log/`). `DESCRIBE HISTORY` reads that log:
# MAGIC version, operation and metrics. A write that fails part-way commits nothing: the CHECK constraint
# MAGIC below rejects the whole INSERT, so the row count doesn't change (atomicity).

# COMMAND ----------

T5 = f"{DEV}.outage_acid"
spark.sql(f"CREATE OR REPLACE TABLE {T5} AS SELECT outage_id, zone_key, duration_min FROM {G}.fact_outage")
spark.sql(f"ALTER TABLE {T5} ADD CONSTRAINT duration_non_negative CHECK (duration_min >= 0)")
rows_before = spark.table(T5).count()
try:
    spark.sql(f"""INSERT INTO {T5} VALUES ('OUT-NEW-1', 1, 30.0), ('OUT-NEW-2', 1, -5.0)""")  # one bad row
    acid = "unexpected: insert succeeded"
except Exception as e:
    acid = f"INSERT of 2 rows rejected ({type(e).__name__}); rows {rows_before} -> {spark.table(T5).count()}"
display(spark.sql(f"DESCRIBE HISTORY {T5}").select("version", "timestamp", "operation", "operationMetrics"))
note("ACID transactions", "built", acid)
note("Transaction log", "built", f"{spark.sql(f'DESCRIBE HISTORY {T5}').count()} commits in _delta_log for {T5}")

# COMMAND ----------

# MAGIC %md ## 10. Schema enforcement and schema evolution
# MAGIC **Enforcement:** an append whose columns or types don't match the table is rejected, so a bad feed can't
# MAGIC corrupt it. **Evolution:** adding a column is a deliberate choice, with `mergeSchema` (or
# MAGIC `ALTER TABLE ADD COLUMNS`). Auto Loader in notebook 01 does the same for new feed columns.

# COMMAND ----------

from pyspark.sql import functions as F

T6 = f"{DEV}.outage_schema"
spark.sql(f"CREATE OR REPLACE TABLE {T6} AS SELECT outage_id, zone_key, duration_min FROM {G}.fact_outage LIMIT 100")
base = spark.table(T6).limit(5)
checks = []
for label, df in [("extra column", base.withColumn("crew_id", F.lit("CREW-07"))),
                  ("wrong type", base.withColumn("duration_min", F.lit("ninety")))]:
    try:
        df.write.mode("append").saveAsTable(T6)
        checks.append(f"{label}: accepted (unexpected)")
    except Exception as e:
        checks.append(f"{label}: rejected ({type(e).__name__})")
note("Schema enforcement", "built", "; ".join(checks))
cols_before = spark.table(T6).columns
(base.withColumn("crew_id", F.lit("CREW-07"))
 .write.mode("append").option("mergeSchema", "true").saveAsTable(T6))
note("Schema evolution", "built", f"columns {cols_before} -> {spark.table(T6).columns} (mergeSchema)")

# COMMAND ----------

# MAGIC %md ## 11. Managed vs external tables
# MAGIC **Managed:** Unity Catalog owns the metadata and the files; DROP deletes both (recoverable for 7 days with
# MAGIC UNDROP). **External:** UC owns only the metadata; the files stay in your own storage path after a DROP.
# MAGIC The external part runs only when an external location URL is passed to this notebook.

# COMMAND ----------

def table_type(t):
    return next((r.data_type for r in spark.sql(f"DESCRIBE TABLE EXTENDED {t}").collect()
                 if r.col_name == "Type"), "?")


note("Managed table", "built", f"{T6}: Type = {table_type(T6)}")
if EXT_URL:
    T7, path = f"{DEV}.outage_external", f"{EXT_URL}/outage_external"
    spark.sql(f"DROP TABLE IF EXISTS {T7}")  # external: the files from an earlier run stay, so clear them too
    try:
        dbutils.fs.rm(path, True)
    except Exception:
        pass
    spark.sql(f"CREATE TABLE {T7} LOCATION '{path}' AS SELECT outage_id, zone_key, duration_min FROM {T6}")
    kind = table_type(T7)
    spark.sql(f"DROP TABLE {T7}")
    left = [f.name for f in dbutils.fs.ls(path)]
    note("External table", "built", f"{T7}: Type = {kind}; after DROP the files remain at {path}: {left[:4]}")
    spark.sql(f"CREATE TABLE IF NOT EXISTS {T7} LOCATION '{path}'")  # re-attach: the data was never lost
else:
    note("External table", "explained", "no external_location_url given; managed tables only in this workspace")

# COMMAND ----------

display(spark.createDataFrame(results, "concept string, status string, evidence string"))
