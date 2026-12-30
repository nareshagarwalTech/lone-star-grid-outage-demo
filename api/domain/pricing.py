"""Estimated LLM cost per call: one pricing table for every model the app calls.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Prices are list prices in USD per 1M tokens, checked on 14 Dec 2026:
  * Claude (Anthropic API, first-party):   https://www.anthropic.com/pricing (Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 /
    $0.50 up to 100K-token prompts, Opus 5.5 $4 / $20). Prompt caching is counted where a caller reports it (the Storm
    Planner): writes cost 1.25x the input price, reads $0.10 on Sonnet 5.5 and $0.20 on Opus 5.5. No batch discounts.
  * Databricks Foundation Model APIs, pay-per-token, billed in DBUs per 1M tokens (Model Serving SKU):
    https://learn.microsoft.com/en-us/azure/databricks/resources/pricing (Llama 3.3 70B 7.143 / 21.429 DBU,
    GTE Large 1.857 DBU input). Converted at DATABRICKS_DBU_USD (default $0.07 per DBU, the list rate for serverless
    real-time inference in US regions; contracts, clouds and regions differ).
Token counts come from each API's usage report; when a provider does not return usage, tokens are estimated from
characters (see CHARS_PER_TOKEN) and the call is marked tokens_estimated. Every figure is an estimate, not a bill.
"""
from __future__ import annotations

import os
from typing import Any

AS_OF = "2026-12-14"
CACHE_WRITE = 1.25  # times the input price, for a cache that lasts 5 minutes
CLAUDE_SOURCE = "https://www.anthropic.com/pricing"
DATABRICKS_SOURCE = "https://learn.microsoft.com/en-us/azure/databricks/resources/pricing"

# model id -> (input, output) in USD per 1M tokens, or DBUs per 1M tokens when unit == "dbu"
PRICES: dict[str, dict[str, Any]] = {
    "claude-sonnet-5-5": {"label": "Claude Sonnet 5.5", "input": 2.00, "output": 10.00, "cache_read": 0.10, "unit": "usd",
                          "source": CLAUDE_SOURCE},
    "claude-haiku-5-5": {"label": "Claude Haiku 5.5", "input": 0.10, "output": 0.50, "unit": "usd",
                         "source": CLAUDE_SOURCE},
    "claude-opus-5-5": {"label": "Claude Opus 5.5", "input": 4.00, "output": 20.00, "cache_read": 0.20, "unit": "usd",
                        "source": CLAUDE_SOURCE},
    "databricks-meta-llama-3-3-70b-instruct": {"label": "Llama 3.3 70B (Databricks)", "input": 7.143,
                                               "output": 21.429, "unit": "dbu", "source": DATABRICKS_SOURCE},
    "databricks-gte-large-en": {"label": "GTE Large embeddings (Databricks)", "input": 1.857, "output": 0.0,
                                "unit": "dbu", "source": DATABRICKS_SOURCE},
}


def dbu_usd() -> float:
    try:
        return float(os.environ.get("DATABRICKS_DBU_USD", "0.07"))
    except ValueError:
        return 0.07


def _key(model: str | None) -> str | None:
    m = (model or "").lower().removeprefix("mock:")
    if m in PRICES:
        return m
    for k in PRICES:  # tolerate prefixes/suffixes such as "databricks:" or dated ids
        if k in m:
            return k
    return None


def per_million(model: str | None) -> tuple[float, float] | None:
    """(input, output) USD per 1M tokens, or None for an unknown model."""
    k = _key(model)
    if k is None:
        return None
    p = PRICES[k]
    rate = dbu_usd() if p["unit"] == "dbu" else 1.0
    return p["input"] * rate, p["output"] * rate


# Claude: measured on this app's own recorded calls, whose prompts and answers are full of code, file names and SQL (2.2 to
# 2.9 characters per token). The usual 4 was 41% too low there. Other models were not measured, so they keep the usual 4.
CHARS_PER_TOKEN = 2.35
CHARS_PER_TOKEN_OTHER = 4


def estimate_tokens(text: str, model: str | None = None) -> int:
    """Tokens in `text`, from its length. `model` is only needed when it is not a Claude model."""
    per = CHARS_PER_TOKEN_OTHER if (_key(model) or "").startswith("databricks") else CHARS_PER_TOKEN
    return max(1, round(len(text or "") / per))


def cost(model: str | None, input_tokens: int, output_tokens: int, tokens_estimated: bool = False,
         cache_write_tokens: int = 0, cache_read_tokens: int = 0) -> dict:
    """One LLM call: model, tokens and estimated USD (usd is None when the model has no price in the table).
    `input_tokens` leaves out cached tokens, as the Claude API does. A model with no cache-read price pays full price."""
    pm = per_million(model)
    k = _key(model)
    usd = None if pm is None else (
        (input_tokens + CACHE_WRITE * cache_write_tokens) * pm[0] + output_tokens * pm[1]
        + cache_read_tokens * PRICES[k].get("cache_read", pm[0])) / 1_000_000
    return {"model": model, "label": PRICES[k]["label"] if k else (model or "unknown"),
            "input_tokens": int(input_tokens), "output_tokens": int(output_tokens),
            **({"cache_write_tokens": int(cache_write_tokens), "cache_read_tokens": int(cache_read_tokens)}
               if cache_write_tokens or cache_read_tokens else {}),
            "usd": None if usd is None else round(usd, 6), "tokens_estimated": bool(tokens_estimated),
            "price_per_million": None if pm is None else {"input": round(pm[0], 4), "output": round(pm[1], 4)}}


def total(calls: list[dict]) -> dict:
    priced = [c for c in calls if c.get("usd") is not None]
    return {"usd": round(sum(c["usd"] for c in priced), 6), "calls": len(calls), "unpriced_calls": len(calls) - len(priced),
            "input_tokens": sum(c.get("input_tokens", 0) for c in calls),
            "output_tokens": sum(c.get("output_tokens", 0) for c in calls),
            "tokens_estimated": any(c.get("tokens_estimated") for c in calls), "estimated": True,
            "as_of": AS_OF, "dbu_usd": dbu_usd()}


def table() -> list[dict]:
    """The pricing table as served to the UI (USD per 1M tokens after the DBU conversion)."""
    out = []
    for k, p in PRICES.items():
        pm = per_million(k)
        out.append({"model": k, "label": p["label"], "input_per_million_usd": round(pm[0], 4),
                    "output_per_million_usd": round(pm[1], 4), "unit": p["unit"],
                    "dbu_per_million": {"input": p["input"], "output": p["output"]} if p["unit"] == "dbu" else None,
                    "source": p["source"]})
    return out
