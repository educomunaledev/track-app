"""Janela de abertura (packaging/abertura/Abertura.cs) e a ligação dela com o programa."""

import os
from pathlib import Path

from track import early, paths, updater

CS = (Path(__file__).parents[1] / "packaging" / "abertura" / "Abertura.cs").read_text("utf-8")


def test_same_protocol_on_both_sides():
    assert f"0x{early.COPY_KIND:X}" in CS
    for name in (early.SPLASH_ENV, updater.LAUNCHED_ENV, updater.ORIGIN_ENV):
        assert f'"{name}"' in CS


def test_dead_splash_window_is_ignored(monkeypatch):
    monkeypatch.setenv(early.SPLASH_ENV, "1")  # janela que não existe
    monkeypatch.delenv("TRACK_NATIVE_SPLASH", raising=False)
    early.show_splash()
    assert early.SPLASH_ENV not in os.environ  # não vaza para outro Track aberto por este
    assert "splash" not in early._ui


def test_shortcuts_point_to_opening_window(tmp_path, monkeypatch):
    core = tmp_path / "TrackApp.exe"
    core.write_bytes(b"x")
    monkeypatch.setattr(paths, "FROZEN", True)
    monkeypatch.setattr(paths.sys, "executable", str(core))
    assert paths.main_exe() == core  # sem a janela de abertura, usa o próprio programa
    (tmp_path / "Track.exe").write_bytes(b"x")
    assert paths.main_exe() == tmp_path / "Track.exe"


def test_origin_folder_is_remembered(tmp_path, monkeypatch):
    app = tmp_path / "rede" / "Track"
    app.mkdir(parents=True)
    monkeypatch.setattr(paths, "FROZEN", True)
    monkeypatch.setenv(updater.LAUNCHED_ENV, "1")
    monkeypatch.setenv(updater.ORIGIN_ENV, str(app))
    assert updater.boot([]) is False
    assert updater.versions_dir() == tmp_path / "rede" / "versoes"
    assert updater.ORIGIN_ENV not in os.environ
