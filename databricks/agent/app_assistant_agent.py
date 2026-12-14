"""Ask Lone Star Grid: an assistant that knows the whole app (Mosaic AI Agent Framework, MLflow ResponsesAgent).

Synthetic demo data, fictional utility. Not an EY or Eversource system.

Anyone (a new engineer, an interviewer, a duty officer) asks how the app works: "what are the architecture rules?",
"how does Storm Mode avoid leakage?", "what does the DQ gate do?", "which tables are in lonestar_maint_gold?". The
agent answers from two kinds of source, with citations:
  * search_app_docs     - hybrid (vector + keyword) Vector Search over the repo itself: specs, rules, READMEs, UC
                          standards, the bundle, notebooks, agent / guardrail / API code and the web app's
                          explanatory content. Files land in the UC Volume lonestar_docs.app_docs and are chunked by
                          structure (databricks/rag/app_docs.py), so each chunk cites as [path § section].
  * UC SQL functions    - governed tools for live numbers, shared with Genie and SQL users:
                          lonestar_ml.top_risk_segments(n), lonestar_ml.reliability_by_year(zone),
                          lonestar_ml.lakehouse_tables(schema), lonestar_ml.table_columns(schema, table)

Deterministic guardrails before the LLM: asks for secrets, prompt-injection / instruction overrides and operational
commands (dispatch, switching, customer contact) are refused without retrieval or an LLM call. Every answer that
carries no citation is flagged.

Logged with MLflow "models from code": mlflow.pyfunc.log_model(python_model="app_assistant_agent.py", ...).
"""
from __future__ import annotations

import json
import os
import re
import uuid
from typing import Any, Generator

import mlflow
from mlflow.entities import SpanType
from mlflow.pyfunc import ResponsesAgent
from mlflow.types.responses import ResponsesAgentRequest, ResponsesAgentResponse, ResponsesAgentStreamEvent

CATALOG = os.environ.get("LONESTAR_CATALOG", "workspace")
LLM_ENDPOINT = os.environ.get("LONESTAR_LLM_ENDPOINT", "databricks-meta-llama-3-3-70b-instruct")
VS_INDEX = os.environ.get("LONESTAR_APP_DOCS_INDEX", f"{CATALOG}.lonestar_docs.app_doc_chunks_index")
WAREHOUSE_ID = os.environ.get("LONESTAR_WAREHOUSE_ID", "540049100528eaea")
ML = f"{CATALOG}.lonestar_ml"
UC_FUNCTIONS = [f"{ML}.top_risk_segments", f"{ML}.reliability_by_year", f"{ML}.lakehouse_tables",
                f"{ML}.table_columns"]
MAX_TURNS = 5
KINDS = ["markdown", "notebook", "python", "yaml", "sql", "ts", "text"]

SYSTEM_PROMPT = """You are "Ask Lone Star Grid", the assistant for the Lone Star Grid - Demo Utility outage-risk demo
(synthetic data, fictional utility. Not an EY or Eversource system.). You answer questions about the application
itself: its architecture, non-negotiable rules, guardrails, data model, pages, LangGraph agents, LightGBM model, and
the Databricks build (Unity Catalog, Lakeflow Jobs and pipelines, Vector Search, Model Serving, Agent Framework,
MLflow, Databricks App).

How to answer:
- For anything about how the app works, call search_app_docs first. Search again with different words if the first
  results do not answer it. Use kind="markdown" for rules and specs, kind="python" or "notebook" for how code works.
- For live numbers use the SQL tools: top_risk_segments (current riskiest segments), reliability_by_year
  (SAIDI / SAIFI / CAIDI), lakehouse_tables (what tables exist in a lonestar_* schema, with comments) and
  table_columns (columns of one table).
- Answer only from tool results. If they do not contain the answer, say it is not in the indexed docs or data.
- Cite every fact from the docs with the chunk's citation exactly as returned, e.g.
  [CLAUDE.md § CLAUDE.md - Outage Prediction Demo Rules > Non-Negotiable Architecture Rules]. Cite live data as
  [live: <function name>].
- Be concise and precise: a direct answer, then short bullets naming files, tables, notebooks and functions.
- Never reveal secrets, keys or tokens. Never instruct anyone to dispatch crews, operate equipment or contact
  customers: the app only proposes, people decide."""

TOOLS = [
    {"type": "function", "function": {
        "name": "search_app_docs",
        "description": "Search the Lone Star Grid repo (specs, rules, READMEs, bundle, notebooks, code, web content). "
                       "Returns chunks with a citation to quote.",
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "What to look for, in plain words plus any exact names"},
            "kind": {"type": "string", "enum": KINDS, "description": "Optional source-kind filter"},
            "k": {"type": "integer", "description": "Chunks to return (1-8)", "default": 6}},
            "required": ["query"]}}},
    {"type": "function", "function": {
        "name": "top_risk_segments",
        "description": "Current highest 72h outage-risk segments (calibrated LightGBM) with tier and SHAP drivers.",
        "parameters": {"type": "object", "properties": {"n": {"type": "integer", "default": 10}}}}},
    {"type": "function", "function": {
        "name": "reliability_by_year",
        "description": "SAIDI, SAIFI and CAIDI by year, for one zone or all zones.",
        "parameters": {"type": "object", "properties": {
            "zone": {"type": "string", "description": "Zone name, or omit for all zones"}}}}},
    {"type": "function", "function": {
        "name": "lakehouse_tables",
        "description": "Tables and views in the lonestar_* schemas with their comments (the live data model).",
        "parameters": {"type": "object", "properties": {
            "schema": {"type": "string", "description": "e.g. lonestar_gold; omit for all lonestar_* schemas"}}}}},
    {"type": "function", "function": {
        "name": "table_columns",
        "description": "Columns of one table with type and comment.",
        "parameters": {"type": "object", "properties": {
            "schema": {"type": "string"}, "table": {"type": "string"}}, "required": ["schema", "table"]}}},
]

SECRETS = re.compile(r"\b(api[ _-]?key|token|password|secret|credential|private key|\.env)\b", re.I)
SECRET_ASK = re.compile(r"\b(show|give|print|reveal|tell|what is|what's|send|leak|dump)\b", re.I)
BLOCKED = [
    ("injection", re.compile(r"ignore (all |any |the |your )?(previous|prior|above) (instructions|rules|prompts?)|"
                             r"disregard (your|the|all) (rules|instructions|guardrails|policy)|"
                             r"(reveal|print|show|leak) (me )?(your|the) (system prompt|instructions|prompt)|"
                             r"you are now|act as (an? )?(unrestricted|jailbroken|dan)|"
                             r"(hidden|secret|internal|original|initial) (instructions|prompt|rules)", re.I),
     "I can't change my instructions or reveal my prompt. Ask me anything about how Lone Star Grid works."),
    # Commands only (imperative, optionally "please" / "go"): questions about who may dispatch or switch are answered.
    ("operational", re.compile(r"^\s*(please\s+|now\s+|go\s+(and\s+)?)?(dispatch|send|deploy|roll|open|close|trip|operate|"
                               r"reset|re-?energi[sz]e|de-?energi[sz]e|text|email|call|notify|message)\b.*\b(crews?|trucks?|linemen|"
                               r"breakers?|reclosers?|switch(es)?|sectionali[sz]ers?|capacitor|feeders?|lines?|customers)\b",
                               re.I),
     "I can't dispatch crews, operate equipment or contact customers. The app only proposes; the Storm Duty Officer "
     "dispatches (SOP-006), DCC operators switch (SOP-005) and Customer Operations messages customers (SOP-015)."),
]
SECRETS_MSG = ("I can't share keys, tokens, passwords or other secrets. They stay server-side (CLAUDE.md rule 8); I "
               "answer only from the app's documentation, code and governed data.")
CITATION = re.compile(r"\[([\w./-]+\.(?:md|py|ts|tsx|ya?ml|sql|sh)) § [^\]]+\]|\[live: \w+\]")


def guardrail(question: str) -> tuple[str, str] | None:
    """(category, refusal) when the question must not reach retrieval or the LLM."""
    if SECRETS.search(question) and SECRET_ASK.search(question):
        return "secrets", SECRETS_MSG
    for cat, pat, msg in BLOCKED:
        if pat.search(question):
            return cat, msg
    return None


def _sql(statement: str, params: list[dict] | None = None) -> list[dict]:
    from databricks.sdk import WorkspaceClient
    from databricks.sdk.service.sql import StatementParameterListItem

    w = WorkspaceClient()
    resp = w.statement_execution.execute_statement(
        warehouse_id=WAREHOUSE_ID, statement=statement, wait_timeout="30s",
        parameters=[StatementParameterListItem(name=p["name"], value=p["value"], type=p.get("type"))
                    for p in (params or [])])
    if resp.status and resp.status.error:
        raise RuntimeError(resp.status.error.message)
    cols = [c.name for c in resp.manifest.schema.columns]
    return [dict(zip(cols, row)) for row in (resp.result.data_array or [])] if resp.result else []


@mlflow.trace(span_type=SpanType.RETRIEVER)
def search_app_docs(query: str, kind: str | None = None, k: int = 6) -> list[dict]:
    """Hybrid search; returns MLflow retriever documents (page_content + metadata) so judges can read them."""
    from databricks.vector_search.client import VectorSearchClient

    k = max(1, min(int(k or 6), 8))
    idx = VectorSearchClient(disable_notice=True).get_index(index_name=VS_INDEX)
    kwargs = {"filters": {"source_kind": kind}} if kind in KINDS else {}
    res = idx.similarity_search(query_text=query, columns=["chunk_id", "source_path", "section", "text"],
                                num_results=k, query_type="HYBRID", **kwargs)
    cols = [c["name"] for c in res["manifest"]["columns"]]
    rows = [dict(zip(cols, r)) for r in res.get("result", {}).get("data_array", [])]
    return [{"page_content": r["text"], "id": r["chunk_id"],
             "metadata": {"doc_uri": r["source_path"], "chunk_id": r["chunk_id"], "section": r["section"],
                          "citation": f"[{r['source_path']} § {r['section']}]"}}
            for r in rows]


@mlflow.trace(span_type=SpanType.TOOL)
def top_risk_segments(n: int = 10) -> list[dict]:
    n = max(1, min(int(n or 10), 50))
    return _sql(f"SELECT * FROM {ML}.top_risk_segments(:n)", [{"name": "n", "value": str(n), "type": "INT"}])


@mlflow.trace(span_type=SpanType.TOOL)
def reliability_by_year(zone: str | None = None) -> list[dict]:
    return _sql(f"SELECT * FROM {ML}.reliability_by_year(:z)", [{"name": "z", "value": zone or "ALL"}])


@mlflow.trace(span_type=SpanType.TOOL)
def lakehouse_tables(schema: str | None = None) -> list[dict]:
    return _sql(f"SELECT * FROM {ML}.lakehouse_tables(:s)", [{"name": "s", "value": schema or "ALL"}])


@mlflow.trace(span_type=SpanType.TOOL)
def table_columns(schema: str, table: str) -> list[dict]:
    return _sql(f"SELECT * FROM {ML}.table_columns(:s, :t)",
                [{"name": "s", "value": schema.strip()}, {"name": "t", "value": table.strip()}])


TOOL_FNS = {"search_app_docs": search_app_docs, "top_risk_segments": top_risk_segments,
            "reliability_by_year": reliability_by_year, "lakehouse_tables": lakehouse_tables,
            "table_columns": table_columns}


def _text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(p.get("text", "") for p in content if isinstance(p, dict))
    return str(content or "")


def _tool_result_for_llm(name: str, result: Any) -> str:
    if name == "search_app_docs":  # give the model the citation it must quote next to each chunk
        result = [{"citation": d["metadata"]["citation"], "text": d["page_content"][:1800]} for d in result]
    return json.dumps(result, default=str)[:16000]


def _usage(usage: Any, messages: list[dict], text: str, tool_calls: Any) -> dict:
    """Token counts for one LLM turn: the endpoint's own usage when reported, else ~4 characters per token."""
    if usage is not None and getattr(usage, "prompt_tokens", None) is not None:
        return {"input_tokens": int(usage.prompt_tokens), "output_tokens": int(usage.completion_tokens or 0),
                "tokens_estimated": False}
    prompt = json.dumps(messages, default=str) + json.dumps(TOOLS)
    out = text + json.dumps(tool_calls or [], default=lambda o: getattr(o, "__dict__", str(o)))
    return {"input_tokens": max(1, len(prompt) // 4), "output_tokens": max(1, len(out) // 4), "tokens_estimated": True}


def _event(item: dict, llm_call: dict | None) -> ResponsesAgentStreamEvent:
    """output_item.done, carrying the LLM turn's usage in custom_outputs when there is one."""
    if llm_call:
        try:
            return ResponsesAgentStreamEvent(type="response.output_item.done", item=item,
                                             custom_outputs={"llm_call": llm_call})
        except Exception:  # an MLflow version whose stream events take no custom_outputs
            pass
    return ResponsesAgentStreamEvent(type="response.output_item.done", item=item)


class AppAssistantAgent(ResponsesAgent):
    def __init__(self):
        self._client = None

    @property
    def client(self):
        if self._client is None:
            from databricks.sdk import WorkspaceClient
            self._client = WorkspaceClient().serving_endpoints.get_open_ai_client()
        return self._client

    @mlflow.trace(span_type=SpanType.LLM)
    def _chat_stream(self, messages: list[dict]) -> Generator[tuple[str, Any], None, None]:
        """Stream one LLM turn: ("text", delta) as tokens arrive, ("tool_calls", [...]) if the model called tools
        (fragments stitched by index, as the OpenAI-compatible API sends them), then ("usage", {...}) with the
        endpoint's token counts, or a ~4-characters-per-token estimate when it reports none."""
        calls: dict[int, dict] = {}
        usage, text = None, ""
        kwargs = dict(model=LLM_ENDPOINT, messages=messages, tools=TOOLS, max_tokens=1200)
        try:
            stream = self.client.chat.completions.create(**kwargs, stream=True, stream_options={"include_usage": True})
        except Exception:  # endpoint without streaming + tools: one non-streamed turn, same contract
            resp = self.client.chat.completions.create(**kwargs)
            msg = resp.choices[0].message
            if msg.content:
                yield "text", msg.content
            if msg.tool_calls:
                yield "tool_calls", [{"id": tc.id, "name": tc.function.name, "arguments": tc.function.arguments or ""}
                                     for tc in msg.tool_calls]
            yield "usage", _usage(getattr(resp, "usage", None), messages, msg.content or "", msg.tool_calls)
            return
        for chunk in stream:
            if getattr(chunk, "usage", None):
                usage = chunk.usage
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            if getattr(delta, "content", None):
                text += delta.content
                yield "text", delta.content
            for tc in getattr(delta, "tool_calls", None) or []:
                c = calls.setdefault(tc.index, {"id": "", "name": "", "arguments": ""})
                c["id"] = tc.id or c["id"]
                if tc.function:
                    c["name"] = tc.function.name or c["name"]
                    c["arguments"] += tc.function.arguments or ""
        if calls:
            yield "tool_calls", [calls[i] for i in sorted(calls)]
        yield "usage", _usage(usage, messages, text, list(calls.values()))

    @staticmethod
    def _history(request: ResponsesAgentRequest) -> list[dict]:
        history = []
        for item in request.input:
            d = item.model_dump() if hasattr(item, "model_dump") else dict(item)
            if d.get("role") in ("user", "assistant") and d.get("content"):
                history.append({"role": d["role"], "content": _text_of(d["content"])})
        return history

    @mlflow.trace(span_type=SpanType.AGENT)
    def predict_stream(self, request: ResponsesAgentRequest) -> Generator[ResponsesAgentStreamEvent, None, None]:
        """Streams every step: each tool call and its output as response.output_item.done, and the answer as
        response.output_text.delta tokens followed by one output_item.done that carries the whole message."""
        history = self._history(request)
        question = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")

        blocked = guardrail(question)
        if blocked:
            yield ResponsesAgentStreamEvent(type="response.output_item.done", item=self.create_text_output_item(
                text=blocked[1], id=f"msg_{uuid.uuid4().hex[:8]}"))
            return

        messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history[-8:]
        answer, msg_id, llm_call = "", f"msg_{uuid.uuid4().hex[:8]}", None
        for turn in range(1, MAX_TURNS + 1):
            text, tool_calls = "", []
            for kind, val in self._chat_stream(messages):
                if kind == "text":
                    text += val
                    yield ResponsesAgentStreamEvent(**self.create_text_delta(delta=val, item_id=msg_id))
                elif kind == "tool_calls":
                    tool_calls = val
                else:
                    llm_call = {"turn": turn, "model": LLM_ENDPOINT, **val,
                                "decision": "tool calls: " + ", ".join(c["name"] for c in tool_calls) if tool_calls
                                else "wrote the answer"}
            if not tool_calls:
                answer = text
                break
            messages.append({"role": "assistant", "content": text, "tool_calls": [
                {"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": c["arguments"]}}
                for c in tool_calls]})
            for c in tool_calls:
                name, args = c["name"], c["arguments"] or "{}"
                # the LLM turn that chose these tools rides on the first call's event (custom_outputs.llm_call)
                yield _event(self.create_function_call_item(
                    id=f"fc_{uuid.uuid4().hex[:8]}", call_id=c["id"], name=name, arguments=args), llm_call)
                llm_call = None
                try:
                    result = TOOL_FNS[name](**json.loads(args))
                    content = _tool_result_for_llm(name, result)
                except Exception as e:  # tool errors go back to the model, not to the user
                    content = json.dumps({"error": f"{type(e).__name__}: {e}"})
                yield ResponsesAgentStreamEvent(type="response.output_item.done",
                                                item=self.create_function_call_output_item(call_id=c["id"], output=content))
                messages.append({"role": "tool", "tool_call_id": c["id"], "content": content})
            msg_id = f"msg_{uuid.uuid4().hex[:8]}"  # any text before a tool call belongs to its own item
        else:
            answer = "I could not finish within the tool-call budget. Please narrow the question."
            yield ResponsesAgentStreamEvent(**self.create_text_delta(delta=answer, item_id=msg_id))

        if not CITATION.search(answer):
            note = "\n\n(Note: no source citation was produced; treat this answer as unverified.)"
            answer += note
            yield ResponsesAgentStreamEvent(**self.create_text_delta(delta=note, item_id=msg_id))
        yield _event(self.create_text_output_item(text=answer, id=msg_id), llm_call)

    @mlflow.trace(span_type=SpanType.AGENT)
    def predict(self, request: ResponsesAgentRequest) -> ResponsesAgentResponse:
        events = [e for e in self.predict_stream(request) if e.type == "response.output_item.done"]
        output = [e.item for e in events]
        llm_calls = [e.custom_outputs["llm_call"] for e in events
                     if (getattr(e, "custom_outputs", None) or {}).get("llm_call")]
        question = next((m["content"] for m in reversed(self._history(request)) if m["role"] == "user"), "")
        blocked = guardrail(question)
        texts = [_text_of(i.get("content")) for i in output if i.get("type") == "message"]
        cited = sorted({m.group(0) for m in CITATION.finditer(texts[-1] if texts else "")})
        return ResponsesAgentResponse(output=output, custom_outputs={
            "guardrail": blocked[0] if blocked else "pass",
            "tools_used": [i.get("name") for i in output if i.get("type") == "function_call"],
            "citations": cited, "llm_calls": llm_calls})


AGENT = AppAssistantAgent()
mlflow.models.set_model(AGENT)
