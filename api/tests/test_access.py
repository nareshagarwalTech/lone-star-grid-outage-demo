"""Presenter passcode, visitor limit and the daily Claude cap."""
import pytest

from domain import access


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    monkeypatch.delenv("PRESENTER_PASSCODE", raising=False)
    access.reset_counters()
    yield
    access.reset_counters()


@pytest.fixture
def locked(monkeypatch):
    monkeypatch.setenv("PRESENTER_PASSCODE", "storm-desk")


def test_without_a_passcode_everything_is_open(client):
    assert client.get("/api/presenter").json()["passcode_required"] is False
    assert client.post("/api/scoring/mode", params={"mode": "normal"}).status_code == 200


def test_changes_need_the_passcode_and_reading_does_not(client, locked):
    r = client.post("/api/scoring/mode", params={"mode": "normal"})
    assert r.status_code == 401 and r.json()["passcode_needed"]
    assert client.post("/api/scoring/mode", params={"mode": "normal"}, headers={access.HEADER: "wrong"}).status_code == 401
    assert client.post("/api/scoring/mode", params={"mode": "normal"}, headers={access.HEADER: "storm-desk"}).status_code == 200
    assert client.post("/api/presenter/check", headers={access.HEADER: "storm-desk"}).json() == {"ok": True}
    assert client.post("/api/presenter/check", headers={access.HEADER: "nope"}).status_code == 401
    assert client.get("/api/health").status_code == 200
    assert client.post("/api/whatif", json={}).status_code == 200


def test_every_write_route_is_protected_unless_listed(locked):
    from main import app

    writes = {path for path, methods in app.openapi()["paths"].items() if set(methods) - {"get"}}
    assert len(writes) > 15
    is_open = {p for p in writes if not access.protected("POST", p)}
    assert is_open == {"/api/assistant/ask", "/api/assistant/ask/stream", "/api/whatif", "/api/playground/run",
                       "/api/agents/guardrail-test", "/api/presenter/check", "/api/failures/{scenario_id}/run",
                       *(f"/api/inside/{p}" for p in ("ingestion/try", "search", "search/compare", "prompt", "caches/key", "caches/ask",
                                                      "caches/forget", "sql/check", "checks/rules"))}


def test_the_list_of_everyones_questions_needs_the_passcode(client, locked):
    assert client.get("/api/traces").status_code == 401 and client.get("/api/traces/").status_code == 401
    assert client.get("/api/traces", headers={access.HEADER: access.passcode()}).status_code == 200
    assert client.get("/api/traces/unknown").status_code == 404  # one run stays open to whoever has its id


def test_guessing_the_passcode_is_slowed_down(client, locked):
    codes = [client.post("/api/seed/reset", headers={access.HEADER: str(i)}).status_code for i in range(access.WRONG_PER_WINDOW + 1)]
    assert codes[-1] == 429 and set(codes[:-1]) == {401}


def test_one_visitor_can_only_ask_so_often(monkeypatch):
    monkeypatch.setattr(access, "ASKS_PER_WINDOW", 2)
    assert [access.may_ask("a"), access.may_ask("a"), access.may_ask("a"), access.may_ask("b")] == [True, True, False, True]


def test_claude_stops_at_the_daily_cap(client, monkeypatch):
    monkeypatch.setenv("CLAUDE_DAILY_USD", "0.10")
    access.add_spend(0.11)
    r = client.post("/api/assistant/ask", json={"question": "What are the risk bands?"})
    assert r.status_code == 429 and "budget" in r.json()["detail"]
