"""0.7.11: avisos com adiar, vários cachorros, ossinhos de antes de zerar e conquistas na equipe."""

from datetime import datetime, timedelta

import pytest

from track import aviso, pet, team
from track.reminders import Scheduler
from track.store import Invalid


def quiet(store):
    store.db.set_settings({"summary_enabled": False, "evening_enabled": False})


def lembrete(store, titulo="Exemplo"):
    t = store.create_task({"title": titulo})
    store.add_reminder(t["id"], datetime.now().isoformat(timespec="minutes"))
    return t


def test_aviso_usa_o_cartao_e_cai_no_windows_se_falhar(store):
    quiet(store)
    win, cards = [], []
    s = Scheduler(store, lambda a, b: win.append(a))
    s.popup = lambda item: cards.append(item) or True
    lembrete(store)
    s.tick()
    assert [c["kind"] for c in cards] == ["reminder"] and not win
    s.popup = lambda item: False
    lembrete(store)
    s.tick()
    assert len(win) == 1


def test_responder_o_aviso_vale_uma_vez(store):
    quiet(store)
    s = Scheduler(store)
    gone = []
    s.on_done = gone.append
    t = lembrete(store)
    n = s.tick()[0]
    assert s.waiting() == [n]
    assert s.act(n["id"], "snooze:10")["ok"]
    assert s.act(n["id"], "snooze:10") == {"ok": False}
    assert gone == [n["id"]] and s.waiting() == [] and s.since(0) == []
    novos = [r for r in store.task(t["id"])["reminders"] if not r["sent_at"]]
    assert len(novos) == 1
    falta = datetime.fromisoformat(novos[0]["remind_at"]) - datetime.now()
    assert timedelta(minutes=8) < falta <= timedelta(minutes=10)
    n2 = s.tick(datetime.now() + timedelta(minutes=11))[0]
    assert s.act(n2["id"], "done")["reward"]["xp"] > 0
    assert store.task(t["id"])["completed_at"]


def test_adiar_sem_hora_marca_o_cartao_ate_remarcar(store, client):
    quiet(store)
    s = Scheduler(store)
    t = lembrete(store)
    s.act(s.tick()[0]["id"], "snooze:none")
    assert store.task(t["id"])["remind_paused"]
    assert s.tick(datetime.now() + timedelta(days=3)) == []
    assert "1 com lembrete adiado sem hora" in s.summary_text(datetime.now().date(), {})
    store.snooze(t["id"], 5)
    assert store.task(t["id"])["remind_paused"] is None
    rid = store.task(t["id"])["reminders"][-1]["id"]
    antes = store.task(t["id"])["reminders"][-1]["remind_at"]
    r = client.post(f"/api/reminders/{rid}/snooze", json={"minutes": 10}).json()
    depois = [x["remind_at"] for x in r["reminders"] if not x["sent_at"]]
    assert depois == [
        (datetime.fromisoformat(antes) + timedelta(minutes=10)).isoformat(timespec="minutes")
    ]
    assert client.post(f"/api/reminders/{rid}/snooze", json={"minutes": 5}).status_code == 404
    with pytest.raises(Invalid):
        store.snooze(t["id"], "xx")


def test_varios_lembretes_e_evento_tambem_adiam(store):
    quiet(store)
    s = Scheduler(store)
    ts = [lembrete(store, f"T{i}") for i in range(5)]
    n = s.tick()[0]
    assert sorted(n["task_ids"]) == sorted(t["id"] for t in ts)
    s.act(n["id"], "snooze:5")
    assert all([r for r in store.task(t["id"])["reminders"] if not r["sent_at"]] for t in ts)
    ev = s.push("🗓️ Reunião de exemplo", "Hoje", None, "event")
    s.act(ev["id"], "snooze:60")
    out = s._later(datetime.now() + timedelta(minutes=61), store.db.settings())
    assert [o["title"] for o in out] == ["🗓️ Reunião de exemplo"]
    assert store.db.settings()["notices_later"] == []


def test_desenho_do_cartao_tem_os_botoes():
    it = {
        "id": 1,
        "at": "2026-01-02T10:00",
        "title": "⏰ Lembrete",
        "body": "palavra" * 60,
        "kind": "reminder",
        "task_id": 3,
    }
    img, hits = aviso.draw([it], 1.25, "light")
    assert [h[5] for h in hits] == ["close_x", "done", "later", "open"]
    _, hits = aviso.draw([it], 1.5, "dark", snoozing=1)
    assert [h[5] for h in hits][1:] == [
        "snooze:5",
        "snooze:10",
        "snooze:60",
        "snooze:tomorrow",
        "snooze:none",
    ]
    assert max(h[2] for h in hits) <= (aviso.W + aviso.EDGE) * 1.5  # cabe na largura
    assert img.mode == "RGBA"


def test_varios_cachorros(store, client):
    store.pet_update(name="Paçoca", breed="pug")
    store.db.set_settings({"pet_outfit": {"rug": "none", "head": "none"}})
    p = client.post("/api/pet/dogs").json()
    assert len(p["dogs"]) == 2 and p["dog"] == "2" and p["name"] == "" and p["breed"] != "pug"
    assert p["outfit"] == {"rug": "none"}  # o enfeite da casinha é de todos; a roupa não
    store.pet_update(name="Thor", gender="m")
    p = client.post("/api/pet/dogs/1/use").json()
    assert (p["name"], p["breed"]) == ("Paçoca", "pug") and p["outfit"] == {
        "head": "none",
        "rug": "none",
    }
    assert [d["name"] for d in p["dogs"]] == ["Paçoca", "Thor"]
    while len(store.pet()["dogs"]) < pet.MAX_DOGS:
        store.dog_add()
    with pytest.raises(Invalid):
        store.dog_add()
    for d in ("1", "3", "4"):
        store.dog_remove(d)
    p = store.pet()
    assert [d["name"] for d in p["dogs"]] == ["Thor"] and p["name"] == "Thor" and p["gender"] == "m"
    with pytest.raises(Invalid):
        store.dog_remove("2")
    assert client.post("/api/pet/dogs/9/use").status_code == 404
    client.patch("/api/settings", json={"pets": [], "pet_dog": "7"})  # só pela casinha
    assert store.db.settings()["pet_dog"] == "2"


def coins(store, n, at, reason="conquista"):
    with store.db.tx() as c:
        c.execute("INSERT INTO coin_log (amount, reason, at) VALUES (?, ?, ?)", (n, reason, at))


def test_recupera_ossinhos_de_antes_de_zerar_uma_vez(store, client):
    coins(store, 100, "2026-01-01T10:00")
    coins(store, -30, "2026-01-02T10:00", "compra")
    coins(store, 8, "2026-02-02T10:00")  # depois do recomeço: continua no saldo
    assert store.lost_coins()["amount"] == 0
    store.reset_game("2026-02-01T00:00:00")
    assert store.wallet() == 8
    assert client.get("/api/pet/lost").json() == {"amount": 70}
    r = client.post("/api/pet/recover").json()
    assert r["recovered"] == 70 and r["wallet"] == 78
    assert client.post("/api/pet/recover").status_code == 400 and store.wallet() == 78
    store.db.set_settings({"team_id": "x"})
    assert sum(team.my_card(store)["coin_days"].values()) == 8  # o ranking não vê
    store.reset_game("2099-01-01T00:00:00")  # zerou de novo: volta o saldo, sem dobrar
    assert store.lost_coins()["amount"] == 78


def test_cartao_da_equipe_leva_conquistas_e_os_outros_cachorros(store):
    store.db.set_settings({"team_id": "x"})
    t = store.create_task({"title": "Segredo do título"})
    store.complete_task(t["id"])
    store.dog_add()
    card = team.my_card(store)
    assert card["game"]["done"] == 1 and "first" in card["game"]["ach"]
    assert len(card["pet"]["others"]) == 1
    assert "Segredo" not in str(card["game"])
    g = team.TeamSync._game(card)
    assert next(a for a in g["achievements"] if a["name"] == "Primeira de muitas")["unlocked_at"]
    assert team.TeamSync._game({"nick": "Ana"}) is None


def test_roupa_antiga_vai_para_os_outros_uma_vez(tmp_path):
    """0.8.12: quem comprou antes da 0.8.5 vestia só um cachorro."""
    from track.db import Database
    from track.store import Store

    s = Store(Database(tmp_path / "velho.db"))
    s.dog_add()
    a, b = [d["id"] for d in s.pet()["dogs"]]
    with s.db.tx() as c:
        for item in ("santa_suit", "elf_hat", "collar_spike"):
            c.execute("INSERT INTO pet_items (item, bought_at) VALUES (?, '2026-01-01')", (item,))
    from track import pet as petmod

    slot = {i: petmod.ITEMS[i][1] for i in ("santa_suit", "elf_hat", "collar_spike")}
    s.dog_use(a)
    s.db.set_settings(
        {
            "pet_outfit": {slot["santa_suit"]: "santa_suit", slot["elf_hat"]: "elf_hat"},
            "pets_dressed": False,
        }
    )
    pets = s.db.settings()["pets"]
    for d in pets:
        if d["id"] == b:
            d["outfit"] = {slot["elf_hat"]: "none", slot["collar_spike"]: "collar_spike"}
    s.db.set_settings({"pets": pets})
    dogs = {d["id"]: d["outfit"] for d in Store(s.db).pet()["dogs"]}
    assert dogs[b][slot["santa_suit"]] == "santa_suit"  # estava vazio: ganhou
    assert dogs[b][slot["elf_hat"]] == "none"  # a pessoa tirou: fica sem
    assert dogs[a][slot["collar_spike"]] == "collar_spike"
    # tirou depois: não veste de novo
    s.pet_update(outfit={})
    assert Store(s.db).pet()["outfit"] == {}
