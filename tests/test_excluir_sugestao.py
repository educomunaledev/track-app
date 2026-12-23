"""0.7.15: excluir uma sugestão que eu mandei."""

import pytest

from test_compartilhar import make


@pytest.fixture
def par(tmp_path):
    _, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    return te, ana, ta, ana_id, said


def test_sem_resposta_some_do_sino_dela(par):
    te, ana, ta, ana_id, said = par
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    said.clear()
    assert te.delete_request(rid)["sent"] == []
    ta.check_mail()
    assert ta.requests()["inbox"] == []
    assert said == [("↩️ Edu cancelou um pedido", "Planilha")]


def test_antes_de_chegar_nem_aparece(par):
    te, ana, ta, ana_id, said = par
    rid = te.suggest(ana_id, {"title": "Planilha"})["sent"][0]["id"]
    te.delete_request(rid)
    said.clear()
    ta.check_mail()
    assert ta.requests()["inbox"] == [] and not said


def test_aceita_e_aberta_vai_para_removidas(par):
    te, ana, ta, ana_id, said = par
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    tid = ta.answer(rid, "accepted")["task_id"]
    said.clear()
    te.delete_request(rid)
    ta.check_mail()
    assert ana.task(tid)["removed_at"]
    assert said[0][0] == "↩️ Edu excluiu uma tarefa que tinha sugerido"
    assert ta.suggested_by() == {}


def test_concluida_fica_no_quadro_dela(par):
    te, ana, ta, ana_id, said = par
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    tid = ta.answer(rid, "accepted")["task_id"]
    ana.complete_task(tid)
    ta.check_done(), te.check_mail()
    said.clear()
    te.delete_request(rid)
    ta.check_mail()
    t = ana.task(tid)
    assert t["completed_at"] and not t["removed_at"] and not said


def test_compartilhada_nao_exclui_por_aqui(par):
    te, ana, ta, ana_id, said = par
    rid = te.suggest(ana_id, {"title": "Planilha"})["sent"][0]["id"]
    with te.db.tx() as c:
        c.execute("UPDATE team_requests SET share_id = 'x' WHERE id = ?", (rid,))
    with pytest.raises(ValueError):
        te.delete_request(rid)


def test_aparece_no_quadro_antes_da_resposta_e_nas_demandas(par):
    """0.8.12: sem resposta já aparece (tracejada); a janela Demandas mostra datas e situação dos dois lados."""
    te, ana, ta, ana_id, said = par
    for x in ("Aceita", "Recusada", "Parada"):
        te.suggest(ana_id, {"title": x, "due_date": "2030-05-10"})
    ta.check_mail()
    assert {r["title"] for r in ta.asks()} == {"Aceita", "Recusada", "Parada"} and not ana.tasks()
    ids = {r["title"]: r["id"] for r in ta.asks()}
    tid = ta.answer(ids["Aceita"], "accepted")["task_id"]
    ta.answer(ids["Recusada"], "declined", "sem tempo")
    assert [r["title"] for r in ta.asks()] == ["Parada"]
    ana.complete_task(tid)
    ta.check_done()
    te.check_mail()
    want = {"Aceita": "done", "Recusada": "declined", "Parada": "ask"}
    got, sent = ta.demands()["received"], te.demands()["sent"]
    assert {r["title"]: r["state"] for r in got} == want == {r["title"]: r["state"] for r in sent}
    for rows in (got, sent):
        r = next(x for x in rows if x["title"] == "Aceita")
        assert (
            r["created_at"] and r["answered_at"] and r["done_at"] == ana.task(tid)["completed_at"]
        )


def test_lembra_do_que_ficou_sem_resposta(par):
    from datetime import datetime, timedelta

    from track.reminders import Scheduler

    te, ana, ta, ana_id, said = par
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    s = Scheduler(ana)

    def at(created):
        with ana.db.tx() as c:
            c.execute("UPDATE team_requests SET created_at = ?", (created.isoformat(),))

    now = datetime(2030, 5, 7, 10)  # terça
    at(now - timedelta(hours=3))
    assert not s._unanswered(now)  # chegou hoje: ainda não
    at(now - timedelta(days=4))
    assert not s._unanswered(datetime(2030, 5, 5, 10))  # domingo
    (n,) = s._unanswered(now)
    assert "espera a sua resposta" in n["title"] and "Planilha (Edu, há 4 dias)" in n["body"]
    assert not s._unanswered(now + timedelta(hours=2))  # uma vez por dia
    assert s._unanswered(now + timedelta(days=1))
    ta.answer(ta.asks()[0]["id"], "declined")
    assert not s._unanswered(now + timedelta(days=2))
