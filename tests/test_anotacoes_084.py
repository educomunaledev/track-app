"""Anotações 0.8.4 (do OneNote): marcas, modelos feitos pela pessoa e @pessoa em página da equipe."""

from track.store import _tagged


def test_marcas_na_ordem_da_pagina(store):
    b = store.notebook_book_create("Reuniões")
    html = (
        '<h1 data-tag="star">Decisões</h1><p>nada</p>'
        '<ul><li data-tag="ask">Quem aprova? <b>Ana</b></li><li data-tag="xx">inválida</li></ul>'
        '<p data-tag="pin">Mandar a ata</p>'
    )
    p = store.notebook_create("Semanal", html, book_id=b["id"])
    store.notebook_create("Sem marca", "<p>oi</p>", book_id=b["id"])
    rows = store.nb_marks()
    assert [r["tag"] for r in rows] == ["star", "ask", "pin"]
    assert rows[1]["text"] == "Quem aprova? Ana" and rows[1]["page"] == p["id"]
    assert [r["n"] for r in rows] == [
        0,
        1,
        3,
    ]  # n = posição entre todos os data-tag (a tela usa querySelectorAll)
    assert rows[0]["book"] == "Reuniões"


def test_marca_aninhada_segue_a_ordem_da_tela():
    assert [m for m, _ in _tagged('<li data-tag="a">x<ul><li data-tag="b">y</li></ul></li>')] == [
        "a",
        "b",
    ]


def test_modelos_da_pessoa(store):
    t = store.nb_template_add("Reunião 1:1", "🗣️", "<h1>Pauta</h1>")
    assert store.nb_templates()[0]["name"] == "Reunião 1:1"
    store.nb_template_add("", "", "<p>x</p>")
    assert [x["id"] for x in store.nb_templates()] == [t["id"], t["id"] + 1]
    store.nb_template_remove(t["id"])
    assert [x["name"] for x in store.nb_templates()] == ["Meu modelo"]


def test_api_marcas_e_modelos(client):
    assert client.get("/api/notebook/marks").status_code == 200
    r = client.post(
        "/api/nb-templates", json={"name": "Ata curta", "icon": "📝", "content": "<p>a</p>"}
    ).json()
    assert client.get("/api/nb-templates").json()[0]["name"] == "Ata curta"
    assert client.delete(f"/api/nb-templates/{r['id']}").status_code == 200
