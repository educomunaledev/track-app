"""0.8.3: presente de Natal, itens novos de Natal e modo leve."""

from datetime import date

from track import pet as petmod


def test_presente_de_natal_uma_vez_e_fora_do_ranking(store, monkeypatch):
    monkeypatch.delenv("TRACK_NO_GIFT")
    before = store.wallet()
    assert store.xmas_gift(date(2026, 11, 30)) == []  # fora da época
    got = store.xmas_gift(date(2026, 12, 21))
    assert got and got[0]["coins"] == petmod.XMAS_GIFT
    assert store.wallet() == before + petmod.XMAS_GIFT
    assert store.xmas_gift(date(2026, 12, 24)) == []  # uma vez por Natal
    assert store.xmas_gift(date(2027, 1, 5)) == []  # 6/1 ainda é o mesmo Natal
    assert store.xmas_gift(date(2027, 12, 1))  # no outro ano, de novo
    # não conta como ossinho ganho no ranking da equipe
    n = store.db.scalar(
        "SELECT COUNT(*) FROM coin_log WHERE amount > 0 AND reason NOT IN ('recuperado', 'presente')"
    )
    assert n == 0


def test_itens_novos_de_natal_na_epoca_e_com_marca_para_voltar_de_versao():
    for it in ("elf_hat", "xmas_scarf", "santa_suit", "xmas_tree"):
        assert it in petmod.ITEMS
        assert petmod.SEASON_OF[it] == "natal"
        assert petmod.saved_as(it).startswith(petmod.LATER)


def test_modo_leve_existe_e_comeca_desligado(store):
    assert store.db.settings()["lite_mode"] is False
