"""0.6.2: eventos do Calendário (com repetição e lembrete) e rascunhos das Anotações."""

from datetime import date, datetime

import pytest

from track.reminders import Scheduler
from track.store import Invalid, Store


def test_evento_aniversario_repete_todo_ano(store):
    ev = store.cal_event_create({"title": "Aniversário da Ana", "kind": "bday", "date": "1990-03-15",
                                 "agenda": "world", "repeat": "yearly"})  # fmt: skip
    cal = store.calendar("2026-03-01", "2026-03-31")
    assert [(e["title"], e["day"]) for e in cal["events"]] == [("Aniversário da Ana", "2026-03-15")]
    assert store.calendar("2026-04-01", "2026-04-30")["events"] == []
    with pytest.raises(Invalid):
        store.cal_event_create({"title": "", "date": "2026-01-01"})
    with pytest.raises(Invalid):
        store.cal_event_update(ev["id"], {"agenda": "outra"})


def test_repeticoes():
    d = lambda s: date.fromisoformat(s)  # noqa: E731
    mensal = {"date": "2026-01-31", "repeat": "monthly"}
    assert [x.isoformat() for x in Store.event_dates(mensal, d("2026-02-01"), d("2026-04-30"))] == [
        "2026-02-28", "2026-03-31", "2026-04-30"]  # fmt: skip
    semanal = {"date": "2026-12-01", "repeat": "weekly"}
    assert [x.isoformat() for x in Store.event_dates(semanal, d("2026-12-10"), d("2026-12-22"))] == [
        "2026-12-15", "2026-12-22"]  # fmt: skip
    bissexto = {"date": "2024-02-29", "repeat": "yearly"}
    assert Store.event_dates(bissexto, d("2025-02-01"), d("2025-03-01")) == [d("2025-02-28")]
    unico = {"date": "2026-12-20", "repeat": ""}
    assert Store.event_dates(unico, d("2026-12-01"), d("2026-12-31")) == [d("2026-12-20")]
    assert (
        Store.event_dates(
            {"date": "2026-12-20", "repeat": "yearly"}, d("2025-12-01"), d("2025-12-31")
        )
        == []
    )


def test_lembrete_do_evento(store):
    ev = store.cal_event_create({"title": "Dentista", "kind": "appt", "date": "2026-12-15", "time": "14:00",
                                 "remind": 60})  # fmt: skip
    sch = Scheduler(store)
    assert sch._events(datetime(2026, 12, 15, 12, 0)) == []
    got = sch._events(datetime(2026, 12, 15, 13, 5))
    assert len(got) == 1 and "Dentista" in got[0]["title"] and "14:00" in got[0]["body"]
    assert sch._events(datetime(2026, 12, 15, 13, 10)) == []  # não repete
    store.cal_event_update(ev["id"], {"time": "15:00"})  # mudou: pode avisar de novo
    assert len(sch._events(datetime(2026, 12, 15, 14, 1))) == 1
    store.cal_event_remove(ev["id"])
    assert store.calendar("2026-12-01", "2026-12-31")["events"] == []


def test_rascunho_fora_dos_cadernos(store):
    b = store.notebook_book_create("Trabalho")
    r = store.notebook_create("Ideia solta", "<p>anotar depois</p>", inbox=True)
    assert r["inbox"] == 1
    assert (
        store._book(b["id"])
        and [x for x in store.notebooks() if x["id"] == b["id"]][0]["pages"] == 0
    )
    assert store.nb_search("anotar")[0]["book"] == "Rascunho"
    # remover o caderno não leva o rascunho junto
    first_book = r["book_id"]
    store.notebook_book_remove(first_book)
    assert store._nb_row(r["id"])["removed_at"] is None and store._nb_row(r["id"])["inbox"] == 1
    # salvar num caderno
    p = store.notebook_update(r["id"], {"inbox": 0, "book_id": b["id"]})
    assert p["inbox"] == 0 and p["book_id"] == b["id"]
