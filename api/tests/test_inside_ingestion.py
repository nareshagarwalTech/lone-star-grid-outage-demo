"""Inside the System, layer 1: the page shows what Ask really stores and searches."""
import re

import numpy as np
import pytest

from domain import assistant
from inside import ingestion

NOTEBOOK = assistant.REPO / "databricks" / "notebooks" / "25_app_docs_index.py"
PAGE_TEXT = assistant.REPO / "web" / "lib" / "inside.ts"


def test_files_cover_the_whole_index(client):
    d = client.get("/api/inside/ingestion/files").json()
    assert sum(f["chunks"] for f in d["files"]) == d["chunks"] == len(assistant.corpus()["chunks"])
    assert d["example"]["path"] in {f["path"] for f in d["files"]}


def test_a_file_is_shown_as_it_is_stored_and_cut_again(client):
    d = client.get("/api/inside/ingestion/file", params={"path": "CLAUDE.md"}).json()
    stored = [c for c in assistant.corpus()["chunks"] if c["source_path"] == "CLAUDE.md"]
    assert [c["text"] for c in d["chunks"]] == [c["text"] for c in stored]
    assert d["recut"]["same"] is True
    assert d["chunks"][-1]["cut_after"] == "end"


def test_a_size_cut_really_had_no_room():
    """`size` is shown only between two chunks of one section, where the next line did not fit."""
    limit = ingestion._chunker().MAX_CHARS
    seen = 0
    for path in ingestion._by_file():
        chunks = ingestion.file(path)["chunks"]
        for c, after in zip(chunks, chunks[1:]):
            if c["cut_after"] == "size":
                seen += 1
                assert c["chars"] + after["chars"] + 2 > limit, c["chunk_id"]
    assert seen


def test_chunk_shows_the_vector_ask_searches(client):
    d = client.get("/api/inside/ingestion/chunk", params={"id": ingestion.EXAMPLE["chunk_id"]}).json()
    chunks = assistant.corpus()["chunks"]
    assert chunks[d["row"]] == d["stored"]
    assert np.allclose(d["vector"], assistant.index().doc_vecs[d["row"]], atol=1e-4)
    assert len(d["vector"]) == 128 and d["vector_bytes"] == 512 and d["length"] == pytest.approx(1, abs=1e-3)
    # The text shown as embedded gives the same vector when it is turned into numbers again.
    assert np.allclose(assistant.embed(d["embedded_text"]), d["vector"], atol=1e-3)
    assert d["stored"]["chunk_id"] not in {c["chunk_id"] for c in d["closest"]}
    assert [c["cosine"] for c in d["closest"]] == sorted((c["cosine"] for c in d["closest"]), reverse=True)


def test_every_chunk_opens():
    for c in assistant.corpus()["chunks"][::97]:
        assert ingestion.chunk(c["chunk_id"])["stored"]["chunk_id"] == c["chunk_id"]


@pytest.mark.parametrize("path", ["../render.yaml", "/etc/passwd", ".env", "web/lib/learning.ts", "DEMO_SCRIPT.md"])
def test_only_indexed_files_open(client, path):
    assert client.get("/api/inside/ingestion/file", params={"path": path}).status_code == 404


def test_own_sentence_is_used_and_not_kept(client):
    text = "which crews check the lines before a storm"
    d = client.post("/api/inside/ingestion/try", json={"text": text}).json()
    assert np.allclose(d["vector"], assistant.embed(text), atol=1e-4) and len(d["closest"]) == 5
    assert "text" not in d
    unknown = client.post("/api/inside/ingestion/try", json={"text": "zzqx vvkw"}).json()
    assert unknown["vector"] is None and unknown["closest"] == []
    assert client.post("/api/inside/ingestion/try", json={"text": "a" * 301}).status_code == 422


def test_storage_names_no_folder(client):
    d = client.get("/api/inside/ingestion/storage").json()
    assert d["memory"][0]["shape"] == [len(assistant.corpus()["chunks"]), 128]
    assert d["memory"][0]["bytes"] == assistant.index().doc_vecs.nbytes
    assert "/" not in "".join(f["name"] for f in d["disk"])


def test_the_databricks_column_matches_the_notebook():
    """The page says what the Databricks version does. Each quoted name must still be in the notebook."""
    names = re.findall(r'code: "([^"]+)"', PAGE_TEXT.read_text(encoding="utf-8"))
    assert len(names) >= 4
    notebook = NOTEBOOK.read_text(encoding="utf-8")
    assert [n for n in names if n not in notebook] == []


def test_no_indexed_entry_is_only_a_label():
    """A title over a group has no wording of its own, so it can't answer anything."""
    chunks = [c for c in assistant.corpus()["chunks"] if c["source_kind"] == "ts" and c["source_path"] != "web/lib/api.ts"]
    assert chunks and not [c["chunk_id"] for c in chunks if len(c["text"]) < 20 or c["text"].rstrip(".") == c["section"]]
