"""Inside the System, layer "Embeddings": saved vectors belong to today's index, and every number on the page can be made again."""
import json
import re
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from domain import assistant
from inside import search, vectors

REPO = Path(__file__).resolve().parents[2]


def test_saved_vectors_belong_to_this_index():
    """Fails when the Ask index was rebuilt: run `python -m inside.build_vectors` (see that file)."""
    assert vectors.facts()["corpus"] == vectors.corpus_key(), "index rebuilt: run python -m inside.build_vectors"
    assert vectors.saved()["chunks"].shape == (len(assistant.corpus()["chunks"]), vectors.SIZE)
    assert vectors.about()["current"]


def test_saved_scores_can_be_made_again():
    for now, saved in zip(vectors.scores(), vectors.facts()["scores"], strict=True):
        assert abs(now.pop("found") - saved["found"]) <= 1 and abs(now.pop("hit") - saved["hit"]) <= 1  # a near-tie may flip
        assert all(saved[k] == v for k, v in now.items())
    for now, saved in zip(vectors.compressed(), vectors.facts()["compressed"], strict=True):
        assert now["way"] == saved["way"] and now["kept"] == pytest.approx(saved["kept"], abs=0.01)


def test_the_story_of_the_missed_question_still_holds():
    """The page says: neural puts one answer first and the other lower than word counts do."""
    direct, rule = vectors.compare_search(search.MISSED, None)["answers"]
    assert direct["neural"] == 1 and direct["counts"] > 100 and direct["words"] > 100
    assert rule["id"] == search._missed_chunk() and rule["neural"] > rule["counts"] > search.SENT
    whole = vectors.about()["averaged"]
    assert whole["place"] == rule["neural"] and "threading.Lock" in whole["pieces"][0]["text"]
    assert search.SENT < whole["pieces"][0]["place"] < whole["place"]


def test_look_alikes_cannot_be_separated():
    pairs = vectors.facts()["look_alikes"]["pairs"]
    assert max(p["cosine"] for p in pairs if not p["same"]) > min(p["cosine"] for p in pairs if p["same"])


def test_comparison_adds_up():
    d = vectors.compare_pair(search.MISSED, None, vectors._direct_answer())["neural"]
    assert sum(t["product"] for t in d["top"]) + d["rest"] == pytest.approx(d["cosine"], abs=0.001)
    assert vectors.compare_pair(search.MISSED, None, "nothing#000") is None


@pytest.mark.parametrize("question", [search.MISSED, search.EXAMPLE])
def test_database_finds_the_same_chunks_as_the_comparison(question):
    here = [c["id"] for c in vectors.compare_search(question, None)["by_neural"]]
    d = vectors.query(question, None, None, "all")
    assert [r["chunk_id"] for r in d["rows"]] == here and d["plan"][0] == "SCAN chunks"
    inside = vectors.query(question, None, "markdown", "inside")["rows"]
    after = vectors.query(question, None, "markdown", "after")["rows"]
    assert len(inside) == search.SENT and {r["kind"] for r in inside} == {"markdown"}
    assert [r["chunk_id"] for r in after] == [r["chunk_id"] for r in d["rows"] if r["kind"] == "markdown"]


def test_graph_search_trades_accuracy_for_work():
    asked = vectors.facts()["questions"]
    runs = {w: [vectors.walk(q, None, w) for q in asked] for w in (6, 50)}
    found = {w: np.mean([sum(e["found"] for e in r["exact"]) for r in rs]) for w, rs in runs.items()}
    work = {w: np.mean([len(r["compared"]) for r in rs]) for w, rs in runs.items()}
    assert found[6] < found[50] and found[50] > 5.9 and work[6] < work[50] < len(assistant.corpus()["chunks"]) / 3
    one = runs[6][0]
    assert len(set(one["compared"])) == len(one["compared"]) and {m["row"] for m in one["moves"]} <= set(one["compared"])


def test_page_can_show_a_question_where_the_graph_misses_some():
    q = next(q for q in vectors.facts()["questions"] if q.startswith("What are the non-negotiable"))
    assert sum(e["found"] for e in vectors.walk(q, None, 6)["exact"]) < search.SENT


def test_routes_take_a_vector_from_the_browser_and_refuse_a_bad_one():
    from main import app

    client, own = TestClient(app), vectors.saved()["questions"][0].tolist()
    body = {"text": "A question nobody saved", "vector": own}
    d = client.post("/api/inside/vectors/search", json=body).json()
    assert d["from_browser"] and d["by_neural"][0]["id"] == vectors._direct_answer()
    assert client.post("/api/inside/vectors/walk", json={**body, "width": 10}).status_code == 200
    assert client.post("/api/inside/vectors/query", json={**body, "kind": "x' OR 1=1"}).json()["rows"] == []
    assert client.post("/api/inside/vectors/search", json={"text": body["text"]}).status_code == 422
    assert client.post("/api/inside/vectors/search", json={**body, "vector": own[:-1]}).status_code == 422
    assert client.post("/api/inside/vectors/search", json={**body, "vector": [0.0] * vectors.SIZE}).status_code == 422
    assert client.post("/api/inside/vectors/walk", json={**body, "width": 5000}).status_code == 422
    assert client.get("/api/inside/vectors").status_code == client.get("/api/inside/vectors/map").status_code == 200


def test_scale_table_is_complete():
    rows = json.loads((vectors.FOLDER / "scale.json").read_text(encoding="utf-8"))["rows"]
    assert [r["n"] for r in rows] == [1751, 10_000, 100_000, 1_000_000]
    assert all([w["width"] for w in r["widths"]] == [10, 20, 50, 100, 200, 400] for r in rows)


def test_databricks_names_are_in_the_notebook():
    notebook = (REPO / "databricks/notebooks/25_app_docs_index.py").read_text(encoding="utf-8")
    page = (REPO / "web/lib/insideVectors.ts").read_text(encoding="utf-8")
    names = [n.replace('\\"', '"') for n in re.findall(r'code: "((?:[^"\\]|\\.)+)"', page)]
    assert len(names) == 4 and all(n in notebook for n in names)
