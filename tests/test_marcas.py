"""Travessuras que deixam marca por algumas horas (0.7.17)."""

from datetime import datetime, timedelta

import pytest

from test_aconteceu_equipe import done_task, dupla
from track import team as tm


def age(store, kind, **delta):
    """Envelhece uma travessura enviada."""
    fun = store.db.settings()["team_fun"]
    for e in fun:
        if e["kind"] == kind:
            e["at"] = (datetime.now() - timedelta(**delta)).isoformat(timespec="seconds")
    store.db.set_settings({"team_fun": fun})


def cena(tmp_path):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    done_task(ana, "a")
    ta.publish(force=True)
    return edu, te, ana, ta, te.status()["id"], ta.status()["id"]


def test_balao_fica_horas_e_quem_levou_tira(tmp_path):
    edu, te, ana, ta, eu, ela = cena(tmp_path)
    te.send_fun(ela, "balloon")
    te.send_fun(ela, "bark")  # latir é só susto
    te.publish(force=True)
    marks = ta.ranking("week")["marks"]
    assert [(m["kind"], m["on"], m["from"]) for m in marks] == [("balloon", ela, eu)]
    assert ta.my_marks()[0]["mine"] and ta.my_marks()[0]["who"] == "Edu"
    with pytest.raises(ValueError, match="quem levou"):
        te.clear_mark(marks[0]["id"])
    ta.clear_mark(marks[0]["id"])
    with pytest.raises(ValueError, match="já saiu"):
        ta.clear_mark(marks[0]["id"])
    ta.publish(force=True)
    assert te.ranking("week")["marks"] == [] and ta.my_marks() == []


def test_marca_sai_sozinha_com_o_tempo(tmp_path):
    edu, te, ana, ta, eu, ela = cena(tmp_path)
    te.send_fun(ela, "balloon")
    te.send_fun(ela, "water")
    age(edu, "balloon", hours=3)
    age(edu, "water", hours=3)
    te.publish(force=True)
    assert [m["kind"] for m in ta.ranking("week")["marks"]] == ["balloon"]
    age(edu, "balloon", hours=tm.MARK_HOURS["balloon"], minutes=1)
    te.publish(force=True)
    assert ta.ranking("week")["marks"] == []


def test_no_maximo_duas_e_a_tirada_nao_traz_a_antiga(tmp_path):
    edu, te, ana, ta, eu, ela = cena(tmp_path)
    for k, m in (("dig", 30), ("balloon", 20), ("water", 10)):
        te.send_fun(ela, k)
        age(edu, k, minutes=m)
    te.publish(force=True)
    marks = ta.ranking("week")["marks"]
    assert [m["kind"] for m in marks] == ["water", "balloon"]
    ta.clear_mark(marks[0]["id"])
    ta.publish(force=True)
    assert [m["kind"] for m in te.ranking("week")["marks"]] == ["balloon"]


def test_meia_e_osso_aparecem_em_quem_pegou(tmp_path, monkeypatch):
    edu, te, ana, ta, eu, ela = cena(tmp_path)
    te.send_fun(ela, "sock")
    monkeypatch.setattr(tm.secrets, "randbelow", lambda n: 0)
    te.send_fun(ela, "steal")  # foi pego: não fica com nada
    te.publish(force=True)
    assert [(m["kind"], m["on"]) for m in ta.ranking("week")["marks"]] == [("sock", eu)]
    assert ta.my_marks() == []
    mine = te.my_marks()
    assert mine[0]["kind"] == "sock" and not mine[0]["mine"] and mine[0]["who"] == "Ana"
    monkeypatch.setattr(tm.secrets, "randbelow", lambda n: 1)
    te.send_fun(ela, "steal")
    te.publish(force=True)
    marks = ta.ranking("week")["marks"]
    assert {m["kind"] for m in marks} == {"sock", "steal"}
    ta.clear_mark(marks[0]["id"])  # quem levou pega de volta
    ta.publish(force=True)
    assert len(te.ranking("week")["marks"]) == 1


def test_brincadeiras_desligadas_sem_marca(tmp_path):
    edu, te, ana, ta, eu, ela = cena(tmp_path)
    te.send_fun(ela, "balloon")
    te.publish(force=True)
    ana.db.set_settings({"team_play": False})
    ta.publish(force=True)
    assert te.ranking("week")["marks"] == [] and ta.ranking("week")["marks"] == []
    assert ta.my_marks() == []
