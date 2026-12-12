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
| BI | `genie/space.json` + `create_space.py` | **Genie space** "ask your outage data" with instructions and example SQL | created by the script |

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
| `12_delta_internals.py` | OPTIMIZE + Z-order, liquid clustering, CLUSTER BY AUTO, predictive optimization, deletion vectors, VACUUM, UniForm (Iceberg), Photon |
| `sql/streaming_table_and_mv.sql` | SQL streaming table from the Volume, materialized view, `ai_forecast` |
| `13_ai_functions.py` | `ai_classify` on raw cause text, `ai_query` storm summaries |
| `14_ml_quality.py` | Lakehouse Monitoring (inference profile, drift and model quality), Feature Engineering in UC with point-in-time lookups |
| `15_platform.py` | System tables (cost, audit, lineage), secrets, cluster policy, Delta Sharing share, Git folder, saved SQL query |
| `16_apps_lakebase.py` + `apps/storm_desk` | Databricks App (storm desk) with least-privilege grants, Lakebase project and a synced table |

After a demo run `databricks/scripts/teardown_ai.sh`: it stops the app and keeps Lakebase at scale to zero
after 5 idle minutes (its default is 24 hours).
