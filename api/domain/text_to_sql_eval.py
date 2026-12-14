"""Execution-accuracy eval for text-to-SQL in Ask Lone Star Grid (local / Render path).

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Each question has a reference SQL. The assistant's generated SQL is run and its result compared with the reference
result (same rows, ignoring column names, column order and row order; numbers to 2 decimals). That is execution
accuracy, the standard text-to-SQL metric (Spider / BIRD): it accepts any query that returns the right answer.

Run with a live Claude key:  cd api && python -m domain.text_to_sql_eval
"""
from __future__ import annotations

import json
import sys

SQL_EVAL_QUESTIONS: list[dict] = [
    {"q": "How many outages did each zone have?",
     "sql": "SELECT s.zone, COUNT(*) FROM silver.silver_outages o JOIN silver.silver_segments s USING (segment_id) "
            "GROUP BY 1"},
    {"q": "How many outages were caused by vegetation?",
     "sql": "SELECT COUNT(*) FROM silver.silver_outages WHERE cause_code = 'VEGETATION'"},
    {"q": "What is the total number of customers served by each zone?",
     "sql": "SELECT zone, SUM(customers) FROM silver.silver_segments GROUP BY 1"},
    {"q": "What was the SAIDI in minutes for each zone over the last 12 months? Round to 1 decimal.",
     "sql": "SELECT s.zone, ROUND(SUM(o.customers_affected * o.duration_min) / MAX(z.served), 1) FROM "
            "silver.silver_outages o JOIN silver.silver_segments s USING (segment_id) JOIN (SELECT zone, "
            "SUM(customers) served FROM silver.silver_segments GROUP BY 1) z ON z.zone = s.zone "
            "WHERE o.start_ts >= DATE '2025-12-01' GROUP BY 1"},
    {"q": "How many outages of each cause were there in summer 2026 (June to September)?",
     "sql": "SELECT cause_code, COUNT(*) FROM silver.silver_outages WHERE start_ts >= DATE '2026-06-01' "
            "AND start_ts < DATE '2026-10-01' GROUP BY 1"},
    {"q": "How many segments are in each risk band right now?",
     "sql": "SELECT band, COUNT(*) FROM gold.gold_scores GROUP BY 1"},
    {"q": "Which 5 feeders had the most customers affected by outages? Give feeder and customers affected.",
     "sql": "SELECT s.feeder_id, SUM(o.customers_affected) c FROM silver.silver_outages o JOIN silver.silver_segments s "
            "USING (segment_id) GROUP BY 1 ORDER BY c DESC LIMIT 5"},
    {"q": "How many outages started during each named storm? Give the storm name and the count.",
     "sql": "SELECT c.storm_name, COUNT(o.outage_id) FROM bronze.bronze_storm_catalog c LEFT JOIN "
            "silver.silver_outages o ON o.start_ts >= c.start_date AND o.start_ts < c.end_date + INTERVAL 1 DAY "
            "GROUP BY 1"},
]


def evaluate(questions: list[dict] | None = None) -> dict:
    from . import assistant, text_to_sql

    rows = []
    for item in questions or SQL_EVAL_QUESTIONS:
        ref = text_to_sql.run(text_to_sql.validate(item["sql"]))
        res = assistant.ask(item["q"], backend="local")
        got = res.get("sql")
        ok = bool(got) and text_to_sql.rows_equal(ref, {**got, "rows": text_to_sql.run(got["query"])["rows"]})
        rows.append({"q": item["q"], "routed": res.get("route"), "execution_match": ok,
                     "sql": (got or {}).get("query"), "usd": res["cost"]["usd"]})
    n = len(rows)
    return {"execution_accuracy": sum(r["execution_match"] for r in rows) / n,
            "routed_to_sql": sum(r["routed"] == "data" for r in rows) / n,
            "usd_total": round(sum(r["usd"] for r in rows), 4), "rows": rows}


if __name__ == "__main__":
    out = evaluate()
    json.dump(out, sys.stdout, indent=2)
    print()
