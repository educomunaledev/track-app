import time
import zipfile

import pytest

from track import updater


def make_zip(folder, version, extra=None):
    zp = folder / f"Track-{version}.zip"
    with zipfile.ZipFile(zp, "w") as z:
        z.writestr("Track/Track.exe", b"exe")
        z.writestr("Track/_internal/x.dll", b"dll")
        for name in extra or []:
            z.writestr(name, b"x")
    return zp


def test_available_and_newer(tmp_path):
    vdir = tmp_path / "versoes"
    vdir.mkdir()
    for v in ("0.1.1", "0.10.0", "0.2.0"):
        make_zip(vdir, v)
    (vdir / "Track-latest.zip").write_bytes(b"")
    (vdir / "outra-coisa.zip").write_bytes(b"")
    assert [v for v, _ in updater.available(vdir)] == ["0.10.0", "0.2.0", "0.1.1"]
    assert updater.newer("0.2.0", vdir)[0] == "0.10.0"
    assert updater.newer("0.10.0", vdir) is None
    assert updater.available(tmp_path / "nao-existe") == []


def test_versions_dir_saved(tmp_path):
    assert updater.versions_dir() is None  # pasta isolada pelo conftest
    updater.set_versions_dir(str(tmp_path / "v"))
    assert updater.versions_dir() == tmp_path / "v"
    assert (tmp_path / "v").is_dir()
    with pytest.raises(ValueError):
        updater.set_versions_dir("relativa/pasta")


def test_remember_origin_respects_choice(tmp_path):
    app = tmp_path / "Docs" / "Track" / "Track"
    app.mkdir(parents=True)
    updater.write_info(versions_dir=None, versions_dir_chosen=False)
    updater.remember_origin(app)
    assert updater.versions_dir() == tmp_path / "Docs" / "Track" / "versoes"
    updater.write_info(versions_dir=str(tmp_path / "minha"), versions_dir_chosen=True)
    updater.remember_origin(app)
    assert updater.versions_dir() == tmp_path / "minha"


def test_install_and_cleanup(tmp_path):
    zp = make_zip(tmp_path, "0.3.0")
    seen = []
    exe = updater.install(zp, "0.3.0", lambda f, ph: seen.append(f))
    assert exe == updater.installed_exe("0.3.0") and exe.read_bytes() == b"exe"
    assert seen and seen[-1] == pytest.approx(1.0)
    assert updater.install(zp, "0.3.0") == exe  # já instalada: não refaz
    assert updater.newest_installed("0.2.0") == ("0.3.0", exe)
    assert updater.newest_installed("0.3.0") is None
    for v in ("0.1.0", "0.2.0"):
        updater.install(make_zip(tmp_path, v), v)
    assert updater.cleanup() == 1
    assert sorted(d.name for d in updater.install_root().iterdir()) == ["0.2.0", "0.3.0"]


def test_install_rejects_bad_zips(tmp_path):
    bad = tmp_path / "Track-0.9.0.zip"
    with zipfile.ZipFile(bad, "w") as z:
        z.writestr("Outro/Outro.exe", b"x")
    with pytest.raises(ValueError, match="não é um pacote"):
        updater.install(bad, "0.9.0")
    evil = make_zip(tmp_path, "0.9.1", extra=["../../fora.txt"])
    with pytest.raises(ValueError, match="proibido"):
        updater.install(evil, "0.9.1")
    assert not (tmp_path / "fora.txt").exists()
    assert not updater.installed_exe("0.9.1").exists()
    assert not [d for d in updater.install_root().iterdir() if d.name.startswith(".")]


def test_boot_does_nothing_from_source():
    assert updater.boot([]) is False  # não é o Track.exe


def test_update_api(client, tmp_path):
    r = client.get("/api/update").json()
    assert r["frozen"] is False and r["current"]
    r = client.post("/api/update/folder", json={"path": str(tmp_path / "vv")})
    assert r.status_code == 200 and r.json()["versions_dir"] == str(tmp_path / "vv")
    assert client.post("/api/update/folder", json={"path": "x"}).status_code == 400
    assert client.post("/api/update/apply").status_code == 400  # só no exe


def test_js_served_as_javascript(client):
    import mimetypes

    # simula o Windows com .js registrado como texto (servidor da empresa)
    mimetypes.add_type("text/plain", ".js")
    from track.api import create_app

    create_app(token=None)  # corrige ao criar
    r = client.get("/static/main.js")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/javascript")


def test_aceita_copia_repetida_do_navegador(tmp_path):
    for name in ("Track-0.9.0 (1).zip", "Track-0.8.0(2).zip", "Track-0.7.0.zip.crdownload"):
        (tmp_path / name).write_bytes(b"")
    assert [v for v, _ in updater.available(tmp_path)] == ["0.9.0", "0.8.0"]


def test_forcar_procura_tambem_em_downloads(tmp_path, monkeypatch):
    vdir, down = tmp_path / "versoes", tmp_path / "down"
    vdir.mkdir()
    down.mkdir()
    updater.set_versions_dir(str(vdir))
    monkeypatch.setattr(updater.paths, "export_dir", lambda: down)
    monkeypatch.setattr(updater, "TEAM_DIR", lambda: None)
    r = updater.force_update(lambda: None)  # nada novo: conta onde procurou
    assert r["updated"] is False and r["looked"] == [str(vdir), str(down)]
    make_zip(down, "99.0.0")
    assert updater.find_newer()[0] == "99.0.0"
    with pytest.raises(RuntimeError, match="99.0.0"):  # fora do exe só avisa
        updater.force_update(lambda: None)


def test_install_com_antivirus_segurando_a_pasta(tmp_path, monkeypatch):
    """0.7.0 no PC da empresa: 'Access is denied' ao renomear a pasta recém-descompactada."""
    monkeypatch.setattr(updater, "PLACE_WAIT", 0)
    real = type(tmp_path).rename
    calls = {"n": 0}

    def busy_twice(self, target):  # nega 2 vezes e depois deixa
        if self.name.endswith(".tmp") and calls["n"] < 2:
            calls["n"] += 1
            raise PermissionError(5, "Access is denied")
        return real(self, target)

    monkeypatch.setattr(type(tmp_path), "rename", busy_twice)
    exe = updater.install(make_zip(tmp_path, "0.7.0"), "0.7.0")
    assert exe.read_bytes() == b"exe" and calls["n"] == 2

    def always(self, target):  # nunca deixa renomear: copia no lugar
        if self.name.endswith((".tmp", ".copia")):
            raise PermissionError(5, "Access is denied")
        return real(self, target)

    monkeypatch.setattr(type(tmp_path), "rename", always)
    exe = updater.install(make_zip(tmp_path, "0.7.1"), "0.7.1")
    assert exe.read_bytes() == b"exe"
    assert (exe.parent / "_internal" / "x.dll").read_bytes() == b"dll"
    assert not [d for d in updater.install_root().iterdir() if d.name.startswith(".")]


def test_atualizar_em_segundo_plano(tmp_path, monkeypatch):
    import time

    vdir = tmp_path / "versoes"
    vdir.mkdir()
    updater.set_versions_dir(str(vdir))
    monkeypatch.setattr(updater.paths, "export_dir", lambda: tmp_path / "Downloads")
    r = updater.start_update(lambda: None)
    assert r["state"] == "none" and r["seen"] == []

    make_zip(vdir, "99.0.0")
    monkeypatch.setattr(updater.paths, "FROZEN", True)
    launched, quit_ = [], []
    monkeypatch.setattr(updater, "launch", lambda exe, argv, replace=False: launched.append(exe))
    r = updater.start_update(lambda: quit_.append(1))
    assert r["state"] in ("working", "done") and r["version"] == "99.0.0"
    for _ in range(100):
        if updater.job_status()["state"] != "working":
            break
        time.sleep(0.02)
    assert updater.job_status()["state"] == "done" and launched and quit_

    # zip quebrado: erro explicado, sem travar
    (vdir / "Track-99.1.0.zip").write_bytes(b"isso nao e zip")
    updater.start_update(lambda: None)
    for _ in range(100):
        if updater.job_status()["state"] != "working":
            break
        time.sleep(0.02)
    j = updater.job_status()
    assert j["state"] == "error" and "TRK-403" in j["error"]


def test_atualizar_sozinho(tmp_path, monkeypatch):
    """0.8.15: só das pastas de versões, só com o zip parado e uma tentativa por versão."""
    vdir, down = tmp_path / "versoes", tmp_path / "Downloads"
    vdir.mkdir()
    down.mkdir()
    updater.set_versions_dir(str(vdir))
    monkeypatch.setattr(updater.paths, "export_dir", lambda: down)
    monkeypatch.setattr(updater.paths, "FROZEN", True)
    launched = []
    monkeypatch.setattr(updater, "launch", lambda exe, argv, replace=False: launched.append(argv))
    updater.JOB.clear()
    make_zip(down, "99.5.0")
    assert updater.auto_newer() is None  # o que está em Downloads só entra pelo botão
    make_zip(vdir, "99.4.0")
    assert updater.auto_newer() is None  # acabou de chegar: pode estar sendo copiado
    monkeypatch.setattr(updater, "SETTLE_S", -5)
    updater.write_info(auto=False)
    assert updater.auto_newer() is None
    updater.write_info(auto=True)
    assert updater.auto_newer()[0] == "99.4.0"
    assert updater.auto_update(lambda: None)
    for _ in range(200):
        if updater.job_status()["state"] != "working":
            break
        time.sleep(0.02)
    assert launched == [["--bandeja"]]
    assert updater.auto_newer() is None  # já tentou


def test_abrir_acha_a_versao_na_pasta_da_equipe(tmp_path, monkeypatch):
    team = tmp_path / "area" / "versoes"
    team.mkdir(parents=True)
    make_zip(team, "99.4.0")
    monkeypatch.setattr(updater, "TEAM_DIR", lambda: tmp_path / "area" / "equipe")
    updater.remember_team()
    assert updater._team_newer()[0] == "99.4.0"
    updater.write_info(auto=False)
    assert updater._team_newer() is None
