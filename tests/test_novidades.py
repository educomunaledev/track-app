"""0.7.12: aviso de versão nova, cartão de novidades e botão Atualizar do Ranking."""

import re
from datetime import datetime, timedelta
from pathlib import Path

from track import __version__, updater
from track.db import Database
from track.reminders import Scheduler
from track.store import Store
from track.team import TeamSync


def test_versao_atual_esta_nas_novidades():
    js = Path(__file__).parents[1] / "web" / "static" / "news.js"
    vers = re.findall(r'^  \["(\d+\.\d+\.\d+)", \[', js.read_text(encoding="utf-8"), re.M)
    assert vers[0] == __version__, "acrescente o bloco da versão nova em web/static/news.js"
    assert vers == sorted(vers, key=updater.parse, reverse=True)


def test_aviso_de_versao_nova_volta_no_dia_seguinte(tmp_path):
    sched = Scheduler(Store(Database(tmp_path / "a.db")))
    now = datetime(2026, 12, 16, 9)
    assert sched.update_notice(None, now) is None
    first = sched.update_notice("9.0.0", now)
    assert first["kind"] == "update" and "9.0.0" in first["title"]
    assert sched.update_notice("9.0.0", now + timedelta(minutes=10)) is None
    assert (
        sched.update_notice("9.0.0", now + timedelta(days=2)) is None
    )  # ainda na tela: não empilha
    sched.act(first["id"], "close")  # "Depois"
    assert sched.update_notice("9.0.0", now + timedelta(hours=2)) is None
    again = sched.update_notice("9.0.0", now + timedelta(days=1))
    assert again
    # saiu outra antes de responder: troca o aviso antigo pelo novo, na hora
    assert sched.update_notice("9.1.0", now + timedelta(days=1, minutes=1))
    assert [i["title"] for i in sched.waiting()] == ["⬆️ Saiu a versão 9.1.0 do Track"]


def test_acha_versao_na_pasta_ao_lado_da_equipe(tmp_path, monkeypatch):
    (tmp_path / "area" / "versoes").mkdir(parents=True)
    (tmp_path / "area" / "versoes" / "Track-99.0.0.zip").write_bytes(b"")
    monkeypatch.setattr(updater, "versions_dir", lambda: None)
    monkeypatch.setattr(updater.paths, "export_dir", lambda: tmp_path / "nada")
    monkeypatch.setattr(updater, "TEAM_DIR", lambda: None)
    monkeypatch.setitem(updater.PENDING, "version", None)
    assert updater.look() is None
    monkeypatch.setattr(updater, "TEAM_DIR", lambda: tmp_path / "area" / "equipe")
    assert updater.look() == "99.0.0" == updater.PENDING["version"]


def test_botao_atualizar_do_ranking(tmp_path):
    def make(name):
        return TeamSync(Store(Database(tmp_path / f"{name}.db")), cache_ttl=60)

    ana, edu = make("ana"), make("edu")
    assert not edu.sync_now()["ok"]  # sem equipe
    edu.join(str(tmp_path / "eq"), "Edu")
    edu.sync_now()
    ana.join(str(tmp_path / "eq"), "Ana")
    ana.sync_now()
    assert edu.sync_now()["ok"]
    assert {p["nick"] for p in edu._people} == {"Ana", "Edu"}
