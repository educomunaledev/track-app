import json
from datetime import UTC, date, timedelta

from fastapi.testclient import TestClient

from track import outlook
from track.api import create_app


def _ev(d, title="Reunião de status", t="10:00", t2="11:00", **kw):
    return {"title": title, "start": f"{d}T{t}", "end": f"{d}T{t2}", **kw}


def test_normalize_e_janela():
    m = outlook.normalize(_ev("2026-12-10", location=" Sala 3 ", busy=1))
    assert m["date"] == "2026-12-10" and m["time"] == "10:00" and m["end_time"] == "11:00"
    assert m["location"] == "Sala 3" and m["tentative"]
    allday = outlook.normalize(_ev("2026-12-11", all_day=True, t="00:00", t2="00:00"))
    assert allday["time"] is None
    s, e = outlook.OutlookSync.window(date(2020, 1, 1), date(2020, 2, 1))
    assert (e - s).days <= 400


def test_sync_cache_e_erro(tmp_path):
    calls = []

    def reader(s, e):
        calls.append((s, e))
        if len(calls) > 1:
            raise outlook.OutlookError("closed", "Abra o Outlook")
        return [outlook.normalize(_ev(date.today().isoformat()))]

    sync = outlook.OutlookSync(tmp_path / "outlook.json", reader=reader)
    assert sync.stale()
    st = sync.sync()
    assert st["status"] == "ok" and st["count"] == 1
    assert not sync.stale()
    # falhou depois: mantém as reuniões antigas e mostra o motivo
    st = sync.sync()
    assert st["status"] == "closed" and st["count"] == 1
    # o cache sobrevive a reabrir o programa
    again = outlook.OutlookSync(tmp_path / "outlook.json", reader=reader)
    assert again.status()["count"] == 1
    t = date.today().isoformat()
    assert len(again.events(t, t)) == 1
    assert again.events("2000-01-01", "2000-01-02") == []
    # pedir um mês fora da janela lida conta como velho
    far = date.today() + timedelta(days=400)
    assert again.stale(far, far + timedelta(days=30)) or again.cache["status"] != "ok"
    again.clear()
    assert not (tmp_path / "outlook.json").exists()


def test_api_outlook(db, tmp_path, monkeypatch):
    d = date.today().isoformat()
    fake = tmp_path / "fake.json"
    fake.write_text(json.dumps([_ev(d, "Daily"), _ev("2000-01-01", "Velha")]), encoding="utf-8")
    monkeypatch.setenv("TRACK_OUTLOOK_FAKE", str(fake))
    c = TestClient(create_app(db, token="k"), headers={"X-Track-Token": "k"})
    # desligado: o calendário não traz reuniões e "ler agora" recusa
    assert "outlook" not in c.get(f"/api/calendar?start={d}&end={d}").json()
    assert c.post("/api/outlook/sync").status_code == 400
    c.patch("/api/settings", json={"outlook_enabled": True})
    r = c.post("/api/outlook/sync").json()
    assert r["status"] == "ok" and r["count"] == 1
    cal = c.get(f"/api/calendar?start={d}&end={d}").json()
    assert [m["title"] for m in cal["outlook"]] == ["Daily"]
    # desligar apaga a cópia
    c.patch("/api/settings", json={"outlook_enabled": False})
    assert c.get("/api/outlook").json()["count"] == 0
    assert not (db.file.parent / "outlook.json").exists()


def test_formato_de_data_do_windows():
    from datetime import datetime

    txt = outlook.win_datetime_text(datetime(2026, 12, 25, 14, 30))
    assert "25" in txt and "30" in txt


def test_erro_inesperado_nao_derruba(tmp_path):
    def reader(s, e):
        raise RuntimeError("COM quebrou")

    st = outlook.OutlookSync(tmp_path / "o.json", reader=reader).sync()
    assert st["status"] == "error" and "TRK-503" in st["message"]


def test_static_sempre_confere(client):
    r = client.get("/static/calendar.js")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"


class _It:
    def __init__(self, st, en, title="R", cls=26, bad=False, **kw):

        self.Class, self._bad = cls, bad
        # o Outlook devolve StartUTC em UTC; aqui o "PC" é o do teste
        self.StartUTC = st.astimezone(UTC)
        self.EndUTC = en.astimezone(UTC)
        self.Subject, self.EntryID, self.AllDayEvent = title, "x", False
        self.Location, self.IsRecurring, self.BusyStatus = "", False, 2
        self.MeetingStatus, self.ResponseStatus = kw.get("ms", 1), kw.get("rs", 3)

    def __getattribute__(self, k):
        if k == "Subject" and object.__getattribute__(self, "_bad"):
            raise RuntimeError("quebrado")
        return object.__getattribute__(self, k)


class _Items:
    def __init__(self, rows):
        self.rows, self.i = rows, 0

    def GetFirst(self):
        self.i = 0
        return self.GetNext()

    def GetNext(self):
        if self.i >= len(self.rows):
            return None
        self.i += 1
        return self.rows[self.i - 1]


def test_collect_filtra_e_conta():
    from datetime import datetime

    d = datetime(2026, 12, 10, 9, 30).astimezone()
    rows = [
        _It(d - timedelta(days=60), d - timedelta(days=60, hours=-1), "velha"),
        _It(d, d + timedelta(minutes=15), "Daily"),
        _It(d, d + timedelta(hours=1), "recusada", rs=4),
        _It(d, d + timedelta(hours=1), "cancelada", ms=5),
        _It(d, d + timedelta(hours=1), "nota", cls=43),
        _It(d, d + timedelta(hours=1), bad=True),
        _It(d + timedelta(days=90), d + timedelta(days=90, hours=1), "depois"),
        _It(d + timedelta(days=91), d + timedelta(days=91, hours=1), "nunca lida"),
    ]
    s, e = datetime(2026, 12, 1), datetime(2027, 1, 1)
    out, info = outlook._collect(_Items(rows), s, e, 100)
    assert [x["title"] for x in out] == ["Daily"]
    assert out[0]["time"] == "09:30"  # hora local, não UTC
    assert info["skipped"] == 1 and "quebrado" in info["error"]
    assert info["seen"] == 7  # parou no primeiro item depois da janela


def test_calendario_le_na_primeira_vez(db, tmp_path, monkeypatch):
    d = date.today().isoformat()
    fake = tmp_path / "fake.json"
    fake.write_text(json.dumps([_ev(d, "Daily")]), encoding="utf-8")
    monkeypatch.setenv("TRACK_OUTLOOK_FAKE", str(fake))
    c = TestClient(create_app(db, token="k"), headers={"X-Track-Token": "k"})
    c.patch("/api/settings", json={"outlook_enabled": True})
    cal = c.get(f"/api/calendar?start={d}&end={d}").json()
    assert [m["title"] for m in cal["outlook"]] == ["Daily"]
    st = c.get("/api/outlook").json()
    assert st["first"].startswith(d) and st["range"]


def test_tela_com_versao_no_endereco(client):
    from track import __version__

    html = client.get("/").text
    assert f'"/v/{__version__}/main.js"' in html and '"/static/' not in html
    r = client.get(f"/v/{__version__}/calendar.js")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
    assert "weekStart" in r.text


def test_exe_leva_modulos_do_pywin32():
    # no exe 0.4.5 faltou win32timezone: toda data do Outlook dava ModuleNotFoundError
    from pathlib import Path

    spec = (Path(__file__).parents[1] / "packaging" / "track.spec").read_text(encoding="utf-8")
    for mod in ("pythoncom", "pywintypes", "win32com.client", "win32timezone"):
        assert f'"{mod}"' in spec
