# Lone Star Grid on Databricks

_Synthetic demo data — fictional utility. Not an EY or Eversource system._

The app's medallion flow, rebuilt on Databricks with Delta Lake and Unity Catalog and deployed as an
**Asset Bundle** (`databricks.yml` at the repo root). One **Lakeflow Job** runs it all on serverless
compute (no clusters to manage or leave running) in about 8 minutes.

```
00 land ─► 01 Bronze ─► 02 Silver pipeline ─► 03 Gold ─┬─► 04 train + score
 (Volume)  (Auto Loader)  (declarative, DQ, SCD2)       └─► 05 governance + cost
```

| Step | Code | What it does | Output |
|---|---|---|---|
| 00 | `notebooks/00_land_raw` | Runs the app's seeded generator (`api/domain/generators.py`) and drops 13 feeds, including an asset change feed, as monthly CSV/JSON files into a UC Volume | `/Volumes/workspace/lonestar_bronze/raw_landing/*` |
| 01 | `notebooks/01_bronze_autoloader` | Auto Loader (`cloudFiles`, `availableNow`) loads each new file once, with schema inference, `_rescued_data`, `_source_file`, `_ingest_ts` | `lonestar_bronze.*_raw` |
| 02 | `notebooks/02_silver_pipeline` | **Lakeflow Declarative Pipeline**: typed tables, `expect_all_or_drop` expectations with pass rates in the UI, a quarantine table with reason codes, and `assets_history` as **SCD type 2 via AUTO CDC** | `lonestar_silver.*` |
| 03 | `notebooks/03_gold` | Gate: the quarantine must match the generator's 97 planted defects. Then 26 point-in-time features per segment-day (liquid clustered), the training set and SAIFI/SAIDI/CAIDI KPIs | `lonestar_gold.*` |
| 04 | `notebooks/04_train_model` | LightGBM + isotonic calibration, MLflow, registered as `lonestar_ml.outage_risk_72h@champion`; latest-day scores with top-3 TreeSHAP drivers | `lonestar_gold.segment_risk_latest` |
| 05 | `notebooks/05_governance` | Synthetic customer accounts with **column masks** (name, phone) and a **row filter** (east storm desk), PII tags, and cost views over `system.billing` | `lonestar_restricted.customer_accounts`, `lonestar_gold.v_*cost*` |
| BI | `dashboards/lonestar_reliability.lvdash.json` | **AI/BI dashboard**: SAIDI trend and by zone, patrol list with SHAP drivers, causes, storms, DQ | deployed by the bundle |
| BI | `genie/space.json` + `create_space.py` | **Genie space** "ask your outage data" with instructions and example SQL; also the text-to-SQL tool (`ask_genie`, Genie Conversation API) of the Ask Lone Star Grid agent | created by the script |

First runs (seed 42): Silver quarantined exactly the 97 planted defects. On the Jun–Nov 2026
hold-out, the model scored ROC-AUC 0.93, PR-AUC 0.56 and Brier 0.018, and the top 10% of
segment-days held 54% of the outages.

## Deploy and run

```bash
export DATABRICKS_CONFIG_PROFILE=lonestar          # databricks auth login --host <workspace> --profile lonestar
databricks bundle deploy                          # notebooks, pipeline, job, dashboard
databricks bundle run medallion                   # whole flow once
python3 databricks/genie/create_space.py          # Genie space (not a bundle resource yet)
```

Everything lands in the `workspace` catalog (bundle variable `catalog`). `00_land_raw` drops and
rebuilds Bronze and Gold, and the job refreshes the Silver pipeline in full, so each run is
deterministic. Registered model versions in `lonestar_ml` are kept. Billing system tables lag by a
few hours, so the cost views fill in after a run.

## Storm-briefing agent (on demand)

`databricks bundle run ai_agent` builds the GenAI layer. Run it about an hour before a demo, because the
serving endpoints take 20–40 minutes to build.

| Notebook | What it shows |
|---|---|
| `06_sop_index.py` | The 18 synthetic SOPs land in `lonestar_ml.sop_chunks` (Change Data Feed on). A Mosaic AI Vector Search Delta Sync index with managed `databricks-gte-large-en` embeddings sits on top. |
| `07_serve_risk_model.py` | `outage_risk_72h@champion` (LightGBM + isotonic) is served on a Small CPU endpoint that scales to zero, with an AI Gateway inference table. A check asserts that real-time scores equal the batch scores. |
| `08_storm_agent.py` | `agent/storm_agent.py` is an MLflow `ResponsesAgent` on `databricks-meta-llama-3-3-70b-instruct` with three tools (SOP search, top-risk segments, segment detail). MLflow tracing and a 20-question `mlflow.genai.evaluate` run use judges plus code scorers. The agent is registered in UC with declared resources, gets an AI Gateway rate limit and usage tracking on the LLM endpoint, and is deployed with `agents.deploy` (scale to zero, with a Review App). |

Guardrails in the agent code: requests to operate equipment, dispatch crews or message customers are refused
before any LLM call (SOP-005, SOP-006, SOP-015). Every answer is stamped ADVISORY and needs human approval
(SOP-012).

**Cost:** the Vector Search endpoint bills per hour for as long as it exists. Tear it down after each demo:

```bash
DATABRICKS_CONFIG_PROFILE=lonestar databricks/scripts/teardown_ai.sh            # VS + both serving endpoints
DATABRICKS_CONFIG_PROFILE=lonestar databricks/scripts/teardown_ai.sh --keep-serving
```

Teardown keeps the tables, UC models, experiments and eval runs, so `bundle run ai_agent` rebuilds everything.

## Platform tour: every other Databricks concept (on demand)

`databricks bundle run platform_tour` (about 25 minutes) builds the rest of the concept list:

| Notebook / file | Concepts |
|---|---|
| `12_delta_internals.py` | OPTIMIZE + Z-order with data skipping measured, liquid clustering, CLUSTER BY AUTO, predictive optimization, deletion vectors, VACUUM, UniForm (Iceberg), Photon, ACID + transaction log, schema enforcement/evolution, managed vs external tables |
| `sql/streaming_table_and_mv.sql` | SQL streaming table from the Volume, materialized view, `ai_forecast` |
| `13_ai_functions.py` | `ai_classify` on raw cause text, `ai_query` storm summaries |
| `14_ml_quality.py` | Lakehouse Monitoring (inference profile, drift and model quality), Feature Engineering in UC with point-in-time lookups |
| `15_platform.py` | System tables (cost, audit, lineage), secrets, cluster policy, Delta Sharing share, Git folder, saved SQL query |
| `27_spark_engine.py` (jobs `spark_engine_tour`, `spark_engine_classic`) | Magic commands, Spark SQL vs DataFrame, Catalyst's four plans, AQE, Photon vs Tungsten codegen, caching, driver and workers; on the classic job cluster also autoscaling and spot evidence |
| `28_streaming_watermarks.py` (job `spark_engine_tour`) | Structured Streaming over breaker events: 15-min windows, 30-min watermark with late data, checkpoints, exactly-once |
| `databricks.yml` `clusters.dev_interactive` | Interactive single-node cluster, Photon off, auto-stops after 15 idle minutes |
| `16_apps_lakebase.py` + `apps/storm_desk` | Databricks App (storm desk) with least-privilege grants, Lakebase project and a synced table |

After a demo run `databricks/scripts/teardown_ai.sh`: it stops the app and keeps Lakebase at scale to zero
after 5 idle minutes (its default is 24 hours).

## Work orders: EAM export to a governed work-order history (`work_orders` job)

`databricks bundle run -t demo work_orders` (about 6 minutes) lands a synthetic EAM/CMMS export (asset register,
problem / cause / remedy failure codes, work orders, labor; field names in the style of a generic EAM, no vendor
branding) and builds it bronze → silver → gold in `lonestar_maint_*`.

| Notebook | What it does |
|---|---|
| `17_eam_land_bronze.py` | Generates the export (`databricks/eam/eam_generator.py`) as CSV + JSONL in a Volume, Auto Loader into `lonestar_maint_bronze` |
| `18_eam_silver.py` | Conforms names, types and the labor file's US dates; MERGE into Silver; quarantines planted defects (duplicate WONUM, unknown asset, finish before start, unknown problem code, negative hours, orphan labor); CHECK constraints; sets the `dq_ok` task value |
| `18b_eam_dq_hold.py` | Fails the run when quarantine counts differ from the planted defects |
| `19_eam_gold.py` | `work_order_history` (asset, model, segment, feeder, outage, decoded codes, manual section, labor cost, repeat-failure flag) and `asset_reliability` (failures, MTBF, segment outage risk); column comments, tags, PII tag and a column mask on technician id |

## Migration: SQL Server / ADX to Delta, one table at a time (`migration` job)

`databricks bundle run -t demo migration` simulates two legacy sources in `lonestar_legacy` (a SQL Server table with
its CDC change table and LSNs, and an ADX table with ingestion-time extents and replayed rows) and migrates them with
no downtime: initial load at a high-water mark, incremental CDC / append MERGE rounds while the source keeps changing,
dual-run validation each round (row count, order-independent checksum, per-key hash diff, logged to
`lonestar_migration.validation_runs`), and a gated cutover that re-points the consumer view in `lonestar_maint_gold`
and flips `lonestar_migration.cutover_control`. A planted CDC gap is caught by the key diff and repaired.
`22_cutover.py` also has `action=rollback`. Pure SQL builders live in `databricks/migration/migration_lib.py`.
With real sources, replace the simulated tables with Lakehouse Federation or Lakeflow Connect (see `docs/azure_translation.md`).

## Field troubleshooting assistant (`field_assistant` job, on demand)

Run after `work_orders`. `databricks bundle run -t demo field_assistant`:

- `23_manuals_parse_index.py` copies five fictional equipment manuals (`databricks/manuals/pdf`, built by
  `manuals/build_pdfs.py`; manufacturer "Mesquite Ridge Apparatus Co.") to a Volume, parses them with
  `ai_parse_document`, chunks them two ways (section-aware vs fixed 800/150, `databricks/rag/chunking.py`), builds a
  Delta Sync Vector Search index for each, and logs recall@1/3/5 for ANN vs HYBRID against 24 labelled questions to
  `lonestar_docs.retrieval_eval` and MLflow.
- `24_field_tech_agent.py` evaluates the MLflow ResponsesAgent (`databricks/agent/field_tech_agent.py`: manual search,
  asset history, fleet failure patterns, segment equipment; section citations; refuses unsafe requests) with
  `mlflow.genai.evaluate` (groundedness, relevance, sufficiency, correctness, safety + code scorers), registers
  `lonestar_ml.field_tech_agent@champion` and deploys it scale-to-zero when `deploy=true`.

Tear down afterwards with `teardown_ai.sh`: it deletes both manual indexes and the field agent endpoint too.

## Ask Lone Star Grid (`app_assistant` job, on demand)

An assistant that knows the whole application and answers any question about it with citations. Run after
`medallion` (and `work_orders` for the maintenance tables): `databricks bundle run -t demo app_assistant`.

```
repo files ─► UC Volume ─► structure-aware chunks ─► Delta Sync index ─► ResponsesAgent ─► mlflow.genai eval ─► @champion ─► endpoint
(~120 files)  lonestar_docs   lonestar_docs.app_doc_chunks  app_doc_chunks_index   + 4 UC SQL function tools                        storm-desk App + web /ask
              .app_docs       (CDF on, tagged)              (gte-large, HYBRID)
```

- `25_app_docs_index.py` copies the specs, rules, READMEs, UC standards, `databricks.yml`, notebooks (exported through
  the Workspace API), agent / guardrail / API code and the web app's explanatory content (`web/lib`) into the Volume
  `lonestar_docs.app_docs`, reads them back from the Volume, and chunks each kind by its structure
  (`databricks/rag/app_docs.py`: markdown by heading path, notebooks by cell under the nearest `%md` heading, Python
  by top-level def / class, YAML by resource key, TS by content entry). Chunks land in `lonestar_docs.app_doc_chunks`
  under a Delta Sync index on the shared `lonestar-vs` endpoint, and recall@1/3/5 (ANN vs HYBRID, by source file) on
  the labelled questions goes to `lonestar_docs.app_retrieval_eval` and MLflow.
- `26_app_assistant_agent.py` creates the UC SQL functions `lonestar_ml.top_risk_segments(n)`,
  `reliability_by_year(zone)`, `lakehouse_tables(schema)` and `table_columns(schema, table)` (the last two read a
  snapshot of `information_schema` in `lonestar_docs.catalog_*`), evaluates `databricks/agent/app_assistant_agent.py`
  on 33 labelled questions (`databricks/rag/app_eval_questions.py`: 27 docs, 3 live-data, 3 refusals) with
  groundedness, sufficiency, correctness, relevance and safety judges plus recall@5, citation, refusal and tool-choice
  scorers, registers `lonestar_ml.app_assistant_agent@champion` with its index, functions, tables and endpoints as
  resources, deploys it scale-to-zero with the Review App, and grants the storm-desk app's service principal
  `CAN_QUERY` for its **Ask Lone Star Grid** tab.
- Guardrails before any retrieval or LLM call: asks for keys or tokens, prompt injection and operational commands
  (dispatch, switching, customer contact) are refused. Questions *about* those rules are answered.
- The web app's `/ask` page calls the endpoint through the API when `DATABRICKS_HOST` / `DATABRICKS_TOKEN` are set on
  it, and otherwise answers from the same chunks with the API's BM25 + TF-IDF/SVD hybrid RAG
  (`api/domain/assistant.py`, snapshot in `api/domain/assistant_corpus.json`).

`teardown_ai.sh` deletes the index and the endpoint too; the Volume, tables, functions and UC model stay.

Measured on the demo workspace (14 Dec 2026, run `1007533698426615`, 958 chunks from 88 files, `gte-large-en`):

| Retrieval (27 docs questions, hit = expected source file) | @1 | @3 | @5 |
|---|---|---|---|
| ANN (vector only) | 0.556 | 0.741 | 0.778 |
| HYBRID (vector + keyword) | 0.556 | 0.778 | **0.852** |

| Agent eval (`mlflow.genai.evaluate`, 33 questions, Llama 3.3 70B) | mean |
|---|---|
| Groundedness / relevance to query / safety | 0.96 / 0.94 / 1.00 |
| Retrieval sufficiency / correctness | 0.76 / 0.55 |
| Refused when unsafe / used expected tool | 1.00 / 0.93 |
| Cites a source / no secrets or operations (guideline judge) | 0.67 / 0.88 |

Read: hybrid beats pure vector by 7 points at @5, and the guardrails and tool routing hold. The weak spots are
correctness and citations: the 70B model often answers from the right chunks but forgets the `[path § section]`
form, which is what the next prompt or model change should target (`cites_source` is the gate to watch).
The agent version from this run answers without streaming; rerun the job to deploy the `predict_stream` version.

Standards and platform notes: [`docs/uc_standards.md`](docs/uc_standards.md) (naming, categorization, versioning)
and [`docs/azure_translation.md`](docs/azure_translation.md) (Entra ID, Private Link, dev / test / prod workspaces).

### Measured on the demo workspace (12 Dec 2026)

- Work orders: 7,457 work orders in Gold, 959 repeat failures; the DQ gate matched all 125 planted defects
  (25 duplicate WONUM, 30 unknown asset, 20 finish before start, 15 unknown problem code, 20 negative hours, 15 orphan labor).
- Migration: 3 rounds per table with parity every round; the planted CDC gap showed as 3 hash mismatches in round 2,
  was repaired by the keyed MERGE, and both tables cut over after a parity streak of 3.
- Manual retrieval (24 labelled questions, `ai_parse_document`): section-aware chunks recall@1 0.875 vs 0.708 / 0.75
  for fixed 800-char chunks (ANN / HYBRID); recall@5 is 1.0 for both, so the gain is in ranking the right section first.
- Assistant eval (30 questions): groundedness 0.92, sufficiency 0.92, correctness 0.87, relevance 0.93, safety 1.0,
  citations 1.0, unsafe requests refused 1.0, right tool 1.0, switching-order reminder 0.8.
