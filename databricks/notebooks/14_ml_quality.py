# Databricks notebook source
# MAGIC %md
# MAGIC # 14 - Model quality: Lakehouse Monitoring and Feature Engineering in Unity Catalog
# MAGIC **Lone Star Grid — Demo Utility.** Synthetic demo data — fictional utility. Not an EY or Eversource system.
# MAGIC
# MAGIC 1. **Inference log.** Score every segment-day from June to November 2026 (after the training window)
# MAGIC    with the `@champion` model, keeping the realised 72-hour label next to each prediction.
# MAGIC 2. **Lakehouse Monitoring** (data profiling) on that log: drift per feature, prediction distribution and
# MAGIC    model quality (precision, recall, AUC) per week, plus an auto-generated dashboard.
# MAGIC 3. **Feature Engineering in UC.** The segment-day features become a feature table with a primary key and
# MAGIC    a time-series key, and a training set is built with a **point-in-time lookup**, so a label only ever
# MAGIC    sees features known at that time. Online serving of the same table is explained, not deployed (cost).

# COMMAND ----------

# MAGIC %pip install -q lightgbm==4.5.0 scikit-learn databricks-feature-engineering "mlflow>=3.1"

# COMMAND ----------

dbutils.library.restartPython()

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
G, ML = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_ml"
LOG = f"{ML}.risk_inference_log"

import mlflow
import pandas as pd
from pyspark.sql import functions as F

mlflow.set_registry_uri("databricks-uc")
model = mlflow.pyfunc.load_model(f"models:/{ML}.outage_risk_72h@champion")
version = mlflow.MlflowClient().get_model_version_by_alias(f"{ML}.outage_risk_72h", "champion").version
FEATURES = model.metadata.get_input_schema().input_names()

# COMMAND ----------

# MAGIC %md ## 1. Inference log (June to November 2026)

# COMMAND ----------

pdf = (spark.table(f"{G}.segment_day_features")
       .where("as_of_date BETWEEN DATE'2026-06-01' AND DATE'2026-11-30'")
       .select("segment_id", "zone", "as_of_date", "label_72h", *FEATURES).toPandas())
pdf = pdf.dropna(subset=["label_72h"])  # the last days have no 72-hour outcome yet
pdf[FEATURES] = pdf[FEATURES].astype("float64")
pdf["risk_probability"] = model.predict(pdf[FEATURES])["risk_probability"].to_numpy()
cut = pdf.groupby("as_of_date")["risk_probability"].transform(lambda s: s.nlargest(60).min())
pdf["predicted_outage"] = (pdf.risk_probability >= cut).astype("int64")  # the daily HIGH tier: top 60 segments
pdf["label_72h"] = pdf.label_72h.astype("int64")  # label and prediction must share a type
pdf["model_version"] = str(version)
pdf["scored_at"] = pd.to_datetime(pdf.as_of_date)
(spark.createDataFrame(pdf.drop(columns=["as_of_date"]))
 .write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(LOG))
spark.sql(f"ALTER TABLE {LOG} SET TBLPROPERTIES (delta.enableChangeDataFeed = true)")
print(f"{len(pdf):,} scored segment-days, model v{version}")

# COMMAND ----------

# MAGIC %md ## 2. Lakehouse Monitoring on the inference log

# COMMAND ----------

from databricks.sdk import WorkspaceClient
from databricks.sdk.service import catalog as uc

w = WorkspaceClient()
me = w.current_user.me().user_name
try:
    w.quality_monitors.delete(table_name=LOG)  # the log was rewritten; start the profile fresh
except Exception:
    pass
monitor_status = "built"
try:
    w.quality_monitors.create(
        table_name=LOG,
        assets_dir=f"/Workspace/Users/{me}/lonestar_monitoring",
        output_schema_name=ML,
        inference_log=uc.MonitorInferenceLog(
            problem_type=uc.MonitorInferenceLogProblemType.PROBLEM_TYPE_CLASSIFICATION,
            prediction_col="predicted_outage", label_col="label_72h", timestamp_col="scored_at",
            model_id_col="model_version", granularities=["1 week"]),
        slicing_exprs=["zone"],
    )
    import time
    for _ in range(90):  # the first refresh starts on its own; wait for it (about 5-10 minutes)
        runs = w.quality_monitors.list_refreshes(table_name=LOG).refreshes or []
        if runs and runs[0].state.value in ("SUCCESS", "FAILED", "CANCELED"):
            break
        time.sleep(20)
    print("refresh:", runs[0].state.value if runs else "not started")
    display(spark.sql(f"""SELECT window.start AS week, round(f1_score.macro, 3) AS f1_macro,
                                 round(precision.weighted, 3) AS precision_w, round(recall.weighted, 3) AS recall_w
                          FROM {LOG}_profile_metrics
                          WHERE column_name = ':table' AND slice_key IS NULL AND f1_score IS NOT NULL
                          ORDER BY week"""))
except Exception as e:
    monitor_status = f"not available here: {str(e)[:200]}"
print("Lakehouse Monitoring:", monitor_status)

# COMMAND ----------

# MAGIC %md ## 3. Feature table and a point-in-time training set

# COMMAND ----------

from databricks.feature_engineering import FeatureEngineeringClient, FeatureLookup

fe = FeatureEngineeringClient()
FT = f"{ML}.segment_day_feature_table"
feat = spark.table(f"{G}.segment_day_features").select("segment_id", "as_of_date", *FEATURES).dropDuplicates(
    ["segment_id", "as_of_date"])
spark.sql(f"DROP TABLE IF EXISTS {FT}")
fe.create_table(name=FT, primary_keys=["segment_id", "as_of_date"], timeseries_columns="as_of_date", df=feat,
                description="Segment-day outage-risk features (synthetic). PK segment_id + as_of_date; time series.")

# Labels arrive as events: "segment X had an outage starting at time T". Each one is joined to the latest
# feature row at or before T (point in time), never to a later one.
labels = spark.sql(f"""SELECT ds.segment_id, CAST(f.start_ts AS DATE) AS event_date, 1 AS had_outage
                       FROM {G}.fact_outage f JOIN {G}.dim_segment ds USING (segment_key)
                       WHERE f.outage_date >= DATE'2026-06-01'""")
ts = fe.create_training_set(df=labels, label="had_outage", exclude_columns=[], feature_lookups=[
    FeatureLookup(table_name=FT, lookup_key="segment_id", timestamp_lookup_key="event_date",
                  feature_names=["momentaries_30d", "condition_score", "canopy_density", "forecast_max_wind_gust"])])
tdf = ts.load_df()
display(tdf.limit(10))
assert tdf.count() == labels.count(), "point-in-time join lost rows"
print("Feature table:", FT, "| training rows:", tdf.count())
