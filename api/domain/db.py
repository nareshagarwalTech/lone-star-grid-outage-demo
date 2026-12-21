"""Centralized DuckDB access.

All reads and writes go through one process-wide connection guarded by a single
re-entrant lock so FastAPI's threadpool never touches DuckDB concurrently, and
schema rebuilds can't interleave with scoring writes.
"""
from __future__ import annotations

import json
import os
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import duckdb
import pandas as pd

from . import capture

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("DATA_DIR", REPO_ROOT / "data"))
DB_PATH = Path(os.environ.get("HUB_DB_PATH", DATA_DIR / "hub.duckdb"))
MODELS_DIR = DATA_DIR / "models"

WRITE_LOCK = threading.RLock()
_conn: duckdb.DuckDBPyConnection | None = None


def _connect() -> duckdb.DuckDBPyConnection:
    global _conn
    if _conn is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        _conn = duckdb.connect(str(DB_PATH))
        _conn.execute("SET threads TO 2")
        _conn.execute("SET memory_limit = '256MB'")
        for schema in ("bronze", "silver", "gold", "meta"):
            _conn.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")
        _ensure_meta_tables(_conn)
    return _conn


def _ensure_meta_tables(c: duckdb.DuckDBPyConnection) -> None:
    c.execute(
        """CREATE TABLE IF NOT EXISTS meta.app_state (key VARCHAR PRIMARY KEY, value VARCHAR)"""
    )
    c.execute(
        """CREATE TABLE IF NOT EXISTS meta.audit_log (
            audit_id BIGINT, ts TIMESTAMP, kind VARCHAR, actor VARCHAR,
            summary VARCHAR, payload VARCHAR)"""
    )
    c.execute(
        """CREATE TABLE IF NOT EXISTS meta.model_runs (
            run_id VARCHAR PRIMARY KEY, created_at TIMESTAMP, seed INTEGER,
            date_start DATE, date_end DATE, feature_version VARCHAR,
            hyperparams VARCHAR, champion_metrics VARCHAR, challenger_metrics VARCHAR,
            escalation_metrics VARCHAR, no_weather_metrics VARCHAR, loso VARCHAR,
            calibration_bins VARCHAR, threshold_curve VARCHAR, feature_importance VARCHAR,
            artifact_paths VARCHAR, train_seconds DOUBLE, n_rows INTEGER, is_active BOOLEAN)"""
    )


def db_exists() -> bool:
    return DB_PATH.exists()


@contextmanager
def locked() -> Iterator[duckdb.DuckDBPyConnection]:
    with WRITE_LOCK:
        yield _connect()


def _capture(sql: str, params: list[Any] | None, t0: float, columns: list[str] | None = None,
             rows: list[list[Any]] | None = None, row_count: int | None = None) -> None:
    capture.record("sql", sql=sql, params=params or [], columns=columns, rows=rows, row_count=row_count,
                   ms=round((time.time() - t0) * 1000, 1))


def execute(sql: str, params: list[Any] | None = None) -> None:
    t0 = time.time()
    with locked() as c:
        c.execute(sql, params or [])
    if capture.active():
        _capture(sql, params, t0)


def query_df(sql: str, params: list[Any] | None = None) -> pd.DataFrame:
    t0 = time.time()
    with locked() as c:
        df = c.execute(sql, params or []).df()
    if capture.active():
        _capture(sql, params, t0, list(df.columns), df.head(20).astype(object).values.tolist(), len(df))
    return df


def query_rows(sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
    df = query_df(sql, params)
    return json.loads(df.to_json(orient="records", date_format="iso"))


def scalar(sql: str, params: list[Any] | None = None) -> Any:
    t0 = time.time()
    with locked() as c:
        row = c.execute(sql, params or []).fetchone()
    value = row[0] if row else None
    if capture.active():
        _capture(sql, params, t0, ["value"], [[value]], int(row is not None))
    return value


def table_exists(schema: str, table: str) -> bool:
    return bool(
        scalar(
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name=?",
            [schema, table],
        )
    )


def replace_table(fq_name: str, df: pd.DataFrame) -> None:
    """Atomically (re)create a table from a DataFrame."""
    with locked() as c:
        c.register("_tmp_df", df)
        c.execute(f"CREATE OR REPLACE TABLE {fq_name} AS SELECT * FROM _tmp_df")
        c.unregister("_tmp_df")


def append_df(fq_name: str, df: pd.DataFrame) -> None:
    with locked() as c:
        c.register("_tmp_df", df)
        c.execute(f"INSERT INTO {fq_name} SELECT * FROM _tmp_df")
        c.unregister("_tmp_df")


def get_state(key: str, default: str | None = None) -> str | None:
    v = scalar("SELECT value FROM meta.app_state WHERE key=?", [key])
    return default if v is None else v


def set_state(key: str, value: str) -> None:
    with locked() as c:
        c.execute(
            "INSERT OR REPLACE INTO meta.app_state VALUES (?, ?)", [key, str(value)]
        )


def drop_data_schemas() -> None:
    """Drop bronze/silver/gold (used by seed reset). meta.* is preserved except state."""
    with locked() as c:
        for schema in ("bronze", "silver", "gold"):
            c.execute(f"DROP SCHEMA IF EXISTS {schema} CASCADE")
            c.execute(f"CREATE SCHEMA {schema}")


def close() -> None:
    global _conn
    with WRITE_LOCK:
        if _conn is not None:
            _conn.close()
            _conn = None
