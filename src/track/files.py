r"""Anexos da tarefa (0.8.15): um arquivo copiado para o Track ou o caminho de onde ele está.

- `tasks.files` = [{id, kind: file | link, name, size, path}]. O arquivo fica em
  `%LOCALAPPDATA%\Track\anexos\<id>\<nome>`; `path` só existe no link (pasta da rede, arquivo ou site).
- Tarefa sugerida por um colega: ao concluir, a lista vai na resposta (`team.py`, `_reply`) e o arquivo
  passa por `<pasta da equipe>\anexos\<pedido>\<id>`. Quem sugeriu copia para o computador dele e apaga
  o da pasta, que por isso não vai enchendo. Copiar tem linha própria: arquivo grande não atrasa avisos.
- Programa e script não entram, nem abrem se vierem de alguém (`BLOCKED`).
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import re
import secrets
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .store import Invalid, NotFound, Store, now_iso

log = logging.getLogger("track.files")

MAX_MB = 300  # maior que isso: o caminho da pasta serve melhor
MAX_FILES = 20
DIR = "anexos"  # aqui no computador e na pasta da equipe
LOOSE_DAYS = 7  # arquivo que nenhuma tarefa usa mais
FIND_S = 8  # pasta da rede que não responde
BLOCKED = set(
    "exe msi msix appx bat cmd com scr pif ps1 psm1 vbs vbe js jse wsf wsh hta lnk url reg jar dll cpl msc "
    "inf sys gadget application appref-ms scf chm iso img vhd".split()
)
_ID = re.compile(r"^[0-9a-f]{12}$")


def blocked(name: str) -> bool:
    return name.rstrip(". ").rsplit(".", 1)[-1].lower() in BLOCKED if "." in name else False


def safe_name(name: str) -> str:
    """Nome que o Windows aceita, sem caminho."""
    n = re.sub(
        r"[\x00-\x1f<>:\"/\\|?*]", "_", str(name or "").replace("\\", "/").rsplit("/", 1)[-1]
    )
    n = n.strip(". ") or "arquivo"
    if re.match(r"(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", n):
        n = f"_{n}"
    stem, dot, ext = n.rpartition(".")
    return n if len(n) <= 120 else f"{stem[: 118 - len(ext)]}{dot}{ext}" if stem else n[:120]


def clean(items) -> list[dict]:
    """Lista que veio de outro Track: só o que se entende, e nada que rode sozinho."""
    out = []
    for f in items if isinstance(items, list) else []:
        if not isinstance(f, dict) or not _ID.match(str(f.get("id") or "")):
            continue
        if f.get("kind") == "file":
            name = safe_name(f.get("name"))
            with contextlib.suppress(TypeError, ValueError):
                if not blocked(name):
                    out.append({"id": f["id"], "kind": "file", "name": name, "size": max(0, int(f["size"]))})  # fmt: skip
        elif f.get("kind") == "link":
            with contextlib.suppress(Invalid):
                out.append({**link(str(f.get("path") or "")), "id": f["id"]})
    return out[:MAX_FILES]


def link(text: str) -> dict:
    """O que a pessoa colou: pasta, arquivo ou site."""
    t = str(text or "").strip().strip('"').strip()
    if t.lower().startswith("file:"):
        url = urlsplit(t)
        way = unquote(url.path).replace("/", "\\")
        t = rf"\\{url.netloc}{way}" if url.netloc else way.lstrip("\\")
    if re.match(r"(?i)^www\.\S+\.\S", t):
        t = f"https://{t}"
    if re.search(r"[\x00-\x1f]", t) or len(t) > 1000:
        raise Invalid("Cole um caminho por vez.")
    if re.match(r"(?i)^https?://[^\s/]+", t) and " " not in t:
        url = urlsplit(t)
        last = unquote(url.path.rstrip("/").rsplit("/", 1)[-1])
        name = f"{url.hostname} › {last}" if last else str(url.hostname)
    elif re.match(r"^([A-Za-z]:[\\/]|\\\\[^\\/?.][^\\/]*[\\/][^\\/]+)", t):
        t = t.replace("/", "\\")
        name = t.rstrip("\\").rsplit("\\", 1)[-1]
    else:
        raise Invalid(r"Cole o caminho completo da pasta ou do arquivo (ex.: \\servidor\Area\Relatórios) ou um link https.")  # fmt: skip
    return {"id": secrets.token_hex(6), "kind": "link", "name": name[:120], "path": t}


def shared_path(path: str) -> str:
    r"""G:\Pasta → \\servidor\area\Pasta: no computador do colega a letra pode ser outra."""
    if path[1:2] != ":":
        return path
    try:
        import win32wnet

        return str(win32wnet.WNetGetUniversalName(path, 1)) or path
    except Exception:  # disco daqui mesmo, ou sem a rede agora
        return path


def only_here(path: str) -> bool:
    """O caminho é do disco deste computador (o colega não abre)?"""
    if path[1:2] != ":":
        return False
    try:
        import ctypes

        return ctypes.windll.kernel32.GetDriveTypeW(path[:2] + "\\") != 4  # 4 = rede
    except Exception:
        return False


def _start(path: Path) -> None:  # os testes trocam
    os.startfile(path)  # noqa: S606 (abre como dois cliques no Explorador)


class TaskFiles:
    def __init__(self, store: Store, team_folder=lambda: None) -> None:
        self.store, self.db, self.team_folder = store, store.db, team_folder
        self._busy = threading.Lock()

    def root(self) -> Path:
        return self.db.file.parent / DIR

    def local(self, f: dict) -> Path:
        return self.root() / f["id"] / f["name"]

    def here(self, f: dict) -> bool:
        return f["kind"] == "link" or self.local(f).is_file()

    # -------------------------------------------------- na tarefa
    def _save(self, tid: int, items: list[dict]) -> dict:
        with self.db.tx() as c:
            c.execute("UPDATE tasks SET files = ?, updated_at = ? WHERE id = ?",
                      (json.dumps(items, ensure_ascii=False), now_iso(), tid))  # fmt: skip
        return self.store.task(tid)

    def _room(self, tid: int) -> list[dict]:
        items = self.store.task(tid)["files"]
        if len(items) >= MAX_FILES:
            raise Invalid(f"Cabem {MAX_FILES} anexos por tarefa. Junte num .zip ou cole o caminho da pasta.")  # fmt: skip
        return items

    def begin(self, tid: int, name: str, size: int = 0) -> tuple[dict, Path]:
        """Confere e devolve onde gravar; `finish` põe na tarefa."""
        self._room(tid)
        name = safe_name(name)
        if blocked(name):
            raise Invalid("Programa ou script não dá para anexar. Coloque num .zip ou cole o caminho da pasta.")  # fmt: skip
        if size > MAX_MB << 20:
            raise Invalid(f"O arquivo passa de {MAX_MB} MB. Salve na rede e cole aqui o caminho da pasta.")  # fmt: skip
        f = {"id": secrets.token_hex(6), "kind": "file", "name": name, "size": 0}
        tmp = self.local(f).with_name(".chegando")
        tmp.parent.mkdir(parents=True, exist_ok=True)
        return f, tmp

    def finish(self, tid: int, f: dict, tmp: Path) -> dict:
        f["size"] = tmp.stat().st_size
        os.replace(tmp, self.local(f))
        with self.db.lock:  # dois arquivos soltos juntos: um não apaga o outro da lista
            return self._save(tid, [*self._room(tid), f])

    def add_link(self, tid: int, text: str) -> dict:
        f = link(text)
        f["path"] = shared_path(f["path"])
        with self.db.lock:
            items = self._room(tid)
            if any(x.get("path") == f["path"] for x in items):
                raise Invalid("Esse caminho já está na tarefa.")
            return {**self._save(tid, [*items, f]), "only_here": only_here(f["path"])}

    def remove(self, tid: int, fid: str) -> dict:
        with self.db.lock:
            return self._save(tid, [f for f in self.store.task(tid)["files"] if f["id"] != fid])

    # -------------------------------------------------- abrir
    def find(self, fid: str) -> dict:
        if _ID.match(fid):
            for table in ("tasks", "team_requests"):
                for r in self.db.all(
                    f"SELECT files FROM {table} WHERE files LIKE ?", (f"%{fid}%",)
                ):
                    for f in json.loads(r["files"]):
                        if f["id"] == fid:
                            return f
        raise NotFound("anexo não encontrado")

    def open(self, fid: str, folder: bool = False) -> None:
        f = self.find(fid)
        if f["kind"] == "file":
            p = self.local(f)
            if not p.is_file():
                raise Invalid("O arquivo ainda está chegando pela rede. Tente em instantes.")
            _start(p.parent if folder or blocked(p.name) else p)
            return
        if f["path"].lower().startswith(("http://", "https://")):
            import webbrowser

            webbrowser.open(f["path"])
            return
        p, kind = Path(f["path"]), []

        def look() -> None:
            with contextlib.suppress(OSError):
                kind.append("dir" if p.is_dir() else "file" if p.is_file() else "")

        t = threading.Thread(target=look, daemon=True)
        t.start()
        t.join(FIND_S)  # servidor fora do ar demora muito para dizer que não
        if not kind or not kind[0]:
            raise Invalid("Não achei esse caminho. A rede pode estar fora, a pasta mudou de nome ou você não tem acesso a ela.")  # fmt: skip
        _start(p.parent if kind[0] == "file" and (folder or blocked(p.name)) else p)

    # -------------------------------------------------- entre computadores
    def _way(self, rid: str, fid: str) -> Path | None:
        base = self.team_folder()
        return base / DIR / rid / fid if base and re.fullmatch(r"[\w-]{1,80}", rid) else None

    def send(self, rid: str) -> None:
        """A resposta deste pedido leva arquivos: põe na fila para copiar."""
        with self.db.lock:
            q = self.db.settings().get("team_files_out") or []
            if rid not in q:
                self.db.set_settings({"team_files_out": [*q, rid]})

    def sync(self, wait: bool = False) -> None:
        """Copia o que falta, nos dois sentidos, sem prender quem chamou."""
        if not self._pending() or not self._busy.acquire(blocking=False):
            return

        def go() -> None:
            try:
                self._go()
            except Exception:
                log.warning("anexos: falha ao copiar", exc_info=True)
            finally:
                self._busy.release()

        if wait:
            go()
        else:
            threading.Thread(target=go, name="anexos", daemon=True).start()

    def _coming(self) -> list[tuple[str, dict]]:
        old = time.strftime("%Y-%m-%d", time.localtime(time.time() - 90 * 86400))
        rows = self.db.all(
            "SELECT id, files FROM team_requests WHERE dir = 'out' AND files != '[]' AND created_at >= ?",
            (old,),
        )
        return [(r["id"], f) for r in rows for f in json.loads(r["files"]) if not self.here(f)]

    def _pending(self) -> bool:
        return bool(self.db.settings().get("team_files_out") or self._coming())

    def _go(self) -> None:
        for rid in list(self.db.settings().get("team_files_out") or []):
            row = self.db.one("SELECT files FROM team_requests WHERE id = ? AND dir = 'in'", (rid,))
            ok = True
            for f in json.loads(row["files"]) if row else []:
                way = self._way(rid, f["id"])
                if f["kind"] != "file" or not self.local(f).is_file():
                    continue
                try:
                    if way and not (way.is_file() and way.stat().st_size == f["size"]):
                        self._copy(self.local(f), way)
                except OSError as exc:
                    ok = False  # rede fora: fica na fila
                    log.info("anexos: não deu para mandar agora: %s", type(exc).__name__)
            if ok:
                with self.db.lock:
                    q = self.db.settings().get("team_files_out") or []
                    self.db.set_settings({"team_files_out": [x for x in q if x != rid]})
        for rid, f in self._coming():
            way = self._way(rid, f["id"])
            try:
                if not way or not way.is_file() or way.stat().st_size != f["size"]:
                    continue  # ainda está a caminho
                self._copy(way, self.local(f))
            except OSError as exc:
                log.info("anexos: não deu para trazer agora: %s", type(exc).__name__)
                continue
            with contextlib.suppress(OSError):
                way.unlink()
                way.parent.rmdir()  # só sai se ficou vazia

    @staticmethod
    def _copy(src: Path, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(f".{dest.name[:40]}.{os.getpid()}.tmp")
        try:
            shutil.copyfile(src, tmp)
            os.replace(tmp, dest)
        finally:
            tmp.unlink(missing_ok=True)

    # -------------------------------------------------- limpeza (rotina diária)
    def tidy(self, now: float | None = None) -> int:
        """Apaga o arquivo que nenhuma tarefa usa há LOOSE_DAYS dias (a tarefa foi excluída de vez)."""
        now, n = now or time.time(), 0
        used = {
            f["id"]
            for table in ("tasks", "team_requests")
            for r in self.db.all(f"SELECT files FROM {table} WHERE files != '[]'")
            for f in json.loads(r["files"])
        }
        try:
            dirs = [d for d in self.root().iterdir() if d.is_dir() and _ID.match(d.name)]
        except OSError:
            return 0
        for d in dirs:
            mark = d / ".solto"
            try:
                if d.name in used:
                    mark.unlink(missing_ok=True)
                elif not mark.exists():
                    mark.touch()
                elif now - mark.stat().st_mtime > LOOSE_DAYS * 86400:
                    shutil.rmtree(d)
                    n += 1
            except OSError:
                log.info("anexos: não deu para limpar um arquivo antigo")
        return n
