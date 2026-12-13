# Databricks notebook source
# MAGIC %md
# MAGIC # 23 - Equipment manuals: parse, chunk, index, and measure retrieval
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC 1. Five fictional O&M manuals (PDF, with tables, fault-code lists and diagrams; `databricks/manuals/`) land in
# MAGIC    the UC Volume `lonestar_docs.equipment_manuals`.
# MAGIC 2. **`ai_parse_document`** turns each PDF into typed elements (section headers, text, HTML tables, figures with
# MAGIC    AI descriptions). The parse result is kept as a VARIANT in `manuals_parsed`.
# MAGIC 3. **Chunking strategy** (`databricks/rag/chunking.py`): follow numbered sections, keep each table whole with
# MAGIC    its caption, describe figures, drop repeated headers and footers, and prefix a breadcrumb. A naive fixed
# MAGIC    800-character chunker is built too, as a baseline.
# MAGIC 4. Both land in Delta (Change Data Feed on) under **Delta Sync Vector Search indexes** with managed
# MAGIC    `databricks-gte-large-en` embeddings.
# MAGIC 5. **Retrieval eval**: 24 labelled technician questions, recall@1/3/5 for {structured, fixed} x {vector, hybrid}.
# MAGIC    Results go to `lonestar_docs.retrieval_eval` and an MLflow run.

# COMMAND ----------

# MAGIC %pip install -q databricks-vectorsearch "mlflow[databricks]>=3.1" pypdf
# MAGIC %restart_python

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("vs_endpoint", "lonestar-vs")
CATALOG = dbutils.widgets.get("catalog")
VS_ENDPOINT = dbutils.widgets.get("vs_endpoint")
DOCS = f"{CATALOG}.lonestar_docs"
VOLUME = f"/Volumes/{CATALOG}/lonestar_docs/equipment_manuals"
EMBEDDING = "databricks-gte-large-en"

import os
import shutil
import sys

nb_path = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
repo_root = os.path.dirname(os.path.dirname(os.path.dirname(nb_path)))
if not repo_root.startswith("/Workspace"):
    repo_root = "/Workspace" + repo_root
sys.path[:0] = [f"{repo_root}/databricks/manuals", f"{repo_root}/databricks/rag"]
from chunking import elements_from_plain_text, fixed_chunks, recall_at_k, structure_chunks  # noqa: E402
from content import MANUALS  # noqa: E402
from eval_questions import EVAL_QUESTIONS  # noqa: E402

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {DOCS} COMMENT 'Unstructured documents: equipment manuals, parsed elements, "
          f"chunks and vector indexes (fictional manuals, synthetic)'")
spark.sql(f"ALTER SCHEMA {DOCS} SET TAGS ('domain' = 'documents', 'data' = 'synthetic')")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {DOCS}.equipment_manuals COMMENT 'Equipment O&M manuals (PDF), fictional'")
for m in MANUALS:
    shutil.copy(f"{repo_root}/databricks/manuals/pdf/{m['manual_id']}.pdf", f"{VOLUME}/{m['manual_id']}.pdf")
display(dbutils.fs.ls(VOLUME))

# COMMAND ----------

# MAGIC %md ## Parse with ai_parse_document

# COMMAND ----------

import json

try:
    spark.sql(f"""CREATE OR REPLACE TABLE {DOCS}.manuals_parsed
      COMMENT 'ai_parse_document output (schema 2.0) per manual PDF' AS
      SELECT regexp_extract(path, '([^/]+)[.]pdf$', 1) AS manual_id, path, length(content) AS bytes,
             ai_parse_document(content, map('version', '2.0', 'descriptionElementTypes', 'figure')) AS parsed,
             'ai_parse_document' AS parse_method, current_timestamp() AS parsed_ts
      FROM read_files('{VOLUME}', format => 'binaryFile')""")
    parsed = {r.manual_id: (r.path, json.loads(r.doc)) for r in spark.sql(
        f"SELECT manual_id, path, to_json(parsed) AS doc FROM {DOCS}.manuals_parsed").collect()}
    PARSE_METHOD = "ai_parse_document"
except Exception as e:  # keep the demo runnable in regions without ai_parse_document
    print("ai_parse_document unavailable, falling back to pypdf:", str(e)[:300])
    import pypdf
    parsed, PARSE_METHOD = {}, "pypdf_fallback"
    for m in MANUALS:
        path = f"{VOLUME}/{m['manual_id']}.pdf"
        pages = [p.extract_text() for p in pypdf.PdfReader(path).pages]
        parsed[m["manual_id"]] = (path, {"fallback_elements": elements_from_plain_text(pages)})


def elements_of(doc: dict) -> list[dict]:
    if "fallback_elements" in doc:
        return doc["fallback_elements"]
    out = []
    for el in doc.get("document", {}).get("elements", []):
        bbox = el.get("bbox") or [{}]
        out.append({"type": el.get("type"), "content": el.get("content") or "",
                    "description": el.get("description") or "", "page": (bbox[0] or {}).get("page_id")})
    return out


from collections import Counter

for mid, (_, doc) in parsed.items():
    print(mid, PARSE_METHOD, Counter(e["type"] for e in elements_of(doc)))

# COMMAND ----------

# MAGIC %md ## Chunk two ways and land in Delta

# COMMAND ----------

by_id = {m["manual_id"]: m for m in MANUALS}
structured, fixed = [], []
for mid, (path, doc) in sorted(parsed.items()):
    els = elements_of(doc)
    for c in structure_chunks(els, by_id[mid]):
        structured.append({**c, "doc_uri": f"{path}#page={(c['page'] or 0) + 1}", "parse_method": PARSE_METHOD})
    for c in fixed_chunks(els, by_id[mid]):
        fixed.append({**c, "doc_uri": path, "parse_method": PARSE_METHOD})

S_COLS = ["chunk_id", "manual_id", "model", "equipment_class", "section_id", "section_title", "chunk_type", "page",
          "doc_uri", "text", "content", "parse_method"]
schema_s = ("chunk_id STRING, manual_id STRING, model STRING, equipment_class STRING, section_id STRING, "
            "section_title STRING, chunk_type STRING, page INT, doc_uri STRING, text STRING, content STRING, "
            "parse_method STRING")
spark.createDataFrame([[c.get(k) for k in S_COLS] for c in structured], schema_s).createOrReplaceTempView("s_src")
F_COLS = ["chunk_id", "manual_id", "model", "equipment_class", "section_id", "section_ids", "chunk_type", "doc_uri",
          "text", "content", "parse_method"]
schema_f = ("chunk_id STRING, manual_id STRING, model STRING, equipment_class STRING, section_id STRING, "
            "section_ids ARRAY<STRING>, chunk_type STRING, doc_uri STRING, text STRING, content STRING, "
            "parse_method STRING")
spark.createDataFrame([[c.get(k) for k in F_COLS] for c in fixed], schema_f).createOrReplaceTempView("f_src")

for table, src, comment in [
        ("manual_chunks", "s_src", "Structure-aware manual chunks (sections, whole tables, figure descriptions)"),
        ("manual_chunks_fixed", "f_src", "Baseline: fixed 800-character manual chunks with 150 overlap")]:
    spark.sql(f"CREATE OR REPLACE TABLE {DOCS}.{table} TBLPROPERTIES (delta.enableChangeDataFeed = true) "
              f"COMMENT '{comment}' AS SELECT * FROM {src}")
    spark.sql(f"ALTER TABLE {DOCS}.{table} ALTER COLUMN chunk_id SET NOT NULL")
display(spark.sql(f"SELECT model, chunk_type, count(*) n, round(avg(length(text))) avg_chars "
                  f"FROM {DOCS}.manual_chunks GROUP BY ALL ORDER BY 1, 2"))

# COMMAND ----------

# MAGIC %md ## Vector Search: one Delta Sync index per chunking strategy

# COMMAND ----------

import time

from databricks.vector_search.client import VectorSearchClient

vsc = VectorSearchClient(disable_notice=True)
if VS_ENDPOINT not in [e["name"] for e in vsc.list_endpoints().get("endpoints", [])]:
    vsc.create_endpoint(name=VS_ENDPOINT, endpoint_type="STANDARD")
vsc.wait_for_endpoint(name=VS_ENDPOINT, verbose=True)

INDEXES = {"structured": (f"{DOCS}.manual_chunks", len(structured)),
           "fixed": (f"{DOCS}.manual_chunks_fixed", len(fixed))}
existing = [i["name"] for i in vsc.list_indexes(name=VS_ENDPOINT).get("vector_indexes", [])]
idx = {}
for name, (table, _) in INDEXES.items():
    index_name = f"{table}_index"
    if index_name in existing:
        idx[name] = vsc.get_index(endpoint_name=VS_ENDPOINT, index_name=index_name)
        idx[name].sync()
    else:
        idx[name] = vsc.create_delta_sync_index(
            endpoint_name=VS_ENDPOINT, index_name=index_name, source_table_name=table, primary_key="chunk_id",
            pipeline_type="TRIGGERED", embedding_source_column="content", embedding_model_endpoint_name=EMBEDDING)
for name, (table, n) in INDEXES.items():
    for _ in range(90):
        st = idx[name].describe().get("status", {})
        if st.get("ready") and st.get("indexed_row_count", 0) >= n:
            break
        time.sleep(20)
    print(name, idx[name].describe().get("status", {}).get("indexed_row_count"), "of", n)

# COMMAND ----------

# MAGIC %md ## Retrieval eval: recall@k on 24 labelled questions

# COMMAND ----------

import mlflow

user = spark.sql("SELECT current_user()").first()[0]
mlflow.set_experiment(f"/Users/{user}/lonestar/field_assistant_experiment")
spark.createDataFrame([(i, q["q"], q["sections"], q["facts"]) for i, q in enumerate(EVAL_QUESTIONS)],
                      "qid INT, question STRING, expected_sections ARRAY<STRING>, expected_facts ARRAY<STRING>") \
    .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{DOCS}.eval_questions")

results, K = [], [1, 3, 5]
for strategy in ("structured", "fixed"):
    cols = ["chunk_id", "section_id"] + (["section_ids"] if strategy == "fixed" else [])
    for qtype in ("ANN", "HYBRID"):
        hits = {k: 0.0 for k in K}
        for q in EVAL_QUESTIONS:
            res = idx[strategy].similarity_search(query_text=q["q"], columns=cols, num_results=max(K),
                                                  query_type=qtype)
            names = [c["name"] for c in res["manifest"]["columns"]]
            rows = [dict(zip(names, r)) for r in res.get("result", {}).get("data_array", [])]
            secs = [list(r.get("section_ids") or [r["section_id"]]) for r in rows]
            for k in K:
                hits[k] += recall_at_k(secs, q["sections"], k)
        results.append((strategy, qtype, *[round(hits[k] / len(EVAL_QUESTIONS), 3) for k in K]))

df = spark.createDataFrame(results, "chunking STRING, query_type STRING, recall_at_1 DOUBLE, recall_at_3 DOUBLE, "
                                    "recall_at_5 DOUBLE")
from pyspark.sql import functions as F

(df.withColumn("parse_method", F.lit(PARSE_METHOD)).withColumn("run_ts", F.current_timestamp())
 .write.mode("append").option("mergeSchema", "true").saveAsTable(f"{DOCS}.retrieval_eval"))
with mlflow.start_run(run_name="manual_retrieval_eval"):
    mlflow.log_params({"embedding": EMBEDDING, "parse_method": PARSE_METHOD, "questions": len(EVAL_QUESTIONS),
                       "structured_chunks": len(structured), "fixed_chunks": len(fixed)})
    for strategy, qtype, r1, r3, r5 in results:
        mlflow.log_metrics({f"{strategy}_{qtype.lower()}_recall_at_1": r1, f"{strategy}_{qtype.lower()}_recall_at_3": r3,
                            f"{strategy}_{qtype.lower()}_recall_at_5": r5})
display(df)
