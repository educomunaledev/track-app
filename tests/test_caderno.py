import pytest

from track.store import Invalid, NotFound


def test_paginas_do_caderno(store):
    a = store.notebook_create("Ideias")
    b = store.notebook_create("Reunião", "<p>pauta</p>")
    assert [p["title"] for p in store.notebook_pages()] == ["Reunião", "Ideias"]  # nova em cima
    assert "content" not in store.notebook_pages()[0]  # a lista não leva o conteúdo inteiro
    p = store.notebook_update(a["id"], {"content": "<h1>Oi</h1>", "paper": "grid", "title": " X "})
    assert (p["content"], p["paper"], p["title"]) == ("<h1>Oi</h1>", "grid", "X")
    with pytest.raises(Invalid):
        store.notebook_update(a["id"], {"paper": "papiro"})
    store.notebook_remove(b["id"])
    assert [p["id"] for p in store.notebook_pages()] == [a["id"]]
    assert [p["id"] for p in store.notebook_pages(removed=True)] == [b["id"]]
    store.notebook_remove(b["id"], False)  # desfazer
    assert len(store.notebook_pages()) == 2
    store.notebook_remove(b["id"])
    assert store.notebook_purge() == 1
    with pytest.raises(NotFound):
        store.notebook_page(b["id"])


def test_caderno_vai_no_backup(store):
    store.notebook_create("Guardar", "<p>texto</p>")
    data = store.export()
    assert data["data"]["notebook"][0]["content"] == "<p>texto</p>"
    store.notebook_purge()
    store.notebook_remove(store.notebook_pages()[0]["id"])
    store.notebook_purge()
    store.import_(data)
    assert store.notebook_pages()[0]["title"] == "Guardar"


def test_api_caderno(client):
    p = client.post("/api/notebook", json={"title": "Nova"}).json()
    assert client.patch(f"/api/notebook/{p['id']}", json={"content": "<p>a</p>"}).status_code == 200
    assert client.get(f"/api/notebook/{p['id']}").json()["content"] == "<p>a</p>"
    assert client.get("/api/notebook").json()[0]["title"] == "Nova"
    client.post(f"/api/notebook/{p['id']}/remove")
    assert client.get("/api/notebook?removed=true").json()[0]["id"] == p["id"]
    assert client.post("/api/notebook/purge", json={"ids": [p["id"]]}).json()["deleted"] == 1


def test_importar_nao_mistura_versoes_de_outra_pagina(store):
    a = store.notebook_create("Daqui", "<p>a</p>")
    b = store.notebook_create("Outra", "<p>b</p>")
    data = store.export()
    for p in (a, b):
        with store.db.tx() as c:
            c.execute(
                "INSERT INTO nb_versions (page_id, title, content, saved_at) VALUES (?, '', 'x', '2026-12-01')",
                (p["id"],),
            )
    # no arquivo, a página b é de outro computador: mesmo número, criada em outra hora
    for row in data["data"]["notebook"]:
        if row["id"] == b["id"]:
            row["created_at"] = "2020-01-01T08:00:00"
    store.import_(data)
    assert len(store.nb_versions(a["id"])) == 1
    assert store.nb_versions(b["id"]) == []
