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
