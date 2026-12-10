import os
import sys
import tempfile
import warnings
from pathlib import Path

_TMP = tempfile.mkdtemp(prefix="lsg-test-")
os.environ["DATA_DIR"] = _TMP
os.environ["HUB_DB_PATH"] = str(Path(_TMP) / "hub.duckdb")
os.environ["SKIP_BOOTSTRAP"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
warnings.filterwarnings("ignore")

import pytest  # noqa: E402


@pytest.fixture(scope="session")
def seeded():
    from domain import pipeline

    return pipeline.seed_reset(42)


@pytest.fixture(scope="session")
def client(seeded):
    from fastapi.testclient import TestClient

    from main import app

    with TestClient(app) as c:
        yield c
