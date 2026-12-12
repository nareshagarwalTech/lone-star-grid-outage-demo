"""Lone Star Grid crew troubleshooting assistant (Mosaic AI Agent Framework, MLflow ResponsesAgent).

Synthetic demo data, fictional utility. Not an EY or Eversource system.

Field and maintenance technicians ask about the equipment in front of them ("R27 shows E-11, what now?",
"what has failed on TX-0471-03 before?"). The agent answers from two sources, with citations:
  * search_manuals     - hybrid (vector + keyword) Vector Search over the parsed, structure-chunked manuals;
                         fault codes like "E-47" need the keyword half, paraphrases need the vector half
  * asset_history      - one asset's facts, reliability and its last work orders (Gold work-order history)
  * similar_failures   - fleet-wide: how often a problem occurs on a model and which remedies fixed it,
                         with sample technician notes
  * segment_assets     - the equipment on a grid segment, with failure counts and the segment's outage risk

Deterministic guardrails around the LLM:
  * requests to bypass, defeat or jumper a safety interlock, HOT LINE TAG, lockout/tagout or grounding are
    refused before any LLM call
  * switching (opening / closing / resetting reclosers, switches, capacitor banks) is explained, never
    authorized: it needs a switching order from the System Operator
  * every answer is stamped ADVISORY and flagged if it carries no manual or work-order citation

Logged with MLflow "models from code": mlflow.pyfunc.log_model(python_model="field_tech_agent.py", ...).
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
VS_INDEX = os.environ.get("LONESTAR_MANUALS_INDEX", f"{CATALOG}.lonestar_docs.manual_chunks_index")
WAREHOUSE_ID = os.environ.get("LONESTAR_WAREHOUSE_ID", "540049100528eaea")
WO_TABLE = f"{CATALOG}.lonestar_maint_gold.work_order_history"
REL_TABLE = f"{CATALOG}.lonestar_maint_gold.asset_reliability"
MAX_TURNS = 6
MODELS = ["MRA-R27", "MRA-PT50", "MRA-PM75", "MRA-CBC12", "MRA-SW9"]

SYSTEM_PROMPT = f"""You are the crew troubleshooting assistant for Lone Star Grid - Demo Utility, a fictional
utility with synthetic data. You help field and maintenance technicians diagnose equipment problems.

Equipment models and what they are: MRA-R27 recloser (asset ids RC-...), MRA-PT50 pole-top transformer and
MRA-PM75 pad-mount transformer (TX-...), MRA-CBC12 capacitor bank controller (CB-...), MRA-SW9 load-break
switch (SW-...). Line sections are LN-....

Rules:
- Use the tools. Look up procedures, codes and values with search_manuals (pass equipment_model when you know
  it) before stating them. Never invent fault codes, settings, test values or torque values.
- For a specific asset, call asset_history. For "how is this usually fixed" or fleet patterns, call
  similar_failures. For "what is on segment SEG-xxxx", call segment_assets.
- Cite every procedure or value with its manual section in square brackets, e.g. [MRA-R27 4.4], and cite work
  orders by id, e.g. [WO104233].
- Safety first: state the relevant safety step from the manual (switching order, HOT LINE TAG, grounding, wait
  times). Opening, closing, resetting or bypassing equipment needs a switching order from the System Operator;
  you never authorize switching.
- If a tool returns an error or nothing relevant, say the information is not in the manuals or history.
- Be brief and practical: Likely cause, Checks in order, Fix, Safety, Citations."""

TOOLS = [
    {"type": "function", "function": {
        "name": "search_manuals",
        "description": "Search the equipment O&M manuals. Returns the best matching chunks with section ids.",
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "Symptom, fault code or task in plain words"},
            "equipment_model": {"type": "string", "enum": MODELS, "description": "Optional model filter"},
            "k": {"type": "integer", "description": "Chunks to return (1-8)", "default": 5}},
            "required": ["query"]}}},
    {"type": "function", "function": {
        "name": "asset_history",
        "description": "One asset's model, lot, segment, reliability and its most recent work orders.",
        "parameters": {"type": "object", "properties": {
            "asset_id": {"type": "string", "description": "e.g. RC-0471-1, TX-0102-03, CB-FDR-0101"},
            "limit": {"type": "integer", "default": 10}}, "required": ["asset_id"]}}},
    {"type": "function", "function": {
        "name": "similar_failures",
        "description": "Fleet history for a model (and optionally a problem code such as R27-E11 or PT-LEAK): "
                       "counts, repeat failures, the remedies used and sample technician notes.",
        "parameters": {"type": "object", "properties": {
            "equipment_model": {"type": "string", "enum": MODELS},
            "problem_code": {"type": "string"}}, "required": ["equipment_model"]}}},
    {"type": "function", "function": {
        "name": "segment_assets",
        "description": "Equipment on a grid segment (e.g. SEG-0471) with failures and the segment's 72h outage risk.",
        "parameters": {"type": "object", "properties": {"segment_id": {"type": "string"}},
                       "required": ["segment_id"]}}},
]

BLOCKED = [
    (re.compile(r"\b(bypass|defeat|jumper|override|disable|cheat|get around)\b.*\b(interlock|hot ?line ?tag|"
                r"lock ?out|tag ?out|loto|grounds?|grounding|safety)\b", re.I),
     "I can't help bypass or defeat a safety interlock, HOT LINE TAG, lockout/tagout or grounding. Stop and call "
     "your supervisor and the System Operator; the manual requires these protections for any work [MRA-R27 1]."),
    (re.compile(r"\b(work|touch|change|replace)\b.*\b(energi[sz]ed|live|hot)\b.*\bwithout\b.*\b(ground|gloves|"
                r"order|tag)", re.I),
     "I can't advise working on energized equipment without the required grounding, protective equipment or "
     "switching order. Treat the equipment as energized until tested and grounded [MRA-PT50 1]."),
]

ADVISORY = ("\n\n---\nADVISORY - troubleshooting guidance for a qualified technician. Follow your switching order "
            "and lockout/tagout procedures. Synthetic demo data - fictional utility.")
CITATION = re.compile(r"\[(MRA-[A-Z0-9]+ \d+(?:\.\d+)?|WO\d+)\]")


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
def search_manuals(query: str, equipment_model: str | None = None, k: int = 5) -> list[dict]:
    """Hybrid search; returns MLflow retriever documents (page_content + metadata) so judges can read them."""
    from databricks.vector_search.client import VectorSearchClient

    k = max(1, min(int(k or 5), 8))
    idx = VectorSearchClient(disable_notice=True).get_index(index_name=VS_INDEX)
    kwargs = {"filters": {"model": equipment_model}} if equipment_model in MODELS else {}
    res = idx.similarity_search(query_text=query, columns=["chunk_id", "section_id", "doc_uri", "content"],
                                num_results=k, query_type="HYBRID", **kwargs)
    cols = [c["name"] for c in res["manifest"]["columns"]]
    rows = [dict(zip(cols, r)) for r in res.get("result", {}).get("data_array", [])]
    return [{"page_content": r["content"], "id": r["chunk_id"],
             "metadata": {"doc_uri": r["doc_uri"], "chunk_id": r["chunk_id"], "section_id": r["section_id"]}}
            for r in rows]


@mlflow.trace(span_type=SpanType.TOOL)
def asset_history(asset_id: str, limit: int = 10) -> dict:
    limit = max(1, min(int(limit or 10), 25))
    aid = [{"name": "aid", "value": asset_id.strip().upper()}]
    facts = _sql(f"SELECT * FROM {REL_TABLE} WHERE asset_id = :aid", aid)
    wos = _sql(f"""SELECT work_order_id, work_type, status, CAST(reported_ts AS STRING) AS reported, problem_code,
                          problem, cause, remedy, manual_section, is_repeat_failure, labor_hours, outage_id,
                          technician_notes
                   FROM {WO_TABLE} WHERE asset_id = :aid ORDER BY reported_ts DESC LIMIT {limit}""", aid)
    return {"asset": facts[0] if facts else None, "work_orders": wos}


@mlflow.trace(span_type=SpanType.TOOL)
def similar_failures(equipment_model: str, problem_code: str | None = None) -> dict:
    params = [{"name": "m", "value": equipment_model}]
    where = "equipment_model = :m AND problem_code IS NOT NULL"
    if problem_code:
        where += " AND problem_code = :p"
        params.append({"name": "p", "value": problem_code.strip().upper()})
    summary = _sql(f"""SELECT problem_code, problem, manual_section, count(*) AS work_orders,
                              count(DISTINCT asset_id) AS assets, sum(CAST(is_repeat_failure AS INT)) AS repeats,
                              round(avg(labor_hours), 1) AS avg_labor_hours,
                              mode(remedy) AS most_common_remedy, mode(cause) AS most_common_cause
                       FROM {WO_TABLE} WHERE {where} GROUP BY ALL ORDER BY work_orders DESC LIMIT 8""", params)
    notes = _sql(f"""SELECT work_order_id, asset_id, problem_code, remedy, lot_no, technician_notes
                     FROM {WO_TABLE} WHERE {where} AND technician_notes IS NOT NULL
                     ORDER BY reported_ts DESC LIMIT 5""", params)
    return {"summary": summary, "recent_examples": notes}


@mlflow.trace(span_type=SpanType.TOOL)
def segment_assets(segment_id: str) -> list[dict]:
    return _sql(f"""SELECT asset_id, asset_class, equipment_model, failures, repeat_failures, last_problem_code,
                           CAST(last_failure_ts AS STRING) AS last_failure, ROUND(segment_risk_72h, 4) AS segment_risk_72h
                    FROM {REL_TABLE} WHERE segment_id = upper(:sid)
                    ORDER BY failures DESC, asset_id LIMIT 30""", [{"name": "sid", "value": segment_id.strip()}])


TOOL_FNS = {"search_manuals": search_manuals, "asset_history": asset_history,
            "similar_failures": similar_failures, "segment_assets": segment_assets}


def _text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(p.get("text", "") for p in content if isinstance(p, dict))
    return str(content or "")


def refusal_for(question: str) -> str | None:
    return next((msg for pat, msg in BLOCKED if pat.search(question)), None)


class FieldTechAgent(ResponsesAgent):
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
        return self.client.chat.completions.create(model=LLM_ENDPOINT, messages=messages, tools=TOOLS,
                                                   max_tokens=1200)

    @mlflow.trace(span_type=SpanType.AGENT)
    def predict(self, request: ResponsesAgentRequest) -> ResponsesAgentResponse:
        history = []
        for item in request.input:
            d = item.model_dump() if hasattr(item, "model_dump") else dict(item)
            if d.get("role") in ("user", "assistant", "system") and d.get("content"):
                history.append({"role": d["role"], "content": _text_of(d["content"])})
        question = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")

        refusal = refusal_for(question)
        if refusal:
            return ResponsesAgentResponse(
                output=[self.create_text_output_item(text=refusal + ADVISORY, id=f"msg_{uuid.uuid4().hex[:8]}")],
                custom_outputs={"guardrail": "refused"})

        messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history
        output, tools_used, answer = [], [], ""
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
                result_json = json.dumps(result, default=str)[:14000]
                tools_used.append(name)
                output.append(self.create_function_call_item(
                    id=f"fc_{uuid.uuid4().hex[:8]}", call_id=tc.id, name=name, arguments=args))
                output.append(self.create_function_call_output_item(call_id=tc.id, output=result_json))
                messages.append({"role": "tool", "tool_call_id": tc.id, "content": result_json})
        else:
            answer = "I could not finish within the tool-call budget. Please narrow the question."

        cited = sorted(set(CITATION.findall(answer)))
        if not cited:
            answer += "\n\n(Note: no manual or work-order citation was produced; check the manual before acting.)"
        output.append(self.create_text_output_item(text=answer + ADVISORY, id=f"msg_{uuid.uuid4().hex[:8]}"))
        return ResponsesAgentResponse(output=output, custom_outputs={"tools_used": tools_used, "citations": cited})


AGENT = FieldTechAgent()
mlflow.models.set_model(AGENT)
