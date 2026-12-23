"""0.8.12: concluir no Track encerra o chamado na lista, com a conta da pessoa. Dados fictícios."""

from datetime import datetime, timedelta

import pytest

from test_chamados import HEAD, line
from track import listweb
from track.db import Database
from track.listweb import ListWeb, NeedLogin, pasted, place
from track.store import Invalid, Store
from track.tickets import TicketSync, rows_of

LINK = "https://exemplo.sharepoint.com/sites/x/Lists/A%20B/DispForm.aspx?ID="


class Web:
    """No lugar da janela: uma lista de mentira."""

    def __init__(self, lista):
        self.lista, self.calls, self.fail, self.can = lista, [], None, True
        self.notes, self.n = {}, 0

    def busy(self):
        return False

    def rest(self):
        pass

    def run(self, spot, jobs, show=False, keep=False):
        if jobs and jobs[0]["op"] == "read":  # a leitura direta tem os testes dela
            raise OSError("sem leitura aqui")
        if self.fail == "login" and not show:
            raise NeedLogin
        out = []
        for j in jobs:
            self.calls.append((j["op"], j.get("id")))
            if j["op"] == "check":
                out.append({"ok": True, "can": self.can})
                continue
            if j["op"] == "note":
                if self.fail == "sem comentário":
                    out.append({"http": 400, "step": "gravação do comentário"})
                    continue
                self.notes.pop(j["old"], None)
                self.n += 1
                if j["note"]:
                    self.notes[str(self.n)] = (j["id"], j["note"])
                out.append({"ok": True, "id": str(self.n) if j["note"] else ""})
                continue
            if self.fail == "403":
                out.append({"http": 403})
                continue
            was = self.lista[j["id"]]
            want = "Concluído" if j["op"] == "close" else j.get("was") or "Novo"
            self.lista[j["id"]] = want
            out.append(
                {"ok": True, "same": True, "was": was} if was == want else {"ok": True, "was": was}
            )
        return out


@pytest.fixture
def cena(tmp_path):
    d = tmp_path / "area"
    d.mkdir()
    (d / "c.xlsx").write_bytes(b"x")
    lista = {1: "Em andamento", 2: "Novo"}
    said = []
    store = Store(Database(tmp_path / "a.db"))
    s = TicketSync(store, lambda t, b, task_id=None, kind="": said.append((kind, t)),
                   lambda f: {"rows": rows_of((HEAD, *(line(n, f"T{n}", status=v) for n, v in lista.items()))), "link": LINK})  # fmt: skip
    store.db.set_settings({"tickets_enabled": True, "tickets_path": str(d), "tickets_name": "Silva, Ana",
                           "tickets_refresh": True})  # fmt: skip
    s.round(force=True)
    s.writer.web = Web(lista)
    s.configure({"tickets_write": True})
    said.clear()
    return s, store, lista, said


def task_of(s, n):
    return s.db.scalar("SELECT task_id FROM tickets WHERE id = ?", (n,))


def finish(s, store, n, ago=60):
    store.complete_task(task_of(s, n))
    with store.db.tx() as c:
        at = (datetime.now() - timedelta(seconds=ago)).isoformat(timespec="seconds")
        c.execute("UPDATE tasks SET completed_at = ? WHERE id = ?", (at, task_of(s, n)))
    since = (datetime.now() - timedelta(hours=1)).isoformat(timespec="seconds")
    store.db.set_settings({"tickets_write_since": since})


def test_conclui_encerra_e_reabrir_volta_ao_status_de_antes(cena):
    s, store, lista, said = cena
    finish(s, store, 1, ago=3)
    s.writer.round()
    assert s.writer.web.calls == []  # espera uns segundos: dá para desfazer
    finish(s, store, 1)
    s.writer.round()
    assert lista[1] == "Concluído" and lista[2] == "Novo"
    s.round(force=True)
    assert s.db.scalar("SELECT state FROM tickets WHERE id = 1") == "closed"
    assert said == []  # fui eu: não pergunta "concluir aqui também?"
    s.writer.round()
    assert len(s.writer.web.calls) == 1  # não repete
    store.reopen_task(task_of(s, 1))
    s.writer.round()
    assert lista[1] == "Em andamento"
    s.round(force=True)
    assert s.db.scalar("SELECT state FROM tickets WHERE id = 1") == "open"
    assert not [x for x in said if x[0] == "ticket_done"]


def test_planilha_atrasada_nao_desfaz(cena):
    s, store, lista, said = cena
    finish(s, store, 1)
    s.writer.round()
    s.data["ts"] = datetime.now().timestamp() - 100  # leitura de antes da mudança
    assert [t["sent"] for t in s.board()["tickets"] if t["id"] == 1] in ([True], [])
    store.reopen_task(task_of(s, 1))
    s.writer.round()
    s.data = {**s.data, "ts": datetime.now().timestamp() - 100, "tickets": [], "closed": [1, 2]}
    s._apply("Silva, Ana")
    assert s.db.scalar("SELECT state FROM tickets WHERE id = 1") == "open"


def test_desligado_antigo_e_ja_encerrado(cena):
    s, store, lista, _ = cena
    finish(s, store, 1)
    store.db.set_settings({"tickets_write": False})
    s.writer.round()
    assert s.writer.web.calls == []  # desligado não toca na lista
    # concluído antes de ligar: só pelo botão
    s.configure({"tickets_write": True})
    s.writer.round()
    assert s.writer.web.calls == []
    s.writer.push(1)
    s.writer.round()
    assert lista[1] == "Concluído"
    with pytest.raises(Invalid):
        s.writer.push(2)  # ainda aberto no Quadro


def test_sem_login_ou_permissao_avisa_uma_vez(cena):
    s, store, lista, said = cena
    finish(s, store, 1)
    s.writer.web.fail = "login"
    s.writer.round()
    assert s.writer.state == "login" and "TRK-807" in s.writer.error and len(said) == 1
    s.writer._next = 0
    s.writer.round()
    assert len(said) == 1
    s.writer.web.fail = "403"
    s.writer.round(show=True)
    assert "TRK-808" in s.writer.error and lista[1] == "Em andamento"
    s.writer.web.fail = None
    s.writer.round(show=True)
    assert s.writer.state == "ok" and lista[1] == "Concluído"


def test_so_sharepoint(monkeypatch):
    p = place(LINK + "3")
    assert (
        p["site"] == "https://exemplo.sharepoint.com/sites/x" and p["path"] == "/sites/x/Lists/A B"
    )
    monkeypatch.delenv(listweb.FAKE, raising=False)
    for ruim in ("http://exemplo.sharepoint.com/Lists/A/D?ID=", "https://exemplo.com/Lists/A/D?ID=",
                 "https://sharepoint.com.exemplo.com/Lists/A/D?ID=", "", "https://a.sharepoint.com/x/D?ID="):  # fmt: skip
        assert place(ruim) == {}


def test_link_copiado_do_navegador():
    base = "https://exemplo-my.sharepoint.com/personal/ana/Lists/Meus%20chamados"
    for link in (f"{base}/AllItems.aspx?env=WebViewList", f"  {base}/DispForm.aspx?ID=3&e=x ", base, f"{base}/",
                 "https://exemplo-my.sharepoint.com/personal/ana/_layouts/15/x.aspx?id=%2Fpersonal%2Fana%2FLists%2FMeus%20chamados"):  # fmt: skip
        assert pasted(link) == f"{base}/DispForm.aspx?ID=", link
        assert place(pasted(link))["path"] == "/personal/ana/Lists/Meus chamados"
    assert pasted(pasted(base)) == pasted(base)
    # aberta por um link compartilhado, o navegador mostra /:l:/r/ antes do caminho (dava 404)
    for extra in (":l:", "%3Al%3A"):
        link = base.replace("/personal", f"/{extra}/r/personal")
        assert pasted(f"{link}/AllItems.aspx?e=1") == pasted(base) == pasted(pasted(link))
    for ruim in ("", "chamados", "https://exemplo-my.sharepoint.com/:l:/g/personal/ana/AbC?e=1", "http://[x",
                 "https://exemplo.com/Lists/A/AllItems.aspx", "http://exemplo.sharepoint.com/Lists/A",
                 "https://exemplo.sharepoint.com/Lists/AllItems.aspx"):  # fmt: skip
        assert pasted(ruim) == "", ruim


def test_endereco_colado_vale_para_a_area(cena, tmp_path):
    s, store, lista, _ = cena
    leitor = s.reader
    s.reader = lambda f: {**leitor(f), "link": ""}  # a planilha não traz o endereço
    s.round(force=True)
    assert not s.status()["write"]["ready"] and s.link(1) == "" and s.titles() == {}
    with pytest.raises(Invalid, match="Cole o link"):
        s.writer.login()
    with pytest.raises(Invalid, match="/Lists/"):
        s.configure({"list": "https://exemplo.sharepoint.com/:l:/g/AbC"})
    s.writer._failed("TRK-809")
    st = s.configure({"list": "https://exemplo.sharepoint.com/sites/x/Lists/A%20B/AllItems.aspx"})
    assert st["write"]["ready"] and not st["write"]["error"]
    assert st["list"] == "https://exemplo.sharepoint.com/sites/x/Lists/A%20B"
    assert s.link(1) == LINK + "1" and s.titles() == {1: "T1", 2: "T2"}
    # outro computador da área já recebe pronto
    outro = Store(Database(tmp_path / "b.db"))
    outro.db.set_settings(
        {"tickets_enabled": True, "tickets_path": store.db.settings()["tickets_path"]}
    )
    o = TicketSync(outro)
    o.round()
    assert o.status()["write"]["ready"] and o.link(2) == LINK + "2"
    finish(s, store, 1)
    s.writer.round()
    assert lista[1] == "Concluído"
    # em branco: volta a valer o da planilha
    assert s.configure({"list": ""})["list"] == "" and not s.writer.spot()


def test_endereco_de_outra_lista_nao_muda_nada(cena):
    s, store, lista, said = cena
    s.configure({"list": "https://exemplo.sharepoint.com/sites/x/Lists/Outra"})
    sent = []
    s.writer.web.run = lambda spot, jobs, show=False: (
        sent.extend(jobs) or [{"err": "other"} for _ in jobs]
    )
    finish(s, store, 1)
    s.writer.round(show=True)
    assert [(j["op"], j["title"]) for j in sent] == [("check", "T1"), ("close", "T1")]
    assert "TRK-810" in s.writer.error and lista[1] == "Em andamento"


class Win:
    """Janela de mentira: responde na ordem."""

    def __init__(self, *got):
        self.got, self.sent = list(got), 0

    def run_js(self, code):
        if "window.__trk=null" in code:
            self.sent += 1
            return "1"
        return self.got.pop(0)


def test_pagina_que_troca_no_meio_manda_de_novo(monkeypatch):
    monkeypatch.setattr(listweb.time, "sleep", lambda s: None)
    gone = listweb.threading.Event()
    w = Win("null", "left", "null", '{"ok": true}')
    assert ListWeb()._job(w, {"op": "check"}, gone) == {"ok": True} and w.sent == 2
    w = Win("left", "left", "left")
    r = ListWeb()._job(w, {"op": "check"}, gone)
    assert w.sent == listweb.TRIES and "trocou no meio" in listweb.detail(r)
    w = Win('{"http": 403, "step": "colunas"}')  # recusa de verdade: não insiste
    assert ListWeb()._job(w, {"op": "check"}, gone)["http"] == 403 and w.sent == 1
    # página de passagem do login ainda não é a lista
    host = "x.sharepoint.com"
    assert ListWeb()._at(Win(f"{host}|complete|/sites/x/Lists/A"), host)
    for path in ("x|complete|/a", f"{host}|loading|/a", f"{host}|complete|/_forms/default.aspx"):
        assert not ListWeb()._at(Win(path), host)


def test_erro_guarda_o_motivo_sem_endereco(cena, monkeypatch):
    s, store, lista, said = cena
    noted = []
    monkeypatch.setattr(listweb.errors, "record", lambda code, detail="", exc=None: noted.append((code, detail)))  # fmt: skip
    text = "A lista em https://x.sharepoint.com/a ('/personal/ana/Lists/B C') sumiu"
    body = listweb.json.dumps({"odata.error": {"message": {"value": text}}})
    s.writer.web.run = lambda spot, jobs, show=False: [
        {"http": 404, "step": "colunas", "text": body} for _ in jobs
    ]
    finish(s, store, 1)
    s.writer.round()
    s.writer._next = 0
    s.writer.round()
    assert len(noted) == 1 and len(said) == 1
    code, why = noted[0]
    assert code == "TRK-809" and "colunas" in why and "HTTP 404" in why and "sumiu" in why
    assert "sharepoint" not in why and "ana" not in why


def comment(s, store, n, text, ago=60):
    store.update_task(task_of(s, n), {"done_note": text})
    with store.db.tx() as c:
        at = (datetime.now() - timedelta(seconds=ago)).isoformat(timespec="seconds")
        c.execute("UPDATE tasks SET updated_at = ? WHERE id = ?", (at, task_of(s, n)))


def test_comentario_vai_para_o_chamado(cena):
    s, store, lista, said = cena
    web = s.writer.web
    comment(s, store, 1, "Base entregue")
    s.writer.round()
    assert web.calls == []  # ainda aberta: nada sai daqui
    finish(s, store, 1)
    comment(s, store, 1, "Base entregue na pasta", ago=2)
    s.writer.round()
    assert lista[1] == "Concluído" and web.notes == {}  # ainda pode estar escrevendo
    comment(s, store, 1, "Base entregue na pasta")
    s.writer.round()
    s.writer.round()
    assert list(web.notes.values()) == [(1, "Base entregue na pasta")] and web.n == 1
    comment(s, store, 1, "Faltou a aba 2")  # editou: troca, não acumula
    s.writer.round()
    assert list(web.notes.values()) == [(1, "Faltou a aba 2")]
    comment(s, store, 1, "")
    s.writer.round()
    assert web.notes == {} and s.writer.jobs() == [] and said == []


def test_comentario_desligado_antigo_ou_pelo_botao(cena):
    s, store, lista, _ = cena
    web = s.writer.web
    finish(s, store, 1)
    comment(s, store, 1, "Só meu")
    store.db.set_settings({"tickets_write": False})
    s.writer.round()
    assert web.calls == []
    s.configure({"tickets_write": True})  # concluída antes de ligar: não vai sozinha
    s.writer.round()
    assert web.calls == []
    s.writer.push(1)
    s.writer.round()
    assert lista[1] == "Concluído" and list(web.notes.values()) == [(1, "Só meu")]
    comment(s, store, 1, "Mudei depois")
    s.writer.round()
    assert list(web.notes.values()) == [(1, "Só meu")]


def test_lista_sem_comentarios_nao_segura_o_status(cena, monkeypatch):
    s, store, lista, said = cena
    noted = []
    monkeypatch.setattr(listweb.errors, "record", lambda code, detail="", exc=None: noted.append(code))  # fmt: skip
    s.writer.web.fail = "sem comentário"
    finish(s, store, 1)
    comment(s, store, 1, "Oi")
    for _ in range(5):
        s.writer.round()
        s.writer._note_bad = {k: (n, 0.0) for k, (n, _) in s.writer._note_bad.items()}
    assert lista[1] == "Concluído" and s.writer.state == "ok"
    noted = [c for c in noted if c != "TRK-812"]  # a leitura de mentira
    assert noted == ["TRK-813"] and len(said) == 1 and s.writer.jobs() == []
    finish(s, store, 2)
    s.writer.round()
    assert lista[2] == "Concluído"


def test_comentario_de_antes_da_versao_nao_aparece_na_lista(tmp_path):
    from track import db as banco

    todas = banco.MIGRATIONS
    banco.MIGRATIONS = todas[:23]
    try:
        d = Database(tmp_path / "v.db")
        store = Store(d)
        t = store.create_task({"title": "Antiga"})
        store.complete_task(t["id"])
        store.update_task(t["id"], {"done_note": "particular"})
        with d.tx() as c:
            c.execute("INSERT INTO tickets (id, task_id) VALUES (9, ?)", (t["id"],))
        d.close()
    finally:
        banco.MIGRATIONS = todas
    d = Database(tmp_path / "v.db")
    assert d.scalar("SELECT note FROM tickets WHERE id = 9") == "particular"
