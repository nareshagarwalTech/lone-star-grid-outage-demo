from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Query

from domain import audit, db, hub, pipeline

router = APIRouter(prefix="/api/hub", tags=["hub"])

ALLOWED = {
    "bronze": set(hub.BRONZE_TABLES),
    "silver": set(hub.SILVER_TABLES),
    "gold": set(hub.GOLD_TABLES) | {"gold_forecast_scenarios", "gold_escalation_set"},
}


@router.post("/rebuild")
def rebuild() -> dict:
    res = hub.rebuild(pipeline.active_seed())
    audit.write("HUB_REBUILD", "Bronze -> Silver -> Gold rebuilt (idempotent)", {"gold": res["gold"], "silver": res["silver"]})
    return res


@router.get("/tables")
def tables() -> dict:
    q = db.query_rows("SELECT source_table, reason_code, COUNT(*) AS n FROM silver.silver_quarantine GROUP BY 1, 2 ORDER BY 1, 2") \
        if db.table_exists("silver", "silver_quarantine") else []
    manifest = db.query_rows("SELECT * FROM meta.seed_manifest") if db.table_exists("meta", "seed_manifest") else []
    late = db.scalar("SELECT COUNT(*) FROM silver.silver_outages WHERE is_late") if db.table_exists("silver", "silver_outages") else 0
    unknown_cause = db.scalar("SELECT COUNT(*) FROM silver.silver_outages WHERE cause_code='UNKNOWN'") \
        if db.table_exists("silver", "silver_outages") else 0
    causes = db.query_rows("SELECT cause_code, COUNT(*) n FROM silver.silver_outages GROUP BY 1 ORDER BY 2 DESC") \
        if db.table_exists("silver", "silver_outages") else []
    return {"tables": hub.table_counts(), "rule_metrics": hub.rule_metrics(), "quarantine": q,
            "seed_manifest": manifest, "late_arrivals": int(late or 0), "unknown_cause": int(unknown_cause or 0),
            "cause_mix": causes}


@router.get("/sample")
def sample(tier: str = Query(...), table: str = Query(...), limit: int = Query(50, ge=1, le=500)) -> dict:
    if tier not in ALLOWED or table not in ALLOWED[tier]:
        raise HTTPException(404, f"Unknown table {tier}.{table}")
    if not db.table_exists(tier, table):
        return {"columns": [], "rows": []}
    df = db.query_df(f"SELECT * FROM {tier}.{table} LIMIT ?", [limit])
    rows = json.loads(df.to_json(orient="records", date_format="iso"))
    return {"columns": list(df.columns), "rows": rows}
