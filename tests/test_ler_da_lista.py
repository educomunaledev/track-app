"""0.8.15: os chamados lidos direto da lista, sem Excel. Dados fictícios."""

import json
import time

import pytest

from track.db import Database
from track.listweb import NeedLogin
from track.store import Store
from track.tickets import EVERY_S, OUT, SPREAD_S, TAKE_S, TicketSync

BASE = "https://exemplo.sharepoint.com/sites/x/Lists/A%20B/DispForm.aspx?ID="


def row(n, owner="Silva, Ana", status="Novo", title=None):
    return {"id": n, "title": title or f"T{n}", "owner": owner, "status": status, "priority": "Alta"}  # fmt: skip


class Web:
    def __init__(self, rows):
        self.rows, self.reads, self.fail, self.hidden, self.rested = rows, [], None, 0, 0

    def busy(self):
        return False

    def rest(self):
        self.rested += 1

    def run(self, spot, jobs, show=False, keep=False):
        out = []
        for j in jobs:
            if j["op"] == "check":
                out.append({"ok": True, "can": True})
                continue
            if self.fail == "login":
                raise NeedLogin
            if self.fail:
                return [self.fail]
            stamp = json.dumps(self.rows)
            self.reads.append(j["stamp"])
            if j["stamp"] == stamp:
                out.append({"ok": True, "same": True, "stamp": stamp})
            else:
                out.append({"ok": True, "rows": [dict(r) for r in self.rows], "stamp": stamp,
                            "count": len(self.rows) + self.hidden})  # fmt: skip
        return out


def pc(tmp_path, name, rows, linked=True, who="Silva, Ana"):
    d = tmp_path / "area"
    d.mkdir(exist_ok=True)
    said = []
    store = Store(Database(tmp_path / f"{name}.db"))
    s = TicketSync(store, lambda t, b, task_id=None, kind="": said.append((kind, t, b)),
                   lambda f: pytest.fail("não devia abrir o Excel"))  # fmt: skip
    store.db.set_settings({"tickets_enabled": True, "tickets_path": str(d), "tickets_name": who})
    s.set_list(BASE.replace("/DispForm.aspx?ID=", "/AllItems.aspx"))
    if rows is not None:
        s.writer.web = Web(rows)
    if linked:
        store.db.set_settings({"tickets_linked": "/sites/x/lists/a b"})
    s.said = said
    return s


def opened(s):
    return sorted(t["title"] for t in s.store.tasks() if not t["completed_at"])


def later(s, secs):
    """O tempo passou para este computador."""
    s._quiet -= secs
    s._mine_at -= secs
    s._full_at -= secs
    s._link_next -= secs


def test_le_a_lista_e_os_outros_so_leem_a_pasta(tmp_path):
    rows = [row(1), row(2, "Reis, Bruno"), row(3, status="Concluído")]
    ana, bruno = pc(tmp_path, "a", rows), pc(tmp_path, "b", None, False, "Reis, Bruno")
    ana.round()
    bruno.round()
    assert opened(ana) == ["#1 · T1"] and opened(bruno) == ["#2 · T2"]
    data = json.loads((tmp_path / "area" / OUT).read_text("utf-8"))
    assert data["src"] == "list" and data["closed"] == [3] and data["link"] == BASE
    assert bruno.status()["conn"]["live"] and not bruno.status()["conn"]["mine"]
    ana.round()  # ainda não passou o tempo
    assert len(ana.writer.web.reads) == 1
    later(ana, EVERY_S)
    ana.round()  # nada mudou na lista: só confere
    assert ana.writer.web.reads[-1] and len(ana.writer.web.reads) == 2


def test_um_de_cada_vez_e_outro_assume(tmp_path):
    rows = [row(1)]
    a, b = pc(tmp_path, "a", rows), pc(tmp_path, "b", rows)
    a.round()
    b.round()
    later(b, EVERY_S + 30)
    b.round()
    assert not b.writer.web.reads  # o outro está lendo
    later(b, TAKE_S + SPREAD_S)
    b.round()
    assert b.writer.web.reads and b._mine()
    a._read(str(tmp_path / "area"))
    assert not a._mine()
    later(a, EVERY_S)
    a._quiet = time.monotonic()
    n = len(a.writer.web.reads)
    a.round()
    assert len(a.writer.web.reads) == n and a.writer.web.rested  # fechou a página leve


def test_pedido_de_quem_nao_esta_conectado(tmp_path):
    rows = [row(1)]
    a, b = pc(tmp_path, "a", rows), pc(tmp_path, "b", None, False)
    a.round()
    b.round()
    assert b.ask()["asked"]
    rows.append(row(2))
    a.round()
    assert opened(a) == ["#1 · T1", "#2 · T2"]


def test_excel_de_reserva_nao_disputa(tmp_path):
    a = pc(tmp_path, "a", [row(1)])
    srv = pc(tmp_path, "s", None, False)
    srv.db.set_settings({"tickets_refresh": True})
    a.round()
    later(srv, EVERY_S * 2)
    srv._ts = 0
    srv.round(force=True)  # o reader falharia o teste se abrisse o Excel
    read = []
    srv.reader = lambda f: read.append(f) or {"rows": [row(1), row(9)], "link": BASE}
    (tmp_path / "area" / "c.xlsx").write_bytes(b"x")
    later(srv, 3600)
    data = json.loads((tmp_path / "area" / OUT).read_text("utf-8"))
    data["ts"] -= 3600
    srv._ts = data["ts"]
    (tmp_path / "area" / OUT).write_text(json.dumps(data), "utf-8")
    srv.round()  # ninguém lê a lista há 1 hora: a reserva entra
    assert read
    later(a, EVERY_S)
    a.round()  # e o conectado volta a ler direto
    assert a._mine()


def test_conta_que_ve_so_uma_parte_nao_tira_nada(tmp_path):
    rows = [row(1), row(2), row(3)]
    a, b = pc(tmp_path, "a", rows), pc(tmp_path, "b", [row(1)])
    a.round()
    b.round()
    b.writer.web.hidden = 2
    b.round(force=True)
    assert "TRK-811" in b.link_error and len(opened(b)) == 3
    assert len(json.loads((tmp_path / "area" / OUT).read_text("utf-8"))["tickets"]) == 3


def test_excluido_na_lista_so_sai_depois_de_confirmar(tmp_path):
    rows = [row(1), row(2)]
    a = pc(tmp_path, "a", rows)
    a.round()
    a.data["at"] = "2026-01-01T08:00:00"
    rows.pop()
    a.round(force=True)
    assert len(opened(a)) == 2 and a._stamp == ""
    a._missing = {2: "antes"}
    a.round(force=True)
    assert opened(a) == ["#1 · T1"]


def test_endereco_de_outra_lista_nao_entra(tmp_path):
    a = pc(tmp_path, "a", [row(1, title="Outra coisa"), row(2, title="Nada a ver")])
    a.data = {"tickets": [row(1), row(2)], "link": "", "people": []}
    (tmp_path / "area" / OUT).write_text(json.dumps(a.data | {"ts": 1}), "utf-8")
    a.round()
    assert "TRK-810" in a.link_error and opened(a) == ["#1 · T1", "#2 · T2"]


def test_quem_ja_encerrava_nao_precisa_entrar_de_novo(tmp_path):
    a = pc(tmp_path, "a", [row(1)], linked=False)
    assert not a.direct() and a.connection()["state"] == "new"
    a.db.set_settings({"tickets_write": True})
    a.round()
    assert a._mine() and a.db.settings()["tickets_linked"] == "/sites/x/lists/a b"
    assert a.connection()["state"] == "ok"


def test_login_vencido_espera_e_volta_ao_entrar(tmp_path):
    a = pc(tmp_path, "a", [row(1)])
    a.writer.web.fail = "login"
    a.round()
    assert "TRK-807" in a.link_error and a.connection()["state"] == "error"
    a.writer.web.fail = None
    a.round()
    assert not a._mine()  # esperando a vez
    a.writer.round(show=True)  # Entrar na lista
    assert not a.link_error
    a.round()
    assert a._mine()


def test_ligou_encerrar_sem_nunca_entrar_nao_vira_erro(tmp_path):
    a = pc(tmp_path, "a", [row(1)], linked=False)
    a.db.set_settings({"tickets_write": True})
    a.writer.web.fail = "login"
    a.round()
    assert not a.link_error and not a.direct()
