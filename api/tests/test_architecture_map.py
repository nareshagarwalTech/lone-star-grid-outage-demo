"""The AI architecture diagram (web/lib/aiArchitecture.ts) may only show things that exist in the code."""
import importlib
import re
import sys
from pathlib import Path

from domain import agent_evals, answer_cache, failures, features, live_quality, model, planner, planner_tools, rag, text_to_sql, traces

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "databricks/rag"))
HOOD = (ROOT / "web/lib/underHood.ts").read_text()
MAP = (ROOT / "web/lib/aiArchitecture.ts").read_text()


def _exists(ref: str) -> bool:
    path, _, symbol = ref.partition(":")
    file = ROOT / path
    return file.is_file() and (not symbol or bool(re.search(rf"^(?:def|class|async def) {symbol}\b|^{symbol}\s*[:=]", file.read_text(), re.M)))


def test_every_code_reference_exists():
    refs = set(re.findall(r'"((?:api|web|databricks)/[\w./-]+\.(?:py|json|tsx?)(?::\w+)?|render\.yaml)"', MAP))
    assert len(refs) > 60
    assert not [ref for ref in sorted(refs) if not _exists(ref)]


def test_under_the_hood_matches_the_code():
    refs = [r for group in re.findall(r"\bcode: \[(.*?)\]", HOOD, re.S) for r in re.findall(r'"([^"]+)"', group)]
    assert len(refs) > 40
    assert not [r for r in sorted(set(refs)) if not _exists(r)]
    pack = importlib.import_module("app_docs")
    assert f"{pack.MAX_CHARS:,} characters" in HOOD
    assert f"1 / ({rag.RRF_K} + rank)" in HOOD
    assert f"{planner.MAX_TURNS} decisions, {planner.MAX_TOOL_CALLS} tool calls, {planner.MAX_SECONDS // 60:.0f} minutes or ${planner.MAX_USD:.2f}" in HOOD
    assert f"{text_to_sql.TIMEOUT_S:.0f} seconds and {text_to_sql.ROW_CAP} rows" in HOOD
    assert f"{answer_cache.MAX_ENTRIES} answers for {answer_cache.ttl_s() / 3600:.0f} hours" in HOOD
    assert f"The newest {traces.KEEP} runs" in HOOD
    assert f"on the {len(rag.SOPS)} procedures" in HOOD
    assert f"{len(features.FEATURES)} facts about the line" in HOOD
    assert f"at most {model.MAX_PR_AUC_DROP}, and the Brier score may rise by at most {model.MAX_BRIER_RISE}" in HOOD


def test_planner_tools_are_the_real_ones():
    drawn = re.findall(r'planTool\(\d, "(\w+)"', MAP)
    assert sorted(drawn) == sorted(t.name for t in planner_tools.TOOLS)


def test_failure_links_point_at_real_scenarios():
    linked = set(re.findall(r"/failures\?id=([\w-]+)", MAP))
    assert linked and linked <= set(failures.BY_ID)


def test_numbers_on_the_diagram_match_the_code():
    assert f'["Turns", "{planner.MAX_TURNS}"], ["Tool calls", "{planner.MAX_TOOL_CALLS}"]' in MAP
    assert f'["Time", "{planner.MAX_SECONDS // 60:.0f} minutes"], ["Cost", "${planner.MAX_USD:.2f} a run' in MAP
    assert f"Up to {planner_tools.MAX_PLANS} tries a run" in MAP
    assert f"1 / ({rag.RRF_K} + word rank)" in MAP
    assert f"{len(rag.SOPS)} procedures" in MAP
    assert f"{len(text_to_sql.ALLOWED)} allowed tables" in MAP
    assert f"{text_to_sql.TIMEOUT_S:.0f} s, {text_to_sql.ROW_CAP} rows" in MAP
    assert f"{answer_cache.ttl_s() / 3600:.0f} hours, {answer_cache.MAX_ENTRIES} answers" in MAP
    assert f"{len(features.FEATURES)} features" in MAP
    assert f"{len(agent_evals.STAGES)} stages" in MAP
    assert f"newest {live_quality.KEEP}" in MAP and f"newest {traces.KEEP}" in MAP


def test_failure_totals_match_the_catalogue():
    outcomes = [s.outcome for s in failures.SCENARIOS]
    handled, flagged, missed = (outcomes.count(o) for o in ("handled", "flagged", "missed"))
    assert f"{handled} are handled, {flagged} are only flagged and {missed} are missed" in MAP
    assert f"{len(outcomes)} failures" in MAP


def test_drawer_topics_open_a_layer_that_exists():
    text = (ROOT / "web/lib/inside.ts").read_text()
    links = re.search(r"HOOD_LAYER[^{]*\{(.*?)\n\};", text, re.S).group(1)
    pairs = re.findall(r'"?([\w-]+)"?: "(\w+)"', links)
    assert len(pairs) > 10
    assert {t for t, _ in pairs} <= set(re.findall(r'\bid: "([\w-]+)"', HOOD))
    assert {layer for _, layer in pairs} <= set(re.findall(r'\{ id: "(\w+)", label:', text))
