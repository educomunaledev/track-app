import json
from datetime import date, datetime, timedelta

import pytest

from track.reminders import Scheduler
from track.store import Invalid, parse_quick


def col(store, kind):
    return store.column_of_kind(kind)["id"]


def test_default_columns(store):
    cols = store.columns()
    assert [c["kind"] for c in cols] == ["normal", "radar", "done"]
    assert [c["name"] for c in cols] == ["Pendente", "Radar", "Concluído"]


def test_parse_quick():
    wed = date(2026, 12, 9)
    p = parse_quick("Relatório mensal #fin #bi !alta @sexta 14h", wed)
    assert p == {
        "tags": ["fin", "bi"],
        "priority": 2,
        "due_date": "2026-12-11",
        "due_time": "14:00",
        "title": "Relatório mensal",
    }
    assert parse_quick("x @25/01", wed)["due_date"] == "2027-01-25"
    assert parse_quick("x @+3", wed)["due_date"] == "2026-12-12"
    assert parse_quick("ligar 9h30", wed)["due_time"] == "09:30"
    assert parse_quick("email @amanhã", wed)["due_date"] == "2026-12-10"


def test_complete_and_reopen_xp(store):
    t = store.create_task({"title": "A", "effort": "G", "priority": 2})  # esforço é ignorado
    res = store.complete_task(t["id"])
    assert res["completed_at"] and res["reward"]["xp"] == 35
    assert store.progress()["level"]["xp"] == 35
    store.reopen_task(t["id"])
    assert store.task(t["id"])["completed_at"] is None
    assert store.progress()["level"]["xp"] == 0


def test_move_to_done_column_completes(store):
    t = store.create_task({"title": "A"})
    out = store.move_task(t["id"], col(store, "done"), 0)
    assert out["completed_at"] and out["reward"]["xp"] > 0


def test_waiting_flag(store):
    t = store.create_task({"title": "A"})
    assert t["waiting_since"] is None
    t = store.update_task(t["id"], {"waiting": True, "waiting_for": "gestor"})
    assert t["waiting_since"] == date.today().isoformat() and t["waiting_for"] == "gestor"
    t = store.update_task(t["id"], {"waiting": False})
    assert t["waiting_since"] is None and t["waiting_for"] == ""
    t = store.update_task(t["id"], {"waiting_for": "TI"})  # escrever quem já marca
    assert t["waiting_since"]


def test_agenda_and_size(store):
    t = store.create_task({"title": "A", "agenda": "area", "size": "l"})
    assert t["agenda"] == "area" and t["size"] == "l"
    assert store.create_task({"title": "B"})["agenda"] == "me"
    with pytest.raises(Invalid):
        store.update_task(t["id"], {"agenda": "x"})
    with pytest.raises(Invalid):
        store.update_task(t["id"], {"size": "xl"})
    r = store.create_recurrence(
        {"title": "Fechamento", "rule": {"freq": "daily"}, "agenda": "area"}
    )
    assert r["agenda"] == "area"
    made = [x for x in store.tasks() if x["recurrence_id"] == r["id"]]
    assert made and made[0]["agenda"] == "area"


def test_move_reorders(store):
    c = col(store, "normal")
    ids = [store.create_task({"title": str(i), "column_id": c})["id"] for i in range(3)]
    store.move_task(ids[2], c, 0)
    assert [t["id"] for t in store.tasks(column_id=c)] == [ids[2], ids[0], ids[1]]


def test_column_crud(store):
    new = store.create_column("Projetos", kind="normal")
    t = store.create_task({"title": "x", "column_id": new["id"]})
    with pytest.raises(Invalid):
        store.delete_column(new["id"])
    store.delete_column(new["id"], move_to=col(store, "radar"))
    assert store.task(t["id"])["column_id"] == col(store, "radar")


def test_tags_and_filters(store):
    store.create_task({"quick": "a #Fin"})
    store.create_task({"quick": "b #fin #x"})
    assert len(store.tasks(tag="Fin")) == 2
    assert {g["name"] for g in store.tags()} == {"Fin", "x"}


def test_recurring_generation_once(store):
    r = store.create_recurrence(
        {"title": "Daily", "rule": {"freq": "daily"}, "start_date": date.today().isoformat()}
    )
    assert r["open_tasks"] == 1
    store.generate_recurring()
    assert len(store.tasks()) == 1


def test_recurring_missed_only_latest(store):
    start = date.today() - timedelta(days=10)
    store.create_recurrence(
        {"title": "D", "rule": {"freq": "daily"}, "start_date": start.isoformat()}
    )
    dues = sorted(t["due_date"] for t in store.tasks())
    assert dues == [(date.today() - timedelta(days=1)).isoformat(), date.today().isoformat()]


def test_recurring_lead_days(store):
    tomorrow = date.today() + timedelta(days=1)
    store.create_recurrence(
        {
            "title": "W",
            "rule": {"freq": "daily", "interval": 30},
            "start_date": tomorrow.isoformat(),
            "lead_days": 0,
        }
    )
    # espaçada: já aparece no Radar; a quase diária só entra no dia
    assert [t["column_id"] for t in store.tasks()] == [col(store, "radar")]
    store.create_recurrence(
        {"title": "D", "rule": {"freq": "daily"}, "start_date": tomorrow.isoformat()}
    )
    assert [t["title"] for t in store.tasks()] == ["W"]
    store.generate_recurring(tomorrow)
    assert [t["due_date"] for t in store.tasks()] == [tomorrow.isoformat()] * 2


def test_calendar_projects_recurrences(store):
    start = date.today() + timedelta(days=5)
    store.create_recurrence(
        {
            "title": "M",
            "rule": {"freq": "weekly", "weekdays": [start.weekday()]},
            "start_date": start.isoformat(),
        }
    )
    cal = store.calendar(date.today().isoformat(), (date.today() + timedelta(days=20)).isoformat())
    assert len(cal["projected"]) >= 2


def test_export_import_roundtrip(store):
    store.create_task({"quick": "a #t @amanha"})
    dump = json.loads(json.dumps(store.export()))
    store.create_task({"title": "depois"})
    store.import_(dump)
    assert [t["title"] for t in store.tasks()] == ["a"]
    with pytest.raises(Invalid):
        store.import_({"app": "outro"})


def test_scheduler_custom_reminder_and_due(store):
    now = datetime.now().replace(second=0, microsecond=0)
    t = store.create_task(
        {
            "title": "Entrega",
            "due_date": now.date().isoformat(),
            "due_time": (now + timedelta(minutes=10)).strftime("%H:%M"),
        }
    )
    store.add_reminder(t["id"], (now - timedelta(minutes=1)).isoformat())
    sent = []
    s = Scheduler(store, lambda title, body: sent.append(title))
    store.db.set_settings({"summary_enabled": False, "evening_enabled": False})
    out = s.tick(now)
    kinds = sorted(i["kind"] for i in out)
    assert kinds == ["due", "reminder"] or (now + timedelta(minutes=10)).date() != now.date()
    assert len(sent) == len(out)
    assert s.tick(now) == []  # não repete


def test_scheduler_bundles_missed(store):
    now = datetime.now()
    for i in range(5):
        t = store.create_task({"title": f"t{i}"})
        store.add_reminder(t["id"], (now - timedelta(hours=5)).isoformat())
    store.db.set_settings({"summary_enabled": False})
    out = Scheduler(store).tick(now)
    assert len(out) == 1 and "5 lembretes" in out[0]["title"]


def test_summary(store):
    store.create_task({"title": "hoje", "plan_date": date.today().isoformat()})
    store.create_task(
        {"title": "atrasada", "due_date": (date.today() - timedelta(days=2)).isoformat()}
    )
    s = Scheduler(store)
    store.db.set_settings({"summary_time": "00:00"})
    out = s.tick(datetime.now())
    summary = [i for i in out if i["kind"] == "summary"]
    assert summary and "atrasada" in summary[0]["body"]


def test_today_zero_achievement(store):
    today = date.today().isoformat()
    a = store.create_task({"title": "x", "plan_date": today})
    b = store.create_task({"title": "y", "due_date": today})
    store.create_task({"title": "sem data"})  # não conta
    res = store.complete_task(a["id"])
    assert "today_zero" not in {x["code"] for x in res["reward"]["achievements"]}
    res = store.complete_task(b["id"])
    assert "today_zero" in {x["code"] for x in res["reward"]["achievements"]}


def test_daily_backup(store, db):
    Scheduler(store).daily(date.today())
    assert list((db.file.parent / "backups").glob("track-*.db"))


def test_recorrencia_pular_e_criar_um_dia(store):
    """Calendário: "excluir só este dia" tira a data; "criar no Quadro agora" vira tarefa ligada."""
    from track import recurrence as rec

    start = date.today() + timedelta(days=60)  # além de REC_AHEAD: a próxima ainda não nasceu
    r = store.create_recurrence(
        {
            "title": "Relatório",
            "rule": {"freq": "weekly", "weekdays": [start.weekday()]},
            "start_date": start.isoformat(),
        }
    )
    d1, d2 = start, start + timedelta(days=7)
    end = (start + timedelta(days=20)).isoformat()
    proj = lambda: [p["date"] for p in store.calendar(start.isoformat(), end)["projected"]]  # noqa: E731
    assert d1.isoformat() in proj() and d2.isoformat() in proj()

    store.skip_occurrence(r["id"], d1.isoformat())
    assert d1.isoformat() not in proj() and d2.isoformat() in proj()

    out = store.skip_occurrence(r["id"], d2.isoformat(), create=True)
    assert out["task"]["recurrence_id"] == r["id"] and out["task"]["due_date"] == d2.isoformat()
    assert d2.isoformat() not in proj()
    # criar de novo não duplica; editar a regra mantém as datas puladas
    again = store.skip_occurrence(r["id"], d2.isoformat(), create=True)
    assert again["task"]["id"] == out["task"]["id"]
    kept = store.update_recurrence(r["id"], {"rule": store.recurrence(r["id"])["rule"]})
    assert set(kept["rule"]["skip"]) == {d1.isoformat(), d2.isoformat()}
    assert rec.validate({"freq": "daily", "skip": ["x", "2026-01-02"]})["skip"] == ["2026-01-02"]
    with pytest.raises(Invalid):
        store.skip_occurrence(r["id"], "nada")


def test_pin_da_ordem_sai_quando_a_data_muda(store):
    t = store.create_task({"title": "A", "due_date": "2026-12-20"})
    assert t["size"] == "auto"
    with pytest.raises(Invalid):
        store.update_task(t["id"], {"pin_date": "amanhã"})
    t = store.update_task(t["id"], {"pin_date": "2026-12-10 "})
    assert (
        t["pin_date"] == "2026-12-10 "
    )  # o espaço do fim faz parte da chave (fica antes do dia 10)
    t = store.update_task(t["id"], {"pin_date": "2026-12-10"})
    assert t["pin_date"] == "2026-12-10"
    assert (
        store.update_task(t["id"], {"title": "B"})["pin_date"] == "2026-12-10"
    )  # só o título: fica
    assert (
        store.update_task(t["id"], {"due_date": "2026-12-20"})["pin_date"] == "2026-12-10"
    )  # mesma data: fica
    assert store.update_task(t["id"], {"due_date": "2026-12-22"})["pin_date"] is None
