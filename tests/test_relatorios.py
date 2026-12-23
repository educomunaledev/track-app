"""Removidas, fim do dia e exportação (Excel/Word)."""

import zipfile
from datetime import date, timedelta
from xml.dom import minidom

from track import office
from track.reminders import Scheduler
from track.store import next_workday


def col(store, kind):
    return store.column_of_kind(kind)["id"]


def test_removidas_restaurar_e_excluir(store):
    a = store.create_task({"title": "A"})
    b = store.create_task({"title": "B"})
    store.remove_task(a["id"])
    store.remove_task(b["id"])
    assert [t["title"] for t in store.tasks()] == []
    assert {t["title"] for t in store.removed_tasks()} == {"A", "B"}
    store.restore_task(a["id"])
    assert [t["title"] for t in store.tasks()] == ["A"]
    assert store.purge_removed([b["id"]]) == 1
    assert store.removed_tasks() == []


def test_concluida_arquivada_nao_vai_para_removidas(store):
    t = store.create_task({"title": "Feita"})
    store.complete_task(t["id"])
    store.archive_task(t["id"])  # o arquivo automático das concluídas antigas
    assert store.removed_tasks() == []


def test_proximo_dia_util():
    assert next_workday(date(2026, 12, 9)) == date(2026, 12, 10)  # quarta → quinta
    assert next_workday(date(2026, 12, 11)) == date(2026, 12, 14)  # sexta → segunda


def test_jogar_para_amanha(store):
    today = date.today()
    hoje = store.create_task({"title": "Hoje", "plan_date": today.isoformat()})
    atrasada = store.create_task(
        {"title": "Atrasada", "due_date": (today - timedelta(days=2)).isoformat()}
    )
    futura = store.create_task(
        {"title": "Futura", "due_date": (today + timedelta(days=5)).isoformat()}
    )
    feita = store.create_task({"title": "Feita", "plan_date": today.isoformat()})
    store.complete_task(feita["id"])
    b = store.day_balance()
    assert {t["title"] for t in b["left"]} == {"Hoje", "Atrasada"} and b["late"] == 1
    assert [t["title"] for t in b["done"]] == ["Feita"]
    r = store.postpone_today()
    assert r["moved"] == 2 and r["to"] == next_workday(today).isoformat()
    assert store.task(hoje["id"])["plan_date"] == r["to"]
    assert store.task(atrasada["id"])["due_date"] < today.isoformat()  # prazo não muda
    assert store.task(futura["id"])["plan_date"] is None
    assert store.day_balance()["left"] == []


def test_aviso_do_fim_do_dia(store):
    sched = Scheduler(store)
    store.create_task({"title": "X", "plan_date": date.today().isoformat()})
    from datetime import datetime

    cedo = datetime.now().replace(hour=10, minute=0)
    tarde = datetime.now().replace(hour=18, minute=5)
    assert not [n for n in sched._evening(cedo, {"evening_time": "18:00"})]
    got = sched._evening(tarde, {"evening_time": "18:00"})
    assert got and got[0]["kind"] == "evening" and "ficaram 1" in got[0]["body"]
    assert sched._evening(tarde, {"evening_time": "18:00"}) == []  # uma vez por dia


def _report(store):
    today = date.today().isoformat()
    store.create_task({"title": "Para hoje <&>", "plan_date": today, "notes": "linha 1\nlinha 2"})
    store.create_task({"title": "Pendente", "tags": ["bi"]})
    store.create_task({"title": "Ideia", "column_id": col(store, "radar")})
    w = store.create_task({"title": "Esperando"})
    store.update_task(w["id"], {"waiting_since": today, "waiting_for": "Fulano"})
    d = store.create_task({"title": "Entregue", "due_date": today})
    store.complete_task(d["id"])
    rm = store.create_task({"title": "Removida"})
    store.remove_task(rm["id"])
    return store.report(7)


def test_relatorio_grupos(store):
    rep = _report(store)
    g = {x["key"]: [t["title"] for t in x["tasks"]] for x in rep["groups"]}
    assert g["today"] == ["Para hoje <&>"]
    assert set(g["pending"]) == {"Pendente", "Esperando"}
    assert g["radar"] == ["Ideia"] and g["waiting"] == ["Esperando"] and g["done"] == ["Entregue"]
    assert rep["stats"]["on_time"] == 1
    assert "Removida" not in str(g)


def test_excel_e_word_validos(store, tmp_path):
    rep = _report(store)
    x = office.write_xlsx(tmp_path / "a.xlsx", rep)
    with zipfile.ZipFile(x) as z:
        names = z.namelist()
        assert "xl/workbook.xml" in names and "xl/worksheets/sheet8.xml" in names
        for n in names:
            if n.endswith(".xml") or n.endswith(".rels"):
                minidom.parseString(z.read(n))  # XML bem formado
        book = z.read("xl/workbook.xml").decode()
        assert book.index('"Resumo"') < book.index('"Por semana"') < book.index('"Tudo"')
        semana = z.read("xl/worksheets/sheet2.xml").decode()  # Por semana
        label = office.week_label(office.week_start(date.today()))
        assert label in semana and "Entregue" in semana
        tudo = z.read("xl/worksheets/sheet3.xml").decode()
        assert "Para hoje &lt;&amp;&gt;" in tudo and ">Semana<" in tudo and label in tudo
    w = office.write_docx(tmp_path / "a.docx", rep, "Relatório da semana")
    with zipfile.ZipFile(w) as z:
        doc = z.read("word/document.xml").decode()
        minidom.parseString(doc)
        assert "Relatório da semana" in doc and "Fulano" in doc and "linha 2" in doc
        assert "Semana de " in doc  # concluídas separadas por semana


def test_api_exportar(client):
    client.post("/api/tasks", json={"title": "Algo"})
    for fmt in ("xlsx", "docx", "json"):
        r = client.post("/api/export/file", json={"format": fmt, "days": 30, "open": False})
        assert r.status_code == 200, r.text
        assert r.json()["name"].endswith("." + fmt)
    assert client.post("/api/export/file", json={"format": "pdf", "open": False}).status_code == 400
    t = client.post("/api/tasks", json={"title": "Tchau"}).json()
    client.post(f"/api/tasks/{t['id']}/remove")
    assert [x["title"] for x in client.get("/api/removed").json()] == ["Tchau"]
    assert client.post("/api/removed/purge", json={}).json()["deleted"] == 1


def test_semana_comeca_no_domingo():
    assert office.week_start(date(2026, 12, 10)) == date(2026, 12, 6)  # quinta -> domingo
    assert office.week_start(date(2026, 12, 6)) == date(2026, 12, 6)  # domingo
    assert office.week_start(date(2026, 12, 12)) == date(2026, 12, 6)  # sábado
    assert office.week_label(date(2026, 12, 27)) == "27/12 a 02/01/2027"
