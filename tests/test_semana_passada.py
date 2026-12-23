"""Destaques da semana passada no Ranking e as reações (0.8.16)."""

from datetime import date, timedelta

import pytest

from test_aconteceu_equipe import dupla

HOJE = date(2026, 12, 22)  # semana passada = 13 a 19/12


def gente(**dias):
    return [{"id": i, "xp_days": x, "done_days": d, "play": True} for i, (x, d) in dias.items()]


def itens(sync, people):
    r = sync.last_week(people, HOJE)
    return {b["key"]: b for b in r["items"]} if r else None


def test_vencedor_e_os_outros_destaques(tmp_path):
    _, te, _, _, _ = dupla(tmp_path)
    p = gente(
        ana=({"2026-12-13": 100, "2026-12-08": 90}, {"2026-12-13": 2, "2026-12-14": 2}),
        bia=({"2026-12-19": 80, "2026-12-08": 10}, {"2026-12-19": 3}),
        caio=({"2026-12-12": 50, "2026-12-20": 999}, {"2026-12-20": 9}),  # fora da semana
    )
    b = itens(te, p)
    assert b["win"] == {"key": "win", "ids": ["ana"], "n": 100, "lead": 20, "row": 2, "react": {},
                        "ref": "w2026-12-13:win"}  # fmt: skip
    assert (b["done"]["ids"], b["done"]["n"]) == (["ana"], 4)
    assert (b["rise"]["ids"], b["rise"]["n"]) == (["bia"], 70)
    assert (b["day"]["ids"], b["day"]["n"], b["day"]["d"]) == (["bia"], 3, "2026-12-19")


def test_empate_sozinho_e_semana_vazia(tmp_path):
    _, te, _, _, _ = dupla(tmp_path)
    um = ({"2026-12-15": 40}, {"2026-12-15": 1})
    b = itens(te, gente(ana=um, bia=um))
    assert b["win"]["ids"] == ["ana", "bia"] and b["win"]["row"] == 1
    assert "day" not in b and "rise" not in b  # 1 tarefa num dia e sem semana anterior
    assert itens(te, gente(ana=um)) is None
    assert itens(te, gente(ana=({}, {}), bia=({}, {}))) is None


def ana_venceu(ana, ta, te):
    dia = (date.today() - timedelta(days=(date.today().weekday() + 1) % 7 + 3)).isoformat()
    with ana.db.tx() as c:
        c.execute("INSERT INTO xp_log (task_id, xp, reason, at) VALUES (NULL, 50, 'x', ?)", (dia + "T10:00",))  # fmt: skip
    ta.publish(force=True)
    te.publish(force=True)


def test_reagir_trocar_e_tirar(tmp_path):
    _, te, ana, ta, avisos = dupla(tmp_path)
    ana_venceu(ana, ta, te)
    avisos.clear()
    eu, ela = te.status()["id"], ta.status()["id"]

    def react(sync):
        return next(b for b in sync.ranking("month")["last"]["items"] if b["key"] == "win")["react"]

    assert te.send_fun(ela, "w_rigged", ref="win")["on"]
    te.publish(force=True)
    ta.check_fun()
    assert react(ta) == {"w_rigged": [eu]}
    te.send_fun(ela, "w_yay", ref="win")  # troca: uma por pessoa
    te.publish(force=True)
    ta.check_fun()
    assert react(ta) == {"w_yay": [eu]} and not avisos  # só visual
    r = te.ranking("week")
    assert not r["fun"] and r["fun_left"]["react"] == 5  # não gasta nem aparece nas do pódio
    assert te.send_fun(ela, "w_yay", ref="win")["on"] is False  # de novo: tira
    assert react(te) == {}
    with pytest.raises(ValueError, match="é seu"):
        ta.send_fun(eu, "w_yay", ref="win")
    with pytest.raises(ValueError, match="mudou"):
        te.send_fun(ela, "w_yay", ref="nada")


def test_brincadeiras_desligadas(tmp_path):
    edu, te, ana, ta, _ = dupla(tmp_path)
    ana_venceu(ana, ta, te)
    edu.db.set_settings({"team_play": False})
    with pytest.raises(ValueError, match="ligue"):
        te.send_fun(ta.status()["id"], "w_yay", ref="win")
    assert te.ranking("week")["last"]["items"][0]["key"] == "win"  # os destaques continuam


def test_vencedor_do_mes_so_na_primeira_semana(tmp_path):
    _, te, _, _, _ = dupla(tmp_path)
    # 31/12 cai depois do último sábado: conta para dezembro mesmo assim
    p = gente(ana=({"2026-12-10": 50}, {}), bia=({"2026-12-02": 40, "2026-12-31": 30}, {}))
    m = next(b for b in te.last_week(p, date(2027, 1, 7))["items"] if b["key"] == "month")
    assert (m["ids"], m["n"], m["lead"], m["ref"]) == (["bia"], 70, 20, "w2026-12-01:month")
    assert te.last_week(p, date(2027, 1, 15)) is None


def test_recordes(tmp_path):
    _, te, _, _, _ = dupla(tmp_path)
    antes = {
        f"2026-{d}": n for d, n in (("11-10", 30), ("11-17", 60), ("11-24", 20), ("12-01", 10))
    }
    feitas = {d: 2 for d in antes}
    p = gente(
        ana=({**antes, "2026-12-15": 61}, {**feitas, "2026-12-15": 3}),
        bia=({"2026-12-08": 5, "2026-12-15": 90}, {}),  # poucas semanas: ainda não é recorde
    )
    r = te.last_week(p, HOJE)
    b = {x["key"]: x for x in r["items"]}["best"]
    assert (b["ids"], b["n"], b["prev"]) == (["ana"], 61, 60) and r["team"] == {"n": 3, "prev": 2}
    p[0]["xp_days"]["2026-12-15"] = 60  # igualou, não bateu
    p[0]["done_days"]["2026-12-15"] = 2
    r = te.last_week(p, HOJE)
    assert "best" not in {x["key"] for x in r["items"]} and r["team"] is None
    p[0]["xp_days"] = {"lixo": "x", "2026-12-15": None}  # arquivo estranho não derruba
    assert te.last_week(p, HOJE)["items"][0]["ids"] == ["bia"]
