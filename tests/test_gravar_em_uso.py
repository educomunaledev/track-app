"""0.7.22: gravar na pasta da equipe com o arquivo aberto em outro computador."""

import json
import os
import threading
from pathlib import Path

import pytest

from test_compartilhar import make
from track import team, tickets


def test_salva_o_nome_com_o_arquivo_sendo_lido(tmp_path):
    _, ta, _, _ = make(tmp_path, "ana")
    sc, tc, caio, _ = make(tmp_path, "caio")
    ta.admin_action("claim")
    ta.refresh()
    f = team.folder(ta.db) / "equipe.json"
    with open(f, encoding="utf-8"):  # o Windows recusa trocar o arquivo aberto
        ta.admin_action("ticket", caio, "Reis, Caio")
    assert ta.ticket_team()["team"][0]["name"] == "Reis, Caio"
    tc.refresh()
    assert sc.db.settings()["tickets_name"] == "Reis, Caio"
    assert not list(f.parent.glob(".*.tmp"))
    assert [s[1] for s in ta.check_folder()["steps"]] == [True] * 4


def test_grava_por_cima_menor_e_maior_sem_leitura_quebrada(tmp_path, monkeypatch):
    f = tmp_path / "x.json"
    f.write_text(json.dumps({"a": "é" * 3000}), "utf-8")
    monkeypatch.setattr(team.time, "sleep", lambda s: None)

    def denied(*_):
        raise PermissionError(13, "negado")

    monkeypatch.setattr(os, "replace", denied)
    bad, stop = [], threading.Event()

    def reader():
        while not stop.is_set():
            try:
                json.loads(f.read_text("utf-8"))
            except ValueError as exc:
                bad.append(exc)

    team._write_atomic(f, {"a": "é" * 900})
    t = threading.Thread(target=reader)
    t.start()
    for i in range(150):
        team._write_atomic(f, {"n": i, "a": "é" * (10 if i % 2 else 900)})
    stop.set()
    t.join()
    assert json.loads(f.read_text("utf-8"))["n"] == 149 and not bad
    assert [p.name for p in tmp_path.iterdir()] == ["x.json"]


def test_sem_permissao_de_verdade_avisa(tmp_path, monkeypatch):
    f = tmp_path / "x.json"
    f.write_text("{}", "utf-8")
    f.chmod(0o444)
    try:
        with pytest.raises(PermissionError) as e:
            team._write_atomic(f, {"a": 1})
        assert "TRK-302" in team._why(e.value)
        assert f.read_text("utf-8") == "{}"
    finally:
        f.chmod(0o666)


def test_chamados_presos_por_um_instante_sao_lidos_na_mesma_volta(tmp_path, monkeypatch):
    """Antivírus segurando o arquivo bem na leitura: antes ficava a lista antiga até a volta seguinte."""
    f, real, n = tmp_path / "chamados-track.json", Path.read_text, []
    f.write_text("{}", encoding="utf-8")

    def preso(self, *a, **k):
        n.append(1)
        if len(n) <= 2:
            raise PermissionError(13, "em uso")
        return real(self, *a, **k)

    monkeypatch.setattr(Path, "read_text", preso)
    assert tickets._text(f) == "{}" and len(n) == 3
