"""Tela que pisca (0.8.8): a placa de vídeo caiu; o Track anota e passa a desenhar sem ela."""

from track import desktop


def test_queda_da_placa_liga_o_desenho_sem_ela(client, store):
    assert store.db.settings()["gpu_off"] is False
    r = client.post("/api/gpu-lost").json()
    assert r["turned_off"] is True
    st = store.db.settings()
    assert st["gpu_off"] is True and len(st["gpu_lost"]) == 1
    assert (
        client.post("/api/gpu-lost").json()["turned_off"] is False
    )  # já estava desligada: não avisa de novo
    client.patch("/api/settings", json={"gpu_lost": [], "gpu_off": 0})
    st = store.db.settings()
    assert st["gpu_off"] is False and len(st["gpu_lost"]) == 2  # a lista é só do programa


def test_janela_sem_placa_de_video(monkeypatch):
    monkeypatch.delenv(desktop.GPU_ARGS, raising=False)
    desktop.no_gpu(False)
    assert desktop.GPU_ARGS not in __import__("os").environ
    monkeypatch.setenv(desktop.GPU_ARGS, "--outra")
    desktop.no_gpu(True)
    desktop.no_gpu(True)
    assert __import__("os").environ[desktop.GPU_ARGS] == "--outra --disable-gpu"


def test_reabre_escondido_depois_da_queda(monkeypatch):
    got, open_ = [], []
    monkeypatch.setattr(desktop.winframe, "app_windows", lambda: open_)
    h = {"quitting": False, "reopen": got.append}
    assert not desktop._reopen_hidden(h, 0)  # a placa não caiu
    h["gpu_reopen"] = True
    open_.append(1)
    assert not desktop._reopen_hidden(h, 0)  # a pessoa abriu a janela de novo: fica para depois
    open_.clear()
    assert desktop._reopen_hidden(h, 0) and got == [("--bandeja",)]
    assert not desktop._reopen_hidden(h, 0)  # uma vez só


def test_reabrir_pela_tela(client):
    assert client.post("/api/reopen").status_code == 400  # fora do programa instalado não dá
