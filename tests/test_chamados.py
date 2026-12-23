"""0.7.19: chamados da lista (planilha) viram tarefa de quem é responsável. Dados fictícios."""

import json
from datetime import datetime, timedelta

import pytest

from test_compartilhar import make
from track import tickets
from track.db import Database
from track.store import Store
from track.team import shared_board
from track.tickets import OUT, TicketError, TicketSync, list_link, pack, rows_of

HEAD = ("ID", "Title", "Solicitante", "Projeto", "Prioridade", "Status", "Responsável", "Descrição", "Path")  # fmt: skip


def sheet(*lines):
    return {"rows": rows_of((HEAD, *lines)), "link": "https://x.exemplo/Lists/A/DispForm.aspx?ID="}


def line(n, title="Painel", owner="Silva, Ana", status="Novo", prio="Baixa", text="Base nova"):
    return (float(n), title, "Costa, Bruno", "Projeto A", prio, status, owner, text, "p")


@pytest.fixture
def area(tmp_path):
    d = tmp_path / "area"
    d.mkdir()
    (d / "chamados.xlsx").write_bytes(b"x")
    return d


def person(tmp_path, area, who, name, reader=None):
    store, said = Store(Database(tmp_path / f"{who}.db")), []
    s = TicketSync(store, lambda t, b, task_id=None, kind="": said.append((kind, t, b, task_id)),
                   reader or (lambda f: pytest.fail("só um computador abre o Excel")))  # fmt: skip
    store.db.set_settings({"tickets_enabled": True, "tickets_path": str(area), "tickets_name": name,
                           "tickets_refresh": reader is not None})  # fmt: skip
    return s, store, said


def open_titles(store):
    return sorted(t["title"] for t in store.tasks() if not t["completed_at"])


def test_chamado_vai_so_para_o_responsavel_e_acompanha_a_lista(tmp_path, area):
    now = {"v": sheet(line(1), line(2, "Extração", "SILVA, Ána; Reis, Caio", prio="Alta"),
                      line(3, "Velho", status="Concluído"), line(4, "Sem dono", ""))}  # fmt: skip
    ana, sa, said = person(tmp_path, area, "ana", "Silva, Ana", lambda f: now["v"])
    caio, sc, said_c = person(tmp_path, area, "caio", "Reis, Caio")
    ana.round(force=True)
    caio.round()
    assert open_titles(sa) == ["#1 · Painel", "#2 · Extração"]
    assert open_titles(sc) == ["#2 · Extração"]
    t = {x["title"]: x for x in sa.tasks()}
    one, two = t["#1 · Painel"], t["#2 · Extração"]
    assert two["priority"] == 2 and one["priority"] == 0 and one["status"] == "todo"
    assert sa.column(one["column_id"])["kind"] == "normal" and "Costa, Bruno" in one["notes"]
    assert [k for k, *_ in said] == ["ticket", "ticket"]
    ana.round(force=True)
    assert len(sa.tasks()) == 2 and len(said) == 2  # nada repete

    # muda na lista: leva a mudança e mantém o que a pessoa escreveu
    sa.update_task(one["id"], {"notes": one["notes"] + "\n\nFalei com o Bruno", "priority": 2})
    now["v"] = sheet(line(1, "Painel novo", text="Base de maio"), line(2, "Extração", "Reis, Caio", prio="Alta"))  # fmt: skip
    ana.round(force=True)
    one = sa.task(one["id"])
    assert one["title"] == "#1 · Painel novo" and one["priority"] == 2
    assert "Base de maio" in one["notes"] and "Base nova" not in one["notes"]
    assert "Falei com o Bruno" in one["notes"]
    assert "mudou de responsável" in said[-1][1] and "Reis, Caio" in said[-1][2]
    assert sa.task(two["id"])["removed_at"]  # 0.8.16: fica só com quem é responsável

    # concluído na lista: só pergunta, quem conclui é a pessoa; reaberto avisa
    now["v"] = sheet(line(1, "Painel novo", status="Concluído"))
    ana.round(force=True)
    assert said[-1][0] == "ticket_done" and said[-1][3] == one["id"]
    assert not sa.task(one["id"])["completed_at"]
    n = len(said)
    ana.round(force=True)
    assert len(said) == n
    now["v"] = sheet(line(1, "Painel novo"))
    ana.round(force=True)
    assert "reaberto" in said[-1][1] and len(sa.tasks()) == 1


def test_chamado_que_muda_de_dono_fica_so_com_o_novo(tmp_path, area):
    now = {"v": sheet(line(12), line(13, "Outro"))}
    ana, sa, said = person(tmp_path, area, "ana", "Silva, Ana", lambda f: now["v"])
    caio, sc, _ = person(tmp_path, area, "caio", "Reis, Caio")
    ana.round(force=True)
    t = next(x for x in sa.tasks() if x["title"].startswith("#12"))
    sa.update_task(t["id"], {"notes": t["notes"] + "\n\nMinha anotação"})

    # sem ninguém: fica, para a demanda não se perder; assumido por outro: sai, com um aviso só
    now["v"] = sheet(line(12, owner=""), line(13, "Outro"))
    ana.round(force=True)
    assert "sem responsável" in said[-1][1] and "#12 · Painel" in open_titles(sa)
    now["v"] = sheet(line(12, owner="Reis, Caio"), line(13, "Outro"))
    ana.round(force=True)
    caio.round()
    assert open_titles(sa) == ["#13 · Outro"] and open_titles(sc) == ["#12 · Painel"]
    n = len(said)
    ana.round(force=True)
    assert len(said) == n

    # restaurou de Removidas de propósito: não tira de novo
    sa.restore_task(t["id"])
    ana.round(force=True)
    assert "#12 · Painel" in open_titles(sa) and len(said) == n
    sa.remove_task(t["id"])

    # voltou para mim: a mesma tarefa volta, com o que eu escrevi
    now["v"] = sheet(line(12), line(13, "Outro"))
    ana.round(force=True)
    caio.round()
    assert "voltou para você" in said[-1][1] and "Minha anotação" in sa.task(t["id"])["notes"]
    assert not sa.task(t["id"])["removed_at"] and not open_titles(sc)


def test_chamado_que_ja_estava_com_os_dois_se_acerta(tmp_path, area):
    """Trocou de dono antes da 0.8.16: a tarefa tinha ficado no Quadro da pessoa anterior."""
    now = {"v": sheet(line(12))}
    ana, sa, said = person(tmp_path, area, "ana", "Silva, Ana", lambda f: now["v"])
    ana.round(force=True)
    with sa.db.tx() as c:
        c.execute("UPDATE tickets SET state = 'moved'")
    now["v"] = sheet(line(12, owner="Reis, Caio"))
    ana.round(force=True)
    assert not open_titles(sa) and "mudou de responsável" in said[-1][1]

    # a pessoa trocou o próprio nome nas Configurações: nada sai sozinho
    bia, sb, _ = person(tmp_path, area, "bia", "Reis, Caio", lambda f: now["v"])
    bia.round(force=True)
    sb.db.set_settings({"tickets_name": "Souza, Bia"})
    bia.round(force=True)
    assert open_titles(sb) == ["#12 · Painel"]


def test_removida_ou_concluida_aqui_nao_volta(tmp_path, area):
    now = {"v": sheet(line(1), line(2))}
    s, store, said = person(tmp_path, area, "ana", "Silva, Ana", lambda f: now["v"])
    s.round(force=True)
    a, b = sorted(t["id"] for t in store.tasks())
    store.complete_task(a)
    store.remove_task(b) if hasattr(store, "remove_task") else store.delete_task(b)
    n = len(said)
    now["v"] = sheet(line(1, "Outro"), line(2, "Outro"))
    s.round(force=True)
    assert not open_titles(store) and len(said) == n


def test_muitos_de_uma_vez_e_um_aviso_so(tmp_path, area):
    s, store, said = person(tmp_path, area, "a", "Silva, Ana", lambda f: sheet(*[line(i) for i in range(1, 8)]))  # fmt: skip
    s.round(force=True)
    assert len(store.tasks()) == 7 and len(said) == 1


def test_arquivo_da_pasta_nao_leva_texto_de_encerrado(area):
    data = pack(sheet(line(1), line(2, "Velho", status="Concluído", text="Segredo")))
    assert data["closed"] == [2] and data["done"][0]["title"] == "Velho"
    assert "Segredo" not in json.dumps(data)
    assert data["people"] == ["Silva, Ana"]


def test_pagina_mostra_todos(tmp_path, area):
    s, store, _ = person(tmp_path, area, "a", "Silva, Ana", lambda f: sheet(
        line(1), line(2, "De outro", "Reis, Caio"), line(3, "Velho", status="Concluído")))  # fmt: skip
    s.round(force=True)
    b = s.board()
    assert [(t["id"], t["mine"]) for t in b["tickets"]] == [(2, False), (1, True)]
    assert (
        b["tickets"][1]["task_id"] == store.tasks()[0]["id"] and b["tickets"][0]["task_id"] is None
    )
    assert [t["id"] for t in b["done"]] == [3] and s.tab() == "area"
    s.db.set_settings({"tickets_enabled": False})
    assert s.tab() == ""


def test_so_um_atualiza_e_falha_espera(tmp_path, area):
    calls = []

    def reader(f):
        calls.append(f.name)
        return sheet(line(1))

    a, *_ = person(tmp_path, area, "a", "Silva, Ana", reader)
    b, *_ = person(tmp_path, area, "b", "Silva, Ana", reader)
    a.round()
    b.round()
    a.round()
    assert calls == ["chamados.xlsx"]  # o outro acabou de atualizar
    f = area / OUT
    old = json.loads(f.read_text("utf-8"))
    old["ts"] = (datetime.now() - timedelta(minutes=5)).timestamp()
    f.write_text(json.dumps(old), "utf-8")

    def broken(_):
        calls.append("erro")
        raise TicketError("TRK-803")

    b.reader = broken
    b.round()
    b.round()
    assert calls[1:] == ["erro"] and "TRK-803" in b.status()["error"]
    assert b.status()["open"] == 1  # a última leitura boa continua


def test_parado_avisa_uma_vez(tmp_path, area):
    s, _, said = person(tmp_path, area, "a", "Silva, Ana")
    data = pack(sheet(), datetime.now() - timedelta(hours=3))
    (area / OUT).write_text(json.dumps(data), "utf-8")
    s.round()
    s.round()
    assert len(said) == 1 and "pararam" in said[0][1] and s.status()["stale"]


def test_planilha_errada_e_pasta_sem_xlsx(tmp_path, area):
    with pytest.raises(TicketError, match="TRK-804"):
        rows_of((("ID", "Nome"), (1, "a")))
    (area / "chamados.xlsx").rename(area / "chamados.iqy")
    s, *_ = person(tmp_path, area, "a", "Silva, Ana", lambda f: sheet())
    s.round()
    assert "TRK-801" in s.status()["error"]


def test_endereco_do_chamado():
    cmd = "<LIST><LISTWEB>https://x.exemplo/personal/ana/_vti_bin</LISTWEB><ROOTFOLDER>/personal/ana/Lists/Meus chamados</ROOTFOLDER></LIST>"  # fmt: skip
    assert (
        list_link(cmd) == "https://x.exemplo/personal/ana/Lists/Meus%20chamados/DispForm.aspx?ID="
    )
    assert list_link("SELECT 1") == "" and list_link(None) == ""


def test_api(client, area):
    assert client.get("/api/tickets").json()["enabled"] is False
    assert (
        client.patch("/api/tickets", json={"tickets_path": str(area / "nada")}).status_code == 400
    )
    r = client.patch("/api/tickets", json={"tickets_enabled": True, "tickets_path": f'"{area}"'})
    assert r.json()["path"] == str(area)
    client.patch("/api/settings", json={"tickets_path": "x"})
    assert client.get("/api/tickets").json()["path"] == str(area)
    assert client.post("/api/tickets/1/open").status_code == 400
    assert client.get("/api/state").json()["tickets"] == {}
    assert tickets.EVERY_S == 120


def test_admin_define_o_nome_e_a_equipe_ve_o_chamado(tmp_path, area):
    _, ta, _, _ = make(tmp_path, "ana")
    sc, tc, caio_id, said = make(tmp_path, "caio")
    ta.admin_action("claim")
    ta.refresh()
    ta.admin_action("ticket", caio_id, "  Reis,  Caio ")
    assert ta.ticket_team() == {"locked": "", "team": [{"id": caio_id, "nick": "Caio", "name": "Reis, Caio", "on": False}]}  # fmt: skip
    sc.db.set_settings({"tickets_enabled": True, "tickets_path": str(area), "tickets_refresh": True})  # fmt: skip
    tc.refresh()
    assert sc.db.settings()["tickets_name"] == "Reis, Caio" and tc.ticket_team()["locked"]
    n = len(said)
    tc.refresh()
    assert len(said) == n  # aplica uma vez só
    with pytest.raises(ValueError):
        tc.admin_action("ticket", caio_id, "Outra, Pessoa")  # só admin

    TicketSync(sc, reader=lambda f: sheet(line(7, "Base", "Reis, Caio"))).round(force=True)
    sc.create_task({"title": "Só minha", "agenda": "me"})
    seen = shared_board(sc, "area")["tasks"]
    assert [(t["title"], t["tk"]) for t in seen] == [("#7 · Base", 7)]
    assert "Base nova" not in json.dumps(seen)  # a descrição não vai
    assert shared_board(sc, "rank")["tasks"] == []
    ta.admin_action("ticket", caio_id, "")
    tc.refresh()
    assert not tc.ticket_team()["locked"] and sc.db.settings()["tickets_name"] == "Reis, Caio"


def later(s, area, minutes):
    """Próxima atualização da planilha, com outra hora."""
    f = area / OUT
    data = pack(s.reader(None), datetime.now() + timedelta(minutes=minutes))
    f.write_text(json.dumps(data), "utf-8")
    s.store.db.set_settings({"tickets_refresh": False})
    s.round()


def test_excluido_na_lista_sai_do_quadro(tmp_path, area):
    now = {"v": sheet(line(1), line(2), line(3), line(4, "De outro", "Reis, Caio"))}
    s, store, said = person(tmp_path, area, "a", "Silva, Ana", lambda f: now["v"])
    s.round(force=True)
    ids = {t["title"][:2]: t["id"] for t in store.tasks()}
    store.complete_task(ids["#2"])
    n = len(said)
    now["v"] = sheet(line(3), line(4, "De outro", "Reis, Caio"))
    later(s, area, 2)
    s.round()  # a mesma leitura não conta duas vezes
    assert "#1 · Painel" in open_titles(store) and len(said) == n
    later(s, area, 4)
    assert open_titles(store) == ["#3 · Painel"] and store.task(ids["#1"])["removed_at"]
    assert store.task(ids["#2"])["completed_at"] and not store.task(ids["#2"])["removed_at"]
    assert len(said) == n + 1 and "excluído" in said[-1][1]
    later(s, area, 6)
    assert len(said) == n + 1

    # restaurado pela pessoa fica; voltou à lista, volta ao Quadro
    store.restore_task(ids["#1"])
    later(s, area, 8)
    later(s, area, 10)
    assert "#1 · Painel" in open_titles(store)
    store.remove_task(ids["#1"])
    now["v"] = sheet(line(1, "Painel novo"), line(3))
    later(s, area, 12)
    assert open_titles(store) == ["#1 · Painel novo", "#3 · Painel"] and "voltou" in said[-1][1]


def test_leitura_incompleta_nao_tira_do_quadro(tmp_path, area):
    every = [line(i) for i in range(1, 7)]
    now = {"v": sheet(*every)}
    s, store, said = person(tmp_path, area, "a", "Silva, Ana", lambda f: now["v"])
    s.round(force=True)
    now["v"] = sheet(line(1))
    later(s, area, 2)
    now["v"] = sheet(*every)  # voltou na leitura seguinte: foi só um tropeço
    later(s, area, 4)
    now["v"] = sheet(line(1))
    later(s, area, 6)
    assert len(open_titles(store)) == 6
    later(s, area, 8)
    later(s, area, 10)  # sumiu quase tudo: não tira e avisa uma vez
    assert len(open_titles(store)) == 6 and sum("sumiram" in x[1] for x in said) == 1
    now["v"] = sheet()
    later(s, area, 12)
    later(s, area, 14)
    assert len(open_titles(store)) == 6


def test_removido_pela_pessoa_nao_volta_com_a_lista(tmp_path, area):
    now = {"v": sheet(line(1), line(2))}
    s, store, _ = person(tmp_path, area, "a", "Silva, Ana", lambda f: now["v"])
    s.round(force=True)
    one = next(t["id"] for t in store.tasks() if t["title"].startswith("#1"))
    store.remove_task(one)
    now["v"] = sheet(line(2))
    later(s, area, 2)
    later(s, area, 4)
    now["v"] = sheet(line(1), line(2))
    later(s, area, 6)
    assert open_titles(store) == ["#2 · Painel"]
