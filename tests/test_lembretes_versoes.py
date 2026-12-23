"""0.7.16: lembretes (post-its) nas Anotações e versões anteriores das páginas."""

from datetime import datetime, timedelta

import pytest

from track.store import Invalid, NotFound


def test_lembrete_criar_editar_remover(store):
    a = store.sticky_create({"text": "Ligar para o fornecedor", "color": "pink"})
    b = store.sticky_create({"text": "Mandar a planilha", "date": "2026-12-18"})
    assert a["color"] == "pink" and b["color"] == "yellow" and b["date"] == "2026-12-18"
    assert [s["id"] for s in store.stickies()] == [b["id"], a["id"]]  # o novo entra na frente
    store.sticky_update(b["id"], {"done": True})
    assert [s["id"] for s in store.stickies()] == [a["id"], b["id"]]  # feito vai para o fim
    assert store.sticky_update(a["id"], {"color": "xx"})["color"] == "yellow"
    with pytest.raises(Invalid):
        store.sticky_update(a["id"], {"date": "31/12"})
    store.sticky_remove(a["id"])
    assert [s["id"] for s in store.stickies()] == [b["id"]]
    store.sticky_remove(a["id"], False)
    assert len(store.stickies()) == 2
    with pytest.raises(NotFound):
        store.sticky_update(999, {"text": "x"})


def test_lembretes_vao_no_backup(store):
    store.sticky_create({"text": "Não esquecer"})
    data = store.export()
    assert data["data"]["stickies"][0]["text"] == "Não esquecer"
    store.sticky_remove(store.stickies()[0]["id"])
    store.import_(data)
    assert store.stickies()[0]["text"] == "Não esquecer"


def _age(store, pid, minutes):
    old = (datetime.now() - timedelta(minutes=minutes)).isoformat(timespec="minutes")
    with store.db.tx() as c:
        c.execute("UPDATE notebook SET updated_at = ? WHERE id = ?", (old, pid))


def test_versoes_guardam_o_texto_antes_de_apagar(store):
    p = store.notebook_create("Projeto", "<p>começo</p>")
    store.notebook_update(p["id"], {"content": "<p>começo e meio</p>"})
    assert len(store.nb_versions(p["id"])) == 1  # primeira mudança: guarda como estava
    store.notebook_update(p["id"], {"content": "<p>começo, meio e fim</p>"})
    assert len(store.nb_versions(p["id"])) == 1  # escrevendo sem parar: não guarda a cada tecla
    _age(store, p["id"], 6)  # parou 6 min e voltou a escrever
    store.notebook_update(p["id"], {"content": "<p>outra coisa</p>"})
    vs = store.nb_versions(p["id"])
    assert len(vs) == 2 and vs[0]["preview"] == "começo, meio e fim"
    longo = "<p>" + "texto importante " * 40 + "</p>"
    store.notebook_update(p["id"], {"content": longo})
    store.notebook_update(p["id"], {"content": "<p></p>"})  # apagou quase tudo de uma vez
    vs = store.nb_versions(p["id"])
    assert vs[0]["preview"].startswith("texto importante")
    # voltar: a de agora também vira versão
    page = store.nb_version_restore(vs[0]["id"])
    assert "texto importante" in page["content"]
    assert store.nb_versions(p["id"])[0]["size"] == len("<p></p>")


def test_versoes_tem_limite_e_somem_com_a_pagina(store):
    p = store.notebook_create("Diário", "<p>0</p>")
    for i in range(1, store.NB_VER_KEEP + 6):
        _age(store, p["id"], 10)
        store.notebook_update(p["id"], {"content": f"<p>{i}</p>"})
    assert len(store.nb_versions(p["id"])) == store.NB_VER_KEEP
    store.notebook_remove(p["id"])
    store.notebook_purge([p["id"]])
    assert store.db.scalar("SELECT COUNT(*) FROM nb_versions") == 0


def test_api_lembretes_e_versoes(client):
    s = client.post("/api/stickies", json={"text": "Reunião às 15h", "color": "blue"}).json()
    assert client.patch(f"/api/stickies/{s['id']}", json={"done": True}).json()["done"] == 1
    assert client.post(f"/api/stickies/{s['id']}/remove").json()["removed_at"]
    assert client.get("/api/stickies").json() == []
    client.post(f"/api/stickies/{s['id']}/restore")
    assert len(client.get("/api/stickies").json()) == 1
    p = client.post("/api/notebook", json={"title": "A", "content": "<p>um</p>"}).json()
    client.patch(f"/api/notebook/{p['id']}", json={"content": "<p>dois</p>"})
    vs = client.get(f"/api/notebook/{p['id']}/versions").json()
    assert vs[0]["preview"] == "um"
    assert client.get(f"/api/nb-versions/{vs[0]['id']}").json()["content"] == "<p>um</p>"
    assert client.post(f"/api/nb-versions/{vs[0]['id']}/restore").json()["content"] == "<p>um</p>"


def test_busca_global_acha_lembrete(store):
    store.sticky_create({"text": "Renovar o certificado\ndo servidor"})
    assert store.search("certificado")["stickies"][0]["text"].startswith("Renovar")


def test_previa_da_versao_sem_pedaco_de_imagem(store):
    img = '<img src="data:image/png;base64,' + "A" * 5000 + '">'
    p = store.notebook_create("Com imagem", f"{img}<p>legenda</p>")
    store.notebook_update(p["id"], {"content": "<p>outra</p>"})
    assert "base64" not in store.nb_versions(p["id"])[0]["preview"]
