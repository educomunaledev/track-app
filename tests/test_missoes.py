"""0.5.0: missões do dia, baú semanal, itens de época e da casinha, retrospectiva do mês."""

import random
from datetime import date, timedelta

import pytest

from track import gamification as gm
from track import pet
from track.store import Invalid


def done_on(store, title, day: date, **extra):
    t = store.create_task({"title": title, **extra})
    with store.db.tx() as c:
        c.execute(
            "UPDATE tasks SET completed_at = ? WHERE id = ?",
            (f"{day.isoformat()}T10:00:00", t["id"]),
        )
    return t


def test_sorteio_e_estavel_e_respeita_o_que_e_possivel():
    d = date(2026, 12, 14)
    a = gm.pick_missions(d, set())
    assert a == gm.pick_missions(d, set())
    assert len(a) == 3
    assert all(gm.MISSION_BY_CODE[c][7] is None for c in a)  # sem tarefas: só as que sempre dá
    full = {m[7] for m in gm.MISSIONS if m[7]}
    many = {tuple(gm.pick_missions(d + timedelta(days=i), full)) for i in range(20)}
    assert len(many) > 3  # muda de um dia para outro
    for codes in many:
        assert not {"d_done3", "d_done5"} <= set(codes)


def test_missoes_pagam_uma_vez_e_bonus_das_tres(store):
    store.db.set_settings(
        {
            "missions_day": {
                "day": date.today().isoformat(),
                "codes": ["d_done3", "d_note", "d_early"],
            }
        }
    )
    m = store.missions()
    assert [i["code"] for i in m["items"]] == ["d_done3", "d_note", "d_early"]
    assert all(i["value"] == 0 for i in m["items"])
    for i in range(3):
        done_on(store, f"T{i}", date.today())  # 10h: conta como "antes das 11h"
    new = store.check_missions()
    assert {n["code"] for n in new} == {"d_done3", "d_early"}
    before = store.wallet()
    assert store.check_missions() == []  # não paga de novo
    store.notebook_create("Nota", "<p>oi</p>", "📄")
    new = store.check_missions()
    assert {n["code"] for n in new} == {"d_note", "d_all"}
    assert store.wallet() == before + 10 + gm.MISSION_BONUS
    assert store.missions()["all_done"]
    assert store.stats()["challenges"] == 0  # missão não conta como desafio (conquista Desafiante)


def test_missoes_do_dia_sao_sorteadas_e_guardadas(store):
    first = store.missions()["items"]
    assert len(first) == 3
    assert store.missions()["items"] == first
    assert store.db.settings()["missions_day"]["day"] == date.today().isoformat()


def test_bau_da_semana(store):
    today = date(2026, 12, 16)  # quarta
    sunday = date(2026, 12, 6)  # semana passada: 06 a 12/12
    ch = store.chest(today)
    assert ch["week"] == sunday.isoformat() and not ch["ready"]
    for i in range(1, 4):  # seg, ter, qua
        done_on(store, f"T{i}", sunday + timedelta(days=i))
    done_on(store, "sab", sunday + timedelta(days=6))  # sábado não conta
    assert store.chest(today)["days"] == 3
    with pytest.raises(Invalid):
        store.chest_open(today)
    done_on(store, "qui", sunday + timedelta(days=4))
    assert store.chest(today)["ready"]
    r = store.chest_open(today, random.Random(1))
    pr = r["prize"]
    if pr["kind"] == "item":
        assert pr["item"] in pet.CHEST_ONLY
        assert store.db.scalar("SELECT 1 FROM pet_items WHERE item = ?", (pr["item"],))
    else:
        assert pr["coins"] in gm.CHEST_COINS
    assert r["chest"]["opened_at"] and not r["chest"]["ready"]
    assert r["chest"]["last"] == pr
    with pytest.raises(Invalid):
        store.chest_open(today)


def test_bau_sem_itens_raros_restantes_paga_mais(store):
    today = date(2026, 12, 16)
    sunday = date(2026, 12, 6)
    for i in range(1, 5):
        done_on(store, f"T{i}", sunday + timedelta(days=i))
    with store.db.tx() as c:
        for it in pet.CHEST_ONLY:
            c.execute("INSERT INTO pet_items (item, bought_at) VALUES (?, '2026-01-01')", (it,))
    pr = store.chest_open(today, random.Random(3))["prize"]
    assert pr == {"week": "2026-12-06", "kind": "coins", "coins": 150}


def test_itens_de_epoca_e_do_bau(store):
    assert pet.seasons(date(2026, 12, 12)) == {"natal"}
    assert "carnaval" in pet.seasons(date(2027, 2, 9))  # terça de Carnaval 2027
    assert "pascoa" in pet.seasons(date(2027, 3, 28))
    assert "junina" in pet.seasons(date(2026, 6, 24))
    assert "halloween" in pet.seasons(date(2026, 10, 31))
    assert pet.seasons(date(2026, 9, 10)) == set()
    cat = {i["id"]: i for i in pet.catalog(date(2026, 9, 10))}
    assert not cat["santa"]["in_season"] and cat["cap"]["in_season"]
    assert cat["gold_crown"]["chest"] and cat["rug_red"]["house"]
    with store.db.tx() as c:
        c.execute(
            "INSERT INTO coin_log (amount, reason, at) VALUES (999, 'teste', '2026-01-01T00:00')"
        )
    with pytest.raises(Invalid, match="baú"):
        store.pet_buy("gold_crown")
    season = pet.seasons(date.today())
    for item, s in pet.SEASON_OF.items():
        if s not in season:
            with pytest.raises(Invalid, match="época"):
                store.pet_buy(item)
            break


def test_enfeite_da_casinha_compra_e_usa(store):
    with store.db.tx() as c:
        c.execute(
            "INSERT INTO coin_log (amount, reason, at) VALUES (500, 'teste', '2026-01-01T00:00')"
        )
    p = store.pet_buy("rug_red")
    assert p["outfit"]["rug"] == "rug_red"
    assert any(s["key"] == "deco" for s in p["slots"])


def test_retrospectiva_do_mes(store, client):
    nov = date(2026, 11, 1)
    done_on(store, "A", nov + timedelta(days=2), due_date="2026-11-10")
    done_on(store, "B", nov + timedelta(days=2))
    done_on(store, "C", nov + timedelta(days=9), due_date="2026-11-05")
    done_on(store, "out", date(2026, 10, 15))
    r = store.month_recap("2026-11", today=date(2026, 12, 12))
    assert r["done"] == 3 and r["prev_done"] == 1
    assert r["with_due"] == 2 and r["on_time"] == 1 and r["on_time_pct"] == 50
    assert r["best_day"] == {"d": "2026-11-03", "n": 2}
    assert r["active_days"] == 2 and r["weekdays"] == 21 and not r["partial"]
    assert client.get("/api/recap?month=2026-11").json()["month"] == "2026-11"
    assert client.get("/api/recap?month=xx").status_code == 400
    assert "chest" in client.get("/api/missions").json()
