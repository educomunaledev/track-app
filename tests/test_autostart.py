"""Abrir com o Windows: o comando gravado e o que o Gerenciador de Tarefas desliga."""

from track import autostart


def test_comando_diz_que_foi_o_windows():
    assert autostart._command().endswith("--bandeja --windows")


def test_desligado_no_gerenciador_aparece_desligado(monkeypatch):
    monkeypatch.setattr(autostart, "_read", autostart._command)
    monkeypatch.setattr(autostart, "_blocked", lambda: False)
    assert autostart.status()["enabled"] is True
    monkeypatch.setattr(autostart, "_blocked", lambda: True)
    assert autostart.status()["enabled"] is False


def test_comando_antigo_e_trocado_ao_abrir(monkeypatch):
    wrote = []
    monkeypatch.setattr(autostart, "_mine", lambda: True)
    monkeypatch.setattr(autostart, "_blocked", lambda: False)
    monkeypatch.setattr(autostart, "_write", lambda: wrote.append(1))
    monkeypatch.setattr(autostart, "_read", lambda: '"C:\\\\x\\\\Track.exe" --bandeja')
    autostart.refresh()
    monkeypatch.setattr(autostart, "_read", autostart._command)
    autostart.refresh()
    assert wrote == [1]
