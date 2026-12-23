"""Status da tarefa, zerar o ranking da equipe e o primeiro acesso."""

import sqlite3
from datetime import date

import pytest

from test_equipe import done_task, make
from track import db as dbmod
from track.store import Invalid


def test_status_da_tarefa(store):
    t = store.create_task({"title": "A"})
    assert (t["status"], t["status_since"]) == ("todo", None)
    today = date.today().isoformat()
    t = store.update_task(t["id"], {"status": "doing"})
    assert (t["status"], t["status_since"]) == ("doing", today)
    t = store.update_task(t["id"], {"status": "waiting", "status_since": "2026-01-05"})
    t = store.update_task(t["id"], {"waiting_for": "TI"})
    assert (t["status"], t["waiting_since"], t["waiting_for"]) == ("waiting", "2026-01-05", "TI")
    # repetir o mesmo status não recomeça a contagem
    assert store.update_task(t["id"], {"status": "waiting"})["status_since"] == "2026-01-05"
    t = store.update_task(t["id"], {"status": "finishing"})
    assert (t["status"], t["waiting_since"], t["waiting_for"]) == ("finishing", None, "")
    assert store.update_task(t["id"], {"status": "todo"})["status_since"] is None
    with pytest.raises(Invalid):
        store.update_task(t["id"], {"status": "outro"})
    assert store.create_task({"title": "B", "status": "doing"})["status"] == "doing"
    # o jeito antigo (chave Aguardando) continua valendo
    assert store.update_task(t["id"], {"waiting": True})["status"] == "waiting"


def test_status_da_equipe(tmp_path):
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    te.join(str(tmp_path / "eq"), "Edu")
    ta.join(str(tmp_path / "eq"), "Ana")
    radar = ana.column_of_kind("radar")["id"]
    ana.create_task({"title": "Minha", "status": "doing"})  # não é da área: não aparece
    ana.create_task({"title": "Painel", "agenda": "area", "status": "waiting"})  # sem dizer quem
    ana.create_task({"title": "Segredo", "agenda": "area", "status": "doing", "tags": ["privado"]})
    ana.create_task({"title": "Ideia", "agenda": "area", "column_id": radar})
    edu.create_task({"title": "Base", "agenda": "area", "status": "finishing"})
    done_task(edu, "Feita")
    ta.publish()
    b = te.status_board()
    assert sorted((t["title"], t["status"]) for t in b["tasks"]) == [
        ("Base", "finishing"),
        ("Ideia", "todo"),  # nasce "A fazer": entra mesmo no Radar
        ("Painel", "waiting"),
    ]
    assert [(p["nick"], p["count"]) for p in b["people"]] == [("Ana", 2), ("Edu", 1)]
    # tarefa nova nasce "A fazer" e entra no farol, até a ideia do Radar (0.7.16)
    ideia = next(t for t in ana.tasks() if t["title"] == "Ideia")
    assert ideia["status_set"] and ideia["status"] == "todo"
    # a de antes e a recorrente (status vazio) entram também, sem escolher nada (0.8.18)
    with ana.db.tx() as c:
        c.execute("UPDATE tasks SET status = '' WHERE id = ?", (ideia["id"],))
    ta.publish(force=True)
    assert ("Ideia", "todo") in [(t["title"], t["status"]) for t in te.status_board()["tasks"]]
    assert ana.update_task(ideia["id"], {"status": "todo"})["status_set"]


def test_zerar_o_ranking_de_todos(tmp_path):
    pasta = tmp_path / "eq"
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    te.join(str(pasta), "Edu")
    ta.join(str(pasta), "Ana")
    for s in (edu, ana):
        for i in range(12):
            done_task(s, f"T{i}")
    ta.publish()
    assert edu.progress()["level"]["level"] > 1 and edu.wallet() > 0
    n = len(edu.tasks(include_archived=True))

    st = te.reset_all()
    assert st["can_reset"] and st["reset"]["by"] == "Edu"
    assert edu.progress()["level"]["xp"] == 0 and edu.wallet() == 0
    assert edu.progress()["streak"] == 0
    assert len(edu.tasks(include_archived=True)) == n  # tarefas ficam
    copia = next((tmp_path / "backups").glob("antes-de-zerar-*.db"))
    assert sqlite3.connect(copia).execute("SELECT COUNT(*) FROM xp_log").fetchone()[0] >= 12

    # a Ana ainda não abriu: já aparece zerada para o Edu, sem mexer no arquivo dela
    ana_row = next(p for p in te.ranking("year")["people"] if p["nick"] == "Ana")
    assert ana_row["pending"] and (ana_row["xp"], ana_row["done"]) == (0, 0)
    assert ana_row["pet"]["level"] == 1
    # a Ana abre: zera sozinha, uma vez só, e não pode zerar os outros
    ta.refresh()
    assert ana.progress()["level"]["xp"] == 0 and ana.wallet() == 0
    with ana.db.tx() as c:
        c.execute("INSERT INTO xp_log (xp, reason, at) VALUES (30, 'x', '2099-01-01T10:00')")
    ta.refresh()
    assert ana.progress()["level"]["xp"] == 30
    assert not ta.status()["can_reset"]
    with pytest.raises(ValueError):
        ta.reset_all()

    # quem entra depois não perde o que tem
    bru, tb = make(tmp_path, "bru")
    done_task(bru, "X")
    tb.join(str(pasta), "Bruno")
    assert bru.progress()["level"]["xp"] > 0


def test_quem_atualiza_depois_mantem_o_que_ganhou_desde_o_recomeco(store):
    velha = done_task(store, "Velha")
    with store.db.tx() as c:
        c.execute("UPDATE xp_log SET at = '2026-01-01T10:00'")
        c.execute("UPDATE coin_log SET at = '2026-01-01T10:00'")
    nova = done_task(store, "Nova")
    store.reopen_task(velha["id"])  # desconto de antes não pode virar dívida
    with store.db.tx() as c:
        c.execute(
            "INSERT INTO coin_log (amount, reason, ref, at) VALUES (-900, 'compra', 'cap', '2099-01-01T10:00')"
        )
    store.reset_game("2026-01-02T00:00:00")
    assert store.progress()["level"]["xp"] == store.task(nova["id"])["xp"] > 0
    assert store.wallet() > 0


def test_reabrir_tarefa_antiga_depois_de_zerar_nao_fica_negativo(store):
    t = done_task(store, "Velha")
    store.reset_game()
    store.reopen_task(t["id"])
    assert store.progress()["level"]["xp"] == 0 and store.wallet() == 0


def test_primeiro_acesso_so_em_banco_novo(tmp_path, client):
    novo = dbmod.Database(tmp_path / "novo.db")
    assert novo.settings()["onboard"] is True
    novo.close()
    # abrir de novo sem terminar ainda mostra; terminou, nunca mais
    novo = dbmod.Database(tmp_path / "novo.db")
    assert novo.settings()["onboard"] is True
    novo.set_settings({"onboard": False})
    novo.close()
    assert dbmod.Database(tmp_path / "novo.db").settings()["onboard"] is False

    # atualização: banco de qualquer versão anterior, mesmo vazio, não mostra
    for v in (1, 4, 12):
        f = tmp_path / f"v{v}.db"
        conn = sqlite3.connect(f)
        conn.executescript(";".join(dbmod.MIGRATIONS[:v]) + f"; PRAGMA user_version = {v};")
        conn.close()
        assert dbmod.Database(f).settings()["onboard"] is False

    # a tela só encerra, nunca religa
    client.patch("/api/settings", json={"onboard": False})
    assert client.patch("/api/settings", json={"onboard": True}).json()["onboard"] is False


def test_zerar_pede_confirmacao(client):
    assert client.post("/api/team/reset", json={}).status_code == 400
