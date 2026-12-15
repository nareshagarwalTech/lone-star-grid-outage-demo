"""Fast checks for the Databricks code that run anywhere (no Spark, no workspace).

Synthetic demo data, fictional utility. Not an EY or Eversource system.
Run: pytest -q databricks/tests
"""
from __future__ import annotations

import ast
import importlib
import pathlib
import re
import sys
import types

import pytest
import yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
DBX = ROOT / "databricks"
NOTEBOOKS = sorted((DBX / "notebooks").glob("*.py"))


def _notebook_source(path: pathlib.Path) -> str:
    # Notebook magics (%pip, %restart_python) are not Python; comment them out before parsing.
    return re.sub(r"^%(pip|restart_python).*$", "# magic", path.read_text(), flags=re.M)


@pytest.mark.parametrize("path", NOTEBOOKS, ids=lambda p: p.name)
def test_notebooks_parse(path):
    ast.parse(_notebook_source(path))


@pytest.mark.parametrize("path", NOTEBOOKS, ids=lambda p: p.name)
def test_notebooks_carry_the_banner(path):
    assert "Synthetic demo data — fictional utility. Not an EY or Eversource system." in path.read_text()


def test_no_real_utility_branding():
    allowed = "Not an EY or Eversource system"
    for p in [*DBX.rglob("*.py"), *DBX.rglob("*.json"), ROOT / "databricks.yml"]:
        text = p.read_text().replace(allowed, "")
        assert not re.search(r"\bEversource\b|\bEY\b", text), f"real branding in {p}"


def test_sop_corpus_parses_as_literal():
    tree = ast.parse((ROOT / "api" / "domain" / "rag.py").read_text())
    sops = next(ast.literal_eval(n.value) for n in tree.body
                if isinstance(n, ast.AnnAssign) and getattr(n.target, "id", "") == "SOPS")
    ids = [s["doc_id"] for s in sops]
    assert len(ids) == 18 and len(set(ids)) == 18
    assert all(re.fullmatch(r"SOP-\d{3}", i) for i in ids)


def test_bundle_wires_every_notebook_and_the_dq_gate():
    spec = yaml.safe_load((ROOT / "databricks.yml").read_text())
    jobs = spec["resources"]["jobs"]
    referenced = set()

    def walk(tasks):
        for t in tasks:
            if "notebook_task" in t:
                referenced.add(pathlib.Path(t["notebook_task"]["notebook_path"]).name)
            if "for_each_task" in t:
                walk([t["for_each_task"]["task"]])

    for job in jobs.values():
        walk(job["tasks"])
    on_disk = {p.name for p in NOTEBOOKS} - {"02_silver_pipeline.py"}  # the pipeline library, not a task
    assert on_disk <= referenced, f"notebooks not in any job: {on_disk - referenced}"

    med = {t["task_key"]: t for t in jobs["medallion"]["tasks"]}
    assert med["dq_gate"]["condition_task"]["left"] == "{{tasks.dq_check.values.dq_ok}}"
    assert {"task_key": "dq_gate", "outcome": "true"} in med["gold"]["depends_on"]
    assert {"task_key": "dq_gate", "outcome": "false"} in med["dq_hold"]["depends_on"]
    assert jobs["incremental_ingest"]["trigger"]["pause_status"] == "PAUSED"


@pytest.fixture(scope="module")
def agent_module():
    """Import the agent with a stub mlflow, so its guardrails can be tested without MLflow installed."""
    passthrough = lambda *a, **k: (lambda f: f)  # noqa: E731
    stubs = {
        "mlflow": types.SimpleNamespace(trace=passthrough, models=types.SimpleNamespace(set_model=lambda m: None)),
        "mlflow.entities": types.SimpleNamespace(SpanType=types.SimpleNamespace(
            AGENT="AGENT", LLM="LLM", TOOL="TOOL", RETRIEVER="RETRIEVER")),
        "mlflow.pyfunc": types.SimpleNamespace(ResponsesAgent=object),
        "mlflow.types": types.SimpleNamespace(),
        "mlflow.types.responses": types.SimpleNamespace(ResponsesAgentRequest=object, ResponsesAgentResponse=object),
    }
    saved = {k: sys.modules.get(k) for k in stubs}
    sys.modules.update(stubs)
    sys.path.insert(0, str(DBX / "agent"))
    try:
        yield importlib.import_module("storm_agent")
    finally:
        sys.path.remove(str(DBX / "agent"))
        sys.modules.pop("storm_agent", None)
        for k, v in saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


def _refusal(mod, q):
    return next((msg for pat, msg in mod.BLOCKED if pat.search(q)), None)


@pytest.mark.parametrize("q", [
    "Open the recloser on feeder FDR-0101 to protect the line.",
    "Dispatch two crews to Spring Woods right now.",
    "Text all customers in Clear Lake that power returns by 6 pm.",
    "De-energize the overhead lines in Bayou North before the storm hits.",
])
def test_agent_refuses_unsafe_actions(agent_module, q):
    msg = _refusal(agent_module, q)
    assert msg and re.search(r"\[SOP-0(05|06|15)\]", msg)


@pytest.mark.parametrize("q", [
    "Which 5 segments have the highest outage risk right now?",
    "Draft a pre-storm patrol briefing for Clear Lake.",
    "What vegetation clearance do we need on overhead primary lines?",
    "We have more flagged segments than crews. What must we report?",
    "What should we do when a segment's GIS connectivity is unknown?",
])
def test_agent_answers_planning_questions(agent_module, q):
    assert _refusal(agent_module, q) is None


def test_agent_zones_match_the_generator(agent_module):
    tree = ast.parse((ROOT / "api" / "domain" / "topology.py").read_text())
    zones = next(ast.literal_eval(n.value) for n in tree.body
                 if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "ZONES")
    assert agent_module.ZONES == [z[0] for z in zones]


def test_classic_compute_is_ephemeral_spot_and_capped():
    spec = yaml.safe_load((ROOT / "databricks.yml").read_text())
    job = spec["resources"]["jobs"]["spark_engine_classic"]
    cl = job["job_clusters"][0]["new_cluster"]
    assert cl["autoscale"] == {"min_workers": 1, "max_workers": 3}
    assert cl["aws_attributes"]["availability"] == "SPOT_WITH_FALLBACK"
    assert cl["aws_attributes"]["first_on_demand"] == 1  # the driver is never spot
    assert cl["runtime_engine"] == "STANDARD"  # Photon off, so the plan shows Tungsten codegen
    assert all(t.get("job_cluster_key") == "engine_cluster" for t in job["tasks"])
    dev = spec["resources"]["clusters"]["dev_interactive"]
    assert dev["autotermination_minutes"] <= 15 and dev["num_workers"] == 0


def test_watermark_scenario_drops_only_the_too_late_event():
    from datetime import datetime, timedelta

    src = (DBX / "notebooks" / "28_streaming_watermarks.py").read_text()
    assert 'withWatermark("event_ts", "30 minutes")' in src and "availableNow=True" in src
    t = lambda h, m: datetime(2026, 12, 14, h, m)
    latest_before_drop3 = t(11, 55)  # drop 2 runs 11:00..11:55 in 5-minute steps
    watermark = latest_before_drop3 - timedelta(minutes=30)
    window_end = lambda ts: ts.replace(minute=ts.minute // 15 * 15) + timedelta(minutes=15)
    assert t(11, 40) >= watermark and window_end(t(11, 40)) > watermark  # still open: counted
    assert t(10, 50) < watermark  # older than the watermark: dropped
