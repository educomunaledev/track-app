"""Com TRACK_HOME (testes e simulado) o Track não mexe no "abrir com o Windows" do Track de verdade."""

from track import autostart


def test_simulado_nao_mexe_no_abrir_com_o_windows(monkeypatch, tmp_path):
    monkeypatch.setattr(autostart.paths, "FROZEN", True)
    monkeypatch.setattr(autostart, "_read", lambda: '"C:\\outro\\Track.exe" --bandeja')
    monkeypatch.setenv("TRACK_HOME", str(tmp_path))
    assert autostart.status()["available"] is False
    assert "error" in autostart.set_enabled(True)
    autostart.refresh()  # não troca o caminho da chave
