"""O Parque muda sozinho em cada época e volta ao normal: as datas são as mesmas da loja (pet.seasons)."""

import json
import re
from datetime import date, timedelta
from pathlib import Path

from track import holidays, pet

JS = (Path(__file__).resolve().parents[1] / "web" / "static" / "parkart.js").read_text("utf-8")
SEASONS = json.loads(re.search(r"SEASONS = JSON\.parse\(`(.*?)`\)", JS, re.S)[1])


def park(d: date) -> str:
    md, off = f"{d:%m-%d}", (d - holidays.easter(d.year)).days
    for name, a, b in SEASONS:
        if (a <= md <= b) if isinstance(a, str) else (a <= off <= b):
            return name
    return ""


def test_mesmas_datas_da_loja():
    d = date(2026, 1, 1)
    while d.year < 2036:
        assert {park(d)} - {""} == pet.seasons(d), d
        d += timedelta(days=1)


def test_volta_ao_normal():
    assert park(date(2027, 1, 6)) == "natal"
    assert park(date(2027, 1, 7)) == ""  # acabou o Natal
    assert park(date(2027, 10, 31)) == "halloween"
    assert park(date(2027, 11, 3)) == ""


def test_toda_epoca_tem_desenho():
    themes = JS[JS.index("const THEMES = {") :]
    for name in {s[0] for s in SEASONS} - {"natal"}:
        assert re.search(rf"^  {name}: \{{ sky", themes, re.M), name
