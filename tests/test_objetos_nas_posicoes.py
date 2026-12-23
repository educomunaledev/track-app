"""O que o cachorro carrega acompanha a posição: todo objeto precisa ter as medidas em HELD (mascot.js)."""

import re
from pathlib import Path

JS = (Path(__file__).resolve().parents[1] / "web" / "static" / "mascot.js").read_text(
    encoding="utf-8"
)


def test_todo_objeto_tem_medidas():
    held = JS[JS.index("const HELD = {") : JS.index("const SWORD")]
    keys = set(re.findall(r"(\w+): \[", held))
    items = set(re.findall(r'^  (\w+): \{ slot: "toy"', JS, re.M))
    assert items and items <= keys, items - keys
    art = JS[JS.index("LEVEL_ART = {") : JS.index("LEVEL_ART[")]
    levels = re.split(r"^  (\d+): \(id, put\)", art, flags=re.M)
    carry = {
        n for n, body in zip(levels[1::2], levels[2::2], strict=True) if 'put("top", "toy"' in body
    }
    assert len(carry) >= 8
    assert carry - {"9"} <= keys, carry - keys  # 9 = planetas, que não ficam na pata
