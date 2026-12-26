"""Inside the System, the layer "Cost, speed and scaling": limits and prices come from the code, and the saved numbers add up."""
import re
from pathlib import Path

import pytest
from anyio import from_thread, to_thread

from domain import access, llm, planner, pricing
from inside import cost

WEB = Path(__file__).parents[2] / "web"
SAVED = cost._read("cost_recorded.json")
MEASURED = cost._read("cost_experiments.json")


def test_limits_and_prices_are_the_ones_in_use(client, monkeypatch):
    monkeypatch.setenv("CLAUDE_DAILY_USD", "7")
    d = client.get("/api/inside/cost").json()
    assert d["limits"]["daily_usd"] == 7 and d["limits"]["asks"] == access.ASKS_PER_WINDOW
    assert d["limits"]["planner_run_usd"] == planner.MAX_USD and d["limits"]["planner_daily_usd"] == planner.daily_usd()
    assert d["limits"]["timeout_s"] == llm.TIMEOUT_S and d["limits"]["retries"] == llm.MAX_RETRIES
    assert {m["model"]: m["output"] for m in d["prices"]["models"]} == {m: pricing.PRICES[m]["output"] for m in cost.MODELS}


def test_recorded_costs_follow_from_the_recorded_tokens():
    """If a price changes, the recorded costs on the page are out of date."""
    for run in [*SAVED["questions"], SAVED["briefing"]]:
        for c in run["calls"]:
            assert c["usd"] == pytest.approx(pricing.cost(c["model"], c["input"], c["output"])["usd"], abs=1e-6)
        assert run["usd"] == pytest.approx(sum(c["usd"] for c in run["calls"]), abs=2e-6)


def test_recorded_times_fit_together():
    for q in SAVED["questions"]:
        assert 0 < q["first_word_s"] <= q["done_s"]
        assert sum(s["ms"] for s in q["steps"]) == pytest.approx(q["server_ms"], rel=0.05)
    assert [q["first_after_start"] for q in SAVED["questions"]] == [True] + [False] * (len(SAVED["questions"]) - 1)


def test_the_measured_story_still_holds():
    """The words on the page say this: loading the library early removes the wait, and more processor shortens it for a crowd."""
    f = MEASURED["first_question"]
    assert f["loaded_early"]["first"]["route_s"] < 2 < 10 < f["as_it_is"]["first"]["route_s"] < f["not_compiled"]["first"]["route_s"]
    assert abs(f["loaded_early"]["memory_after_mb"] - f["as_it_is"]["memory_after_mb"]) < 10
    live = SAVED["questions"][0]["steps"][1]["ms"] / 1000
    assert f["as_it_is"]["first"]["route_s"] < live < f["not_compiled"]["first"]["route_s"]
    at_20 = [next(r["first_word_s"] for r in c["runs"] if r["people"] == 20) for c in MEASURED["crowds"]]
    assert at_20 == sorted(at_20, reverse=True)
    assert all(r["answered"] == r["people"] for c in MEASURED["crowds"] for r in c["runs"])


def test_the_slow_import_is_still_inside_the_call():
    """The step "First question" explains this line. When it moves to the start, the step has to be rewritten."""
    assert re.search(r"^ +from langchain_anthropic import ChatAnthropic$", Path(llm.__file__).read_text(encoding="utf-8"), re.M)


def test_the_number_of_workers_is_the_frameworks_default():
    async def tokens() -> float:
        return to_thread.current_default_thread_limiter().total_tokens

    with from_thread.start_blocking_portal() as portal:
        assert portal.call(tokens) == cost.THREADS


def test_every_recorded_step_has_a_name_on_the_page():
    text = (WEB / "lib/insideCost.ts").read_text(encoding="utf-8")
    for run in [*SAVED["questions"], SAVED["briefing"]]:
        for s in run["steps"]:
            assert re.search(rf'"?{re.escape(s["id"])}"?: "', text), s["id"]


def test_links_between_steps_lead_somewhere():
    steps = set(re.findall(r'\{ id: "([\w-]+)", label:', (WEB / "components/inside/Cost.tsx").read_text(encoding="utf-8")))
    used = set()
    for f in (WEB / "components/inside/cost").glob("*.tsx"):
        used |= set(re.findall(r'(?:step="|layer=cost&step=)([\w-]+)', f.read_text(encoding="utf-8")))
    assert len(steps) == 13 and used <= steps
    noted = set(re.findall(r'^    "?([\w-]+)"?: \{$', (WEB / "components/inside/cost/notes.tsx").read_text(encoding="utf-8"), re.M))
    assert noted == steps
