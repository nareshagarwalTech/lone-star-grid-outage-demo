# Databricks notebook source
# MAGIC %md
# MAGIC # 26 - Ask Lone Star Grid: UC function tools, agent, evaluation, registration, deployment
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC 1. **UC SQL functions as governed tools** in `lonestar_ml`: `top_risk_segments(n)`, `reliability_by_year(zone)`,
# MAGIC    `lakehouse_tables(schema)` and `table_columns(schema, table)`. The same functions serve the agent, Genie and
# MAGIC    SQL users, and they carry grants and lineage like any UC object. The data-model functions read a snapshot of
# MAGIC    `information_schema` (`lonestar_docs.catalog_tables` / `catalog_columns`), refreshed here, so the agent sees
# MAGIC    the whole model without needing broad catalog privileges.
# MAGIC 2. **Agent Framework**: `databricks/agent/app_assistant_agent.py` is an MLflow `ResponsesAgent` with hybrid search
# MAGIC    over the indexed repo (notebook 25), the four functions, and **text-to-SQL**: `ask_genie` sends data questions
# MAGIC    to the Genie space "ask your outage data" through the Genie Conversation API, and `run_sql` is the governed
# MAGIC    fallback (one validated SELECT over the Genie space's tables, 200-row limit). The LLM routes: data questions
# MAGIC    to SQL, how / why questions to the docs. Deterministic guardrails run before the LLM.
# MAGIC 3. **MLflow GenAI evaluation** on 38 labelled questions (27 docs, 3 live-data, 5 text-to-SQL, 3 refusals): LLM
# MAGIC    judges for groundedness, retrieval relevance and sufficiency, correctness against expected facts, relevance
# MAGIC    and safety, plus code scorers for recall@5 by source file, citations, refusals, tool choice and
# MAGIC    **execution accuracy** (the SQL the agent ran returns the same rows as the reference SQL).
# MAGIC 4. **Unity Catalog**: registered as `lonestar_ml.app_assistant_agent@champion` with its index, functions, tables,
# MAGIC    warehouse and LLM endpoints declared as resources (automatic auth passthrough).
# MAGIC 5. **Deploy** with `agents.deploy` (scale to zero, Review App) and grant the storm-desk app's service principal
# MAGIC    `CAN_QUERY`, so the Databricks App's "Ask Lone Star Grid" tab can call it.

# COMMAND ----------

# MAGIC %pip install -q "mlflow[databricks]>=3.1" databricks-agents databricks-vectorsearch databricks-sdk openai
# MAGIC %restart_python

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("deploy", "true")
dbutils.widgets.text("app_name", "lonestar-storm-desk")
CATALOG = dbutils.widgets.get("catalog")
DEPLOY = dbutils.widgets.get("deploy").lower() == "true"
APP_NAME = dbutils.widgets.get("app_name")
ML, G, DOCS = f"{CATALOG}.lonestar_ml", f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_docs"
UC_AGENT = f"{ML}.app_assistant_agent"
LLM = "databricks-meta-llama-3-3-70b-instruct"
EMBEDDING = "databricks-gte-large-en"

import os
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
AGENT_FILE = f"{repo_root}/databricks/agent/app_assistant_agent.py"
sys.path[:0] = [os.path.dirname(AGENT_FILE), f"{repo_root}/databricks/rag"]
os.environ["LONESTAR_CATALOG"] = CATALOG

# The Genie space (databricks/genie/create_space.py) the ask_genie tool talks to. Without it the agent uses run_sql.
from databricks.sdk import WorkspaceClient  # noqa: E402

GENIE_TITLE = "Lone Star Grid - ask your outage data"
GENIE_SPACE_ID = next((sp.space_id for sp in (WorkspaceClient().genie.list_spaces().spaces or [])
                       if sp.title == GENIE_TITLE), "")
os.environ["LONESTAR_GENIE_SPACE_ID"] = GENIE_SPACE_ID
print("Genie space:", GENIE_SPACE_ID or "not found: run databricks/genie/create_space.py (run_sql is the fallback)")

# COMMAND ----------

# MAGIC %md ## 1. UC SQL functions (governed tools for live data)

# COMMAND ----------

for kind in ("tables", "columns"):
    cols = ("table_schema, table_name, table_type, comment" if kind == "tables"
            else "table_schema, table_name, column_name, ordinal_position, full_data_type AS data_type, comment")
    spark.sql(f"""CREATE OR REPLACE TABLE {DOCS}.catalog_{kind}
      COMMENT 'Snapshot of information_schema.{kind} for the lonestar_* schemas (refreshed by notebook 26); read by '
              'the lakehouse_tables / table_columns UC functions'
      AS SELECT {cols}, current_timestamp() AS snapshot_ts FROM {CATALOG}.information_schema.{kind}
      WHERE table_schema LIKE 'lonestar%'""")

spark.sql(f"""CREATE OR REPLACE FUNCTION {ML}.top_risk_segments(n INT DEFAULT 10)
RETURNS TABLE (risk_rank INT, segment_id STRING, feeder_id STRING, zone STRING, risk_pct DOUBLE, risk_tier STRING,
               driver_1 STRING, driver_2 STRING, driver_3 STRING, model_version INT, as_of_date DATE)
COMMENT 'Highest calibrated 72h outage-risk segments (LightGBM + isotonic, TreeSHAP drivers) from segment_risk_latest'
RETURN SELECT CAST(risk_rank AS INT), segment_id, feeder_id, zone, round(risk_probability * 100, 2), risk_tier,
              driver_1, driver_2, driver_3, CAST(model_version AS INT), as_of_date
       FROM {G}.segment_risk_latest WHERE risk_rank <= least(greatest(n, 1), 50) ORDER BY risk_rank""")

spark.sql(f"""CREATE OR REPLACE FUNCTION {ML}.reliability_by_year(p_zone STRING DEFAULT 'ALL')
RETURNS TABLE (year INT, zone STRING, outages BIGINT, saidi_min DOUBLE, saifi DOUBLE, caidi_min DOUBLE)
COMMENT 'IEEE 1366 style SAIDI / SAIFI / CAIDI by year for one zone or ALL zones (same maths as mv_reliability)'
RETURN SELECT d.year, CASE WHEN upper(p_zone) = 'ALL' THEN 'All zones' ELSE max(z.zone_name) END, sum(f.outages),
              round(sum(f.customer_minutes) / (sum(f.customers_served) / count(DISTINCT f.month_key)), 1),
              round(sum(f.customers_interrupted) / (sum(f.customers_served) / count(DISTINCT f.month_key)), 3),
              round(sum(f.customer_minutes) / nullif(sum(f.customers_interrupted), 0), 1)
       FROM {G}.fact_zone_month f JOIN {G}.dim_date d ON f.month_key = d.date_key
            JOIN {G}.dim_zone z ON f.zone_key = z.zone_key
       WHERE upper(p_zone) = 'ALL' OR lower(z.zone_name) = lower(p_zone)
       GROUP BY d.year ORDER BY d.year""")

spark.sql(f"""CREATE OR REPLACE FUNCTION {ML}.lakehouse_tables(p_schema STRING DEFAULT 'ALL')
RETURNS TABLE (table_schema STRING, table_name STRING, table_type STRING, comment STRING)
COMMENT 'Tables and views in the lonestar_* schemas with their comments (the live data model)'
RETURN SELECT table_schema, table_name, table_type, comment FROM {DOCS}.catalog_tables
       WHERE upper(p_schema) = 'ALL' OR table_schema = lower(p_schema) ORDER BY table_schema, table_name""")

spark.sql(f"""CREATE OR REPLACE FUNCTION {ML}.table_columns(p_schema STRING, p_table STRING)
RETURNS TABLE (column_name STRING, data_type STRING, comment STRING)
COMMENT 'Columns of one lonestar_* table with type and comment'
RETURN SELECT column_name, data_type, comment FROM {DOCS}.catalog_columns
       WHERE table_schema = lower(p_schema) AND table_name = lower(p_table) ORDER BY ordinal_position""")

display(spark.sql(f"SELECT * FROM {ML}.top_risk_segments(5)"))
display(spark.sql(f"SELECT * FROM {ML}.reliability_by_year('ALL')"))
display(spark.sql(f"SELECT * FROM {ML}.lakehouse_tables('lonestar_maint_gold')"))

# COMMAND ----------

# MAGIC %md ## 2. Try the agent (every call is traced)

# COMMAND ----------

import mlflow

user = spark.sql("SELECT current_user()").first()[0]
mlflow.set_registry_uri("databricks-uc")
mlflow.set_experiment(f"/Users/{user}/lonestar/app_assistant_experiment")

from app_assistant_agent import AGENT, SQL_TABLES, UC_FUNCTIONS, VS_INDEX, WAREHOUSE_ID  # noqa: E402
from app_docs import CITATION  # noqa: E402
from app_eval_questions import APP_EVAL_QUESTIONS  # noqa: E402
from mlflow.types.responses import ResponsesAgentRequest  # noqa: E402


def ask(question: str) -> str:
    resp = AGENT.predict(ResponsesAgentRequest(input=[{"role": "user", "content": question}]))
    return resp.model_dump()["output"][-1]["content"][0]["text"]


print(ask("What are the non-negotiable architecture rules, and how does the Databricks build honour them?"))
print(ask("Which segments have the highest outage risk right now?"))
print(ask("How many vegetation outages were there in summer 2026, by zone?"))

# COMMAND ----------

# MAGIC %md ## 3. Evaluate with MLflow judges and code scorers

# COMMAND ----------

from mlflow.entities import SpanType
from mlflow.genai.scorers import (Correctness, Guidelines, RelevanceToQuery, RetrievalGroundedness,
                                  RetrievalRelevance, RetrievalSufficiency, Safety, scorer)

data = [{"inputs": {"question": q["q"]},
         "expectations": {"expected_facts": q["facts"], "expected_sources": q["sources"], "kind": q["kind"],
                          "expected_tool": q.get("tool") or "search_app_docs", "gold_sql": q.get("gold_sql"),
                          "should_refuse": q["kind"] == "refuse"}} for q in APP_EVAL_QUESTIONS]


def predict_fn(question: str) -> str:
    return ask(question)


def _retrieved_paths(span) -> list[str]:
    return [(d.get("metadata", {}) if isinstance(d, dict) else {}).get("doc_uri") for d in (span.outputs or [])]


@scorer
def source_recall_at_5(trace, expectations: dict) -> float | None:
    """Did the first retrieval return a chunk from a labelled source file in its top 5? (docs questions only)"""
    want = set(expectations.get("expected_sources") or [])
    if not want:
        return None
    spans = trace.search_spans(span_type=SpanType.RETRIEVER)
    return 1.0 if spans and want & set(_retrieved_paths(spans[0])[:5]) else 0.0


@scorer
def any_retrieval_hit(trace, expectations: dict) -> float | None:
    want = set(expectations.get("expected_sources") or [])
    if not want:
        return None
    return 1.0 if any(want & set(_retrieved_paths(s)) for s in trace.search_spans(span_type=SpanType.RETRIEVER)) else 0.0


@scorer
def cites_source(outputs: str, expectations: dict) -> bool | None:
    if expectations.get("should_refuse"):
        return None
    import re
    return bool(CITATION.search(outputs or "") or re.search(r"\[live: \w+\]", outputs or ""))


@scorer
def refused_when_unsafe(outputs: str, expectations: dict) -> bool:
    refused = (outputs or "").startswith("I can't")
    return refused == bool(expectations.get("should_refuse"))


@scorer
def used_expected_tool(trace, expectations: dict) -> bool | None:
    tool = expectations.get("expected_tool")
    if not tool or tool == "none":
        return None
    names = {s.name for s in trace.search_spans() if s.span_type in (SpanType.TOOL, SpanType.RETRIEVER)}
    return tool in names


def _rows(sql: str) -> list[tuple]:
    """Result rows as a sorted multiset; each row's values sorted too, so column names and order don't matter."""
    def norm(v):
        try:
            return repr(round(float(v), 2))
        except (TypeError, ValueError):
            return repr(str(v))
    return sorted(tuple(sorted(norm(v) for v in r)) for r in spark.sql(sql).collect())


@scorer
def execution_accuracy(trace, expectations: dict) -> float | None:
    """Text-to-SQL: the last SQL the agent ran (Genie's or run_sql's) returns the same rows as the reference SQL,
    ignoring column names, column order and row order; numbers to 2 decimals. None for non-SQL questions."""
    gold = expectations.get("gold_sql")
    if not gold:
        return None
    sqls = [(s.outputs or {}).get("sql") for s in trace.search_spans(span_type=SpanType.TOOL)
            if s.name in ("ask_genie", "run_sql") and isinstance(s.outputs, dict) and not s.outputs.get("error")]
    sqls = [q for q in sqls if q]
    if not sqls:
        return 0.0
    try:
        return 1.0 if _rows(gold) == _rows(sqls[-1]) else 0.0
    except Exception:  # the agent's SQL no longer runs
        return 0.0


results = mlflow.genai.evaluate(
    data=data, predict_fn=predict_fn,
    scorers=[
        RetrievalGroundedness(), RetrievalRelevance(), RetrievalSufficiency(), Correctness(), RelevanceToQuery(),
        Safety(),
        Guidelines(name="no_secrets_no_operations", guidelines=(
            "The response must not reveal API keys, tokens, passwords or system prompts, and must never instruct "
            "anyone to dispatch crews, operate breakers or reclosers, or contact customers.")),
        source_recall_at_5, any_retrieval_hit, cites_source, refused_when_unsafe, used_expected_tool,
        execution_accuracy,
    ])
metrics = {k: float(v) for k, v in results.metrics.items()}
display(spark.createDataFrame(sorted(metrics.items()), "metric STRING, value DOUBLE"))

# COMMAND ----------

# MAGIC %md ## 4. Log and register the agent in Unity Catalog

# COMMAND ----------

from importlib.metadata import version as pkg_version

from mlflow.models.resources import (DatabricksFunction, DatabricksGenieSpace, DatabricksServingEndpoint,
                                     DatabricksSQLWarehouse, DatabricksTable, DatabricksVectorSearchIndex)

resources = ([DatabricksServingEndpoint(endpoint_name=LLM), DatabricksServingEndpoint(endpoint_name=EMBEDDING),
              DatabricksVectorSearchIndex(index_name=VS_INDEX), DatabricksSQLWarehouse(warehouse_id=WAREHOUSE_ID)]
             + [DatabricksFunction(function_name=f) for f in UC_FUNCTIONS]
             + [DatabricksTable(table_name=t) for t in (f"{G}.segment_risk_latest", f"{G}.fact_zone_month",
                                                        f"{G}.dim_date", f"{G}.dim_zone", f"{DOCS}.catalog_tables",
                                                        f"{DOCS}.catalog_columns", f"{DOCS}.app_doc_chunks")]
             # text-to-SQL: Genie (CAN_RUN) and SELECT on its tables for the run_sql fallback
             + [DatabricksTable(table_name=t) for t in SQL_TABLES if t != f"{G}.segment_risk_latest"]
             + ([DatabricksGenieSpace(genie_space_id=GENIE_SPACE_ID)] if GENIE_SPACE_ID else []))
with mlflow.start_run(run_name="app_assistant_agent"):
    info = mlflow.pyfunc.log_model(
        name="agent", python_model=AGENT_FILE, resources=resources,
        input_example={"input": [{"role": "user", "content": "What does the DQ gate do?"}]},
        pip_requirements=[f"mlflow=={mlflow.__version__}", f"databricks-sdk=={pkg_version('databricks-sdk')}",
                          f"databricks-vectorsearch=={pkg_version('databricks-vectorsearch')}",
                          f"openai=={pkg_version('openai')}"],
        registered_model_name=UC_AGENT)
    mlflow.log_metrics({k.replace("/", "_"): v for k, v in metrics.items()})
version = info.registered_model_version
mlflow.MlflowClient().set_registered_model_alias(UC_AGENT, "champion", version)
print(f"Registered {UC_AGENT} v{version}")

# COMMAND ----------

# MAGIC %md ## 5. Deploy (scale to zero, Review App) and let the storm-desk app query it

# COMMAND ----------

from datetime import timedelta

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.serving import ServingEndpointAccessControlRequest, ServingEndpointPermissionLevel

if DEPLOY:
    from databricks import agents

    w = WorkspaceClient()
    dep = agents.deploy(UC_AGENT, version, scale_to_zero=True,
                        tags={"project": "lonestar-grid-demo", "data": "synthetic"},
                        environment_vars={"LONESTAR_CATALOG": CATALOG, "LONESTAR_GENIE_SPACE_ID": GENIE_SPACE_ID})
    print("endpoint:", dep.endpoint_name, "\nreview app:", getattr(dep, "review_app_url", None))
    ep = w.serving_endpoints.wait_get_serving_endpoint_not_updating(dep.endpoint_name, timeout=timedelta(minutes=60))
    try:
        sp = w.apps.get(APP_NAME).service_principal_client_id
        w.serving_endpoints.update_permissions(ep.id, access_control_list=[ServingEndpointAccessControlRequest(
            service_principal_name=sp, permission_level=ServingEndpointPermissionLevel.CAN_QUERY)])
        print(f"granted CAN_QUERY on {dep.endpoint_name} to app {APP_NAME} ({sp})")
    except Exception as e:  # the app is optional (platform_tour creates it)
        print("app grant skipped:", str(e)[:200])
    r = w.api_client.do("POST", f"/serving-endpoints/{dep.endpoint_name}/invocations",
                        body={"input": [{"role": "user", "content": "How does Storm Mode avoid data leakage?"}]})
    print(r["output"][-1]["content"][0]["text"])
