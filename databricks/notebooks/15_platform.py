# Databricks notebook source
# MAGIC %md
# MAGIC # 15 - Platform: observability, security and collaboration
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC | Concept | What this builds |
# MAGIC |---|---|
# MAGIC | **System tables** | cost by product, audit trail and table lineage views in Gold |
# MAGIC | **Secrets** | a secret scope; the value is redacted when a notebook prints it |
# MAGIC | **Cluster policies** | a policy that caps classic clusters (size, auto-stop, tags) |
# MAGIC | **Delta Sharing** | a share of the Gold reliability tables, ready for a regulator or partner |
# MAGIC | **Git folders** | this public repo cloned into the workspace |
# MAGIC | **SQL editor** | a saved query people can open, schedule or alert on |
# MAGIC
# MAGIC Every step is idempotent, and none of these objects costs anything while idle.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("warehouse_id", "540049100528eaea")
CATALOG = dbutils.widgets.get("catalog")
WH = dbutils.widgets.get("warehouse_id")
G = f"{CATALOG}.lonestar_gold"

import json
import secrets as pysecrets

from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
me = w.current_user.me().user_name
WSID = w.get_workspace_id()
results = []


def note(concept, status, evidence):
    results.append((concept, status, str(evidence)[:300]))
    print(f"{concept}: {status} | {evidence}")

# COMMAND ----------

# MAGIC %md ## System tables: cost, audit, lineage

# COMMAND ----------

views = {
    "v_cost_by_product": f"""SELECT usage_date, billing_origin_product AS product, sku_name,
        round(sum(usage_quantity), 3) AS dbus
      FROM system.billing.usage WHERE workspace_id = {WSID}
        AND usage_date >= current_date() - INTERVAL 30 DAYS GROUP BY ALL""",
    "v_audit_recent": f"""SELECT event_time, service_name, action_name, user_identity.email AS actor,
        response.status_code AS status
      FROM system.access.audit WHERE workspace_id = {WSID}
        AND event_date >= current_date() - INTERVAL 7 DAYS""",
    "v_lineage_gold": f"""SELECT DISTINCT source_table_full_name, target_table_full_name, entity_type
      FROM system.access.table_lineage
      WHERE target_table_catalog = '{CATALOG}' AND target_table_schema = 'lonestar_gold'
        AND event_date >= current_date() - INTERVAL 30 DAYS""",
}
for name, body in views.items():
    try:
        spark.sql(f"CREATE OR REPLACE VIEW {G}.{name} COMMENT 'System-table view (platform demo)' AS {body}")
        note(f"System tables: {name}", "built", f"{spark.table(f'{G}.{name}').count()} rows")
    except Exception as e:
        note(f"System tables: {name}", "not available here", str(e)[:200])
if spark.catalog.tableExists(f"{G}.v_cost_by_product"):
    display(spark.sql(f"SELECT product, round(sum(dbus), 2) AS dbus_30d FROM {G}.v_cost_by_product GROUP BY 1 ORDER BY 2 DESC"))

# COMMAND ----------

# MAGIC %md ## Secrets

# COMMAND ----------

SCOPE = "lonestar-demo"
if SCOPE not in [s.name for s in w.secrets.list_scopes()]:
    w.secrets.create_scope(scope=SCOPE)
# A throwaway demo value: it stands in for a real credential (an OMS API key, say) and protects nothing.
w.secrets.put_secret(scope=SCOPE, key="oms_api_key", string_value="demo-" + pysecrets.token_hex(8))
shown = dbutils.secrets.get(SCOPE, "oms_api_key")
print("printing the secret gives:", shown)  # Databricks redacts it in output
note("Secrets", "built", f"scope {SCOPE}, keys {[k.key for k in w.secrets.list_secrets(SCOPE)]}")

# COMMAND ----------

# MAGIC %md ## Cluster policy (governs classic compute; serverless needs none)

# COMMAND ----------

POLICY = "Lone Star Grid - small demo clusters"
definition = {
    "autotermination_minutes": {"type": "fixed", "value": 15},
    "num_workers": {"type": "range", "maxValue": 2, "defaultValue": 1},
    "spark_version": {"type": "unlimited", "defaultValue": "auto:latest-lts"},
    "custom_tags.project": {"type": "fixed", "value": "lonestar-grid-demo"},
    "data_security_mode": {"type": "fixed", "value": "USER_ISOLATION"},
}
try:
    existing = [p for p in w.cluster_policies.list() if p.name == POLICY]
    if existing:
        w.cluster_policies.edit(policy_id=existing[0].policy_id, name=POLICY, definition=json.dumps(definition))
    else:
        w.cluster_policies.create(name=POLICY, definition=json.dumps(definition),
                                  description="Max 2 workers, 15-minute auto-stop, project tag. Synthetic demo.")
    note("Cluster policy", "built", POLICY)
except Exception as e:
    note("Cluster policy", "not available here", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## Delta Sharing

# COMMAND ----------

from databricks.sdk.service import sharing

SHARE = "lonestar_reliability_share"
try:
    if SHARE not in [s.name for s in w.shares.list_shares()]:
        w.shares.create(name=SHARE, comment="Reliability KPIs for a regulator or partner (synthetic demo data)")
    current = {o.name for o in (w.shares.get(SHARE, include_shared_data=True).objects or [])}
    adds = [sharing.SharedDataObjectUpdate(action=sharing.SharedDataObjectUpdateAction.ADD,
                                           data_object=sharing.SharedDataObject(name=t, data_object_type="TABLE"))
            for t in (f"{G}.fact_zone_month", f"{G}.dim_zone", f"{G}.kpi_reliability_monthly") if t not in current]
    if adds:
        w.shares.update(name=SHARE, updates=adds)
    note("Delta Sharing", "built", [o.name for o in w.shares.get(SHARE, include_shared_data=True).objects])
except Exception as e:
    note("Delta Sharing", "not available here", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## Git folder

# COMMAND ----------

GIT_PATH = f"/Users/{me}/lone-star-grid-outage-demo"  # the Repos API takes the path without /Workspace
try:
    repo = next((r for r in w.repos.list(path_prefix=GIT_PATH)), None)
    if repo is None:
        repo = w.repos.create(url="https://github.com/nareshagarwalTech/lone-star-grid-outage-demo",
                              provider="gitHub", path=GIT_PATH)
    note("Git folder", "built", f"{repo.path} on branch {repo.branch}")
except Exception as e:
    note("Git folder", "not available here", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## Saved query in the SQL editor

# COMMAND ----------

from databricks.sdk.service import sql as dbsql

QNAME = "Lone Star Grid - SAIDI by zone (metric view)"
QTEXT = f"""-- Synthetic demo data — fictional utility.
SELECT zone_name, year, round(MEASURE(saidi_min), 1) AS saidi_min, round(MEASURE(saifi), 3) AS saifi
FROM {G}.mv_reliability GROUP BY ALL ORDER BY year, saidi_min DESC"""
try:
    old = [q for q in w.queries.list() if q.display_name == QNAME]
    for q in old:
        w.queries.delete(q.id)
    q = w.queries.create(query=dbsql.CreateQueryRequestQuery(display_name=QNAME, warehouse_id=WH, query_text=QTEXT,
                                                             description="Saved query over the metric view"))
    note("SQL editor saved query", "built", q.id)
except Exception as e:
    note("SQL editor saved query", "not available here", str(e)[:200])

# COMMAND ----------

display(spark.createDataFrame(results, "concept string, status string, evidence string"))
