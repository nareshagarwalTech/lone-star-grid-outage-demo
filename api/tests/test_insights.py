from domain.features import FEATURE_NAMES


def test_feed_catalog_covers_every_feature(client):
    r = client.get("/api/catalog/feeds").json()
    covered = {f["name"] for feed in r["feeds"] for f in feed["feature_details"]}
    assert covered == set(FEATURE_NAMES)
    lidar = next(f for f in r["feeds"] if f["id"] == "lidar")
    assert lidar["bronze_rows"] > 0 and lidar["quarantined"] == 6


def test_whatif_is_monotone_in_gust_and_not_persisted(client):
    from domain import db

    before = db.scalar("SELECT COUNT(*) FROM gold.gold_scores")
    calm = client.post("/api/whatif", json={"zone": "Bayou North", "gust": 25, "rain_mm": 5, "lightning": 0}).json()
    windy = client.post("/api/whatif", json={"zone": "Bayou North", "gust": 75, "rain_mm": 5, "lightning": 0}).json()
    z = lambda r: next(x for x in r["zones"] if x["zone"] == "Bayou North")  # noqa: E731
    assert z(windy)["mean_prob"] > z(calm)["mean_prob"]
    assert windy["flagged"] >= calm["flagged"]
    other = lambda r: next(x for x in r["zones"] if x["zone"] == "Clear Lake")  # noqa: E731
    assert abs(other(windy)["mean_prob"] - other(calm)["mean_prob"]) < 1e-9
    assert db.scalar("SELECT COUNT(*) FROM gold.gold_scores") == before
    assert client.post("/api/whatif", json={"zone": "Atlantis"}).status_code == 422


def test_architecture_live(client):
    r = client.get("/api/architecture/live").json()
    assert r["feeds"] == 13 and r["bronze_rows"] > r["silver_rows"] > 0 and r["quarantined"] > 0


def test_feed_samples_and_details(client):
    r = client.get("/api/catalog/feeds").json()
    for f in r["feeds"]:
        assert f["purpose"] and f["value"] and f["wire_example"]
        assert set(f["tools"]) >= {"demo", "azure", "aws", "databricks", "connectors"}
        s = client.get(f"/api/catalog/feeds/{f['id']}/sample").json()
        assert s["rows"], f["id"]
        assert "geometry" not in s["columns"]
    oms = client.get("/api/catalog/feeds/oms/sample").json()
    assert oms["quarantined_examples"]
    assert client.get("/api/catalog/feeds/nope/sample").status_code == 404


def test_training_overview(client):
    r = client.get("/api/training/overview").json()
    d = r["data"]
    assert d["train_rows"] + d["val_rows"] == d["rows"]
    assert d["date_start"] < d["cut_date"] <= d["date_end"]
    assert r["features"]["total"] == 26 and r["champion"]["pr_auc"] > r["challenger"]["pr_auc"]
    assert len(r["loso"]) == 3 and r["importance"]


def test_playground_traces_real_model_and_persists_nothing(client):
    from domain import db

    before = db.scalar("SELECT SUM(calibrated_prob) FROM gold.gold_scores")
    segs = client.get("/api/playground/segments").json()
    seg = segs[0]["segment_id"]
    base = client.post("/api/playground/run", json={"segment_id": seg}).json()
    st = {s["key"]: s for s in base["stages"]}
    assert [s["key"] for s in base["stages"]] == ["inputs", "quality", "features", "model", "calibration", "band", "shap", "patrol"]
    # SHAP contributions + expected value add up to the LightGBM logit (TreeSHAP is exact)
    sh = st["shap"]
    total = sh["base_value"] + sum(r["value"] for r in sh["rows"]) + sh["other"]["value"]
    assert abs(total - st["model"]["logit"]["value"]) < 1e-6
    assert abs(st["calibration"]["prob"]["value"] - segs[0]["calibrated_prob"]) < 1e-3
    calm = client.post("/api/playground/run", json={"segment_id": seg, "overrides": {
        "forecast_max_wind_gust": 10, "forecast_rainfall_mm": 0, "forecast_lightning_density": 0,
        "lidar_min_clearance_ft": 25, "years_since_trim": 0}}).json()
    cs = {s["key"]: s for s in calm["stages"]}
    assert cs["calibration"]["prob"]["value"] < st["calibration"]["prob"]["value"]
    assert set(cs["inputs"]["changed"]) >= {"forecast_max_wind_gust", "years_since_trim"}
    assert client.post("/api/playground/run", json={"overrides": {"customers": 1}}).status_code == 422
    assert client.post("/api/playground/run", json={"segment_id": "SEG-9999"}).status_code == 404
    assert db.scalar("SELECT SUM(calibrated_prob) FROM gold.gold_scores") == before
