"""Boas-vindas do cachorro (0.8.24): ano novo e volta de dias sem abrir."""

import re
from datetime import date
from pathlib import Path

import pytest

JS = (Path(__file__).parents[1] / "web" / "static" / "back.js").read_text("utf-8")


@pytest.fixture(autouse=True)
def veterano(db):
    db.set_settings({"onboard": False})


def test_ano_novo_uma_vez_por_ano(store):
    # atualizou de uma versão que não guardava o dia: vale a última abertura que a tela conhecia
    r = store.welcome_back("2026-12-23", date(2027, 1, 4))
    assert (r["kind"], r["year"]) == ("year", 2027)
    assert store.welcome_back("", date(2027, 1, 4))["kind"] is None
    assert store.welcome_back("", date(2027, 1, 5))["kind"] is None
    assert store.welcome_back("", date(2028, 1, 3))["year"] == 2028


def test_ano_novo_vale_para_quem_atualizou_depois_de_ja_ter_voltado(store):
    assert store.welcome_back("2027-01-05", date(2027, 1, 6))["kind"] == "year"


@pytest.mark.parametrize(
    ("last", "today", "kind"),
    [
        ("2027-03-05", date(2027, 3, 8), None),  # fim de semana
        ("2027-02-05", date(2027, 2, 11), None),  # Carnaval emendado
        ("2027-03-05", date(2027, 3, 12), "away"),  # uma semana
        ("2027-06-30", date(2027, 7, 20), "away"),  # férias
        ("2026-12-20", date(2027, 1, 20), "away"),  # janeiro adiantado: já não é "feliz ano novo"
        ("", date(2027, 3, 8), None),  # sem saber quando abriu, não inventa
        ("lixo", date(2027, 3, 8), None),
    ],
)
def test_quantos_dias_contam(store, last, today, kind):
    assert store.welcome_back(last, today)["kind"] == kind


def test_volta_conta_do_ultimo_dia_guardado(store):
    store.welcome_back("", date(2027, 3, 1))
    assert store.welcome_back("2020-01-01", date(2027, 3, 3))["kind"] is None
    assert store.welcome_back("", date(2027, 3, 10))["kind"] == "away"
    assert store.welcome_back("", date(2027, 3, 11))["kind"] is None


@pytest.mark.parametrize("off", [{"back_popup": False}, {"notify_off": True}])
def test_desligado_nao_mostra_nem_guarda_para_depois(store, db, off):
    db.set_settings(off)
    assert store.welcome_back("2026-12-01", date(2027, 1, 4))["kind"] is None
    db.set_settings({"back_popup": True, "notify_off": False})
    assert store.welcome_back("", date(2027, 1, 5))["kind"] is None


def test_quem_acabou_de_chegar_nao_esta_voltando(client, db):
    db.set_settings({"onboard": True})
    assert client.post("/api/back", json={}).json()["kind"] is None
    client.patch("/api/settings", json={"onboard": False})
    st = db.settings()
    assert st["back_last"] == date.today().isoformat() and st["back_year"] == date.today().year
    client.patch("/api/settings", json={"back_year": 1, "back_popup": 0})  # só o programa marca
    assert db.settings()["back_year"] == date.today().year and db.settings()["back_popup"] is False


def test_na_bandeja_nao_gasta_a_mensagem(db):
    from fastapi.testclient import TestClient

    from track.api import create_app
    from track.reminders import Scheduler
    from track.store import Store

    sched = Scheduler(Store(db))
    sched.visible = lambda: False
    c = TestClient(create_app(db, token="k", scheduler=sched), headers={"X-Track-Token": "k"})
    assert c.post("/api/back", json={"last": "2020-01-01"}).json()["hidden"]
    assert not db.settings()["back_last"]
    sched.visible = lambda: True
    assert c.post("/api/back", json={"last": "2020-01-01"}).json()["kind"]


def test_na_volta_a_graca_e_com_o_cachorro():
    """A pessoa pode ter ficado fora por doença ou luto: nada de sumiço, atraso, trabalho ou férias."""
    away = JS[JS.index("const AWAY") : JS.index("const HELLO")].lower()
    ruins = "sumi atras falt prazo entreg pendente tarefa trabalh férias descans demor abandon chefe esquec saudade".split()
    for word in ruins:
        assert word not in away, word
    texts = re.findall(r'"((?:[^"\\]|\\.)+)"', JS[JS.index("const YEAR") : JS.index("const pick")])
    assert len(texts) > 20 and max(map(len, texts)) <= 100
