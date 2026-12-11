# Databricks notebook source
# MAGIC %md
# MAGIC # 04 · Train, calibrate, register, score
# MAGIC **Lone Star Grid — Demo Utility** · _Synthetic demo data — fictional utility. Not an EY or Eversource system._
# MAGIC
# MAGIC * **LightGBM** learns 72-hour outage risk from `gold.training_set`.
# MAGIC * **Isotonic regression**, fitted on a later hold-out slice, turns raw scores into honest probabilities.
# MAGIC * **MLflow** tracks the run, and the model (booster + calibrator as one pyfunc) is registered in
# MAGIC   **Unity Catalog** with the alias `champion`.
# MAGIC * The latest day is scored into `gold.segment_risk_latest`, with the top 3 **TreeSHAP** drivers
# MAGIC   (`shap.TreeExplainer` on the booster) per segment.
# MAGIC
# MAGIC Time-based split, no shuffling: fit before 2026-03-01, calibrate on Mar–May 2026, test on Jun–Nov 2026
# MAGIC (includes the September 2026 tropical storm the model never saw).

# COMMAND ----------

# MAGIC %pip install -q "lightgbm>=4.3,<5" "shap>=0.45"

# COMMAND ----------

dbutils.library.restartPython()

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace")
CATALOG = dbutils.widgets.get("catalog")
G, ML = f"{CATALOG}.lonestar_gold", f"{CATALOG}.lonestar_ml"
MODEL_NAME = f"{ML}.outage_risk_72h"
FIT_END, CAL_END = "2026-03-01", "2026-06-01"

FEATURES = [
    "momentaries_7d", "momentaries_30d", "momentaries_90d", "days_since_last_outage", "outages_12m",
    "feeder_outage_rate_12m", "asset_age_years", "condition_score", "is_overhead", "loading_pct",
    "ami_blink_rate_30d", "ami_last_gasp_30d", "ami_coverage_ratio", "line_sensor_installed",
    "sensor_anomalies_30d", "pole_min_strength_pct", "canopy_density", "years_since_trim",
    "trim_overdue_years", "lidar_min_clearance_ft", "days_since_clean_patrol", "forecast_max_wind_gust",
    "forecast_rainfall_mm", "forecast_lightning_density", "soil_saturation", "season_idx",
]

# COMMAND ----------

import numpy as np
import pandas as pd

ts = spark.table(f"{G}.training_set").toPandas()
ts["as_of_date"] = pd.to_datetime(ts["as_of_date"])
ts[FEATURES + ["sample_weight"]] = ts[FEATURES + ["sample_weight"]].astype("float64")
ts["label_72h"] = ts["label_72h"].astype("int64")
fit = ts[ts.as_of_date < FIT_END]
cal = ts[(ts.as_of_date >= FIT_END) & (ts.as_of_date < CAL_END)]
test = ts[ts.as_of_date >= CAL_END]
print({k: (len(v), int(v.label_72h.sum())) for k, v in {"fit": fit, "calibrate": cal, "test": test}.items()})

# COMMAND ----------

import lightgbm as lgb
import mlflow
import sklearn
from mlflow.models import infer_signature
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

user = spark.sql("SELECT current_user()").first()[0]
mlflow.set_registry_uri("databricks-uc")
mlflow.set_experiment(f"/Users/{user}/lonestar/outage_risk_72h_experiment")

PARAMS = dict(objective="binary", learning_rate=0.05, num_leaves=31, min_child_samples=40,
              feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1, lambda_l2=1.0,
              seed=42, deterministic=True, verbose=-1)


class OutageRiskModel(mlflow.pyfunc.PythonModel):
    """LightGBM booster + isotonic calibrator served as one model."""

    def load_context(self, context):
        import joblib
        import lightgbm

        self.booster = lightgbm.Booster(model_file=context.artifacts["booster"])
        self.iso = joblib.load(context.artifacts["isotonic"])

    def predict(self, context, model_input):
        raw = self.booster.predict(model_input[FEATURES].astype("float64"))
        return pd.DataFrame({"raw_score": raw, "risk_probability": self.iso.predict(raw)})


with mlflow.start_run(run_name="lgbm_isotonic_72h") as run:
    booster = lgb.train(
        PARAMS,
        lgb.Dataset(fit[FEATURES], fit.label_72h, weight=fit.sample_weight),
        num_boost_round=400,
        valid_sets=[lgb.Dataset(cal[FEATURES], cal.label_72h, weight=cal.sample_weight)],
        callbacks=[lgb.early_stopping(40, verbose=False)],
    )
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    iso.fit(booster.predict(cal[FEATURES]), cal.label_72h, sample_weight=cal.sample_weight)

    raw = booster.predict(test[FEATURES])
    prob = iso.predict(raw)
    w = test.sample_weight
    order = np.argsort(-prob)
    top = order[: max(1, len(order) // 10)]
    metrics = {
        "test_roc_auc": roc_auc_score(test.label_72h, prob, sample_weight=w),
        "test_pr_auc": average_precision_score(test.label_72h, prob, sample_weight=w),
        "test_brier": brier_score_loss(test.label_72h, prob, sample_weight=w),
        "test_top_decile_capture": float(test.label_72h.values[top].sum() / max(1, test.label_72h.sum())),
        "best_iteration": booster.best_iteration,
        "n_train_rows": len(fit),
    }
    mlflow.log_params({**PARAMS, "features": len(FEATURES), "fit_end": FIT_END, "calibration_end": CAL_END})
    mlflow.log_metrics(metrics)
    imp = pd.DataFrame({"feature": FEATURES, "gain": booster.feature_importance("gain")}).sort_values("gain", ascending=False)
    mlflow.log_table(imp, "feature_importance.json")

    import os
    import tempfile

    import joblib

    tmp = tempfile.mkdtemp()
    booster.save_model(os.path.join(tmp, "booster.txt"))
    joblib.dump(iso, os.path.join(tmp, "isotonic.joblib"))
    example = test[FEATURES].head(5)
    model_info = mlflow.pyfunc.log_model(
        "model",
        python_model=OutageRiskModel(),
        artifacts={"booster": os.path.join(tmp, "booster.txt"), "isotonic": os.path.join(tmp, "isotonic.joblib")},
        input_example=example,
        signature=infer_signature(example, pd.DataFrame({
            "raw_score": booster.predict(example), "risk_probability": iso.predict(booster.predict(example))})),
        pip_requirements=[f"lightgbm=={lgb.__version__}", f"scikit-learn=={sklearn.__version__}",
                          f"pandas=={pd.__version__}", f"numpy=={np.__version__}", "joblib"],
        registered_model_name=MODEL_NAME,
    )

version = model_info.registered_model_version
client = mlflow.MlflowClient()
client.set_registered_model_alias(MODEL_NAME, "champion", version)
print(f"Registered {MODEL_NAME} v{version} (alias champion), run {run.info.run_id}")
display(pd.DataFrame([metrics]).round(4))

# COMMAND ----------

# MAGIC %md ## Score the latest day and explain each segment with TreeSHAP

# COMMAND ----------

import shap

latest = spark.sql(f"SELECT * FROM {G}.segment_day_features "
                   f"WHERE as_of_date = (SELECT max(as_of_date) FROM {G}.segment_day_features)").toPandas()
X = latest[FEATURES].astype("float64")
latest["raw_score"] = booster.predict(X)
latest["risk_probability"] = iso.predict(latest["raw_score"])

sv = shap.TreeExplainer(booster).shap_values(X)
sv = sv[1] if isinstance(sv, list) else sv
top_idx = np.argsort(-sv, axis=1)[:, :3]
for k in range(3):
    latest[f"driver_{k + 1}"] = [
        f"{FEATURES[j]}={X.iat[i, j]:.4g} (+{sv[i, j]:.3f})" if sv[i, j] > 0 else None
        for i, j in enumerate(top_idx[:, k])
    ]

latest["risk_rank"] = latest["risk_probability"].rank(ascending=False, method="first").astype(int)
latest["risk_tier"] = np.select([latest.risk_rank <= 60, latest.risk_rank <= 240], ["HIGH", "ELEVATED"], "NORMAL")
latest["model_name"] = MODEL_NAME
latest["model_version"] = int(version)

out = latest[["segment_id", "feeder_id", "zone", "as_of_date", "risk_probability", "risk_rank", "risk_tier",
              "driver_1", "driver_2", "driver_3", "model_name", "model_version"]]
(spark.createDataFrame(out).write.mode("overwrite").option("overwriteSchema", "true")
 .saveAsTable(f"{G}.segment_risk_latest"))
spark.sql(f"COMMENT ON TABLE {G}.segment_risk_latest IS "
          f"'Gold: calibrated 72h outage risk per segment for the latest day, with top TreeSHAP drivers'")
display(spark.table(f"{G}.segment_risk_latest").orderBy("risk_rank").limit(15))
