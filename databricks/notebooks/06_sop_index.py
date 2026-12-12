# Databricks notebook source
# MAGIC %md
# MAGIC # 06 - SOP library into Mosaic AI Vector Search
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC * The 18 synthetic SOP chunks from the app (`api/domain/rag.py`) land in the Delta table
# MAGIC   `lonestar_ml.sop_chunks` with Change Data Feed on.
# MAGIC * A **Delta Sync index** with **managed embeddings** (`databricks-gte-large-en`) keeps itself in step
# MAGIC   with that table, so editing an SOP row and syncing re-embeds only what changed.
# MAGIC * The Vector Search endpoint bills while it exists. `databricks/scripts/teardown_ai.sh` deletes it after a demo.

# COMMAND ----------

# MAGIC %pip install -q databricks-vectorsearch
# MAGIC %restart_python

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("vs_endpoint", "lonestar-vs")
CATALOG = dbutils.widgets.get("catalog")
VS_ENDPOINT = dbutils.widgets.get("vs_endpoint")
ML = f"{CATALOG}.lonestar_ml"
TABLE, INDEX = f"{ML}.sop_chunks", f"{ML}.sop_chunks_index"
EMBEDDING = "databricks-gte-large-en"

# COMMAND ----------

# Read the SOP list straight out of the app's source file (a literal), so both the app and the lakehouse
# use one SOP corpus without importing the app's BM25/sklearn dependencies.
import ast
import os

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
src = open(f"{repo_root}/api/domain/rag.py").read()
tree = ast.parse(src)
SOPS = next(ast.literal_eval(n.value) for n in tree.body
            if isinstance(n, ast.AnnAssign) and getattr(n.target, "id", "") == "SOPS")
assert len(SOPS) == 18, len(SOPS)

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {ML}")
rows = [(s["doc_id"], s["title"], s["text"], f'{s["doc_id"]} {s["title"]}. {s["text"]}') for s in SOPS]
df = spark.createDataFrame(rows, "doc_id STRING, title STRING, text STRING, content STRING")
spark.sql(f"""CREATE TABLE IF NOT EXISTS {TABLE} (doc_id STRING NOT NULL, title STRING, text STRING, content STRING)
              TBLPROPERTIES (delta.enableChangeDataFeed = true)
              COMMENT 'Synthetic SOP chunks for the storm-briefing agent (fictional utility)'""")
df.createOrReplaceTempView("sops_src")
spark.sql(f"""MERGE INTO {TABLE} t USING sops_src s ON t.doc_id = s.doc_id
              WHEN MATCHED AND (t.text <> s.text OR t.title <> s.title) THEN UPDATE SET *
              WHEN NOT MATCHED THEN INSERT *
              WHEN NOT MATCHED BY SOURCE THEN DELETE""")
display(spark.table(TABLE).orderBy("doc_id"))

# COMMAND ----------

import time
from databricks.vector_search.client import VectorSearchClient

vsc = VectorSearchClient(disable_notice=True)
if VS_ENDPOINT not in [e["name"] for e in vsc.list_endpoints().get("endpoints", [])]:
    vsc.create_endpoint(name=VS_ENDPOINT, endpoint_type="STANDARD")
vsc.wait_for_endpoint(name=VS_ENDPOINT, verbose=True)

existing = [i["name"] for i in vsc.list_indexes(name=VS_ENDPOINT).get("vector_indexes", [])]
if INDEX in existing:
    index = vsc.get_index(endpoint_name=VS_ENDPOINT, index_name=INDEX)
    index.sync()
else:
    index = vsc.create_delta_sync_index(
        endpoint_name=VS_ENDPOINT, index_name=INDEX, source_table_name=TABLE, primary_key="doc_id",
        pipeline_type="TRIGGERED", embedding_source_column="content", embedding_model_endpoint_name=EMBEDDING)

# Wait until the index is online and holds all 18 chunks.
for _ in range(90):
    st = index.describe().get("status", {})
    if st.get("ready") and st.get("indexed_row_count", 0) >= len(SOPS):
        break
    time.sleep(20)
print(index.describe().get("status"))

# COMMAND ----------

# MAGIC %md ## Try it: semantic search finds the right SOPs without keyword overlap

# COMMAND ----------

for q in ["trees close to wires before a hurricane", "who is allowed to open a recloser",
          "what if the weather vendor is down"]:
    res = index.similarity_search(query_text=q, columns=["doc_id", "title"], num_results=3)
    print(q, "->", [(r[0], r[1]) for r in res["result"]["data_array"]])
