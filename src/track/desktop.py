"""Abre o Track como programa: servidor local + janela própria + ícone na bandeja.

- Uma cópia por usuário (mutex). Abrir de novo só traz a janela para frente.
- Fechar a janela (X) esconde na bandeja; os lembretes continuam. "Sair" no menu da bandeja
  encerra de verdade.
- `--bandeja`: abre escondido (é assim que o Windows abre ao ligar o computador).
- O servidor escuta só em 127.0.0.1 e exige a chave da instância.
"""

from __future__ import annotations

import ctypes
import json
import logging
import os
import secrets
import socket
import sys
import threading
import time
import traceback
import urllib.request
from logging.handlers import RotatingFileHandler
from pathlib import Path

from . import APP_NAME, __version__, autostart, early, errors, paths, updater, winframe

HOST = "127.0.0.1"
MUTEX_NAME = "Local\\Track-instancia"
log = logging.getLogger("track")
_mutex = None


def setup_logging() -> Path:
    paths.log_dir().mkdir(parents=True, exist_ok=True)
    logfile = paths.log_dir() / "track.log"
    handler = RotatingFileHandler(logfile, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.addHandler(handler)
    if sys.stdout is None or sys.stderr is None:  # .exe sem console
        stream = open(logfile, "a", encoding="utf-8", buffering=1)  # noqa: SIM115
        sys.stdout = sys.stdout or stream
        sys.stderr = sys.stderr or stream
    return logfile


def message_box(text: str, code: str, exc: BaseException | None = None) -> None:
    errors.record(code, exc=exc)
    text += f"\n\nCódigo do erro: {code}\n(Ctrl+C copia esta mensagem para você mandar.)"
    text += "\n\nEntre em contato com o responsável pelo Track da sua área."
    early.close_splash()  # a janelinha de abertura não pode ficar por cima da mensagem
    try:
        ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, 0x10)
    except Exception:
        print(text, file=sys.stderr)


# ------------------------------------------------------------ uma cópia só
def mutex_name() -> str:
    """Uma trava por pasta de dados: com TRACK_HOME (testes) não briga com o Track de verdade."""
    if not os.environ.get("TRACK_HOME"):
        return MUTEX_NAME
    import hashlib

    key = hashlib.sha1(str(paths.user_dir().resolve()).lower().encode("utf-8")).hexdigest()[:12]
    return f"{MUTEX_NAME}-{key}"


def acquire_single(wait_s: float = 0) -> bool:
    """Trava "uma cópia por usuário". wait_s: espera a outra cópia sair (atualização)."""
    global _mutex
    if sys.platform != "win32":
        return True
    k32 = ctypes.windll.kernel32
    end = time.time() + wait_s
    while True:
        handle = k32.CreateMutexW(None, False, mutex_name())
        if k32.GetLastError() != 183:  # ERROR_ALREADY_EXISTS
            _mutex = handle
            return True
        k32.CloseHandle(handle)
        if time.time() >= end:
            return False
        time.sleep(0.3)


def _running_info() -> dict:
    try:
        return json.loads(paths.instance_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _post(info: dict, path: str) -> bool:
    try:
        req = urllib.request.Request(
            f"http://{HOST}:{info['port']}{path}",
            data=b"{}",
            method="POST",
            headers={"X-Track-Token": info["token"], "Content-Type": "application/json"},
        )
        urllib.request.urlopen(req, timeout=3).read()
        return True
    except Exception:
        return False


def focus_running() -> bool:
    """Pede à cópia aberta para mostrar a janela. Tenta por alguns segundos (pode estar abrindo)."""
    for _ in range(20):
        info = _running_info()
        if info and _post(info, "/api/focus"):
            return True
        time.sleep(0.5)
    return False


def _register(port: int, token: str) -> None:
    f = paths.instance_file()
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps({"port": port, "token": token, "pid": os.getpid(), "version": __version__}),
                   encoding="utf-8")  # fmt: skip
    tmp.replace(f)


def unblock_own_files() -> int:
    """Tira a marca "baixado da internet" dos arquivos do Track (senão o .NET da janela própria
    recusa carregar e a janela não abre). Mesmo que o botão "Desbloquear" das Propriedades."""
    if not paths.FROZEN:
        return 0
    count = 0
    targets = [Path(sys.executable), paths.main_exe()]
    targets += [
        f for f in paths.BUNDLE_DIR.rglob("*") if f.suffix.lower() in {".dll", ".pyd", ".exe"}
    ]
    for f in targets:
        try:
            os.remove(f"{f}:Zone.Identifier")
            count += 1
        except OSError:
            pass
    return count


def _bind_port(start: int = 8790) -> socket.socket:
    for port in range(start, start + 200):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind((HOST, port))
            return sock
        except OSError:
            sock.close()
    raise RuntimeError("nenhuma porta livre")


def _wait(port: int, timeout: float = 20) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        with socket.socket() as s:
            if s.connect_ex((HOST, port)) == 0:
                return True
        time.sleep(0.1)
    return False


def _find_edge() -> str | None:
    for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        p = Path(os.environ.get(v, "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe"
        if p.exists():
            return str(p)
    return None


def _open_browser(url: str) -> None:
    import subprocess
    import webbrowser

    edge = _find_edge()
    if edge:
        subprocess.Popen([edge, f"--app={url}"])
    else:
        webbrowser.open(url)


# ------------------------------------------------------------ principal
def main(argv: list[str] | None = None) -> None:
    argv = sys.argv[1:] if argv is None else argv
    hidden = "--bandeja" in argv
    setup_logging()
    log.info("Track %s iniciando (%s)", __version__, sys.executable)
    early.trace(f"Track {__version__} carregando ({sys.executable})")
    launched = os.environ.get(updater.LAUNCHED_ENV) == "1"
    if not acquire_single(0):
        info = _running_info()
        older = info and updater.parse(str(info.get("version", "0"))) < updater.parse(__version__)
        got = False
        if older:  # versão antiga aberta: pede para fechar já e esta assume
            early.splash_text("Fechando a versão anterior…")
            log.info("fechando a versão %s aberta", info.get("version"))
            _post(info, "/api/quit")
            got = acquire_single(20)
        elif launched and (not info or os.environ.get(updater.REPLACE_ENV) == "1"):
            # atualização: a outra já está saindo sozinha (pelo botão, mesmo que seja a mesma versão)
            early.splash_text("Esperando a versão anterior fechar…")
            got = acquire_single(30)
        if not got:
            early.close_splash()
            early.trace("o Track já está aberto: trazendo a janela para frente")
            if not hidden:
                focus_running()
            return
    unblock_own_files()
    early.splash_text("Carregando o programa…")

    import uvicorn

    from .api import create_app
    from .db import Database, now_iso
    from .listweb import ListWeb
    from .reminders import Scheduler
    from .store import Store
    from .tray import Tray

    early.splash_text("Abrindo suas tarefas…")
    try:
        db = Database()
    except Exception as exc:
        log.exception("banco indisponível")
        code = errors.classify(exc, "data")
        title, _, fix = errors.CODES[code]
        message_box(f"{title}.\n{fix}\n\n{exc}\n{paths.db_file()}", code, exc)
        return
    if autostart.BOOT in argv:
        db.set_settings({"autostart_last": now_iso()})
        hidden = hidden and not db.settings().get("autostart_show")
    store = Store(db)
    holder: dict = {"quitting": False, "window": None, "hint_shown": False,
                    "zoom_get": lambda: db.settings().get("ui_zoom") or 1.0,
                    "zoom_save": lambda z: db.set_settings({"ui_zoom": z})}  # fmt: skip
    tray: Tray | None = None

    def notify(title: str, body: str) -> None:
        if tray is not None:
            tray.notify(title, body)

    sched = Scheduler(store, notify)
    notices = _notices(sched, db, holder)
    token = secrets.token_urlsafe(24)
    sock = _bind_port()
    port = sock.getsockname()[1]
    app = create_app(db, token=token, scheduler=sched)
    config = uvicorn.Config(app, host=HOST, port=port, log_level="warning", log_config=None)
    server = uvicorn.Server(config)
    threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True).start()
    if not _wait(port):
        message_box(
            "O Track não conseguiu começar.\nFeche, espere um minuto e abra de novo.", "TRK-108"
        )
        return
    _register(port, token)
    url = f"http://{HOST}:{port}/"
    log.info("servidor em %s", url)

    def show() -> None:
        win = holder.get("window")
        if win is None:
            if holder.get("browser_mode"):
                _open_browser(url)
            return
        try:
            win.show()
            win.restore()
            winframe.decorate()
            win.evaluate_js("window.trackFocus && window.trackFocus()")
        except Exception:
            log.warning("não deu para mostrar a janela", exc_info=True)

    holder["show"] = show

    def new_task() -> None:
        show()
        win = holder.get("window")
        if win is not None:
            win.evaluate_js("window.trackNewTask && window.trackNewTask()")

    def quit_all() -> None:
        holder["quitting"] = True
        win = holder.get("window")
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        else:
            holder["quit_event"].set()

    holder["quit_event"] = threading.Event()
    holder["quit_all"] = quit_all
    tray = Tray(show, quit_all, new_task)
    if not tray.start():
        tray = None
    else:
        threading.Thread(target=_tray_mark, args=(tray, db), name="bolinha", daemon=True).start()
    app.state.focus_window = show
    app.state.request_quit = quit_all

    def reopen(args: tuple = ()) -> None:
        updater.launch(paths.main_exe(), list(args), replace=True)
        quit_all()

    if paths.FROZEN:
        app.state.reopen = reopen
        app.state.gpu_lost = lambda: holder.update(gpu_reopen=True)
        holder["reopen"] = reopen
    try:
        autostart.refresh()
    except Exception:
        log.warning("não deu para atualizar o abrir com o Windows", exc_info=True)
    sched.start()
    app.state.team.start()
    app.state.tickets.start()
    holder["list_web"] = ListWeb()

    def list_ready() -> None:  # só depois de a janela existir
        writer = app.state.tickets.writer
        writer.web = holder["list_web"]
        writer.start()
        app.state.tickets.wake()

    holder["revealed_hook"] = list_ready
    threading.Thread(
        target=_after_open, args=(sched, holder), name="depois-de-abrir", daemon=True
    ).start()

    early.splash_text("Preparando a janela…")
    no_gpu(db.settings().get("gpu_off"))
    if not _run_window(url, holder, hidden, tray):
        early.close_splash()
        # sem a janela própria: abre no Edge (modo aplicativo) e segue pela bandeja
        holder["browser_mode"] = True
        if not hidden:
            _open_browser(url)
        if tray is None:  # sem janela e sem bandeja: nada segura o programa a não ser a página
            message_box(
                "A janela do Track não abriu.\nReinicie o computador. Se repetir, fale com a TI sobre o WebView2.",
                "TRK-109",
            )
        holder["quit_event"].wait()

    log.info("encerrando")
    sched.stop()
    notices.stop()
    if tray is not None:
        tray.stop()
    server.should_exit = True
    try:
        paths.instance_file().unlink(missing_ok=True)
    except OSError:
        pass
    logging.shutdown()
    os._exit(0)  # fios do servidor e da bandeja não seguram o processo


def _notices(sched, db, holder: dict):
    """Cartão do Track no canto da tela (aviso.py), ligado ao agendador e à janela."""
    import json

    from . import aviso

    def page(js: str) -> None:
        win = holder.get("window")
        if win is not None and holder.get("revealed"):
            try:
                win.evaluate_js(js)
            except Exception:
                log.warning("a página não respondeu ao aviso", exc_info=True)

    def on_action(item: dict, action: str) -> None:
        if action == "open":
            sched.act(item["id"], "close")
            holder["show"]()
            data = {k: item.get(k) for k in ("id", "task_id", "kind", "month")}
            page(f"window.trackNoticeOpen && window.trackNoticeOpen({json.dumps(data)})")
            return
        sched.act(item["id"], action)
        page(f"window.trackNoticeDone && window.trackNoticeDone({int(item['id'])})")

    box = aviso.NoticeWindow(
        on_action,
        theme=lambda: str(db.settings().get("theme") or "dark"),
        sound=lambda: bool(db.settings().get("sound", True)),
    )
    log.info("avisos: %s", "cartão do Track" if box.start() else "notificação do Windows")

    def popup(item: dict) -> bool:
        # com o Track na frente, o aviso aparece dentro dele (o teste mostra sempre o cartão)
        if box.ok and item["kind"] != "test" and aviso.track_in_front():
            return True
        return box.show(item)

    def hidden() -> None:  # fechou com lembrete sem resposta: ele passa para o canto da tela
        if db.settings().get("notifications", True):
            for item in sched.waiting():
                if not sched.silent(item["kind"]):  # desligou depois de o aviso chegar
                    box.show(item)

    sched.popup, sched.on_done, holder["hidden"] = popup, box.dismiss, hidden
    sched.visible = winframe.on_screen
    return box


GPU_REOPEN_S = 20


def _reopen_hidden(holder: dict, wait: float = GPU_REOPEN_S) -> bool:
    """A placa de vídeo caiu e a janela foi para a bandeja: reabre escondido, já desenhando sem ela.
    Espera um pouco para gravar o que falta; se a pessoa abriu de novo, fica para a próxima."""
    if not holder.get("gpu_reopen") or not holder.get("reopen"):
        return False
    time.sleep(wait)
    if holder["quitting"] or not holder.get("gpu_reopen") or winframe.app_windows():
        return False
    holder["gpu_reopen"] = False
    log.info("reabrindo na bandeja, sem a placa de vídeo")
    holder["reopen"](("--bandeja",))
    return True


UPDATE_EVERY_S = int(os.environ.get("TRACK_UPDATE_EVERY") or 600)  # a variável é só para testes


def _quiet_update(sched, holder: dict) -> bool:
    """Versão nova e o Track parado na bandeja desde a última olhada: atualiza sem incomodar.
    True = está cuidando disso (nem precisa avisar)."""
    hidden = not winframe.app_windows()
    was, holder["was_hidden"] = holder.get("was_hidden"), hidden
    busy = any(i["kind"] != "update" for i in sched.waiting())  # lembrete na tela, sem resposta
    if not hidden or holder["quitting"] or busy:
        return False
    if not was:  # acabou de ir para a bandeja: espera a próxima olhada
        return bool(paths.FROZEN and updater.auto_newer())
    return updater.auto_update(holder["quit_all"])


TRAY_S = 2  # de quanto em quanto tempo confere a bolinha da bandeja


def _tray_mark(tray, db) -> None:
    """Bolinha na bandeja: só pergunta ao banco se algo foi gravado desde a última olhada."""
    seen = None
    while True:
        try:
            now = db.conn.total_changes
            if now != seen:
                row = db.one("SELECT COUNT(*) AS n FROM team_requests WHERE dir = 'in' AND status = 'pending'")  # fmt: skip
                tray.mark(row["n"])
                seen = now
        except Exception:
            log.warning("não deu para marcar o ícone da bandeja", exc_info=True)
            return
        time.sleep(TRAY_S)


def _after_open(sched, holder: dict) -> None:
    """Por trás, depois de abrir: atalhos, limpeza de versões antigas e versão nova na pasta."""
    time.sleep(5)
    try:
        # TRACK_HOME (teste/desenvolvimento): não mexe nos atalhos reais da área de trabalho
        if updater.running_installed() and not os.environ.get("TRACK_HOME"):
            from . import shortcuts

            changed = shortcuts.ensure()
            if changed:
                log.info("atalhos: %s", ", ".join(changed))
            updater.cleanup(Path(sys.executable))
    except Exception:
        log.warning("falha ao conferir atalhos/versões", exc_info=True)
    while True:
        try:
            updater.remember_team()
            new = updater.look()
            quiet = bool(new) and _quiet_update(sched, holder)
            if not quiet and sched.update_notice(new):
                log.info("versão %s disponível", updater.PENDING["version"])
        except Exception:
            log.warning("falha ao procurar versão nova", exc_info=True)
        time.sleep(UPDATE_EVERY_S)


class WindowApi:
    """Funções que a página chama na janela (window.pywebview.api): barra de título própria."""

    def __init__(self) -> None:
        self._close = None
        self._reopen = None
        self._zoom = None  # (aplicar o guardado, mudar para z, ler o de agora): ligados pela janela

    def frame_info(self) -> dict:
        return winframe.info()

    def frame_rect(self) -> dict | None:
        return winframe.rect()

    def frame_set(self, x: int, y: int, w: int, h: int) -> None:
        winframe.set_rect(x, y, w, h)

    def frame_minimize(self) -> None:
        winframe.minimize()

    def frame_toggle_max(self) -> bool:
        return winframe.toggle_maximize()

    def frame_restore_under(self, x: int, y: int) -> dict | None:
        return winframe.restore_under(x, y)

    def frame_close(self) -> None:
        if self._close:
            self._close()

    def reopen(self) -> bool:
        """Janela "saiu do ar": o servidor parou, mas a janela não. Fecha tudo e abre de novo."""
        if self._reopen:
            self._reopen()
        return bool(self._reopen)

    def zoom_apply(self) -> None:
        """A tela carregou: volta ao zoom que a pessoa escolheu (Ctrl + rodinha)."""
        if self._zoom:
            self._zoom[0]()

    def zoom_set(self, z: float) -> None:
        """Ctrl+0 (tamanho normal) e os botões − e + do aviso de zoom."""
        if self._zoom:
            self._zoom[1](float(z))

    def zoom_now(self) -> float | None:
        """Zoom de agora, para a tela mostrar a porcentagem quando ele muda."""
        return self._zoom[2]() if self._zoom else None

    def set_theme(self, theme: str) -> None:
        if winframe.custom_frame_wanted():
            winframe.decorate(theme)  # borda fina na cor do tema (Windows 11)


GPU_ARGS = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"


def no_gpu(on: bool) -> None:
    """Desenhar sem a placa de vídeo (Configurações › Aparência, ou ligado sozinho quando ela caiu):
    no PC da empresa o desenho caía e a janela ficava só com o fundo por alguns segundos."""
    if not on:
        return
    args = os.environ.get(GPU_ARGS, "")
    if "--disable-gpu" not in args:
        os.environ[GPU_ARGS] = f"{args} --disable-gpu".strip()
    log.info("janela sem a placa de vídeo")


ZOOM_MIN, ZOOM_MAX = 0.5, 2.5


def _zoom_hooks(win, holder: dict) -> tuple:
    """Zoom da janela (Ctrl + rodinha, nativo do WebView2): guarda o escolhido e aplica ao abrir."""
    state = {"hooked": False}

    def on_ui(fn) -> None:
        from System import Action  # pythonnet, só na janela de verdade

        win.native.Invoke(Action(fn))

    def apply() -> None:
        try:
            wv = win.native.webview

            def run() -> None:
                z = max(ZOOM_MIN, min(ZOOM_MAX, float(holder["zoom_get"]())))
                if abs(float(wv.ZoomFactor) - z) > 0.01:
                    wv.ZoomFactor = z
                if not state["hooked"]:  # a partir daqui, cada mudança fica guardada
                    state["hooked"] = True
                    wv.ZoomFactorChanged += lambda s, _e: holder["zoom_save"](
                        round(float(s.ZoomFactor), 2)
                    )

            on_ui(run)
        except Exception:
            log.warning("zoom: não deu para aplicar", exc_info=True)

    def set_to(z: float) -> None:
        try:
            wv = win.native.webview
            z = max(ZOOM_MIN, min(ZOOM_MAX, z))
            on_ui(lambda: setattr(wv, "ZoomFactor", z))
            holder["zoom_save"](z)  # mudar por aqui não dispara ZoomFactorChanged
        except Exception:
            log.warning("zoom: não deu para mudar", exc_info=True)

    def current() -> float | None:
        try:
            out: list[float] = []
            on_ui(lambda: out.append(float(win.native.webview.ZoomFactor)))
            return round(out[0], 2)
        except Exception:
            log.warning("zoom: não deu para ler", exc_info=True)
            return None

    return apply, set_to, current


def _run_window(url: str, holder: dict, hidden: bool, tray) -> bool:
    try:
        import webview
    except ImportError:
        log.warning("pywebview indisponível")
        return False
    api = WindowApi()
    custom = winframe.custom_frame_wanted()
    try:
        win = webview.create_window(
            APP_NAME,
            url,
            js_api=api,
            width=1280,
            height=820,
            min_size=(900, 600),
            hidden=True,  # aparece quando a página carregar (a janelinha fica até lá)
            background_color="#101118",
            text_select=True,
            frameless=custom,
            easy_drag=False,
            zoomable=True,  # Ctrl + rodinha (sem isto o pywebview bloqueia o zoom na página)
        )
        holder["window"] = win
        api._zoom = _zoom_hooks(win, holder)
        log.info("barra de título %s", "própria" if custom else "do Windows")

        def to_tray() -> None:
            """X da janela: esconde na bandeja (os lembretes continuam)."""
            win.hide()
            holder["hidden"]()
            if not holder["hint_shown"]:
                holder["hint_shown"] = True
                tray.notify(
                    "O Track continua aqui",
                    "Ele fica na bandeja para lembrar você. Para fechar de vez: botão direito no ícone > Sair.",
                )
            threading.Thread(target=_reopen_hidden, args=(holder,), daemon=True).start()

        def on_closing():
            if holder["quitting"] or tray is None:
                holder["quitting"] = True
                return True
            threading.Thread(target=to_tray, daemon=True).start()
            return False

        def close_from_page() -> None:
            if tray is None:
                holder["quitting"] = True
                win.destroy()
            else:
                to_tray()

        api._close = close_from_page
        api._reopen = holder.get("reopen")
        win.events.closing += on_closing
        if holder.get("list_web"):  # a janela da lista não pode segurar o programa aberto
            win.events.closed += holder["list_web"].close
        ico = paths.WEB_DIR / "static" / "icons" / "track.ico"

        def on_shown() -> None:
            if ico.exists():
                winframe.set_icon(str(ico))
            if custom:
                winframe.decorate()  # cantos e borda do Windows 11

        win.events.shown += on_shown

        def reveal() -> None:
            """A tela carregou: mostra a janela e fecha a janelinha de abertura."""
            if holder.get("revealed"):
                return
            try:  # o "carregou" de uma página vazia inicial não conta
                if not str(win.get_current_url() or "").startswith("http"):
                    return
            except Exception:
                pass
            holder["revealed"] = True
            early.trace("janela pronta")
            if holder.get("revealed_hook"):
                holder["revealed_hook"]()
            try:
                import faulthandler

                faulthandler.cancel_dump_traceback_later()
            except Exception:
                pass
            winframe.center_initial()  # o Windows abria em qualquer canto
            if not hidden:
                win.show()
            early.close_splash()

        def reveal_late() -> None:  # a página não avisou em 45 s: mostra assim mesmo
            time.sleep(45)
            if not holder.get("revealed"):
                log.warning("a página não avisou que carregou em 45 s; mostrando a janela")
                reveal()

        win.events.loaded += reveal
        threading.Thread(target=reveal_late, daemon=True).start()
        webview.start(
            gui="edgechromium",
            private_mode=False,
            storage_path=str(paths.user_dir() / "janela"),
            icon=str(ico) if ico.exists() else None,
        )
    except Exception:
        log.warning("janela própria indisponível: %s", traceback.format_exc())
        holder["window"] = None
        return False
    return True
