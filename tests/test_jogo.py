"""0.4.0: ossinhos, desafios que voltam, conquistas novas, loja e armário do mascote."""

import re
import sqlite3
from datetime import date
from pathlib import Path

import pytest

from track import db as dbmod
from track import gamification as gm
from track import pet
from track.store import Invalid


def coins(store, n):
    with store.db.tx() as c:
        c.execute(
            "INSERT INTO coin_log (amount, reason, at) VALUES (?, 'teste', '2026-01-01T00:00')",
            (n,),
        )


def test_concluir_da_ossinhos_e_reabrir_devolve(store):
    t = store.create_task({"title": "A"})
    r = store.complete_task(t["id"])["reward"]
    assert r["coins"] >= 1
    assert store.wallet() == r["wallet"] > 0
    # medalha, missão do dia e desafio ficam (as missões sorteadas mudam com o dia da semana);
    # só os ossinhos da própria tarefa voltam
    task_coins = store.db.scalar(
        "SELECT SUM(amount) FROM coin_log WHERE reason = 'tarefa' AND task_id = ?", (t["id"],)
    )
    kept = r["wallet"] - task_coins
    store.uncomplete_task(t["id"]) if hasattr(store, "uncomplete_task") else store._uncomplete(
        t["id"]
    )
    assert store.wallet() == kept


def test_ossinhos_por_tarefa():
    assert gm.task_coins(15) == 1
    assert gm.task_coins(45) == 3
    assert gm.task_coins(500) == 5
    assert gm.task_coins(0) == 1


def test_periodos():
    assert gm.period_range("week", date(2026, 12, 9))[:2] == ("2026-W50", date(2026, 12, 7))
    key, start, end = gm.period_range("month", date(2026, 12, 9))
    assert (key, start, end) == ("2026-12", date(2026, 12, 1), date(2026, 12, 31))
    assert gm.period_range("month", date(2026, 2, 10))[2] == date(2026, 2, 28)


def test_desafio_completa_uma_vez_por_periodo_e_volta(store):
    today = date.today()
    for i in range(15):
        t = store.create_task({"title": f"T{i}"})
        store.complete_task(t["id"])
    ch = {c["code"]: c for c in store.challenges(today)}
    assert ch["w_done15"]["done_at"] and ch["w_done15"]["times"] == 1
    assert store.check_challenges(today) == []  # não paga de novo na mesma semana
    nxt = {c["code"]: c for c in store.challenges(date.fromordinal(today.toordinal() + 7))}
    assert nxt["w_done15"]["done_at"] is None  # semana que vem começa do zero
    assert nxt["w_done15"]["times"] == 1


def test_codigos_de_conquista_e_desafio_unicos():
    codes = [a[0] for a in gm.ACHIEVEMENTS]
    assert len(codes) == len(set(codes)) >= 30
    assert len({c[0] for c in gm.CHALLENGES}) == len(gm.CHALLENGES)


def test_comprar_precisa_saldo_e_nivel(store):
    with pytest.raises(Invalid, match="faltam"):
        store.pet_buy("cap")
    coins(store, 1000)
    with pytest.raises(Invalid, match="nível"):
        store.pet_buy("wizard")  # nível 6
    p = store.pet_buy("cap")
    assert p["outfit"]["head"] == "cap"  # já veste
    assert p["wallet"] == 1000 - 60 + sum(a["coins"] for a in p["reward"]["achievements"])
    with pytest.raises(Invalid, match="já tem"):
        store.pet_buy("cap")


def test_armario_so_aceita_o_que_tem(store):
    p = store.pet_update(outfit={"head": "cap", "face": "none", "toy": "ball", "xx": "cap"})
    assert p["outfit"] == {"face": "none"}
    coins(store, 100)
    store.pet_buy("ball")
    p = store.pet_update(outfit={"head": "ball", "toy": "ball"})  # item no lugar errado sai
    assert p["outfit"] == {"toy": "ball"}


def test_nome_do_mascote_e_conquista(store):
    p = store.pet_update(name="  Paçoca ")
    assert p["name"] == "Paçoca"
    assert any(a["code"] == "pet_named" for a in p["reward"]["achievements"])
    with pytest.raises(Invalid):
        store.pet_update(name="x" * 30)
    with pytest.raises(Invalid):
        store.pet_update(look=5)  # nível 1 ainda
    with pytest.raises(Invalid):
        store.pet_update(look=-2)


def test_so_o_cachorro(store):
    assert store.pet_update(look=pet.LOOK_BARE)["look"] == -1
    assert store.pet()["look"] == -1  # continua assim ao reabrir
    assert store.pet_update(look=0)["look"] == 0
    js = Path(__file__).parents[1].joinpath("web", "static", "mascot.js").read_text("utf-8")
    assert f"export const BARE = {pet.LOOK_BARE};" in js


def test_todo_item_da_loja_tem_desenho():
    js = Path(__file__).parents[1].joinpath("web", "static", "mascot.js").read_text("utf-8")
    drawn = set(re.findall(r"^  (\w+): \{ slot:", js, re.M))
    assert {i[0] for i in pet.CATALOG} <= drawn


def test_fechar_o_dia_e_exportar_contam(store, client):
    for _ in range(5):
        store.postpone_today()
    assert any(
        a["code"] == "eod5" for a in store.progress_page()["achievements"] if a["unlocked_at"]
    )
    r = client.post("/api/export/file", json={"format": "xlsx", "open": False}).json()
    assert any(a["code"] == "export" for a in r["reward"]["achievements"])


def test_api_loja(client):
    p = client.get("/api/pet").json()
    assert p["wallet"] == 0 and len(p["items"]) == len(pet.CATALOG)
    r = client.post("/api/pet/buy", json={"item": "cap"})
    assert r.status_code == 400
    assert client.patch("/api/pet", json={"name": "Bolt"}).json()["name"] == "Bolt"
    assert client.get("/api/state").json()["progress"]["pet"]["name"] == "Bolt"


def test_quem_ja_usava_ganha_ossinhos_de_boas_vindas(tmp_path):
    f = tmp_path / "v3.db"
    conn = sqlite3.connect(f)
    for n, script in enumerate(dbmod.MIGRATIONS[:3], start=1):
        conn.executescript(script + f"; PRAGMA user_version = {n};")
    conn.execute(
        "INSERT INTO columns (name, color, icon, position, kind) VALUES ('P','#fff','',0,'normal')"
    )
    for i in range(3):
        conn.execute(
            "INSERT INTO tasks (title, column_id, position, created_at, updated_at, completed_at) "
            "VALUES ('t', 1, ?, '2026-12-01T10:00', '2026-12-01T10:00', '2026-12-01T10:00')",
            (i,),
        )
        conn.execute(
            "INSERT INTO xp_log (task_id, xp, reason, at) VALUES (?, 45, 'x', '2026-12-01')",
            (i + 1,),
        )
    conn.execute("INSERT INTO achievements (code, unlocked_at) VALUES ('first', '2026-12-01')")
    conn.commit()
    conn.close()
    d = dbmod.Database(f)
    assert d.scalar("SELECT SUM(amount) FROM coin_log") == 3 * 3 + gm.ach_coins("first")
    d.close()


def test_toda_raca_e_cor_tem_desenho():
    js = Path(__file__).parents[1].joinpath("web", "static", "mascot.js").read_text("utf-8")
    breeds = js[js.index("export const BREEDS") :]
    colors = js[js.index("export const COLORS") : js.index("const TAN")]
    for k, _ in pet.BREEDS:
        assert re.search(rf"^  {k}: \{{ name:", breeds, re.M), k
    for k, _ in pet.COLORS:
        assert re.search(rf"^  {k}: \{{ name:", colors, re.M), k


def test_api_cores_extras(client):
    zero = {"marks": "", "ears": "", "eyes": "", "collar": "", "tag": "", "text": ""}
    assert client.get("/api/pet").json()["extra"] == zero
    r = client.patch("/api/pet", json={"extra": {"marks": "preto", "eyes": "azul"}}).json()["extra"]
    assert r == {**zero, "marks": "preto", "eyes": "azul"}
    r = client.patch("/api/pet", json={"extra": {"ears": "chocolate", "eyes": "roxo"}}).json()
    # cor desconhecida não troca
    assert r["extra"] == {**zero, "marks": "preto", "ears": "chocolate", "eyes": "azul"}
    assert client.patch("/api/pet", json={"extra": {"marks": ""}}).json()["extra"]["marks"] == ""
    assert client.get("/api/state").json()["progress"]["pet"]["extra"]["ears"] == "chocolate"
    assert client.patch("/api/pet", json={"extra": 3}).status_code == 400
    js = Path(__file__).parents[1].joinpath("web", "static", "mascot.js").read_text("utf-8")
    marks = js[js.index("export const MARKS") : js.index("export const EYE_COLORS")]
    eyes = js[js.index("export const EYE_COLORS") :]
    for k, _ in pet.MARK_COLORS:
        assert re.search(rf"^  {k}: \{{ name:", marks, re.M), k
    for k, _ in pet.EYE_COLORS:
        assert re.search(rf"^  {k}: \{{ name:", eyes, re.M), k


def test_api_casinha(client):
    h = client.get("/api/pet").json()["house"]
    assert h == pet.HOUSE_DEFAULT
    r = client.patch("/api/pet", json={"house": {"roof": "azul", "style": "chale"}}).json()["house"]
    assert (r["roof"], r["style"], r["wall"], r["plate"]) == ("azul", "chale", "madeira", True)
    r = client.patch(
        "/api/pet", json={"house": {"wall": "rosa", "plate": False, "roof": "dourado"}}
    ).json()["house"]
    assert (r["roof"], r["wall"], r["plate"]) == (
        "azul",
        "rosa",
        False,
    )  # cor desconhecida não troca
    assert client.patch("/api/pet", json={"house": "x"}).status_code == 400
    client.patch("/api/settings", json={"pet_house": {"roof": "verde"}})
    assert client.get("/api/pet").json()["house"]["roof"] == "azul"
    js = Path(__file__).parents[1].joinpath("web", "static", "pethouse.js").read_text("utf-8")
    for k, _ in pet.HOUSE_ROOFS + pet.HOUSE_WALLS + pet.HOUSE_STYLES:
        assert re.search(rf"\b{k}: ", js), k


def test_api_raca_e_cor(client):
    p = client.get("/api/pet").json()
    assert p["breed"] == "vira" and p["color"] == "" and len(p["breeds"]) == len(pet.BREEDS)
    r = client.patch("/api/pet", json={"breed": "beagle", "color": "chocolate"}).json()
    assert (r["breed"], r["color"]) == ("beagle", "chocolate")
    look = client.get("/api/state").json()["progress"]["pet"]
    assert (look["breed"], look["color"]) == ("beagle", "chocolate")
    assert client.patch("/api/pet", json={"color": ""}).json()["color"] == ""  # volta à cor da raça
    assert client.patch("/api/pet", json={"breed": "dragao"}).status_code == 400
    assert client.patch("/api/pet", json={"color": "verde"}).status_code == 400
    # pelas configurações gerais não troca (só por /api/pet, que valida)
    client.patch("/api/settings", json={"pet_breed": "dragao"})
    assert client.get("/api/pet").json()["breed"] == "beagle"


def test_genero_do_cachorro(client):
    assert (
        client.get("/api/pet").json()["gender"] == ""
    )  # quem já usava não tem gênero até escolher
    assert client.patch("/api/pet", json={"gender": "f"}).json()["gender"] == "f"
    assert client.get("/api/state").json()["progress"]["pet"]["gender"] == "f"
    assert client.patch("/api/pet", json={"gender": "x"}).status_code == 400
    client.patch("/api/settings", json={"pet_gender": "x"})
    assert client.get("/api/pet").json()["gender"] == "f"
    assert client.patch("/api/pet", json={"gender": ""}).json()["gender"] == ""


def test_estilo_das_roupas():
    wear = {"head", "face", "neck", "body"}
    for item, style in pet.WEAR_STYLE.items():
        assert style in {"f", "m"} and pet.ITEMS[item][1] in wear
    for style in ("f", "m"):  # os dois estilos têm opção em todo lugar e já no nível 1
        mine = [pet.ITEMS[i] for i, s in pet.WEAR_STYLE.items() if s == style]
        assert {i[1] for i in mine} == wear and {i[1] for i in mine if i[4] == 1} == wear
    styles = {i["id"]: i["style"] for i in pet.catalog()}
    assert (styles["tutu"], styles["suit"], styles["cap"]) == ("f", "m", "")


def test_casinha_comprada_na_loja(store):
    store.db.set_settings({"pet_house": {}})
    h = store.pet_update(house={"style": "iglu"})["house"]
    assert h["style"] == "classica"  # não comprou: não troca
    with store.db.tx() as c:
        c.execute(
            "INSERT INTO coin_log (amount, reason, ref, at) VALUES (5000, 'teste', '', '2026-01-01')"
        )
        c.execute("INSERT INTO xp_log (xp, reason, at) VALUES (100000, 'teste', '2026-01-01')")
    p = store.pet_buy("house_iglu")
    assert p["house"]["style"] == "iglu"
    assert store.pet_update(house={"style": "chale"})["house"]["style"] == "chale"
    assert store.pet_update(house={"style": "iglu"})["house"]["style"] == "iglu"
    opts = {o["key"]: o for o in store.pet()["house_opts"]["style"]}
    assert opts["iglu"]["owned"] and not opts["foguete"]["owned"]
