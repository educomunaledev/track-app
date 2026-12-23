"""A tela nunca espera a rede: com a pasta da equipe lenta, Ranking e Configurações respondem na hora."""

import threading
import time
from types import SimpleNamespace

import pytest

from track import team as tm
from track.db import Database
from track.store import Store


@pytest.fixture
def lenta(tmp_path, monkeypatch):
    """Equipe com a linha de sincronizar ligada; `solta` libera a rede (gravar e listar)."""
    store = Store(Database(tmp_path / "t.db"))
    t = tm.TeamSync(store, cache_ttl=8.0)
    t.join(str(tmp_path / "eq"), "Edu", "BI")
    solta, gravando, lendo = threading.Event(), threading.Event(), threading.Event()
    write, scan = tm._write_atomic, tm.os.scandir

    def devagar(path, data):
        gravando.set()
        solta.wait(5)
        write(path, data)

    def listar(path):
        lendo.set()
        solta.wait(5)
        return scan(path)

    monkeypatch.setattr(tm, "_write_atomic", devagar)
    monkeypatch.setattr(tm.os, "scandir", listar)
    yield SimpleNamespace(t=t, store=store, solta=solta, gravando=gravando, lendo=lendo)
    t.stop()
    solta.set()
    if t._thread:
        t._thread.join(5)


def rapido(fn):
    t0 = time.perf_counter()
    r = fn()
    assert time.perf_counter() - t0 < 1
    return r


def test_tela_responde_enquanto_grava(lenta):
    threading.Thread(target=lambda: lenta.t.publish(force=True), daemon=True).start()
    assert lenta.gravando.wait(3)
    lenta.store.create_task({"title": "mudou algo"})  # o cartão precisa ser refeito
    assert rapido(lenta.t.ranking)["people"][0]["nick"] == "Edu"
    rapido(lenta.t.status_board)
    rapido(lambda: lenta.t.person(lenta.t.status()["id"]))


def test_leitura_velha_nao_vai_para_a_rede_pela_tela(lenta):
    lenta.t.start(every=60)
    lenta.t._read_at = time.time() - 999
    assert rapido(lenta.t.ranking)["people"]


def test_antes_da_primeira_leitura_avisa_que_esta_lendo(lenta, tmp_path):
    novo = tm.TeamSync(lenta.store, cache_ttl=8.0)  # o Track acabou de abrir
    novo.start(every=0.05)
    try:
        assert rapido(novo.ranking)["loading"]
        lenta.solta.set()
        fim = time.time() + 5
        while novo.status()["loading"] and time.time() < fim:
            time.sleep(0.02)
        assert not novo.status()["loading"]
    finally:
        novo.stop()
        novo._thread.join(5)


def test_sair_durante_a_gravacao_nao_deixa_arquivo(lenta, tmp_path):
    th = threading.Thread(target=lambda: lenta.t.publish(force=True), daemon=True)
    th.start()
    assert lenta.gravando.wait(3)
    sair = threading.Thread(target=lenta.t.leave, daemon=True)
    sair.start()
    lenta.solta.set()
    th.join(5), sair.join(5)
    assert not list((tmp_path / "eq" / "pessoas").glob("*.json"))
