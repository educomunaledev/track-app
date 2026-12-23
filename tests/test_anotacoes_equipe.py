"""0.7.17: o que a pessoa escreve nas anotações chega a quem recebe a demanda, mesmo depois de enviar."""

import pytest

from test_compartilhar import make
from track import team as tm
from track.team import _swap_notes


def sync(te, ta):
    te.check_shares()
    ta.check_mail()


def test_anotacoes_escritas_depois_de_compartilhar_chegam(tmp_path):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    tid = edu.create_task({"title": "Painel novo"})["id"]
    te.share_task(tid, [ana_id])
    ta.check_mail()
    # escrito antes do aceite: já aparece no pedido e entra na tarefa
    edu.update_task(tid, {"notes": "Usar a base de dezembro"})
    sync(te, ta)
    req = ta.requests()["inbox"][0]
    assert req["notes"] == "Usar a base de dezembro"
    at = ta.answer(req["id"], "accepted")["task_id"]
    assert "Usar a base de dezembro" in ana.task(at)["notes"]
    # escrito depois do aceite: chega, avisa com o texto e não apaga o que a Ana escreveu
    ana.update_task(at, {"notes": ana.task(at)["notes"] + "\n\nminha nota"})
    edu.update_task(tid, {"notes": "Usar a base de dezembro\nEntregar em PDF"})
    sync(te, ta)
    notes = ana.task(at)["notes"]
    assert "dezembro\nEntregar em PDF\n\nminha nota" in notes and notes.count("dezembro") == 1
    assert said[-1][1].endswith("📝 Entregar em PDF")
    n = len(said)
    sync(te, ta)
    assert len(said) == n  # sem mudança, sem aviso
    assert "minha nota" not in edu.task(tid)["notes"]


def test_desligado_as_anotacoes_ficam_so_minhas(tmp_path):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    tid = edu.create_task({"title": "Painel", "notes": "só para mim"})["id"]
    with pytest.raises(ValueError):
        te.share_notes(tid, True)
    te.share_task(tid, [ana_id], notes=False)
    ta.check_mail()
    edu.update_task(tid, {"notes": "só para mim 2", "priority": 2})
    sync(te, ta)
    req = ta.requests()["inbox"][0]
    assert req["priority"] == 2 and req["notes"] == ""
    at = ta.answer(req["id"], "accepted")["task_id"]
    with pytest.raises(ValueError):  # quem recebeu não manda
        ta.share_notes(at, True)
    # ligar depois manda o que já está escrito
    assert next(p for p in te.share_notes(tid, True)["people"] if p["me"])["notes"] is True
    sync(te, ta)
    assert "só para mim 2" in ana.task(at)["notes"]


def test_edicao_que_chega_junto_com_o_aceite_nao_se_perde(tmp_path, monkeypatch):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    te.edit_request(rid, {"notes": "seguir o modelo"})
    old = dict(ana.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'in'", (rid,)))
    monkeypatch.setattr(ta, "_reply", lambda rid: None)
    at = ta.answer(rid, "accepted")["task_id"]  # aceitou depois de a outra linha ler o pedido
    req = {"title": "Planilha", "notes": "seguir o modelo"}
    ta._edited(old, req, 1)
    assert "seguir o modelo" in ana.task(at)["notes"]


def test_trocar_so_o_trecho_de_quem_mandou():
    head = "Sugerida por Ana (equipe)."
    assert _swap_notes(f"{head}\n\na\n\nmeu", "a", "b") == f"{head}\n\nb\n\nmeu"
    assert _swap_notes(head, "", "b") == f"{head}\n\nb"
    assert _swap_notes(f"{head}\n\nmexi", "a", "b") == f"{head}\n\nmexi\n\nb"
    assert _swap_notes(f"{head}\n\na", "a", "") == head
    assert len(tm.clean_notes("x" * 20000)) == tm.NOTES_MAX
