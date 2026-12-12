# Databricks notebook source
# MAGIC %md
# MAGIC # 07 - Serve the outage-risk model (Mosaic AI Model Serving, scale to zero)
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC * Serves the Unity Catalog model `lonestar_ml.outage_risk_72h@champion` (LightGBM booster + isotonic
# MAGIC   calibrator in one pyfunc) on a **Small CPU endpoint that scales to zero**, so it costs nothing while idle.
# MAGIC * Turns on the **inference table** (AI Gateway), so every request and response lands in Delta for monitoring.
# MAGIC * Checks that the endpoint returns the same calibrated probabilities as the batch scores in
# MAGIC   `gold.segment_risk_latest`: one model, batch and real time.

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
dbutils.widgets.text("endpoint", "lonestar-outage-risk")
CATALOG = dbutils.widgets.get("catalog")
ENDPOINT = dbutils.widgets.get("endpoint")
G, ML = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_ml"
MODEL_NAME = f"{ML}.outage_risk_72h"

FEATURES = [
    "momentaries_7d", "momentaries_30d", "momentaries_90d", "days_since_last_outage", "outages_12m",
    "feeder_outage_rate_12m", "asset_age_years", "condition_score", "is_overhead", "loading_pct",
    "ami_blink_rate_30d", "ami_last_gasp_30d", "ami_coverage_ratio", "line_sensor_installed",
    "sensor_anomalies_30d", "pole_min_strength_pct", "canopy_density", "years_since_trim",
    "trim_overdue_years", "lidar_min_clearance_ft", "days_since_clean_patrol", "forecast_max_wind_gust",
    "forecast_rainfall_mm", "forecast_lightning_density", "soil_saturation", "season_idx",
]

# COMMAND ----------

from datetime import timedelta

import mlflow
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.serving import (AiGatewayInferenceTableConfig, AiGatewayUsageTrackingConfig,
                                            EndpointCoreConfigInput, EndpointTag, ServedEntityInput)

mlflow.set_registry_uri("databricks-uc")
version = mlflow.MlflowClient().get_model_version_by_alias(MODEL_NAME, "champion").version
w = WorkspaceClient()

entity = ServedEntityInput(entity_name=MODEL_NAME, entity_version=str(version), workload_size="Small",
                           scale_to_zero_enabled=True)
existing = {e.name for e in w.serving_endpoints.list()}
if ENDPOINT in existing:
    w.serving_endpoints.update_config_and_wait(name=ENDPOINT, served_entities=[entity],
                                               timeout=timedelta(minutes=45))
else:
    w.serving_endpoints.create_and_wait(
        name=ENDPOINT, config=EndpointCoreConfigInput(name=ENDPOINT, served_entities=[entity]),
        tags=[EndpointTag(key="project", value="lonestar-grid-demo"), EndpointTag(key="data", value="synthetic")],
        timeout=timedelta(minutes=45))

try:  # inference table + usage tracking through AI Gateway
    w.serving_endpoints.put_ai_gateway(
        name=ENDPOINT,
        usage_tracking_config=AiGatewayUsageTrackingConfig(enabled=True),
        inference_table_config=AiGatewayInferenceTableConfig(
            enabled=True, catalog_name=CATALOG, schema_name="lonestar_ml", table_name_prefix="risk_endpoint"))
except Exception as e:
    print("AI Gateway inference table not enabled:", e)

print(f"{ENDPOINT} serves {MODEL_NAME} v{version}:", w.serving_endpoints.get(ENDPOINT).state)

# COMMAND ----------

# MAGIC %md ## Real-time scores match the batch scores

# COMMAND ----------

import pandas as pd

latest = spark.sql(f"""
  SELECT f.segment_id, r.risk_probability AS batch_probability, {", ".join("f." + c for c in FEATURES)}
  FROM {G}.segment_day_features f JOIN {G}.segment_risk_latest r
    ON f.segment_id = r.segment_id AND f.as_of_date = r.as_of_date
  ORDER BY r.risk_rank LIMIT 10""").toPandas()
records = latest[FEATURES].astype("float64").to_dict(orient="records")
resp = w.serving_endpoints.query(name=ENDPOINT, dataframe_records=records)
served = pd.DataFrame(resp.predictions)
latest["served_probability"] = served["risk_probability"].values
latest["abs_diff"] = (latest.served_probability - latest.batch_probability).abs()
display(latest[["segment_id", "batch_probability", "served_probability", "abs_diff"]])
assert latest.abs_diff.max() < 1e-6, "served model disagrees with batch scores"
print("Served model matches batch scores on the top 10 segments.")
