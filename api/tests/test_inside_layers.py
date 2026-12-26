"""The Inside the System page as a whole: the order of the layers, the lists that point into them, and the practice notes."""
import re
from pathlib import Path

from inside import cost, ingestion, search

WEB = Path(__file__).resolve().parents[2] / "web"
INSIDE = (WEB / "lib/inside.ts").read_text()
STEPS = (WEB / "lib/insideSteps.ts").read_text()
PAGE = (WEB / "app/inside/page.tsx").read_text()
NOTES = (WEB / "components/inside/panelNotes.tsx").read_text()
LAYERS = re.findall(r'\{ id: "(\w+)", label: "[^"]+", what:.*?\},?$', INSIDE.split("export const GROUPS")[0], re.M)
STORY = re.search(r'const STORY = "([^"]+)"', (WEB / "lib/insideSearch.ts").read_text())[1]


def _paths() -> dict[str, list[tuple[str, str, str]]]:
    """The layers told as a path, each with the id, label and title of its steps, read from the components."""
    out = {}
    for file in (WEB / "components/inside").glob("*.tsx"):
        text = file.read_text()
        if layer := re.search(r'<Walk layer="(\w+)"', text):
            out[layer[1]] = re.findall(r'\{\s*id: "([\w-]+)",\s*label: "([^"]+)",\s*title: "([^"]+)"', text)
    return out


def test_the_groups_hold_every_layer_once_and_in_order():
    grouped = [x for g in re.findall(r"layers: \[([^\]]+)\]", INSIDE) for x in re.findall(r'"(\w+)"', g)]
    assert len(LAYERS) == 20 and grouped == LAYERS


def test_quick_search_knows_every_step():
    listed: dict[str, list] = {}
    for layer, *step in re.findall(r'\{ layer: "(\w+)", id: "([\w-]+)", label: "([^"]+)", title: "([^"]+)"', STEPS):
        listed.setdefault(layer, []).append(tuple(step))
    assert listed == _paths() and len(listed) == 10


def test_every_link_to_a_step_opens_one():
    steps = {layer: {s[0] for s in rows} for layer, rows in _paths().items()}
    hood = dict(re.findall(r'"?([\w-]+)"?: "([\w-]+)"', INSIDE.split("HOOD_STEP: Record<string, string> = {")[1].split("};")[0]))
    layer_of = dict(re.findall(r'"?([\w-]+)"?: "(\w+)"', INSIDE.split("HOOD_LAYER: Record<string, LayerId> = {")[1].split("};")[0]))
    assert hood and all(step in steps[layer_of[topic]] for topic, step in hood.items())
    files = [*(WEB / "components").rglob("*.tsx"), *(WEB / "components").rglob("*.ts"), *(WEB / "lib").glob("*.ts")]
    links = {m for f in files for m in re.findall(r"layer=(\w+)(?:&step=([\w-]+))?", f.read_text())}
    assert len(links) > 40
    assert not [x for x in links if x[0] not in LAYERS or (x[1] and x[1] not in steps.get(x[0], ()))]


def test_the_layers_without_steps_have_practice_notes():
    noted = re.findall(r"^  (\w+): \{\n    say:", NOTES, re.M)
    assert sorted(noted) == sorted(set(LAYERS) - set(_paths()))
    for layer, body in zip(noted, re.split(r"^  \w+: \{\n    say:", NOTES, flags=re.M)[1:]):
        assert body.count("{ q: ") >= 5, layer


def test_one_question_leads_through_the_document_layers():
    found = search.search(STORY)["ranking"]["candidates"]
    assert ingestion.EXAMPLE["chunk_id"] in [c["id"] for c in found if c["chosen"]]
    saved = next(q for q in search.saved()["questions"] if q["id"] == "D20")
    assert saved["q"] == STORY


def test_the_memory_limit_is_the_one_of_the_plan_in_use():
    shown = int(re.search(r"PLAN_MB = (\d+)", (WEB / "components/inside/Hosting.tsx").read_text())[1])
    assert shown == next(p["memory_mb"] for p in cost.PLANS if p["id"] == "free")
