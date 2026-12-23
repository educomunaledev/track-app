"""0.7.22: chamados ligados sozinhos sem brigar com o manual; um computador só atualiza."""

import json
import time

import pytest

from test_chamados import line, person, sheet
from test_compartilhar import make
from track import tickets
from track.reminders import Scheduler
from track.tickets import OUT, TicketError, TicketSync


@pytest.fixture
def area(tmp_path):
    d = tmp_path / "area"
    d.mkdir()
    (d / "chamados.xlsx").write_bytes(b"x")
    return d


def team_of_two(tmp_path, area):
    sa, ta, ana, _ = make(tmp_path, "ana")
    sc, tc, caio, said = make(tmp_path, "caio")
    ta.admin_action("claim")
    sa.db.set_settings({"tickets_enabled": True, "tickets_path": str(area)})
    ta.refresh()
    ta.admin_action("ticket", caio, "Reis, Caio")
    return sa, ta, ana, sc, tc, caio, said


def sync(*teams):
    for t in teams:
        t.refresh()
        t.check_tickets()


def info(tmp_path):
    return json.loads((tmp_path / "eq" / "equipe.json").read_text("utf-8"))


def conf(store):
    st = store.db.settings()
    return st["tickets_enabled"], st["tickets_path"]


def test_nome_do_admin_liga_os_chamados_uma_vez(tmp_path, area):
    sa, ta, _, sc, tc, caio, said = team_of_two(tmp_path, area)
    sync(ta, tc)
    assert info(tmp_path)["tickets_dir"]["path"].startswith(
        ".."
    )  # serve com outra letra de unidade
    assert conf(sc) == (True, str(area)) and not sc.db.settings()["tickets_refresh"]
    assert sum("entram no Quadro" in t for t, _ in said) == 1
    TicketSync(sa, reader=lambda f: sheet(line(7, "Base", "Reis, Caio")))._refresh(str(area))
    tk = TicketSync(sc)
    tk.round()
    tk.round()
    assert [t["title"] for t in sc.tasks()] == ["#7 · Base"]  # nada em dobro
    tc.publish(force=True)
    ta.refresh()
    assert ta.ticket_team()["team"][0]["on"] is True

    # a pessoa desligou: não volta sozinho, nem com o nome trocado
    tk.configure({"tickets_enabled": False})
    ta.admin_action("ticket", caio, "Reis, Caio M")
    sync(ta, tc, tc)
    assert conf(sc)[0] is False

    # ligou de novo à mão; a pasta mudou: vai junto, porque foi o Track que pôs
    tk.configure({"tickets_enabled": True})
    (tmp_path / "nova").mkdir()
    sa.db.set_settings({"tickets_path": str(tmp_path / "nova")})
    sync(ta, tc)
    assert conf(sc) == (True, str(tmp_path / "nova"))


def test_o_que_a_pessoa_fez_a_mao_fica(tmp_path, area):
    sa, ta, _, sc, tc, _, said = team_of_two(tmp_path, area)
    own = tmp_path / "outra"
    own.mkdir()
    TicketSync(sc).configure({"tickets_enabled": True, "tickets_path": str(own)})
    sync(ta, tc, tc)
    assert conf(sc) == (True, str(own)) and not any("entram" in t for t, _ in said)
    # ligou e ainda não pôs a pasta: só completa
    sc.db.set_settings({"tickets_path": "", "tickets_dir_id": ""})
    sync(tc)
    assert conf(sc) == (True, str(area))


def test_pasta_fora_do_ar_tenta_depois_e_dois_admins_nao_brigam(tmp_path, area):
    sa, ta, ana, sc, tc, caio, _ = team_of_two(tmp_path, area)
    sync(ta)
    area.rename(tmp_path / "sumiu")
    sync(tc)
    assert conf(sc)[0] is False and not sc.db.settings()["tickets_dir_id"]
    (tmp_path / "sumiu").rename(area)
    sync(tc)
    assert conf(sc)[0] is True
    ta.admin_action("grant", caio)
    own = tmp_path / "outra"
    own.mkdir()
    TicketSync(sc).configure({"tickets_path": str(own)})
    before = info(tmp_path)["tickets_dir"]
    sync(tc, ta, tc, ta)
    assert info(tmp_path)["tickets_dir"] == before and before["by_id"] == ana
    assert conf(sa) == (True, str(area)) and conf(sc) == (True, str(own))


def test_segundo_computador_so_liga_confirmando_e_o_outro_para(tmp_path, area, monkeypatch):
    host = {"v": "SERVIDOR"}
    monkeypatch.setattr(tickets.socket, "gethostname", lambda: host["v"])
    read = lambda f: sheet(line(1))  # noqa: E731
    a, sa, said = person(tmp_path, area, "a", "Silva, Ana", read)
    a.configure({"tickets_refresh": False})
    assert "taken" not in a.configure({"tickets_refresh": True})
    first = json.loads((area / OUT).read_text("utf-8"))
    assert first["uid"] and first["since"] > 0 and a.other() == ""

    host["v"] = "NOTEBOOK"
    b, sb, _ = person(tmp_path, area, "b", "Silva, Ana", read)
    sb.db.set_settings({"tickets_refresh": False})
    r = b.configure({"tickets_refresh": True})  # sem querer
    assert r["taken"] == {"by": "SERVIDOR", "active": True} and not r["refresh"]
    assert json.loads((area / OUT).read_text("utf-8")) == first
    assert b.status()["other"] == "SERVIDOR"

    time.sleep(0.02)
    r = b.configure({"tickets_refresh": True, "force": True})
    assert r["refresh"] and "taken" not in r
    host["v"] = "SERVIDOR"
    a.round(force=True)
    assert not sa.db.settings()["tickets_refresh"]
    assert "parou" in said[-1][1] and "NOTEBOOK" in said[-1][2]
    host["v"] = "NOTEBOOK"
    b.round(force=True)
    assert sb.db.settings()["tickets_refresh"]


def test_dois_usuarios_no_mesmo_servidor_sao_diferentes(tmp_path, area):
    read = lambda f: sheet(line(1))  # noqa: E731
    a, *_ = person(tmp_path, area, "a", "Silva, Ana", read)
    a.round(force=True)
    b, sb, _ = person(tmp_path, area, "b", "Silva, Ana", read)
    sb.db.set_settings({"tickets_refresh": False})
    assert b.configure({"tickets_refresh": True})["taken"]


def test_aviso_de_chamado_tem_chave_propria(tmp_path):
    sa, *_ = make(tmp_path, "ana")
    s = Scheduler(sa)
    sa.db.set_settings({"notify_team": False})
    assert s.silent("ticket")  # quem já tinha desligado continua sem ver
    sa.db.set_settings({"notify_tickets": True})
    assert not s.silent("ticket") and s.silent("team")


def test_botao_atualizar_pede_ao_outro_computador(tmp_path, area, monkeypatch):
    host = {"v": "SERVIDOR"}
    monkeypatch.setattr(tickets.socket, "gethostname", lambda: host["v"])
    now = {"v": sheet(line(1)), "n": 0}

    def read(_):
        now["n"] += 1
        if isinstance(now["v"], Exception):
            raise now["v"]
        return now["v"]

    a, *_ = person(tmp_path, area, "a", "Silva, Ana", read)
    b, sb, _ = person(tmp_path, area, "b", "Silva, Ana")
    a.ask()  # este computador atualiza: faz aqui mesmo
    assert now["n"] == 1 and not (area / tickets.ASK).exists()
    a.round()
    assert now["n"] == 1

    host["v"] = "NOTEBOOK"
    r = b.ask()
    assert r["asked"] == "SERVIDOR" and now["n"] == 1
    now["v"] = sheet(line(1), line(2))
    host["v"] = "SERVIDOR"
    a.round()
    a.round()
    assert now["n"] == 2  # atende na hora, uma vez só
    b.round()
    assert b.status()["open"] == 2
    a2, *_ = person(tmp_path, area, "a", "Silva, Ana", read)
    a2.round()
    assert now["n"] == 2  # abriu de novo: o pedido antigo já foi atendido

    # falhou lá: os outros veem o motivo, e um pedido novo tenta outra vez sem esperar
    now["v"] = TicketError("TRK-802")
    b.ask()
    a.round()
    a.round()
    assert now["n"] == 3
    b.round()
    assert "SERVIDOR" in b.status()["error"] and "TRK-802" in b.board()["error"]
    assert b.status()["failed_at"] > 0
    now["v"] = sheet(line(1))
    b.ask()
    a.round()
    b.round()
    assert now["n"] == 4 and b.status()["error"] == "" and not b.board()["late"]


def test_tropeco_nao_para_o_automatico_por_dez_minutos(tmp_path, area):
    """Uma falha só tenta de novo em 2 min; a que se repete espera 10; deu certo, zera."""
    s, *_ = person(tmp_path, area, "a", "Silva, Ana", lambda f: sheet())
    ok = {"v": False}

    def read(_):
        if not ok["v"]:
            raise TicketError("TRK-802")
        return sheet(line(1))

    s.reader = read
    waits = []
    for good in (False, False, True, False):
        ok["v"] = good
        s._refresh(str(area))
        waits.append(round(max(0, s._next - time.time()) / 60))
    assert waits == [2, 10, 0, 2]

    # sem ninguém clicar: passou a hora, a volta seguinte atualiza
    ok["v"] = True
    s._next = 0.0
    f = area / OUT
    f.write_text(json.dumps({**json.loads(f.read_text("utf-8")), "ts": time.time() - 121}), "utf-8")
    s.round()
    assert time.time() - json.loads(f.read_text("utf-8"))["ts"] < 5
