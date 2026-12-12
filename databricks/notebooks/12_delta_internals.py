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

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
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
spark.sql(f"OPTIMIZE {T1} ZORDER BY (date_key, zone_key)")
after = detail(T1)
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

display(spark.createDataFrame(results, "concept string, status string, evidence string"))
