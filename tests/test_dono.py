"""0.7.15: o Track de quem desenvolve (OWNER) é sempre admin."""

import pytest

from test_compartilhar import make
from track import team as tm
from track.team import read_info


def test_dono_entra_nos_admins_e_ninguem_tira(tmp_path, monkeypatch):
    _, tq, q_id, _ = make(tmp_path, "ana")
    _, te, edu_id, said = make(tmp_path, "edu")
    monkeypatch.setattr(tm, "OWNER", edu_id)
    tq.admin_action("claim")
    te.refresh()
    assert te.check_owner()
    info = read_info(tmp_path / "eq")
    assert info["admin"] == q_id and info["admins"] == [edu_id]  # a Ana continua a primeira
    assert said[-1][0] == "👑 Você agora é admin da equipe"
    assert not te.check_owner()  # já está: não grava de novo
    tq.refresh()
    with pytest.raises(ValueError):
        tq.admin_action("revoke", edu_id)
    with pytest.raises(ValueError):
        tq.admin_action("remove", edu_id)
    member = next(p for p in tq.status()["admin"]["members"] if p["id"] == edu_id)
    assert member["owner"] and member["first"]


def test_reset_que_tira_o_dono_e_desfeito(tmp_path, monkeypatch):
    _, tq, _, _ = make(tmp_path, "ana")
    _, te, edu_id, _ = make(tmp_path, "edu")
    monkeypatch.setattr(tm, "OWNER", edu_id)
    tq.admin_action("claim")
    te.refresh(), te.check_owner()
    tq._save_info(admins=[])  # como se alguém regravasse sem ele
    te.refresh()
    assert te.check_owner() and edu_id in read_info(tmp_path / "eq")["admins"]


def test_outro_track_nao_vira_dono(tmp_path):
    _, tq, _, _ = make(tmp_path, "ana")
    _, te, _, _ = make(tmp_path, "edu")
    tq.admin_action("claim")
    te.refresh()
    assert not te.check_owner()
    assert "admins" not in read_info(tmp_path / "eq")
