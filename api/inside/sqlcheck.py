"""Layer 5, data questions: each check that stands between a written query and the database.

`check` never runs the query. The verdict is Ask's own (domain/text_to_sql.py); the separate lines explain it, and a test
holds the two together over a list of good and bad queries.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from domain import db, pricing, text_to_sql

MAX_SQL = 2000
SAVED = Path(text_to_sql.__file__).with_name("text_to_sql_run.json")


@lru_cache(maxsize=1)
def _recorded() -> dict:
    return json.loads(SAVED.read_text(encoding="utf-8"))


def _tree(sql: str) -> dict:
    with db.locked() as c:
        return json.loads(c.execute("SELECT json_serialize_sql(?)", [sql]).fetchone()[0])


def _names(tree: dict) -> tuple[list[dict], list[dict], bool]:
    """Every table and function the query names, each with whether it is allowed, and whether it uses a table function."""
    tables, functions, reads_files = {}, {}, False
    withs = {(e.get("key") or "").lower() for n in text_to_sql._walk(tree) if isinstance(n.get("cte_map"), dict)
             for e in n["cte_map"].get("map", [])}
    for n in text_to_sql._walk(tree):
        if n.get("type") == "TABLE_FUNCTION":
            reads_files = True
        if n.get("type") == "BASE_TABLE":
            schema, table = (n.get("schema_name") or "").lower(), (n.get("table_name") or "").lower()
            name = ".".join(x for x in (n.get("catalog_name"), schema, table) if x)
            own = not schema and table in withs
            tables[name] = {"name": name, "ok": own or (not n.get("catalog_name") and (schema, table) in text_to_sql.ALLOWED), "own": own}
        if n.get("class") == "FUNCTION" and (f := n.get("function_name")) and f[0].isalpha():
            functions[f] = {"name": f, "ok": not text_to_sql.DENY_FUNCTIONS.search(f)}
    return list(tables.values()), list(functions.values()), reads_files


def check(sql: str) -> dict:
    """The verdict and its parts. Later checks are null when the query can't be read at all."""
    text = sql.strip().rstrip(";").strip()
    try:
        text_to_sql.validate(sql)
        allowed, reason = True, None
    except text_to_sql.SQLRejected as e:
        allowed, reason = False, str(e)
    except RecursionError:
        allowed, reason = False, "the query is nested too deeply"
    one = bool(text) and ";" not in text
    steps = [{"id": "one", "ok": one}]
    tables: list[dict] = []
    functions: list[dict] = []
    readable = False
    if one:
        tree = _tree(text)
        readable = not tree.get("error") and len(tree.get("statements", [])) == 1
        steps.append({"id": "select", "ok": readable})
    if readable:
        try:
            tables, functions, reads_files = _names(tree)
        except RecursionError:
            return {"allowed": False, "reason": reason, "steps": steps, "tables": [], "functions": []}
        steps += [{"id": "tables", "ok": all(t["ok"] for t in tables)}, {"id": "files", "ok": not reads_files},
                  {"id": "functions", "ok": all(f["ok"] for f in functions)}]
    return {"allowed": allowed, "reason": reason, "steps": steps, "tables": tables, "functions": functions}


def about() -> dict:
    """What Claude is shown before it writes a query, the limits on running one, and the recorded questions."""
    run, prompt = _recorded(), text_to_sql.schema_prompt()
    return {
        "allowed_tables": text_to_sql.allowed_tables(), "schema": prompt, "schema_tokens_estimated": pricing.estimate_tokens(prompt),
        "limits": {"seconds": text_to_sql.TIMEOUT_S, "rows": text_to_sql.ROW_CAP},
        "date": run["date"], "model": run["model"],
        "questions": [{"q": q["q"], "sql": q["sql"], "correct": q["correct"], "usd": q["usd"], "latency_ms": q["latency_ms"]}
                      for q in run["questions"]],
    }


def run_recorded(n: int) -> dict | None:
    """Run one recorded query again now. Only these can run here, never a visitor's own."""
    questions = _recorded()["questions"]
    if not 0 <= n < len(questions):
        return None
    return text_to_sql.run(text_to_sql.validate(questions[n]["sql"]))
