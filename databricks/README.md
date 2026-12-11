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
