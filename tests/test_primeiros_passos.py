"""0.8.17: Primeiros passos só para quem abre o Track pela primeira vez."""

import sqlite3

from test_compartilhar import make
from track import db as dbmod
from track import steps
from track import team as tm


def feito(st, auto=False):
    return {i["id"]: i["done"] for i in steps.status(st, auto)["items"]}


def test_so_banco_novo(tmp_path):
    novo = dbmod.Database(tmp_path / "novo.db")
    assert steps.status(novo.settings(), False)["card"] is True
    novo.close()
    for v in (1, 12, len(dbmod.MIGRATIONS)):  # quem já usava, em qualquer versão, até a última
        f = tmp_path / f"v{v}.db"
        conn = sqlite3.connect(f)
        conn.executescript(";".join(dbmod.MIGRATIONS[:v]) + f"; PRAGMA user_version = {v};")
        conn.close()
        assert steps.status(dbmod.Database(f).settings(), False) is None


def test_marca_sozinho(db):
    assert not any(feito(db.settings()).values()) and "strip" not in feito(db.settings())
    db.set_settings(
        {"steps_lead": True, "team_dir": "x", "team_strip": True, "steps_ok": ["outlook"]}
    )
    db.set_settings({"tickets_enabled": True, "tickets_path": "x"})
    got = feito(db.settings(), True)
    assert got == {"lead": True, "team": True, "strip": True, "tickets": False, "autostart": True,
                   "alerts": False, "outlook": True}  # fmt: skip
    db.set_settings({"tickets_name": "Silva, Ana", "steps_lead": False})
    got = feito(db.settings())
    assert got["tickets"] and "strip" not in got


def test_tela_tira_do_quadro_mas_nunca_liga(client, db):
    assert client.get("/api/state").json()["steps"]["card"] is True
    client.patch("/api/settings", json={"steps": "list"})
    client.patch("/api/settings", json={"steps": "card"})
    assert (
        client.get("/api/state").json()["steps"]["card"] is False
    )  # a lista fica, o cartão não volta
    db.set_settings({"steps": ""})  # como quem já usava
    client.patch("/api/settings", json={"steps": "list"})
    assert client.get("/api/state").json()["steps"] is None


def test_parte_da_equipe_so_para_o_dono(tmp_path, monkeypatch):
    _, tg, _, _ = make(tmp_path, "gestora")
    _, te, edu, _ = make(tmp_path, "edu")
    _, tn, novo, _ = make(tmp_path, "novo")
    monkeypatch.setattr(tm, "OWNER", edu)
    for t in (tg, te, tn):
        t.db.set_settings({"steps": ""})  # os três já usavam
    tg.admin_action("claim")
    te.refresh()
    te.check_owner()
    te.refresh()
    tg.refresh()
    assert steps.status(tg.db.settings(), True) is None  # admin, mas não vê nada
    assert steps.pending(tg.db.settings(), tg) == []
    mine = steps.status(te.db.settings(), True)
    assert mine["owner"] and not mine["card"] and mine["items"] == []
    assert {p["nick"] for p in steps.pending(te.db.settings(), te)} == {"Gestora", "Novo"}
    te.db.set_settings({"steps_ok": [f"p:{novo}"]})
    assert {p["nick"] for p in steps.pending(te.db.settings(), te)} == {"Gestora"}
