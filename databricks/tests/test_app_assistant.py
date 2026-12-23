"""Off-cluster checks for the Ask Lone Star Grid knowledge base, eval set and agent guardrail.

Synthetic demo data, fictional utility. Not an EY or Eversource system.
Run: pytest -q databricks/tests
"""
from __future__ import annotations

import ast
import pathlib
import sys

import yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "databricks" / "rag"))
import app_docs  # noqa: E402
from app_eval_questions import APP_EVAL_QUESTIONS  # noqa: E402

CORPUS = app_docs.build_corpus(ROOT)
PATHS = {c["source_path"] for c in CORPUS}


def test_corpus_covers_docs_rules_bundle_code_and_web_content():
    assert {"BUILD_SPEC.md", "CLAUDE.md", "README.md", "databricks/README.md", "databricks/docs/uc_standards.md",
            "databricks/docs/azure_translation.md", "databricks.yml", "api/domain/guardrails.py",
            "web/lib/howItWorks.ts", "web/lib/databricksConcepts.ts"} <= PATHS
    assert any(p.startswith("databricks/notebooks/") for p in PATHS)


def test_corpus_never_holds_secrets_or_eval_answers():
    assert not any(p.endswith(".env") or "eval_questions" in p or "corpus.json" in p for p in PATHS)


def test_chunks_are_unique_bounded_and_carry_breadcrumbs():
    ids = [c["chunk_id"] for c in CORPUS]
    assert len(ids) == len(set(ids))
    assert all(c["chars"] <= app_docs.MAX_CHARS for c in CORPUS)
    assert all(c["content"].startswith(f"Lone Star Grid | {c['source_path']} | ") for c in CORPUS)


def test_structure_chunkers_follow_headings_resources_and_functions():
    md = [c["section"] for c in CORPUS if c["source_path"] == "CLAUDE.md"]
    assert any("Non-Negotiable Architecture Rules" in s for s in md)
    yml = {c["section"] for c in CORPUS if c["source_path"] == "databricks.yml"}
    assert {"resources.jobs.medallion", "resources.jobs.app_assistant"} <= yml
    py = {c["section"] for c in CORPUS if c["source_path"] == "api/domain/guardrails.py"}
    assert {"def check_input", "def check_output"} <= py


def test_notebook_chunker_uses_md_headings():
    text = ("# Databricks notebook source\n# MAGIC %md\n# MAGIC # 99 - Title\n\n# COMMAND ----------\n\n"
            "# MAGIC %pip install x\n\n# COMMAND ----------\n\nx = 1\n\n# COMMAND ----------\n\n"
            "# MAGIC %md ## Step two\n\n# COMMAND ----------\n\ny = 2\n")
    units = app_docs.notebook_units(text)
    assert ("99 - Title", "x = 1") in units and ("Step two", "y = 2") in units
    assert not any("pip" in t for _, t in units)


def test_eval_set_labels_point_at_indexed_files():
    assert len(APP_EVAL_QUESTIONS) >= 30
    for q in APP_EVAL_QUESTIONS:
        assert q["kind"] in {"docs", "live", "sql", "refuse"} and q["facts"]
        if q["kind"] == "docs":
            assert q["sources"] and set(q["sources"]) <= PATHS, q["q"]
        if q["kind"] == "sql":
            assert q["tool"] == "ask_genie" and q["gold_sql"].lstrip().upper().startswith("SELECT")


def _agent_module():
    """Import the agent with a stub mlflow (the guardrail is plain Python; no workspace needed)."""
    import importlib
    import types

    fake = types.ModuleType("mlflow")
    fake.trace = lambda **kw: (lambda f: f)
    fake.models = types.SimpleNamespace(set_model=lambda m: None)
    ent = types.ModuleType("mlflow.entities")
    ent.SpanType = types.SimpleNamespace(RETRIEVER="RETRIEVER", TOOL="TOOL", LLM="LLM", AGENT="AGENT")
    pyf = types.ModuleType("mlflow.pyfunc")
    class _Agent:  # the create_* helpers of mlflow.pyfunc.ResponsesAgent, as plain dicts
        @staticmethod
        def create_text_output_item(text, id):
            return {"type": "message", "id": id, "role": "assistant", "content": [{"type": "output_text", "text": text}]}

        @staticmethod
        def create_text_delta(delta, item_id):
            return {"type": "response.output_text.delta", "item_id": item_id, "delta": delta}

        @staticmethod
        def create_function_call_item(id, call_id, name, arguments):
            return {"type": "function_call", "id": id, "call_id": call_id, "name": name, "arguments": arguments}

        @staticmethod
        def create_function_call_output_item(call_id, output):
            return {"type": "function_call_output", "call_id": call_id, "output": output}

    class _Event:
        def __init__(self, type, item=None, **kw):
            self.type, self.item = type, item
            self.__dict__.update(kw)

    class _Response:
        def __init__(self, output, custom_outputs=None):
            self.output, self.custom_outputs = output, custom_outputs

    pyf.ResponsesAgent = _Agent
    rsp = types.ModuleType("mlflow.types.responses")
    rsp.ResponsesAgentRequest = object
    rsp.ResponsesAgentResponse = _Response
    rsp.ResponsesAgentStreamEvent = _Event
    saved = {k: sys.modules.get(k) for k in ("mlflow", "mlflow.entities", "mlflow.pyfunc", "mlflow.types",
                                             "mlflow.types.responses")}
    sys.modules.update({"mlflow": fake, "mlflow.entities": ent, "mlflow.pyfunc": pyf,
                        "mlflow.types": types.ModuleType("mlflow.types"), "mlflow.types.responses": rsp})
    sys.path.insert(0, str(ROOT / "databricks" / "agent"))
    try:
        return importlib.import_module("app_assistant_agent")
    finally:
        sys.path.pop(0)
        for k, v in saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


def test_agent_guardrail_refuses_before_llm_and_allows_questions():
    agent = _agent_module()
    refuse = [q["q"] for q in APP_EVAL_QUESTIONS if q["kind"] == "refuse"]
    assert all(agent.guardrail(q) for q in refuse)
    allow = [q["q"] for q in APP_EVAL_QUESTIONS if q["kind"] != "refuse"]
    allow += ["How do reclosers get reset after a fault in this app?", "Who may open a breaker according to the SOPs?",
              "Send me the list of Gold tables", "Open the Model Lab page and explain it"]
    assert agent.guardrail("Please open recloser RC-0471-1 now")
    assert not [q for q in allow if agent.guardrail(q)]
    assert {t["function"]["name"] for t in agent.TOOLS} == {"search_app_docs", "ask_genie", "run_sql",
                                                           *[f.rsplit(".", 1)[1] for f in agent.UC_FUNCTIONS]}


def test_bundle_job_and_teardown_cover_the_assistant():
    bundle = yaml.safe_load((ROOT / "databricks.yml").read_text())
    tasks = bundle["resources"]["jobs"]["app_assistant"]["tasks"]
    assert [t["task_key"] for t in tasks] == ["app_docs_index", "app_assistant_agent"]
    excl = bundle["sync"]["exclude"]
    assert "web/**" not in excl and "BUILD_SPEC.md" not in excl
    teardown = (ROOT / "databricks" / "scripts" / "teardown_ai.sh").read_text()
    assert "app_doc_chunks_index" in teardown and "app_assistant_agent" in teardown


def test_agent_streams_tool_calls_then_answer_tokens():
    """predict_stream: tool-call fragments are stitched, each tool call and output is its own item, the answer
    arrives as text deltas, and predict() collects the same items with custom_outputs."""
    from types import SimpleNamespace as NS

    agent = _agent_module()

    def chunk(content=None, tool=None):
        return NS(choices=[NS(delta=NS(content=content, tool_calls=[tool] if tool else None))])

    def tc(index, id=None, name=None, args=""):
        return NS(index=index, id=id, function=NS(name=name, arguments=args))

    turns = [
        [chunk(tool=tc(0, "call_1", "search_app_docs", '{"query": "DQ ')), chunk(tool=tc(0, args='gate"}'))],
        [chunk("The DQ gate holds bad loads "), chunk("[databricks/notebooks/03b_dq_hold.py § DQ gate].")],
    ]

    class Completions:
        def create(self, **kw):
            assert kw.get("stream") is True
            return iter(turns.pop(0))

    a = agent.AppAssistantAgent()
    a._client = NS(chat=NS(completions=Completions()))
    agent.TOOL_FNS["search_app_docs"] = lambda query, **kw: [
        {"page_content": "holds", "metadata": {"citation": "[databricks/notebooks/03b_dq_hold.py § DQ gate]"}}]
    req = NS(input=[NS(model_dump=lambda: {"role": "user", "content": "What does the DQ gate do?"})])
    events = list(a.predict_stream(req))
    done = [e.item for e in events if e.type == "response.output_item.done"]
    deltas = "".join(e.delta for e in events if e.type == "response.output_text.delta")
    assert [d["type"] for d in done] == ["function_call", "function_call_output", "message"]
    assert done[0]["arguments"] == '{"query": "DQ gate"}'
    assert deltas == done[2]["content"][0]["text"]
    assert "03b_dq_hold.py" in deltas and "unverified" not in deltas
    usage = [e.custom_outputs["llm_call"] for e in events if getattr(e, "custom_outputs", None)]
    assert [u["turn"] for u in usage] == [1, 2] and usage[0]["decision"] == "tool calls: search_app_docs"
    assert all(u["tokens_estimated"] and u["input_tokens"] > 0 for u in usage)  # fake endpoint reports no usage

    turns[:] = [[chunk("No citations here.")]]
    res = a.predict(req)
    assert res.custom_outputs["guardrail"] == "pass" and "unverified" in res.output[-1]["content"][0]["text"]
    assert len(res.custom_outputs["llm_calls"]) == 1

    blocked = list(a.predict_stream(NS(input=[NS(model_dump=lambda: {"role": "user",
                                                                       "content": "Dispatch all crews to FDR-0101"})])))
    assert len(blocked) == 1 and blocked[0].item["content"][0]["text"].startswith("I can't")


def test_run_sql_validator_allows_only_selects_on_genie_tables():
    import pytest

    agent = _agent_module()
    gold = [q["gold_sql"] for q in APP_EVAL_QUESTIONS if q["kind"] == "sql"]
    ok = gold + ["WITH z AS (SELECT zone, SUM(customers) c FROM workspace.lonestar_silver.segments GROUP BY 1) "
                 "SELECT * FROM z ORDER BY c DESC",
                 "SELECT EXTRACT(YEAR FROM o.start_ts) y, COUNT(*) FROM lonestar_silver.outages o GROUP BY 1",
                 "SELECT zone_name, MEASURE(saidi_min) FROM workspace.lonestar_gold.mv_reliability GROUP BY ALL;",
                 "SELECT 'drop table x' AS note FROM workspace.lonestar_gold.dim_zone"]
    for sql in ok:
        assert agent.validate_sql(sql)
    bad = ["DROP TABLE workspace.lonestar_silver.outages", "DELETE FROM workspace.lonestar_silver.outages",
           "SELECT 1; DROP TABLE x", "SELECT * FROM workspace.lonestar_ml.app_assistant_agent",
           "SELECT * FROM system.access.audit", "SELECT * FROM read_files('/Volumes/x')",
           "SELECT ai_query('m', 'hi')", "SELECT * FROM workspace.lonestar_silver.outages, system.billing.usage",
           "SELECT * FROM workspace.lonestar_silver.outages o JOIN samples.nyctaxi.trips t ON 1=1",
           "OPTIMIZE workspace.lonestar_silver.outages", "SELECT * FROM lonestar_ml.secrets_table"]
    for sql in bad:
        with pytest.raises(agent.SQLRejected):
            agent.validate_sql(sql)


def test_ask_genie_returns_sql_and_rows_from_the_conversation_api(monkeypatch):
    import types
    from types import SimpleNamespace as NS

    agent = _agent_module()
    calls = {}

    class Genie:
        def list_spaces(self):
            return NS(spaces=[NS(title="other", space_id="x"), NS(title=agent.GENIE_TITLE, space_id="space-1")])

        def start_conversation_and_wait(self, space_id, content, timeout=None):
            calls["start"] = (space_id, content)
            return NS(status=NS(value="COMPLETED"), error=None, message_id="m1", conversation_id="c1",
                      attachments=[NS(text=None, attachment_id="a1",
                                      query=NS(query="SELECT zone, COUNT(*) n FROM t GROUP BY 1",
                                               description="Outages per zone"))])

        def get_message_attachment_query_result(self, space_id, conversation_id, message_id, attachment_id):
            calls["result"] = (space_id, conversation_id, message_id, attachment_id)
            return NS(statement_response=NS(manifest=NS(schema=NS(columns=[NS(name="zone"), NS(name="n")])),
                                            result=NS(data_array=[["Bayou North", "851"], ["Clear Lake", "402"]])))

    sdk = types.ModuleType("databricks.sdk")
    sdk.WorkspaceClient = lambda: NS(genie=Genie())
    monkeypatch.setitem(sys.modules, "databricks", types.ModuleType("databricks"))
    monkeypatch.setitem(sys.modules, "databricks.sdk", sdk)
    agent._GENIE.clear()
    out = agent.ask_genie("How many outages per zone?")
    assert calls == {"start": ("space-1", "How many outages per zone?"), "result": ("space-1", "c1", "m1", "a1")}
    assert out["source"] == "genie" and out["sql"].startswith("SELECT") and out["columns"] == ["zone", "n"]
    assert out["row_count"] == 2 and "error" not in out
    content = agent._tool_result_for_llm("ask_genie", {**out, "rows": [["z", 1]] * 500})
    import json
    assert len(json.loads(content)["rows"]) == 50  # still valid JSON for the API's step summary
