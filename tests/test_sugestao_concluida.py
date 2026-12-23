"""0.7.14: quem sugeriu é avisado quando a tarefa é concluída."""

import time

import pytest

from test_compartilhar import make
from track import team as tm


@pytest.fixture
def dupla(tmp_path):
    """Edu sugeriu, Ana aceitou e o aviso do aceite já foi lido."""
    _, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, ana_said = make(tmp_path, "ana")
    ta.check_done()
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    tid = ta.answer(rid, "accepted")["task_id"]
    return te, said, ana, ta, tid, rid


def volta(ta, te):
    ta.check_mail(), ta.check_done(), te.check_mail()


def test_avisa_uma_vez_e_acompanha_reabrir(dupla):
    te, said, ana, ta, tid, _ = dupla
    volta(ta, te)
    said.clear()
    ana.complete_task(tid)
    volta(ta, te), volta(ta, te)
    assert said == [("🏁 Ana concluiu a tarefa que você sugeriu", "Planilha")]
    assert te.requests()["sent"][0]["edit_state"] == "done"
    ana.reopen_task(tid)
    volta(ta, te)
    assert te.requests()["sent"][0]["edit_state"] == "applied"
    ana.complete_task(tid)
    volta(ta, te)
    assert te.requests()["sent"][0]["edit_state"] == "done" and len(said) == 1


def test_aceitou_e_concluiu_com_o_outro_track_fechado(dupla):
    te, said, ana, ta, tid, _ = dupla
    ana.complete_task(tid)
    volta(ta, te)
    assert [t for t, _ in said] == ["🏁 Ana concluiu a tarefa que você sugeriu"]
    assert te.requests()["sent"][0]["status"] == "accepted"


def test_desfazer_logo_nao_avisa(dupla, monkeypatch):
    te, said, ana, ta, tid, _ = dupla
    volta(ta, te)
    said.clear()
    ta.cache_ttl = 8
    ana.complete_task(tid)
    assert ta.check_done() == 0
    ana.reopen_task(tid)
    agora = time.time()
    monkeypatch.setattr(tm.time, "time", lambda: agora + tm.DONE_WAIT + 1)
    assert ta.check_done() == 0
    ana.complete_task(tid)
    assert ta.check_done() == 0  # a espera recomeça
    monkeypatch.setattr(tm.time, "time", lambda: agora + 3 * tm.DONE_WAIT)
    assert ta.check_done() == 1


def test_concluidas_antes_de_atualizar_nao_enchem_de_aviso(dupla):
    te, said, ana, ta, tid, _ = dupla
    volta(ta, te)
    said.clear()
    ana.complete_task(tid)
    ana.db.set_settings({"team_done_since": "2099-01-01T00:00"})
    volta(ta, te)
    assert not said and te.requests()["sent"][0]["edit_state"] == "done"


def test_editar_depois_de_concluida_da_um_aviso_so(dupla):
    te, said, ana, ta, tid, rid = dupla
    volta(ta, te)
    ana.complete_task(tid)
    volta(ta, te)
    said.clear()
    te.edit_request(rid, {"title": "Planilha nova"})
    volta(ta, te)
    assert len(said) == 1 and "já tinha concluído" in said[0][0]


def test_sem_rede_o_aviso_vai_depois(dupla, monkeypatch):
    te, said, ana, ta, tid, _ = dupla
    volta(ta, te)
    said.clear()
    ana.complete_task(tid)
    with monkeypatch.context() as m:

        def off(*a, **k):
            raise OSError("sem rede")

        m.setattr(tm, "_write_atomic", off)
        ta.check_done()
    volta(ta, te)
    assert len(said) == 1


def test_compartilhada_nao_avisa_em_dobro(tmp_path):
    edu, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    t = edu.create_task({"title": "Juntos"})
    te.share_task(t["id"], [ana_id])
    ta.check_mail()
    ana.complete_task(ta.answer(ta.requests()["inbox"][0]["id"], "accepted")["task_id"])
    assert ta.check_done() == 0
    ta.publish(force=True), te.check_mail(), te.refresh(), te.check_shares()
    assert sum("🏁" in x for x, _ in said) == 1


def test_comentario_vai_no_aviso_e_fica_guardado(dupla):
    te, said, ana, ta, tid, _ = dupla
    volta(ta, te)
    said.clear()
    ana.update_task(tid, {"done_note": "  Está na pasta X "})
    volta(ta, te)
    assert not said  # só vai quando concluir
    ana.complete_task(tid)
    volta(ta, te)
    assert said == [("🏁 Ana concluiu a tarefa que você sugeriu", "Planilha\n💬 Está na pasta X")]
    assert te.requests()["sent"][0]["done_note"] == "Está na pasta X"
    assert ta.suggested_by() == {tid: "Edu"}


def test_comentario_depois_de_concluir_avisa_de_novo_uma_vez(dupla):
    te, said, ana, ta, tid, _ = dupla
    ana.complete_task(tid)
    volta(ta, te)
    said.clear()
    ana.update_task(tid, {"done_note": "Faltou a aba 2"})
    volta(ta, te), volta(ta, te)
    assert said == [("💬 Ana comentou na tarefa que você sugeriu", "Planilha\n💬 Faltou a aba 2")]


def test_comentario_nunca_vai_no_arquivo_da_pessoa(dupla, tmp_path):
    _, _, ana, ta, tid, _ = dupla
    ta.set_share("all")
    ana.update_task(tid, {"done_note": "segredo-do-comentario"})
    ana.complete_task(tid)
    ta.publish(force=True)
    for f in (tmp_path / "eq" / "pessoas").glob("*.json"):
        assert "segredo-do-comentario" not in f.read_text(encoding="utf-8")


def test_comentario_busca_duplicar_e_relatorio(dupla):
    from track.office import task_row

    _, _, ana, _, tid, _ = dupla
    ana.update_task(tid, {"done_note": "abacaxi"})
    assert ana.search("abacaxi")["tasks"][0]["id"] == tid
    assert ana.duplicate_task(tid)["done_note"] == ""
    assert "Comentário ao concluir: abacaxi" in task_row(ana.task(tid), "Feito")[-1]


def test_quadro_do_colega_marca_o_que_eu_sugeri(tmp_path):
    from test_compartilhar import make
    from track.team import shared_board

    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    te.suggest(ana_id, {"title": "Revisar painel", "due_date": "2030-05-10"})
    ta.check_mail()
    req = ta.requests()["inbox"][0]
    ta.answer(req["id"], "accepted")
    ana.create_task({"title": "Minha própria"})
    board = {t["title"]: t for t in shared_board(ana, "all")["tasks"]}
    assert board["Revisar painel"]["req"] == req["id"] and board["Minha própria"]["req"] == ""
    assert te.sent_to(ana_id)[0]["id"] == req["id"]  # quem sugeriu tem o mesmo id para comparar
