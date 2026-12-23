"""0.8.22: demanda designada numa linha das Anotações, ordens do administrador, prazo que anda sozinho
do Radar para o Pendente, limpeza das repetidas e lembrete da equipe marcado para uma pessoa."""

from datetime import date, timedelta

import pytest

from track.db import Database
from track.lines import page_lines
from track.store import Store
from track.team import TeamSync


def make(tmp_path, name):
    s = Store(Database(tmp_path / f"{name}.db"))
    t = TeamSync(s, cache_ttl=0)
    t.join(str(tmp_path / "eq"), name.capitalize())
    said = []
    t.notify = lambda title, body, **kw: said.append((title, body, kw))
    return s, t, t.status()["id"], said


def spin(*teams, n=3):
    for _ in range(n):
        for t in teams:
            t._round(force=True)


def kind(s, tid):
    return s.column(s.task(tid)["column_id"])["kind"]


def day(n):
    return (date.today() + timedelta(days=n)).isoformat()


def cal(*lines):
    """Calendário de uma página: (dia, texto, atributos)."""
    cells = "".join(
        f'<td data-date="{d}"><div class="nb-dn">{int(d[8:])}</div><div {a}>{x}</div></td>' for d, x, a in lines
    )  # fmt: skip
    return f'<table class="nb-cal" data-month="{lines[0][0][:7]}"><tbody><tr>{cells}</tr></tbody></table>'


def shared_page(s, t, content):
    b = s.notebook_book_create("Área")
    p = s.notebook_create("Mês", content, book_id=b["id"])
    t.nb.share_book(b["id"])
    return p["id"]


# ------------------------------------------------ Radar → Pendente → Hoje
def test_prazo_longe_espera_no_radar_e_anda_sozinho(tmp_path):
    s, *_ = make(tmp_path, "edu")
    far = s.create_task({"title": "Longe", "due_date": day(30), "by_date": True})
    near = s.create_task({"title": "Perto", "due_date": day(1), "by_date": True})
    assert kind(s, far["id"]) == "radar" and kind(s, near["id"]) == "normal"
    s.update_task(far["id"], {"due_date": day(1)})
    assert kind(s, far["id"]) == "normal"
    s.update_task(far["id"], {"due_date": day(40)})
    assert kind(s, far["id"]) == "radar"
    s.db.conn.execute("UPDATE tasks SET due_date = ? WHERE id = ?", (day(1), far["id"]))
    s.generate_recurring()  # o dia chegou perto
    assert kind(s, far["id"]) == "normal"


def test_mudar_de_coluna_a_mao_manda(tmp_path):
    s, *_ = make(tmp_path, "edu")
    t = s.create_task({"title": "Longe", "due_date": day(30), "by_date": True})
    col = next(c for c in s.columns() if c["kind"] == "normal")
    s.move_task(t["id"], col["id"], None)
    s.generate_recurring()
    s.update_task(t["id"], {"title": "Outro nome"})
    assert kind(s, t["id"]) == "normal"


# ------------------------------------------------ mudar, trocar, excluir
def test_mudar_o_dia_avisa_ou_nao(tmp_path):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    spin(te, ta)
    rid = te.suggest(ana_id, {"title": "Entrega", "due_date": day(20)})["id"]
    spin(ta, te)
    tid = ta.answer(rid, "accepted")["task_id"]
    spin(ta, te)
    line = {"reqs": [rid], "task": None}
    said.clear()
    te.lines.change({**line, "action": "edit", "fields": {"due_date": day(21)}})
    spin(ta, te)
    assert ana.task(tid)["due_date"] == day(21) and len(said) == 1
    edu.db.set_settings({"tell_edits": False})
    te.lines.change(
        {**line, "action": "edit", "fields": {"due_date": day(1), "notes": "Olhe a aba 2"}}
    )
    spin(ta, te)
    t = ana.task(tid)
    assert t["due_date"] == day(1) and "aba 2" in t["notes"] and len(said) == 1
    assert kind(ana, tid) == "normal"


def test_trocar_quem_faz_e_excluir(tmp_path):
    edu, te, edu_id, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    rafa, tr, rafa_id, _ = make(tmp_path, "rafa")
    spin(te, ta, tr)
    rid = te.suggest(ana_id, {"title": "Entrega", "due_date": day(20), "notes": "Detalhe"})["id"]
    spin(ta, te)
    ta.answer(rid, "accepted")
    spin(ta, te)
    r = te.lines.change({"action": "who", "reqs": [rid], "task": None, "to": [rafa_id]})
    assert len(r["reqs"]) == 1 and r["reqs"] != [rid]
    spin(te, ta, tr)
    assert not ana.tasks()
    got = tr.requests()["inbox"][0]
    assert (got["title"], got["due_date"], got["notes"]) == ("Entrega", day(20), "Detalhe")
    te.lines.change({"action": "drop", "reqs": r["reqs"], "task": None})
    spin(te, tr)
    assert not tr.requests()["inbox"]


def test_mesma_pessoa_duas_vezes_fica_uma(tmp_path):
    _, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    spin(te, ta)
    a, b = (te.suggest(ana_id, {"title": "Entrega", "due_date": day(20)})["id"] for _ in range(2))
    r = te.lines.change({"action": "who", "reqs": [a, b], "task": None, "to": [ana_id]})
    spin(te, ta)
    assert r["reqs"] == [a] and len(ta.requests()["inbox"]) == 1


def test_minha_vira_de_outro_e_volta(tmp_path):
    edu, te, edu_id, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    spin(te, ta)
    t = edu.create_task({"title": "Entrega", "due_date": day(20), "by_date": True})
    r = te.lines.change({"action": "who", "reqs": [], "task": t["id"], "to": [edu_id, ana_id]})
    assert r["task"] == t["id"] and len(r["reqs"]) == 1
    spin(te, ta)
    assert ta.requests()["inbox"][0]["title"] == "Entrega"
    r = te.lines.change({"action": "who", "reqs": r["reqs"], "task": t["id"], "to": [ana_id]})
    assert r["task"] is None and len(r["reqs"]) == 1
    assert edu.task(t["id"])["removed_at"]
    spin(te, ta)
    assert len(ta.requests()["inbox"]) == 1
    r = te.lines.change({"action": "who", "reqs": r["reqs"], "task": None, "to": [edu_id]})
    spin(te, ta)
    assert not ta.requests()["inbox"]
    assert [x["title"] for x in edu.tasks() if not x["removed_at"]] == [
        "Entrega"
    ]  # entrou sem perguntar


# ------------------------------------------------ administrador
def three(tmp_path):
    """Edu designou para Ana; Rafa é administrador."""
    edu, te, edu_id, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    rafa, tr, rafa_id, _ = make(tmp_path, "rafa")
    spin(te, ta, tr)
    te._save_info(admin=rafa_id, admins=[])
    rid = te.suggest(ana_id, {"title": "Entrega", "due_date": day(20)})["id"]
    shared_page(edu, te, cal((day(20), "Entrega", f'class="nb-sent" data-req="{rid}" data-to="Ana" data-owner="{edu_id}"')))  # fmt: skip
    spin(te, ta, tr)
    ta.answer(rid, "accepted")
    spin(ta, te, tr)
    return (edu, te, edu_id), (ana, ta, ana_id), (rafa, tr, rafa_id), rid


def test_administrador_ve_e_muda_a_de_outra_pessoa(tmp_path):
    (edu, te, edu_id), (ana, ta, ana_id), (rafa, tr, rafa_id), rid = three(tmp_path)
    line = {"owner": edu_id, "reqs": [rid], "task": None}
    i = tr.lines.info(line)
    assert i["via"] == edu_id and i["reqs"][0]["title"] == "Entrega"
    r = tr.lines.change({**line, "action": "edit", "fields": {"due_date": day(25)}})
    assert r["later"] and tr.lines.info(line)["reqs"][0]["due_date"] == day(25)  # já vejo como fica
    spin(te, ta, tr)
    assert [t["due_date"] for t in ana.tasks()] == [day(25)]
    r = tr.lines.change({**line, "action": "who", "to": [rafa_id]})
    spin(te, ta, tr)
    assert not ana.tasks()
    assert [t["title"] for t in rafa.tasks()] == ["Entrega"]  # ele mesmo se designou: entra direto
    assert te.lines.info({**line, "reqs": r["reqs"]})["reqs"][0]["peer_nick"] == "Rafa"


def test_quem_nao_e_administrador_nao_muda(tmp_path):
    (edu, te, edu_id), (ana, ta, ana_id), _, rid = three(tmp_path)
    line = {"owner": edu_id, "reqs": [rid], "task": None}
    assert not ta.lines.info(line)["reqs"] and ta.lines.info(line)["inbox"]["status"] == "accepted"
    with pytest.raises(ValueError, match="administradores"):
        ta.lines.change({**line, "action": "drop"})
    # ordem gravada à força na pasta também não vale
    ta.lines._order(edu_id, {"action": "drop", "reqs": [rid], "task": None, "tell": True, "fields": {}, "to": []},
                    {"task": None, "reqs": []})  # fmt: skip
    spin(te, ta)
    assert len(ana.tasks()) == 1
    assert not list((tmp_path / "eq" / "ordens" / edu_id).glob("*.json"))


# ------------------------------------------------ limpeza
def test_le_as_linhas_do_calendario():
    got = page_lines(cal(("2027-01-04", "Entrega &amp; revisão", 'data-to="Ana"'), ("2027-01-05", "<span>Outra</span>", "")))  # fmt: skip
    assert [(x["day"], x["text"], x["to"]) for x in got] == [
        ("2027-01-04", "Entrega & revisão", "Ana"),
        ("2027-01-05", "Outra", ""),
    ]


def test_limpeza_so_marca_a_repetida_e_guarda_o_resto(tmp_path):
    edu, te, edu_id, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    spin(te, ta)
    d = "2030-05-10"
    old, worked, new, alone = (
        te.suggest(ana_id, {"title": x, "due_date": y})["id"]
        for x, y in (("Alfa entrega", "2030-05-07"), ("Beta", "2030-05-08"), ("Alfa entrega", d), ("Gama", d))
    )  # fmt: skip
    newb = te.suggest(ana_id, {"title": "Beta", "due_date": d})["id"]
    spin(ta, te)
    ids = {r: ta.answer(r, "accepted")["task_id"] for r in (old, worked, new, alone, newb)}
    ana.update_task(ids[worked], {"notes": "já comecei"})
    mine = ana.create_task({"title": "Minha", "due_date": d})
    mark = 'class="nb-sent" data-to="Ana" data-owner="{}" data-req="{}"'
    shared_page(edu, te, cal((d, "Alfa entrega", mark.format(edu_id, new)), (d, "Beta", mark.format(edu_id, newb))))  # fmt: skip
    spin(te, ta)
    got = {x["key"]: x for x in ta.lines.repeated()}
    assert set(got) == {f"t{ids[old]}", f"t{ids[worked]}"}
    assert got[f"t{ids[old]}"]["sure"] and not got[f"t{ids[worked]}"]["sure"]
    out = ta.lines.clean(
        [f"t{ids[old]}", f"t{mine['id']}", f"t{ids[alone]}"]
    )  # fora da lista: não tira
    assert out["tasks"] == [ids[old]]
    assert ana.task(ids[old])["removed_at"] and not ana.task(ids[alone])["removed_at"]
    assert not ana.task(mine["id"])["removed_at"]


def test_duas_entregas_do_mes_no_calendario_ficam(tmp_path):
    edu, te, edu_id, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    spin(te, ta)
    days = ("2030-05-07", "2030-05-21")
    ids = [te.suggest(ana_id, {"title": "Alfa", "due_date": x})["id"] for x in days]
    spin(ta, te)
    for r in ids:
        ta.answer(r, "accepted")
    shared_page(edu, te, cal(*((x, "Alfa", f'class="nb-sent" data-to="Ana" data-owner="{edu_id}" data-req="{r}"') for x, r in zip(days, ids, strict=True))))  # fmt: skip
    spin(te, ta)
    assert ta.lines.repeated() == []


def test_pedido_de_limpeza_avisa_uma_vez(tmp_path):
    _, te, edu_id, _ = make(tmp_path, "edu")
    _, ta, ana_id, said = make(tmp_path, "ana")
    spin(te, ta)
    with pytest.raises(ValueError):
        ta.lines.ask_clean()
    te._save_info(admin=edu_id)
    for _ in range(2):
        te.suggest(ana_id, {"title": "Alfa", "due_date": "2030-05-07"})
    spin(ta, te)
    te.lines.ask_clean()
    spin(ta, te)
    assert [k.get("goto") for *_, k in said].count("clean") == 1
    key = [x["key"] for x in ta.lines.repeated()]
    assert ta.lines.clean(key)["asks"] == 1 and not ta.lines.repeated()


# ------------------------------------------------ lembrete com pessoa
def test_lembrete_da_equipe_marcado_para_alguem(tmp_path):
    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, said = make(tmp_path, "ana")
    b = edu.notebook_book_create("Área")
    s = edu.sticky_create({"text": "Pedir acesso", "book_id": b["id"]})
    te.nb.share_book(b["id"])
    spin(te, ta)
    edu.sticky_update(s["id"], {"person": ana_id, "person_nick": "Ana"})
    spin(te, ta)
    got = ana.stickies()[0]
    assert (got["person"], got["person_nick"]) == (ana_id, "Ana")
    assert sum("marcou você" in t for t, *_ in said) == 1
    ana.sticky_update(got["id"], {"text": "Pedir acesso hoje"})
    spin(ta, te, ta)
    assert (
        edu.stickies()[0]["text"] == "Pedir acesso hoje" and edu.stickies()[0]["person"] == ana_id
    )
    assert sum("marcou você" in t for t, *_ in said) == 1


def test_lembrete_versao_antiga_nao_apaga_a_pessoa(tmp_path):
    import json

    edu, te, _, _ = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    b = edu.notebook_book_create("Área")
    edu.sticky_create({"text": "Oi", "book_id": b["id"], "person": ana_id, "person_nick": "Ana"})
    te.nb.share_book(b["id"])
    spin(te, ta)
    f = next((tmp_path / "eq" / "cadernos").glob("*/l-*.json"))
    d = json.loads(f.read_text(encoding="utf-8"))
    d = {k: v for k, v in d.items() if not k.startswith("person")} | {"text": "Oi de novo", "rev": d["rev"] + 1}  # fmt: skip
    f.write_text(json.dumps(d), encoding="utf-8")
    spin(te, ta)
    for s in (edu, ana):
        assert s.stickies()[0]["text"] == "Oi de novo" and s.stickies()[0]["person"] == ana_id
