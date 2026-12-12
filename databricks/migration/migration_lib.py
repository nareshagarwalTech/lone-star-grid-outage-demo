"""Incremental "SQL Server / Azure Data Explorer -> Delta" migration helpers.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

The pattern migrates one table at a time with no downtime:

  1. initial load   snapshot the source at a known high-water mark (SQL Server: max LSN; ADX: max ingestion_time)
  2. incremental    apply only what changed since the mark: SQL Server CDC change rows (insert / update / delete)
                    via MERGE, or ADX's append-only extents via an insert-only MERGE on ingestion_time
  3. dual run       source and Delta both stay live; each round compares row counts, an order-independent
                    checksum and a per-key hash diff (missing, extra, mismatched rows), and logs the result
  4. cutover        after N consecutive clean rounds a flag flips and the consumer view, which readers always
                    query, is re-pointed from the legacy source to the Delta table (atomic, no reader change)
  5. rollback       re-point the view back; the legacy source keeps running during the rollback window

Without a real SQL Server the source is simulated in UC schema `lonestar_legacy` with SQL Server's CDC shape
(`__$start_lsn`, `__$seqval`, `__$operation` 1=delete 2=insert 3=before update 4=after update). With Lakehouse
Federation the same code reads `<foreign_catalog>.cdc.dbo_InspectionFindings_CT` instead (see README).
The SQL builders are pure functions, unit-tested off-cluster.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta

# Column maps are (legacy name, Delta name, Delta type). Consumers see the Delta names in both phases.
TABLES: dict[str, dict] = {
    "inspection_findings": {
        "pattern": "sqlserver_cdc",
        "source": "mssql_dbo_inspection_findings",
        "changes": "mssql_cdc_dbo_inspection_findings_ct",
        "target": "lonestar_maint_silver.inspection_findings",
        "view": "lonestar_maint_gold.v_inspection_findings",
        "key": ["finding_id"],
        "partition": "date_trunc('MONTH', inspected_ts)",
        "cols": [("FindingID", "finding_id", "BIGINT"), ("AssetNum", "asset_id", "STRING"),
                 ("SegmentID", "segment_id", "STRING"), ("InspectedOn", "inspected_ts", "TIMESTAMP"),
                 ("InspectorID", "inspector_id", "STRING"), ("FindingCode", "finding_code", "STRING"),
                 ("Severity", "severity", "INT"), ("Notes", "notes", "STRING")],
    },
    "feeder_telemetry": {
        "pattern": "adx_append",
        "source": "adx_feeder_telemetry",
        "target": "lonestar_maint_silver.feeder_telemetry",
        "view": "lonestar_maint_gold.v_feeder_telemetry",
        "key": ["feeder_id", "reading_ts"],
        "partition": "date_trunc('DAY', reading_ts)",
        "watermark": "ingestion_time",
        "cols": [("FeederId", "feeder_id", "STRING"), ("Timestamp", "reading_ts", "TIMESTAMP"),
                 ("LoadMW", "load_mw", "DOUBLE"), ("VoltagePu", "voltage_pu", "DOUBLE")],
    },
}
FINDING_CODES = ["POLE_ROT", "CROSSARM_CRACK", "INSULATOR_CHIP", "GUY_SLACK", "VEG_ENCROACH", "TX_LEAK",
                 "ARRESTER_FAIL", "GROUND_MISSING"]


# ------------------------------------------------------------------ pure SQL builders
def select_as_target(cfg: dict, source_ref: str) -> str:
    """Project a legacy table onto the Delta column names and types (used by the view and validation).

    ADX extents can be ingested twice (retries, replays), so its logical content is the DISTINCT rows."""
    cols = ", ".join(f"CAST(`{src}` AS {typ}) AS {dst}" for src, dst, typ in cfg["cols"])
    distinct = "DISTINCT " if cfg["pattern"] == "adx_append" else ""
    return f"SELECT {distinct}{cols} FROM {source_ref}"


def row_hash_expr(cfg: dict) -> str:
    """Deterministic per-row hash over every business column, in a fixed order, NULL-safe."""
    parts = ", ".join(f"coalesce(CAST({dst} AS STRING), '<null>')" for _, dst, _ in cfg["cols"])
    return f"xxhash64({parts})"


def checksum_sql(cfg: dict, relation: str) -> str:
    """Row count plus an order-independent checksum (sum of row hashes as DECIMAL, so no overflow)."""
    return (f"SELECT count(*) AS n, CAST(coalesce(sum(CAST({row_hash_expr(cfg)} AS DECIMAL(38,0))), 0) AS STRING) "
            f"AS checksum FROM ({relation})")


def key_diff_sql(cfg: dict, src_relation: str, tgt_relation: str) -> str:
    """Missing, extra and changed keys between source and target (full outer join on the key + row hash)."""
    keys = cfg["key"]
    on = " AND ".join(f"s.{k} <=> t.{k}" for k in keys)
    h = row_hash_expr(cfg)
    return f"""
    WITH s AS (SELECT {', '.join(keys)}, {h} AS h FROM ({src_relation})),
         t AS (SELECT {', '.join(keys)}, {h} AS h FROM ({tgt_relation}))
    SELECT count_if(t.h IS NULL) AS missing_in_target, count_if(s.h IS NULL) AS extra_in_target,
           count_if(s.h IS NOT NULL AND t.h IS NOT NULL AND s.h <> t.h) AS mismatched
    FROM s FULL OUTER JOIN t ON {on}"""


def cdc_merge_sql(cfg: dict, changes_ref: str, target_ref: str, after_lsn: int) -> str:
    """Apply SQL Server CDC rows after a given LSN: last change per key wins; op 1 deletes, 2/4 upsert."""
    keys = cfg["key"]
    proj = ", ".join(f"CAST(`{src}` AS {typ}) AS {dst}" for src, dst, typ in cfg["cols"])
    cols = [dst for _, dst, _ in cfg["cols"]]
    on = " AND ".join(f"t.{k} = c.{k}" for k in keys)
    sets = ", ".join(f"t.{c} = c.{c}" for c in cols if c not in keys)
    return f"""
    MERGE INTO {target_ref} t
    USING (
      SELECT * EXCEPT (rn) FROM (
        SELECT {proj}, `__$operation` AS op, `__$start_lsn` AS lsn,
               row_number() OVER (PARTITION BY {', '.join(f'CAST(`{s}` AS {ty})' for s, d, ty in cfg['cols'] if d in keys)}
                                  ORDER BY `__$start_lsn` DESC, `__$seqval` DESC) AS rn
        FROM {changes_ref} WHERE `__$start_lsn` > {int(after_lsn)} AND `__$operation` <> 3)
      WHERE rn = 1) c
    ON {on}
    WHEN MATCHED AND c.op = 1 THEN DELETE
    WHEN MATCHED AND c.op IN (2, 4) THEN UPDATE SET {sets}
    WHEN NOT MATCHED AND c.op IN (2, 4) THEN INSERT ({', '.join(cols)}) VALUES ({', '.join('c.' + c for c in cols)})"""


def append_merge_sql(cfg: dict, source_ref: str, target_ref: str, after_watermark: str) -> str:
    """ADX-style append-only source: take extents ingested after the watermark; insert-only MERGE dedupes replays."""
    keys = cfg["key"]
    proj = ", ".join(f"CAST(`{src}` AS {typ}) AS {dst}" for src, dst, typ in cfg["cols"])
    cols = [dst for _, dst, _ in cfg["cols"]]
    on = " AND ".join(f"t.{k} = c.{k}" for k in keys)
    return f"""
    MERGE INTO {target_ref} t
    USING (SELECT DISTINCT {proj} FROM {source_ref} WHERE `{cfg['watermark']}` > TIMESTAMP'{after_watermark}') c
    ON {on}
    WHEN NOT MATCHED THEN INSERT ({', '.join(cols)}) VALUES ({', '.join('c.' + c for c in cols)})"""


# ------------------------------------------------------------------ simulated legacy systems (Spark)
def create_legacy_sources(spark, catalog: str, seed: int = 7) -> None:
    """Simulated SQL Server (CDC enabled) and ADX tables in `<catalog>.lonestar_legacy`."""
    legacy = f"{catalog}.lonestar_legacy"
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS {legacy} COMMENT 'Simulated legacy SQL Server and ADX sources for the "
              f"migration demo (synthetic; stands in for a federated foreign catalog)'")
    rng = random.Random(seed)
    segs = [r[0] for r in spark.sql(f"SELECT segment_id FROM {catalog}.lonestar_silver.segments ORDER BY 1").collect()]
    t0 = datetime(2023, 1, 1)
    rows = []
    for fid in range(1, 8001):
        seg = rng.choice(segs)
        rows.append((fid, f"TX-{seg.split('-')[-1]}-01", seg, t0 + timedelta(minutes=rng.randint(0, 60 * 24 * 700)),
                     f"INSP-{rng.randint(1, 40):03d}", rng.choice(FINDING_CODES), rng.randint(1, 5),
                     rng.choice(["", "Photo attached", "Recheck next cycle", "Crew notified", "Minor"])))
    spark.createDataFrame(rows, "FindingID BIGINT, AssetNum STRING, SegmentID STRING, InspectedOn TIMESTAMP, "
                                "InspectorID STRING, FindingCode STRING, Severity INT, Notes STRING") \
        .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{legacy}.mssql_dbo_inspection_findings")
    # CDC change table, empty at enablement; sys max LSN = 1000 when the snapshot is taken.
    spark.sql(f"""CREATE OR REPLACE TABLE {legacy}.mssql_cdc_dbo_inspection_findings_ct (
        `__$start_lsn` BIGINT, `__$seqval` BIGINT, `__$operation` INT, FindingID BIGINT, AssetNum STRING,
        SegmentID STRING, InspectedOn TIMESTAMP, InspectorID STRING, FindingCode STRING, Severity INT,
        Notes STRING) COMMENT 'Shape of SQL Server cdc.dbo_InspectionFindings_CT'""")
    spark.sql(f"CREATE OR REPLACE TABLE {legacy}.mssql_sys_max_lsn AS SELECT CAST(1000 AS BIGINT) AS max_lsn")
    spark.sql(f"""CREATE OR REPLACE TABLE {legacy}.adx_feeder_telemetry
      COMMENT 'Shape of an ADX FeederTelemetry table (append-only extents with ingestion_time())' AS
      WITH f AS (SELECT DISTINCT feeder_id FROM {catalog}.lonestar_silver.segments),
           t AS (SELECT explode(sequence(TIMESTAMP'2026-11-27 00:00:00', TIMESTAMP'2026-11-29 23:45:00',
                                         INTERVAL 15 MINUTES)) AS ts)
      SELECT feeder_id AS FeederId, ts AS `Timestamp`,
             round(3 + 4 * pmod(hash(feeder_id), 100) / 100 + 1.5 * sin(hour(ts) / 24 * 6.283), 3) AS LoadMW,
             round(0.97 + pmod(hash(feeder_id, ts), 600) / 10000, 4) AS VoltagePu,
             ts + INTERVAL 2 MINUTES AS ingestion_time
      FROM f CROSS JOIN t""")


def apply_legacy_changes(spark, catalog: str, table: str, round_no: int, seed: int = 7, cdc_gap: bool = False) -> dict:
    """One round of live source activity on one legacy table while it migrates (the source is never paused)."""
    legacy = f"{catalog}.lonestar_legacy"
    now = datetime(2026, 11, 30, 8) + timedelta(hours=round_no)
    if table == "feeder_telemetry":
        return _adx_append(spark, legacy, round_no, now)
    rng = random.Random(seed * 100 + round_no)
    lsn = spark.sql(f"SELECT max_lsn FROM {legacy}.mssql_sys_max_lsn").first()[0]
    base = f"{legacy}.mssql_dbo_inspection_findings"
    max_id = spark.sql(f"SELECT max(FindingID) FROM {base}").first()[0]
    ids = [r[0] for r in spark.sql(f"SELECT FindingID FROM {base} ORDER BY rand({seed + round_no}) LIMIT 400").collect()]
    upd, dels = ids[:150], ids[150:180]
    ins = list(range(max_id + 1, max_id + 201))
    segs = [r[0] for r in spark.sql(f"SELECT segment_id FROM {catalog}.lonestar_silver.segments").collect()]
    ins_rows = []
    for i in ins:
        seg = rng.choice(segs)
        ins_rows.append((i, f"TX-{seg.split('-')[-1]}-01", seg, now - timedelta(minutes=rng.randint(0, 600)),
                         f"INSP-{rng.randint(1, 40):03d}", rng.choice(FINDING_CODES), rng.randint(1, 5), "New"))
    spark.createDataFrame(ins_rows, spark.table(base).schema).createOrReplaceTempView("ins_rows")
    spark.sql(f"INSERT INTO {base} SELECT * FROM ins_rows")
    spark.sql(f"""INSERT INTO {legacy}.mssql_cdc_dbo_inspection_findings_ct
                  SELECT {lsn} + 1 + FindingID - {max_id + 1}, 1, 2, * FROM ins_rows""")
    lsn += len(ins) + 1
    id_list = ",".join(map(str, upd))
    # SQL Server writes a before (3) and after (4) image for each update.
    spark.sql(f"""INSERT INTO {legacy}.mssql_cdc_dbo_inspection_findings_ct
                  SELECT {lsn}, 1, 3, * FROM {base} WHERE FindingID IN ({id_list})""")
    spark.sql(f"UPDATE {base} SET Severity = least(5, Severity + 1), Notes = 'Severity raised r{round_no}' "
              f"WHERE FindingID IN ({id_list})")
    spark.sql(f"""INSERT INTO {legacy}.mssql_cdc_dbo_inspection_findings_ct
                  SELECT {lsn}, 2, 4, * FROM {base} WHERE FindingID IN ({id_list})""")
    lsn += 1
    del_list = ",".join(map(str, dels))
    spark.sql(f"""INSERT INTO {legacy}.mssql_cdc_dbo_inspection_findings_ct
                  SELECT {lsn}, 1, 1, * FROM {base} WHERE FindingID IN ({del_list})""")
    spark.sql(f"DELETE FROM {base} WHERE FindingID IN ({del_list})")
    gap = []
    if cdc_gap:  # e.g. the capture job was stopped during SQL Server maintenance: changes with no CDC rows
        gap = ids[180:183]
        spark.sql(f"UPDATE {base} SET Notes = 'Edited while CDC capture was stopped' "
                  f"WHERE FindingID IN ({','.join(map(str, gap))})")
    spark.sql(f"UPDATE {legacy}.mssql_sys_max_lsn SET max_lsn = {lsn}")
    return {"inserted": len(ins), "updated": len(upd), "deleted": len(dels), "cdc_gap_rows": len(gap),
            "max_lsn": lsn}


def _adx_append(spark, legacy: str, round_no: int, now: datetime) -> dict:
    """ADX: a new extent with one more hour of readings. Its event time is hours older than its ingestion time
    (late data), which is why the incremental filter uses ingestion_time, not the reading timestamp. The extent
    also replays the previous hour's last reading, which the insert-only MERGE must not duplicate."""
    spark.sql(f"""INSERT INTO {legacy}.adx_feeder_telemetry
      WITH f AS (SELECT DISTINCT FeederId FROM {legacy}.adx_feeder_telemetry),
           t AS (SELECT explode(sequence(TIMESTAMP'2026-11-30 00:00:00' + make_interval(0, 0, 0, 0, {round_no - 1}),
                                         TIMESTAMP'2026-11-30 00:45:00' + make_interval(0, 0, 0, 0, {round_no - 1}),
                                         INTERVAL 15 MINUTES)) AS ts)
      SELECT FeederId, ts, round(3 + 1.5 * sin(hour(ts) / 24 * 6.283) + pmod(hash(FeederId), 300) / 100, 3),
             round(0.97 + pmod(hash(FeederId, ts), 600) / 10000, 4), TIMESTAMP'{now:%Y-%m-%d %H:%M:%S}'
      FROM f CROSS JOIN t""")
    spark.sql(f"""INSERT INTO {legacy}.adx_feeder_telemetry
      SELECT FeederId, `Timestamp`, LoadMW, VoltagePu, TIMESTAMP'{now:%Y-%m-%d %H:%M:%S}'
      FROM {legacy}.adx_feeder_telemetry
      WHERE `Timestamp` = (SELECT max(`Timestamp`) FROM {legacy}.adx_feeder_telemetry
                           WHERE ingestion_time < TIMESTAMP'{now:%Y-%m-%d %H:%M:%S}')
        AND ingestion_time < TIMESTAMP'{now:%Y-%m-%d %H:%M:%S}'""")
    n = spark.sql(f"SELECT count(*) FROM {legacy}.adx_feeder_telemetry "
                  f"WHERE ingestion_time = TIMESTAMP'{now:%Y-%m-%d %H:%M:%S}'").first()[0]
    return {"extent_rows": n, "includes_replayed_rows": True}
