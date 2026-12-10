def test_live_probe_skips_db(client):
    assert client.get("/api/live").json() == {"status": "ok"}


def test_health_serves_snapshot_when_hub_busy(client):
    import threading

    from domain import db

    first = client.get("/api/health")
    assert first.status_code == 200
    got = {}
    with db.WRITE_LOCK:  # simulate a long query holding the hub
        t = threading.Thread(target=lambda: got.update(r=client.get("/api/health")))
        t.start()
        t.join(timeout=5)
    assert got["r"].status_code == 200
    assert got["r"].json()["status"] == "ok"
