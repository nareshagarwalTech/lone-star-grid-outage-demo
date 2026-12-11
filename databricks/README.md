# Lone Star Grid on Databricks: Bronze → Silver → Gold

_Synthetic demo data — fictional utility. Not an EY or Eversource system._

The app's medallion flow, rebuilt on Databricks with Delta Lake and Unity Catalog. Five notebooks
run as one **Lakeflow Job** on **serverless** compute (no clusters to manage or leave running).

| Step | Notebook | What it does | Output |
|---|---|---|---|
| 00 | `00_land_raw` | Runs the app's seeded generator (`api/domain/generators.py`) and drops 12 feeds as monthly CSV/JSON files into a UC Volume | `/Volumes/workspace/lonestar_bronze/raw_landing/*` |
| 01 | `01_bronze_autoloader` | Auto Loader (`cloudFiles`, `availableNow`) loads each new file once, with schema inference, `_rescued_data`, `_source_file`, `_ingest_ts` | `lonestar_bronze.*_raw` (12 tables) |
| 02 | `02_silver` | Casts types, dedupes, checks rules; failures go to a quarantine table with reason code + raw payload; Delta `CHECK` constraints; asserts every planted defect was caught | `lonestar_silver.*`, `quarantine`, `dq_scorecard` |
| 03 | `03_gold` | 26 point-in-time features per segment-day (windows end the day before), 72h outage label, ~56k-row training set, SAIFI/SAIDI/CAIDI KPIs | `lonestar_gold.*` |
| 04 | `04_train_model` | LightGBM + isotonic calibration, MLflow tracking, registered in UC as `lonestar_ml.outage_risk_72h@champion`, scores the latest day with top-3 TreeSHAP drivers | `lonestar_gold.segment_risk_latest` |

First run (seed 42): Silver quarantined 97 rows, exactly the 97 defects the generator plants. On the
Jun–Nov 2026 hold-out, the model scored ROC-AUC 0.93, PR-AUC 0.56 and Brier 0.018, and the top 10% of
segment-days held 54% of the outages.

## Deploy and run

```bash
databricks auth login --host https://<workspace>.cloud.databricks.com --profile lonestar
./databricks/deploy.sh          # upload notebooks + generator, create/update the job
./databricks/deploy.sh --run    # ...and run it once (about 8 minutes)
```

Everything lands in the `workspace` catalog; change the job's `catalog` parameter to use another.
`full_refresh=true` (the default in `00_land_raw`) drops and rebuilds the bronze/silver/gold schemas
so each run is deterministic; registered model versions in `lonestar_ml` are kept.
