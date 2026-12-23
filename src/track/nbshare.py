"""Anotações da equipe (0.8.3): pasta e cadernos compartilhados, como no OneNote, sem servidor.

Um caderno da equipe continua sendo um caderno comum no banco de cada um (editor, busca, versões e exportar
servem igual). Só a linha `equipe` toca na rede: a cada volta ela manda para a pasta o que mudou aqui e traz o
que os outros mudaram. Na pasta da equipe:

    cadernos/<id do caderno>/caderno.json      nome, ícone, cor, pasta, quem criou, removido
    cadernos/<id do caderno>/p-<id da página>.json   título, conteúdo, pai, ordem, rev, quem gravou, quando

`shared_sum` guarda a assinatura do que já está igual na pasta: diferente = mudou aqui e precisa ir.
`shared_rev` é a revisão da pasta que eu já tenho: na pasta maior = alguém mudou. Os dois juntos = as duas pessoas
mexeram ao mesmo tempo: vale a da pasta, e a minha fica em Versões anteriores (nada se perde) com um aviso.

"Notificar" e "está editando" vão no arquivo da pessoa (`nb_notes`, `nb_editing`), que já é gravado sempre.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from . import errors
from .store import now_iso

log = logging.getLogger(__name__)

EVERY = 10  # s entre uma leitura da pasta e outra
HOT = 3  # s, com uma página da equipe aberta na tela
HOT_FOR = 120  # s que a tela fica "olhando" depois de pedir
FULL = 300  # s: relê todos os arquivos da pasta, mesmo os que parecem iguais (rede que não avisou a mudança)
LATE = 90  # s sem conseguir ler a pasta: a página mostra que está atrasada
NOTE_DAYS = 7  # avisos ("Notificar") ficam no arquivo da pessoa por N dias
EDITING_S = 90  # "está editando": gravou há menos disso
NOTE_MAX = 300  # recado do aviso


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def _sig(*parts) -> str:
    return hashlib.sha1(
        json.dumps(parts, ensure_ascii=False, sort_keys=True).encode("utf-8")
    ).hexdigest()[:16]


def page_sig(p: dict, parent_sid: str | None) -> str:
    return _sig(
        p["title"],
        p["icon"],
        p["paper"],
        p["content"],
        parent_sid or "",
        p["position"],
        bool(p["removed_at"]),
    )


def sticky_sig(s: dict) -> str:
    return _sig(
        s["text"],
        s["color"],
        s["date"] or "",
        bool(s["done"]),
        s["position"],
        bool(s["removed_at"]),
    )


def book_sig(b: dict, folder: dict | None) -> str:
    return _sig(
        b["name"],
        b["icon"],
        b["color"],
        (folder or {}).get("shared_id") or "",
        (folder or {}).get("name") or "",
    )


class NbShare:
    def __init__(self, sync) -> None:
        self._noted: set[str] = set()  # erro já anotado em Configurações › Erros (um por lugar)
        self.sync = sync
        self.store = sync.store
        self.db = sync.store.db
        self._seen: dict[str, tuple] = {}  # arquivo -> (mtime, tamanho) já lido
        self._fsum: dict[int, str] = {}  # pasta -> assinatura já gravada (pasta.json)
        self._last = 0.0
        self.hot = 0.0
        self._full = time.time()
        self._run_lock = threading.Lock()  # linha "cadernos" e Sincronizar agora não rodam juntas
        self._thread: threading.Thread | None = None
        self.pending = False  # ficou algo meu sem ir (arquivo em uso ou mudado por outro)
        self.ok_at = 0.0  # última volta inteira que deu certo (gravar e ler)
        self.error = ""

    def start(self, every: float = 1.0) -> None:
        """Linha própria ("cadernos"): a volta da equipe (ranking, pedidos, chamados) pode demorar
        na rede e não segura mais as anotações."""
        if self._thread:
            return

        def loop() -> None:
            while not self.sync._stop.wait(every):
                try:
                    self.run()
                except Exception as exc:  # nunca derruba o programa
                    log.warning("cadernos: falha", exc_info=True)
                    if (spot := errors.where(exc)) not in self._noted:
                        self._noted.add(spot)
                        errors.record("TRK-311", spot)

        self._thread = threading.Thread(target=loop, name="cadernos", daemon=True)
        self._thread.start()

    def resync(self) -> dict:
        """Sincronizar agora: relê tudo da pasta (esquece o que já tinha lido) e grava o que falta."""
        self._seen.clear()
        self.run(force=True)
        return self.status()

    def status(self) -> dict:
        late = bool(self.ok_at) and time.time() - self.ok_at > LATE
        return {"ok_at": datetime.fromtimestamp(self.ok_at).isoformat(timespec="seconds") if self.ok_at else "",
                "ago": int(time.time() - self.ok_at) if self.ok_at else None,
                "late": late or (not self.ok_at and bool(self.error)), "pending": self.pending,
                "error": self.error}  # fmt: skip

    # ------------------------------------------------------------------ ligado à tela (rápido, sem rede)
    def watch(self) -> None:
        """A tela está com uma página da equipe aberta: lê a pasta a cada volta por um tempo."""
        self.hot = time.time()

    def share_book(self, bid: int, on: bool = True) -> dict:
        b = self.store._book(bid)
        if on and not b["shared_id"]:
            with self.db.tx() as c:
                c.execute(
                    "UPDATE notebooks SET shared_id = ?, shared_sum = '' WHERE id = ?",
                    (new_id(), bid),
                )
                # a pasta NÃO vai junto: o que mais tiver nela (lembretes, outros cadernos) continua só meu.
                # Para os outros, o caderno aparece solto, a não ser que a pasta toda seja compartilhada.
        elif not on and b["shared_id"]:
            self._gone(b["shared_id"])
            with self.db.tx() as c:
                c.execute(
                    "UPDATE notebooks SET shared_id = NULL, shared_sum = '' WHERE id = ?", (bid,)
                )
                c.execute(
                    "UPDATE notebook SET shared_id = NULL, shared_book = NULL, shared_rev = 0, shared_sum = '' "
                    "WHERE book_id = ?",
                    (bid,),
                )
        self.hot = time.time()
        return self.store._book(bid)

    def share_folder(self, fid: int, on: bool = True) -> dict:
        f = self.store._folder(fid)
        if on and not f["shared_id"]:
            with self.db.tx() as c:
                c.execute("UPDATE nb_folders SET shared_id = ? WHERE id = ?", (new_id(), fid))
        for b in self.db.all("SELECT id FROM notebooks WHERE folder_id = ?", (fid,)):
            self.share_book(b["id"], on)
        if not on and f["shared_id"]:
            self._gone(f["shared_id"])
            with self.db.tx() as c:
                c.execute("UPDATE nb_folders SET shared_id = NULL WHERE id = ?", (fid,))
        return self.store._folder(fid)

    def follow_folder(self, bid: int) -> None:
        """Caderno criado ou posto numa pasta da equipe entra junto. Tirar pelo ⋯ do caderno continua valendo:
        só nasce compartilhado na hora em que chega na pasta."""
        b = self.store._book(bid)
        if b["shared_id"] or not b["folder_id"] or not self.db.settings().get("team_id"):
            return
        if self.db.scalar("SELECT shared_id FROM nb_folders WHERE id = ?", (b["folder_id"],)):
            self.share_book(bid, True)

    def _gone(self, sid: str) -> None:
        """Caderno da equipe apagado aqui: some para todos (as páginas vão para Removidas de cada um)."""
        st = self.db.settings()
        gone = [g for g in st.get("nb_share_gone") or [] if g != sid] + [sid]
        self.db.set_settings({"nb_share_gone": gone[-50:]})

    def info(self, pid: int) -> dict:
        """Quem gravou por último e quem está editando agora (do arquivo de cada um, já na memória)."""
        p = self.store._nb_row(pid)
        b = (
            self.db.one("SELECT shared_id FROM notebooks WHERE id = ?", (p["book_id"],))
            if p["book_id"]
            else None
        )
        if not (b and b["shared_id"]):
            return {"shared": False}
        me = self.db.settings().get("team_id")
        now = datetime.now()
        editing = []
        for person in self.sync.people(wait=False):
            ed = person.get("nb_editing") or {}
            if person.get("id") == me or not p["shared_id"] or ed.get("page") != p["shared_id"]:
                continue
            try:
                if (now - datetime.fromisoformat(ed.get("at", ""))).total_seconds() < EDITING_S:
                    editing.append(person.get("nick") or "?")
            except ValueError:
                pass
        parent = (
            self.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (p["parent_id"],))
            if p["parent_id"]
            else None
        )
        return {
            "shared": True,
            "rev": p["shared_rev"],
            "by": p["shared_by"],
            "at": p["shared_at"],
            "editing": editing,
            "sent": bool(p["shared_id"])
            and page_sig(p, parent) == p["shared_sum"],  # já está na pasta
            "sum": p["shared_sum"] or "",  # mudou = chegou versão da pasta (a tela troca o texto)
            "sync": self.status(),
        }

    def typed(self, pid: int) -> None:
        """Escreveu numa página da equipe: avisa os outros que está editando (no máximo a cada 45 s)."""
        p = self.store._nb_row(pid)
        if not p["shared_id"]:
            return
        ed = self.db.settings().get("nb_editing") or {}
        try:
            fresh = (
                ed.get("page") == p["shared_id"]
                and (datetime.now() - datetime.fromisoformat(ed["at"])).total_seconds() < 45
            )
        except (KeyError, ValueError):
            fresh = False
        if not fresh:
            self.db.set_settings({"nb_editing": {"page": p["shared_id"], "at": now_iso()}})
        self.hot = time.time()

    def notify(
        self, pid: int, to: list | None = None, msg: str = "", mention: bool = False
    ) -> dict:
        """Botão Notificar: vai no meu arquivo; o Track de cada um avisa (uma vez)."""
        p = self.store._nb_row(pid)
        b = (
            self.db.one("SELECT name, shared_id FROM notebooks WHERE id = ?", (p["book_id"],))
            if p["book_id"]
            else None
        )
        if not (b and b["shared_id"]):
            from .store import Invalid

            raise Invalid("esta página não é de um caderno da equipe")
        if not p[
            "shared_id"
        ]:  # ainda não foi para a pasta: ganha o id agora (a linha manda na próxima volta)
            with self.db.tx() as c:
                c.execute("UPDATE notebook SET shared_id = ? WHERE id = ?", (new_id(), pid))
            p = self.store._nb_row(pid)
        note = {
            "id": new_id(),
            "page": p["shared_id"],
            "book": b["name"],
            "title": p["title"] or "Sem título",
            "msg": str(msg or "").strip()[:NOTE_MAX],
            "to": [str(t)[:40] for t in (to or [])][:60],
            "at": now_iso(),
        }
        if mention:  # @pessoa na página: o aviso diz "mencionou você"
            note["mention"] = True
        keep = (datetime.now() - timedelta(days=NOTE_DAYS)).isoformat(timespec="seconds")
        out = [
            n for n in self.db.settings().get("nb_notes_out") or [] if n.get("at", "") >= keep
        ] + [note]
        self.db.set_settings({"nb_notes_out": out[-40:]})
        # grava o meu arquivo já, sem esperar a volta da linha "equipe" (numa rede lenta ela demora)
        if self.sync._thread:
            threading.Thread(
                target=self.sync.publish, kwargs={"force": True}, name="notificar", daemon=True
            ).start()
        return {"ok": True, "note": note}

    # ------------------------------------------------------------------ linha "equipe" (rede)
    def base(self) -> Path | None:
        from .team import folder

        b = folder(self.db)
        return b / "cadernos" if b else None

    def run(self, force: bool = False) -> None:
        every = HOT if time.time() - self.hot < HOT_FOR else EVERY
        if not force and time.time() - self._last < every:
            return
        if not self._run_lock.acquire(blocking=force):
            return  # a outra já está rodando
        try:
            self._last = time.time()
            base = self.base()
            st = self.db.settings()
            if not base or not st.get("team_id"):
                return
            if time.time() - self._full > FULL:
                self._full = time.time()
                self._seen.clear()
            self.pending = False
            try:
                self.push(base, st)
                self.pull(base, st)
                if (
                    self.pending
                ):  # gravar que ficou para trás: a leitura já trouxe a da pasta, tenta de novo
                    self.pending = False
                    self.push(base, self.db.settings())
                self.sync._worked("cadernos")
                self.ok_at, self.error = time.time(), ""
            except OSError as exc:
                self.sync._failed("cadernos", exc)
                self.error = str(exc)[:200]
        finally:
            self._run_lock.release()

    def _me(self, st: dict) -> dict:
        return {"by": st.get("team_id") or "", "by_name": st.get("team_nick") or ""}

    def push(self, base: Path, st: dict) -> None:
        from .team import _write_atomic

        me = self._me(st)
        for sid in st.get("nb_share_gone") or []:
            for name in ("caderno.json", "pasta.json"):
                f = base / sid / name
                data = self.sync._load(f)
                if data and not data.get("removed"):
                    _write_atomic(f, {**data, "removed": True, "at": now_iso(), **me})
        for fo in self.db.all("SELECT * FROM nb_folders WHERE shared_id IS NOT NULL"):
            sig = _sig(fo["name"], fo["color"])
            if self._fsum.get(fo["id"]) != sig:  # a pasta aparece para todos, mesmo sem caderno
                _write_atomic(base / fo["shared_id"] / "pasta.json", {
                    "id": fo["shared_id"], "name": fo["name"], "color": fo["color"], "removed": False, "at": now_iso(), **me})  # fmt: skip
                self._fsum[fo["id"]] = sig
        folders = {f["id"]: f for f in self.db.all("SELECT * FROM nb_folders")}
        books = {
            b["id"]: b for b in self.db.all("SELECT * FROM notebooks WHERE shared_id IS NOT NULL")
        }
        for b in books.values():
            fo = folders.get(b["folder_id"])
            sig = book_sig(b, fo)
            if sig == b["shared_sum"]:
                continue
            f = base / b["shared_id"] / "caderno.json"
            old = self.sync._load(f) or {}
            _write_atomic(f, {
                "id": b["shared_id"], "name": b["name"], "icon": b["icon"], "color": b["color"],
                "folder": {"id": fo["shared_id"], "name": fo["name"], "color": fo["color"]} if fo and fo["shared_id"] else None,
                "created_by": old.get("created_by") or me["by_name"], "removed": False, "at": now_iso(), **me,
            })  # fmt: skip
            with self.db.tx() as c:
                c.execute("UPDATE notebooks SET shared_sum = ? WHERE id = ?", (sig, b["id"]))
        rows = self.db.all(
            "SELECT p.*, b.shared_id AS book_sid FROM notebook p LEFT JOIN notebooks b ON b.id = p.book_id "
            "WHERE p.inbox = 0 AND (b.shared_id IS NOT NULL OR p.shared_id IS NOT NULL)"
        )
        sid_of = {r["id"]: r["shared_id"] for r in rows}
        for p in rows:  # páginas novas num caderno da equipe ganham um id
            if p["book_sid"] and not p["shared_id"]:
                sid_of[p["id"]] = p["shared_id"] = new_id()
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE notebook SET shared_id = ? WHERE id = ?", (p["shared_id"], p["id"])
                    )
        for p in rows:
            if (
                p["shared_book"] and p["shared_book"] != p["book_sid"]
            ):  # saiu do caderno da equipe (ou ele foi apagado)
                f = base / p["shared_book"] / f"p-{p['shared_id']}.json"
                old = self.sync._load(f)
                if old and not old.get("removed"):
                    _write_atomic(
                        f,
                        {
                            **old,
                            "removed": True,
                            "rev": int(old.get("rev") or 0) + 1,
                            "at": now_iso(),
                            **me,
                        },
                    )
                with self.db.tx() as c:
                    if p["book_sid"]:  # foi para outro caderno da equipe: entra lá como nova
                        c.execute(
                            "UPDATE notebook SET shared_book = ?, shared_rev = 0, shared_sum = '' WHERE id = ?",
                            (p["book_sid"], p["id"]),
                        )
                    else:
                        c.execute(
                            "UPDATE notebook SET shared_id = NULL, shared_book = NULL, shared_rev = 0, shared_sum = '' WHERE id = ?",
                            (p["id"],),
                        )
                continue
            if not p["book_sid"]:
                continue
            parent = sid_of.get(p["parent_id"]) if p["parent_id"] else None
            sig = page_sig(p, parent)
            if sig == p["shared_sum"]:
                continue
            f = base / p["book_sid"] / f"p-{p['shared_id']}.json"
            old = self.sync._load(f)
            if old is None and f.exists():
                self.pending = True
                continue  # em uso na rede: não grava às cegas (voltaria para a versão 1); tenta de novo
            if old and p["shared_sum"] and self.page_file_sig(old) != p["shared_sum"]:
                self.pending = True
                continue  # alguém mudou antes: a leitura (pull) traz a da pasta e guarda a minha em Versões
            rev = int((old or {}).get("rev") or 0) + 1
            _write_atomic(f, {
                "id": p["shared_id"], "title": p["title"], "icon": p["icon"], "paper": p["paper"], "content": p["content"],
                "parent": parent, "position": p["position"], "removed": bool(p["removed_at"]), "rev": rev, "at": now_iso(), **me,
            })  # fmt: skip
            self._seen.pop(str(f), None)
            with self.db.tx() as c:
                c.execute(
                    "UPDATE notebook SET shared_rev = ?, shared_by = ?, shared_at = ?, shared_sum = ?, shared_book = ? WHERE id = ?",
                    (rev, me["by_name"], now_iso(), sig, p["book_sid"], p["id"]),
                )
        self.push_stickies(base, me)

    def push_stickies(self, base: Path, me: dict) -> None:
        """Lembretes de caderno ou pasta da equipe: l-<id>.json na pasta dele (mesma conta das páginas)."""
        from .team import _write_atomic

        rows = self.db.all(
            "SELECT s.*, COALESCE(b.shared_id, f.shared_id) AS in_sid FROM stickies s "
            "LEFT JOIN notebooks b ON b.id = s.book_id LEFT JOIN nb_folders f ON f.id = s.folder_id "
            "WHERE b.shared_id IS NOT NULL OR f.shared_id IS NOT NULL OR s.shared_id IS NOT NULL"
        )
        for s in rows:
            if s["shared_in"] and s["shared_in"] != s["in_sid"]:  # saiu do caderno/pasta da equipe
                f = base / s["shared_in"] / f"l-{s['shared_id']}.json"
                old = self.sync._load(f)
                if old and not old.get("removed"):
                    _write_atomic(
                        f,
                        {
                            **old,
                            "removed": True,
                            "rev": int(old.get("rev") or 0) + 1,
                            "at": now_iso(),
                            **me,
                        },
                    )
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE stickies SET shared_in = NULL, shared_rev = 0, shared_sum = '', "
                        "shared_id = CASE WHEN ? IS NULL THEN NULL ELSE shared_id END WHERE id = ?",
                        (s["in_sid"], s["id"]),
                    )
                continue
            if not s["in_sid"] or (s["removed_at"] and not s["shared_rev"]):
                continue
            sid = s["shared_id"] or new_id()
            sig = sticky_sig(s)
            if sig == s["shared_sum"] and s["shared_id"]:
                continue
            f = base / s["in_sid"] / f"l-{sid}.json"
            old = self.sync._load(f)
            if old is None and f.exists():
                self.pending = True
                continue  # em uso na rede: tenta na próxima
            if old and s["shared_sum"] and self.sticky_file_sig(old) != s["shared_sum"]:
                self.pending = True
                continue  # alguém mudou antes: vale a da pasta
            rev = int((old or {}).get("rev") or 0) + 1
            _write_atomic(f, {
                "id": sid, "text": s["text"], "color": s["color"], "date": s["date"], "done": bool(s["done"]),
                "position": s["position"], "removed": bool(s["removed_at"]), "rev": rev, "at": now_iso(), **me,
            })  # fmt: skip
            self._seen.pop(str(f), None)
            with self.db.tx() as c:
                c.execute(
                    "UPDATE stickies SET shared_id = ?, shared_in = ?, shared_rev = ?, shared_by = ?, shared_sum = ? WHERE id = ?",
                    (sid, s["in_sid"], rev, me["by_name"], sig, s["id"]),
                )

    def _broke(self, f: Path, exc: Exception) -> None:
        """Um arquivo da pasta deu erro: os outros continuam e este é lido de novo na próxima volta
        (antes, a leitura parava aí e o arquivo ficava como lido: cada Track com uma versão)."""
        self._seen.pop(str(f), None)
        spot = errors.where(exc)
        log.warning("anotações da equipe: %s não entrou (%s)", f.name, spot, exc_info=True)
        if spot not in self._noted:
            self._noted.add(spot)
            errors.record("TRK-311", spot)

    # ---- a pasta é a verdade: compara o CONTEÚDO do arquivo com o que já está igual aqui (shared_sum).
    # Só o número da versão não basta: duas gravações no mesmo segundo, ou uma que não conseguiu ler o
    # arquivo (em uso na rede), deixavam cada Track com a sua para sempre.
    def _page_fields(self, data: dict, local: dict | None) -> dict:
        return {
            "title": str(data.get("title") or "")[:120],
            "icon": str(data.get("icon") or "📄")[:8],
            "paper": data.get("paper") if data.get("paper") in self.store.NB_PAPERS else "plain",
            "content": str(data.get("content") or "")[: self.store.NB_MAX],
            "position": float(data.get("position") or 0),
            "removed_at": (local or {}).get("removed_at") or now_iso()
            if data.get("removed")
            else None,
        }

    def page_file_sig(self, data: dict) -> str:
        return page_sig(self._page_fields(data, None), data.get("parent") or None)

    def _sticky_fields(self, data: dict) -> dict:
        color = data.get("color") if data.get("color") in self.store.STICKY_COLORS else "yellow"
        return {
            "text": str(data.get("text") or "")[:4000], "color": color,
            "date": str(data["date"])[:10] if data.get("date") else None,
            "done": 1 if data.get("done") else 0, "position": float(data.get("position") or 0),
            "removed_at": now_iso() if data.get("removed") else None,
        }  # fmt: skip

    def sticky_file_sig(self, data: dict) -> str:
        return sticky_sig(self._sticky_fields(data))

    def _changed(self, f: Path) -> bool:
        try:
            s = f.stat()
        except OSError:
            return False
        key = (s.st_mtime_ns, s.st_size)
        if self._seen.get(str(f)) == key:
            return False
        self._seen[str(f)] = key
        return True

    def _team_sids(self) -> set[str]:
        return {r["s"] for r in self.db.all(
            "SELECT shared_id AS s FROM nb_folders WHERE shared_id IS NOT NULL "
            "UNION SELECT shared_id FROM notebooks WHERE shared_id IS NOT NULL")}  # fmt: skip

    def pull(self, base: Path, st: dict) -> None:
        if not base.is_dir():
            return
        before = self._team_sids()
        self._who: dict[str, str] = {}
        try:
            self._pull(base, st)
        finally:
            if new := self._team_sids() - before:
                self.arrived(new)

    def arrived(self, sids: set[str]) -> None:
        """Pasta ou caderno que acabou de chegar da equipe: um aviso (pop-up) com quem mandou e o que veio."""
        folders = self.db.all(
            f"SELECT * FROM nb_folders WHERE shared_id IN ({','.join('?' * len(sids))}) ORDER BY name",
            tuple(sids),
        )
        fids = {f["id"] for f in folders}
        books = [
            b for b in self.db.all(
                f"SELECT * FROM notebooks WHERE shared_id IN ({','.join('?' * len(sids))}) ORDER BY name", tuple(sids))
            if b["folder_id"] not in fids
        ]  # fmt: skip

        def pages(bid: int) -> list[str]:
            return [r["title"] or "Sem título" for r in self.db.all(
                "SELECT title FROM notebook WHERE book_id = ? AND removed_at IS NULL AND inbox = 0 AND parent_id IS NULL "
                "ORDER BY position, id", (bid,))]  # fmt: skip

        def notes(where: str, ids: list[int]) -> int:
            if not ids:
                return 0
            return (
                self.db.scalar(
                    f"SELECT COUNT(*) FROM stickies WHERE removed_at IS NULL AND done = 0 AND {where} IN ({','.join('?' * len(ids))})",
                    tuple(ids),
                )
                or 0
            )

        def plural(n: int, one: str, many: str) -> str:
            return f"{n} {one if n == 1 else many}"

        def book_line(b: dict) -> str:
            p = pages(b["id"])
            names = ", ".join(p[:3]) + ("…" if len(p) > 3 else "")
            return f"{b['icon']} {b['name']}: {plural(len(p), 'página', 'páginas')}" + (
                f" ({names})" if p else ""
            )

        for f in folders:
            inside = self.db.all(
                "SELECT * FROM notebooks WHERE folder_id = ? ORDER BY position, id", (f["id"],)
            )
            n = notes("folder_id", [f["id"]]) + notes("book_id", [b["id"] for b in inside])
            lines = [book_line(b) for b in inside[:4]] + (
                [f"e mais {len(inside) - 4} cadernos"] if len(inside) > 4 else []
            )
            if n:
                lines.append(f"📌 {plural(n, 'lembrete', 'lembretes')}")
            who = self._who.get(f["shared_id"]) or "Alguém da equipe"
            self.sync._say(
                f"📁 {who} compartilhou a pasta “{f['name']}”",
                "\n".join(lines) or "Ainda vazia. Está nas Anotações, com 👥.",
                book=inside[0]["id"] if inside else None,
            )
        for b in books:
            n = notes("book_id", [b["id"]])
            body = book_line(b) + (f"\n📌 {plural(n, 'lembrete', 'lembretes')}" if n else "")
            who = self._who.get(b["shared_id"]) or "Alguém da equipe"
            self.sync._say(
                f"📓 {who} compartilhou o caderno “{b['name']}”",
                body + "\nEstá nas Anotações, com 👥.",
                book=b["id"],
            )

    def _pull(self, base: Path, st: dict) -> None:
        gone = set(st.get("nb_share_gone") or [])
        for d in sorted(x for x in base.iterdir() if x.is_dir()):
            cf = d / "caderno.json"
            if (d / "pasta.json").is_file():
                try:
                    self._folder_dir(d, gone)
                except Exception as exc:  # uma pasta ruim não segura os outros cadernos
                    self._broke(d / "pasta.json", exc)
                continue
            if not cf.is_file():
                continue
            book = self.db.one("SELECT * FROM notebooks WHERE shared_id = ?", (d.name,))
            if self._changed(cf) or not book:
                data = self.sync._load(cf)
                if not data:
                    self._seen.pop(str(cf), None)  # leu no meio da gravação: tenta na próxima
                    continue
                if data.get("removed"):
                    if book:
                        self.store.notebook_book_remove(book["id"])
                    continue
                if d.name in gone:
                    continue
                self._who[d.name] = str(data.get("by_name") or "")[:40]
                if (fo := data.get("folder")) and fo.get("id"):
                    self._who.setdefault(fo["id"], self._who[d.name])
                try:
                    book = self._book_in(d.name, data, book)
                except Exception as exc:
                    self._broke(cf, exc)
                    continue
            if not book:
                continue
            pages = []
            for f in sorted(d.glob("p-*.json")):
                local = self.db.one("SELECT * FROM notebook WHERE shared_id = ?", (f.stem[2:],))
                if not self._changed(f):
                    continue
                data = self.sync._load(f)
                if not data:
                    self._seen.pop(str(f), None)
                    continue
                pages.append((f, data, local))
            for f, data, local in pages:
                try:
                    self._page_in(book, data, local)
                except Exception as exc:  # uma página ruim não segura as outras
                    self._broke(f, exc)
            for f, data, _ in pages:  # pai depois: pode ter chegado na mesma leitura
                try:
                    self._parent_in(data)
                except Exception as exc:
                    self._broke(f, exc)
            self._stickies_in(d, {"book_id": book["id"], "folder_id": None})

    def _folder_dir(self, d: Path, gone: set) -> None:
        pf = d / "pasta.json"
        row = self.db.one("SELECT * FROM nb_folders WHERE shared_id = ?", (d.name,))
        if self._changed(pf) or not row:
            data = self.sync._load(pf)
            if not data:
                self._seen.pop(str(pf), None)
                return
            if data.get(
                "removed"
            ):  # parou de compartilhar: a pasta fica, só deixa de ser da equipe
                if row:
                    with self.db.tx() as c:
                        c.execute(
                            "UPDATE nb_folders SET shared_id = NULL WHERE id = ?", (row["id"],)
                        )
                return
            if d.name in gone:
                return
            self._who[d.name] = str(data.get("by_name") or "")[:40]
            if not row:
                row = self.store.nb_folder_create(
                    data.get("name") or "Pasta da equipe", data.get("color") or ""
                )
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE nb_folders SET shared_id = ? WHERE id = ?", (d.name, row["id"])
                    )
            elif data.get("name") and data["name"] != row["name"]:
                self.store.nb_folder_update(row["id"], {"name": data["name"]})
            row = self.store._folder(row["id"])
            self._fsum[row["id"]] = _sig(row["name"], row["color"])
        if row:
            self._stickies_in(d, {"book_id": None, "folder_id": row["id"]})

    def _stickies_in(self, d: Path, where: dict) -> None:
        for f in sorted(d.glob("l-*.json")):
            if not self._changed(f):
                continue
            data = self.sync._load(f)
            if not data:
                self._seen.pop(str(f), None)
                continue
            try:
                self._sticky_in(d, f, data, where)
            except Exception as exc:
                self._broke(f, exc)

    def _sticky_in(self, d: Path, f: Path, data: dict, where: dict) -> None:
        sid, rev = f.stem[2:], int(data.get("rev") or 0)
        local = self.db.one("SELECT * FROM stickies WHERE shared_id = ?", (sid,))
        if local and self.sticky_file_sig(data) == local["shared_sum"]:
            return  # igual ao que já está aqui
        vals = {
            **self._sticky_fields(data),
            "removed_at": ((local or {}).get("removed_at") or now_iso()) if data.get("removed") else None,
            **where, "shared_id": sid, "shared_in": d.name, "shared_rev": rev, "shared_by": str(data.get("by_name") or "")[:40],
        }  # fmt: skip
        if not local and data.get("removed"):
            return
        if (
            local
            and vals["text"] != local["text"]
            and not local["removed_at"]
            and (sticky_sig(local) != local["shared_sum"] or rev <= local["shared_rev"])
        ):  # o meu texto ia sumir: vai no aviso (lembrete não tem Versões)
            self.sync._say(
                "📌 Um lembrete da equipe mudou junto com você",
                f"Ficou o que está na pasta da área. O seu dizia:\n{local['text'][:600]}",
            )
        with self.db.tx() as c:
            if local:
                c.execute(f"UPDATE stickies SET {', '.join(f'{k} = ?' for k in vals)}, updated_at = ? WHERE id = ?",
                          (*vals.values(), now_iso(), local["id"]))  # fmt: skip
                lid = local["id"]
            else:
                vals["created_at"] = vals["updated_at"] = now_iso()
                lid = c.execute(f"INSERT INTO stickies ({', '.join(vals)}) VALUES ({', '.join('?' * len(vals))})",
                                tuple(vals.values())).lastrowid  # fmt: skip
        s = self.db.one("SELECT * FROM stickies WHERE id = ?", (lid,))
        with self.db.tx() as c:
            c.execute("UPDATE stickies SET shared_sum = ? WHERE id = ?", (sticky_sig(s), lid))

    def _own_folder(self, book: dict) -> int | None:
        """Caderno da equipe guardado numa pasta só minha: continua nela (a pasta não vai para a equipe)."""
        f = book["folder_id"] and self.db.one(
            "SELECT shared_id FROM nb_folders WHERE id = ?", (book["folder_id"],)
        )
        return book["folder_id"] if f and not f["shared_id"] else None

    def _book_in(self, sid: str, data: dict, book: dict | None) -> dict:
        fo = data.get("folder") or None
        fid = None
        if fo and fo.get("id"):
            row = self.db.one("SELECT * FROM nb_folders WHERE shared_id = ?", (fo["id"],))
            if not row:
                row = self.store.nb_folder_create(
                    fo.get("name") or "Pasta da equipe", fo.get("color") or ""
                )
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE nb_folders SET shared_id = ? WHERE id = ?", (fo["id"], row["id"])
                    )
            elif row["name"] != fo.get("name") and fo.get("name"):
                self.store.nb_folder_update(row["id"], {"name": fo["name"]})
            fid = row["id"]
        if not book:
            book = self.store.notebook_book_create(
                data.get("name") or "Caderno da equipe",
                data.get("icon") or "📒",
                data.get("color") or "",
                fid,
            )
            with self.db.tx() as c:
                c.execute("UPDATE notebooks SET shared_id = ? WHERE id = ?", (sid, book["id"]))
        else:
            local_sig = book_sig(
                book,
                self.db.one("SELECT * FROM nb_folders WHERE id = ?", (book["folder_id"],))
                if book["folder_id"]
                else None,
            )
            if local_sig == book["shared_sum"]:  # não mudou aqui: vale o da pasta
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE notebooks SET name = ?, icon = ?, color = ?, folder_id = ? WHERE id = ?",
                        (
                            data.get("name") or book["name"],
                            data.get("icon") or book["icon"],
                            data.get("color") or "",
                            fid or self._own_folder(book),
                            book["id"],
                        ),
                    )
        book = self.store._book(book["id"])
        fo_row = (
            self.db.one("SELECT * FROM nb_folders WHERE id = ?", (book["folder_id"],))
            if book["folder_id"]
            else None
        )
        with self.db.tx() as c:
            c.execute(
                "UPDATE notebooks SET shared_sum = ? WHERE id = ?",
                (book_sig(book, fo_row), book["id"]),
            )
        return self.store._book(book["id"])

    def _page_in(self, book: dict, data: dict, local: dict | None) -> None:
        rev = int(data.get("rev") or 0)
        if local and self.page_file_sig(data) == local["shared_sum"]:
            if rev > local["shared_rev"]:  # mesmo conteúdo, versão nova: só acompanha o número
                with self.db.tx() as c:
                    c.execute("UPDATE notebook SET shared_rev = ? WHERE id = ?", (rev, local["id"]))
            return  # igual ao que já está aqui
        fields = self._page_fields(data, local)
        who, at = str(data.get("by_name") or "")[:40], str(data.get("at") or "")[:19]
        if local:
            parent = (
                self.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (local["parent_id"],))
                if local["parent_id"]
                else None
            )
            mine = (
                page_sig(local, parent) != local["shared_sum"]
            )  # eu também mudei: a minha vai para Versões
            # mesma versão (ou menor) com outro conteúdo: as duas já estavam diferentes (antes da 0.8.6,
            # cada uma ficava com a sua). A minha também é guardada, nunca some sem aviso.
            keep = mine or rev <= local["shared_rev"]
            text_changed = fields["content"] != local["content"]
            title_changed = fields["title"] != local["title"]
            if text_changed:
                self.store._nb_snapshot(
                    {**local, "updated_at": "2000-01-01T00:00:00"} if keep else local,
                    fields["content"],
                )
            sets = ", ".join(f"{k} = ?" for k in fields)
            with self.db.tx() as c:
                c.execute(
                    f"UPDATE notebook SET {sets}, book_id = ?, shared_rev = ?, shared_by = ?, shared_at = ?, shared_book = ?, updated_at = ? WHERE id = ?",
                    (
                        *fields.values(),
                        book["id"],
                        rev,
                        who,
                        at,
                        book["shared_id"],
                        now_iso(),
                        local["id"],
                    ),
                )
            if keep and (text_changed or title_changed):
                was = (
                    f" O seu título era “{local['title'] or 'Sem título'}”."
                    if title_changed
                    else ""
                )
                self.sync._say(
                    f"📓 {who or 'Alguém'} mudou “{fields['title'] or 'Sem título'}” junto com você",
                    "Ficou a versão que está na pasta da área."
                    + (" A sua está na página, em ⋯ › Versões anteriores." if text_changed else "")
                    + was,
                    book=book["id"],
                )
            pid = local["id"]
        else:
            if data.get("removed"):
                return  # removida antes de eu ver: não precisa trazer
            with self.db.tx() as c:
                pid = c.execute(
                    "INSERT INTO notebook (title, icon, content, position, book_id, paper, created_at, updated_at, inbox, "
                    "shared_id, shared_rev, shared_by, shared_at, shared_book) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
                    (fields["title"], fields["icon"], fields["content"], fields["position"], book["id"], fields["paper"],
                     now_iso(), now_iso(), str(data.get("id"))[:12], rev, who, at, book["shared_id"]),
                ).lastrowid  # fmt: skip
        self._resum(pid)

    def _parent_in(self, data: dict) -> None:
        row = self.db.one(
            "SELECT id, parent_id, book_id FROM notebook WHERE shared_id = ?",
            (str(data.get("id"))[:12],),
        )
        if not row:
            return
        par = (
            self.db.one("SELECT id, book_id FROM notebook WHERE shared_id = ?", (data["parent"],))
            if data.get("parent")
            else None
        )
        want = par["id"] if par and par["book_id"] == row["book_id"] else None
        if want != row["parent_id"]:
            with self.db.tx() as c:
                c.execute("UPDATE notebook SET parent_id = ? WHERE id = ?", (want, row["id"]))
        self._resum(row["id"])

    def _resum(self, pid: int) -> None:
        p = self.store._nb_row(pid)
        parent = (
            self.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (p["parent_id"],))
            if p["parent_id"]
            else None
        )
        with self.db.tx() as c:
            c.execute("UPDATE notebook SET shared_sum = ? WHERE id = ?", (page_sig(p, parent), pid))

    def notes(self, st: dict) -> None:
        """Avisos "Notificar" dos colegas, uma vez cada."""
        me = st.get("team_id")
        if not me:
            return
        seen = list(st.get("nb_notes_seen") or [])
        keep = (datetime.now() - timedelta(days=NOTE_DAYS)).isoformat(timespec="seconds")
        new = []
        for person in self.sync.people(wait=False):
            if person.get("id") == me:
                continue
            for n in person.get("nb_notes") or []:
                if not isinstance(n, dict) or n.get("id") in seen or str(n.get("at", "")) < keep:
                    continue
                if n.get("to") and me not in n["to"]:
                    continue
                seen.append(n.get("id"))
                new.append((person.get("nick") or "Alguém", n))
        if not new:
            return
        self.db.set_settings({"nb_notes_seen": seen[-NOTE_MAX:]})
        for nick, n in new:
            title = str(n.get("title") or "Sem título")[:80]
            body = (
                str(n.get("msg") or "").strip()
                or f"No caderno {str(n.get('book') or '')[:60]}. Abra em Anotações."
            )
            local = self.db.one(
                "SELECT book_id FROM notebook WHERE shared_id = ? AND removed_at IS NULL",
                (str(n.get("page") or ""),),
            )
            more = {"book": local["book_id"]} if local and local["book_id"] else {}
            if n.get("mention"):
                self.sync._say(f"📣 {nick} mencionou você em “{title}”", body, **more)
            else:
                self.sync._say(f"📓 {nick} atualizou “{title}”", body, **more)


def my_notes(st: dict) -> list[dict]:
    """O que vai no meu arquivo: avisos dos últimos dias e a página que estou editando."""
    keep = (datetime.now() - timedelta(days=NOTE_DAYS)).isoformat(timespec="seconds")
    return [
        n for n in st.get("nb_notes_out") or [] if isinstance(n, dict) and n.get("at", "") >= keep
    ]


def editing(st: dict) -> dict:
    ed = st.get("nb_editing") or {}
    try:
        if (datetime.now() - datetime.fromisoformat(ed["at"])).total_seconds() < EDITING_S:
            return {"page": ed["page"], "at": ed["at"]}
    except (KeyError, ValueError, TypeError):
        pass
    return {}
