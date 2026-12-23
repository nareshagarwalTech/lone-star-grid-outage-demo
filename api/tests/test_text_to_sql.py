"""Text-to-SQL in Ask Lone Star Grid: validator, read-only execution, routing, retry and execution accuracy."""
from __future__ import annotations

import pytest

from domain import assistant, text_to_sql

GOLD = {  # question -> reference SQL; the eval scores execution accuracy against these (domain/assistant_sql_eval.py)
    "How many outages did each zone have?":
        "SELECT s.zone, COUNT(*) AS outages FROM silver.silver_outages o JOIN silver.silver_segments s "
        "USING (segment_id) GROUP BY 1 ORDER BY 2 DESC",
}


@pytest.fixture
def db_ready(seeded, monkeypatch):
    monkeypatch.delenv("DATABRICKS_HOST", raising=False)
    monkeypatch.delenv("DATABRICKS_TOKEN", raising=False)
    text_to_sql.schema_prompt.cache_clear()
    yield
    assistant.llm.set_override(None)


@pytest.mark.parametrize("sql", [
    "DELETE FROM silver.silver_outages", "DROP TABLE silver.silver_outages", "SELECT 1; DROP TABLE x",
    "ATTACH 'other.db'", "PRAGMA database_list", "COPY (SELECT 1) TO 'x.csv'", "INSERT INTO meta.app_state VALUES (1,2)",
    "SELECT * FROM read_csv('/etc/passwd')", "SELECT * FROM meta.app_state", "SELECT getenv('HOME')",
    "SELECT * FROM (SELECT * FROM meta.audit_log)", "SELECT * FROM 'data.parquet'",
    "SELECT * FROM information_schema.tables", "SELECT * FROM silver_outages",
    # a WITH name must not vouch for the same name outside its own scope, or inside its own definition
    "SELECT * FROM (WITH \"/etc/passwd\" AS (SELECT 1) SELECT * FROM \"/etc/passwd\") t, \"/etc/passwd\"",
    "SELECT * FROM (WITH duckdb_settings AS (SELECT 1) SELECT * FROM duckdb_settings) t, duckdb_settings",
    "WITH duckdb_settings AS (SELECT * FROM duckdb_settings) SELECT * FROM duckdb_settings",
    "WITH a AS (SELECT * FROM b), b AS (SELECT 1) SELECT * FROM a",
])
def test_validator_rejects_anything_but_allow_listed_selects(db_ready, sql):
    with pytest.raises(text_to_sql.SQLRejected):
        text_to_sql.validate(sql)


@pytest.mark.parametrize("sql", [
    "WITH a AS (SELECT 1 AS x), b AS (SELECT * FROM a) SELECT * FROM b UNION ALL SELECT * FROM a",
    "WITH RECURSIVE t AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM t WHERE n < 3) SELECT * FROM t",
    "WITH a AS (SELECT 1 AS x) SELECT (SELECT MAX(x) FROM a) FROM silver.silver_segments ORDER BY (SELECT x FROM a)",
])
def test_with_queries_still_work(db_ready, sql):
    assert text_to_sql.run(text_to_sql.validate(sql))["row_count"] >= 2


@pytest.mark.parametrize("sql", [
    "SELECT * FROM read_csv('/etc/passwd')", "SELECT * FROM '/etc/passwd.csv'", "COPY (SELECT 1) TO '/tmp/lsg-leak.csv'",
    "ATTACH '/tmp/lsg-other.db'", "INSTALL httpfs", "SET enable_external_access = true",
])
def test_the_database_itself_cannot_reach_files_or_unlock_that(db_ready, sql):
    """Even when the check is skipped: this is the second wall."""
    with text_to_sql.db.locked() as c, pytest.raises(Exception, match="(?i)disabled|locked|permission"):
        c.execute(sql).fetchall()


def test_validated_select_runs_read_only_and_caps_rows(db_ready):
    sql = text_to_sql.validate("WITH s AS (SELECT * FROM silver.silver_segments) SELECT segment_id FROM s;")
    r = text_to_sql.run(sql)
    assert r["columns"] == ["segment_id"] and r["row_count"] == text_to_sql.ROW_CAP and r["truncated"]
    before = text_to_sql.db.scalar("SELECT COUNT(*) FROM silver.silver_outages")
    assert text_to_sql.run("SELECT COUNT(*) FROM silver.silver_outages")["rows"] == [[before]]


def test_schema_prompt_grounds_tables_columns_and_rules(db_ready):
    p = text_to_sql.schema_prompt()
    assert "silver.silver_outages" in p and "customers_affected" in p and "SAIDI" in p and "meta." not in p


@pytest.mark.parametrize("q,route", [
    ("Which zones had the most outages in 2026?", "data"),
    ("How many vegetation outages were there last summer?", "data"),
    ("List the top 10 riskiest segments", "data"),
    ("How does Storm Mode avoid data leakage?", "docs"),
    ("What are the risk bands and their thresholds?", "docs"),
    ("How many segments can the patrol plan hold?", "docs"),
])
def test_keyword_router(q, route):
    assert assistant.heuristic_route(q) == route


def _fake(sqls: list[str], answer: str = "Bayou North had the most outages [live: sql]."):
    calls = {"sql": 0}

    def fake(schema, system, user, tier):
        if schema is text_to_sql.SQLDraft:
            sql = sqls[min(calls["sql"], len(sqls) - 1)]
            calls["sql"] += 1
            return schema(sql=sql, explanation="Counts outages per zone."), {}
        return schema(answer=answer, used_citations=[]), {}
    return fake, calls


def test_data_question_runs_sql_and_cites_live(db_ready):
    fake, calls = _fake([GOLD["How many outages did each zone have?"]])
    assistant.llm.set_override(fake)
    events = list(assistant.ask_stream("How many outages did each zone have?"))
    steps = {e["id"]: e for e in events if e["event"] == "step"}
    assert steps["route-question"]["status"] == "done" and "text-to-SQL" in steps["route-question"]["detail"]
    assert steps["sql-validate"]["status"] == "done"
    assert steps["sql-run"]["data"]["table"]["columns"] == ["zone", "outages"]
    assert steps["sql-generate"]["data"]["llm"]["usd"] is not None
    res = events[-1]["result"]
    assert res["route"] == "data" and res["sql"]["source"] == "duckdb" and res["tools_used"] == ["text_to_sql"]
    assert res["citations"] == [{"citation": "[live: sql]", "path": None, "section": None, "verified": True,
                                 "snippet": res["sql"]["query"], "live": True}]
    assert len(res["llm_calls"]) == 2  # SQL + answer (the keyword router costs nothing)


def test_bad_sql_is_retried_once_with_the_error(db_ready):
    fake, calls = _fake(["SELECT zone FROM meta.app_state", GOLD["How many outages did each zone have?"]])
    assistant.llm.set_override(fake)
    events = list(assistant.ask_stream("How many outages did each zone have?"))
    steps = {e["id"]: e for e in events if e["event"] == "step"}
    assert steps["sql-validate"]["status"] == "failed" and steps["sql-run-retry"]["status"] == "done"
    assert calls["sql"] == 2 and events[-1]["result"]["sql"]["row_count"] == 8


def test_two_failures_fall_back_to_the_docs(db_ready):
    fake, calls = _fake(["SELECT nope FROM silver.silver_outages"], answer="From the docs [CLAUDE.md].")
    assistant.llm.set_override(fake)
    events = list(assistant.ask_stream("How many outages did each zone have?"))
    assert calls["sql"] == 2 and any(e["event"] == "reset" for e in events)
    res = events[-1]["result"]
    assert res["sql"] is None and res["tools_used"] == ["search_app_docs"]


def test_execution_accuracy_ignores_order_and_names(db_ready):
    a = text_to_sql.run(GOLD["How many outages did each zone have?"])
    b = text_to_sql.run("SELECT COUNT(*) n, s.zone FROM silver.silver_outages o JOIN silver.silver_segments s "
                        "ON o.segment_id = s.segment_id GROUP BY s.zone ORDER BY s.zone")
    swapped = {**b, "rows": [list(reversed(r)) for r in b["rows"]]}
    assert text_to_sql.rows_equal(a, swapped)
    assert not text_to_sql.rows_equal(a, text_to_sql.run("SELECT zone, 1 FROM silver.silver_segments GROUP BY 1"))


def test_eval_reference_sql_is_valid_and_scores_a_perfect_agent(db_ready):
    from domain import text_to_sql_eval as ev

    by_q = {x["q"]: x["sql"] for x in ev.SQL_EVAL_QUESTIONS}

    def fake(schema, system, user, tier):
        if schema is text_to_sql.SQLDraft:
            q = user.rsplit("QUESTION: ", 1)[1].split("\n")[0]
            return schema(sql=by_q[q], explanation="reference"), {}
        return schema(answer="Done [live: sql].", used_citations=[]), {}

    assistant.llm.set_override(fake)
    monkey_route = assistant.heuristic_route
    try:
        assistant.heuristic_route = lambda q: "data"
        out = ev.evaluate()
    finally:
        assistant.heuristic_route = monkey_route
    assert out["execution_accuracy"] == 1.0 and out["routed_to_sql"] == 1.0
