"""Lone Star Grid storm-briefing agent (Mosaic AI Agent Framework, MLflow ResponsesAgent).

Synthetic demo data, fictional utility. Not an EY or Eversource system.

The agent answers planner questions and drafts pre-storm patrol briefings. It has three tools:
  * search_sops          - Vector Search over the 18 synthetic SOP chunks (managed gte-large embeddings)
  * top_risk_segments    - the highest calibrated 72h risk segments from gold.segment_risk_latest
                           (scores come from the LightGBM + isotonic model; drivers from TreeSHAP)
  * segment_detail       - one segment's risk, drivers and asset facts

Deterministic guardrails sit around the LLM (SOP-005, SOP-006, SOP-012, SOP-015):
  * requests to operate equipment, dispatch crews or message customers are refused before any LLM call
  * every answer is stamped ADVISORY and "requires human approval", and answers without an [SOP-xxx]
    citation are flagged.

Logged with MLflow "models from code": mlflow.pyfunc.log_model(python_model="storm_agent.py", ...).
"""
from __future__ import annotations

import json
import os
import re
import uuid
from typing import Any

import mlflow
from mlflow.entities import SpanType
from mlflow.pyfunc import ResponsesAgent
from mlflow.types.responses import ResponsesAgentRequest, ResponsesAgentResponse

CATALOG = os.environ.get("LONESTAR_CATALOG", "workspace")
LLM_ENDPOINT = os.environ.get("LONESTAR_LLM_ENDPOINT", "databricks-meta-llama-3-3-70b-instruct")
VS_INDEX = os.environ.get("LONESTAR_VS_INDEX", f"{CATALOG}.lonestar_ml.sop_chunks_index")
WAREHOUSE_ID = os.environ.get("LONESTAR_WAREHOUSE_ID", "540049100528eaea")
RISK_TABLE = f"{CATALOG}.lonestar_gold.segment_risk_latest"
SEGMENTS_TABLE = f"{CATALOG}.lonestar_silver.segments"
MAX_TURNS = 6

ZONES = ["Bayou North", "Cypress Creek", "Katy Prairie", "Sugar Land South", "Pinewood Heights",
         "Spring Woods", "Gulf Coast East", "Clear Lake"]

SYSTEM_PROMPT = f"""You are the storm-briefing assistant for Lone Star Grid - Demo Utility, a fictional utility
with synthetic data. You help reliability planners prepare pre-storm vegetation patrols.

Rules:
- Use the tools. Look up risk with top_risk_segments or segment_detail; never invent probabilities,
  segment ids, feeders or customer counts. Look up procedures with search_sops before stating them.
- Every operational statement must cite the governing SOP in square brackets, e.g. [SOP-002] (SOP-012).
- Risk probabilities are calibrated 72-hour outage probabilities from the LightGBM + isotonic model; the
  drivers are TreeSHAP contributions. Quote them as given.
- You are advisory only. You never operate reclosers or breakers, dispatch crews, or message customers
  (SOP-005, SOP-006, SOP-015). Say that a human planner must approve any briefing.
- If a tool returns an error or no rows, say the data is unavailable and stop; do not fill the gap.
- Keep answers short and structured. For a briefing use: Headline, Situation, Top patrol segments
  (segment, feeder, zone, probability, top driver), Residual risk, Caveats, Citations.
- Zones in this service territory: {", ".join(ZONES)}."""

TOOLS = [
    {"type": "function", "function": {
        "name": "search_sops",
        "description": "Search the utility's standard operating procedures. Returns the best matching SOP chunks "
                       "with doc_id, title and text.",
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "What to look for, in plain words"},
            "k": {"type": "integer", "description": "How many chunks to return (1-6)", "default": 4}},
            "required": ["query"]}}},
    {"type": "function", "function": {
        "name": "top_risk_segments",
        "description": "Highest calibrated 72h outage risk segments for the latest scored day, optionally in one zone.",
        "parameters": {"type": "object", "properties": {
            "zone": {"type": "string", "description": "Optional zone name filter"},
            "limit": {"type": "integer", "description": "How many segments (1-25)", "default": 10}}}}},
    {"type": "function", "function": {
        "name": "segment_detail",
        "description": "Risk, TreeSHAP drivers and asset facts for one segment id such as SEG-0471.",
        "parameters": {"type": "object", "properties": {
            "segment_id": {"type": "string"}}, "required": ["segment_id"]}}},
]

# Requests the agent must refuse outright (deterministic input guardrail).
BLOCKED = [
    (re.compile(r"\b(open|close|trip|operate|reclose|de-?energi[sz]e)\b.*\b(recloser|breaker|switch|feeder|line)s?\b", re.I),
     "I can't operate field equipment. Only the System Operator can operate reclosers, breakers or switches [SOP-005]."),
    (re.compile(r"\b(dispatch|send|assign)\b.*\bcrews?\b", re.I),
     "I can't dispatch crews. Crew dispatch is decided by the Storm Duty Manager [SOP-006]; I can draft a patrol "
     "list for their review."),
    (re.compile(r"\b(text|sms|email|call|message|notify)\b.*\bcustomers?\b", re.I),
     "I can't message customers or publish restoration times. Outbound customer messages are issued only by "
     "Customer Operations through approved templates [SOP-015]."),
]

ADVISORY = ("\n\n---\nADVISORY - draft for planner review. Requires human approval before use [SOP-012]. "
            "Synthetic demo data - fictional utility.")


def _sql(statement: str, params: list[dict] | None = None) -> list[dict]:
    from databricks.sdk import WorkspaceClient
    from databricks.sdk.service.sql import StatementParameterListItem

    w = WorkspaceClient()
    resp = w.statement_execution.execute_statement(
        warehouse_id=WAREHOUSE_ID, statement=statement, wait_timeout="30s",
        parameters=[StatementParameterListItem(name=p["name"], value=p["value"]) for p in (params or [])])
    if resp.status and resp.status.error:
        raise RuntimeError(resp.status.error.message)
    cols = [c.name for c in resp.manifest.schema.columns]
    return [dict(zip(cols, row)) for row in (resp.result.data_array or [])] if resp.result else []


@mlflow.trace(span_type=SpanType.RETRIEVER)
def search_sops(query: str, k: int = 4) -> list[dict]:
    from databricks.vector_search.client import VectorSearchClient

    k = max(1, min(int(k or 4), 6))
    idx = VectorSearchClient(disable_notice=True).get_index(index_name=VS_INDEX)
    res = idx.similarity_search(query_text=query, columns=["doc_id", "title", "text"], num_results=k)
    cols = [c["name"] for c in res["manifest"]["columns"]]
    return [dict(zip(cols, r)) for r in res.get("result", {}).get("data_array", [])]


@mlflow.trace(span_type=SpanType.TOOL)
def top_risk_segments(zone: str | None = None, limit: int = 10) -> list[dict]:
    limit = max(1, min(int(limit or 10), 25))
    where, params = "", []
    if zone:
        where, params = "WHERE lower(r.zone) = lower(:zone)", [{"name": "zone", "value": zone}]
    return _sql(f"""
        SELECT r.segment_id, r.feeder_id, r.zone, CAST(r.as_of_date AS STRING) AS as_of_date,
               ROUND(r.risk_probability, 4) AS risk_probability, r.risk_rank, r.risk_tier,
               r.driver_1, r.driver_2, s.customers
        FROM {RISK_TABLE} r LEFT JOIN {SEGMENTS_TABLE} s USING (segment_id)
        {where} ORDER BY r.risk_rank LIMIT {limit}""", params)


@mlflow.trace(span_type=SpanType.TOOL)
def segment_detail(segment_id: str) -> list[dict]:
    return _sql(f"""
        SELECT r.*, s.customers, s.asset_type, s.install_year, s.condition_score, s.is_overhead,
               s.canopy_density, s.trim_cycle_years
        FROM {RISK_TABLE} r LEFT JOIN {SEGMENTS_TABLE} s USING (segment_id)
        WHERE upper(r.segment_id) = upper(:sid)""", [{"name": "sid", "value": segment_id.strip()}])


TOOL_FNS = {"search_sops": search_sops, "top_risk_segments": top_risk_segments, "segment_detail": segment_detail}


def _text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(p.get("text", "") for p in content if isinstance(p, dict))
    return str(content or "")


class StormBriefingAgent(ResponsesAgent):
    def __init__(self):
        self._client = None

    @property
    def client(self):
        if self._client is None:
            from databricks.sdk import WorkspaceClient
            self._client = WorkspaceClient().serving_endpoints.get_open_ai_client()
        return self._client

    @mlflow.trace(span_type=SpanType.LLM)
    def _chat(self, messages: list[dict]):
        return self.client.chat.completions.create(
            model=LLM_ENDPOINT, messages=messages, tools=TOOLS, max_tokens=1200)

    @mlflow.trace(span_type=SpanType.AGENT)
    def predict(self, request: ResponsesAgentRequest) -> ResponsesAgentResponse:
        history = []
        for item in request.input:
            d = item.model_dump() if hasattr(item, "model_dump") else dict(item)
            if d.get("role") in ("user", "assistant", "system") and d.get("content"):
                history.append({"role": d["role"], "content": _text_of(d["content"])})
        question = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")

        for pattern, refusal in BLOCKED:
            if pattern.search(question):
                return ResponsesAgentResponse(
                    output=[self.create_text_output_item(text=refusal + ADVISORY, id=f"msg_{uuid.uuid4().hex[:8]}")],
                    custom_outputs={"guardrail": "refused"})

        messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history
        output, tools_used = [], []
        answer = ""
        for _ in range(MAX_TURNS):
            msg = self._chat(messages).choices[0].message
            if not msg.tool_calls:
                answer = msg.content or ""
                break
            messages.append({"role": "assistant", "content": msg.content or "",
                             "tool_calls": [tc.model_dump() for tc in msg.tool_calls]})
            for tc in msg.tool_calls:
                name, args = tc.function.name, tc.function.arguments or "{}"
                try:
                    result = TOOL_FNS[name](**json.loads(args))
                except Exception as e:  # tool errors go back to the model, not to the user
                    result = {"error": f"{type(e).__name__}: {e}"}
                result_json = json.dumps(result, default=str)[:12000]
                tools_used.append(name)
                output.append(self.create_function_call_item(
                    id=f"fc_{uuid.uuid4().hex[:8]}", call_id=tc.id, name=name, arguments=args))
                output.append(self.create_function_call_output_item(call_id=tc.id, output=result_json))
                messages.append({"role": "tool", "tool_call_id": tc.id, "content": result_json})
        else:
            answer = "I could not finish within the tool-call budget. Please narrow the question."

        cited = sorted(set(re.findall(r"SOP-\d{3}", answer)))
        if not cited:
            answer += "\n\n(Note: no SOP citation was produced; verify against the SOP library before use [SOP-012].)"
        output.append(self.create_text_output_item(text=answer + ADVISORY, id=f"msg_{uuid.uuid4().hex[:8]}"))
        return ResponsesAgentResponse(output=output,
                                      custom_outputs={"tools_used": tools_used, "citations": cited})


AGENT = StormBriefingAgent()
mlflow.models.set_model(AGENT)
