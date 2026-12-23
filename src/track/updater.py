r"""Instalação neste computador e atualização pela pasta `versoes` (como no BAI).

Como funciona para quem usa:

1. Baixa `Track-X.Y.Z.zip`, descompacta numa pasta (ex.: `Documentos\Track`) e abre o
   `Track.exe` uma vez. O Track se instala em `%LOCALAPPDATA%\Track\app\X.Y.Z\Track\`, cria os
   atalhos "Track" (área de trabalho e menu Iniciar) e passa a abrir de lá. Ao lado da pasta
   descompactada ele cria `versoes\` (ex.: `Documentos\Track\versoes`).
2. Versão nova: é só copiar o `Track-X.Y.Z.zip` (sem descompactar) para `versoes\`. Ao abrir,
   ou em até 30 min com o Track aberto, ele avisa, instala e reabre já atualizado. Os dados
   (tarefas, configurações) ficam em `%LOCALAPPDATA%\Track` e não mudam.

Por que instalar em %LOCALAPPDATA%: caminho fixo para atalhos e "abrir com o Windows", disco
local (Documentos na empresa pode ser OneDrive ou rede) e a pasta de uma versão nunca é
sobrescrita com o programa aberto (o Windows trava os arquivos).

Segurança: só aceita .zip com o nome no padrão e que tenha `Track/Track.exe`; nenhum arquivo do
.zip pode sair da pasta de destino (caminho absoluto ou com "..").

Este módulo é usado na abertura (antes de carregar o resto): só biblioteca padrão.
Variáveis para testar: TRACK_NO_LOCAL=1 (não instala nem passa para a cópia instalada).
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import zipfile
from collections.abc import Callable
from pathlib import Path

from . import __version__, early, errors, paths

log = logging.getLogger(__name__)

# página das versões no GitHub (repositório privado: abre no navegador, onde a pessoa já está logada)
RELEASES_URL = "https://github.com/educomunaledev/track-app/releases/latest"
VERSIONS_DIR = "versoes"
# aceita a cópia repetida que o navegador cria ("Track-0.4.10 (1).zip")
_ZIP = re.compile(r"^Track-(\d+)\.(\d+)\.(\d+)(?:\s*\(\d+\))?\.zip$", re.IGNORECASE)
KEEP_INSTALLED = 2  # a versão em uso e a anterior
LAUNCHED_ENV = "TRACK_LAUNCHED"  # aberto por outro Track (cópia instalada, versão nova)
ORIGIN_ENV = "TRACK_ORIGIN"  # pasta de onde a janela de abertura instalou
REPLACE_ENV = "TRACK_REPLACE"  # aberto pelo botão de atualizar: a cópia aberta está saindo, espere
CHILD_WAIT_S = 120  # espera a cópia instalada dar sinal de vida (antivírus pode demorar)

Progress = Callable[[float, str], None] | None


# ------------------------------------------------------------ lugares
def install_root() -> Path:
    return paths.user_dir() / "app"


def installed_exe(version: str) -> Path:
    return install_root() / version / "Track" / "Track.exe"


def running_installed() -> bool:
    """Este Track.exe é uma cópia instalada em %LOCALAPPDATA%\\Track\\app?"""
    if not paths.FROZEN:
        return False
    try:
        return paths.APP_DIR.resolve().is_relative_to(install_root().resolve())
    except OSError:
        return False


def parse(version: str) -> tuple[int, ...]:
    try:
        return tuple(int(x) for x in version.split("."))
    except ValueError:
        return (0,)


# ------------------------------------------------------------ preferências (JSON simples)
def _info_file() -> Path:
    return paths.user_dir() / "atualizacao.json"


def read_info() -> dict:
    try:
        return json.loads(_info_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def write_info(**values) -> dict:
    data = {**read_info(), **values}
    f = _info_file()
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(f)
    return data


def versions_dir() -> Path | None:
    saved = read_info().get("versions_dir")
    return Path(saved) if saved else None


def set_versions_dir(folder: str) -> dict:
    p = Path(folder.strip().strip('"'))
    if not p.is_absolute():
        raise ValueError(
            "informe o caminho completo da pasta (ex.: C:\\Users\\voce\\Documents\\Track\\versoes)"
        )
    p.mkdir(parents=True, exist_ok=True)
    return write_info(versions_dir=str(p))


def remember_origin(app_dir: Path) -> None:
    """Primeira abertura de uma pasta descompactada: a pasta `versoes` fica ao lado dela
    (ex.: Documentos\\Track\\Track\\Track.exe -> Documentos\\Track\\versoes). Não troca uma
    pasta escolhida pela pessoa."""
    info = read_info()
    if info.get("versions_dir_chosen"):
        return
    folder = app_dir.parent / VERSIONS_DIR
    try:
        folder.mkdir(parents=True, exist_ok=True)
    except OSError:
        early.trace(f"não deu para criar {folder}")
        if info.get("versions_dir"):
            return
    write_info(versions_dir=str(folder), origin=str(app_dir))


# ------------------------------------------------------------ versões disponíveis
def available(folder: Path | None = None) -> list[tuple[str, Path]]:
    """Versões na pasta `versoes`: [(versão, .zip)], da mais nova para a mais antiga."""
    folder = folder if folder is not None else versions_dir()
    if folder is None:
        return []
    try:
        files = [f for f in folder.iterdir() if f.is_file()]
    except OSError:
        return []
    out = [(".".join(m.groups()), f) for f in files if (m := _ZIP.match(f.name))]
    return sorted(out, key=lambda x: parse(x[0]), reverse=True)


def newer(current: str = __version__, folder: Path | None = None) -> tuple[str, Path] | None:
    for ver, zp in available(folder):
        if parse(ver) > parse(current):
            return ver, zp
        break
    return None


# pasta `versoes` ao lado da pasta da equipe (desktop/api ligam): quem instalou de outro lugar e está
# na equipe também fica sabendo da versão nova
TEAM_DIR: Callable[[], Path | None] = lambda: None  # noqa: E731
PENDING: dict = {"version": None}  # versão nova já achada; a tela mostra o botão sem tocar na rede


def look() -> str | None:
    """Procura uma versão mais nova e guarda o resultado em PENDING."""
    nxt = find_newer()
    PENDING["version"] = nxt[0] if nxt else None
    return PENDING["version"]


# ------------------------------------------------------------ atualizar sozinho (0.8.15)
SETTLE_S = 60  # o .zip pode ainda estar sendo copiado para a pasta


def auto_on() -> bool:
    return bool(read_info().get("auto", True))


def remember_team() -> None:
    """Guarda a `versoes` da equipe para a próxima abertura, que acontece antes de ler o banco."""
    team = TEAM_DIR()
    path = str(team.parent / VERSIONS_DIR) if team else ""
    if read_info().get("team_versions", "") != path:
        write_info(team_versions=path)


def _soon(fn: Callable, wait_s: float = 4.0):
    """fn() sem prender a abertura: pasta de rede fora do ar pode levar meio minuto para responder."""
    out: list = []
    t = threading.Thread(target=lambda: out.append(fn()), daemon=True)
    t.start()
    t.join(wait_s)
    return out[0] if out else None


def _team_newer() -> tuple[str, Path] | None:
    folder = read_info().get("team_versions")
    return _soon(lambda: newer(folder=Path(folder))) if folder and auto_on() else None


def auto_newer(current: str = __version__) -> tuple[str, Path] | None:
    """Versão nova para instalar sem perguntar: só das pastas de versões, nunca de Downloads."""
    if not auto_on():
        return None
    best = None
    for d in search_dirs():
        n = newer(current, d) if d != paths.export_dir() else None
        if n and (best is None or parse(n[0]) > parse(best[0])):
            best = n
    if not best or best[0] == read_info().get("auto_tried"):  # já tentou esta: agora só pelo botão
        return None
    try:
        return best if time.time() - best[1].stat().st_mtime >= SETTLE_S else None
    except OSError:
        return None


def auto_update(quit_app: Callable[[], None]) -> bool:
    """O Track está na bandeja, sem ninguém usando: instala e volta para a bandeja já na versão nova."""
    found = auto_newer() if paths.FROZEN else None
    if not found or JOB.get("state") == "working":
        return False
    write_info(auto_tried=found[0])
    log.info("atualizando sozinho para a %s", found[0])
    return start_update(quit_app, ("--bandeja",), found).get("state") == "working"


def search_dirs() -> list[Path]:
    """Onde procura versão nova: pasta de versões, a `versoes` da equipe e Downloads."""
    out: list[Path] = []
    team = TEAM_DIR()
    for d in (versions_dir(), team.parent / VERSIONS_DIR if team else None, paths.export_dir()):
        if d and d not in out:
            out.append(d)
    return out


def find_newer(current: str = __version__) -> tuple[str, Path] | None:
    best = None
    for d in search_dirs():
        n = newer(current, d)
        if n and (best is None or parse(n[0]) > parse(best[0])):
            best = n
    return best


def newest_installed(current: str = __version__) -> tuple[str, Path] | None:
    try:
        dirs = [d for d in install_root().iterdir() if d.is_dir()]
    except OSError:
        return None
    best = None
    for d in dirs:
        if not re.fullmatch(r"\d+\.\d+\.\d+", d.name):
            continue
        exe = installed_exe(d.name)
        if parse(d.name) > parse(current) and exe.is_file():
            if best is None or parse(d.name) > parse(best[0]):
                best = (d.name, exe)
    return best


# ------------------------------------------------------------ instalar
COPY_BLOCK = 4 << 20


def install(zip_path: Path, version: str, progress: Progress = None) -> Path:
    """Descompacta a versão em %LOCALAPPDATA%\\Track\\app\\X.Y.Z (se ainda não estiver)."""
    exe = installed_exe(version)
    if exe.exists():
        return exe
    root = install_root()
    root.mkdir(parents=True, exist_ok=True)
    tmp = root / f".{version}.{os.getpid()}.tmp"
    local_zip = root / f".{version}.{os.getpid()}.zip"
    shutil.rmtree(tmp, ignore_errors=True)
    try:
        # traz o .zip inteiro primeiro (pasta de rede/OneDrive: um arquivo só é bem mais rápido)
        total = zip_path.stat().st_size or 1
        done = 0
        with open(zip_path, "rb") as src, open(local_zip, "wb") as out:
            while chunk := src.read(COPY_BLOCK):
                out.write(chunk)
                done += len(chunk)
                if progress:
                    progress(0.3 * done / total, "copiando o .zip")
        with zipfile.ZipFile(local_zip) as z:
            names = z.namelist()
            if "Track/Track.exe" not in names:
                raise ValueError(
                    f"{zip_path.name} não é um pacote do Track (falta Track/Track.exe)"
                )
            base = tmp.resolve()
            infos = z.infolist()
            for info in infos:
                p = Path(info.filename)
                dest = (tmp / info.filename).resolve()
                if (
                    p.is_absolute()
                    or ".." in p.parts
                    or (base not in dest.parents and dest != base)
                ):
                    raise ValueError(f"caminho proibido dentro do .zip: {info.filename}")
            n = max(1, len(infos))
            for i, info in enumerate(infos, 1):
                z.extract(info, tmp)
                if progress and (i % 20 == 0 or i == n):
                    progress(0.3 + 0.7 * i / n, "descompactando")
        local_zip.unlink(missing_ok=True)
        _place(tmp, root / version)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        local_zip.unlink(missing_ok=True)
        raise
    return installed_exe(version)


def copy_self(src: Path, version: str, progress: Progress = None) -> Path:
    """Sem .zip: copia a pasta descompactada (primeira abertura)."""
    exe = installed_exe(version)
    if exe.exists():
        return exe
    root = install_root()
    root.mkdir(parents=True, exist_ok=True)
    tmp = root / f".{version}.{os.getpid()}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    files = [Path(dp) / f for dp, _, fs in os.walk(src) for f in fs]
    n = max(1, len(files))
    try:
        for i, f in enumerate(files, 1):
            dest = tmp / "Track" / f.relative_to(src)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, dest)
            if progress and (i % 25 == 0 or i == n):
                progress(i / n, "copiando")
        _place(tmp, root / version)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return installed_exe(version)


PLACE_TRIES = 12  # ~30 s tentando renomear (antivírus segurando os arquivos novos)
PLACE_WAIT = 2.5


def _place(tmp: Path, target: Path) -> None:
    """Põe a pasta montada no lugar. No PC da empresa o antivírus examina os arquivos recém
    descompactados e o Windows nega o renomear ("Access is denied", 0.7.0): tenta de novo por
    ~30 s e, se ainda negar, copia arquivo por arquivo (copiar é permitido) e larga o temporário."""
    exe = target / "Track" / "Track.exe"
    last: OSError | None = None
    for i in range(PLACE_TRIES):
        try:
            tmp.rename(target)
            return
        except OSError as exc:
            if exe.exists():
                shutil.rmtree(tmp, ignore_errors=True)  # outra abertura instalou ao mesmo tempo
                return
            last = exc
            if i < PLACE_TRIES - 1:
                time.sleep(PLACE_WAIT)
    log.warning("renomear %s negado (%s): copiando", tmp.name, last)
    part = target.with_name(f".{target.name}.copia")
    shutil.rmtree(part, ignore_errors=True)
    try:
        shutil.copytree(tmp, part)
        part.rename(target)  # pasta nova, ninguém examinando ainda: costuma passar
    except OSError:
        if not part.exists():
            raise
        # nem a cópia deu para renomear: copia direto no lugar final (Track.exe por último)
        shutil.copytree(tmp, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns("Track.exe"))
        shutil.copyfile(tmp / "Track" / "Track.exe", exe)
        shutil.rmtree(part, ignore_errors=True)
    shutil.rmtree(tmp, ignore_errors=True)  # se o antivírus ainda segura, a limpeza leva depois


def cleanup(current: Path | None = None) -> int:
    """Apaga versões instaladas antigas (fica com as KEEP_INSTALLED mais novas e a aberta)."""
    try:
        dirs = [d for d in install_root().iterdir() if d.is_dir() and not d.name.startswith(".")]
    except OSError:
        return 0
    dirs.sort(key=lambda d: parse(d.name), reverse=True)
    removed = 0
    # sobras de instalação que falhou (.0.7.0.123.tmp, .zip, .copia) com mais de 1 h
    try:
        for d in install_root().iterdir():
            if d.name.startswith(".") and time.time() - d.stat().st_mtime > 3600:
                if d.is_dir():
                    shutil.rmtree(d, ignore_errors=True)
                else:
                    d.unlink(missing_ok=True)
    except OSError:
        pass
    for d in dirs[KEEP_INSTALLED:]:
        try:
            if current is not None and current.resolve().is_relative_to(d.resolve()):
                continue
            shutil.rmtree(d)
            removed += 1
        except OSError:
            pass  # ainda em uso: fica para a próxima
    return removed


# ------------------------------------------------------------ abrir outra cópia
def launch(exe: Path, argv: list[str], replace: bool = False) -> subprocess.Popen:
    flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
        subprocess, "CREATE_NEW_PROCESS_GROUP", 0
    )
    return subprocess.Popen(  # noqa: S603
        [str(exe), *argv],
        cwd=str(exe.parent),
        env=dict(os.environ, **{LAUNCHED_ENV: "1"}, **({REPLACE_ENV: "1"} if replace else {})),
        creationflags=flags,
        close_fds=True,
    )


def _alive_signal(pid: int) -> bool:
    """A outra cópia já mostrou a janelinha/janela ou subiu o servidor?"""
    try:
        info = json.loads(paths.instance_file().read_text(encoding="utf-8"))
        if int(info.get("pid") or 0) == pid:
            return True
    except (OSError, ValueError):
        pass
    try:
        import ctypes
        from ctypes import wintypes

        u = ctypes.windll.user32
        seen: list[int] = []

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def each(hwnd, _):
            owner = wintypes.DWORD()
            u.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
            if owner.value == pid and u.IsWindowVisible(hwnd):
                buf = ctypes.create_unicode_buffer(64)
                u.GetWindowTextW(hwnd, buf, 64)
                if buf.value.startswith("Track"):
                    seen.append(hwnd)
            return True

        u.EnumWindows(each, 0)
        return bool(seen)
    except Exception:
        return False


def hand_over(exe: Path, argv: list[str], wait_s: float = CHILD_WAIT_S) -> bool:
    """Abre a outra cópia e espera ela dar sinal de vida. True = esta pode sair."""
    proc = launch(exe, argv)
    t0 = time.time()
    while time.time() - t0 < wait_s:
        if proc.poll() is not None:
            early.trace(f"a cópia {exe} fechou sem abrir (código {proc.returncode})")
            return False
        if _alive_signal(proc.pid):
            early.trace(f"passou para {exe} em {time.time() - t0:.1f} s")
            return True
        time.sleep(0.25)
    early.trace(f"{exe} sem sinal em {wait_s:.0f} s: fechando ela e seguindo desta pasta")
    try:
        proc.kill()
    except OSError:
        pass
    return False


# ------------------------------------------------------------ na abertura
def boot(argv: list[str]) -> bool:
    """Roda antes do resto. True = outra cópia (instalada ou mais nova) assumiu; esta sai.

    - aberto da pasta descompactada: instala neste computador (pelo .zip mais novo da pasta
      `versoes`, se houver, senão copiando a própria pasta) e passa para a cópia instalada;
    - aberto da cópia instalada: se há versão mais nova em `versoes`, instala e passa para ela.
    Qualquer erro: segue desta pasta mesmo (nunca deixa de abrir por causa disso).

    Desde a 0.7.6 a primeira parte é da janela de abertura (packaging/abertura/Abertura.cs): ela copia
    com andamento e avisa a pasta de origem em TRACK_ORIGIN. Aqui fica como reserva.
    """
    origin = os.environ.pop(ORIGIN_ENV, "")
    if origin and paths.FROZEN:
        try:
            remember_origin(Path(origin))
        except OSError as exc:
            early.trace(f"não deu para guardar a pasta de origem: {exc!r}")
    if (
        not paths.FROZEN
        or os.environ.get(LAUNCHED_ENV) == "1"
        or os.environ.get("TRACK_NO_LOCAL") == "1"
    ):
        return False
    try:
        here = paths.APP_DIR
        installed = running_installed()
        if not installed:
            remember_origin(here)
        target: tuple[str, Path] | None = None
        nz = newer()
        nt = _team_newer()
        if nt and (not nz or parse(nt[0]) > parse(nz[0])):
            nz = nt
        ni = newest_installed()
        if nz and (not ni or parse(nz[0]) > parse(ni[0])):
            ver, zp = nz
            early.splash_text(f"Instalando a versão {ver}…")
            exe = install(
                zp,
                ver,
                lambda f, ph: early.splash_text(f"Instalando a versão {ver}… {int(f * 100)}%", ph),
            )
            target = (ver, exe)
        elif ni:
            target = ni
        elif not installed:
            early.splash_text("Instalando o Track neste computador…")
            exe = copy_self(
                here,
                __version__,
                lambda f, ph: early.splash_text(
                    f"Instalando o Track neste computador… {int(f * 100)}%", ph
                ),
            )
            target = (__version__, exe)
        if target is None:
            return False
        ver, exe = target
        if installed and parse(ver) <= parse(__version__):
            return False
        early.splash_text("Abrindo o Track…", f"versão {ver}")
        return hand_over(exe, argv)
    except Exception as exc:
        early.trace(f"instalação/atualização falhou: {exc!r}; abrindo desta pasta")
        return False


def status() -> dict:
    folder = versions_dir()
    nxt = look()
    return {
        "current": __version__,
        "versions_dir": str(folder) if folder else "",
        "versions_dir_exists": bool(folder and folder.is_dir()),
        "available": [v for v, _ in available()],
        "newer": nxt,
        "running_from": str(paths.APP_DIR),
        "installed": running_installed(),
        "frozen": paths.FROZEN,
        "auto": auto_on(),
    }


def apply_newer(quit_app: Callable[[], None]) -> dict:
    """Botão "Atualizar agora": instala a versão da pasta e passa para ela."""
    if not paths.FROZEN:
        raise RuntimeError("atualização só funciona no Track.exe")
    nxt = newer() or find_newer()
    if not nxt:
        raise RuntimeError("nenhuma versão mais nova na pasta de versões")
    ver, zp = nxt
    exe = install(zp, ver)
    launch(exe, [], replace=True)
    quit_app()  # a versão nova espera esta soltar a trava (desktop.acquire_single)
    return {"version": ver}


# ------------------------------------------------------------ atualizar em segundo plano (com progresso)
# Os dois botões (aviso "Atualizar agora" e "Procurar e atualizar agora") passam por aqui: a tela pede,
# recebe a resposta na hora e acompanha o andamento em /api/update/job (antes ficava parada até
# terminar de copiar 22 MB da rede e às vezes dava erro sem explicar).
JOB: dict = {"state": "idle"}
_job_lock = threading.Lock()


def friendly(exc: BaseException) -> str:
    if isinstance(exc, RuntimeError):  # "nenhuma versão mais nova": aviso, não falha
        return str(exc)
    code = (
        "TRK-403" if isinstance(exc, zipfile.BadZipFile)
        else "TRK-404" if isinstance(exc, ValueError)
        else errors.classify(exc, "update")
    )  # fmt: skip
    errors.record(code, exc=exc)
    title, _, fix = errors.CODES[code]
    return errors.tag(code, f"{title}. {fix}")


def start_update(
    quit_app: Callable[[], None], args: tuple = (), found: tuple[str, Path] | None = None
) -> dict:
    with _job_lock:
        if JOB.get("state") == "working":
            return dict(JOB)
        dirs = search_dirs()
        try:
            nxt = found or find_newer()
        except OSError as exc:
            JOB.clear()
            JOB.update(state="error", error=friendly(exc))
            return dict(JOB)
        if not nxt:
            seen = sorted({v for d in dirs for v, _ in available(d)}, key=parse, reverse=True)
            JOB.clear()
            JOB.update(state="none", current=__version__, looked=[str(d) for d in dirs], seen=seen)
            return dict(JOB)
        ver, zp = nxt
        if not paths.FROZEN:
            JOB.clear()
            JOB.update(
                state="error",
                version=ver,
                error=f"achei a {ver}, mas atualizar só funciona no Track.exe",
            )
            return dict(JOB)
        JOB.clear()
        JOB.update(state="working", version=ver, phase="começando", pct=0.0, source=str(zp))

    def run() -> None:
        def prog(f: float, phase: str) -> None:
            JOB.update(pct=round(max(0.0, min(1.0, f)), 3), phase=phase)

        try:
            exe = install(zp, ver, prog)
            JOB.update(phase="abrindo a versão nova", pct=1.0)
            launch(exe, list(args), replace=True)
            JOB.update(state="done")
            quit_app()
        except BaseException as exc:  # noqa: BLE001 (mostra na tela em vez de sumir)
            log.warning("atualização falhou", exc_info=True)
            JOB.update(state="error", error=friendly(exc))

    threading.Thread(target=run, name="atualizar", daemon=True).start()
    return dict(JOB)


def job_status() -> dict:
    return dict(JOB)


def force_update(quit_app: Callable[[], None]) -> dict:
    """Botão "Procurar e atualizar agora" (Configurações): procura de novo, na pasta de versões
    e em Downloads, e instala a mais nova que achar. Sem versão nova, conta onde procurou."""
    dirs = search_dirs()
    nxt = find_newer()
    if not nxt:
        seen = sorted({v for d in dirs for v, _ in available(d)}, key=parse, reverse=True)
        return {
            "updated": False,
            "current": __version__,
            "looked": [str(d) for d in dirs],
            "seen": seen,
        }
    ver, zp = nxt
    if not paths.FROZEN:
        raise RuntimeError(f"achei a {ver}, mas atualizar só funciona no Track.exe")
    exe = install(zp, ver)
    launch(exe, [], replace=True)
    quit_app()
    return {"updated": True, "version": ver, "from": str(zp)}
