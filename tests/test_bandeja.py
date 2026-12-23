"""Bolinha vermelha no ícone da bandeja: só com demanda sem resposta."""

from types import SimpleNamespace

from track.tray import Tray, _dotted, _image


def test_bolinha_aparece_e_some():
    t = Tray(lambda: None, lambda: None)
    t.icon = SimpleNamespace(icon=None, title="")
    t.mark(0)
    assert t.icon.icon is None  # nada mudou: não mexe no ícone
    t.mark(1)
    first = t.icon.icon
    assert first.getpixel((48, 15))[:3] == (255, 59, 86)
    assert "1 demanda espera" in t.icon.title
    t.mark(3)
    assert t.icon.icon is first and "3 demandas esperam" in t.icon.title
    t.mark(0)
    assert t.icon.title == "Track" and t.icon.icon is not first


def test_bolinha_nao_muda_o_tamanho():
    assert _dotted(_image()).size == (64, 64)
