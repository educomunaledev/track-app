"""0.7.11: demanda compartilhada, vários admins e pasta da equipe que pisca."""

import json
import os

import pytest

from track import team as tm
from track.db import Database
from track.store import Store
from track.team import TeamSync, read_info


def make(tmp_path, name):
    s = Store(Database(tmp_path / f"{name}.db"))
    t = TeamSync(s, cache_ttl=0)
    t.join(str(tmp_path / "eq"), name.capitalize())
    said = []
    t.notify = lambda title, body, **kw: said.append((title, body))
    return s, t, t.status()["id"], said


def test_sugestao_com_prazo_vai_para_o_quadro_e_calendario(tmp_path):
    edu, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    te.suggest(ana_id, {"title": "Com prazo", "due_date": "2030-05-10"})
    te.suggest(ana_id, {"title": "Sem prazo"})
    ta.check_mail()
    # antes do aceite: só um lembrete no Calendário, nada no Quadro
    assert [r["title"] for r in ta.dated_requests("2030-05-01", "2030-05-31")] == ["Com prazo"]
    assert not ana.tasks()
    kinds = {}
    for r in ta.requests()["inbox"]:
        t = ana.task(ta.answer(r["id"], "accepted")["task_id"])
        kinds[t["title"]] = ana.column(t["column_id"])["kind"]
    assert kinds == {
        "Com prazo": "radar",
        "Sem prazo": "radar",
    }  # prazo longe espera no Radar (0.8.22)
    assert not ta.dated_requests("2030-05-01", "2030-05-31")
    assert [t["title"] for t in ana.calendar("2030-05-01", "2030-05-31")["tasks"]] == ["Com prazo"]
    te.check_mail()
    assert sum("aceitou a demanda" in t for t, _ in said) == 2


def test_resposta_sem_rede_vai_depois(tmp_path, monkeypatch):
    edu, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    real = tm._write_atomic

    def off(*a, **k):
        raise OSError("sem rede")

    monkeypatch.setattr(tm, "_write_atomic", off)
    ta.answer(ta.requests()["inbox"][0]["id"], "accepted")
    assert ana.db.settings()["team_unsent"]
    monkeypatch.setattr(tm, "_write_atomic", real)
    ta.check_mail()
    te.check_mail()
    assert not ana.db.settings()["team_unsent"] and "aceitou" in said[-1][0]


def test_compartilhar_dividir_e_acompanhar(tmp_path):
    edu, te, edu_id, said = make(tmp_path, "edu")
    ana, ta, ana_id, said_ana = make(tmp_path, "ana")
    bia, tb, bia_id, _ = make(tmp_path, "bia")
    t = edu.create_task(
        {
            "title": "Fechar o mês",
            "due_date": "2030-05-10",
            "checklist": [{"text": "Conferir"}, {"text": "Enviar"}, {"text": "Arquivar"}],
        }
    )
    tid = t["id"]
    with pytest.raises(ValueError):
        te.share_task(tid, [])
    g = te.share_task(
        tid, [ana_id, bia_id], {"Conferir": ana_id, "Enviar": bia_id, "Arquivar": "me"}
    )["people"]
    assert [(p["nick"], p["state"]) for p in g][1:] == [("Ana", "pending"), ("Bia", "pending")]
    assert [i["text"] for i in edu.task(tid)["checklist"]] == [
        "Conferir (com Ana)",
        "Enviar (com Bia)",
        "Arquivar",
    ]
    ta.check_mail(), tb.check_mail()
    assert "dividir" in said_ana[-1][0] and not ana.tasks()
    req = ta.requests()["inbox"][0]
    assert req["checklist"] == ["Conferir"] and len(req["share_people"]) == 3
    at = ana.task(ta.answer(req["id"], "accepted")["task_id"])
    assert at["share_id"] == edu.task(tid)["share_id"] and "Edu, Bia" in at["notes"]
    tb.answer(tb.requests()["inbox"][0]["id"], "declined", "de férias")
    te.check_mail()

    # quem dividiu muda o prazo: muda para quem aceitou; o colega não manda nos outros
    edu.update_task(tid, {"due_date": "2030-05-20"})
    te.check_shares()
    ta.check_mail()
    assert ana.task(at["id"])["due_date"] == "2030-05-20"
    with pytest.raises(ValueError):
        ta.share_task(at["id"], [bia_id])

    # a Ana conclui a parte dela: só a dela fecha, e o Edu é avisado uma vez
    ana.complete_task(at["id"])
    ta.publish(force=True)
    te.refresh()
    assert te.check_shares() == 1 and te.check_shares() == 0
    assert "Ana concluiu" in said[-1][0] and not edu.task(tid)["completed_at"]
    st = {p["nick"]: p["state"] for p in te.shares()[at["share_id"]]}
    assert st == {"Edu": "todo", "Ana": "done", "Bia": "declined"}
    # o arquivo na pasta não leva o título
    raw = (tmp_path / "eq" / "pessoas" / f"{ana_id}.json").read_text(encoding="utf-8")
    assert "Fechar" not in json.dumps(json.loads(raw)["shares"])


def test_cancelar_convite(tmp_path):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    tid = edu.create_task({"title": "Apresentação"})["id"]
    te.share_task(tid, [ana_id])
    ta.check_mail()
    te.unshare(tid, ana_id)
    assert edu.task(tid)["share_id"] == ""
    ta.check_mail()
    assert not ta.requests()["inbox"] and "cancelou" in said[-1][0]
    assert not list((tmp_path / "eq" / "pedidos").rglob("*.json"))


def test_mais_de_um_admin(tmp_path):
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    edu, te, edu_id, said = make(tmp_path, "edu")
    bia, tb, bia_id, _ = make(tmp_path, "bia")
    ta.admin_action("claim")
    te.refresh()
    with pytest.raises(ValueError):
        te.admin_action("claim")
    ta.admin_action("grant", edu_id)
    info = read_info(tmp_path / "eq")
    assert info["admin"] == ana_id and info["admins"] == [
        edu_id
    ]  # versão antiga continua lendo `admin`
    te.refresh()
    assert te.status()["can_reset"] and te.status()["admin"]["me"]
    assert any("admin da equipe" in t for t, _ in said)
    te.admin_action("rename", bia_id, "Bianca")
    with pytest.raises(ValueError):
        te.admin_action("remove", ana_id)  # o primeiro admin não sai pela mão de outro
    te.reset_all()
    assert read_info(tmp_path / "eq")["admin"] == ana_id
    ta.admin_action("revoke", edu_id)
    te.refresh()
    with pytest.raises(ValueError):
        te.admin_action("rename", bia_id, "Outro")


def test_falha_de_um_instante_nao_vira_sem_conexao(tmp_path, monkeypatch):
    edu, te, _, _ = make(tmp_path, "edu")
    te.fail_grace = 25
    real, n = os.replace, []

    def busy(a, b):
        n.append(1)
        if len(n) < 3:
            raise PermissionError(13, "em uso")
        return real(a, b)

    monkeypatch.setattr(os, "replace", busy)
    assert te.publish(force=True) and not te.error  # arquivo em uso: tenta de novo na hora
    monkeypatch.setattr(tm, "_write_atomic", lambda *a, **k: (_ for _ in ()).throw(OSError("rede")))
    te.publish(force=True)
    assert not te.error  # ainda dentro da tolerância
    te._fails["gravar"] = (te._fails["gravar"][0] - 30, te._fails["gravar"][1])
    assert te.error
    monkeypatch.undo()
    te.publish(force=True)
    assert not te.error
    r = te.check_folder()
    assert r["ok"] and [s[1] for s in r["steps"]] == [True] * 4
    assert not [f for f in os.listdir(tmp_path / "eq" / "pessoas") if "teste" in f]


def test_campos_internos_nao_se_mudam_pela_tela(tmp_path):
    s = Store(Database(tmp_path / "x.db"))
    t = s.create_task({"title": "A", "share_id": "abc123"})
    assert t["share_id"] == ""
