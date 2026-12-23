"""0.8.0: desconto on fire, retrospectiva do mês e do ano com a equipe, cenário de todos e piadas."""

import json
import re
from datetime import date, datetime, time, timedelta
from itertools import combinations
from pathlib import Path

import pytest

from track import pet, team
from track.db import Database
from track.reminders import Scheduler
from track.store import Invalid, Store
from track.team import TeamSync


def coins(store, n):
    with store.db.tx() as c:
        c.execute("INSERT INTO coin_log (amount, reason, at) VALUES (?, 'teste', '2026-01-01T10:00')", (n,))  # fmt: skip


def done(store, title="x", day=None, quick=False, hour=10):
    t = store.create_task({"title": title})
    store.complete_task(t["id"])
    d = day or date.today()
    end = datetime(d.year, d.month, d.day, hour, 30)
    start = end if quick else end - timedelta(hours=1)
    with store.db.tx() as c:
        c.execute("UPDATE tasks SET created_at = ?, completed_at = ? WHERE id = ?",
                  (start.isoformat(timespec="minutes"), end.isoformat(timespec="minutes"), t["id"]))  # fmt: skip
    return t["id"]


def test_degraus_e_arredondamento():
    assert [pet.fire(n)["pct"] for n in (0, 2, 3, 4, 5, 7, 8, 20)] == [0, 0, 10, 10, 20, 20, 30, 30]
    assert pet.fire(0)["next"] == {"need": 3, "pct": 10}
    assert pet.fire(6)["next"] == {"need": 2, "pct": 30} and pet.fire(8)["next"] is None
    assert pet.sale(45, 10) == 41 and pet.sale(60, 0) == 60 and pet.sale(1, 30) == 1


def test_desconto_cobra_o_preco_da_tela(store, client):
    coins(store, 500)
    ids = [done(store) for _ in range(3)]
    done(store, quick=True)  # relâmpago não conta
    p = client.get("/api/pet").json()
    cap = next(i for i in p["items"] if i["id"] == "cap")
    assert p["fire"]["count"] == 3 and cap["full"] == 60 and cap["price"] == 54
    before = store.wallet()
    store.pet_buy("cap", 54)
    log = store.db.one("SELECT amount FROM coin_log WHERE reason = 'compra' ORDER BY id DESC")
    assert log["amount"] == -54 and store.wallet() >= before - 54
    # reabriu: perdeu o desconto, e a compra com o preço antigo avisa em vez de cobrar mais
    store.reopen_task(ids[0])
    with pytest.raises(Invalid, match="desconto mudou"):
        store.pet_buy("nerd", 54)
    assert client.post("/api/pet/buy", json={"item": "nerd", "price": 54}).status_code == 400


def test_cenario_e_da_casinha_e_vale_para_todos(store):
    with store.db.tx() as c:
        for i in ("park", "cap"):
            c.execute("INSERT INTO pet_items (item, bought_at) VALUES (?, '2026-01-01')", (i,))
    bg = next(i for i, s, *_ in pet.CATALOG if s == "bg")
    with store.db.tx() as c:
        c.execute("INSERT OR IGNORE INTO pet_items (item, bought_at) VALUES (?, '2026-01-01')", (bg,))  # fmt: skip
    store.pet_update(outfit={"bg": bg, "head": "cap"})
    p = store.dog_add()
    assert p["outfit"] == {"bg": bg}  # o novo chega sem roupa, no mesmo cenário
    assert all(d["outfit"].get("bg") == bg for d in p["dogs"])


def test_retrospectiva_do_ano(store, client):
    for i in range(3):
        done(store, f"mar{i}", date(2026, 3, 2 + i), hour=9)
    done(store, "nov", date(2026, 11, 3), hour=15)
    done(store, "antes", date(2025, 5, 5))
    r = store.year_recap(2026, today=date(2026, 12, 18))
    assert r["done"] == 4 and r["prev_done"] == 1 and r["partial"]
    assert r["months"][2] == 3 and r["months"][10] == 1 and len(r["months"]) == 12
    assert r["hour"] == {"h": 9, "n": 3} and r["best_run"] == 3
    j = client.get("/api/recap?year=2026").json()
    assert j["year"] == 2026 and j["team"] is None
    assert client.get("/api/recap?year=1").status_code == 400


def test_retrospectiva_abre_no_ultimo_dia_util(store, client):
    done(store, "nov", date(2026, 11, 10))
    done(store, "dez", date(2026, 12, 10))
    due = lambda d: store.recap_due(d)["month"]  # noqa: E731
    assert due(date(2026, 12, 18)) is None
    assert due(date(2026, 11, 27)) is None and due(date(2026, 11, 30)) == "2026-11"
    assert due(date(2026, 12, 2)) == "2026-11" and due(date(2026, 12, 3)) is None
    assert due(date(2026, 12, 29)) is None and due(date(2026, 12, 30)) == "2026-12"  # 31/12 é folga
    assert client.post("/api/recap/seen", json={"month": "2026-12"}).status_code == 200
    assert due(date(2026, 12, 30)) is None and due(date(2027, 1, 4)) is None
    assert client.post("/api/recap/seen", json={"month": "abc"}).status_code == 400
    store.db.set_settings({"recap_seen": "", "recap_popup": False})
    assert due(date(2026, 12, 30)) is None


def test_equipe_na_retrospectiva_e_piadas(tmp_path):
    def make(n):
        s = Store(Database(tmp_path / f"{n}.db"))
        return s, TeamSync(s, cache_ttl=0)

    (edu, te), (ana, ta) = make("edu"), make("ana")
    pasta = str(tmp_path / "area" / "equipe")
    assert team.recap(te, "month", date.today()) is None  # fora da equipe
    te.join(pasta, "Edu")
    assert team.recap(te, "month", date.today()) is None  # sozinho
    ta.join(pasta, "Ana")
    done(edu)
    done(ana)
    done(ana)
    te.publish(), ta.publish()
    r = team.recap(te, "month", date.today())
    assert r["people"] == 2 and r["done"] == 3 and r["mine"] == 1
    assert r["best_day"] == {"d": date.today().isoformat(), "n": 3}
    assert [s["nick"] for s in r["stars"]] == ["Ana"]
    people = {p["nick"]: p for p in te.ranking("week")["people"]}
    assert people["Ana"]["jokes"]
    ana.db.set_settings({"team_jokes": False})
    ta.publish()
    people = {p["nick"]: p for p in te.ranking("week")["people"]}
    assert not people["Ana"]["jokes"]


# ---------------------------------------------------------------- cena e emoções
STATIC = Path(__file__).parents[1] / "web" / "static"
RATIO = 330 / 250


def box(place, tall=1.0):
    """[esquerda, de baixo, largura] em % da cena -> retângulo, com a altura também em %."""
    x, y, w = place
    return (x, y, x + w, y + w * RATIO * tall)


def share(a, b):
    """Quanto de `a` fica atrás de `b` (0 a 1)."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return max(0, w) * max(0, h) / ((a[2] - a[0]) * (a[3] - a[1]))


def face(dog):
    """O rosto: miolo da metade de cima do cachorro."""
    x0, y0, x1, y1 = box(dog)
    w, h = x1 - x0, y1 - y0
    return (x0 + w * 0.25, y0 + h * 0.5, x1 - w * 0.25, y1 - h * 0.05)


def test_cena_nada_tampa_nada():
    js = (STATIC / "petscene.js").read_text("utf-8")
    places = json.loads(re.search(r"PLACES = JSON\.parse\(`(.+?)`\)", js, re.S).group(1))
    assert sorted(map(int, places)) == list(range(1, 13))
    for n, p in places.items():
        dogs, houses = p["dogs"], p["houses"]
        assert len(dogs) == int(n) and len(houses) == min(int(n), pet.MAX_DOGS)
        assert max(d[2] for d in dogs) - min(d[2] for d in dogs) <= 1, "todos do mesmo tamanho"
        things = {"comedouro": box(p["bowl"], 0.5), "enfeite": box(p["deco"], 1.2)}
        for i, d in enumerate(dogs):
            for j, other in enumerate(dogs):
                # só tampa quem está mais à frente (mais embaixo)
                if i != j and other[1] <= d[1]:
                    assert share(face(d), box(other)) < 0.05, (n, i, j)
            for name, b in things.items():
                assert share(face(d), b) < 0.05, (n, i, name)
                assert share(b, box(d)) < 0.35, (n, i, name)
            if int(n) > 1:
                assert all(share(box(h), box(d, 0.95)) < 0.35 for h in houses), (n, i, "casinha")
        for a, b in combinations(houses, 2):
            assert share(box(a), box(b)) == 0
        for place in [*dogs, *houses, p["bowl"], p["deco"], p["tall"], p["rug"]]:
            assert 0 <= place[0] and place[0] + place[2] <= 101


def test_toda_emocao_tem_desenho_ou_postura():
    core = (STATIC / "core.js").read_text("utf-8")
    life = (STATIC / "petlife.js").read_text("utf-8")
    css = (STATIC / "styles.css").read_text("utf-8")
    kinds = set(re.findall(r'return is\("([\w-]+)"', core))
    assert {"sad", "glad", "m-fire", "m-pride", "m-anx", "m-miss", "m-sleepy"} <= kinds
    for k in kinds:
        assert f".mascot.{k}" in css or f".{k}" in css or f'"{k}"' in life, k


def test_piada_nao_fala_do_trabalho_da_pessoa():
    """Nada sobre desempenho, atraso ou falta: a piada é sorteada e não pode virar saia justa."""
    life = (STATIC / "petlife.js").read_text("utf-8")
    jokes = life[life.index("const JOKES") : life.index("export function petJoke")].lower()
    for word in ("atras", "falt", "prazo", "entreg", "preguiç", "demiti", "chefe"):
        assert word not in jokes, word


def test_coleira_com_nome():
    x = pet.clean_extra({"collar": "azul", "tag": "coracao", "text": "  Rex   do Parque  "})
    assert (x["collar"], x["tag"], x["text"]) == ("azul", "coracao", "Rex do Par")
    assert pet.clean_extra({"collar": "xadrez", "text": 5}, x)["collar"] == "azul"
    js = (STATIC / "mascot.js").read_text("utf-8")
    cores, tags = js[js.index("export const COLLARS") :], js[js.index("const TAGS") :]
    for k, _ in pet.COLLAR_COLORS:
        assert re.search(rf"\b{k}: \[", cores[:900]), k
    for k, _ in pet.COLLAR_TAGS:
        assert re.search(rf"^  {k}: `", tags[:900], re.M), k


def test_casinhas_do_parque_nao_se_tampam():
    js = (STATIC / "parkart.js").read_text("utf-8")
    homes = json.loads(re.search(r"HOMES = JSON\.parse\(`(.*?)`\)", js, re.S).group(1))
    assert len(homes) >= 12
    for (xa, ya, wa), (xb, yb, wb) in combinations(homes, 2):
        # quem está na frente não pode cobrir a porta (meio de baixo) da de trás
        (x1, y1, w1), (x2, y2, w2) = sorted([(xa, ya, wa), (xb, yb, wb)], key=lambda h: h[1])
        over = abs(x1 - x2) < (w1 * 0.5 + w2) / 2 and y2 - w2 < y1
        assert not over, (x1, y1, x2, y2)


def test_todo_cenario_tem_chao():
    ground = (STATIC / "petground.js").read_text("utf-8")
    for k, v in pet.ITEMS.items():
        if v[1] == "bg":
            assert re.search(rf"^  {k}: \{{ y0", ground, re.M), k
    for n in range(1, 11):
        assert re.search(rf"^  {n}: \{{ y0", ground, re.M), n


def test_falas_curtas_e_variadas():
    js = (STATIC / "petsay.js").read_text("utf-8")
    body = js[js.index("export const SAY") : js.index("const used")]
    falas = re.findall(r'"([^"]+)"', body) + [
        f.replace("${n}", "Fulano") for f in re.findall(r"`([^`]+)`", body)
    ]
    assert len(falas) >= 90 and len(set(falas)) == len(falas)  # nada repetido
    assert max(len(f) for f in falas) <= 28, max(falas, key=len)  # cabe no balão pequeno
    for ruim in ("atras", "meta", "produtiv", "falt", "chefe", "demit"):
        assert not [f for f in falas if ruim in f.lower()], ruim


def test_tamanho_das_racas_segue_o_de_verdade():
    js = (STATIC / "dogline.js").read_text("utf-8")
    tall = {
        k: int(v)
        for k, v in re.findall(r"(\w+): (\d+)", re.search(r"const TALL = \{(.*?)\}", js).group(1))
    }
    assert (
        set(tall) == set(pet.BREEDS)
        if isinstance(pet.BREEDS, dict)
        else set(tall) == {b if isinstance(b, str) else b[0] for b in pet.BREEDS}
    )
    grandes, medios, pequenos = (
        ("rottweiler", "dalmata", "husky"),
        ("beagle", "poodle"),
        ("pug", "yorkshire", "spitz", "shihtzu", "pinscher"),
    )
    assert min(tall[g] for g in grandes) > max(tall[m] for m in medios)
    assert min(tall[m] for m in medios) > max(tall[p] for p in pequenos)


def test_todas_as_racas_tem_vista_de_frente_e_de_costas():
    from track import pet

    js = (STATIC / "dogview.js").read_text("utf-8")
    tabela = js[js.index("const TONE") : js.index("};", js.index("const TONE"))]
    racas = set(re.findall(r"(\w+): \[", tabela))
    assert racas == {k for k, _ in pet.BREEDS}


def test_ponte_fica_entre_os_corrimaos():
    js = (STATIC / "parkart.js").read_text("utf-8")
    assert (
        "y: deck.z - 34" in js and "y: deck.z + 1" in js
    )  # corrimão de trás, cachorro, corrimão da frente
    assert "scene.deck.z" in (STATIC / "petpark.js").read_text("utf-8")


def test_humor_tem_cara_e_fala_em_todas_as_telas():
    mood = (STATIC / "petmood.js").read_text("utf-8")
    life = (STATIC / "petlife.js").read_text("utf-8")
    bloco = lambda t, ini: t[t.index(ini) : t.index("};", t.index(ini))]  # noqa: E731
    chaves = lambda t: set(re.findall(r'"?([a-z][\w-]*)"?: ', t))  # noqa: E731
    humores = chaves(bloco(mood, "const MOOD")) - {"sleep"}
    assert len(humores) >= 12
    assert humores - {"m-calm"} <= chaves(bloco(life, "const FACE"))  # tranquilo = só o olho (CSS)
    for nome in ("const REPLY", "const WANT"):
        falas = bloco(mood, nome)
        assert humores - {"wild"} <= chaves(falas), nome
        assert max(map(len, re.findall(r'"([^"]+)"[,\]]', falas))) <= 28
    for tela in ("pethouse", "petvisit", "petpark"):
        js = (STATIC / f"{tela}.js").read_text("utf-8")
        assert "./petmood.js" in js and "petJoke(" in js, tela


def test_item_novo_nao_impede_de_voltar_para_a_versao_anterior(tmp_path):
    s = Store(Database(tmp_path / "t.db"))
    with s.db.tx() as c:
        c.execute("INSERT INTO coin_log (amount, reason, at) VALUES (500, 'x', '2026-01-01')")
    assert s.pet_buy("collar_name")["outfit"]["neck"] == "collar_name"
    # a 0.7.22 procura na lista dela todo item vestido que está na tabela: este não pode estar com o id puro
    assert s.db.scalar("SELECT item FROM pet_items") == "0.8:collar_name"
    with pytest.raises(Invalid):
        s.pet_buy("collar_name")
    assert pet.clean_outfit({"neck": "do_futuro"}, {"do_futuro"}) == {}


def test_boca_fechada_de_cada_raca():
    """Cobertura, cor, linha do lábio e cor do traço: sem isso a boca fechada vira um remendo na língua."""
    traco = (STATIC / "dogtrace.js").read_text("utf-8")
    bocas = re.findall(r'"mouth":(\[[^\]]*\])', traco)
    assert len(bocas) == 11
    assert all(len(json.loads(b)) == 4 and "Q" in json.loads(b)[2] for b in bocas)


def test_retrospectiva_do_simulado_nao_espera_o_fim_do_mes(tmp_path, monkeypatch):
    s = Store(Database(tmp_path / "t.db"))
    t = s.create_task({"title": "x"})
    s.complete_task(t["id"])
    with s.db.tx() as c:
        c.execute("UPDATE tasks SET completed_at = '2026-12-10T10:00'")
    assert s.recap_due(date(2026, 12, 15)) == {"month": None}
    monkeypatch.setenv("TRACK_RECAP_JA", "1")
    assert s.recap_due(date(2026, 12, 15)) == {"month": "2026-12"}


def test_retrospectiva_avisa_no_dia_e_so_repete_se_nao_foi_vista(store, client):
    done(store, "dez", date(2026, 12, 10))
    sched = Scheduler(store)
    msgs = lambda d: [n for n in sched.tick(datetime.combine(d, time(9))) if n["kind"] == "recap"]  # noqa: E731
    assert not msgs(date(2026, 12, 29))
    (n,) = msgs(date(2026, 12, 30))
    assert n["title"] == "✨ Sua retrospectiva de dezembro" and n["month"] == "2026-12"
    assert [i["month"] for i in sched.box()["items"] if i["kind"] == "recap"] == ["2026-12"]
    assert not msgs(date(2026, 12, 30)) and not msgs(date(2026, 12, 31))
    assert len(msgs(date(2027, 1, 4))) == 1 and not msgs(
        date(2027, 1, 5)
    )  # não viu: lembra uma vez
    with store.db.tx() as c:
        c.execute("DELETE FROM sent_notices")
    store.db.set_settings({"recap_seen": "2026-12"})
    assert not msgs(date(2027, 1, 4))
    store.db.set_settings({"recap_seen": "", "notify_off": True})
    assert store.recap_due(date(2026, 12, 30))["month"] is None  # "Nunca" vale para ela também


def test_retrospectiva_espera_a_janela_aparecer_e_a_vista_a_mao_conta(store, client, monkeypatch):
    monkeypatch.setenv("TRACK_RECAP_JA", "1")
    done(store)
    ym = date.today().strftime("%Y-%m")
    sched = client.app.state.scheduler
    sched.visible = lambda: False
    assert client.get("/api/recap/due").json() == {"month": None}
    sched.visible = lambda: True
    assert client.get("/api/recap/due").json() == {"month": ym}
    monkeypatch.delenv("TRACK_RECAP_JA")
    monkeypatch.setattr(client.app.state.store, "recap_due", lambda: {"month": None})
    client.post("/api/recap/seen", json={"month": ym, "manual": True})
    assert store.db.settings()["recap_seen"] == ""  # meio do mês: não gasta a do último dia
    monkeypatch.setattr(client.app.state.store, "recap_due", lambda: {"month": ym})
    client.post("/api/recap/seen", json={"month": ym, "manual": True})
    assert store.db.settings()["recap_seen"] == ym


def test_cada_raca_lembra_a_propria_cor(store):
    store.pet_update(breed="shihtzu", color="branco")
    store.pet_update(extra={"eyes": "azul", "collar": "rosa", "text": "Mel"})
    p = store.pet_update(breed="beagle")
    assert (p["color"], p["extra"]["eyes"]) == ("", "")  # raça nova: a cor típica dela
    assert (p["extra"]["collar"], p["extra"]["text"]) == ("rosa", "Mel")  # a coleira continua
    store.pet_update(color="preto")
    p = store.pet_update(breed="shihtzu")
    assert (p["color"], p["extra"]["eyes"]) == ("branco", "azul")
    assert store.pet_update(breed="beagle")["color"] == "preto"
    assert store.pet_update(breed="pug", color="branco")["color"] == "branco"  # pediu junto: vale
    first = store.pet()["dog"]
    store.dog_add()
    assert store.pet()["coats"] == {}  # cada cachorro com as suas
    store.dog_use(first)
    assert store.pet_update(breed="shihtzu")["color"] == "branco"


def test_retrospectiva_conta_dias_horas_e_extras(store):
    done(store, "a", date(2026, 12, 1), hour=9)
    done(store, "b", date(2026, 12, 2), hour=15)
    t = done(store, "c", date(2026, 12, 2), hour=15)
    with store.db.tx() as c:
        c.execute(
            "UPDATE tasks SET priority = 2, due_date = '2026-12-04', checklist = ? WHERE id = ?",
            ('[{"text": "x", "done": true}, {"text": "y", "done": false}]', t),
        )
        c.execute("INSERT INTO time_log (task_id, started_at, ended_at, seconds) VALUES (?, '2026-12-02T14:00', '2026-12-02T15:00', 3600)", (t,))  # fmt: skip
        c.execute("INSERT INTO pet_items (item, bought_at) VALUES ('0.8:collar_name', '2026-12-03T10:00')")  # fmt: skip
    r = store.month_recap("2026-12", today=date(2026, 12, 10))
    assert r["days"] == {"2026-12-01": 1, "2026-12-02": 2}
    assert r["week"] == [0, 0, 1, 2, 0, 0, 0] and (r["hours"][9], r["hours"][15]) == (1, 2)
    assert (r["checks"], r["early"], r["high"], r["worked"]) == (1, 1, 1, 3600)
    assert r["bought"] == ["Coleira com nome"]
    assert (r["first"]["title"], r["last"]["title"]) == ("a", "c")
    assert store.month_recap("2020-01")["first"] is None


def test_periodo_da_retrospectiva(store):
    """Dos 2 últimos dias do mês aos 2 primeiros do seguinte, esticado até os dias úteis."""
    on = lambda *d: store.recap_window(date(*d))["month"]  # noqa: E731
    assert on(2026, 12, 28) is None and on(2026, 12, 29) == "2026-12"  # 31/12 é folga
    assert on(2027, 1, 1) == on(2027, 1, 5) == "2026-12" and on(2027, 1, 6) is None  # 1/1 é sexta
    assert on(2026, 9, 28) is None and on(2026, 9, 29) == on(2026, 10, 2) == "2026-09"
    assert on(2026, 10, 3) is None
    assert on(2026, 5, 27) is None and on(2026, 5, 28) == "2026-05"  # acaba no domingo
    assert store.recap_month(date(2026, 12, 29), ready=False) is None  # sem entrega, sem convite
    done(store, "dez", date(2026, 12, 10))
    assert store.recap_month(date(2026, 12, 29), ready=False) == "2026-12"
    assert store.recap_month(date(2026, 12, 29)) is None  # abre sozinha só no último dia útil
    assert store.recap_month(date(2026, 12, 30)) == "2026-12"


def test_roupa_comprada_veste_todos_os_cachorros(store):
    coins(store, 1000)
    store.dog_add()
    store.dog_add()
    p = store.pet_buy("cap")
    assert all(d["outfit"].get("head") == "cap" for d in p["dogs"])
    assert len(p["dogs"]) == 3
