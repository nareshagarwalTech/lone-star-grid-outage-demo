"""Audit log (DuckDB meta.audit_log). The app only adds rows; Reset Demo copies them into the restored baseline."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from . import db

KINDS = {"SEED_RESET", "HUB_REBUILD", "MODEL_TRAIN", "MODEL_ACTIVATED", "SCORING_RUN", "STORM_SCORING", "PATROL_FINDING",
         "PATROL_PLAN_EXPORT", "BOOTSTRAP", "AGENT_RUN", "AGENT_DECISION", "FAILURE_TOGGLE", "GUARDRAIL"}


def write(kind: str, summary: str, payload: dict[str, Any] | None = None, actor: str = "system") -> int:
    with db.locked() as c:
        nxt = c.execute("SELECT COALESCE(MAX(audit_id), 0) + 1 FROM meta.audit_log").fetchone()[0]
        c.execute(
            "INSERT INTO meta.audit_log VALUES (?, ?, ?, ?, ?, ?)",
            [nxt, datetime.now(timezone.utc).replace(tzinfo=None), kind, actor, summary,
             json.dumps(payload or {}, default=str)],
        )
    return int(nxt)


def list_entries(kind: str | None = None, limit: int = 100) -> list[dict]:
    if kind:
        rows = db.query_rows(
            "SELECT * FROM meta.audit_log WHERE kind=? ORDER BY audit_id DESC LIMIT ?", [kind, limit])
    else:
        rows = db.query_rows("SELECT * FROM meta.audit_log ORDER BY audit_id DESC LIMIT ?", [limit])
    for r in rows:
        try:
            r["payload"] = json.loads(r["payload"]) if r.get("payload") else {}
        except Exception:
            pass
    return rows
