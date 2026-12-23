"""A small MCP server over the Storm Planner's reading tools.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

MCP (Model Context Protocol) lets any AI client list these tools and call them. They are the same functions the Storm
Planner uses, so both give the same numbers. Only tools that read are offered: writing down a goal, building a plan and
handing it over stay inside the planner, where the checks and the approval are.

It is served over HTTP at /api/mcp by the API itself, because DuckDB allows one process to hold the data file. Requests are
POSTs, so the presenter passcode protects them like every other POST. No session is kept between calls.
"""
from __future__ import annotations

import json
import threading
import time
from typing import Any

import anyio
from mcp import Client
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import CallToolRequestParams, CallToolResult, ListToolsResult, TextContent, Tool, ToolAnnotations

from . import access, model
from .planner_tools import BY_NAME, Toolbox, ToolError

PATH = "/api/mcp"
READING = ["get_forecast", "get_risk_summary", "find_segments", "list_critical_sites", "explain_segment", "search_procedures"]
STORMS = ["alpha", "bravo", "charlie"]
FRESH_S = 60  # a scored storm is reused this long

_lock = threading.Lock()
_boxes: dict[tuple[str, str | None], tuple[float, Toolbox]] = {}


def _box(storm: str) -> Toolbox:
    key = (storm, model.active_run_id())
    with _lock:
        made, box = _boxes.get(key, (0.0, None))
        if box is None or time.time() - made > FRESH_S:
            _boxes.clear()
            box = Toolbox(storm, "")
            _boxes[key] = (time.time(), box)
        return box


def _schema(name: str) -> dict[str, Any]:
    schema = BY_NAME[name].input.model_json_schema()
    storm = {"type": "string", "enum": STORMS, "description": "Which forecast storm to read."}
    return schema | {"properties": {"storm": storm, **schema.get("properties", {})}, "required": ["storm", *schema.get("required", [])]}


def tools() -> list[Tool]:
    return [Tool(name=n, title=BY_NAME[n].label, description=BY_NAME[n].description, input_schema=_schema(n),
                 annotations=ToolAnnotations(read_only_hint=True, destructive_hint=False, idempotent_hint=True, open_world_hint=False))
            for n in READING]


def call(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Run one reading tool. Raises ToolError with a message the client can act on."""
    if name not in READING:
        raise ToolError(f"There is no reading tool called '{name}'. The tools are: {', '.join(READING)}.")
    args = dict(arguments)
    storm = args.pop("storm", None)
    if storm not in STORMS:
        raise ToolError(f"storm must be one of: {', '.join(STORMS)}.")
    return _box(storm).call(name, args)


async def _list(_ctx: Any, _params: Any) -> ListToolsResult:
    return ListToolsResult(tools=tools())


async def _call(_ctx: Any, params: CallToolRequestParams) -> CallToolResult:
    try:
        out = await anyio.to_thread.run_sync(call, params.name, params.arguments or {})
    except ToolError as e:
        return CallToolResult(content=[TextContent(type="text", text=str(e))], is_error=True)
    text = json.dumps(out, default=str)
    return CallToolResult(content=[TextContent(type="text", text=text)], structured_content=json.loads(text))


def server() -> Server:
    return Server("lone-star-grid-storm-tools", version="1.0.0", on_list_tools=_list, on_call_tool=_call,
                  instructions="Read-only facts about forecast storms for a fictional utility. All data is synthetic. Nothing here can send crews.")


def http_app() -> tuple[Server, Any]:
    """The server and its web app. Without a passcode only this computer may connect."""
    s = server()
    security = TransportSecuritySettings(enable_dns_rebinding_protection=False) if access.passcode() else None
    return s, s.streamable_http_app(streamable_http_path=PATH, stateless_http=True, json_response=True, transport_security=security)


async def demonstrate(storm: str = "alpha") -> dict[str, Any]:
    """What a client sees: a real MCP client connects to this server in memory, lists the tools and calls one."""
    async with Client(server()) as client:
        listed = await client.list_tools()
        arguments = {"storm": storm}
        t0 = time.perf_counter()
        result = await client.call_tool("get_forecast", arguments)
        return {"server": client.server_info.model_dump(exclude_none=True) if client.server_info else None,
                "protocol": client.protocol_version, "path": PATH,
                "tools": [t.model_dump(by_alias=True, exclude_none=True) for t in listed.tools],
                "kept_out": [t.name for t in BY_NAME.values() if t.name not in READING],
                "example": {"tool": "get_forecast", "arguments": arguments, "result": result.structured_content,
                            "ms": round((time.perf_counter() - t0) * 1000)}}
