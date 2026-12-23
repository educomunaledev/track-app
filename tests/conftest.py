import pytest
from fastapi.testclient import TestClient

from track.api import create_app
from track.db import Database
from track.store import Store


@pytest.fixture(autouse=True)
def isolated_home(tmp_path, monkeypatch):
    """Nada de teste grava em %LOCALAPPDATA%\\Track."""
    monkeypatch.setenv("TRACK_HOME", str(tmp_path / "home"))
    monkeypatch.setenv(
        "TRACK_NO_GIFT", "1"
    )  # presente de Natal: só no teste dele (test_leve_083.py)
    return tmp_path / "home"


@pytest.fixture
def db(tmp_path):
    d = Database(tmp_path / "t.db")
    yield d
    d.close()


@pytest.fixture
def store(db):
    return Store(db)


@pytest.fixture
def client(db):
    return TestClient(create_app(db, token="segredo"), headers={"X-Track-Token": "segredo"})
