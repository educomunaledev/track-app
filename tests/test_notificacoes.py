"""0.7.18: cada pessoa escolhe o que aparece; o silencioso fica na caixa do 🔔."""

from test_compartilhar import make
from track.db import Database
from track.reminders import BOX_MAX, Scheduler
from track.store import Store


def sched(tmp_path):
    s = Scheduler(Store(Database(tmp_path / "a.db")))
    shown = []
    s.popup = lambda item: shown.append(item["kind"]) or True
    return s, shown


def test_tipo_desligado_vai_so_para_a_caixa(tmp_path):
    s, shown = sched(tmp_path)
    s.push("Oi", "", kind="fun")
    s.db.set_settings({"notify_fun": False})
    s.push("Latiu", "", kind="fun")
    s.push("Pedido", "", kind="team")
    assert shown == ["fun", "team"] and [i["title"] for i in s.since(0)] == ["Oi", "Pedido"]
    box = s.box()
    assert box["unread"] == 1 and [i["title"] for i in box["items"]] == ["Pedido", "Latiu", "Oi"]
    assert s.box_read()["unread"] == 0 and s.box_clear()["items"] == []


def test_nunca_silencia_tudo_menos_o_teste(tmp_path):
    s, shown = sched(tmp_path)
    s.db.set_settings({"notify_off": True})
    for k in ("reminder", "due", "event", "team", "info", "fun", "update", "summary", "evening"):
        s.push(k, "", kind=k)
    assert not shown and not s.since(0) and not s.waiting() and s.box()["unread"] == 9
    s.push("Teste", "", kind="test")
    assert shown == ["test"] and len(s.box()["items"]) == 9


def test_ao_abrir_espera_a_janela(tmp_path):
    s, shown = sched(tmp_path)
    s.db.set_settings({"notifications": False})
    s.visible = lambda: False
    s.push("Lembrete", "", kind="reminder")
    assert not shown and s.since(0) == [] and s.box()["unread"] == 1
    s.visible = lambda: True
    assert [i["title"] for i in s.since(0)] == ["Lembrete"] and not shown


def test_caixa_guarda_os_ultimos_e_uma_versao_nova_so(tmp_path):
    s, _ = sched(tmp_path)
    for i in range(BOX_MAX + 5):
        s.push(str(i), "")
    s.push("v1", "", kind="update")
    s.push("v2", "", kind="update")
    items = s.box()["items"]
    assert len(items) == BOX_MAX and [i["title"] for i in items[:2]] == ["v2", str(BOX_MAX + 4)]
    assert len({i["n"] for i in items}) == BOX_MAX


def test_demanda_direto_no_quadro(tmp_path):
    edu, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    s = Scheduler(ana)
    ta.notify = s.push
    te.suggest(ana_id, {"title": "Antes"})
    ta.check_mail()
    assert not ana.tasks()  # o padrão continua perguntando
    ana.db.set_settings({"team_auto": True})
    te.suggest(ana_id, {"title": "Painel", "notes": "base nova", "due_date": "2030-05-10"})
    tid = edu.create_task({"title": "Dividida"})["id"]
    te.share_task(tid, [ana_id])
    ta.check_mail()
    got = {t["title"]: t for t in ana.tasks()}
    assert set(got) == {"Painel", "Dividida"} and "base nova" in got["Painel"]["notes"]
    assert ana.column(got["Dividida"]["column_id"])["kind"] == "radar"
    assert [r["title"] for r in ta.requests()["inbox"]] == ["Antes"]
    box = s.box()["items"]
    assert [i["kind"] for i in box] == ["added", "added", "team"] and not box[0]["read"]
    assert box[1]["task_id"] == got["Painel"]["id"] or box[0]["task_id"] == got["Painel"]["id"]
    assert [i["kind"] for i in s.since(0)] == ["team"]
    te.check_mail()
    assert sum("aceitou a demanda" in t for t, _ in said) == 2


def test_api_da_caixa(client):
    assert client.get("/api/notices/box").json() == {"items": [], "unread": 0}
    client.patch("/api/settings", json={"notice_box": [{"x": 1}], "notify_off": 1})
    st = client.get("/api/settings").json()
    assert st["notice_box"] == [] and st["notify_off"] is True
    client.post("/api/notices/test")
    assert client.delete("/api/notices/box").json()["unread"] == 0
