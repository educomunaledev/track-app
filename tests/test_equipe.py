"""Equipe pela pasta compartilhada: dois Tracks gravando e lendo a mesma pasta."""

import json
from datetime import date, datetime, timedelta

import pytest

from track import team as tm
from track.db import Database
from track.store import Invalid, Store
from track.team import TeamSync


def make(tmp_path, name):
    s = Store(Database(tmp_path / f"{name}.db"))
    return s, TeamSync(s, cache_ttl=0)


def done_task(store, title, minutes_ago=30):
    t = store.create_task({"title": title})
    store.complete_task(t["id"])
    old = (datetime.now() - timedelta(minutes=minutes_ago)).isoformat(timespec="minutes")
    with store.db.tx() as c:
        c.execute("UPDATE tasks SET created_at = ? WHERE id = ?", (old, t["id"]))
    return t


def test_dois_tracks_na_mesma_pasta(tmp_path):
    pasta = tmp_path / "area" / "equipe"
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    te.join(str(pasta), "Edu")
    ta.join(str(pasta), "  Ana   Lima ")
    assert sorted(p.name for p in (pasta / "pessoas").glob("*.json")) == sorted(
        [f"{te.status()['id']}.json", f"{ta.status()['id']}.json"]
    )
    done_task(edu, "Relatório")
    done_task(edu, "Painel")
    done_task(ana, "Planilha")
    assert te.publish() and ta.publish()
    assert not te.publish()  # nada mudou: não grava de novo

    r = te.ranking("week")
    assert [(p["nick"], p["pos"], p["me"]) for p in r["people"]] == [
        ("Edu", 1, True),
        ("Ana Lima", 2, False),
    ]
    assert r["people"][0]["done"] == 2 and r["people"][0]["online"]
    assert r["team_done"] == 3
    # o arquivo não leva títulos de tarefas
    raw = (pasta / "pessoas" / f"{te.status()['id']}.json").read_text(encoding="utf-8")
    assert "Relatório" not in raw and "Painel" not in raw

    # sair apaga o meu arquivo; a Ana continua vendo só ela
    te.leave()
    assert [p["nick"] for p in ta.ranking("week")["people"]] == ["Ana Lima"]
    assert te.ranking("week")["people"] == [] and not te.status()["enabled"]


def test_ranking_nao_conta_tarefa_relampago_e_tem_teto(tmp_path):
    s, t = make(tmp_path, "x")
    t.join(str(tmp_path / "eq"), "X")
    done_task(s, "rápida", minutes_ago=0)  # criada e concluída na hora
    assert t.ranking("day")["people"][0]["xp"] == 0
    for i in range(40):
        done_task(s, f"t{i}")
    assert t.ranking("day")["people"][0]["xp"] == tm.CAP_DAY


def test_periodos_e_posicao_com_empate():
    d = date(2026, 12, 16)  # quarta
    assert tm.period_range("week", d) == (date(2026, 12, 13), date(2026, 12, 19))
    assert tm.period_range("month", d) == (date(2026, 12, 1), date(2026, 12, 31))
    assert tm.period_range("month", date(2027, 2, 10))[1] == date(2027, 2, 28)
    assert tm.period_range("year", d) == (date(2026, 1, 1), date(2026, 12, 31))
    rows = [{"xp": 10}, {"xp": 30}, {"xp": 10}, {"xp": 0}]
    tm.place(rows, "xp")
    assert [r["pos"] for r in rows] == [2, 1, 2, 4]


def test_arquivo_quebrado_ou_pasta_ruim(tmp_path):
    s, t = make(tmp_path, "x")
    with pytest.raises(ValueError):
        t.join("pasta-relativa", "X")
    with pytest.raises(ValueError):
        t.join(str(tmp_path / "eq"), "   ")
    t.join(str(tmp_path / "eq"), "X")
    (tmp_path / "eq" / "pessoas" / "lixo.json").write_text("{meio arquivo", encoding="utf-8")
    (tmp_path / "eq" / "pessoas" / "outro.json").write_text(
        json.dumps({"id": "z", "nick": "Zé", "xp_days": {"2026-01-01": "x"}, "format": 99}),
        encoding="utf-8",
    )
    people = t.ranking("year", date(2026, 6, 1))["people"]
    assert sorted(p["nick"] for p in people) == ["X", "Zé"]
    assert next(p for p in people if p["nick"] == "Zé")["newer"]


def test_nome_da_equipe_e_espiar_a_pasta(tmp_path):
    pasta = tmp_path / "eq"
    assert tm.peek(str(pasta)) == {"ok": True, "exists": False, "name": "", "people": 0}
    assert not tm.peek("relativa")["ok"]
    _, te = make(tmp_path, "edu")
    te.join(str(pasta), "Edu", team_name="  Time   de BI ")
    assert te.status()["team_name"] == "Time de BI"
    assert tm.peek(str(pasta)) == {"ok": True, "exists": True, "name": "Time de BI", "people": 1}
    # quem entra depois numa pasta com nome não troca o nome sem querer
    _, ta = make(tmp_path, "ana")
    ta.join(str(pasta), "Ana", team_name="Outro")
    assert ta.status()["team_name"] == "Time de BI"
    # mas qualquer membro pode renomear de propósito, e todos veem
    ta.set_team_name("Dados & BI")
    assert te.ranking("week")["team_name"] == "Dados & BI"
    with pytest.raises(ValueError):
        ta.set_team_name("  ")


def test_quadro_do_colega_respeita_o_que_compartilha(tmp_path):
    edu, te = make(tmp_path, "edu")
    _, ta = make(tmp_path, "ana")
    te.join(str(tmp_path / "eq"), "Edu")
    ta.join(str(tmp_path / "eq"), "Ana")
    hoje = date.today().isoformat()
    edu.create_task({"title": "Painel da área", "agenda": "area", "due_date": hoje})
    edu.create_task({"title": "Médico", "agenda": "me"})
    edu.create_task({"quick": "Segredo #privado", "agenda": "area"})
    edu.cal_event_create({"title": "Reunião geral", "date": hoje, "agenda": "area"})
    edu.cal_event_create({"title": "Dentista", "date": hoje, "agenda": "me"})
    te.publish()
    edu_id = te.status()["id"]

    # padrão: só demandas da área (e nunca #privado); "Hoje" calculado como no Quadro
    p = ta.person(edu_id)
    assert p["share"] == "area" and not p["me"]
    assert [(t["title"], t["col"]) for t in p["tasks"]] == [("Painel da área", "today")]
    assert [e["title"] for e in p["events"]] == ["Reunião geral"]
    raw = next((tmp_path / "eq" / "pessoas").glob(f"{edu_id}.json")).read_text(encoding="utf-8")
    assert "Médico" not in raw and "Segredo" not in raw and "Dentista" not in raw

    te.set_share("all")
    te.publish(force=True)  # a linha de sincronização grava em segundo plano
    assert {t["title"] for t in ta.person(edu_id)["tasks"]} == {"Painel da área", "Médico"}
    assert te.person(edu_id)["me"]  # eu me vejo como a equipe me vê
    te.set_share("rank")
    te.publish(force=True)
    assert ta.person(edu_id)["tasks"] == [] and ta.person(edu_id)["events"] == []
    with pytest.raises(ValueError):
        te.set_share("tudo")
    with pytest.raises(LookupError):
        ta.person("nao-existe")


def test_ranking_por_ossinhos_e_logotipo(tmp_path):
    edu, te = make(tmp_path, "edu")
    te.join(str(tmp_path / "eq"), "Edu")
    done_task(edu, "Relatório")
    r = te.ranking("week", metric="coins")
    assert r["metric"] == "coins" and r["people"][0]["coins"] > 0
    assert r["people"][0]["score"] == r["people"][0]["coins"]
    te.set_team_logo({"emoji": "🦉"})
    assert te.status()["team_logo"] == {"emoji": "🦉"}
    te.set_team_logo({"img": "data:image/png;base64,iVBORw0KGgo="})
    assert te.status()["team_logo"]["img"].startswith("data:image/png")
    with pytest.raises(ValueError):
        te.set_team_logo({"img": "javascript:alert(1)"})
    te.set_team_logo(None)
    assert te.status()["team_logo"] is None


def test_meu_cartao_aparece_na_hora_sem_esperar_a_pasta(tmp_path):
    edu, te = make(tmp_path, "edu")
    te.join(str(tmp_path / "eq"), "Edu")
    te.cache_ttl = 999  # a pasta "não foi relida"
    antes = te.ranking("day")["people"][0]["done"]
    done_task(edu, "Nova")
    assert te.ranking("day")["people"][0]["done"] == antes + 1


def test_demanda_minha_e_da_area(tmp_path):
    edu, te = make(tmp_path, "edu")
    te.join(str(tmp_path / "eq"), "Edu")
    t = edu.create_task({"title": "Relatório do mês", "agenda": "both"})
    assert t["agenda"] == "me" and t["also_area"] == 1
    p = te.person(te.status()["id"])  # padrão "demandas da área": aparece para a equipe
    assert [(x["title"], x["agenda"]) for x in p["tasks"]] == [("Relatório do mês", "both")]
    t = edu.update_task(t["id"], {"agenda": "me"})
    assert t["also_area"] == 0
    te.publish(force=True)
    assert te.person(te.status()["id"])["tasks"] == []
    with pytest.raises(Invalid):
        edu.update_task(t["id"], {"agenda": "outra"})


def test_sugerir_tarefa_aceitar_recusar_adiar(tmp_path):
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    avisos_edu, avisos_ana = [], []
    te.notify = lambda t, b, kind="": avisos_edu.append(t)
    ta.notify = lambda t, b, kind="": avisos_ana.append(t)
    te.join(str(tmp_path / "eq"), "Edu")
    ta.join(str(tmp_path / "eq"), "Ana")
    ana_id = ta.status()["id"]

    with pytest.raises(ValueError):
        te.suggest(ana_id, {"title": "  "})
    with pytest.raises(ValueError):
        te.suggest("ffff00", {"title": "Alguém que não existe"})
    r = te.suggest(
        ana_id,
        {"title": "Revisar o painel", "notes": "a aba 2", "due_date": "2026-12-20", "priority": 1},
    )
    assert r["sent"][0]["status"] == "pending"
    te.suggest(ana_id, {"title": "Mandar a planilha"})
    te.suggest(ana_id, {"title": "Ver o relatório"})

    assert ta.check_mail() == 3 and len(avisos_ana) == 3
    assert ta.check_mail() == 0  # não avisa de novo
    inbox = {x["title"]: x for x in ta.requests()["inbox"]}
    assert ta.requests()["count"] == 3 and inbox["Revisar o painel"]["peer_nick"] == "Edu"

    r = ta.answer(inbox["Revisar o painel"]["id"], "accepted")
    t = ana.task(r["task_id"])
    assert (
        t["title"] == "Revisar o painel"
        and t["due_date"] == "2026-12-20"
        and "Sugerida por Edu" in t["notes"]
    )
    assert ana.column(t["column_id"])["kind"] == "normal"  # com prazo: direto para o Quadro
    ta.answer(inbox["Mandar a planilha"]["id"], "declined", "já foi enviada")
    ta.answer(inbox["Ver o relatório"]["id"], "later")
    with pytest.raises(ValueError):
        ta.answer(inbox["Revisar o painel"]["id"], "declined")
    assert ta.requests()["count"] == 0 and len(ta.requests()["inbox"]) == 1  # adiado fica na lista

    assert te.check_mail() == 3
    st = {x["title"]: x for x in te.requests()["sent"]}
    assert st["Revisar o painel"]["status"] == "accepted"
    assert (
        st["Mandar a planilha"]["status"] == "declined"
        and st["Mandar a planilha"]["reason"] == "já foi enviada"
    )
    assert st["Ver o relatório"]["status"] == "later"
    assert not list(
        (tmp_path / "eq" / "respostas").rglob("*.json")
    )  # quem mandou apaga a resposta lida
    assert (
        len(list((tmp_path / "eq" / "pedidos").rglob("*.json"))) == 1
    )  # só o adiado fica na pasta

    # adiado volta no dia seguinte
    with ana.db.tx() as c:
        c.execute("UPDATE team_requests SET snooze_until = '2000-01-01' WHERE status = 'later'")
    assert ta.check_mail() == 1 and ta.requests()["count"] == 1


def test_sugerir_para_mim_mesmo(tmp_path):
    edu, te = make(tmp_path, "edu")
    te.join(str(tmp_path / "eq"), "Edu")
    me = te.status()["id"]
    te.suggest(me, {"title": "Teste comigo"})
    assert te.check_mail() == 1
    rid = te.requests()["inbox"][0]["id"]
    te.answer(rid, "accepted")
    assert te.check_mail() == 1
    assert te.requests()["sent"][0]["status"] == "accepted"


def test_cachorro_do_colega_leva_casinha_brinquedos_e_jeito(tmp_path):
    edu, te = make(tmp_path, "edu")
    te.join(str(tmp_path / "eq"), "Edu")
    te.set_share("rank")
    with edu.db.tx() as c:
        c.execute("INSERT INTO pet_items (item, bought_at) VALUES ('ball', ''), ('cap', '')")
    edu.pet_update(house={"roof": "azul"}, temper="wild", gender="f")
    p = te.person(te.status()["id"])["pet"]  # o cachorro aparece mesmo compartilhando só o ranking
    assert p["house"]["roof"] == "azul" and p["temper"] == "wild" and p["gender"] == "f"
    assert [t["id"] for t in p["toys"]] == ["ball"]
    with pytest.raises(Invalid):
        edu.pet_update(temper="outro")


def test_reacoes_e_travessuras_no_podio(tmp_path):
    pasta = str(tmp_path / "eq")
    avisos = []
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    ta.notify = lambda t, b, kind="": avisos.append((t, kind))
    te.join(pasta, "Edu")
    ta.join(pasta, "Ana")
    eu, ela = te.status()["id"], ta.status()["id"]
    with pytest.raises(ValueError, match="pódio"):  # ninguém pontuou
        te.send_fun(ela, "clap")
    done_task(ana, "Planilha")
    ta.publish()
    ossos = edu.db.scalar("SELECT COALESCE(SUM(amount), 0) FROM coin_log")

    assert te.send_fun(ela, "clap")["left"]["react"] == tm.FUN_DAY["react"] - 1
    with pytest.raises(ValueError, match="já mandou"):
        te.send_fun(ela, "clap")
    te.publish(force=True)
    assert ta.check_fun() == 1 and ta.check_fun() == 0  # avisa uma vez só
    assert avisos == [("👏 Edu aplaudiu você no pódio", "fun")]

    for _ in range(tm.FUN_DAY["prank"]):
        te.send_fun(ela, "steal")
    with pytest.raises(ValueError, match="já usou"):
        te.send_fun(ela, "bark")
    te.publish(force=True)
    assert (
        ta.check_fun() == tm.FUN_DAY["prank"] == 6 and len(avisos) == 2
    )  # várias juntas = um aviso
    r = ta.ranking("week")
    assert len(r["fun"]) == 7 and {e["from"] for e in r["fun"]} == {eu}
    assert edu.db.scalar("SELECT COALESCE(SUM(amount), 0) FROM coin_log") == ossos

    # quem está na frente apronta com quem está atrás, mas não consigo
    done_task(edu, "a")
    te.publish(force=True)
    ta.send_fun(eu, "bark", "week", "done")
    for args in ((ela, "clap"), ("ffff", "clap"), (eu, "xx")):
        with pytest.raises(ValueError):
            ta.send_fun(*args)

    # desligou: não recebe, não manda e some do pódio de todos
    ana.db.set_settings({"team_play": False})
    ta.publish(force=True)
    with pytest.raises(ValueError, match="prefere não"):
        te.send_fun(ela, "fire")
    with pytest.raises(ValueError, match="ligue"):
        ta.send_fun(eu, "clap")
    assert te.ranking("week")["fun"] == []


def test_brincadeira_velha_ou_estragada_e_ignorada(tmp_path):
    velha = (date.today() - timedelta(days=tm.FUN_DAYS)).isoformat() + "T10:00:00"
    agora = datetime.now().isoformat(timespec="seconds")
    ok = {"id": "a", "to": "b", "kind": "clap", "at": agora}
    assert (
        len(
            tm.recent_fun(
                [ok, {**ok, "at": velha}, {**ok, "kind": "x"}, {**ok, "to": ""}, "lixo", None]
            )
        )
        == 1
    )
    assert tm.recent_fun("lixo") == [] and tm.recent_fun(None) == []


def test_colega_nao_some_quando_a_leitura_falha(tmp_path, monkeypatch):
    pasta = tmp_path / "eq"
    _, te = make(tmp_path, "edu")
    _, ta = make(tmp_path, "ana")
    te.join(str(pasta), "Edu")
    ta.join(str(pasta), "Ana")
    te.grace = 15
    nomes = lambda: sorted(p["nick"] for p in te.ranking("week")["people"])  # noqa: E731
    assert nomes() == ["Ana", "Edu"]
    f = pasta / "pessoas" / f"{ta.status()['id']}.json"
    bom = f.read_text(encoding="utf-8")
    f.write_text("{pela met", encoding="utf-8")  # pego no meio da gravação
    assert nomes() == ["Ana", "Edu"]
    f.unlink()  # sumiu da lista por um instante (troca do arquivo na rede)
    assert nomes() == ["Ana", "Edu"]
    f.write_text(bom, encoding="utf-8")
    assert nomes() == ["Ana", "Edu"]
    # a rede caiu: fica a última leitura, com o aviso
    with monkeypatch.context() as m:

        def caiu(*_):
            raise FileNotFoundError("rede")

        m.setattr(tm.os, "scandir", caiu)
        assert nomes() == ["Ana", "Edu"] and te.error
    # saiu de verdade: some depois da espera
    f.unlink()
    assert nomes() == ["Ana", "Edu"]
    te.grace = 0
    assert nomes() == ["Edu"]
