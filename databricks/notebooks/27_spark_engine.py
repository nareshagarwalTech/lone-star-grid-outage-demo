# Databricks notebook source
# MAGIC %md
# MAGIC # 27 - Inside the engine: Spark SQL, Catalyst, AQE, Tungsten/Photon, caching and the cluster
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The same notebook runs on two kinds of compute, and records what each one shows:
# MAGIC
# MAGIC | # | Concept | Serverless (job `spark_engine_tour`) | Classic job cluster (job `spark_engine_classic`) |
# MAGIC |---|---|---|---|
# MAGIC | 1 | **Magic commands** | `%md`, `%sql`, `%python`, `%fs` cells in one notebook | same |
# MAGIC | 2 | **Spark SQL vs DataFrame API** | one query written both ways, same optimized plan | same |
# MAGIC | 3 | **Catalyst optimizer** | parsed → analyzed → optimized → physical plan | same |
# MAGIC | 4 | **Adaptive Query Execution** | `AdaptiveSparkPlan` in the plan | plus the final re-optimized plan after the run |
# MAGIC | 5 | **Tungsten / Photon** | Photon operators | `WholeStageCodegen` (Photon off on this cluster) |
# MAGIC | 6 | **Caching** | refused (serverless manages its own cache) | `.cache()` timing, then `unpersist()` |
# MAGIC | 7 | **Driver and workers** | managed by Databricks | executors, cores, task parallelism |
# MAGIC | 8 | **Job cluster, autoscaling, spot** | n/a | autoscale range, resize events, spot vs on-demand nodes |
# MAGIC
# MAGIC Nothing here writes to the Gold tables. Results land in `lonestar_dev.engine_evidence`.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
G, DEV = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_dev"
spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DEV} COMMENT 'Dev sandbox for engineering demos (synthetic)'")

import time

results = []


def note(concept, status, evidence):
    results.append((concept, status, str(evidence)[:300]))
    print(f"{concept}: {status} | {evidence}")


# Classic clusters expose the SparkContext; serverless (Spark Connect) does not.
try:
    sc = spark.sparkContext
    CLASSIC = True
except Exception:
    sc, CLASSIC = None, False
COMPUTE = "classic job cluster" if CLASSIC else "serverless"
print("compute:", COMPUTE)

# COMMAND ----------

# MAGIC %md ## 1. Magic commands
# MAGIC A notebook has one default language (Python here). A magic command on the first line of a cell switches
# MAGIC that cell: `%sql`, `%python`, `%scala`, `%r`, `%md` for text, `%fs` for files, `%sh` for the driver's
# MAGIC shell, `%pip` for libraries and `%run` to include another notebook. The next two cells are SQL and files.

# COMMAND ----------

# MAGIC %sql
# MAGIC -- A SQL cell inside a Python notebook: zones by outage minutes this year
# MAGIC SELECT z.zone_name, round(sum(f.customer_minutes) / 1e6, 2) AS customer_minutes_m
# MAGIC FROM IDENTIFIER(:catalog || '.lonestar_gold.fact_outage') f
# MAGIC JOIN IDENTIFIER(:catalog || '.lonestar_gold.dim_zone') z USING (zone_key)
# MAGIC WHERE f.date_key >= 20260101
# MAGIC GROUP BY z.zone_name ORDER BY customer_minutes_m DESC

# COMMAND ----------

# MAGIC %fs ls /Volumes/workspace/lonestar_bronze/raw_landing/

# COMMAND ----------

# MAGIC %python
# MAGIC # Back to Python explicitly (the default, so %python is optional here).
# MAGIC note("Magic commands", "built", "%md, %sql, %fs and %python cells ran in one notebook")

# COMMAND ----------

# MAGIC %md ## 2. Spark SQL and the DataFrame API compile to the same plan

# COMMAND ----------

from pyspark.sql import functions as F

QUERY = f"""SELECT z.zone_name, sum(f.customer_minutes) AS customer_minutes
FROM {G}.fact_outage f JOIN {G}.dim_zone z ON f.zone_key = z.zone_key
WHERE f.date_key >= 20260101 GROUP BY z.zone_name"""
df_sql = spark.sql(QUERY)
df_api = (spark.table(f"{G}.fact_outage").where(F.col("date_key") >= 20260101)
          .join(spark.table(f"{G}.dim_zone"), "zone_key")
          .groupBy("zone_name").agg(F.sum("customer_minutes").alias("customer_minutes")))


def plan(query, mode="EXTENDED"):
    return spark.sql(f"EXPLAIN {mode} {query}").first()[0]


def optimized(text):
    """The '== Optimized Logical Plan ==' section of an EXPLAIN EXTENDED."""
    return text.split("== Optimized Logical Plan ==")[1].split("== Physical Plan ==")[0]


same = sorted(df_sql.collect()) == sorted(df_api.collect())
note("Spark SQL", "built", f"SQL and DataFrame versions return identical rows: {same} "
     f"({df_sql.count()} zones); both go through the same Catalyst optimizer")

# COMMAND ----------

# MAGIC %md ## 3. Catalyst: four plans for one query
# MAGIC 1. **Parsed** (unresolved) logical plan: the SQL as a tree, names not checked yet.
# MAGIC 2. **Analyzed**: tables and columns resolved against Unity Catalog.
# MAGIC 3. **Optimized**: rules rewrite it: the date filter is pushed into the scan, only the needed columns
# MAGIC    are read (column pruning), constants are folded.
# MAGIC 4. **Physical**: the join and aggregation strategies that will actually run.

# COMMAND ----------

ext = plan(QUERY)
sections = [s.split("\n")[0].strip("= ") for s in ext.split("\n== ")]
print(ext[:4000])
opt = optimized(ext)
pushed = "date_key" in opt and ("Filter" in opt or "PushedFilters" in ext)
note("Catalyst optimizer", "built",
     f"plans: {[s for s in sections if s]}; filter pushed toward the scan: {pushed}")

# COMMAND ----------

# MAGIC %md ## 4. Adaptive Query Execution (AQE)
# MAGIC AQE re-plans at each shuffle using real statistics from the stages that already ran: it coalesces small
# MAGIC shuffle partitions, switches a sort-merge join to a broadcast join when one side turns out small, and
# MAGIC splits skewed partitions. The plan says `AdaptiveSparkPlan isFinalPlan=false` before the query runs.

# COMMAND ----------

formatted = plan(QUERY, "FORMATTED")
try:
    aqe_on = spark.conf.get("spark.sql.adaptive.enabled")
except Exception:
    aqe_on = "true (managed)"
aqe = {"enabled": aqe_on, "in_plan": "AdaptiveSparkPlan" in formatted}
if CLASSIC:
    # After an action, the same DataFrame's executed plan is the final, re-optimized one.
    df_sql.collect()
    final = df_sql._jdf.queryExecution().executedPlan().toString()
    aqe["final_plan"] = "isFinalPlan=true" in final
    aqe["coalesced_or_broadcast"] = any(k in final for k in ("AQEShuffleRead", "CustomShuffleReader",
                                                             "BroadcastHashJoin", "coalesced"))
    print(final[:3000])
note("Adaptive Query Execution", "built", aqe)

# COMMAND ----------

# MAGIC %md ## 5. Tungsten and Photon
# MAGIC **Tungsten** is Spark's memory and CPU layer: off-heap binary rows and whole-stage code generation
# MAGIC (operators fused into one generated Java function, shown as `WholeStageCodegen` / `*(n)` in the plan).
# MAGIC **Photon** is Databricks' vectorized C++ engine that replaces those operators when it is on, as it
# MAGIC always is on serverless. The classic job cluster runs with Photon off, so its plan shows Tungsten.

# COMMAND ----------

photon_ops = sorted({w for w in formatted.replace("(", " ").split() if w.startswith("Photon")})
codegen = "WholeStageCodegen" in formatted or "*(" in formatted
if photon_ops:
    note("Photon", "built", f"{COMPUTE}: {photon_ops[:6]}")
if codegen:
    note("Tungsten (whole-stage codegen)", "built", f"{COMPUTE}: WholeStageCodegen stages in the physical plan")
if not photon_ops and not codegen:
    note("Tungsten / Photon", "explained", f"{COMPUTE}: neither shown in this plan")

# COMMAND ----------

# MAGIC %md ## 6. Caching
# MAGIC `df.cache()` keeps a DataFrame in executor memory after its first use, so repeated joins skip the scan.
# MAGIC It only pays off when the same data is reused, and it uses memory the job could need: unpersist after.
# MAGIC Separately, the **disk cache** keeps copies of remote Parquet files on the workers' local SSDs
# MAGIC automatically. Serverless and SQL warehouses manage caching themselves and refuse `cache()`.

# COMMAND ----------

base = (spark.table(f"{G}.fact_outage").join(spark.table(f"{G}.dim_zone"), "zone_key")
        .join(spark.table(f"{G}.dim_cause"), "cause_key"))


def timed(df):
    t = time.time()
    df.groupBy("zone_name", "cause_group").agg(F.sum("customer_minutes")).collect()
    return round(time.time() - t, 2)


try:
    cached = base.cache()
    first = timed(cached)          # fills the cache
    second = timed(cached)         # served from memory
    level = str(cached.storageLevel)
    cached.unpersist()
    try:
        disk = spark.conf.get("spark.databricks.io.cache.enabled")
    except Exception:
        disk = "n/a"
    note("Caching", "built", f"{COMPUTE}: first pass {first}s fills the cache, second {second}s from memory; "
         f"storage level {level}; unpersisted. Disk cache enabled: {disk}")
except Exception as e:
    note("Caching", "explained", f"{COMPUTE} refused cache(): {type(e).__name__}: {str(e)[:120]}")

# COMMAND ----------

# MAGIC %md ## 7. Driver and workers
# MAGIC The **driver** runs this notebook, builds the plans and schedules tasks. **Workers** run executors, and
# MAGIC each executor core runs one task (one partition) at a time. A wide shuffle makes the parallelism visible.

# COMMAND ----------

wide = (spark.range(0, 60_000_000, numPartitions=96)
        .withColumn("segment", F.col("id") % 1200)
        .groupBy("segment").agg(F.count("*").alias("n"), F.avg("id").alias("avg_id")))
t = time.time()
n_groups = wide.count()
secs = round(time.time() - t, 1)
if CLASSIC:
    executors = sc._jsc.sc().getExecutorMemoryStatus().size() - 1  # minus the driver
    note("Driver and workers", "built", f"driver + {executors} executor(s), default parallelism "
         f"{sc.defaultParallelism}; 96 tasks -> {n_groups} groups in {secs}s")
else:
    note("Driver and workers", "built", f"serverless: Databricks sizes the workers; 96 tasks -> {n_groups} groups in {secs}s")

# COMMAND ----------

# MAGIC %md ## 8. Job cluster, autoscaling and spot instances (classic only)
# MAGIC The `spark_engine_classic` job creates its own **job cluster**, which exists only for this run and
# MAGIC terminates after it, at the lower Jobs Compute price. It **autoscales** between 1 and 3 workers when tasks
# MAGIC queue up. The driver is on-demand (`first_on_demand: 1`) and the workers are **spot** instances with
# MAGIC fallback to on-demand if AWS reclaims them. An **interactive** (all-purpose) cluster, by contrast, stays
# MAGIC up for people to work on until it auto-terminates.

# COMMAND ----------

if CLASSIC:
    from databricks.sdk import WorkspaceClient

    w = WorkspaceClient()
    cid = spark.conf.get("spark.databricks.clusterUsageTags.clusterId")
    c = w.clusters.get(cid)
    source = c.cluster_source.value if c.cluster_source else "?"
    auto = c.autoscale.as_dict() if c.autoscale else {"num_workers": c.num_workers}
    avail = c.aws_attributes.availability.value if c.aws_attributes and c.aws_attributes.availability else "?"
    note("Job cluster", "built", f"cluster {c.cluster_name} source={source} runtime {c.spark_version} "
         f"node {c.node_type_id}; terminates when the run ends")
    note("Auto-scaling", "built", f"range {auto}")
    events = [e for e in w.clusters.events(cluster_id=cid, limit=50)]
    resizes = [(e.type.value, (e.details.target_num_workers if e.details else None)) for e in events
               if e.type and e.type.value in ("RESIZING", "UPSIZE_COMPLETED", "NODES_LOST", "AUTOSCALING_STATS_REPORT")]
    note("Auto-scaling events", "built", resizes[:8] or "no resize needed on this run")
    spot = [bool(getattr(getattr(e, "node_aws_attributes", None), "is_spot", False)) for e in (c.executors or [])]
    drv = c.driver.node_aws_attributes.is_spot if c.driver and c.driver.node_aws_attributes else None
    note("Spot instances", "built", f"availability {avail}; driver spot={drv}; workers spot={spot}")
else:
    note("Job cluster / autoscaling / spot", "explained", "serverless run: see the spark_engine_classic job")

# COMMAND ----------

ev = spark.createDataFrame([(COMPUTE, *r) for r in results], "compute string, concept string, status string, evidence string")
(ev.withColumn("run_ts", F.current_timestamp())
 .write.mode("append").option("mergeSchema", "true").saveAsTable(f"{DEV}.engine_evidence"))
display(ev)
