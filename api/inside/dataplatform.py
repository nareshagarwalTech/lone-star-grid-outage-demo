"""The layer "Data platform": how data is loaded, checked, kept, traced, protected and paid for.

Values come from the app's own tables. The small labs (loading a file twice, a stream with late events, masked columns)
run in a throwaway in-memory database or in plain Python and change nothing. Slow measurements are saved in
dataplatform_experiments.json (made by dataplatform_experiments.py), and the page labels them as saved.
The Databricks side of each comparison is code in databricks/. This server is not connected to Databricks.
"""
from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

from domain import db, hub, model, scoring, text_to_sql
from domain.features import FEATURE_NAMES
from domain.generators import AS_OF_DATE, N_DAYS

TODAY = pd.Timestamp(AS_OF_DATE)
SAVED = json.loads(Path(__file__).with_name("dataplatform_experiments.json").read_text())
CAPACITY = 96  # lines the crews can visit in one day, as in the Model training layer


def _rows(sql: str, params: list | None = None) -> list[dict]:
    return json.loads(db.query_df(sql, params).to_json(orient="records", date_format="iso"))


# ------------------------------------------------------------------ the overview

# Each checked table: the raw table, the cleaned table, and what one row is.
PAIRS = [("bronze_ami_daily", "silver_ami_daily"), ("bronze_scada_events", "silver_events"),
         ("bronze_line_sensor_events", "silver_sensor_events"), ("bronze_oms_outages", "silver_outages"),
         ("bronze_lidar_survey", "silver_lidar"), ("bronze_pole_inspections", "silver_pole_inspections")]

# Feed, table, the column that says when it happened, and the column its delay is counted from.
FEEDS = [("Line sensor events", "bronze_line_sensor_events", "event_ts", "event_ts"), ("Breaker events", "bronze_scada_events", "event_ts", "event_ts"),
         ("Outages", "bronze_oms_outages", "start_ts", "end_ts"), ("Smart meter totals", "bronze_ami_daily", "read_date", "read_date"),
         ("Weather", "bronze_weather", "obs_date", "obs_date"), ("Pole inspections", "bronze_pole_inspections", "inspection_date", "inspection_date"),
         ("Laser surveys", "bronze_lidar_survey", "survey_date", "survey_date")]


def reconciled() -> list[dict]:
    """Every raw row must be found again, cleaned or set aside. `unexplained` is what neither side accounts for."""
    held = {r["source_table"]: r["n"] for r in _rows("SELECT source_table, COUNT(*) AS n FROM silver.silver_quarantine GROUP BY 1")}
    out = []
    for raw, clean in PAIRS:
        a, b = (int(db.scalar(f"SELECT COUNT(*) FROM {t}")) for t in (f"bronze.{raw}", f"silver.{clean}"))
        out.append({"raw_table": raw, "clean_table": clean, "raw": a, "clean": b, "held": held.get(raw, 0), "unexplained": a - b - held.get(raw, 0)})
    return out


def arrivals() -> list[dict]:
    """How long each feed takes to arrive, and how much of it happened before today but arrived today or later."""
    out = []
    for name, table, happened, done in FEEDS:
        r = db.query_rows(f"""SELECT COUNT(*) AS rows, MEDIAN(EPOCH(ingested_at - {done})) AS usual_s, MAX(EPOCH(ingested_at - {done})) AS longest_s,
            COUNT(*) FILTER ({happened} < ? AND ingested_at > ?) AS after, COUNT(*) FILTER ({happened} < ? AND ingested_at = ?) AS at_midnight
            FROM bronze.{table}""", [TODAY] * 4)[0]
        out.append({"feed": name, "table": table} | {k: float(v) if k.endswith("_s") else int(v) for k, v in r.items()})
    return out


def _raw_against_clean() -> dict:
    """The same two questions asked of the raw rows and of the cleaned rows."""
    since = TODAY - pd.Timedelta(days=365)
    count = "SELECT segment_id, COUNT(*) AS n FROM {} WHERE start_ts >= ?{} GROUP BY 1"
    raw = db.query_df(count.format("bronze.bronze_oms_outages", ""), [since]).set_index("segment_id").n
    clean = db.query_df(count.format("silver.silver_outages", " AND start_ts < ?"), [since, TODAY]).set_index("segment_id").n
    both = pd.concat([raw.rename("raw"), clean.rename("clean")], axis=1).fillna(0).astype(int)
    wrong = both[both.raw != both.clean]
    known = {r["segment_id"] for r in db.query_rows("SELECT segment_id FROM silver.silver_segments")}
    causes = db.query_rows("""SELECT (SELECT COUNT(DISTINCT cause_raw) FROM bronze.bronze_oms_outages) AS raw,
                                     (SELECT COUNT(DISTINCT cause_code) FROM silver.silver_outages) AS clean""")[0]
    return {"rows_raw": int(raw.sum()), "rows_clean": int(clean.sum()), "lines_wrong": int(len(wrong)),
            "lines_unknown": int(sum(s not in known for s in wrong.index)), "causes_raw": int(causes["raw"]), "causes_clean": int(causes["clean"]),
            "spellings": [r["cause_raw"] for r in db.query_rows("SELECT DISTINCT cause_raw FROM silver.silver_outages WHERE cause_code='VEGETATION' ORDER BY 1")],
            "examples": [{"segment_id": s, "raw": int(r.raw), "clean": int(r.clean)} for s, r in wrong.head(4).iterrows()]}


def overview() -> dict:
    counts = hub.table_counts()
    tier = lambda t: sum(r["rows"] for r in counts if r["tier"] == t)  # noqa: E731
    feeds = arrivals()
    trail = _rows("SELECT ts, kind, actor FROM meta.audit_log ORDER BY audit_id DESC LIMIT 8")
    return {
        "today": str(TODAY.date()), "seed": int(db.get_state("active_seed", "42") or 42),
        "rows": {t: tier(t) for t in ("bronze", "silver", "gold")}, "held": int(db.scalar("SELECT COUNT(*) FROM silver.silver_quarantine")),
        "file_bytes": db.DB_PATH.stat().st_size if db.DB_PATH.exists() else None,
        "raw_or_clean": _raw_against_clean(), "reconciled": reconciled(), "arrivals": feeds,
        "rules": _rows("SELECT source_table, reason_code, COUNT(*) AS rows FROM silver.silver_quarantine GROUP BY ALL ORDER BY 1, 2"),
        "rows_a_day": round(sum(f["rows"] for f in feeds) / N_DAYS), "lines": int(db.scalar("SELECT COUNT(*) FROM silver.silver_segments")),
        "sql_tables": len(text_to_sql.ALLOWED), "all_tables": int(db.scalar("SELECT COUNT(*) FROM duckdb_tables() WHERE database_name = current_database()")),
        "audit": {"rows": int(db.scalar("SELECT COUNT(*) FROM meta.audit_log")), "newest": trail,
                  "actors": _rows("SELECT actor, COUNT(*) AS n FROM meta.audit_log GROUP BY 1 ORDER BY 2 DESC LIMIT 6")},
        "saved": SAVED, "saved_fits": SAVED["raw_rows"] == tier("bronze") and SAVED["seed"] == int(db.get_state("active_seed", "42") or 42),
    }


# ------------------------------------------------------------------ loading a file again

COLUMNS = "outage_id, start_ts, end_ts, customers_affected"
WAYS = {
    "append": ["INSERT INTO kept SELECT * FROM delivery"],
    "exact": ["INSERT INTO kept SELECT * FROM delivery", f"CREATE OR REPLACE TABLE kept AS SELECT {COLUMNS}, ANY_VALUE(file) AS file FROM kept GROUP BY ALL"],
    "replace": ["CREATE OR REPLACE TABLE kept AS SELECT * FROM delivery"],
    "files": ["INSERT INTO kept SELECT * FROM delivery WHERE file NOT IN (SELECT file FROM files_read)", "INSERT INTO files_read SELECT DISTINCT file FROM delivery"],
    "first": ["INSERT INTO kept SELECT * FROM delivery d WHERE NOT EXISTS (SELECT 1 FROM kept k WHERE k.outage_id = d.outage_id)"],
    "merge": ["MERGE INTO kept k USING delivery d ON k.outage_id = d.outage_id\nWHEN MATCHED THEN UPDATE SET *\nWHEN NOT MATCHED THEN INSERT *"],
}
DELIVERIES = ["same", "renamed", "corrected", "next"]


def _deliveries() -> tuple[list[tuple], dict[str, list[tuple]]]:
    """Real outages as two files: the first, and what may come after it."""
    found = [tuple(r) for r in db.query_df("""SELECT outage_id, start_ts::TIMESTAMP AS a, end_ts::TIMESTAMP AS b, customers_affected FROM silver.silver_outages
                                              WHERE NOT is_late ORDER BY start_ts DESC LIMIT 5""").astype(object).itertuples(index=False)]
    found = [(i, pd.Timestamp(a).to_pydatetime(), pd.Timestamp(b).to_pydatetime(), int(c)) for i, a, b, c in found][::-1]
    a, rest = found[:3], found[3:]
    later = (*a[1][:2], a[1][2] + timedelta(hours=2), a[1][3])  # the crew closed this one two hours later than first reported
    name = lambda rows, file: [(*r, file) for r in rows]  # noqa: E731
    return name(a, "monday.json"), {"same": name(a, "monday.json"), "renamed": name(a, "monday-copy.json"),
                                    "corrected": name([a[0], later, a[2]], "tuesday.json"), "next": name([a[2], *rest], "tuesday.json")}


def reload() -> dict:
    """Every way of loading, tried on every second delivery, in a database that exists only for this request."""
    first, second = _deliveries()
    grid = {}
    con = duckdb.connect(":memory:", config={"threads": 1, "memory_limit": "32MB"})
    try:
        shape = "(outage_id VARCHAR, start_ts TIMESTAMP, end_ts TIMESTAMP, customers_affected INTEGER, file VARCHAR)"
        for what, rows in second.items():
            right = {r[0]: r[:4] for r in [*first, *rows]}  # the newest version of every outage, once
            for way, sql in WAYS.items():
                con.execute(f"CREATE OR REPLACE TABLE kept {shape}")
                con.execute("CREATE OR REPLACE TABLE files_read (file VARCHAR)")
                for delivery in (first, rows):
                    con.execute(f"CREATE OR REPLACE TABLE delivery {shape}")
                    con.executemany("INSERT INTO delivery VALUES (?, ?, ?, ?, ?)", delivery)
                    for s in sql:
                        con.execute(s)
                kept = con.execute(f"SELECT {COLUMNS} FROM kept ORDER BY start_ts, end_ts").fetchall()
                ids = [k[0] for k in kept]
                grid[f"{way}|{what}"] = {
                    "rows": [{"outage_id": k[0], "start_ts": k[1].isoformat(), "end_ts": k[2].isoformat(), "customers_affected": k[3],
                              "problem": "twice" if ids.count(k[0]) > 1 else "old" if k != right[k[0]] else None} for k in kept],
                    "extra": len(ids) - len(set(ids)), "lost": len(set(right) - set(ids)),
                    "old": sum(ids.count(k[0]) == 1 and k != right[k[0]] for k in kept)}
    finally:
        con.close()
    said = lambda rows: [{"outage_id": r[0], "start_ts": r[1].isoformat(), "end_ts": r[2].isoformat(), "customers_affected": r[3], "file": r[4]} for r in rows]  # noqa: E731
    return {"first": said(first), "second": {k: said(v) for k, v in second.items()}, "sql": {k: ";\n".join(v) for k, v in WAYS.items()}, "grid": grid}


# ------------------------------------------------------------------ a stream with late events

# The four files of databricks/notebooks/28_streaming_watermarks.py: zone, hour, minute. A test compares them with the notebook.
ZONES = ["North", "Central", "South"]
DROPS = [[(ZONES[i % 3], 10, m) for i, m in enumerate(range(0, 60, 4))], [(ZONES[i % 3], 11, m) for i, m in enumerate(range(0, 60, 5))],
         [("North", 11, 40), ("North", 10, 50)], [(ZONES[i % 3], 13, m) for i, m in enumerate(range(0, 12, 3))]]
WINDOW = 15
_clock = lambda m: f"{m // 60:02d}:{m % 60:02d}"  # noqa: E731


def stream(wait: int) -> dict:
    """Spark's rule by hand. The limit is the newest event seen in earlier files minus the wait. An event is too late
    when its whole window lies before the limit. After each file the limit moves on, and windows before it are final."""
    newest, limit, open_, files, final = None, None, {}, [], []
    for n, drop in enumerate(DROPS, 1):
        events = []
        for zone, h, m in drop:
            at = h * 60 + m
            start = at // WINDOW * WINDOW
            dropped = limit is not None and start + WINDOW <= limit
            if not dropped:
                open_[start] = open_.get(start, 0) + 1
            events.append({"zone": zone, "at": _clock(at), "window": f"{_clock(start)} to {_clock(start + WINDOW)}", "dropped": dropped,
                           "late_by": max(0, newest - at) if newest is not None else 0})
        before = limit
        newest = max([newest or 0, *(h * 60 + m for _, h, m in drop)])
        limit = max(limit or 0, newest - wait)
        closed = sorted(s for s in open_ if s + WINDOW <= limit)
        final += [{"window": f"{_clock(s)} to {_clock(s + WINDOW)}", "count": open_.pop(s), "after_file": n} for s in closed]
        files.append({"file": n, "events": events, "limit_before": None if before is None else _clock(before), "newest": _clock(newest),
                      "limit": _clock(limit), "closed": len(closed), "dropped": sum(e["dropped"] for e in events)})
    return {"wait": wait, "files": files, "final": final, "open": [{"window": f"{_clock(s)} to {_clock(s + WINDOW)}", "count": c} for s, c in sorted(open_.items())],
            "events": sum(map(len, DROPS)), "counted": sum(f["count"] for f in final), "waiting": sum(open_.values()), "dropped": sum(f["dropped"] for f in files)}


# ------------------------------------------------------------------ records that arrived late


def _known(frame: pd.DataFrame) -> pd.DataFrame:
    """The same facts, using only inspections and outages that had arrived before today."""
    f = frame.set_index("segment_id").copy()
    poles = db.query_df("""SELECT segment_id, ARG_MAX(min_remaining_strength_pct, inspection_date) AS v FROM bronze.bronze_pole_inspections
        WHERE ingested_at < ? AND inspection_date < ? AND min_remaining_strength_pct BETWEEN 0 AND 100 GROUP BY 1""", [TODAY, TODAY]).set_index("segment_id").v
    f["pole_min_strength_pct"] = poles.reindex(f.index).fillna(100.0)
    out = db.query_df("""SELECT segment_id, MAX(start_ts)::DATE AS last, COUNT(*) FILTER (start_ts >= ?) AS n FROM silver.silver_outages
        WHERE ingested_at < ? GROUP BY 1""", [TODAY - pd.Timedelta(days=365), TODAY]).set_index("segment_id")
    f["outages_12m"] = out.n.reindex(f.index).fillna(0).astype(float)
    f["days_since_last_outage"] = (TODAY - pd.to_datetime(out["last"])).dt.days.clip(upper=730).reindex(f.index).fillna(730).astype(float)
    f["feeder_outage_rate_12m"] = f.groupby("feeder_id").outages_12m.transform("mean").round(4)
    return f.reset_index()


def _chance(frame: pd.DataFrame) -> np.ndarray:
    art = model.load()
    return art["iso"].predict(art["champion"].predict(frame[FEATURE_NAMES].astype(float)))


def late(day: str) -> dict:
    """Records that happened before today and arrived later, the value the app used, the value known then, and both chances."""
    used = scoring.build_scoring_frame(day)
    known = _known(used)
    p, q = _chance(used), _chance(known)
    rank = lambda v: set(used.segment_id.values[np.argsort(-v, kind="stable")[:CAPACITY]])  # noqa: E731
    records = _rows("""SELECT 'pole' AS kind, segment_id, inspection_date AS happened, ingested_at AS arrived FROM bronze.bronze_pole_inspections
                         WHERE inspection_date < ? AND ingested_at >= ? AND min_remaining_strength_pct BETWEEN 0 AND 100
                       UNION ALL SELECT 'outage', segment_id, start_ts, ingested_at FROM silver.silver_outages WHERE ingested_at >= ? ORDER BY 1 DESC, 2""", [TODAY] * 3)
    at = {s: i for i, s in enumerate(used.segment_id)}
    for r in records:
        i, c = at[r["segment_id"]], "pole_min_strength_pct" if r["kind"] == "pole" else "outages_12m"
        r |= {"used": float(used[c].iat[i]), "known": float(known[c].iat[i]), "chance_used": float(p[i]), "chance_known": float(q[i])}
    return {"day": day, "records": records, "lines_changed": int((np.abs(p - q) > 1e-9).sum()), "capacity": CAPACITY, "list_changed": len(rank(p) - rank(q))}


# ------------------------------------------------------------------ one number back to its raw rows

# What each Gold table is made from (domain/hub.py). A test reads the code and compares.
FACT_TABLES = ["silver_segments", "silver_events", "silver_outages", "silver_ami_daily", "silver_trims", "silver_patrols", "silver_sensor_events",
               "silver_line_sensors", "silver_lidar", "silver_pole_inspections", "silver_weather_daily"]


def lineage(segment_id: str) -> dict | None:
    """The 12-month outage count of one line, down to its raw rows, and then everything one of those rows touches."""
    fact = db.query_rows("SELECT feeder_id, outages_12m FROM gold.gold_segment_features WHERE segment_id=?", [segment_id])
    if not fact:
        return None
    since = TODAY - pd.Timedelta(days=365)
    clean = _rows("""SELECT outage_id, start_ts, end_ts, cause_code, is_late FROM silver.silver_outages WHERE segment_id=? AND start_ts >= ? AND start_ts < ?
                     ORDER BY start_ts DESC""", [segment_id, since, TODAY])
    raw = _rows("""SELECT outage_id, start_ts, end_ts, cause_raw, ingested_at, source_system FROM bronze.bronze_oms_outages WHERE segment_id=? AND start_ts >= ?
                   ORDER BY start_ts DESC""", [segment_id, since])
    held = _rows("""SELECT raw_key, reason_code FROM silver.silver_quarantine WHERE source_table='bronze_oms_outages'
                    AND json_extract_string(raw_payload, '$.segment_id')=? AND json_extract_string(raw_payload, '$.start_ts')::TIMESTAMP >= ?""", [segment_id, since])
    on = None
    if clean:
        start = pd.Timestamp(clean[0]["start_ts"]).normalize()
        n = db.query_rows("""SELECT COUNT(*) FILTER (segment_id=$1 AND as_of_date > $2) AS facts, COUNT(*) FILTER (feeder_id=$3 AND as_of_date > $2) AS neighbours,
            COUNT(*) FILTER (segment_id=$1 AND label=1 AND as_of_date BETWEEN $2 - INTERVAL 2 DAY AND $2) AS answers FROM gold.gold_training_set""",
                          [segment_id, start, fact[0]["feeder_id"]])[0]
        lines = int(db.scalar("SELECT COUNT(*) FROM gold.gold_segment_features WHERE feeder_id=?", [fact[0]["feeder_id"]]))
        on = {"outage_id": clean[0]["outage_id"], "feeder_id": fact[0]["feeder_id"], "lines": lines} | {k: int(v) for k, v in n.items()}
    return {"segment_id": segment_id, "number": int(fact[0]["outages_12m"]), "clean": clean, "raw": raw, "held": held, "touches": on,
            "since": str(since.date()), "fact_tables": FACT_TABLES}


def lineage_lines() -> list[str]:
    """Lines worth tracing: first those with a raw copy in the last year, then those with the most outages."""
    return [r["segment_id"] for r in db.query_rows("""SELECT segment_id FROM silver.silver_outages o LEFT JOIN (SELECT raw_key FROM silver.silver_quarantine
        WHERE source_table='bronze_oms_outages' AND reason_code='DUPLICATE_NATURAL_KEY') q ON q.raw_key = o.outage_id WHERE start_ts >= ?
        GROUP BY 1 ORDER BY COUNT(q.raw_key) DESC, COUNT(*) DESC, 1 LIMIT 8""", [TODAY - pd.Timedelta(days=365)])]


# ------------------------------------------------------------------ who sees which rows and columns

# The bodies of the two Unity Catalog functions in databricks/notebooks/05_governance.py. A test compares them with the notebook.
MASK = "CASE WHEN is_account_group_member('lonestar_pii_readers') THEN v ELSE concat(repeat('*', greatest(length(v) - 4, 0)), right(v, 4)) END"
ROW_FILTER = "is_account_group_member('lonestar_all_zones') OR zone IN ('Bayou North', 'Gulf Coast East', 'Clear Lake')"
GROUPS = ["lonestar_pii_readers", "lonestar_all_zones"]
# Made-up accounts in the notebook's format. None is a real person.
ACCOUNTS = [("ACCT-0101-001", "Bayou North", "Avery Calloway", "(713) 555-0114", "812 Mesquite Trail", None),
            ("ACCT-0244-003", "Clear Lake", "Jordan Westfall", "(713) 555-0172", "4107 Pecan Grove", "MEDICAL_BASELINE"),
            ("ACCT-0388-002", "Gulf Coast East", "Riley Thornton", "(713) 555-0109", "2950 Sabine St", None),
            ("ACCT-0702-004", "Katy Prairie", "Morgan Ashford", "(713) 555-0151", "633 Bluebonnet Ln", "DIALYSIS_CENTER"),
            ("ACCT-0915-001", "Katy Prairie", "Casey Marlowe", "(713) 555-0186", "7421 Live Oak Dr", None)]


def seen_by(groups: list[str]) -> dict:
    """The two rules run on the sample accounts, for someone in these groups."""
    con = duckdb.connect(":memory:", config={"threads": 1, "memory_limit": "32MB"})
    try:
        con.execute("CREATE TABLE a (account_id VARCHAR, zone VARCHAR, customer_name VARCHAR, phone VARCHAR, service_address VARCHAR, critical_site_type VARCHAR)")
        con.executemany("INSERT INTO a VALUES (?, ?, ?, ?, ?, ?)", ACCOUNTS)
        mine = ", ".join(f"'{g}'" for g in GROUPS if g in groups)
        con.execute(f"CREATE MACRO is_account_group_member(g) AS list_contains([{mine}]::VARCHAR[], g)")
        con.execute(f"CREATE MACRO mask_pii(v) AS {MASK}")
        cur = con.execute(f"""SELECT account_id, zone, mask_pii(customer_name) AS customer_name, mask_pii(phone) AS phone, service_address, critical_site_type
                              FROM a WHERE {ROW_FILTER} ORDER BY account_id""")
        names = [d[0] for d in cur.description]
        return {"groups": [g for g in GROUPS if g in groups], "rows": [dict(zip(names, r)) for r in cur.fetchall()], "all": len(ACCOUNTS), "mask": MASK, "row_filter": ROW_FILTER}
    finally:
        con.close()


__all__ = ["late", "lineage", "lineage_lines", "overview", "reload", "seen_by", "stream"]
