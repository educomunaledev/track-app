"""0.7.20: hora dos chamados vale em qualquer fuso; nomes do admin não se perdem; abrir link."""

import json
import os
import threading
import time
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from test_chamados import area, line, person, sheet  # noqa: F401
from test_compartilhar import make
from track import team as tm
from track.api import create_app
from track.db import Database
from track.team import read_info
from track.tickets import OUT


@pytest.mark.parametrize("with_ts", [True, False])
def test_servidor_em_outro_fuso_nao_parece_parado(tmp_path, area, with_ts):  # noqa: F811
    s, _, _ = person(tmp_path, area, "srv", "", lambda f: sheet(line(1)))
    s.round(force=True)
    f = area / OUT
    data = json.loads(f.read_text(encoding="utf-8"))
    data["at"] = (datetime.now() - timedelta(hours=2)).isoformat(timespec="seconds")  # 2 h atrás
    if not with_ts:
        data.pop("ts")  # arquivo gravado pela 0.7.19
    f.write_text(json.dumps(data), encoding="utf-8")
    pc, _, said = person(tmp_path, area, "pc", "Silva, Ana")
    pc.round()
    assert not pc.status()["stale"] and not [x for x in said if "pararam" in x[1]]
    assert abs(datetime.fromisoformat(pc.status()["at"]) - datetime.now()) < timedelta(minutes=1)

    old = time.time() - 7200  # parou de verdade: avisa
    if with_ts:
        f.write_text(json.dumps({**data, "ts": old}), encoding="utf-8")
    else:
        os.utime(f, (old, old))
    pc.round()
    assert pc.status()["stale"] and [x for x in said if "pararam" in x[1]]


def test_dois_nomes_salvos_juntos_ficam_os_dois(tmp_path, monkeypatch):
    _, ta, _, _ = make(tmp_path, "ana")
    _, _, caio, _ = make(tmp_path, "caio")
    _, _, lia, _ = make(tmp_path, "lia")
    ta.admin_action("claim")
    ta.refresh()
    real = tm._write_atomic
    monkeypatch.setattr(
        tm, "_write_atomic", lambda p, d: (time.sleep(0.15), real(p, d))
    )  # rede lenta
    both = [threading.Thread(target=ta.admin_action, args=("ticket", i, n))
            for i, n in ((caio, "Reis, Caio"), (lia, "Dias, Lia"))]  # fmt: skip
    [t.start() for t in both]
    [t.join() for t in both]
    saved = read_info(tmp_path / "eq")["ticket_names"]
    assert {saved[caio]["name"], saved[lia]["name"]} == {"Reis, Caio", "Dias, Lia"}


def test_leitura_antiga_nao_desfaz_e_arquivo_ilegivel_nao_apaga(tmp_path, monkeypatch):
    _, ta, _, _ = make(tmp_path, "ana")
    _, _, caio, _ = make(tmp_path, "caio")
    ta.admin_action("claim")
    ta.refresh()
    before, real = read_info(tmp_path / "eq"), tm.read_info

    def slow(base):  # a rede ainda lia o arquivo antigo quando o nome foi salvo
        monkeypatch.setattr(tm, "read_info", real)
        ta.admin_action("ticket", caio, "Reis, Caio")
        return before

    monkeypatch.setattr(tm, "read_info", slow)
    ta.refresh()
    assert ta.ticket_team()["team"][0]["name"] == "Reis, Caio"

    f = tmp_path / "eq" / "equipe.json"
    f.write_text("{meio", encoding="utf-8")
    with pytest.raises(ValueError):
        ta.set_team_name("Outro")
    assert f.read_text(encoding="utf-8") == "{meio"  # não gravou por cima


def test_abrir_link_so_site_ou_email(tmp_path, monkeypatch):
    opened = []
    monkeypatch.setattr("webbrowser.open", opened.append)
    c = TestClient(create_app(Database(tmp_path / "a.db")))
    assert c.post("/api/open-link", json={"url": "https://exemplo.com/a?b=1"}).status_code == 200
    for bad in ("file:///c:/x.exe", "javascript:alert(1)", r"\\srv\x.exe", "c:/x.exe", "https://", "https://a b"):  # fmt: skip
        assert c.post("/api/open-link", json={"url": bad}).status_code == 400, bad
    assert opened == ["https://exemplo.com/a?b=1"]
