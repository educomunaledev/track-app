"""Barra de título própria (janela sem a moldura do Windows), igual ao BAI.

A janela abre sem a moldura e a própria página desenha a barra (minimizar, maximizar, fechar),
arrasta a janela e muda o tamanho pelas bordas, chamando estas funções pela ponte do pywebview
(`desktop.WindowApi`). No Windows 11 o próprio Windows arredonda os cantos e pinta a borda fina
na cor do tema (decorate); no 10 a borda é desenhada pela página.

Para testar a barra do Windows: TRACK_TITLEBAR=native.
"""

from __future__ import annotations

import os
import sys
import threading

from . import APP_NAME

_lock = threading.Lock()
_saved: dict[int, tuple[int, int, int, int]] = {}  # janela -> posição antes de "maximizar"

SWP_NOZORDER, SWP_NOACTIVATE = 0x0004, 0x0010


def custom_frame_wanted() -> bool:
    forced = os.environ.get("TRACK_TITLEBAR", "").strip().lower()
    if forced in {"custom", "native"}:
        return forced == "custom"
    return os.name == "nt"  # barra própria em todo Windows


def _win11() -> bool:
    try:
        return os.name == "nt" and sys.getwindowsversion().build >= 22000
    except Exception:
        return False


def on_screen() -> bool:
    """A janela do Track está aberta (nem na bandeja, nem minimizada)?"""
    import ctypes

    return any(not ctypes.windll.user32.IsIconic(h) for h in app_windows())


def app_windows(title: str = APP_NAME, visible: bool = True) -> list[int]:
    """Janelas deste processo com o título do Track (por padrão, só as visíveis)."""
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    pid = os.getpid()
    found: list[int] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and (not visible or user32.IsWindowVisible(hwnd)):
            buf = ctypes.create_unicode_buffer(64)
            user32.GetWindowTextW(hwnd, buf, 64)
            if buf.value == title:
                found.append(hwnd)
        return True

    user32.EnumWindows(each, 0)
    return found


def _hwnd() -> int | None:
    found = app_windows()
    return found[0] if found else None


def _rect(hwnd: int) -> tuple[int, int, int, int]:
    import ctypes
    from ctypes import wintypes

    r = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(r))
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def _set(hwnd: int, x: int, y: int, w: int, h: int) -> None:
    import ctypes
    from ctypes import wintypes

    ctypes.windll.user32.SetWindowPos(
        wintypes.HWND(hwnd), None, int(x), int(y), int(w), int(h), SWP_NOZORDER | SWP_NOACTIVATE
    )


def _work_area(hwnd: int) -> tuple[int, int, int, int]:
    """Área útil do monitor onde a janela está (sem a barra de tarefas)."""
    import ctypes
    from ctypes import wintypes

    class MONITORINFO(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.DWORD),
            ("rcMonitor", wintypes.RECT),
            ("rcWork", wintypes.RECT),
            ("dwFlags", wintypes.DWORD),
        ]

    user32 = ctypes.windll.user32
    user32.MonitorFromWindow.restype = wintypes.HMONITOR
    mon = user32.MonitorFromWindow(wintypes.HWND(hwnd), 2)  # o mais próximo
    info = MONITORINFO()
    info.cbSize = ctypes.sizeof(MONITORINFO)
    user32.GetMonitorInfoW(mon, ctypes.byref(info))
    r = info.rcWork
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def is_maximized() -> bool:
    hwnd = _hwnd()
    return bool(hwnd and hwnd in _saved)


def info() -> dict:
    return {
        "custom": custom_frame_wanted(),
        "maximized": is_maximized(),
        "rounded": _win11(),  # o Windows desenha cantos e borda (decorate)
    }


# cor da borda fina (COLORREF 0x00BBGGRR), igual à linha da interface
BORDER = {"dark": 0x0047322D, "light": 0x00EEE0DD}  # --line escuro (#2d3247) e claro (#dde0ee)
_theme = {"now": "dark"}


def decorate(theme: str | None = None, hwnd: int | None = None) -> bool:
    """Windows 11: cantos arredondados (menos quando ocupa a tela) e borda na cor do tema."""
    if theme:
        _theme["now"] = "light" if theme == "light" else "dark"
    if not _win11():
        return False
    try:
        import ctypes
        from ctypes import wintypes

        dwm = ctypes.windll.dwmapi
        ok = False
        for h in [hwnd] if hwnd else app_windows():
            corner = ctypes.c_int(1 if h in _saved else 2)  # DWMWCP_DONOTROUND / ROUND
            dwm.DwmSetWindowAttribute(wintypes.HWND(h), 33, ctypes.byref(corner), 4)
            border = ctypes.c_int(BORDER[_theme["now"]])
            ok = dwm.DwmSetWindowAttribute(wintypes.HWND(h), 34, ctypes.byref(border), 4) == 0
        return ok
    except Exception:
        return False


def rect() -> dict | None:
    hwnd = _hwnd()
    if not hwnd:
        return None
    x, y, w, h = _rect(hwnd)
    return {"x": x, "y": y, "w": w, "h": h, "maximized": hwnd in _saved}


def set_rect(x: int, y: int, w: int, h: int) -> None:
    hwnd = _hwnd()
    if hwnd:
        _set(hwnd, x, y, w, h)


def minimize() -> None:
    import ctypes

    hwnd = _hwnd()
    if hwnd:
        ctypes.windll.user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE


def toggle_maximize() -> bool:
    """Ocupa a área útil do monitor (sem cobrir a barra de tarefas) ou volta ao tamanho de antes.

    Janela sem moldura "maximizada" pelo Windows cobriria a barra de tarefas; por isso é feito
    aqui. Devolve se ficou maximizada.
    """
    hwnd = _hwnd()
    if not hwnd:
        return False
    with _lock:
        if hwnd in _saved:
            _set(hwnd, *_saved.pop(hwnd))
            maxed = False
        else:
            _saved[hwnd] = _rect(hwnd)
            _set(hwnd, *_work_area(hwnd))
            maxed = True
    decorate(hwnd=hwnd)  # cantos retos quando ocupa a tela
    return maxed


def restore_under(px: int, py: int) -> dict | None:
    """Arrastou a janela maximizada: volta ao tamanho de antes, embaixo do cursor."""
    hwnd = _hwnd()
    if not hwnd:
        return None
    with _lock:
        saved = _saved.pop(hwnd, None)
    if saved is None:
        return rect()
    _, _, w, h = saved
    x, y = int(px - w / 2), int(py - 16)
    _set(hwnd, x, y, w, h)
    decorate(hwnd=hwnd)
    return {"x": x, "y": y, "w": w, "h": h, "maximized": False}


def center_initial() -> bool:
    """Antes de aparecer: centraliza a janela (ainda escondida) na área útil do monitor
    principal; se ela for maior que a tela, diminui para caber (com margem)."""
    try:
        found = app_windows(visible=False)
        if not found:
            return False
        hwnd = found[0]
        _, _, w, h = _rect(hwnd)
        ax, ay, aw, ah = _work_area(hwnd)
        w, h = min(w, int(aw * 0.94)), min(h, int(ah * 0.94))
        _set(hwnd, ax + (aw - w) // 2, ay + (ah - h) // 2, w, h)
        return True
    except Exception:
        return False


def maximize_initial() -> None:
    """Tela pequena: abre ocupando a área útil (no lugar do maximizar do Windows)."""
    hwnd = _hwnd()
    if hwnd and hwnd not in _saved:
        toggle_maximize()


def set_icon(ico: str, title: str = APP_NAME) -> bool:
    """Põe o ícone do Track na janela (barra de tarefas e Alt+Tab). Janela sem moldura às
    vezes ficava com ícone em branco; aqui ele vem do .ico, direto na janela e na classe dela."""
    try:
        import ctypes

        user32 = ctypes.windll.user32
        user32.LoadImageW.restype = ctypes.c_void_p
        user32.SendMessageW.argtypes = [
            ctypes.c_void_p,
            ctypes.c_uint,
            ctypes.c_void_p,
            ctypes.c_void_p,
        ]
        set_class = getattr(user32, "SetClassLongPtrW", None) or user32.SetClassLongW
        set_class.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
        big_px, small_px = user32.GetSystemMetrics(11), user32.GetSystemMetrics(49)  # SM_CXICON
        big = user32.LoadImageW(None, ico, 1, big_px or 32, big_px or 32, 0x10)  # LR_LOADFROMFILE
        small = user32.LoadImageW(None, ico, 1, small_px or 16, small_px or 16, 0x10)
        if not big and not small:
            return False
        done = False
        for hwnd in app_windows(title):
            if big:
                user32.SendMessageW(hwnd, 0x80, 1, big)  # WM_SETICON, ICON_BIG
                set_class(hwnd, -14, big)  # GCLP_HICON
            if small:
                user32.SendMessageW(hwnd, 0x80, 0, small)  # ICON_SMALL
                set_class(hwnd, -34, small)  # GCLP_HICONSM
            done = True
        return done
    except Exception:
        return False
