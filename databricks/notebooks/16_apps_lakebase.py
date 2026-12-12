# Databricks notebook source
# MAGIC %md
# MAGIC # 16 - Databricks Apps and Lakebase (operational serving of Gold)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC 1. **Databricks App** `lonestar-storm-desk` (deployed by the bundle from `databricks/apps/storm_desk`):
# MAGIC    the app runs as its own service principal, so it gets read-only grants on Gold and nothing else.
# MAGIC 2. **Lakebase** (serverless Postgres, scale to zero): today's risk table is **synced** from Gold into
# MAGIC    Postgres, so an operational app can read it with millisecond latency over plain SQL.
# MAGIC
# MAGIC Cost: the app is stopped and Lakebase scales to zero after 5 idle minutes (see `teardown_ai.sh`).

# COMMAND ----------

# MAGIC %pip install -q "databricks-sdk>=0.89" "psycopg[binary]>=3.1"

# COMMAND ----------

dbutils.library.restartPython()

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("app_name", "lonestar-storm-desk")
CATALOG = dbutils.widgets.get("catalog")
APP = dbutils.widgets.get("app_name")
G, ML = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_ml"

from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
me = w.current_user.me().user_name
results = []


def note(concept, status, evidence):
    results.append((concept, status, str(evidence)[:300]))
    print(f"{concept}: {status} | {evidence}")

# COMMAND ----------

# MAGIC %md ## 1. Least-privilege grants for the app's service principal

# COMMAND ----------

try:
    app = w.apps.get(APP)
    sp = app.service_principal_client_id
    for stmt in (f"GRANT USE CATALOG ON CATALOG {CATALOG} TO `{sp}`",
                 f"GRANT USE SCHEMA, SELECT ON SCHEMA {G} TO `{sp}`"):
        spark.sql(stmt)
    note("Databricks App", "built", f"{app.url} | compute {app.compute_status.state.value} | SELECT on {G} only")
except Exception as e:
    note("Databricks App", "not deployed", str(e)[:200])

# COMMAND ----------

# MAGIC %md ## 2. Lakebase project, scale to zero, and a synced table

# COMMAND ----------

from databricks.sdk.service.postgres import (Project, ProjectSpec, SyncedTable, SyncedTableSyncedTableSpec,
                                             SyncedTableSyncedTableSpecSyncedTableSchedulingPolicy)

PROJECT = "lonestar-ops"
try:
    if not any(p.name.endswith(f"/{PROJECT}") for p in w.postgres.list_projects()):
        w.postgres.create_project(project=Project(spec=ProjectSpec(display_name="Lone Star Grid ops (synthetic)",
                                                                   pg_version=17)), project_id=PROJECT).wait()
    branch = next(iter(w.postgres.list_branches(parent=f"projects/{PROJECT}"))).name
    endpoint = next(iter(w.postgres.list_endpoints(parent=branch)))
    print("branch:", branch, "| endpoint:", endpoint.name)

    # Scale to zero after 5 idle minutes. The default is 24 hours, which would bill a whole day per demo.
    try:
        from databricks.sdk.service.postgres import Endpoint, EndpointSpec, FieldMask
        from google.protobuf.duration_pb2 import Duration
        w.postgres.update_endpoint(name=endpoint.name, endpoint=Endpoint(name=endpoint.name, spec=EndpointSpec(
            endpoint_type=endpoint.status.endpoint_type, suspend_timeout_duration=Duration(seconds=300))),
            update_mask=FieldMask(field_mask=["spec.suspension"])).wait()
    except Exception as e:  # fallback: `databricks postgres update-endpoint <endpoint> spec.suspension ...` (README)
        print("could not set scale-to-zero from the SDK:", str(e)[:200])
    print("suspend after:", w.postgres.get_endpoint(name=endpoint.name).status.suspend_timeout_duration)

    SYNCED = f"{ML}.segment_risk_lakebase"
    try:
        w.postgres.delete_synced_table(name=f"synced_tables/{SYNCED}")
    except Exception:
        pass
    w.postgres.create_synced_table(synced_table=SyncedTable(spec=SyncedTableSyncedTableSpec(
        source_table_full_name=f"{G}.segment_risk_latest", branch=branch, primary_key_columns=["segment_id"],
        scheduling_policy=SyncedTableSyncedTableSpecSyncedTableSchedulingPolicy.SNAPSHOT,
        postgres_database="databricks_postgres", create_database_objects_if_missing=True)),
        synced_table_id=SYNCED).wait()
    note("Lakebase synced table", "built", f"{G}.segment_risk_latest -> {SYNCED} on {branch}")
except Exception as e:
    note("Lakebase", "not available here", str(e)[:300])

# COMMAND ----------

# MAGIC %md ## 3. Read it back over Postgres (OAuth token, no stored password)

# COMMAND ----------

import time

import psycopg

try:
    ep = w.postgres.get_endpoint(name=endpoint.name)
    host = ep.status.hosts.host
    cred = w.postgres.generate_database_credential(endpoint=endpoint.name)
    for attempt in range(30):  # the first snapshot sync can take a few minutes
        try:
            with psycopg.connect(host=host, dbname="databricks_postgres", user=me, password=cred.token,
                                 sslmode="require") as conn:
                t0 = time.perf_counter()
                rows = conn.execute(f"""SELECT segment_id, zone, round(risk_probability::numeric * 100, 2)
                                        FROM "lonestar_ml"."segment_risk_lakebase"
                                        ORDER BY risk_probability DESC LIMIT 5""").fetchall()
                ms = (time.perf_counter() - t0) * 1000
            break
        except Exception as inner:
            last = inner
            time.sleep(20)
    else:
        raise last
    print(rows)
    note("Lakebase read", "built", f"top-5 risk in {ms:.0f} ms over Postgres")
except Exception as e:
    note("Lakebase read", "not verified", str(e)[:300])

# COMMAND ----------

display(spark.createDataFrame(results, "concept string, status string, evidence string"))
