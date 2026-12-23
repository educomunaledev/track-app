"""0.5.0: modelos de tarefa, tempo gasto por tarefa e busca global (Ctrl+K)."""

from datetime import date, datetime, timedelta

import pytest

from track.store import Invalid


def test_modelos_de_exemplo_e_usar(store):
    tpls = store.templates()
    assert [t["name"] for t in tpls][:2] == ["Fechamento do mês", "Pedido de dados"]
    sexta = date(2026, 12, 11)
    t = store.template_use(tpls[0]["id"], today=sexta)
    assert t["title"] == "Fechamento do mês" and t["priority"] == 2
    assert len(t["checklist"]) == 4 and not any(i["done"] for i in t["checklist"])
    assert t["due_date"] == "2026-12-14"  # sexta + 3 = segunda (pula o fim de semana)
    assert store.template(tpls[0]["id"])["used"] == 1
    t2 = store.template_use(tpls[1]["id"], {"title": "Pedido de dados: vendas"}, today=sexta)
    assert t2["title"] == "Pedido de dados: vendas" and t2["agenda"] == "area"


def test_salvar_tarefa_como_modelo_e_editar(store):
    t = store.create_task({"title": "Relatório semanal", "priority": 2, "tags": ["bi"],
                           "checklist": [{"text": "Atualizar", "done": True}, {"text": "Enviar"}]})  # fmt: skip
    tpl = store.template_from_task(t["id"])
    assert tpl["name"] == "Relatório semanal"
    assert tpl["data"]["checklist"] == [{"text": "Atualizar"}, {"text": "Enviar"}]
    assert tpl["data"]["tags"] == ["bi"]
    tpl = store.template_save(
        {"name": "Semanal", "icon": "📊", "data": {**tpl["data"], "due_in": 1, "today": True}},
        tpl["id"],
    )
    assert tpl["name"] == "Semanal" and tpl["data"]["due_in"] == 1
    new = store.template_use(tpl["id"])
    assert new["plan_date"] == date.today().isoformat()
    assert [g["name"] for g in new["tags"]] == ["bi"]
    with pytest.raises(Invalid):
        store.template_save({"name": "x", "data": {"title": ""}})
    with pytest.raises(Invalid):
        store.template_save({"name": "x", "data": {"title": "a", "priority": 9}})
    store.template_delete(tpl["id"])
    assert all(x["id"] != tpl["id"] for x in store.templates())


def test_cronometro_um_por_vez_e_soma(store):
    a = store.create_task({"title": "A"})
    b = store.create_task({"title": "B"})
    store.timer_start(a["id"])
    assert store.timer()["task_id"] == a["id"]
    assert store.task(a["id"])["timer_on"]
    # finge que começou há 25 minutos
    ago = (datetime.now() - timedelta(minutes=25)).replace(microsecond=0).isoformat()
    with store.db.tx() as c:
        c.execute("UPDATE time_log SET started_at = ? WHERE ended_at IS NULL", (ago,))
    store.timer_start(b["id"])  # ligar outro para o primeiro
    ta = store.task(a["id"])
    assert ta["timer_on"] is None and 24 * 60 <= ta["time_spent"] <= 26 * 60
    assert store.timer()["task_id"] == b["id"]
    store.time_add(a["id"], 30)
    assert store.task(a["id"])["time_spent"] >= 54 * 60
    with pytest.raises(Invalid):
        store.time_add(a["id"], 0)
    store.complete_task(b["id"])  # concluir para o cronômetro
    assert store.timer() is None
    with pytest.raises(Invalid):
        store.timer_start(b["id"])
    entries = store.time_entries(a["id"])
    assert len(entries) == 2
    store.time_delete(entries[0]["id"])
    assert len(store.time_entries(a["id"])) == 1


def test_cronometro_esquecido_conta_no_maximo_16h(store):
    a = store.create_task({"title": "A"})
    store.timer_start(a["id"])
    with store.db.tx() as c:
        c.execute("UPDATE time_log SET started_at = '2026-01-01T09:00:00' WHERE ended_at IS NULL")
    store.timer_stop()
    assert store.task(a["id"])["time_spent"] == 16 * 3600


def test_busca_global(store, client):
    t = store.create_task({"title": "Reunião com o time de vendas", "tags": ["comercial"]})
    store.create_task({"title": "Outra coisa", "notes": "falar sobre a REUNIAO"})
    done = store.create_task({"title": "Reunião antiga"})
    store.complete_task(done["id"])
    store.notebook_create(
        "Ideias",
        "<p>Pauta da <b>reunião</b> de segunda</p><img src='data:image/png;base64,AAAA'>",
        "💡",
    )
    r = store.search("reuniao")
    titles = [x["title"] for x in r["tasks"]]
    assert titles[:2] == ["Reunião com o time de vendas", "Outra coisa"] or set(titles[:2]) == {
        "Reunião com o time de vendas", "Outra coisa"}  # fmt: skip
    assert titles[-1] == "Reunião antiga"  # concluídas por último
    assert r["pages"][0]["title"] == "Ideias" and "reunião" in r["pages"][0]["snippet"]
    assert "base64" not in r["pages"][0]["snippet"]
    assert store.search("comercial")["tasks"][0]["id"] == t["id"]  # acha pela etiqueta
    assert store.search("fechamento")["templates"][0]["name"] == "Fechamento do mês"
    assert store.search("  ") == {
        "tasks": [],
        "pages": [],
        "recurrences": [],
        "templates": [],
        "stickies": [],
    }
    assert client.get("/api/search?q=vendas").json()["tasks"][0]["id"] == t["id"]


def test_api_tempo_e_modelos(client):
    t = client.post("/api/tasks", json={"title": "X"}).json()
    r = client.post(f"/api/tasks/{t['id']}/timer").json()
    assert r["timer_on"]
    assert client.get("/api/state").json()["timer"]["task_id"] == t["id"]
    assert client.post("/api/timer/stop").json()["task"]["timer_on"] is None
    assert (
        client.post(f"/api/tasks/{t['id']}/time", json={"minutes": 15}).json()["time_spent"] >= 900
    )
    tpl = client.post(f"/api/tasks/{t['id']}/template", json={}).json()
    assert client.post(f"/api/templates/{tpl['id']}/use", json={}).json()["title"] == "X"
    assert client.delete(f"/api/templates/{tpl['id']}").json() == {"ok": True}
