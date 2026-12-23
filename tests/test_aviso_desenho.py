"""0.7.22: cartão de aviso nítido (letras do Windows, bordas suaves) e uma novidade por linha."""

import sys

import pytest

from track import aviso


def _item(**kw):
    return {"id": 1, "at": "2026-12-18T14:20", "title": "🎉 Novidades", "body": "", "kind": "fun", **kw}  # fmt: skip


def test_cada_novidade_na_sua_linha():
    font = (aviso.REG, 14)
    assert aviso._wrap("👏 Ana aplaudiu\n🐾 Mel veio", font, 300, 3) == [
        "👏 Ana aplaudiu",
        "🐾 Mel veio",
    ]
    many = aviso._wrap("um\ndois\ntrês\nquatro", font, 300, 3)
    assert many == ["um", "dois", "três…"]
    long = aviso._wrap("palavra " * 60, font, 200, 3)
    assert len(long) == 3 and long[-1].endswith("…")
    assert all(aviso._width(x, font) <= 200 for x in long)
    assert aviso._wrap("x" * 300, font, 100, 2)[-1].endswith("…")


@pytest.mark.parametrize("zoom", [1, 1.25, 1.5, 2])
@pytest.mark.parametrize("theme", ["dark", "light"])
def test_borda_lisa_e_nada_fora_do_cartao(zoom, theme):
    items = [_item(), _item(id=2, title="Sem emoji", body="Texto", kind="reminder", task_id=3)]
    img, hits = aviso.draw(items, zoom, theme, snoozing=2, hover=(1, "close_x"), more=1)
    edge, right = aviso.EDGE * zoom, (aviso.EDGE + aviso.W) * zoom
    assert img.width == round(aviso.W * zoom) + 2 * round(aviso.EDGE * zoom)
    assert all(h[0] >= edge and h[2] <= right and h[3] <= img.height for h in hits)
    assert img.getpixel((0, 0))[3] < 12  # canto vazio: só a sombra
    assert img.getpixel((img.width // 2, img.height // 2))[3] == 255  # o texto não fura o cartão


@pytest.mark.skipif(sys.platform != "win32", reason="letras do Windows")
def test_usa_as_letras_do_windows_e_tem_reserva(monkeypatch):
    aviso.draw([_item()])
    assert isinstance(aviso._pen(), aviso._Gdi)

    def quebra(*a):
        raise OSError("sem memória")

    monkeypatch.setattr(aviso._pen_now, "draw", quebra)
    monkeypatch.setattr(aviso, "_pen_now", aviso._pen_now)
    img, hits = aviso.draw([_item()])
    assert hits and isinstance(aviso._pen_now, aviso._Pillow)
