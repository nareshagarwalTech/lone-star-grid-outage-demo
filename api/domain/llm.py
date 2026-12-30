"""Claude access via langchain-anthropic with tiered model routing.

- CLAUDE_MODEL (default claude-sonnet-5-5): structured drafting/synthesis.
- CLAUDE_FAST_MODEL (default claude-haiku-5-5): fast guardrail/triage checks.

No temperature/top_p/top_k are ever passed (Sonnet 5.5 rejects them). Thinking
is left at the model default (adaptive). Structured outputs use the API's
native JSON-schema output (method="json_schema"), not forced tool_choice,
which current models reject.

LLM_MODE=offline swaps in deterministic template drafters (clearly labelled)
so the demo flow still runs with no network; tests install an override.
"""
from __future__ import annotations

import json
import os
import time
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Callable, Iterator

from pydantic import BaseModel

from . import access, capture, pricing

StructuredFn = Callable[[type[BaseModel], str, str, str], tuple[BaseModel, dict[str, Any]]]
_override: StructuredFn | None = None

# A stand-in for Claude's server, seen only by the failure scenario that sets it (domain/failures.py). The app's own
# client, retries and parsing still run; only the network is replaced.
_stand_in: ContextVar[Any | None] = ContextVar("lsg_llm_stand_in", default=None)


@contextmanager
def stand_in(transport: Any) -> Iterator[None]:
    """Send this context's Claude calls to `transport` (an httpx2 transport) instead of the network."""
    token = _stand_in.set(transport)
    try:
        yield
    finally:
        _stand_in.reset(token)


# Every caller has a fallback (a template, the found passages, or keyword rules), so a slow Claude is given up on early.
TIMEOUT_S = 45
MAX_RETRIES = 1


def _client_options() -> dict[str, Any]:
    opts: dict[str, Any] = {"timeout": TIMEOUT_S, "max_retries": MAX_RETRIES}
    if (transport := _stand_in.get()) is not None:
        import httpx2

        opts.update(api_key="stand-in", base_url="https://claude.stand-in.invalid",
                    http_client=httpx2.Client(transport=transport))
    return opts


def model_id(tier: str) -> str:
    if _stand_in.get() is not None:
        return f"stand-in-{tier}"
    if tier == "fast":
        return os.environ.get("CLAUDE_FAST_MODEL", "claude-haiku-5-5")
    return os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")


def mode() -> str:
    if _stand_in.get() is not None:
        return "live"
    if _override is not None:
        return "mock"
    if os.environ.get("LLM_MODE", "").lower() == "offline":
        return "offline"
    return "live" if os.environ.get("ANTHROPIC_API_KEY") else "unconfigured"


def available() -> bool:
    return mode() in {"live", "mock", "offline"}


def set_override(fn: StructuredFn | None) -> None:
    global _override
    _override = fn


def warm() -> None:
    """Load the Claude libraries before the first call needs them. On a tenth of a CPU that import takes 10 to 20 seconds."""
    if mode() == "live":
        import anthropic
        from langchain_anthropic import ChatAnthropic

        ChatAnthropic(model=model_id("fast"), **_client_options())
        anthropic.Anthropic(**_client_options())


def structured(schema: type[BaseModel], system: str, user: str, tier: str = "main",
               max_tokens: int | None = None, timeout: float | None = None) -> tuple[BaseModel, dict[str, Any]]:
    """Return (parsed object, usage info) for a structured call on the given tier. `timeout` replaces TIMEOUT_S, and then
    there is no second try."""
    call = {"model": model_id(tier), "tier": tier, "system": system, "user": user, "mode": mode(),
            "max_tokens": max_tokens or (8000 if tier == "main" else 1024),
            "output_schema": schema.model_json_schema() if capture.active() else None}
    try:
        obj, info = _structured(schema, system, user, tier, call["max_tokens"], timeout)
    except Exception as e:
        capture.record("llm", **call, error=f"{type(e).__name__}: {str(e)[:500]}")
        raise
    if capture.active():
        capture.record("llm", **call, output=obj.model_dump(), usage=info)
    return obj, info


def _structured(schema: type[BaseModel], system: str, user: str, tier: str,
                max_tokens: int, timeout: float | None = None) -> tuple[BaseModel, dict[str, Any]]:
    t0 = time.time()
    if _override is not None and _stand_in.get() is None:
        obj, info = _override(schema, system, user, tier)
        return obj, {"model_id": f"mock:{model_id(tier)}", "input_tokens": 0, "output_tokens": 0,
                     "latency_ms": int((time.time() - t0) * 1000), **info}
    if mode() != "live":
        raise RuntimeError("ANTHROPIC_API_KEY not configured")
    from langchain_anthropic import ChatAnthropic

    opts = _client_options() | ({"timeout": timeout, "max_retries": 0} if timeout else {})
    chat = ChatAnthropic(model=model_id(tier), max_tokens=max_tokens, **opts)
    runnable = chat.with_structured_output(schema, method="json_schema", include_raw=True)
    res = runnable.invoke([("system", system), ("human", user)])
    raw = res.get("raw")
    if res.get("parsing_error") or res.get("parsed") is None:
        raise ValueError(f"structured output parse failed: {res.get('parsing_error')}")
    usage = getattr(raw, "usage_metadata", None) or {}
    _count(tier, int(usage.get("input_tokens", 0)), int(usage.get("output_tokens", 0)))
    return res["parsed"], {
        "model_id": model_id(tier), "input_tokens": int(usage.get("input_tokens", 0)),
        "output_tokens": int(usage.get("output_tokens", 0)), "latency_ms": int((time.time() - t0) * 1000),
    }


def _count(tier: str, input_tokens: int, output_tokens: int) -> None:
    """Add a paid call to today's spending. A stand-in server costs nothing."""
    if _stand_in.get() is None:
        access.add_spend(pricing.cost(model_id(tier), input_tokens, output_tokens)["usd"])


def stream_text(system: str, user: str, tier: str = "main", usage: dict | None = None) -> Iterator[str]:
    """Stream a plain-text answer token by token (Anthropic SDK). Fills `usage` with model/tokens when done.
    No temperature/top_p/top_k (Sonnet 5.5 rejects them)."""
    if mode() != "live":
        raise RuntimeError("ANTHROPIC_API_KEY not configured")
    import anthropic

    t0 = time.time()
    client = anthropic.Anthropic(**_client_options())
    with client.messages.stream(model=model_id(tier), max_tokens=4000 if tier == "main" else 1024, system=system,
                                messages=[{"role": "user", "content": user}]) as stream:
        yield from stream.text_stream
        final = stream.get_final_message()
    _count(tier, final.usage.input_tokens, final.usage.output_tokens)
    if usage is not None:
        usage.update({"model_id": model_id(tier), "max_tokens": 4000 if tier == "main" else 1024,
                      "input_tokens": final.usage.input_tokens,
                      "output_tokens": final.usage.output_tokens, "stop_reason": final.stop_reason,
                      "latency_ms": int((time.time() - t0) * 1000)})


def converse(system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]], max_tokens: int = 6000,
             effort: str = "medium", timeout: float | None = None) -> tuple[Any, dict[str, Any]]:
    """One turn of a conversation in which Claude may ask for tools (Anthropic SDK). Returns the message and its usage.

    The caller runs the tools and sends the growing conversation back. Earlier turns are never edited, so the prompt
    cache keeps working and Claude's thinking blocks stay valid. `usage["cost"]` includes cache writes and reads."""
    if mode() != "live":
        raise RuntimeError("ANTHROPIC_API_KEY not configured")
    import anthropic

    call = {"model": model_id("main"), "tier": "main", "system": system, "mode": "live", "max_tokens": max_tokens,
            "user": json.dumps(messages[-1]["content"], default=str) if messages else ""}
    opts = _client_options() | ({"timeout": timeout} if timeout else {})
    t0 = time.time()
    try:
        msg = anthropic.Anthropic(**opts).messages.create(
            model=model_id("main"), max_tokens=max_tokens, system=system, messages=messages, tools=tools,
            output_config={"effort": effort}, cache_control={"type": "ephemeral"})
    except Exception as e:
        capture.record("llm", **call, error=f"{type(e).__name__}: {str(e)[:500]}")
        raise
    u = msg.usage
    written, read = u.cache_creation_input_tokens or 0, u.cache_read_input_tokens or 0
    cost = pricing.cost(model_id("main"), u.input_tokens, u.output_tokens, cache_write_tokens=written, cache_read_tokens=read)
    if _stand_in.get() is None:
        access.add_spend(cost["usd"])
    info = {"model_id": model_id("main"), "input_tokens": u.input_tokens, "output_tokens": u.output_tokens,
            "cache_write_tokens": written, "cache_read_tokens": read, "stop_reason": msg.stop_reason,
            "latency_ms": int((time.time() - t0) * 1000)}
    if capture.active():
        capture.record("llm", **call, usage=info, cost=cost,
                       output=[b.to_dict() for b in msg.content if b.type in ("text", "tool_use")])
    return msg, {**info, "cost": cost}
