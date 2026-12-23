"""Códigos de erro (0.7.17): todo código explicado, o certo para cada falha e nada da pessoa no texto."""

import errno
import re
import sqlite3
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from track import errors, updater
from track.api import create_app
from track.db import Database

ROOT = Path(__file__).parents[1]


@pytest.fixture(autouse=True)
def casa(tmp_path, monkeypatch):
    monkeypatch.setenv("TRACK_HOME", str(tmp_path))


def win(code):
    exc = OSError(errno.EIO, "x")
    exc.winerror = code
    return exc


@pytest.mark.parametrize(
    ("exc", "area", "code"),
    [
        (sqlite3.OperationalError("database is locked"), "", "TRK-201"),
        (sqlite3.OperationalError("database or disk is full"), "", "TRK-202"),
        (sqlite3.OperationalError("attempt to write a readonly database"), "", "TRK-203"),
        (sqlite3.DatabaseError("database disk image is malformed"), "data", "TRK-204"),
        (sqlite3.DatabaseError("file is not a database"), "data", "TRK-204"),
        (PermissionError(13, "x"), "team", "TRK-302"),
        (FileNotFoundError(2, "x"), "team", "TRK-301"),
        (win(64), "team", "TRK-303"),
        (OSError(errno.ENOSPC, "x"), "export", "TRK-603"),
        (PermissionError(13, "x"), "export", "TRK-601"),
        (FileNotFoundError(2, "x"), "update", "TRK-402"),
        (MemoryError(), "", "TRK-903"),
        (KeyError("x"), "", "TRK-901"),
    ],
)
def test_codigo_certo(exc, area, code):
    assert errors.classify(exc, area) == code


def test_todo_codigo_usado_existe_e_esta_no_guia():
    used = set()
    for f in [*ROOT.glob("src/track/*.py"), *ROOT.glob("web/static/*.js"), ROOT / "web/index.html",
              ROOT / "packaging/abertura/Abertura.cs"]:  # fmt: skip
        used |= set(re.findall(r"TRK-\d{3}", f.read_text("utf-8")))
    assert used - {"TRK-000"} == set(errors.CODES)
    guide = (ROOT / "docs/codigos-de-erro.md").read_text("utf-8")
    assert set(re.findall(r"TRK-\d{3}", guide)) - {"TRK-000"} == set(errors.CODES)


def test_atualizacao(tmp_path):
    assert "TRK-403" in updater.friendly(zipfile.BadZipFile("x"))
    assert "TRK-404" in updater.friendly(ValueError("x"))
    assert updater.friendly(RuntimeError("nenhuma versão mais nova")) == "nenhuma versão mais nova"


def test_anota_soma_e_limita():
    errors.record("TRK-901", "a")
    errors.record("TRK-901", "a")
    errors.record("TRK-302", "b")
    assert [(e["code"], e["n"]) for e in errors.recent()] == [("TRK-302", 1), ("TRK-901", 2)]
    for i in range(errors.KEEP + 5):
        errors.record("TRK-703", str(i))
    assert len(errors.recent()) == errors.KEEP
    errors.clear()
    assert errors.recent() == []


def test_erro_inesperado_vira_codigo_sem_dado_da_pessoa(tmp_path, monkeypatch):
    app = create_app(Database(tmp_path / "t.db"))
    c = TestClient(app, raise_server_exceptions=False)
    t = c.post("/api/tasks", json={"title": "Assunto secreto"}).json()

    def boom(*a, **k):
        raise KeyError("Assunto secreto")

    monkeypatch.setattr(app.state.store, "update_task", boom)
    r = c.patch(f"/api/tasks/{t['id']}", json={"title": "Assunto secreto"})
    assert r.status_code == 500 and "(TRK-901)" in r.json()["detail"]
    assert "KeyError" in r.json()["where"] and "secreto" not in r.text
    ev = c.get("/api/errors").json()["recent"][0]
    assert ev["code"] == "TRK-901" and "secreto" not in str(ev)

    def locked(*a, **k):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(app.state.store, "update_task", locked)
    assert "(TRK-201)" in c.patch(f"/api/tasks/{t['id']}", json={"title": "x"}).json()["detail"]


def test_pedido_estranho_chave_e_backup_errado(tmp_path):
    c = TestClient(create_app(Database(tmp_path / "t.db")))
    assert "(TRK-704)" in c.patch("/api/tasks/abc", json={}).json()["detail"]
    assert "(TRK-206)" in c.post("/api/import", json={"app": "outro"}).json()["detail"]
    c.post("/api/errors", json={"where": "board · board.js:10 TypeError"})
    assert c.get("/api/errors").json()["recent"][0]["code"] == "TRK-703"
    c.delete("/api/errors")
    assert c.get("/api/errors").json()["recent"] == []
    c2 = TestClient(create_app(Database(tmp_path / "u.db"), token="x"))
    assert "(TRK-702)" in c2.get("/api/state").json()["detail"]


def test_aviso_de_preenchimento_nao_tem_codigo(tmp_path):
    c = TestClient(create_app(Database(tmp_path / "t.db")))
    r = c.post("/api/tasks", json={"title": ""})
    assert r.status_code == 400 and "TRK-" not in r.text
