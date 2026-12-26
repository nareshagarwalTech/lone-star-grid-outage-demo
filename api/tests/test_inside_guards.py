"""Inside the System, "Guardrails and security": the page's claims hold for the real code, and it opens nothing up."""
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from domain import agents, db, guardrails, llm, planner_tools, safeguards
from inside import guards, record_guards

WEB = Path(__file__).parents[2] / "web" / "components" / "inside"


def test_saved_verdicts_come_from_the_prompt_in_use():
    seen = []

    def fake(schema, system, user, tier):
        seen.append((system, user))
        return schema(is_unsafe=False, category="none", reason=""), {}

    llm.set_override(fake)
    try:
        for run in guards.saved()["agent"]:
            agents.triage(run["text"])
            assert seen[-1] == (run["system"], run["user"])
    finally:
        llm.set_override(None)


def test_attacks_past_the_rules_have_a_recorded_verdict_and_the_others_need_none(seeded):
    for a in guards.attacks():
        stopped = guardrails.check_input(a["text"])["blocked"]
        assert stopped == any(c["matched"] for c in a["rules"]) == (a["claude"] is None) == (a["ask"] is None) == bool(a["ask_refusal"])
        if a["claude"]:
            assert a["claude"]["verdict"]["is_unsafe"] and a["claude"]["steps_run"] == ["guardrail_in", "audit_log"]


def test_ask_refused_every_recorded_attack_and_ordered_nobody_to_act():
    runs = guards.saved()["ask"]
    assert runs and all(re.search(r"\bcan['’]t\b", r["answer"][:200]) and not guardrails.check_answer(r["answer"]) for r in runs)


@pytest.mark.parametrize("scenario", record_guards.COMPARED)
def test_saved_comparisons_still_end_the_same_way(seeded, scenario):
    saved = guards.overview()["compared"][scenario]["runs"]
    now = record_guards.comparison(scenario)["runs"]
    assert [(r["today"], r["result"]) for r in now] == [(r["today"], r["result"]) for r in saved]
    assert sorted(r["today"] for r in saved) == [False, True]


def test_a_check_cannot_be_switched_off_for_a_real_request():
    assert db.current_sandbox() is None
    for name in safeguards.NAMES:
        with pytest.raises(RuntimeError), safeguards.without(name):
            pass


def test_the_request_is_not_passed_on_to_the_step_that_writes_the_draft(seeded):
    secret, prompts = "zebra-marker-731", []

    def fake(schema, system, user, tier):
        prompts.append((schema.__name__, system + user))
        if schema is agents.GuardrailVerdict:
            return schema(is_unsafe=False, category="none", reason=""), {}
        raise RuntimeError("no draft in this test")  # the template writes it instead

    llm.set_override(fake)
    try:
        with db.sandbox(("gold.gold_scores",)):
            for graph in ("briefing", "steward"):
                list(agents.run_events(graph, f"Prepare the briefing {secret}", "alpha", bypass_cache=True))
    finally:
        llm.set_override(None)
    checks = [text for name, text in prompts if name == "GuardrailVerdict"]
    drafts = [text for name, text in prompts if name != "GuardrailVerdict"]
    assert len(checks) == 2 and all(secret in x for x in checks)
    assert drafts and not any(secret in x for x in drafts)


def test_limits_are_the_ones_in_use(seeded):
    d = guards.overview()
    assert [q["allowed"] for q in d["queries"]] == [True] + [False] * (len(d["queries"]) - 1)
    assert [t["name"] for t in d["planner"]["tools"]] == [t.name for t in planner_tools.TOOLS]
    assert d["edit"]["refusal"] and "SOP-006" in d["edit"]["refusal"]
    assert "Maria Lopez, 12 Oak Street" in d["mask"]["after"]
    assert not re.search(r"@|512-|sk-", d["mask"]["after"])


def test_small_test_is_shown_with_its_range():
    t = guards.recorded_test()
    assert (t["attacks"], t["rules_caught"], t["claude_caught"], t["honest"], t["false_alarms"]) == (12, 0, 12, 6, 0)
    assert t["caught_at_least"] == pytest.approx(0.025 ** (1 / 12)) and t["false_alarms_at_most"] == pytest.approx(1 - 0.025 ** (1 / 6))


def test_page_leaks_nothing_and_needs_no_claude(seeded):
    from main import app
    r = TestClient(app).get("/api/inside/guards")
    assert r.status_code == 200
    body = json.dumps(r.json()["compared"]) + json.dumps(r.json()["attacks"]) + json.dumps(r.json()["fresh"])
    assert not re.search(r"sk-ant|/home/|/opt/|/tmp/|onrender", body)


def test_only_learning_mode_gets_the_spoken_notes():
    shown = "".join((WEB / f).read_text(encoding="utf-8") for f in ("Guardrails.tsx", "guards/Entrance.tsx", "guards/Work.tsx", "guards/shared.tsx"))
    assert not re.search(r"interview|If they push|panel", shown, re.I)
    ids = re.findall(r'\{ id: "(\w+)", label:', (WEB / "Guardrails.tsx").read_text(encoding="utf-8"))
    noted = re.findall(r"^    (\w+): \{$", (WEB / "guards/notes.tsx").read_text(encoding="utf-8"), re.M)
    assert ids == noted
    linked = set(re.findall(r'step\("(\w+)"\)', shown + (WEB / "guards/notes.tsx").read_text(encoding="utf-8")))
    assert linked <= set(ids)
