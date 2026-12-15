# Databricks notebook source
# MAGIC %md
# MAGIC # 28 - Structured Streaming: breaker events, late data, watermarks and checkpoints
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC SCADA breaker trips arrive as small JSON files. A Structured Streaming query counts trips per zone in
# MAGIC 15-minute windows. Files arrive in four drops, and two events in the third drop are late:
# MAGIC
# MAGIC | Drop | Events | What it shows |
# MAGIC |---|---|---|
# MAGIC | 1 | 10:00–10:59 | first micro-batch; watermark becomes 10:59 − 30 min |
# MAGIC | 2 | 11:00–11:59 | watermark moves to 11:29; windows ending before it are final and written |
# MAGIC | 3 | one event at 11:40 (late but inside the watermark), one at 10:50 (too late) | 11:40 is counted, 10:50 is dropped |
# MAGIC | 4 | 13:00–13:10 | moves the watermark on, so the remaining windows are written |
# MAGIC
# MAGIC Each drop is processed with `trigger(availableNow=True)` and the query stops; the **checkpoint** keeps the
# MAGIC files already read, the window state and the watermark between runs. Rerunning with no new files adds
# MAGIC nothing (**exactly-once** into Delta). A fresh checkpoint would read every file again and double count.
# MAGIC
# MAGIC Not the same thing: the migration job's "high watermark" (notebook 21) is the last key copied from a
# MAGIC source table. A streaming watermark is how long to wait for late events before closing a window.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
DEV = f"{CATALOG}.lonestar_dev"
spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DEV} COMMENT 'Dev sandbox for engineering demos (synthetic)'")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {DEV}.stream_landing COMMENT 'Breaker-event drops for the watermark demo (synthetic)'")
ROOT = f"/Volumes/{CATALOG}/lonestar_dev/stream_landing"
LAND, CHK = f"{ROOT}/breaker_events", f"{ROOT}/_checkpoints/breaker_windows"
SINK = f"{DEV}.breaker_trips_15min"

import json

from pyspark.sql import functions as F

results = []


def note(concept, status, evidence):
    results.append((concept, status, str(evidence)[:300]))
    print(f"{concept}: {status} | {evidence}")


# Start clean so the demo is repeatable.
for p in (LAND, f"{ROOT}/_checkpoints"):
    try:
        dbutils.fs.rm(p, True)
    except Exception:
        pass
spark.sql(f"DROP TABLE IF EXISTS {SINK}")
dbutils.fs.mkdirs(LAND)

# COMMAND ----------

ZONES = ["North", "Central", "South"]


def drop(n, events):
    """Write one file of breaker events (zone, minute of the day) into the landing folder."""
    rows = [{"event_id": f"BRK-{n}-{i:03d}", "zone": z, "event_ts": f"2026-12-14T{h:02d}:{m:02d}:00",
             "event_type": "BREAKER_TRIP"} for i, (z, h, m) in enumerate(events)]
    dbutils.fs.put(f"{LAND}/drop_{n}.json", "\n".join(json.dumps(r) for r in rows), True)
    return len(rows)


SCHEMA = "event_id STRING, zone STRING, event_ts TIMESTAMP, event_type STRING"


def run_stream(checkpoint, sink):
    """One availableNow run: read new files, window by 15 min with a 30 min watermark, append final windows."""
    events = (spark.readStream.format("cloudFiles").option("cloudFiles.format", "json")
              .schema(SCHEMA).load(LAND))
    windows = (events.withWatermark("event_ts", "30 minutes")
               .groupBy(F.window("event_ts", "15 minutes"), "zone")
               .agg(F.count("*").alias("trips"), F.collect_list("event_id").alias("event_ids")))
    q = (windows.writeStream.outputMode("append").option("checkpointLocation", checkpoint)
         .trigger(availableNow=True).toTable(sink))
    q.awaitTermination()
    # Progress is a dict on older runtimes and a StreamingQueryProgress object (with .json) on newer ones.
    progress = [p if isinstance(p, dict) else json.loads(p.json) for p in (q.recentProgress or [])]
    dropped = sum(op.get("numRowsDroppedByWatermark", 0)
                  for p in progress for op in (p.get("stateOperators") or []))
    marks = [p.get("eventTime", {}).get("watermark") for p in progress if p.get("eventTime")]
    return {"batches": len(progress), "dropped_by_watermark": dropped, "watermark": marks[-1] if marks else None}

# COMMAND ----------

# MAGIC %md ## Drops 1 and 2: on-time events

# COMMAND ----------

log = []
log.append(("drop 1", drop(1, [(ZONES[i % 3], 10, m) for i, m in enumerate(range(0, 60, 4))]),
            run_stream(CHK, SINK)))
log.append(("drop 2", drop(2, [(ZONES[i % 3], 11, m) for i, m in enumerate(range(0, 60, 5))]),
            run_stream(CHK, SINK)))
for r in log:
    print(r)
display(spark.table(SINK).orderBy("window"))

# COMMAND ----------

# MAGIC %md ## Drop 3: two late events
# MAGIC The watermark is now about 11:25 (latest event 11:55 minus 30 minutes). The 11:40 event belongs to a
# MAGIC window that is still open, so it is counted. The 10:50 event belongs to a window that closed long ago,
# MAGIC so the query drops it instead of changing a result it already wrote.

# COMMAND ----------

log.append(("drop 3 (late)", drop(3, [("North", 11, 40), ("North", 10, 50)]), run_stream(CHK, SINK)))
log.append(("drop 4", drop(4, [(ZONES[i % 3], 13, m) for i, m in enumerate(range(0, 12, 3))]),
            run_stream(CHK, SINK)))
for r in log:
    print(r)
sink = spark.table(SINK)
ids = {e for r in sink.select("event_ids").collect() for e in r.event_ids}
late_in, late_out = "BRK-3-000" in ids, "BRK-3-001" in ids
note("Structured Streaming", "built", f"{len(log)} availableNow runs of one Auto Loader query, "
     f"{sink.count()} final 15-min windows in {SINK}")
note("Watermarking", "built", f"30-min watermark: late 11:40 event counted={late_in}, too-late 10:50 event "
     f"counted={late_out}; dropped by watermark per run {[r[2]['dropped_by_watermark'] for r in log]}")
display(sink.orderBy("window"))

# COMMAND ----------

# MAGIC %md ## Checkpoints and exactly-once
# MAGIC Run the same query again with no new files: the checkpoint says every file was read, so nothing is
# MAGIC added. Then point a copy of the query at a **new, empty** checkpoint: it has no memory and reads all four
# MAGIC files again. That is why a checkpoint must never be deleted or shared between queries.

# COMMAND ----------

before = spark.table(SINK).count()
rerun = run_stream(CHK, SINK)
after = spark.table(SINK).count()
note("Checkpoints", "built", f"rerun with the same checkpoint: {rerun['batches']} batch(es), rows {before} -> {after}")

SCRATCH, CHK2 = f"{DEV}.breaker_trips_fresh_checkpoint", f"{ROOT}/_checkpoints/fresh"
spark.sql(f"DROP TABLE IF EXISTS {SCRATCH}")
run_stream(CHK2, SCRATCH)
files_seen = spark.read.format("json").schema(SCHEMA).load(LAND).count()
note("Exactly-once", "built", f"same checkpoint: no duplicates ({after} windows). A fresh checkpoint re-read all "
     f"{files_seen} events from scratch into {SCRATCH} - the duplicates a lost checkpoint would cause")

# COMMAND ----------

display(spark.createDataFrame(results, "concept string, status string, evidence string"))
