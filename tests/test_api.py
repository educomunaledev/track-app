from fastapi.testclient import TestClient

from track.api import create_app


def test_token_required(db):
    c = TestClient(create_app(db, token="k"))
    assert c.get("/api/state").status_code == 403
    assert c.get("/api/state", headers={"X-Track-Token": "k"}).status_code == 200


def test_index_sets_cookie(db):
    c = TestClient(create_app(db, token="k"))
    r = c.get("/")
    assert r.status_code == 200 and "track_token" in r.cookies
    assert c.get("/api/state").status_code == 200  # cookie volta sozinho


def test_flow(client):
    st = client.get("/api/state").json()
    assert st["app"] == "Track" and len(st["columns"]) == 3
    t = client.post("/api/tasks", json={"quick": "Teste #a !alta"}).json()
    assert t["priority"] == 2
    r = client.patch(
        f"/api/tasks/{t['id']}", json={"notes": "n", "checklist": [{"text": "i", "done": True}]}
    ).json()
    assert r["checklist"][0]["done"] is True
    done = client.post(f"/api/tasks/{t['id']}/complete").json()
    assert done["reward"]["xp"] > 0
    assert client.get("/api/progress").json()["stats"]["done_total"] == 1
    assert client.patch(f"/api/tasks/{t['id']}", json={"due_date": "31/12"}).status_code == 400
    assert client.get("/api/tasks/999").status_code == 404
    assert client.delete(f"/api/tasks/{t['id']}").json() == {"ok": True}


def test_recurrence_preview(client):
    r = client.post(
        "/api/recurrences/preview",
        json={"rule": {"freq": "monthly_business", "nth": -1}, "start_date": "2026-12-01"},
    ).json()
    assert r["dates"][:2] == ["2026-12-31", "2027-01-29"]
    assert (
        client.post(
            "/api/recurrences/preview", json={"rule": {"freq": "weekly", "weekdays": []}}
        ).status_code
        == 400
    )


def test_settings_and_export(client):
    s = client.patch("/api/settings", json={"theme": "light", "summary_time": "8:00", "bogus": 1})
    assert s.status_code == 400  # 8:00 sem zero não é aceito
    s = client.patch(
        "/api/settings", json={"theme": "light", "summary_time": "08:00", "bogus": 1}
    ).json()
    assert s["theme"] == "light" and "bogus" not in s
    exp = client.get("/api/export")
    assert exp.status_code == 200 and exp.json()["app"] == "Track"
    assert client.post("/api/import", json=exp.json()).status_code == 200


def test_notices(client):
    client.post("/api/notices/test")
    items = client.get("/api/notices?since=0").json()
    assert items and items[0]["kind"] == "test"


def test_etiquetas_criar_renomear_cor_apagar(client):
    t = client.post("/api/tags", json={"name": "#financeiro", "color": "#26de81"}).json()
    assert t["name"] == "financeiro" and t["color"] == "#26de81"
    assert client.post("/api/tags", json={"name": "financeiro"}).status_code == 400
    assert client.post("/api/tags", json={"name": "  "}).status_code == 400
    assert client.patch(f"/api/tags/{t['id']}", json={"color": "vermelho"}).status_code == 400
    assert client.patch(f"/api/tags/{t['id']}", json={"name": ""}).status_code == 400
    assert client.patch(f"/api/tags/{t['id']}", json={"name": "fin"}).json()["name"] == "fin"
    client.delete(f"/api/tags/{t['id']}")
    assert all(x["id"] != t["id"] for x in client.get("/api/tags").json())
