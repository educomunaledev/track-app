"""Gera os ícones do Track (PNG e .ico) em web/static/icons/. Requer Pillow."""

import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "web" / "static" / "icons"


def icon(size: int) -> Image.Image:
    s = 4  # desenha grande e reduz (bordas suaves)
    n = size * s
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    grad = Image.new("RGBA", (n, n))
    px = grad.load()
    a, b = (124, 140, 255), (165, 94, 234)
    for y in range(n):
        for x in range(n):
            t = (x + y) / (2 * n)
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)
    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, n - 1, n - 1), radius=int(n * 0.26), fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    # anel de progresso (como o % do dia no Quadro): trilho claro, 3/4 em amarelo, check branco
    cx = cy = n / 2
    r = n * 0.30
    w = max(2, int(n * (0.09 if size <= 32 else 0.08)))
    box = (cx - r, cy - r, cx + r, cy + r)
    d.ellipse(box, outline=(196, 188, 255, 255), width=w)
    yellow = (254, 202, 87, 255)
    d.arc(box, start=-90, end=150, fill=yellow, width=w)
    for ang in (-90, 150):  # pontas redondas
        a = math.radians(ang)
        px, py = cx + (r - w / 2) * math.cos(a), cy + (r - w / 2) * math.sin(a)
        d.ellipse((px - w / 2, py - w / 2, px + w / 2, py + w / 2), fill=yellow)
    cw = max(2, int(n * (0.12 if size <= 32 else 0.095)))
    pts = [(n * 0.37, n * 0.51), (n * 0.46, n * 0.60), (n * 0.64, n * 0.41)]
    d.line(pts, fill="white", width=cw, joint="curve")
    for p in pts:
        d.ellipse((p[0] - cw / 2, p[1] - cw / 2, p[0] + cw / 2, p[1] + cw / 2), fill="white")
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    big = icon(256)
    big.save(OUT / "track-256.png")
    icon(64).save(OUT / "track-64.png")
    sizes = [16, 24, 32, 48, 64, 128, 256]
    big.save(
        OUT / "track.ico",
        sizes=[(x, x) for x in sizes],
        append_images=[icon(x) for x in sizes[:-1]],
    )
    print("ícones em", OUT)


if __name__ == "__main__":
    main()
