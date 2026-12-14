# Databricks notebook source
# MAGIC %md
# MAGIC # 25 - Ask Lone Star Grid: index the app itself (Volume, chunk, Vector Search, retrieval eval)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC The knowledge base for an assistant that knows the whole application:
# MAGIC 1. The repo's specs, rules, READMEs, UC standards, bundle, notebooks, agent / guardrail / API code and the web
# MAGIC    app's explanatory content (`databricks/rag/app_docs.py` lists them) are copied, with their paths, into the
# MAGIC    UC Volume **`lonestar_docs.app_docs`**. The Volume is the governed system of record for the documents.
# MAGIC 2. The files are read back **from the Volume** and chunked by structure: markdown by heading path, notebooks by
# MAGIC    cell under the nearest `%md` heading, Python by top-level def / class, YAML by resource key, TS by content
# MAGIC    entry. Each chunk carries `source_path`, `source_kind` and `section`, cited as `[path § section]`.
# MAGIC 3. Chunks land in **`lonestar_docs.app_doc_chunks`** (Change Data Feed on, tagged) under a **Delta Sync Vector
# MAGIC    Search index** with managed `databricks-gte-large-en` embeddings, on the existing `lonestar-vs` endpoint.
# MAGIC 4. **Retrieval eval** before any LLM: recall@1/3/5 on the labelled questions, ANN vs HYBRID, logged to
# MAGIC    `lonestar_docs.app_retrieval_eval` and MLflow, with the chunking and embedding recorded as params.

# COMMAND ----------

# MAGIC %pip install -q databricks-vectorsearch "mlflow[databricks]>=3.1"
# MAGIC %restart_python

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("vs_endpoint", "lonestar-vs")
CATALOG = dbutils.widgets.get("catalog")
VS_ENDPOINT = dbutils.widgets.get("vs_endpoint")
DOCS = f"{CATALOG}.lonestar_docs"
VOLUME = f"/Volumes/{CATALOG}/lonestar_docs/app_docs"
EMBEDDING = "databricks-gte-large-en"

import os
import shutil
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path[:0] = [f"{repo_root}/databricks/rag"]
import app_docs  # noqa: E402
from app_eval_questions import APP_EVAL_QUESTIONS  # noqa: E402

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DOCS}")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {DOCS}.app_docs COMMENT 'Lone Star Grid repo documents and code indexed "
          f"by the Ask Lone Star Grid assistant (synthetic demo, fictional utility)'")
spark.sql(f"ALTER VOLUME {DOCS}.app_docs SET TAGS ('domain' = 'documents', 'doc_type' = 'standard', "
          f"'data' = 'synthetic')")

# Workspace files synced by the bundle -> Volume, keeping the repo path. A full refresh: stale files are removed.
sources = app_docs.list_sources(repo_root)
shutil.rmtree(VOLUME + "/repo", ignore_errors=True)
for rel, _ in sources:
    dst = f"{VOLUME}/repo/{rel}"
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy(f"{repo_root}/{rel}", dst)
# The bundle syncs notebooks as notebook objects (no .py on disk), so export their source through the Workspace API.
import base64

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.workspace import ExportFormat, ObjectType

w = WorkspaceClient()
nb_dir = f"{repo_root}/databricks/notebooks".removeprefix("/Workspace")
for obj in w.workspace.list(nb_dir):
    if obj.object_type == ObjectType.NOTEBOOK:
        rel = f"databricks/notebooks/{obj.path.rsplit('/', 1)[1]}.py"
        if app_docs.kind_of(rel) and rel not in {r for r, _ in sources}:
            src = base64.b64decode(w.workspace.export(obj.path, format=ExportFormat.SOURCE).content)
            os.makedirs(os.path.dirname(f"{VOLUME}/repo/{rel}"), exist_ok=True)
            with open(f"{VOLUME}/repo/{rel}", "wb") as fh:
                fh.write(src)
            sources.append((rel, "notebook"))
print(f"{len(sources)} files copied to {VOLUME}/repo")
assert {"CLAUDE.md", "BUILD_SPEC.md", "databricks.yml", "api/domain/guardrails.py"} <= {r for r, _ in sources}, \
    "bundle sync did not bring the docs; check sync.exclude in databricks.yml"

# COMMAND ----------

# MAGIC %md ## Read from the Volume and chunk by structure

# COMMAND ----------

files = (spark.read.format("binaryFile").option("recursiveFileLookup", "true").load(f"{VOLUME}/repo")
         .select("path", "content", "modificationTime").collect())
chunks = []
for f in files:
    rel = f.path.split("/app_docs/repo/", 1)[1]
    kind = app_docs.kind_of(rel)
    if kind:
        for c in app_docs.chunk_file(rel, bytes(f.content).decode("utf-8", errors="replace"), kind):
            chunks.append({**c, "doc_uri": f"{VOLUME}/repo/{rel}"})

COLS = ["chunk_id", "source_path", "source_kind", "section", "seq", "doc_uri", "text", "content", "chars"]
(spark.createDataFrame([[c[k] for k in COLS] for c in chunks],
                       "chunk_id STRING, source_path STRING, source_kind STRING, section STRING, seq INT, "
                       "doc_uri STRING, text STRING, content STRING, chars INT")
 .createOrReplaceTempView("app_src"))
spark.sql(f"""CREATE OR REPLACE TABLE {DOCS}.app_doc_chunks TBLPROPERTIES (delta.enableChangeDataFeed = true)
  COMMENT 'Structure-aware chunks of the Lone Star Grid repo (docs, rules, bundle, notebooks, code, web content); '
          'source of the app_doc_chunks_index Vector Search index'
  AS SELECT *, current_timestamp() AS indexed_ts FROM app_src""")
spark.sql(f"ALTER TABLE {DOCS}.app_doc_chunks ALTER COLUMN chunk_id SET NOT NULL")
spark.sql(f"ALTER TABLE {DOCS}.app_doc_chunks SET TAGS ('domain' = 'documents', 'layer' = 'gold', "
          f"'doc_type' = 'standard', 'data' = 'synthetic')")
display(spark.sql(f"SELECT source_kind, count(DISTINCT source_path) files, count(*) chunks, round(avg(chars)) avg_chars "
                  f"FROM {DOCS}.app_doc_chunks GROUP BY ALL ORDER BY chunks DESC"))

# COMMAND ----------

# MAGIC %md ## Delta Sync Vector Search index (reuses the lonestar-vs endpoint)

# COMMAND ----------

import time

from databricks.vector_search.client import VectorSearchClient

vsc = VectorSearchClient(disable_notice=True)
if VS_ENDPOINT not in [e["name"] for e in vsc.list_endpoints().get("endpoints", [])]:
    vsc.create_endpoint(name=VS_ENDPOINT, endpoint_type="STANDARD")
vsc.wait_for_endpoint(name=VS_ENDPOINT, verbose=True)

INDEX = f"{DOCS}.app_doc_chunks_index"
if INDEX in [i["name"] for i in vsc.list_indexes(name=VS_ENDPOINT).get("vector_indexes", [])]:
    idx = vsc.get_index(endpoint_name=VS_ENDPOINT, index_name=INDEX)
    idx.sync()
else:
    idx = vsc.create_delta_sync_index(
        endpoint_name=VS_ENDPOINT, index_name=INDEX, source_table_name=f"{DOCS}.app_doc_chunks",
        primary_key="chunk_id", pipeline_type="TRIGGERED", embedding_source_column="content",
        embedding_model_endpoint_name=EMBEDDING, columns_to_sync=["chunk_id", "source_path", "source_kind",
                                                                  "section", "doc_uri", "text", "content"])
time.sleep(30)  # let a triggered sync start before polling, so a stale "ready" is not taken as done
for _ in range(90):
    st = idx.describe().get("status", {})
    if st.get("ready") and st.get("indexed_row_count", 0) == len(chunks):
        break
    time.sleep(20)
print("indexed", idx.describe().get("status", {}).get("indexed_row_count"), "of", len(chunks))

# COMMAND ----------

# MAGIC %md ## Retrieval eval: recall@k by source file, ANN vs HYBRID

# COMMAND ----------

import mlflow
from pyspark.sql import functions as F

user = spark.sql("SELECT current_user()").first()[0]
mlflow.set_experiment(f"/Users/{user}/lonestar/app_assistant_experiment")
spark.createDataFrame([(i, q["q"], q["kind"], q["sources"], q["facts"], q.get("tool"))
                       for i, q in enumerate(APP_EVAL_QUESTIONS)],
                      "qid INT, question STRING, kind STRING, expected_sources ARRAY<STRING>, "
                      "expected_facts ARRAY<STRING>, expected_tool STRING") \
    .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{DOCS}.app_eval_questions")

docs_q = [q for q in APP_EVAL_QUESTIONS if q["kind"] == "docs"]
K, results, misses = [1, 3, 5], [], []
for qtype in ("ANN", "HYBRID"):
    hits = {k: 0.0 for k in K}
    for q in docs_q:
        res = idx.similarity_search(query_text=q["q"], columns=["chunk_id", "source_path"], num_results=max(K),
                                    query_type=qtype)
        paths = [r[1] for r in res.get("result", {}).get("data_array", [])]
        for k in K:
            hits[k] += app_docs.recall_at_k(paths, q["sources"], k)
        if qtype == "HYBRID" and not app_docs.recall_at_k(paths, q["sources"], 5):
            misses.append((q["q"], paths))
    results.append((qtype, *[round(hits[k] / len(docs_q), 3) for k in K]))
for q, paths in misses:
    print("HYBRID miss@5:", q, "->", paths)

df = spark.createDataFrame(results, "query_type STRING, recall_at_1 DOUBLE, recall_at_3 DOUBLE, recall_at_5 DOUBLE")
(df.withColumn("chunks", F.lit(len(chunks))).withColumn("files", F.lit(len(sources)))
 .withColumn("embedding", F.lit(EMBEDDING)).withColumn("run_ts", F.current_timestamp())
 .write.mode("append").option("mergeSchema", "true").saveAsTable(f"{DOCS}.app_retrieval_eval"))
with mlflow.start_run(run_name="app_docs_retrieval_eval"):
    mlflow.log_params({"embedding": EMBEDDING, "chunking": f"structure-aware, max {app_docs.MAX_CHARS} chars",
                       "files": len(sources), "chunks": len(chunks), "questions": len(docs_q)})
    for qtype, r1, r3, r5 in results:
        mlflow.log_metrics({f"{qtype.lower()}_recall_at_1": r1, f"{qtype.lower()}_recall_at_3": r3,
                            f"{qtype.lower()}_recall_at_5": r5})
display(df)
