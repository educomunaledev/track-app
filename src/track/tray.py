"""Ícone do Track na bandeja (perto do relógio) e notificações do Windows.

Usa pystray (ctypes puro no Windows). A notificação sai pelo próprio ícone (Shell_NotifyIcon),
que o Windows 10/11 mostra como notificação normal; clicar nela abre a janela.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable

from . import APP_NAME, paths

log = logging.getLogger("track")
NIN_BALLOONUSERCLICK = 0x405


def _image():
    from PIL import Image, ImageDraw

    png = paths.WEB_DIR / "static" / "icons" / "track-64.png"
    if png.exists():
        return Image.open(png)
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((2, 2, 62, 62), 16, fill=(124, 140, 255, 255))
    d.line((18, 34, 28, 44, 46, 22), fill="white", width=7)
    return img


def _dotted(img):
    """O ícone com a bolinha vermelha (demanda sem resposta). Grande: na bandeja ele tem uns 16 px."""
    from PIL import Image, ImageDraw

    big = img.convert("RGBA").resize((256, 256), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    d.ellipse((116, 0, 255, 139), fill=(0, 0, 0, 0))  # respiro em volta, em qualquer cor de barra
    d.ellipse((132, 0, 255, 123), fill=(255, 59, 86, 255))
    return big.resize((64, 64), Image.LANCZOS)


class Tray:
    def __init__(self, on_open: Callable[[], None], on_quit: Callable[[], None],
                 on_new: Callable[[], None] | None = None) -> None:  # fmt: skip
        self.on_open, self.on_quit, self.on_new = on_open, on_quit, on_new
        self.icon = None
        self.waiting = 0  # demandas sem resposta, já mostradas no ícone
        self.ready = threading.Event()

    def start(self) -> bool:
        try:
            import pystray
            from pystray._win32 import Icon as WinIcon
        except Exception:
            log.warning("bandeja indisponível", exc_info=True)
            return False
        tray = self

        class Icon(WinIcon):
            def _on_notify(self, wparam, lparam):  # clique na notificação abre a janela
                if lparam == NIN_BALLOONUSERCLICK:
                    tray._safe(tray.on_open)
                    return
                super()._on_notify(wparam, lparam)

        items = [pystray.MenuItem("Abrir o Track", lambda: self._safe(self.on_open), default=True)]
        if self.on_new:
            items.append(pystray.MenuItem("Nova tarefa…", lambda: self._safe(self.on_new)))
        items += [
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Sair", lambda: self._safe(self.on_quit)),
        ]
        self.icon = Icon(APP_NAME, _image(), APP_NAME, menu=pystray.Menu(*items))

        def run() -> None:
            try:
                self.icon.run(setup=lambda i: (setattr(i, "visible", True), self.ready.set()))
            except Exception:
                log.warning("bandeja parou", exc_info=True)
                self.ready.set()

        threading.Thread(target=run, name="bandeja", daemon=True).start()
        self.ready.wait(5)
        return True

    def _safe(self, fn: Callable[[], None]) -> None:
        try:
            fn()
        except Exception:
            log.warning("ação da bandeja falhou", exc_info=True)

    def mark(self, n: int) -> None:
        """Bolinha vermelha no ícone enquanto houver demanda sem resposta; o texto diz quantas."""
        if self.icon is None or n == self.waiting:
            return
        if bool(n) != bool(self.waiting):
            self.icon.icon = _dotted(_image()) if n else _image()
        some = "demanda espera" if n == 1 else "demandas esperam"
        self.icon.title = f"{APP_NAME} · {n} {some} a sua resposta" if n else APP_NAME
        self.waiting = n

    def notify(self, title: str, message: str) -> None:
        if self.icon is None:
            return
        try:
            self.icon.remove_notification()
        except Exception:
            pass
        self.icon.notify(message[:250] or " ", title[:60])

    def stop(self) -> None:
        if self.icon is not None:
            try:
                self.icon.stop()
            except Exception:
                pass
