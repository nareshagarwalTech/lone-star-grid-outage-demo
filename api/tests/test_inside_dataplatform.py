"""Inside the System, "Data platform": the page's claims hold for the real code, and its small labs change nothing."""
import json
import re
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from domain import db, hub
from inside import dataplatform as dp

ROOT = Path(__file__).parents[2]
WEB = ROOT / "web" / "components" / "inside"
read = lambda path: (ROOT / path).read_text(encoding="utf-8")  # noqa: E731


def pairs() -> list[dict]:
    """The comparison list of the page, read from its source."""
    rows = [x for x in read("web/lib/insidePlatform.ts").splitlines() if x.startswith("  { step: ")]
    return [{k: a or b for k, a, b in re.findall(r"""(\w+): (?:"([^"]*)"|'([^']*)')""", x)} for x in rows]


def test_every_databricks_claim_is_in_the_code_and_agrees_with_the_list_of_concepts():
    said = dict(re.findall(r'\{ id: "(\w+)", cat: "\w+", name: .*?status: "(\w+)"', read("web/lib/databricksConcepts.ts")))
    may = {"built": {"ran"}, "planned": {"code"}, "ondemand": {"ran", "off"}}
    rows = pairs()
    assert len(rows) > 20
    for p in rows:
        assert p["code"] in read(p["file"]), p["idea"]
        assert p["state"] in may[said[p["concept"]]], p["idea"]
    job = yaml.safe_load(read("databricks.yml"))["resources"]["jobs"]["incremental_ingest"]
    assert job["trigger"]["pause_status"] == "PAUSED"


def test_replayed_code_is_the_notebooks_code(seeded):
    squeeze = lambda s: re.sub(r"\s+", " ", s)  # noqa: E731
    governance, stream = squeeze(read("databricks/notebooks/05_governance.py")), read("databricks/notebooks/28_streaming_watermarks.py")
    assert dp.MASK in governance and dp.ROW_FILTER in governance
    assert '"30 minutes"' in stream and '"15 minutes"' in stream
    assert "range(0, 60, 4)" in stream and "range(0, 60, 5)" in stream and "range(0, 12, 3)" in stream
    known = {r["zone"] for r in db.query_rows("SELECT DISTINCT zone FROM silver.silver_segments")}
    assert {a[1] for a in dp.ACCOUNTS} <= known


def test_fact_tables_are_the_ones_the_code_reads():
    gold = read("api/domain/hub.py").split("class HistoryMatrices", 1)[1]
    used = set(re.findall(r"silver\.(silver_\w+)", gold)) - {"silver_quarantine", "silver_rule_metrics"}
    assert used == set(dp.FACT_TABLES)


def test_every_raw_row_is_clean_or_set_aside(seeded):
    rows = dp.reconciled()
    assert all(r["unexplained"] == 0 for r in rows)
    assert sum(r["held"] for r in rows) == db.scalar("SELECT COUNT(*) FROM silver.silver_quarantine")


def test_loading_twice_ends_as_the_page_says(seeded):
    grid = dp.reload()["grid"]
    wrong = {k for k, v in grid.items() if v["extra"] or v["lost"] or v["old"]}
    assert wrong == {"append|same", "append|renamed", "append|corrected", "append|next", "exact|corrected", "replace|next",
                     "files|renamed", "files|corrected", "files|next", "first|corrected"}


def test_a_longer_wait_drops_less_and_finishes_later():
    runs = [dp.stream(w) for w in (0, 30, 60, 90, 120)]
    assert all(r["counted"] + r["waiting"] + r["dropped"] == r["events"] == 33 for r in runs)
    assert [r["dropped"] for r in runs] == sorted((r["dropped"] for r in runs), reverse=True)
    assert [r["waiting"] for r in runs] == sorted(r["waiting"] for r in runs)
    assert [(e["at"], e["dropped"]) for e in runs[1]["files"][2]["events"]] == [("11:40", False), ("10:50", True)]


def test_late_records_arrived_after_the_day_they_are_used(seeded):
    d = dp.late("alpha")
    poles = [r for r in d["records"] if r["kind"] == "pole"]
    assert len(poles) == 11 and len(d["records"]) == 13
    assert all(r["happened"] < "2026-12-01" <= r["arrived"] for r in d["records"])
    shown = next(f for f in dp.arrivals() if f["table"] == "bronze_pole_inspections")
    assert shown["after"] + shown["at_midnight"] == len(poles)
    changed = next(r for r in poles if r["segment_id"] == "SEG-0060")
    assert changed["used"] < changed["known"] and changed["chance_used"] > changed["chance_known"]


def test_lineage_adds_up_and_unknown_lines_are_refused(seeded):
    for line in dp.lineage_lines():
        d = dp.lineage(line)
        assert d["number"] == len(d["clean"]) == len(d["raw"]) - len(d["held"])
    assert dp.lineage("SEG-9999") is None


@pytest.mark.parametrize(("groups", "rows", "hidden"), [([], 3, True), (["lonestar_pii_readers"], 3, False), (dp.GROUPS, 5, False)])
def test_who_sees_what(groups, rows, hidden):
    d = dp.seen_by(groups)
    assert len(d["rows"]) == rows and all(r["phone"].startswith("***") == hidden for r in d["rows"])


def test_the_labs_change_no_table_and_the_page_leaks_nothing(seeded):
    from main import app
    api, before = TestClient(app), hub.table_counts()
    body = ""
    for path in ("", "/reload", "/stream?wait=30", "/late?day=normal", "/lines", "/lineage?segment=SEG-0702", "/seen?pii=true&zones=true"):
        r = api.get(f"/api/inside/platform{path}")
        assert r.status_code == 200, path
        body += r.text
    assert api.get("/api/inside/platform/lineage?segment=SEG-9999").status_code == 404
    assert api.get("/api/inside/platform/stream?wait=999").status_code == 422
    assert hub.table_counts() == before
    assert not re.search(r"sk-ant|/home/|/opt/|/tmp/|cloud\.databricks\.com", body)


def test_saved_results_fit_the_data(seeded):
    s = json.loads(Path(dp.__file__).with_name("dataplatform_experiments.json").read_text())
    assert dp.overview()["saved_fits"] and s["raw_rows"] == 976769
    cases = {c["id"] for c in s["columns"]} - {"as_agreed"}
    assert all(f"  {c}: {{ change:" in read("web/lib/insidePlatform.ts") for c in cases)


def test_only_learning_mode_gets_the_spoken_notes():
    files = ["Platform.tsx", *(f"platform/{f}.tsx" for f in ("Loading", "Truth", "Governing", "shared"))]
    shown, spoken = "".join((WEB / f).read_text(encoding="utf-8") for f in files), (WEB / "platform/notes.tsx").read_text(encoding="utf-8")
    assert not re.search(r"interview|If they push|panel", shown + read("web/lib/insidePlatform.ts"), re.I)
    ids = re.findall(r'\{ id: "(\w+)", label:', (WEB / "Platform.tsx").read_text(encoding="utf-8"))
    assert ids == re.findall(r"^    (\w+): \{$", spoken, re.M)
    linked = set(re.findall(r'step\("(\w+)"\)', shown + spoken)) | {p["step"] for p in pairs()} | set(re.findall(r'", "(\w+)"\],$', shown, re.M))
    assert linked <= set(ids)
