"""Inside the System, the layer "Agent tools and memory": the page shows the planner's real tools, limits, runs and refusals."""
import json
import re
from pathlib import Path

import pytest

from domain import mcp_tools, planner, pricing
from domain.planner_tools import BY_NAME, Toolbox, ToolError
from inside import agent_experiments, agent_tools

WEB = Path(__file__).parents[2] / "web"
SAVED = agent_tools._saved()


def test_tools_and_limits_are_the_planners_own():
    d = agent_tools.overview()
    assert [t["definition"] for t in d["tools"]] == planner.TOOL_SCHEMAS
    assert [t["name"] for t in d["tools"] if t["over_mcp"]] == mcp_tools.READING
    assert d["limits"]["turns"] == planner.MAX_TURNS and d["limits"]["usd"] == planner.MAX_USD


def test_costs_worked_out_again_add_up_to_the_recorded_ones():
    d = agent_tools._recorded()
    for r in d["runs"]:
        if r["turns"]:
            by_hand = sum(t["usd"] for t in r["turns"])
            assert 0 <= r["usd"] - by_hand < 0.0005, r["id"]  # what is left is the check of the goal by the small model
            assert sum(t["usd_no_cache"] for t in r["turns"]) > by_hand


def test_saved_example_is_the_recorded_run():
    """The messages on the page hold the calls Claude made, in order, and an answer with the same id for each."""
    run = next(r for r in agent_tools._recorded()["runs"] if r["id"] == agent_experiments.EXAMPLE)
    messages = SAVED["example"]["messages"]
    asked = [b for m in messages if m["role"] == "assistant" for b in m["content"]]
    answered = [b["tool_use_id"] for m in messages[1:] if m["role"] == "user" for b in m["content"]]
    assert [b["id"] for b in asked] == answered == [c["id"] for t in run["turns"] for c in t["calls"]]
    assert len(messages) == 1 + 2 * len(run["turns"]) == SAVED["example"]["states"][-1]["messages"]
    assert SAVED["example"]["system"] == planner.SYSTEM and SAVED["replay"]["same"] == SAVED["replay"]["calls"]


def test_saved_refusals_are_what_the_tools_say_today(client):
    assert agent_experiments.refusals()["refusals"] == SAVED["refusals"]


def test_saved_limits_and_mcp_messages_are_current(client):
    assert SAVED["stuck"]["turns"] == planner.MAX_TURNS and SAVED["stuck"]["warned_after"] == planner.MAX_TURNS - 2
    listed = SAVED["mcp"]["exchanges"][0]["answer"]["result"]["tools"]
    assert listed == [t.model_dump(by_alias=True, exclude_none=True, mode="json") for t in mcp_tools.tools()]
    assert SAVED["mcp"]["exchanges"][2]["answer"]["result"]["isError"]


@pytest.mark.parametrize("tool,text", [("find_segments", '{"zones": ["Dallas"]}'), ("set_requirements", '{"crews": "twelve", "hospitals": true}'),
                                       ("build_plan", '{"teams": []}')])
def test_a_typed_call_gets_the_words_claude_would_get(client, tool, text):
    d = client.post("/api/inside/agent-tools/check", json={"tool": tool, "input": text}).json()
    with pytest.raises(ToolError) as e:
        Toolbox("alpha", "12 crews").call(tool, json.loads(text))
    assert d == {"accepted": False, "answer": str(e.value)}


def test_checking_a_call_runs_nothing(client, monkeypatch):
    monkeypatch.setattr(Toolbox, "call", lambda *a: pytest.fail("a tool ran"))
    post = lambda tool, text: client.post("/api/inside/agent-tools/check", json={"tool": tool, "input": text})  # noqa: E731
    assert post("find_segments", '{"why": "w", "limit": 3}').json()["accepted"]
    assert not post("find_segments", "{nope").json()["accepted"] and not post("find_segments", "[1]").json()["accepted"]
    assert post("dispatch_crews", "{}").status_code == 404 and post("find_segments", "x" * 1501).status_code == 422


def test_the_page_gets_no_path_or_key(client):
    text = client.get("/api/inside/agent-tools").text
    assert "sk-ant" not in text and "/home/" not in text and "/tmp/" not in text and "@gmail" not in text


def test_no_agent_reads_approved_plans():
    """The page says that approved plans are a record and not a memory."""
    code = "".join(p.read_text(encoding="utf-8") for p in Path(planner.__file__).parent.glob("*.py"))
    assert "INSERT INTO meta.storm_plans" in code and not re.search(r"(FROM|JOIN) meta\.storm_plans", code)


def test_page_names_every_step_of_the_graph():
    text = (WEB / "lib" / "insideAgentTools.ts").read_text(encoding="utf-8")
    block = re.search(r"PLANNER_STEPS[^{]*\{(.*?)\n\};", text, re.S).group(1)
    assert re.findall(r"^  (\w+):", block, re.M) == planner.NODES


def test_every_step_has_notes_and_every_link_leads_to_a_step():
    path = (WEB / "components/inside/AgentTools.tsx").read_text(encoding="utf-8")
    notes = (WEB / "components/inside/agent-tools/notes.tsx").read_text(encoding="utf-8")
    steps = re.findall(r'\{ id: "(\w+)", label:', path)
    assert re.findall(r"^    (\w+): \{$", notes, re.M) == steps
    assert set(re.findall(r'<Show step="(\w+)"', notes)) <= set(steps)
    assert pricing.PRICES[agent_tools._recorded()["model"]]["cache_read"]
