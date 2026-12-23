"""The saved search index gives the same results as a fresh one, and is ignored once anything it depends on changes."""
from __future__ import annotations

import pytest

from domain import assistant, prebuilt, rag_quality


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(prebuilt, "FOLDER", tmp_path)
    return tmp_path


def _never():
    raise AssertionError("built again although a saved result fits")


def test_saved_results_match_fresh_ones(folder):
    prebuilt.save()
    questions = [q["q"] for q in rag_quality.labelled_set()[:5]]
    loaded = prebuilt.get("index", _never)
    for q in questions:
        assert loaded.search(q, 6) == assistant.index().search(q, 6)
    assert prebuilt.get("sweeps", _never) == rag_quality.sweeps()
    assert prebuilt.get("reranker_test", _never) == rag_quality.reranker_test()


def test_a_stale_or_broken_file_is_built_again(folder, monkeypatch):
    prebuilt.save()
    (folder / "sweeps.pkl").write_bytes(b"not a pickle")
    assert prebuilt.get("sweeps", lambda: "fresh") == "fresh"
    monkeypatch.setattr(prebuilt, "key", lambda: "another corpus")
    assert prebuilt.get("index", lambda: "fresh") == "fresh"
