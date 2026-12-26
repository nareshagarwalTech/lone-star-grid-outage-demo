"""Layer 6, outage data: one record followed from the raw feed to the model's facts, and the raw rows behind each fact.

Everything is read from the tables as they are now. The checks and windows repeat the rules of domain/hub.py, and tests
compare them with what the pipeline stored.
"""
from __future__ import annotations

import json

import pandas as pd

from domain import db, hub, playground
from domain.features import BY_NAME
from domain.generators import AS_OF_DATE

TODAY = pd.Timestamp(AS_OF_DATE)
SHOWN = 12  # raw rows sent per fact

CHECKS = [("DUPLICATE_NATURAL_KEY", "Not a copy of an earlier row"), ("UNKNOWN_SEGMENT", "The line exists"),
          ("NEGATIVE_DURATION", "It ends after it starts"), ("FUTURE_TIMESTAMP", "It starts before today")]


def _rows(sql: str, params: list) -> list[dict]:
    return json.loads(db.query_df(sql, params).to_json(orient="records", date_format="iso"))


# ------------------------------------------------------------------ one record from start to end


def examples() -> list[dict]:
    """One outage of each kind, picked from the tables, so a new seed picks new ones."""
    def first(sql: str) -> str | None:
        return db.scalar(sql)

    bad = "SELECT MIN(raw_key) FROM silver.silver_quarantine WHERE source_table='bronze_oms_outages' AND reason_code="
    found = [
        ("cleaned", first("""SELECT outage_id FROM silver.silver_outages WHERE segment_id='SEG-0702' AND NOT is_late
                             AND UPPER(TRIM(cause_raw)) <> cause_code ORDER BY start_ts DESC LIMIT 1""")),
        ("late", first("SELECT MIN(outage_id) FROM silver.silver_outages WHERE is_late")),
        ("copy", first(bad + "'DUPLICATE_NATURAL_KEY'")), ("line", first(bad + "'UNKNOWN_SEGMENT'")),
        ("ends", first(bad + "'NEGATIVE_DURATION'")), ("future", first(bad + "'FUTURE_TIMESTAMP'")),
    ]
    return [{"kind": k, "id": i} for k, i in found if i]


def record(outage_id: str) -> dict | None:
    """The raw rows with this id, each check, what was stored, and every place the outage is counted."""
    raw = _rows("SELECT * FROM bronze.bronze_oms_outages WHERE outage_id=?", [outage_id])
    if not raw:
        return None
    stored = _rows("SELECT * FROM silver.silver_outages WHERE outage_id=?", [outage_id])
    held = _rows("""SELECT reason_code, quarantined_at, raw_payload FROM silver.silver_quarantine
                    WHERE source_table='bronze_oms_outages' AND raw_key=?""", [outage_id])
    stopped = {h["reason_code"] for h in held}
    checks, ended = [], False
    for code, label in CHECKS:
        failed = code in stopped
        # A copy is set aside while the first row goes on. Any other failure ends the record's way.
        checks.append({"id": code, "label": label, "state": "not_reached" if ended else "failed" if failed else "passed"})
        ended = ended or (failed and code != "DUPLICATE_NATURAL_KEY")
    out = {"id": outage_id, "raw": raw, "checks": checks, "held": held, "stored": stored[0] if stored else None, "used": None}
    if stored:
        s = stored[0]
        start = pd.Timestamp(s["start_ts"]).tz_localize(None).normalize()
        taught = _rows("""SELECT as_of_date, label, storm_id FROM gold.gold_training_set WHERE segment_id=? AND as_of_date BETWEEN ? AND ?
                          ORDER BY as_of_date""", [s["segment_id"], start - pd.Timedelta(days=2), start])
        fact = _rows("SELECT outages_12m, days_since_last_outage FROM gold.gold_segment_features WHERE segment_id=?", [s["segment_id"]])[0]
        out["used"] = {"segment_id": s["segment_id"], "days_ago": int((TODAY - start).days), "in_last_year": int((TODAY - start).days) <= 365,
                       "outages_12m": fact["outages_12m"], "days_since_last_outage": fact["days_since_last_outage"], "training_rows": taught}
    return out


def tables() -> dict:
    """Row counts per tier, and how many rows were set aside for each reason."""
    file = db.DB_PATH
    return {"tables": hub.table_counts(), "file_bytes": file.stat().st_size if file.is_file() else None, "today": str(TODAY.date()),
            "held": db.query_rows("""SELECT source_table, reason_code, COUNT(*) AS rows FROM silver.silver_quarantine
                                     GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2""")}


# ------------------------------------------------------------------ the rows behind a fact

#            fact: (table, date column, days back or None for "the latest row", shown columns, how the rows become the fact)
FACTS: dict[str, tuple[str, str, int | None, str, str]] = {
    "outages_12m": ("silver.silver_outages", "start_ts", 365, "outage_id, start_ts, cause_code, customers_affected", "count"),
    "days_since_last_outage": ("silver.silver_outages", "start_ts", None, "outage_id, start_ts, cause_code", "days"),
    "momentaries_7d": ("silver.silver_events", "event_ts", 7, "event_id, event_ts, duration_s, voltage_pu", "count"),
    "momentaries_30d": ("silver.silver_events", "event_ts", 30, "event_id, event_ts, duration_s, voltage_pu", "count"),
    "momentaries_90d": ("silver.silver_events", "event_ts", 90, "event_id, event_ts, duration_s, voltage_pu", "count"),
    "sensor_anomalies_30d": ("silver.silver_sensor_events", "event_ts", 30, "sensor_event_id, event_ts, event_type, magnitude", "count"),
    "ami_blink_rate_30d": ("silver.silver_ami_daily", "read_date", 30, "read_date, blink_count, last_gasp_count", "blink_count / 30"),
    "ami_last_gasp_30d": ("silver.silver_ami_daily", "read_date", 30, "read_date, blink_count, last_gasp_count", "last_gasp_count"),
    "pole_min_strength_pct": ("silver.silver_pole_inspections", "inspection_date", None,
                              "inspection_date, poles_inspected, poles_rejected, min_remaining_strength_pct", "min_remaining_strength_pct"),
    "lidar_min_clearance_ft": ("silver.silver_lidar", "survey_date", None, "survey_date, min_clearance_ft, spans_encroaching", "min_clearance_ft"),
    "years_since_trim": ("silver.silver_trims", "trim_date", None, "trim_date", "years"),
}
NONE_FOUND = {"days_since_last_outage": 730.0, "pole_min_strength_pct": 100.0, "lidar_min_clearance_ft": 25.0}


def _where(fact: str) -> tuple[str, list]:
    table, day, window, _, _ = FACTS[fact]
    momentary = " AND event_type='MOMENTARY'" if table == "silver.silver_events" else ""
    since = [TODAY - pd.Timedelta(days=window)] if window else []
    return f"FROM {table} WHERE segment_id=? AND {day} < ?{f' AND {day} >= ?' if window else ''}{momentary}", [TODAY, *since]


def _worked_out(fact: str, segment_id: str) -> tuple[float | None, int]:
    """The fact worked out again from the cleaned rows, and how many rows went into it."""
    _, day, window, _, how = FACTS[fact]
    where, params = _where(fact)
    n = int(db.scalar(f"SELECT COUNT(*) {where}", [segment_id, *params]))
    if how == "count":
        return float(n), n
    if window:
        column = how.split(" / ")[0]
        total = float(db.scalar(f"SELECT SUM({column}) {where}", [segment_id, *params]) or 0)
        return total / (window if "/" in how else 1), n
    if n == 0:
        return NONE_FOUND.get(fact), 0
    last = db.query_rows(f"SELECT * {where} ORDER BY {day} DESC LIMIT 1", [segment_id, *params])[0]
    days = (TODAY - pd.Timestamp(last[day]).normalize()).days
    return (float(min(days, 730)) if how == "days" else days / 365 if how == "years" else float(last[how])), 1


def facts(segment_id: str) -> dict | None:
    """The stored facts of one line that come from dated rows, each beside the same fact worked out again."""
    stored = db.query_rows("SELECT * FROM gold.gold_segment_features WHERE segment_id=?", [segment_id])
    if not stored:
        return None
    out = []
    for f, (table, _, window, _, how) in FACTS.items():
        again, n = _worked_out(f, segment_id)
        out.append({"id": f, "label": BY_NAME[f].label, "stored": round(float(stored[0][f]), 4), "again": None if again is None else round(again, 4),
                    "table": table, "days": window, "how": how, "rows": n})
    return {"segment_id": segment_id, "today": str(TODAY.date()), "facts": out, "segments": [s["segment_id"] for s in playground.segments()]}


def fact_rows(segment_id: str, fact: str) -> dict | None:
    """The newest cleaned rows behind one fact."""
    if fact not in FACTS:
        return None
    _, day, window, columns, _ = FACTS[fact]
    where, params = _where(fact)
    sql = f"SELECT {columns} {where} ORDER BY {day} DESC LIMIT {SHOWN if window else 1}"
    return {"fact": fact, "sql": sql, "values": [segment_id, *(str(p) for p in params)], "rows": _rows(sql, [segment_id, *params])}
