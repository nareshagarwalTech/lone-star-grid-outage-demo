"""Text-to-SQL for Ask Lone Star Grid: data questions answered by a governed SELECT over the hub's tables.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

The local / Render twin of the Databricks path (Genie, with a governed SQL tool as fallback):
  1. generate  - Claude writes one DuckDB SELECT from a schema-grounded prompt: the allow-listed tables with their
                 columns, business definitions (SAIDI, SAIFI, summer, risk bands) and the data's date range.
  2. validate  - DuckDB's own parser (json_serialize_sql) accepts SELECT statements only, so DDL, DML, PRAGMA,
                 ATTACH, COPY and multi-statement input are rejected before anything runs. Every table reference
                 must be on the allow-list; table functions (read_csv, read_parquet, glob, ...) are rejected.
  3. execute   - on a separate cursor inside a transaction that is always rolled back, with a 3 s interrupt and a
                 200-row cap. DuckDB itself cannot open files or addresses (domain/db.py).
  4. retry     - one retry: a parse, validation or execution error goes back to the model with the failed SQL.
"""
from __future__ import annotations

import json
import re
import threading
import time
from functools import lru_cache
from typing import Any

from pydantic import BaseModel, Field

from . import db, llm, safeguards

ROW_CAP = 200
TIMEOUT_S = 3.0  # the hub has one lock, so a slow query holds up every other page

# schema.table -> what it holds (shown to the model next to the columns)
ALLOWED: dict[tuple[str, str], str] = {
    ("silver", "silver_outages"): "one row per sustained outage (OMS). cause_code is the conformed cause; "
                                  "duration_min in minutes; customers_affected per outage",
    ("silver", "silver_segments"): "the 1,200 network segments: feeder, substation, zone, asset attributes, "
                                   "customers served",
    ("silver", "silver_weather_daily"): "daily weather per zone (observed obs_* and 72h forecast fcst_*); storm_id "
                                        "set on named-storm days",
    ("silver", "silver_events"): "SCADA / sensor events per segment (MOMENTARY, VOLTAGE_DIP, RECLOSER_OP)",
    ("silver", "silver_pole_inspections"): "pole inspection results per segment",
    ("bronze", "bronze_storm_catalog"): "named storms: storm_id, storm_name, start_date, end_date",
    ("gold", "gold_scores"): "the latest 72-hour outage-risk scores per segment (calibrated LightGBM): "
                             "calibrated_prob, band, top_reasons (JSON list of SHAP drivers), expected_customer_impact",
    ("gold", "gold_forecast_scenarios"): "what-if storm forecast scenarios per zone",
}

NOTES = """Business rules (use them):
- The utility is Lone Star Grid, a fictional demo utility. All data is synthetic.
- Outage history covers 2024-12-01 to 2026-11-30. "Today" is 2026-12-01; "last 12 months" means start_ts >= DATE '2025-12-01'.
- Customers served = SUM(customers) from silver.silver_segments (per zone, or overall).
- SAIDI (minutes) = SUM(customers_affected * duration_min) / customers served.
- SAIFI = SUM(customers_affected) / customers served. CAIDI = SAIDI / SAIFI.
- Summer is June to September. Use cause_code (conformed), never cause_raw.
- A segment belongs to a feeder (feeder_id), a feeder to a substation, a substation to a zone. Join outages to segments on segment_id for zone or feeder.
- gold.gold_scores.calibrated_prob is a calibrated 72-hour outage probability: show it as a percentage with 2 decimals. band is Low / Medium / High / Critical.
- Storm days: silver.silver_weather_daily.storm_id, named in bronze.bronze_storm_catalog. Outages during a storm: start_ts between start_date and end_date + 1 day.
- When listing segments, show segment_id with feeder_id and zone."""

SYSTEM = """You write one DuckDB SQL SELECT statement that answers a question about the Lone Star Grid demo data.
Rules:
- Use only the tables listed, always schema-qualified (e.g. silver.silver_outages).
- One SELECT (CTEs allowed). No DDL, DML, PRAGMA, ATTACH, COPY or table functions such as read_csv.
- Name the output columns clearly (snake_case with units, e.g. saidi_min). Round decimals sensibly.
- Order the rows so the answer reads top-down, and add LIMIT 50 unless the question needs every row.
- If the question cannot be answered from these tables, return sql "" and say why in explanation."""

DENY_FUNCTIONS = re.compile(r"^(read_|glob$|getenv$|query$|query_table$|sniff_|parquet_|duckdb_|pragma_|"
                            r"current_setting$|load|install|httpfs|sqlite_|postgres_|mysql_|delta_|iceberg_)", re.I)


class SQLDraft(BaseModel):
    sql: str = Field(description="One DuckDB SELECT statement, or empty when the data cannot answer")
    explanation: str = Field(description="One sentence: what the query computes, or why it cannot")


class SQLRejected(ValueError):
    pass


@lru_cache(maxsize=1)
def schema_prompt() -> str:
    lines = []
    for (schema, table), desc in ALLOWED.items():
        cols = db.query_rows("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema=? "
                             "AND table_name=? AND table_catalog=current_database() ORDER BY ordinal_position", [schema, table])
        if not cols:
            continue
        lines.append(f"{schema}.{table} -- {desc}\n  " + ", ".join(f"{c['column_name']} {c['data_type']}"
                                                                   for c in cols))
    return "TABLES:\n" + "\n".join(lines) + "\n\n" + NOTES


def allowed_tables() -> list[str]:
    return [f"{s}.{t}" for s, t in ALLOWED]


def _walk(node: Any):
    if isinstance(node, dict):
        yield node
        for v in node.values():
            yield from _walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from _walk(v)


def tables_used(sql: str) -> list[str]:
    """The allow-listed tables a validated SELECT reads, as schema.table."""
    with db.locked() as c:
        tree = json.loads(c.execute("SELECT json_serialize_sql(?)", [sql]).fetchone()[0])
    refs = {((n.get("schema_name") or "").lower(), (n.get("table_name") or "").lower())
            for n in _walk(tree) if n.get("type") == "BASE_TABLE"}
    return sorted(f"{s}.{t}" for s, t in refs & set(ALLOWED))


PLAIN_NAME = re.compile(r"[a-z_]\w*", re.I)


def _check(node: Any, ctes: frozenset[str]) -> None:
    """Reject anything outside the allow-list. `ctes` holds only the WITH names visible at this point of the query, as
    DuckDB resolves them: a name defined inside a subquery must not vouch for the same name outside it."""
    if isinstance(node, list):
        for v in node:
            _check(v, ctes)
        return
    if not isinstance(node, dict):
        return
    kind = node.get("type")
    if kind == "TABLE_FUNCTION":
        raise SQLRejected("table functions are not allowed")
    if kind == "BASE_TABLE":
        schema, table = (node.get("schema_name") or "").lower(), (node.get("table_name") or "").lower()
        if node.get("catalog_name"):
            raise SQLRejected("catalog-qualified names are not allowed")
        if (schema or table not in ctes) and (schema, table) not in ALLOWED:
            raise SQLRejected(f"table {schema + '.' if schema else ''}{table} is not on the allow-list "
                              f"({', '.join(allowed_tables())})")
    if node.get("class") == "FUNCTION" and DENY_FUNCTIONS.search(node.get("function_name") or ""):
        raise SQLRejected(f"function {node.get('function_name')} is not allowed")
    if kind == "RECURSIVE_CTE_NODE":  # only a recursive WITH may read its own name
        ctes = ctes | {(node.get("cte_name") or "").lower()}
    cte_map = node.get("cte_map")
    if isinstance(cte_map, dict):
        for entry in cte_map.get("map", []):  # each WITH query sees the ones before it, not itself
            name = entry.get("key") or ""
            if not PLAIN_NAME.fullmatch(name):
                raise SQLRejected("WITH names must be plain words")
            _check(entry.get("value"), ctes)
            ctes = ctes | {name.lower()}
    for k, v in node.items():
        if k != "cte_map":
            _check(v, ctes)


def validate(sql: str) -> str:
    """The statement to run, or SQLRejected. Parsed by DuckDB itself: only SELECT serialises to JSON."""
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise SQLRejected("empty SQL")
    if not safeguards.on("sql_validator"):
        return sql
    if ";" in sql:
        raise SQLRejected("only one statement is allowed")
    with db.locked() as c:
        tree = json.loads(c.execute("SELECT json_serialize_sql(?)", [sql]).fetchone()[0])
    if tree.get("error"):
        raise SQLRejected(f"{tree.get('error_type', 'error')}: {tree.get('error_message', 'not a SELECT')}"[:300])
    if len(tree.get("statements", [])) != 1:
        raise SQLRejected("only one statement is allowed")
    _check(tree, frozenset())
    return sql


def run(sql: str) -> dict:
    """Execute a validated SELECT: separate cursor, rolled-back transaction, 3 s interrupt, 200-row cap."""
    t0 = time.time()
    with db.locked() as conn:
        cur = db.cursor(conn)
        timer = threading.Timer(TIMEOUT_S, cur.interrupt)
        try:
            timer.start()
            cur.execute("BEGIN TRANSACTION")
            res = cur.execute(sql)
            cols = [d[0] for d in res.description]
            rows = res.fetchmany(ROW_CAP + 1)
        finally:
            timer.cancel()
            try:
                cur.execute("ROLLBACK")
            except Exception:
                pass
            cur.close()
    truncated = len(rows) > ROW_CAP
    rows = [[_jsonable(v) for v in r] for r in rows[:ROW_CAP]]
    return {"columns": cols, "rows": rows, "row_count": len(rows), "truncated": truncated,
            "ms": int((time.time() - t0) * 1000)}


def _jsonable(v: Any) -> Any:
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return round(v, 6)
    try:
        return float(v) if hasattr(v, "__float__") and not hasattr(v, "isoformat") else str(v)
    except (TypeError, ValueError):
        return str(v)


def generate(question: str, history: list[dict], failed: dict | None = None) -> tuple[SQLDraft, dict]:
    convo = "\n".join(f"{m['role']}: {m['content'][:400]}" for m in history[-4:])
    user = (schema_prompt() + "\n\n" + (f"CONVERSATION SO FAR:\n{convo}\n\n" if convo else "")
            + f"QUESTION: {question}")
    if failed:
        user += (f"\n\nYOUR PREVIOUS SQL FAILED.\nSQL:\n{failed['sql']}\nERROR: {failed['error']}\n"
                 "Fix it and return the corrected SELECT.")
    return llm.structured(SQLDraft, SYSTEM, user, tier="main")


def result_preview(result: dict, n: int = 50) -> str:
    """Rows as compact JSON for the answer-writing prompt."""
    return json.dumps({"columns": result["columns"], "rows": result["rows"][:n], "row_count": result["row_count"],
                       "truncated": result["truncated"]}, default=str)


def rows_equal(a: dict, b: dict, tol: float = 1e-6) -> bool:
    """Execution accuracy: same multiset of rows, ignoring column names and row order, numbers to a tolerance."""
    def norm(res: dict) -> list[tuple]:
        out = []
        for r in res["rows"]:
            out.append(tuple(round(float(v), 2) if isinstance(v, (int, float)) and not isinstance(v, bool)
                             else str(v) for v in r))
        return sorted(out, key=repr)

    if len(a["columns"]) != len(b["columns"]) or a["row_count"] != b["row_count"]:
        return False
    return norm(a) == norm(b)
