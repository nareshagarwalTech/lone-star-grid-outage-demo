"""The MCP server lists only reading tools, gives the planner's own numbers, and sits behind the passcode."""
from __future__ import annotations

from domain import mcp_tools
from domain.planner_tools import BY_NAME, Toolbox

HEADERS = {"Accept": "application/json, text/event-stream", "Host": "localhost:8000"}


def _rpc(client, method: str, params: dict | None = None, **headers):
    return client.post(mcp_tools.PATH, headers={**HEADERS, **headers},
                       json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}})


def test_client_sees_reading_tools_and_real_numbers(client):
    d = client.get("/api/planner/mcp").json()
    assert [t["name"] for t in d["tools"]] == mcp_tools.READING
    assert all(t["annotations"]["readOnlyHint"] and "storm" in t["inputSchema"]["required"] for t in d["tools"])
    assert set(d["kept_out"]) == set(BY_NAME) - set(mcp_tools.READING) >= {"build_plan", "submit_plan"}
    assert d["example"]["result"] == Toolbox("alpha", "").call("get_forecast", {})


def test_http_endpoint_lists_and_calls(client):
    init = _rpc(client, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}})
    assert init.status_code == 200, init.text
    assert init.json()["result"]["serverInfo"]["name"] == "lone-star-grid-storm-tools"
    version = {"MCP-Protocol-Version": "2025-06-18"}
    assert len(_rpc(client, "tools/list", **version).json()["result"]["tools"]) == len(mcp_tools.READING)
    ok = _rpc(client, "tools/call", {"name": "get_risk_summary", "arguments": {"storm": "bravo"}}, **version).json()["result"]
    assert not ok["isError"] and ok["structuredContent"]
    for bad in ({"name": "submit_plan", "arguments": {"storm": "alpha"}}, {"name": "get_forecast", "arguments": {"storm": "normal"}}):
        assert _rpc(client, "tools/call", bad, **version).json()["result"]["isError"]


def test_passcode_protects_it(client, monkeypatch):
    monkeypatch.setenv("PRESENTER_PASSCODE", "letmein")
    assert _rpc(client, "tools/list").status_code == 401
    assert _rpc(client, "tools/list", **{"x-presenter-passcode": "letmein", "MCP-Protocol-Version": "2025-06-18"}).status_code == 200
