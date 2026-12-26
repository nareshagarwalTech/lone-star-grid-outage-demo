"""The demo's story, click scripts and table names must cover every page and table they describe."""
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def _read(path: str) -> str:
    return (REPO / path).read_text(encoding="utf-8")


def _menu(groups: set[str]) -> list[str]:
    parts = re.split(r'\{ id: "(\w+)", label:', _read("web/lib/nav.ts"))[1:]
    return [href for gid, body in zip(parts[::2], parts[1::2]) if gid in groups for href in re.findall(r'href: "([^"]+)"', body)]


def test_every_story_page_has_its_question():
    questions = re.findall(r'^  "(/[^"]*)": "', _read("web/lib/story.ts"), re.M)
    assert questions == _menu({"grid", "rag", "ops", "prod"})


def test_every_demo_page_has_a_click_script():
    scripts = re.findall(r'^  "(/[^"]*)": \{\n    open:', _read("web/lib/clicks.ts"), re.M)
    assert sorted(scripts) == sorted(_menu({"grid", "rag", "ops", "prod", "how"}))


def test_every_hub_table_has_a_plain_name(client):
    named = set(re.findall(r"^  (\w+): \{ name:", _read("web/lib/hubTables.ts"), re.M))
    assert {t["table"] for t in client.get("/api/hub/tables").json()["tables"]} == named
