"""Aviso próprio do Track, no canto da tela: aparece mesmo com a janela fechada na bandeja.

Por que existe: o balão da bandeja (Shell_NotifyIcon) vira uma notificação "só faixa" no Windows 10/11.
Ela some em uns 5 segundos, não fica na Central de Notificações e é descartada com o "Não incomodar"
ligado. Quem não estava olhando nunca sabia que o lembrete tinha tocado.

Aqui o Track desenha os cartões (Pillow, já usado pela bandeja) numa janela sem foco e sempre na
frente. Lembrete fica até a pessoa responder; resumo e avisos leves saem sozinhos. Não rouba o
teclado de quem está digitando. Se algo falhar, quem chama cai na notificação do Windows.
"""

from __future__ import annotations

import ctypes
import logging
import re
import sys
import threading
import time
from collections.abc import Callable
from ctypes import wintypes
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

log = logging.getLogger("track")

# até quando fica (segundos); None = até responder
TTL = {"reminder": None, "due": None, "event": None, "team": None, "update": None,
       "ticket": None, "ticket_done": None, "recap": None,
       "summary": 90, "evening": 90, "test": 30}  # fmt: skip
TTL_DEFAULT = 15
MAX_CARDS = 3
SNOOZE = [("5 min", "snooze:5"), ("10 min", "snooze:10"), ("1 hora", "snooze:60"),
          ("Amanhã", "snooze:tomorrow"), ("Sem hora", "snooze:none")]  # fmt: skip

W = 380  # largura do cartão (a 100%)
PAD = 16
GAP = 10
ICON = 34  # quadradinho do ícone
EDGE = 14  # sobra em volta para a sombra
THEMES = {
    "dark": {"bg": "#1b1d28", "line": "#3a3e52", "text": "#f1f2f7", "muted": "#a3a8bb", "soft": "#cdd1de", "tile": "#2b2e3e",
             "btn": "#2b2e3e", "hover": "#383c50", "accent": "#6c7bff", "accent2": "#8290ff", "on": "#ffffff"},
    "light": {"bg": "#f5f6f8", "line": "#c9ced9", "text": "#1d2130", "muted": "#5b6275", "soft": "#3d4458", "tile": "#e3e6ed",
              "btn": "#e3e6ed", "hover": "#d5d9e3", "accent": "#4f5fe0", "accent2": "#4050cc", "on": "#ffffff"},
}  # fmt: skip


def buttons(item: dict, snoozing: bool = False) -> list[tuple[str, str, bool]]:
    """(texto, ação, principal) de cada botão, conforme o tipo do aviso."""
    kind = item.get("kind")
    if snoozing:
        opts = [
            o for o in SNOOZE if kind != "event" or o[1] not in ("snooze:none", "snooze:tomorrow")
        ]
        return [(t, a, False) for t, a in opts]
    if kind == "ticket" and item.get("task_id"):
        return [("Abrir", "open", True), ("Ok", "close", False)]
    if item.get("task_id"):
        return [("Concluir", "done", True), ("Adiar", "later", False), ("Abrir", "open", False)]
    if item.get("task_ids"):
        return [("Abrir o Track", "open", True), ("Adiar", "later", False)]
    if kind == "event":
        return [("Ok", "close", True), ("Adiar", "later", False), ("Abrir", "open", False)]
    if kind == "update":
        return [("Atualizar agora", "open", True), ("Depois", "close", False)]
    if kind == "test":
        return [("Funcionou!", "close", True)]
    if item.get("book"):  # pasta ou caderno que a equipe compartilhou
        return [("Abrir o Track", "open", True), ("Fechar", "close", False)]
    label = {"team": "Ver pedidos", "fun": "Ver no Ranking", "summary": "Ver o dia",
             "evening": "Ver o dia", "recap": "Ver retrospectiva"}.get(kind, "Abrir o Track")  # fmt: skip
    return [(label, "open", True), ("Fechar", "close", False)]


# ------------------------------------------------------------ letras
_FONTS: dict = {}
EMOJI = re.compile("([\U0001f000-\U0001faff☀-➿⬀-⯿⏩-⏺⌚⌛][️‍\U0001f3fb-\U0001f3ff]*)")
REG, BOLD = "segoeui.ttf", "seguisb.ttf"


def _font(name: str, size: int):
    key = (name, size)
    if key not in _FONTS:
        for file in (name, REG, "arial.ttf"):
            try:
                _FONTS[key] = ImageFont.truetype(file, size)
                break
            except OSError:
                continue
        else:
            _FONTS[key] = ImageFont.load_default(size)
    return _FONTS[key]


class _Gdi:
    """Letras do próprio Windows (GDI + ClearType), como nos outros programas. O Pillow, em tela com
    zoom de 100%, deixava o texto pequeno grosso e torto."""

    FACES = {REG: ("Segoe UI", 400), BOLD: ("Segoe UI Semibold", 600)}

    def __init__(self) -> None:
        g = self.g = ctypes.WinDLL("gdi32", use_last_error=True)
        H, N, D = wintypes.HANDLE, ctypes.c_int, wintypes.DWORD
        for name, res, args in (
            ("CreateCompatibleDC", H, [H]), ("DeleteDC", N, [H]), ("DeleteObject", N, [H]),
            ("SelectObject", H, [H, H]), ("SetBkMode", N, [H, N]), ("SetTextColor", D, [H, D]),
            ("SetTextAlign", N, [H, N]), ("GdiFlush", N, []),
            ("CreateFontW", H, [N] * 5 + [D] * 8 + [wintypes.LPCWSTR]),
            ("TextOutW", N, [H, N, N, wintypes.LPCWSTR, N]),
            ("GetTextExtentPoint32W", N, [H, wintypes.LPCWSTR, N, ctypes.c_void_p]),
            ("CreateDIBSection", H, [H, ctypes.c_void_p, wintypes.UINT, ctypes.c_void_p, H, D]),
        ):  # fmt: skip
            f = getattr(g, name)
            f.restype, f.argtypes = res, args
        self.dc = g.CreateCompatibleDC(None)
        if not self.dc:
            raise OSError("sem contexto de desenho")
        g.SetBkMode(self.dc, 1)  # fundo transparente
        g.SetTextAlign(self.dc, 24)  # y = linha de base
        self.fonts: dict = {}

    def _use(self, name: str, size: int) -> None:
        key = (name, size)
        if key not in self.fonts:
            face, weight = self.FACES[name]
            self.fonts[key] = self.g.CreateFontW(-size, 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5, 0, face)  # fmt: skip
        self.g.SelectObject(self.dc, self.fonts[key])

    def width(self, text: str, name: str, size: int) -> int:
        self._use(name, size)
        s = wintypes.SIZE()
        n = len(text.encode("utf-16-le")) // 2
        self.g.GetTextExtentPoint32W(self.dc, text, n, ctypes.byref(s))
        return s.cx

    def draw(self, img: Image.Image, texts: list[tuple]) -> None:
        """Escreve por cima da imagem; o alfa dela não muda (só escreva onde ela é opaca)."""
        w, h = img.size
        alpha = img.getchannel("A")
        head = _bitmap_head(w, h)
        bits = ctypes.c_void_p()
        bmp = self.g.CreateDIBSection(self.dc, ctypes.byref(head), 0, ctypes.byref(bits), None, 0)
        if not bmp:
            raise OSError("sem memória para as letras")
        old = self.g.SelectObject(self.dc, bmp)
        try:
            data = img.tobytes("raw", "BGRA")
            ctypes.memmove(bits, data, len(data))
            for x, y, text, name, size, fill in texts:
                self._use(name, size)
                r, g, b = (int(fill[i : i + 2], 16) for i in (1, 3, 5))
                self.g.SetTextColor(self.dc, r | g << 8 | b << 16)
                self.g.TextOutW(self.dc, round(x), round(y), text, len(text.encode("utf-16-le")) // 2)  # fmt: skip
            self.g.GdiFlush()
            out = Image.frombuffer("RGB", (w, h), ctypes.string_at(bits, w * h * 4), "raw", "BGRX")
        finally:
            self.g.SelectObject(self.dc, old)
            self.g.DeleteObject(bmp)
        img.paste(out)
        img.putalpha(alpha)


class _Pillow:
    """Reserva (fora do Windows, ou se o GDI falhar)."""

    def width(self, text: str, name: str, size: int) -> float:
        return _font(name, size).getlength(text)

    def draw(self, img: Image.Image, texts: list[tuple]) -> None:
        d = ImageDraw.Draw(img)
        for x, y, text, name, size, fill in texts:
            d.text((x, y), text, font=_font(name, size), fill=fill, anchor="ls")


_pen_lock = threading.RLock()  # o contexto de desenho é um só
_pen_now = None


def _pen():
    global _pen_now
    if _pen_now is None:
        try:
            _pen_now = _Gdi() if sys.platform == "win32" else _Pillow()
        except Exception:
            log.warning("aviso: sem as letras do Windows, uso as do Pillow", exc_info=True)
            _pen_now = _Pillow()
    return _pen_now


def _emoji(char: str, size: int) -> Image.Image:
    """Emoji desenhado grande e reduzido: no tamanho final direto ele sai serrilhado."""
    key = ("emoji", char, size)
    if key not in _FONTS:
        if len(_FONTS) > 200:
            _FONTS.clear()
        f = _font("seguiemj.ttf", size * 4)
        x0, y0, x1, y1 = f.getbbox(char, anchor="ls")
        side = max(x1 - x0, y1 - y0, 1)
        im = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        at = ((side - x1 + x0) // 2 - x0, (side - y1 + y0) // 2 - y0)
        ImageDraw.Draw(im).text(at, char, font=f, embedded_color=True, anchor="ls")
        _FONTS[key] = im.resize((size, size), Image.Resampling.LANCZOS)
    return _FONTS[key]


def _runs(text: str) -> list[tuple[str, bool]]:
    return [
        (p.replace("️", ""), True) if EMOJI.fullmatch(p) else (p, False)
        for p in EMOJI.split(text)
        if p
    ]


def _width(text: str, font: tuple) -> float:
    return sum(round(font[1] * 1.35) if e else _pen().width(p, *font) for p, e in _runs(text))


def _wrap(text: str, font: tuple, width: float, lines: int) -> list[str]:
    """Quebra em até `lines` linhas (respeita as que já vêm no texto); o que sobrar vira reticências.
    Palavra gigante é cortada."""
    out: list[str] = []
    for block in str(text).splitlines():
        cur, words = "", block.split()
        while words:
            w = words.pop(0)
            trial = f"{cur} {w}".strip()
            if _width(trial, font) <= width:
                cur = trial
                continue
            if not cur:  # não cabe nem sozinha
                n = len(w)
                while n > 1 and _width(w[:n], font) > width:
                    n -= 1
                cur, rest = w[:n], w[n:]
                if rest:
                    words.insert(0, rest)
            else:
                words.insert(0, w)
            out.append(cur)
            cur = ""
        if cur:
            out.append(cur)
    if len(out) > lines:
        cur = out[lines - 1]
        while cur and _width(cur + "…", font) > width:
            cur = cur[:-1]
        out = [*out[: lines - 1], cur.rstrip() + "…"]
    return out


# ------------------------------------------------------------ desenho
def draw(items: list[dict], s: float = 1.0, theme: str = "dark", snoozing: int | None = None,
         hover: tuple | None = None, more: int = 0):  # fmt: skip
    """Desenha os cartões. Devolve a imagem (fundo transparente, com EDGE de sombra em volta) e as
    áreas clicáveis [(x0, y0, x1, y1, id do aviso, ação)]."""
    with _pen_lock:
        try:
            return _draw(items, s, theme, snoozing, hover, more)
        except Exception:
            global _pen_now
            if isinstance(_pen_now, _Pillow):
                raise
            log.warning("aviso: as letras do Windows falharam", exc_info=True)
            _pen_now = _Pillow()
            return _draw(items, s, theme, snoozing, hover, more)


def _draw(items, s, theme, snoozing, hover, more):
    c = THEMES.get(theme, THEMES["dark"])
    px = lambda v: round(v * s)  # noqa: E731
    f_title, f_body, f_small, f_btn = (BOLD, px(15)), (REG, px(14)), (REG, px(12)), (BOLD, px(13))
    edge, left, text_x = px(EDGE), px(EDGE + PAD), px(EDGE + PAD + ICON + 12)
    right = edge + px(W)
    inner = right - px(PAD) - text_x

    cards = []
    for it in items:
        title = str(it.get("title") or "").strip()
        m = EMOJI.match(title)  # o emoji do título vira o ícone
        icon, title = (m[0], title[m.end() :].strip()) if m else ("🔔", title)
        title = _wrap(title, f_title, inner, 2)
        body = _wrap(it.get("body") or "", f_body, inner, 3)
        snz = snoozing == it["id"]
        height = px(PAD + 12) + px(22) * len(title) + px(20) * len(body) + px(14 + 32 + PAD)
        if snz:
            height += px(20)
        cards.append((it, icon.replace("️", ""), title, body, snz, height))
    top = edge + (px(28) if more else 0)
    total = top + sum(k[-1] for k in cards) + px(GAP) * max(0, len(cards) - 1) + edge
    size = (px(W) + 2 * edge, max(1, total))

    # formas 4x maiores e reduzidas depois: canto liso em qualquer zoom
    big = Image.new("RGBA", (size[0] * 4, size[1] * 4), c["bg"] + "00")
    d4 = ImageDraw.Draw(big)

    def box(x0, y0, x1, y1, r, fill, line=None) -> None:
        w = max(1, round(s)) * 4 if line else 0
        d4.rounded_rectangle((x0 * 4, y0 * 4, x1 * 4 - 1, y1 * 4 - 1), r * 4, fill, line, w)

    texts: list[tuple] = []
    emojis: list[tuple] = []
    hits: list[tuple] = []

    def put(x, base, text: str, font: tuple, fill: str) -> None:
        for part, is_emoji in _runs(text):
            if is_emoji:
                k = round(font[1] * 1.12)
                emojis.append((_emoji(part, k), (round(x), base - round(k * 0.84))))
                x += round(font[1] * 1.35)
            else:
                texts.append((x, base, part, *font, fill))
                x += _pen().width(part, *font)

    shadow = Image.new("L", size, 0)
    sd = ImageDraw.Draw(shadow)
    y = top
    if more:
        label = f"+{more} aviso{'s' if more > 1 else ''}"
        w = round(_width(label, f_small)) + px(22)
        box(right - w, edge, right, edge + px(22), px(11), c["bg"], c["line"])
        put(right - w + px(11), edge + px(15), label, f_small, c["muted"])
    for it, icon, title, body, snz, height in cards:
        sd.rounded_rectangle((edge, y + px(3), right, y + height + px(2)), px(14), fill=110)
        box(edge, y, right, y + height, px(14), c["bg"], c["line"])
        box(left, y + px(PAD), left + px(ICON), y + px(PAD + ICON), px(10), c["tile"])
        k = px(22)
        emojis.append((_emoji(icon, k), (left + (px(ICON) - k) // 2, y + px(PAD) + (px(ICON) - k) // 2)))  # fmt: skip
        at = str(it.get("at") or "")[11:16]
        ty = y + px(PAD + 10)
        put(text_x, ty, f"Track · {at}" if at else "Track", f_small, c["muted"])
        # fechar
        cx, cy = right - px(PAD + 4), y + px(PAD + 5)
        if hover == (it["id"], "close_x"):
            r = px(12)
            box(cx - r, cy - r, cx + r, cy + r, r, c["hover"])
        k, w = 4.5 * s, max(5, round(1.4 * s * 4))
        for a, b in ((-k, k), (k, -k)):
            d4.line([(cx + a) * 4, (cy - k) * 4, (cx + b) * 4, (cy + k) * 4], c["muted"], w)
        hits.append((cx - px(16), cy - px(16), cx + px(16), cy + px(16), it["id"], "close_x"))
        ty += px(2)
        for ln in title:
            ty += px(22)
            put(text_x, ty, ln, f_title, c["text"])
        for ln in body:
            ty += px(20)
            put(text_x, ty, ln, f_body, c["soft"])
        by = y + height - px(PAD + 32)
        bx = left if snz else text_x  # o adiar tem 5 botões: usa a largura toda
        if snz:
            put(bx, by - px(9), "Avisar de novo em:", f_small, c["muted"])
        side = px(8 if snz else 14)
        for label, action, primary in buttons(it, snz):
            lw = round(_width(label, f_btn))
            on = hover == (it["id"], action)
            if primary:
                fill = c["accent2"] if on else c["accent"]
            else:
                fill = c["hover"] if on else c["btn"]
            x1 = bx + lw + 2 * side
            box(bx, by, x1, by + px(32), px(9), fill)
            put(bx + side, by + px(21), label, f_btn, c["on"] if primary else c["text"])
            hits.append((bx, by, x1, by + px(32), it["id"], action))
            bx = x1 + px(6)
        y += height + px(GAP)

    img = Image.new("RGBA", size, (0, 0, 0, 0))
    img.putalpha(shadow.filter(ImageFilter.GaussianBlur(5 * s)))
    img.alpha_composite(big.resize(size, Image.Resampling.BOX))
    for im, at in emojis:
        img.alpha_composite(im, at)
    _pen().draw(img, texts)
    return img, hits


def _bitmap_head(w: int, h: int):
    """Cabeçalho de imagem de 32 bits do Windows, de cima para baixo."""
    n = ctypes.c_uint32 * 10
    return n(40, w, -h & 0xFFFFFFFF, 1 | 32 << 16, 0, 0, 0, 0, 0, 0)


# ------------------------------------------------------------ janela
WM_APP_SYNC = 0x8001
WM_APP_QUIT = 0x8002


class NoticeWindow:
    """Uma janela para todos os avisos. `on_action(item, ação)` roda num fio próprio."""

    def __init__(self, on_action: Callable[[dict, str], None], theme: Callable[[], str] = lambda: "dark",
                 sound: Callable[[], bool] = lambda: True) -> None:  # fmt: skip
        self.on_action, self.theme, self.sound = on_action, theme, sound
        self.items: list[dict] = []  # mais novo no fim (embaixo, perto do relógio)
        self._until: dict[int, float | None] = {}
        self._lock = threading.Lock()
        self._ready = threading.Event()
        self._hwnd = None
        self._hits: list[tuple] = []
        self._hover: tuple | None = None
        self._inside = False
        self._snoozing: int | None = None
        self._place: tuple | None = None
        self.ok = False

    # ---------------------------------------------------- de fora (qualquer fio)
    def start(self) -> bool:
        if sys.platform != "win32":
            return False
        threading.Thread(target=self._run, name="aviso", daemon=True).start()
        self._ready.wait(5)
        return self.ok

    def show(self, item: dict) -> bool:
        """Mostra o aviso. False = não deu (quem chama usa a notificação do Windows)."""
        if not self.ok:
            return False
        ttl = TTL.get(item.get("kind"), TTL_DEFAULT)
        with self._lock:
            if any(i["id"] == item["id"] for i in self.items):
                return True
            self.items.append(item)
            self._until[item["id"]] = None if ttl is None else time.monotonic() + ttl
        self._post(WM_APP_SYNC)
        if self.sound():
            try:
                import winsound

                winsound.PlaySound(
                    "SystemNotification",
                    winsound.SND_ALIAS | winsound.SND_ASYNC | winsound.SND_NODEFAULT,
                )
            except Exception:
                pass
        return True

    def dismiss(self, item_id: int) -> None:
        with self._lock:
            self.items = [i for i in self.items if i["id"] != item_id]
            self._until.pop(item_id, None)
        self._post(WM_APP_SYNC)

    def stop(self) -> None:
        self._post(WM_APP_QUIT)

    def _post(self, msg: int) -> None:
        if self._hwnd:
            ctypes.windll.user32.PostMessageW(wintypes.HWND(self._hwnd), msg, 0, 0)

    # ---------------------------------------------------- fio da janela
    def _run(self) -> None:
        try:
            self._create()
            self.ok = True
        except Exception:
            log.warning(
                "janela de aviso indisponível; fica a notificação do Windows", exc_info=True
            )
            return
        finally:
            self._ready.set()
        u = self._u
        msg = wintypes.MSG()
        while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            u.TranslateMessage(ctypes.byref(msg))
            u.DispatchMessageW(ctypes.byref(msg))
        self.ok = False

    def _create(self) -> None:
        u = self._u = ctypes.WinDLL("user32", use_last_error=True)
        g = self._g = ctypes.WinDLL("gdi32", use_last_error=True)
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        H = wintypes.HANDLE
        try:  # nítido em tela com zoom 125%/150%, mesmo que o resto do programa não seja
            u.SetThreadDpiAwarenessContext.argtypes = [H]
            u.SetThreadDpiAwarenessContext.restype = H
            u.SetThreadDpiAwarenessContext(H(-4))
        except AttributeError:
            pass
        LRESULT = ctypes.c_ssize_t
        proto = ctypes.WINFUNCTYPE(
            LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
        )
        u.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        u.DefWindowProcW.restype = LRESULT
        u.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
                                      ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                      wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID]  # fmt: skip
        u.CreateWindowExW.restype = wintypes.HWND
        u.LoadCursorW.argtypes, u.LoadCursorW.restype = [wintypes.HINSTANCE, ctypes.c_void_p], H
        u.SetCursor.argtypes = [H]
        u.SetTimer.argtypes = [wintypes.HWND, ctypes.c_size_t, wintypes.UINT, ctypes.c_void_p]
        u.GetDC.argtypes, u.GetDC.restype = [wintypes.HWND], wintypes.HDC
        u.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
        u.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        u.SetWindowPos.argtypes = [
            wintypes.HWND,
            wintypes.HWND,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.UINT,
        ]
        u.UpdateLayeredWindow.argtypes = [wintypes.HWND, wintypes.HDC, ctypes.c_void_p, ctypes.c_void_p, wintypes.HDC,
                                          ctypes.c_void_p, wintypes.COLORREF, ctypes.c_void_p, wintypes.DWORD]  # fmt: skip
        u.MonitorFromPoint.argtypes, u.MonitorFromPoint.restype = (
            [wintypes.POINT, wintypes.DWORD],
            H,
        )
        u.GetMonitorInfoW.argtypes = [H, ctypes.c_void_p]
        g.CreateCompatibleDC.argtypes, g.CreateCompatibleDC.restype = [wintypes.HDC], wintypes.HDC
        g.CreateDIBSection.argtypes = [
            wintypes.HDC,
            ctypes.c_void_p,
            wintypes.UINT,
            ctypes.c_void_p,
            H,
            wintypes.DWORD,
        ]
        g.CreateDIBSection.restype = wintypes.HBITMAP
        g.SelectObject.argtypes, g.SelectObject.restype = [wintypes.HDC, H], H
        g.DeleteObject.argtypes, g.DeleteDC.argtypes = [H], [wintypes.HDC]
        k.GetModuleHandleW.argtypes, k.GetModuleHandleW.restype = (
            [wintypes.LPCWSTR],
            wintypes.HMODULE,
        )

        class WNDCLASS(ctypes.Structure):
            _fields_ = [("style", wintypes.UINT), ("proc", proto), ("cls", ctypes.c_int), ("wnd", ctypes.c_int),
                        ("inst", wintypes.HINSTANCE), ("icon", H), ("cursor", H), ("brush", H),
                        ("menu", wintypes.LPCWSTR), ("name", wintypes.LPCWSTR)]  # fmt: skip

        self._proc = proto(self._wndproc)  # precisa continuar vivo
        inst = k.GetModuleHandleW(None)
        self._arrow, self._hand = u.LoadCursorW(None, 32512), u.LoadCursorW(None, 32649)
        wc = WNDCLASS(0, self._proc, 0, 0, inst, None, self._arrow, None, None, "TrackAviso")
        u.RegisterClassW(ctypes.byref(wc))
        # camadas | sempre na frente | fora da barra de tarefas | não rouba o teclado
        ex = 0x00080000 | 0x00000008 | 0x00000080 | 0x08000000
        hwnd = u.CreateWindowExW(
            ex, "TrackAviso", "Aviso do Track", 0x80000000, 0, 0, 1, 1, None, None, inst, None
        )
        if not hwnd:
            raise ctypes.WinError(ctypes.get_last_error())
        self._hwnd = hwnd
        u.SetTimer(hwnd, 1, 1000, None)

    def _area(self) -> tuple[int, int, int, int, float]:
        """Área livre do monitor principal (sem a barra de tarefas) e o zoom dele."""

        class INFO(ctypes.Structure):
            _fields_ = [
                ("size", wintypes.DWORD),
                ("mon", wintypes.RECT),
                ("work", wintypes.RECT),
                ("flags", wintypes.DWORD),
            ]

        mon = self._u.MonitorFromPoint(wintypes.POINT(0, 0), 1)
        info = INFO(ctypes.sizeof(INFO))
        self._u.GetMonitorInfoW(mon, ctypes.byref(info))
        dpi = wintypes.UINT(96)
        try:
            ctypes.windll.shcore.GetDpiForMonitor(
                wintypes.HANDLE(mon), 0, ctypes.byref(dpi), ctypes.byref(wintypes.UINT())
            )
        except (AttributeError, OSError):
            pass
        w = info.work
        return w.left, w.top, w.right, w.bottom, max(1.0, dpi.value / 96)

    @staticmethod
    def _presenting() -> bool:
        """Jogo em tela cheia ou modo apresentação do Windows: segura o aviso até acabar."""
        st = ctypes.c_int()
        try:
            ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(st))
        except (AttributeError, OSError):
            return False
        return st.value in (3, 4)

    def _sync(self) -> None:
        u, hwnd = self._u, self._hwnd
        with self._lock:
            items = list(self.items)
        if not items or self._presenting():
            u.ShowWindow(hwnd, 0)
            self._place = None
            self._hover, self._inside = None, False
            if not items:
                self._snoozing = None
            return
        left, top, right, bottom, s = self._area()
        n = MAX_CARDS
        while True:  # tela baixa: menos cartões de cada vez
            shown = items[-n:]
            img, hits = draw(
                shown, s, self.theme(), self._snoozing, self._hover, len(items) - len(shown)
            )
            if n == 1 or img.height <= bottom - top - round(24 * s):
                break
            n -= 1
        self._hits = hits
        m = round((12 - EDGE) * s)  # a sombra faz parte da imagem
        self._blit(img, right - img.width - m, bottom - img.height - m)
        self._place = (left, top, right, bottom, s)

    def _blit(self, img: Image.Image, x: int, y: int) -> None:
        """Imagem com transparência para a tela (UpdateLayeredWindow quer BGRA já multiplicado pelo alfa)."""
        u, g = self._u, self._g
        w, h = img.size
        r, gg, b, a = img.split()
        from PIL import ImageChops

        data = Image.merge(
            "RGBA", [ImageChops.multiply(ch, a) for ch in (b, gg, r)] + [a]
        ).tobytes()

        head = _bitmap_head(w, h)
        bits = ctypes.c_void_p()
        screen = u.GetDC(None)
        mem = g.CreateCompatibleDC(screen)
        bmp = g.CreateDIBSection(screen, ctypes.byref(head), 0, ctypes.byref(bits), None, 0)
        old = None
        try:
            if not bmp:
                raise OSError("sem memória de vídeo para o aviso")
            ctypes.memmove(bits, data, len(data))
            old = g.SelectObject(mem, bmp)
            pos, size, src = wintypes.POINT(x, y), wintypes.SIZE(w, h), wintypes.POINT(0, 0)
            blend = (ctypes.c_ubyte * 4)(0, 0, 255, 1)
            u.UpdateLayeredWindow(self._hwnd, screen, ctypes.byref(pos), ctypes.byref(size), mem, ctypes.byref(src),
                                  0, ctypes.byref(blend), 2)  # fmt: skip
        finally:
            if old:
                g.SelectObject(mem, old)
            if bmp:
                g.DeleteObject(bmp)
            g.DeleteDC(mem)
            u.ReleaseDC(None, screen)
        u.ShowWindow(self._hwnd, 4)  # mostra sem pegar o foco
        u.SetWindowPos(self._hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010)

    def _tick(self) -> None:
        now = time.monotonic()
        with self._lock:
            if self._inside:  # com o mouse em cima não some
                for k, t in self._until.items():
                    if t is not None:
                        self._until[k] = max(t, now + 4)
            gone = {k for k, t in self._until.items() if t is not None and t <= now}
            if gone:
                self.items = [i for i in self.items if i["id"] not in gone]
                for k in gone:
                    self._until.pop(k, None)
            has = bool(self.items)
        # refaz se algo saiu, se a tela mudou (monitor, zoom, barra) ou se estava esperando a apresentação
        if gone or (
            has and (self._place is None or self._place != self._area() or self._presenting())
        ):
            self._sync()

    def _hit(self, lp: int) -> tuple | None:
        x, y = ctypes.c_short(lp & 0xFFFF).value, ctypes.c_short((lp >> 16) & 0xFFFF).value
        return next(
            ((i, a) for x0, y0, x1, y1, i, a in self._hits if x0 <= x <= x1 and y0 <= y <= y1), None
        )

    def _click(self, hit: tuple) -> None:
        item_id, action = hit
        item = next((i for i in self.items if i["id"] == item_id), None)
        if item is None:
            return
        if action == "later":
            self._snoozing = item_id
            self._hover = None
            self._sync()
            return
        self._snoozing = None
        self.dismiss(item_id)
        act = "close" if action == "close_x" else action

        def run() -> None:
            try:
                self.on_action(item, act)
            except Exception:
                log.warning("ação do aviso falhou (%s)", act, exc_info=True)

        threading.Thread(target=run, name="aviso-acao", daemon=True).start()

    def _wndproc(self, hwnd, msg, wp, lp):
        try:
            if msg == WM_APP_SYNC:
                self._sync()
                return 0
            if msg == 0x0113:  # WM_TIMER
                self._tick()
                return 0
            if msg == 0x0021:  # WM_MOUSEACTIVATE: clicar não tira o foco de onde a pessoa está
                return 3
            if msg == 0x0200:  # WM_MOUSEMOVE
                if not self._inside:
                    self._inside = True
                    self._watch_leave()
                hit = self._hit(lp)
                if hit != self._hover:
                    self._hover = hit
                    self._sync()
                return 0
            if msg == 0x02A3:  # WM_MOUSELEAVE
                self._inside = False
                if self._hover:
                    self._hover = None
                    self._sync()
                return 0
            if msg == 0x0020:  # WM_SETCURSOR
                self._u.SetCursor(self._hand if self._hover else self._arrow)
                return 1
            if msg == 0x0202:  # WM_LBUTTONUP
                hit = self._hit(lp)
                if hit:
                    self._click(hit)
                return 0
            if msg == WM_APP_QUIT:
                self._u.DestroyWindow(wintypes.HWND(hwnd))
                return 0
            if msg == 0x0002:  # WM_DESTROY
                self._u.PostQuitMessage(0)
                return 0
        except Exception:
            log.warning("falha na janela de aviso", exc_info=True)
        return self._u.DefWindowProcW(hwnd, msg, wp, lp)

    def _watch_leave(self) -> None:
        class TME(ctypes.Structure):
            _fields_ = [
                ("size", wintypes.DWORD),
                ("flags", wintypes.DWORD),
                ("hwnd", wintypes.HWND),
                ("time", wintypes.DWORD),
            ]

        t = TME(ctypes.sizeof(TME), 2, self._hwnd, 0)
        self._u.TrackMouseEvent(ctypes.byref(t))


def track_in_front() -> bool:
    """A janela do Track está aberta e é a que a pessoa está usando? (Aí o aviso sai dentro dela.)"""
    if sys.platform != "win32":
        return False
    import os

    from . import winframe

    u = ctypes.windll.user32
    u.GetForegroundWindow.restype = wintypes.HWND
    front = u.GetForegroundWindow()
    if not front or front not in winframe.app_windows() or u.IsIconic(wintypes.HWND(front)):
        return False
    pid = wintypes.DWORD()
    u.GetWindowThreadProcessId(wintypes.HWND(front), ctypes.byref(pid))
    return pid.value == os.getpid()


if __name__ == "__main__":  # ver o desenho: python -m track.aviso saida.png
    now = datetime.now().isoformat(timespec="minutes")
    demo = [
        {"id": 1, "at": now, "title": "☀️ Seu dia no Track", "body": "3 para hoje · 1 atrasada(s)", "kind": "summary"},
        {"id": 2, "at": now, "title": "⏰ Lembrete", "body": "Enviar o relatório de exemplo para a área (entrega hoje às 17:00)", "kind": "reminder", "task_id": 9},
        {"id": 3, "at": now, "title": "🔔 Entrega às 14:30 (em 30 min)", "body": "Conferir a planilha fictícia 📊", "kind": "due", "task_id": 8},
    ]  # fmt: skip
    for th in ("dark", "light"):
        draw(demo, 1.5, th, 3, None, 2)[0].save(Path(sys.argv[1]).with_suffix(f".{th}.png"))
