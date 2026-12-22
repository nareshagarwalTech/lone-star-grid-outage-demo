"""A stand-in for Claude's server that fails or misbehaves on cue, for the failure scenarios.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Only the far end of the connection is replaced. The app's Claude client, its retries, its reply parsing and every check
after that are the ones real requests use. Replies are written in advance and cost nothing.
"""
from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from typing import Any

import httpx2


@dataclass
class Reply:
    """What the stand-in sends back: a finished message, an HTTP error, or no reply in time."""
    text: str = ""
    stop_reason: str = "end_turn"
    status: int = 200
    timeout: bool = False
    tools: list[dict[str, Any]] = field(default_factory=list)  # tool calls: {"name", "input"}


def use(name: str, **arguments: Any) -> Reply:
    """Claude asks for one tool. Not for streamed calls."""
    return Reply(stop_reason="tool_use", tools=[{"name": name, "input": arguments}])


def text(value: str, stop_reason: str = "end_turn") -> Reply:
    return Reply(text=value, stop_reason=stop_reason)


def data(**fields: Any) -> Reply:
    """A structured reply, such as a routing decision or a drafted briefing."""
    return Reply(text=json.dumps(fields))


def no_reply() -> Reply:
    return Reply(timeout=True)


def http_error(status: int) -> Reply:
    return Reply(status=status)


def caller(body: dict) -> str:
    """Which of the app's prompts this request came from."""
    system = body.get("system") or ""
    if isinstance(system, list):
        system = " ".join(b.get("text", "") for b in system)
    for key, opening in (("route", "Route a question"), ("triage", "You are a security triage"),
                         ("sql_answer", 'You are "Ask Lone Star Grid". Answer the question from the SQL'),
                         ("answer", 'You are "Ask Lone Star Grid", the assistant'),
                         ("briefing", "You draft advisory storm briefings"),
                         ("steward", "You are a data-quality steward"), ("planner", "You are the Storm Planner")):
        if system.startswith(opening):
            return key
    return "sql"


@dataclass
class StandIn(httpx2.BaseTransport):
    """`script` maps each caller to its replies in order. The last one repeats."""
    script: dict[str, list[Reply]]
    requests: list[dict[str, str]] = field(default_factory=list)

    def handle_request(self, request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.read())
        who = caller(body)
        replies = self.script[who]
        reply = replies.pop(0) if len(replies) > 1 else replies[0]
        outcome = "no reply" if reply.timeout else f"HTTP {reply.status}" if reply.status != 200 else reply.stop_reason
        self.requests.append({"caller": who, "outcome": outcome})
        if reply.timeout:
            raise httpx2.ReadTimeout("Claude did not reply in time (planted)", request=request)
        if reply.status != 200:
            return httpx2.Response(reply.status, request=request, json={
                "type": "error", "error": {"type": "overloaded_error", "message": "Overloaded (planted)"}})
        if body.get("stream"):
            return httpx2.Response(200, request=request, headers={"content-type": "text/event-stream"},
                                   content=_events(reply, body["model"]))
        return httpx2.Response(200, request=request, json=_message(reply, body["model"], reply.text))


def _message(reply: Reply, model: str, content: str | None) -> dict:
    blocks: list[dict] = [{"type": "text", "text": content}] if content else []
    blocks += [{"type": "tool_use", "id": f"toolu_{uuid.uuid4().hex[:12]}", **t} for t in reply.tools]
    return {"id": "msg_stand_in", "type": "message", "role": "assistant", "model": model,
            "content": blocks,
            "stop_reason": reply.stop_reason if content is not None else None, "stop_sequence": None,
            "usage": {"input_tokens": 0, "output_tokens": 0}}


def _events(reply: Reply, model: str) -> bytes:
    events: list[dict] = [{"type": "message_start", "message": _message(reply, model, None)}]
    if reply.text:
        events.append({"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}})
        events += [{"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": part}}
                   for part in reply.text.splitlines(keepends=True)]
        events.append({"type": "content_block_stop", "index": 0})
    events.append({"type": "message_delta", "delta": {"stop_reason": reply.stop_reason, "stop_sequence": None},
                   "usage": {"output_tokens": 0}})
    events.append({"type": "message_stop"})
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()
