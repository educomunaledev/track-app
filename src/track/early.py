r"""Primeiro segundo da abertura: sinal de vida e registro (trazido do BAI 0.13.3).

Por quê: no PC da empresa o Track "não abriu": ficou em segundo plano no Gerenciador de
Tarefas sem mostrar nada. A janela só aparece depois de carregar o Python, o .NET e o
componente de janela (centenas de arquivos); com o antivírus conferindo cada arquivo isso pode
levar minutos sem nenhum sinal. (No servidor da empresa abriu normalmente.)

O que este módulo faz, antes de qualquer coisa pesada (só biblioteca padrão e ctypes):

1. **Janelinha nativa** ("Track está abrindo…") desenhada direto pelo Windows em cerca de um
   segundo. Mostra o passo atual, avisa quando está demorando e tem um X para desistir.
2. **abertura.log** (em %LOCALAPPDATA%\Track\logs) com cada passo e o tempo desde o clique.

Não importe nada pesado aqui.
"""

from __future__ import annotations

import os
import threading
import time
from datetime import datetime
from pathlib import Path

from . import APP_NAME, __version__, paths

NATIVE_TITLE = f"{APP_NAME} · iniciando"
SLOW_S = 25  # a janelinha avisa que está demorando

_T0 = time.time()
_ui: dict = {}


# ------------------------------------------------------------------ registro
def log_file() -> Path:
    return paths.log_dir() / "abertura.log"


def trace(text: str) -> None:
    """Uma linha no abertura.log com o tempo desde o clique (nunca falha)."""
    try:
        paths.log_dir().mkdir(parents=True, exist_ok=True)
        with open(log_file(), "a", encoding="utf-8") as fh:
            fh.write(
                f"{datetime.now():%Y-%m-%d %H:%M:%S} [{os.getpid()}] "
                f"+{time.time() - _T0:.1f}s {text}\n"
            )
    except OSError:
        pass


# ----------------------------------------------------------- Windows (ctypes)
def _win():
    import ctypes
    from ctypes import wintypes as W

    if "api" in _ui:
        return _ui["api"]
    u = ctypes.WinDLL("user32", use_last_error=True)
    g = ctypes.WinDLL("gdi32")
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    lres = ctypes.c_ssize_t
    proc = ctypes.WINFUNCTYPE(lres, W.HWND, W.UINT, W.WPARAM, W.LPARAM)

    class WNDCLASSEXW(ctypes.Structure):
        _fields_ = [
            ("cbSize", W.UINT), ("style", W.UINT), ("lpfnWndProc", proc),
            ("cbClsExtra", ctypes.c_int), ("cbWndExtra", ctypes.c_int),
            ("hInstance", W.HINSTANCE), ("hIcon", W.HICON), ("hCursor", W.HANDLE),
            ("hbrBackground", W.HBRUSH), ("lpszMenuName", W.LPCWSTR),
            ("lpszClassName", W.LPCWSTR), ("hIconSm", W.HICON),
        ]  # fmt: skip

    class PAINTSTRUCT(ctypes.Structure):
        _fields_ = [
            ("hdc", W.HDC), ("fErase", W.BOOL), ("rcPaint", W.RECT), ("fRestore", W.BOOL),
            ("fIncUpdate", W.BOOL), ("rgbReserved", ctypes.c_byte * 32),
        ]  # fmt: skip

    i, p = ctypes.c_int, ctypes.c_void_p
    sigs = {
        (u, "DefWindowProcW"): ([W.HWND, W.UINT, W.WPARAM, W.LPARAM], lres),
        (u, "RegisterClassExW"): ([ctypes.POINTER(WNDCLASSEXW)], W.ATOM),
        (u, "CreateWindowExW"): (
            [W.DWORD, W.LPCWSTR, W.LPCWSTR, W.DWORD, i, i, i, i, W.HWND, W.HMENU, W.HINSTANCE, p],
            W.HWND,
        ),
        (u, "LoadImageW"): ([W.HINSTANCE, W.LPCWSTR, W.UINT, i, i, W.UINT], W.HANDLE),
        (u, "LoadCursorW"): ([W.HINSTANCE, p], W.HANDLE),
        (u, "BeginPaint"): ([W.HWND, ctypes.POINTER(PAINTSTRUCT)], W.HDC),
        (u, "EndPaint"): ([W.HWND, ctypes.POINTER(PAINTSTRUCT)], W.BOOL),
        (u, "FillRect"): ([W.HDC, ctypes.POINTER(W.RECT), W.HBRUSH], i),
        (u, "DrawTextW"): ([W.HDC, W.LPCWSTR, i, ctypes.POINTER(W.RECT), W.UINT], i),
        (u, "DrawIconEx"): ([W.HDC, i, i, W.HICON, i, i, W.UINT, W.HBRUSH, W.UINT], W.BOOL),
        (u, "SetTimer"): ([W.HWND, ctypes.c_size_t, W.UINT, p], ctypes.c_size_t),
        (u, "InvalidateRect"): ([W.HWND, p, W.BOOL], W.BOOL),
        (u, "PostMessageW"): ([W.HWND, W.UINT, W.WPARAM, W.LPARAM], W.BOOL),
        (u, "SendMessageW"): ([W.HWND, W.UINT, W.WPARAM, W.LPARAM], lres),
        (u, "GetMessageW"): ([ctypes.POINTER(W.MSG), W.HWND, W.UINT, W.UINT], W.BOOL),
        (u, "TranslateMessage"): ([ctypes.POINTER(W.MSG)], W.BOOL),
        (u, "DispatchMessageW"): ([ctypes.POINTER(W.MSG)], lres),
        (u, "DestroyWindow"): ([W.HWND], W.BOOL),
        (u, "GetClientRect"): ([W.HWND, ctypes.POINTER(W.RECT)], W.BOOL),
        (u, "GetWindowRect"): ([W.HWND, ctypes.POINTER(W.RECT)], W.BOOL),
        (u, "SetWindowRgn"): ([W.HWND, W.HRGN, W.BOOL], i),
        (u, "SystemParametersInfoW"): ([W.UINT, W.UINT, p, W.UINT], W.BOOL),
        (u, "SetForegroundWindow"): ([W.HWND], W.BOOL),
        (u, "ShowWindow"): ([W.HWND, i], W.BOOL),
        (u, "IsWindowVisible"): ([W.HWND], W.BOOL),
        (u, "GetWindowTextW"): ([W.HWND, W.LPWSTR, i], i),
        (u, "GetWindowThreadProcessId"): ([W.HWND, ctypes.POINTER(W.DWORD)], W.DWORD),
        (g, "CreateCompatibleDC"): ([W.HDC], W.HDC),
        (g, "CreateCompatibleBitmap"): ([W.HDC, i, i], W.HBITMAP),
        (g, "SelectObject"): ([W.HDC, W.HGDIOBJ], W.HGDIOBJ),
        (g, "DeleteObject"): ([W.HGDIOBJ], W.BOOL),
        (g, "DeleteDC"): ([W.HDC], W.BOOL),
        (g, "CreateSolidBrush"): ([W.COLORREF], W.HBRUSH),
        (g, "SetTextColor"): ([W.HDC, W.COLORREF], W.COLORREF),
        (g, "SetBkMode"): ([W.HDC, i], i),
        (g, "BitBlt"): ([W.HDC, i, i, i, i, W.HDC, i, i, W.DWORD], W.BOOL),
        (g, "CreateRoundRectRgn"): ([i, i, i, i, i, i], W.HRGN),
        (g, "CreateFontW"): ([i] * 5 + [W.DWORD] * 8 + [W.LPCWSTR], W.HFONT),
        (k, "GetModuleHandleW"): ([W.LPCWSTR], W.HMODULE),
        (k, "CreateMutexW"): ([p, W.BOOL, W.LPCWSTR], W.HANDLE),
        (k, "ReleaseMutex"): ([W.HANDLE], W.BOOL),
        (k, "WaitForSingleObject"): ([W.HANDLE, W.DWORD], W.DWORD),
        (k, "CloseHandle"): ([W.HANDLE], W.BOOL),
        (k, "OpenProcess"): ([W.DWORD, W.BOOL, W.DWORD], W.HANDLE),
        (k, "GetExitCodeProcess"): ([W.HANDLE, ctypes.POINTER(W.DWORD)], W.BOOL),
        (k, "QueryFullProcessImageNameW"): (
            [W.HANDLE, W.DWORD, W.LPWSTR, ctypes.POINTER(W.DWORD)],
            W.BOOL,
        ),
        (k, "GetDriveTypeW"): ([W.LPCWSTR], W.UINT),
    }
    for (lib, name), (args, res) in sigs.items():
        fn = getattr(lib, name)
        fn.argtypes, fn.restype = args, res
    _ui["api"] = (ctypes, W, u, g, k, proc, WNDCLASSEXW, PAINTSTRUCT)
    return _ui["api"]


def _rgb(hex_: str) -> int:
    r, g, b = int(hex_[1:3], 16), int(hex_[3:5], 16), int(hex_[5:7], 16)
    return r | (g << 8) | (b << 16)


class NativeSplash:
    """Janelinha "Track está abrindo…" feita só com o Windows (sem .NET nem navegador)."""

    W_, H_ = 440, 168  # faixa horizontal (diferente da janelinha do BAI)

    def __init__(self) -> None:
        self.hwnd = None
        self.text = "Carregando o programa…"
        self.step = ""
        self.changed = time.time()
        self.ready = threading.Event()
        self._keep: list = []

    # chamadas de qualquer fio
    def set(self, text: str | None = None, step: str | None = None) -> None:
        if text is not None:
            self.text = text
        if step is not None:
            self.step = step
        self.changed = time.time()
        self._refresh()

    def close(self) -> None:
        if self.hwnd:
            try:
                _win()[2].PostMessageW(self.hwnd, 0x0010, 0, 0)  # WM_CLOSE
            except Exception:
                pass

    def _refresh(self) -> None:
        if self.hwnd:
            try:
                _win()[2].InvalidateRect(self.hwnd, None, False)
            except Exception:
                pass

    def start(self) -> bool:
        if os.name != "nt":
            return False
        threading.Thread(target=self._run, name="track-abertura", daemon=True).start()
        self.ready.wait(3)
        return bool(self.hwnd)

    # fio da janelinha
    def _run(self) -> None:  # noqa: C901 (desenho e mensagens num lugar só)
        try:
            ctypes, W, u, g, k, proc, WNDCLASSEXW, PAINTSTRUCT = _win()
            try:  # texto nítido com zoom de 125/150 % (só neste fio; o resto não muda)
                u.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
                u.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
                u.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
                dpi = int(u.GetDpiForSystem() or 96)
            except Exception:
                dpi = 96
            s = dpi / 96
            w, h = int(self.W_ * s), int(self.H_ * s)
            area = W.RECT()
            u.SystemParametersInfoW(0x30, 0, ctypes.byref(area), 0)  # SPI_GETWORKAREA
            x = area.left + max(0, (area.right - area.left - w) // 2)
            y = area.top + max(0, (area.bottom - area.top - h) // 2)
            hinst = k.GetModuleHandleW(None)
            ico_path = str(paths.WEB_DIR / "static" / "icons" / "track.ico")
            icon = u.LoadImageW(None, ico_path, 1, int(64 * s), int(64 * s), 0x10)
            small = u.LoadImageW(None, ico_path, 1, 16, 16, 0x10)
            fonts = {
                "w": g.CreateFontW(-int(32 * s), 0, 0, 0, 800, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI"),
                "t": g.CreateFontW(-int(19 * s), 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI"),
                "m": g.CreateFontW(-int(13 * s), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI"),
                "s": g.CreateFontW(-int(11 * s), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI"),
            }
            colors = {k_: _rgb(v) for k_, v in {
                "bg": "#0f1016", "line": "#3a3f58", "title": "#e9ebf5", "accent": "#7c8cff",
                "msg": "#9097b1", "faint": "#6a718c", "warn": "#ff9f43", "x": "#9097b1",
            }.items()}  # fmt: skip
            brushes = {n: g.CreateSolidBrush(colors[n]) for n in ("bg", "line", "accent")}
            close_box = (w - int(40 * s), 0, w, int(40 * s))

            def text(dc, msg, font, color, rect, flags=0x1 | 0x10):  # CENTER | WORDBREAK
                g.SelectObject(dc, fonts[font])
                g.SetTextColor(dc, colors[color])
                r = W.RECT(*rect)
                u.DrawTextW(dc, msg, -1, ctypes.byref(r), flags)

            def paint(hwnd):
                ps = PAINTSTRUCT()
                hdc = u.BeginPaint(hwnd, ctypes.byref(ps))
                mem = g.CreateCompatibleDC(hdc)
                bmp = g.CreateCompatibleBitmap(hdc, w, h)
                old = g.SelectObject(mem, bmp)
                u.FillRect(mem, ctypes.byref(W.RECT(0, 0, w, h)), brushes["bg"])
                g.SetBkMode(mem, 1)  # TRANSPARENT
                # faixa de cor à esquerda + "track." + três caixinhas que vão se marcando
                u.FillRect(mem, ctypes.byref(W.RECT(0, 0, int(5 * s), h)), brushes["accent"])
                pad = int(30 * s)
                g.SelectObject(mem, fonts["w"])
                g.SetTextColor(mem, colors["title"])
                r = W.RECT(pad, int(22 * s), w, int(66 * s))
                u.DrawTextW(mem, "track", -1, ctypes.byref(r), 0x400 | 0x20)  # CALCRECT|SINGLELINE
                r2 = W.RECT(pad, int(22 * s), w, int(66 * s))
                u.DrawTextW(mem, "track", -1, ctypes.byref(r2), 0x20)
                g.SetTextColor(mem, colors["accent"])
                r3 = W.RECT(r.right, int(22 * s), w, int(66 * s))
                u.DrawTextW(mem, ".", -1, ctypes.byref(r3), 0x20)
                box, gap = int(14 * s), int(8 * s)
                bx0, by0 = w - pad - 3 * box - 2 * gap, int(36 * s)
                phase = (time.time() * 0.7) % 1.0
                for i in range(3):
                    x0 = bx0 + i * (box + gap)
                    on = 0.12 + i * 0.22 < phase < 0.9
                    u.FillRect(mem, ctypes.byref(W.RECT(x0, by0, x0 + box, by0 + box)),
                               brushes["accent" if on else "line"])  # fmt: skip
                    if not on:
                        t_ = int(2 * s)
                        u.FillRect(mem, ctypes.byref(W.RECT(x0 + t_, by0 + t_, x0 + box - t_, by0 + box - t_)),
                                   brushes["bg"])  # fmt: skip
                idle = time.time() - self.changed
                msg, color = self.text, "msg"
                if idle > 120:
                    msg, color = ("Parece travado. Feche no X e abra de novo; se repetir, "
                                  "veja o arquivo abertura.log em %LOCALAPPDATA%/Track/logs."), "warn"  # fmt: skip
                elif idle > SLOW_S:
                    msg, color = (f"{self.text}\nEstá demorando mais que o normal (rede ou "
                                  "antivírus conferindo os arquivos). Pode esperar."), "warn"  # fmt: skip
                text(
                    mem, msg, "m", color, (pad, int(76 * s), w - pad, int(136 * s)), 0x10
                )  # WORDBREAK
                foot = f"versão {__version__}" + (f" · {self.step}" if self.step else "")
                text(mem, foot, "s", "faint", (pad, int(140 * s), w - pad, int(160 * s)), 0x20)
                text(mem, "✕", "m", "x", close_box, 0x1 | 0x4 | 0x20)  # CENTER|VCENTER|SINGLE
                g.BitBlt(hdc, 0, 0, w, h, mem, 0, 0, 0x00CC0020)  # SRCCOPY
                g.SelectObject(mem, old)
                g.DeleteObject(bmp)
                g.DeleteDC(mem)
                u.EndPaint(hwnd, ctypes.byref(ps))

            def in_close(hwnd, lparam) -> bool:
                px = ctypes.c_short(lparam & 0xFFFF).value
                py = ctypes.c_short((lparam >> 16) & 0xFFFF).value
                r = W.RECT()
                u.GetWindowRect(hwnd, ctypes.byref(r))
                cx, cy = px - r.left, py - r.top
                return close_box[0] <= cx < close_box[2] and close_box[1] <= cy < close_box[3]

            def wndproc(hwnd, msg, wparam, lparam):
                try:
                    if msg == 0x000F:  # WM_PAINT
                        paint(hwnd)
                        return 0
                    if msg == 0x0014:  # WM_ERASEBKGND: o desenho cobre tudo
                        return 1
                    if msg == 0x0113:  # WM_TIMER
                        u.InvalidateRect(hwnd, None, False)
                        return 0
                    if msg == 0x0084:  # WM_NCHITTEST: arrastar por qualquer lugar menos o X
                        return 1 if in_close(hwnd, lparam) else 2
                    if msg == 0x0202:  # WM_LBUTTONUP no X: desiste de abrir
                        trace("abertura cancelada no X da janelinha")
                        os._exit(0)
                    if msg == 0x0010:  # WM_CLOSE
                        u.DestroyWindow(hwnd)
                        return 0
                    if msg == 0x0002:  # WM_DESTROY
                        ctypes.windll.user32.PostQuitMessage(0)
                        return 0
                except Exception:
                    pass
                return u.DefWindowProcW(hwnd, msg, wparam, lparam)

            cb = proc(wndproc)
            self._keep.append(cb)
            wc = WNDCLASSEXW()
            wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
            wc.lpfnWndProc = cb
            wc.hInstance = hinst
            wc.hIcon = icon
            wc.hIconSm = small
            wc.hCursor = u.LoadCursorW(None, ctypes.c_void_p(32650))  # IDC_APPSTARTING
            wc.lpszClassName = "TrackAbrindo"
            u.RegisterClassExW(ctypes.byref(wc))
            hwnd = u.CreateWindowExW(
                # WS_EX_APPWINDOW (barra de tarefas) | WS_EX_TOPMOST: 0.16.3, sempre visível.
                # Depois do aviso do Windows ("Executar"), o Windows pode não deixar a janela vir
                # para a frente: ela ficava atrás e a pessoa só via o cursor girando.
                0x00040000 | 0x00000008,
                "TrackAbrindo", NATIVE_TITLE, 0x80000000 | 0x10000000,  # WS_POPUP | WS_VISIBLE
                x, y, w, h, None, None, hinst, None,
            )  # fmt: skip
            if not hwnd:
                self.ready.set()
                return
            self.hwnd = hwnd
            for which, ic in ((1, icon), (0, small)):
                if ic:
                    u.SendMessageW(hwnd, 0x0080, which, ic)  # WM_SETICON
            corner = ctypes.c_int(2)  # Windows 11: cantos arredondados pelo próprio Windows
            if ctypes.windll.dwmapi.DwmSetWindowAttribute(
                W.HWND(hwnd), 33, ctypes.byref(corner), 4
            ):
                u.SetWindowRgn(hwnd, g.CreateRoundRectRgn(0, 0, w + 1, h + 1, 24, 24), True)
            u.SetForegroundWindow(hwnd)
            u.SetTimer(hwnd, 1, 50, None)
            self.ready.set()
            trace("janelinha de abertura nativa na tela")
            msg = W.MSG()
            while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                u.TranslateMessage(ctypes.byref(msg))
                u.DispatchMessageW(ctypes.byref(msg))
            self.hwnd = None
            for obj in (*fonts.values(), *brushes.values()):
                g.DeleteObject(obj)
        except Exception as exc:  # sem janelinha nativa: o resto abre igual
            trace(f"janelinha nativa indisponível: {exc!r}")
            self.ready.set()


SPLASH_ENV = "TRACK_SPLASH_HWND"
COPY_KIND = 0x54524B  # igual ao de Abertura.cs


class RemoteSplash:
    """A janela de abertura é do Track.exe (packaging/abertura): aqui só mandamos os passos."""

    def __init__(self, hwnd: int) -> None:
        self.hwnd = hwnd

    def _send(self, text: str) -> bool:
        import ctypes
        from ctypes import wintypes as W

        class COPYDATASTRUCT(ctypes.Structure):
            _fields_ = [("kind", ctypes.c_size_t), ("size", W.DWORD), ("data", ctypes.c_void_p)]

        try:
            raw = text.encode("utf-16-le")
            buf = ctypes.create_string_buffer(raw)
            cds = COPYDATASTRUCT(COPY_KIND, len(raw), ctypes.cast(buf, ctypes.c_void_p))
            fn = ctypes.WinDLL("user32").SendMessageTimeoutW
            fn.argtypes = [
                W.HWND, W.UINT, W.WPARAM, ctypes.c_void_p, W.UINT, W.UINT, ctypes.c_void_p,
            ]  # fmt: skip
            # WM_COPYDATA; SMTO_ABORTIFHUNG, 1 s: uma janela travada nunca segura a abertura
            res = ctypes.c_size_t()
            return bool(
                fn(self.hwnd, 0x4A, 0, ctypes.byref(cds), 2, 1000, ctypes.byref(res)) and res.value
            )
        except Exception:
            return False

    def set(self, text: str | None = None, step: str | None = None) -> None:
        if text:
            self._send(f"{text}\n{step or ''}")

    def close(self) -> None:
        self._send("\x01")


def show_splash(force: bool = False) -> None:
    # tira do ambiente: outro Track aberto por este não pode falar com esta janela
    hwnd = os.environ.pop(SPLASH_ENV, "")
    if hwnd.isdigit() and os.name == "nt":
        sp = RemoteSplash(int(hwnd))
        if sp._send("Carregando o programa…\n"):
            _ui["splash"] = sp
            return
    if force or paths.FROZEN or os.environ.get("TRACK_NATIVE_SPLASH") == "1":
        sp = NativeSplash()
        if sp.start():
            _ui["splash"] = sp


def splash_text(text: str, step: str | None = None) -> None:
    if "%" not in text or text.endswith(" 100%"):  # porcentagens: só o fim vai para o registro
        trace(text)
    sp = _ui.get("splash")
    if sp:
        sp.set(text, step)


def close_splash() -> None:
    sp = _ui.pop("splash", None)
    if sp:
        sp.close()
