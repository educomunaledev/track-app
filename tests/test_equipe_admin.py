"""Editar sugestão já enviada e admin da equipe."""

import json
from datetime import date, datetime, timedelta

import pytest

from test_equipe import make

PRAZO = (date.today() + timedelta(days=5)).isoformat()
PRAZO2 = (date.today() + timedelta(days=9)).isoformat()


def dupla(tmp_path):
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    avisos = {"edu": [], "ana": []}
    te.notify = lambda t, b, kind="": avisos["edu"].append(f"{t} | {b}")
    ta.notify = lambda t, b, kind="": avisos["ana"].append(f"{t} | {b}")
    te.join(str(tmp_path / "eq"), "Edu")
    ta.join(str(tmp_path / "eq"), "Ana")
    return edu, te, ana, ta, avisos


def test_editar_sugestao_antes_da_resposta(tmp_path):
    _, te, ana, ta, avisos = dupla(tmp_path)
    ana_id = ta.status()["id"]
    te.suggest(ana_id, {"title": "Revisar o painel", "checklist": ["aba 1"]})
    rid = te.person(ana_id)["sent"][0]["id"]
    ta.check_mail()
    te.edit_request(rid, {"title": "Revisar o painel novo", "due_date": PRAZO, "due_time": "14:30",
                          "priority": 2, "agenda": "area", "checklist": ["aba 1", "aba 2"]})  # fmt: skip
    s = te.person(ana_id)["sent"][0]
    assert s["rev"] == 1 and s["ack_rev"] == 0 and s["status"] == "pending"
    assert ta.check_mail() == 1 and ta.check_mail() == 0  # avisa uma vez só
    assert "mudou a tarefa que sugeriu" in avisos["ana"][-1]
    r = ta.requests()["inbox"][0]
    assert r["title"] == "Revisar o painel novo" and r["checklist"] == ["aba 1", "aba 2"]
    te.check_mail()
    assert te.person(ana_id)["sent"][0]["ack_rev"] == 1 and not avisos["edu"]
    t = ana.task(ta.answer(rid, "accepted")["task_id"])
    assert (t["due_date"], t["due_time"], t["priority"], t["agenda"]) == (PRAZO, "14:30", 2, "area")
    assert [i["text"] for i in t["checklist"]] == ["aba 1", "aba 2"]
    te.check_mail()
    assert te.person(ana_id)["sent"][0]["status"] == "accepted"
    with pytest.raises(ValueError):
        te.edit_request(rid, {"title": " "})
    with pytest.raises(LookupError):
        te.edit_request("ffff", {"title": "x"})


def test_editar_depois_de_aceita_muda_a_tarefa_e_respeita_o_que_a_pessoa_fez(tmp_path):
    _, te, ana, ta, avisos = dupla(tmp_path)
    ana_id = ta.status()["id"]
    te.suggest(ana_id, {"title": "Painel", "notes": "usar a base nova", "checklist": ["a", "b"]})
    rid = te.requests()["sent"][0]["id"]
    ta.check_mail()
    tid = ta.answer(rid, "accepted")["task_id"]
    t = ana.task(tid)
    ana.update_task(tid, {"notes": t["notes"] + "\nminha nota", "priority": 0, "checklist": [
        {"text": "a", "done": True}, {"text": "b", "done": False}, {"text": "meu item", "done": False}]})  # fmt: skip
    te.check_mail()
    te.edit_request(rid, {"notes": "usar a base de dezembro", "due_date": PRAZO2, "checklist": ["a", "c"]})  # fmt: skip
    assert ta.check_mail() == 1
    t = ana.task(tid)
    assert t["due_date"] == PRAZO2 and t["priority"] == 0  # prioridade eu não mudei: fica a dela
    assert "base de dezembro" in t["notes"] and "minha nota" in t["notes"]
    assert "base nova" not in t["notes"]
    assert [(i["text"], i["done"]) for i in t["checklist"]] == [("a", True), ("meu item", False), ("c", False)]  # fmt: skip
    assert "mudou uma tarefa do seu quadro" in avisos["ana"][-1] and "prazo" in avisos["ana"][-1]
    assert not list((tmp_path / "eq" / "pedidos").rglob("*.json"))
    te.check_mail()
    s = te.requests()["sent"][0]
    assert s["edit_state"] == "applied" and s["ack_rev"] == s["rev"] == 1

    ana.complete_task(tid)
    te.edit_request(rid, {"title": "Tarde demais"})
    ta.check_mail()
    assert ana.task(tid)["title"] == "Painel"
    te.check_mail()
    assert te.requests()["sent"][0]["edit_state"] == "done"
    assert "já tinha concluído" in avisos["edu"][-1]


def test_editar_recusada_manda_de_novo(tmp_path):
    _, te, _, ta, avisos = dupla(tmp_path)
    te.suggest(ta.status()["id"], {"title": "Painel"})
    rid = te.requests()["sent"][0]["id"]
    ta.check_mail()
    ta.answer(rid, "declined", "sem tempo")
    te.check_mail()
    te.edit_request(rid, {"due_date": PRAZO})
    assert te.requests()["sent"][0]["status"] == "pending"
    ta.check_mail()
    assert ta.requests()["count"] == 1 and "sugeriu de novo" in avisos["ana"][-1]


def test_edicao_que_cruza_com_a_resposta_nao_se_perde(tmp_path):
    _, te, ana, ta, _ = dupla(tmp_path)
    te.suggest(ta.status()["id"], {"title": "Painel"})
    rid = te.requests()["sent"][0]["id"]
    ta.check_mail()
    te.edit_request(rid, {"title": "Painel 2"})
    tid = ta.answer(rid, "accepted")["task_id"]  # aceitou sem ter lido a edição
    assert ana.task(tid)["title"] == "Painel"
    # um Track antigo apagaria o arquivo ao responder: quem mandou grava de novo
    for f in (tmp_path / "eq" / "pedidos").rglob("*.json"):
        f.unlink()
    te.check_mail()
    ta.check_mail()
    assert ana.task(tid)["title"] == "Painel 2"


def test_pedido_de_versao_antiga_continua_valendo(tmp_path):
    _, te, _, ta, _ = dupla(tmp_path)
    me = ta.status()["id"]
    d = tmp_path / "eq" / "pedidos" / me
    d.mkdir(parents=True)
    old = {"id": "abc1", "from": te.status()["id"], "from_nick": "Edu", "to": me, "title": "Antiga",
           "notes": "", "due_date": None, "priority": 9, "at": "2026-12-01T10:00:00"}  # fmt: skip
    (d / "abc1.json").write_text(json.dumps(old), encoding="utf-8")
    # edição só vale se vier de quem mandou
    ta.check_mail()
    (d / "abc1.json").write_text(json.dumps({**old, "from": "ffff99", "title": "Trote", "rev": 5}), encoding="utf-8")  # fmt: skip
    assert ta.check_mail() == 0
    r = ta.requests()["inbox"][0]
    assert r["title"] == "Antiga" and r["priority"] == 1 and r["checklist"] == []


def test_admin_muda_apelido_remove_e_passa_o_cargo(tmp_path):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    eu, ela = te.status()["id"], ta.status()["id"]
    te.refresh()
    with pytest.raises(ValueError):
        te.admin_action("rename", ela, "Aninha")  # ninguém é admin ainda
    assert te.admin_action("claim")["admin"]["me"]
    ta.refresh()
    with pytest.raises(ValueError):
        ta.admin_action("claim")
    with pytest.raises(ValueError):
        ta.admin_action("remove", eu)
    with pytest.raises(ValueError):
        ta.reset_all()
    assert ta.status()["admin"]["nick"] == "Edu" and ta.status()["admin"]["members"] == []

    te.admin_action("rename", ela, "Aninha")
    nicks = {p["nick"] for p in te.people()}
    assert nicks == {"Edu", "Aninha"}  # já aparece, antes de o Track dela aplicar
    ta.refresh()
    assert ta.status()["nick"] == "Aninha" and "Aninha" in avisos["ana"][-1]
    ta.rename("Ana Paula")  # ela pode trocar depois; a ordem antiga não volta
    ta.publish(force=True)
    ta.refresh()
    assert ta.status()["nick"] == "Ana Paula"
    assert "Ana Paula" in {p["nick"] for p in te.people()}

    with pytest.raises(ValueError):
        te.admin_action("remove", eu)
    te.admin_action("remove", ela)
    assert [p["id"] for p in te.people()] == [eu]
    ta.publish(force=True)  # o Track dela ainda não leu: grava, mas continua fora da lista
    assert [p["id"] for p in te.people()] == [eu]
    ta.refresh()
    assert not ta.status()["enabled"] and "saiu da equipe" in avisos["ana"][-1]
    assert not (tmp_path / "eq" / "pessoas" / f"{ela}.json").exists()

    ta.join(str(tmp_path / "eq"), "Ana")  # voltar é permitido
    assert {p["nick"] for p in te.people()} == {"Edu", "Ana"}
    ta.refresh()
    assert ta.status()["enabled"]
    te.admin_action("transfer", ela)
    ta.refresh()
    assert ta.status()["admin"]["me"] and not te.status()["admin"]["me"]


def test_backup_leva_a_equipe_para_outro_pc(tmp_path):
    _, te, _, ta, _ = dupla(tmp_path)
    te.suggest(ta.status()["id"], {"title": "Painel"})
    dump = json.loads(json.dumps(te.store.export()))
    novo, tn = make(tmp_path, "pc-novo")
    novo.import_(dump)
    tn.refresh()
    assert tn.status()["nick"] == "Edu" and tn.status()["id"] == te.status()["id"]
    assert tn.requests()["sent"][0]["title"] == "Painel"
    del dump["data"]["team_requests"]  # backup de versão antiga não apaga as sugestões
    novo.import_(dump)
    assert len(tn.requests()["sent"]) == 1


def test_lembrete_no_passado_avisa_em_vez_de_sumir(client):
    t = client.post("/api/tasks", json={"title": "Ligar"}).json()
    url = f"/api/tasks/{t['id']}/reminders"
    old = (datetime.now() - timedelta(minutes=5)).isoformat(timespec="minutes")
    assert client.post(url, json={"remind_at": old}).status_code == 400
    new = (datetime.now() + timedelta(hours=2)).isoformat(timespec="minutes")
    assert client.post(url, json={"remind_at": new}).json()["reminders"][0]["remind_at"] == new
