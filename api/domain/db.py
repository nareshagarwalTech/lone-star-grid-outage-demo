"""Centralized DuckDB access.

All reads and writes go through one process-wide connection guarded by a single
re-entrant lock so FastAPI's threadpool never touches DuckDB concurrently, and
schema rebuilds can't interleave with scoring writes.
"""
from __future__ import annotations

import json
import os
import shutil
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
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
        # Claude writes some of the SQL that runs here. Nothing in the app needs DuckDB to open files or addresses, so
        # that is switched off for the whole process, and the setting is locked so a query cannot switch it back on.
        for setting in ("python_enable_replacements", "enable_external_access"):
            _conn.execute(f"SET {setting} = false")
        _conn.execute("SET lock_configuration = true")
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


@dataclass
class Sandbox:
    """A throwaway copy of the hub. Code running inside `sandbox()` reads and writes this copy, nobody else sees it."""
    conn: duckdb.DuckDBPyConnection
    name: str
    dir: Path  # files the run writes, such as agent checkpoints
    extras: dict[str, Any] = field(default_factory=dict)  # per-run objects, such as compiled agent graphs


_sandbox: ContextVar[Sandbox | None] = ContextVar("lsg_sandbox", default=None)
_open_sandboxes: dict[str, Sandbox] = {}


def current_sandbox() -> Sandbox | None:
    return _sandbox.get()


@contextmanager
def sandbox(copy: tuple[str, ...] = ()) -> Iterator[Sandbox]:
    """Run the enclosed code against a private in-memory copy of the hub, then throw it away.

    Tables named in `copy` are copied, so they can be changed. The other data tables are read-only views of the real
    ones. Meta tables start fresh with the current app state. Only this context sees the copy; every statement still
    goes through the one lock."""
    name = f"sandbox_{uuid.uuid4().hex[:8]}"
    with WRITE_LOCK:
        base = _connect()
        hub = base.execute("SELECT current_database()").fetchone()[0]
        tables = base.execute("SELECT schema_name, table_name FROM duckdb_tables() WHERE database_name=? "
                              "AND schema_name IN ('bronze', 'silver', 'gold')", [hub]).fetchall()
        conn = base.cursor()
        box = Sandbox(conn, name, Path(tempfile.mkdtemp(prefix="lsg-sandbox-")))
        _open_sandboxes[name] = box
        try:
            conn.execute(f"ATTACH ':memory:' AS {name}")
            for schema in ("bronze", "silver", "gold", "meta"):
                conn.execute(f"CREATE SCHEMA {name}.{schema}")
            for schema, table in tables:
                kind = "TABLE" if f"{schema}.{table}" in copy else "VIEW"
                conn.execute(f"CREATE {kind} {name}.{schema}.{table} AS SELECT * FROM {hub}.{schema}.{table}")
            conn.execute(f"USE {name}")
            _ensure_meta_tables(conn)
            for table in ("app_state", "model_runs"):
                conn.execute(f"INSERT INTO meta.{table} SELECT * FROM {hub}.meta.{table}")
        except Exception:
            _drop_sandbox(box)
            raise
    token = _sandbox.set(box)
    try:
        yield box
    finally:
        _sandbox.reset(token)
        with WRITE_LOCK:
            _drop_sandbox(box)


def _drop_sandbox(box: Sandbox) -> None:
    if _open_sandboxes.pop(box.name, None) is not None:
        box.conn.close()
        if _conn is not None:  # detach frees the copied tables
            _conn.execute(f"DETACH DATABASE IF EXISTS {box.name}")
    shutil.rmtree(box.dir, ignore_errors=True)


@contextmanager
def locked() -> Iterator[duckdb.DuckDBPyConnection]:
    with WRITE_LOCK:
        box = _sandbox.get()
        yield box.conn if box else _connect()


def cursor(conn: duckdb.DuckDBPyConnection) -> duckdb.DuckDBPyConnection:
    """A second connection to the same data. A plain cursor would forget that it belongs to a sandbox."""
    cur = conn.cursor()
    box = _sandbox.get()
    if box:
        cur.execute(f"USE {box.name}")
    return cur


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
        rows = c.execute(sql, params or []).fetchall()  # read to the end: an unread result blocks the next register()
    value = rows[0][0] if rows else None
    if capture.active():
        _capture(sql, params, t0, ["value"], [[value]], len(rows[:1]))
    return value


def table_exists(schema: str, table: str) -> bool:
    return bool(
        scalar(
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_catalog=current_database() "
            "AND table_schema=? AND table_name=?",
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
        for box in list(_open_sandboxes.values()):  # an open copy would keep the old hub file loaded after a reset
            _open_sandboxes.pop(box.name)
            box.conn.close()
        if _conn is not None:
            _conn.close()
            _conn = None
