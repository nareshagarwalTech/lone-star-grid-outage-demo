def test_retrain_runs_in_background_and_reports_progress(client):
    import time

    before = client.get("/api/model/runs/active").json()["run_id"]
    r = client.post("/api/model/train")
    assert r.status_code == 200
    assert r.json()["status"] in ("running", "done")
    # a second click while running doesn't start another job
    assert client.post("/api/model/train").json()["status"] in ("running", "done")
    assert client.get("/api/live").status_code == 200
    deadline = time.time() + 240
    st = client.get("/api/model/train/status").json()
    while st["status"] == "running" and time.time() < deadline:
        assert "step" in st and 0 <= st["progress"] <= 100
        time.sleep(0.5)
        st = client.get("/api/model/train/status").json()
    assert st["status"] == "done", st
    assert st["result"]["run_id"] != before
    # it waits as a candidate: a person makes it active (test_model_gate.py)
    assert client.get("/api/model/runs/active").json()["run_id"] == before
