"""Anotações da equipe (0.8.3): pasta e cadernos compartilhados, como no OneNote, sem servidor.

Um caderno da equipe continua sendo um caderno comum no banco de cada um (editor, busca, versões e exportar
servem igual). Só a linha `equipe` toca na rede: a cada volta ela manda para a pasta o que mudou aqui e traz o
que os outros mudaram. Na pasta da equipe:

    cadernos/<id do caderno>/caderno.json      nome, ícone, cor, pasta, quem criou, removido
    cadernos/<id do caderno>/p-<id da página>.json   título, conteúdo, pai, ordem, rev, quem gravou, quando

`shared_sum` guarda a assinatura do que já está igual na pasta: diferente = mudou aqui e precisa ir.
As duas pessoas mexeram ao mesmo tempo: as mudanças se juntam (nbmerge.py) a partir da última versão que os dois
tinham (`nb_base`; o arquivo leva em `chain` as assinaturas das versões de onde veio). Só quando não dá para juntar
vale a da pasta, e a minha fica em Versões anteriores com um aviso.

Compartilhar só com algumas pessoas (0.8.21) usa outra pasta, `cadernos-com/g-<id>/`, que versões antigas não leem:
`caderno.json` ou `pagina.json` (uma página sozinha) com `to` e `owner`. O Track de quem não está em `to` ignora.

Escrever juntos (0.8.21): a página aberta na tela tem uma linha própria ("ao vivo", `_live`), que leva e traz só ela
a cada LIVE s. `vivo/<id da página>/<id da pessoa>.json`, na pasta do caderno, diz quem está com ela aberta e em que
ponto (posição, nunca o texto).

"Notificar" e "está editando" vão no arquivo da pessoa (`nb_notes`, `nb_editing`), que já é gravado sempre.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from . import errors, nbmerge
from .store import csig, now_iso

log = logging.getLogger(__name__)

EVERY = 10  # s entre uma leitura da pasta e outra
HOT = 3  # s, com uma página da equipe aberta na tela
HOT_FOR = 120  # s que a tela fica "olhando" depois de pedir
FULL = 300  # s: relê todos os arquivos da pasta, mesmo os que parecem iguais (rede que não avisou a mudança)
LATE = 90  # s sem conseguir ler a pasta: a página mostra que está atrasada
NOTE_DAYS = 7  # avisos ("Notificar") ficam no arquivo da pessoa por N dias
EDITING_S = 90  # "está editando": gravou há menos disso
NOTE_MAX = 300  # recado do aviso
CHAIN = 200  # versões anteriores que cada arquivo lembra (escrevendo juntos, é uma por segundo)
BASES = 10  # versões que ficam guardadas aqui para juntar, por página
BASE_BYTES = 8_000_000  # e no máximo isso (as 2 últimas ficam sempre)
SOME = "cadernos-com"  # compartilhado só com algumas pessoas
LIVE = 0.7  # s: página aberta na tela é lida direto, sem esperar a volta normal
LIVE_FOR = 6  # s sem a tela perguntar = fechou a página
BEAT = 5  # s: renova "estou aqui" mesmo parado
HERE = 16  # s sem renovar = saiu
ROW = (
    "SELECT p.*, COALESCE(p.own_share, b.shared_id) AS book_sid FROM notebook p LEFT JOIN notebooks b ON b.id = p.book_id "
    "WHERE p.inbox = 0 AND (b.shared_id IS NOT NULL OR p.shared_id IS NOT NULL)"
)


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
        # só entra quando existe: a assinatura dos lembretes de antes continua igual
        *([s["person"]] if s.get("person") else []),
    )


def people_of(row: dict) -> list[dict]:
    """Com quem foi compartilhado: [{id, nick}]; vazio = todos da equipe."""
    try:
        to = json.loads(row.get("share_to") or "[]")
    except ValueError:
        return []
    return [x for x in to if isinstance(x, dict) and x.get("id")]


def book_sig(b: dict, folder: dict | None) -> str:
    if b.get("share_to"):
        return _sig(b["name"], b["icon"], b["color"], b["share_to"])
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
        self._psum: dict[str, str] = {}  # página sozinha -> assinatura já gravada (pagina.json)
        self._solo: dict[str, dict] = {}  # página sozinha -> pagina.json já lido
        self._keep_parent: set[str] = set()  # página que eu mudei de lugar ao mesmo tempo
        self._mine: dict[str, list[str]] = {}  # lembrete -> assinaturas que eu mesmo gravei
        self._last = 0.0
        self.hot = 0.0
        self._full = time.time()
        self._run_lock = threading.Lock()  # linha "cadernos" e Sincronizar agora não rodam juntas
        self._page_lock = threading.RLock()  # uma página por vez: volta normal ou ao vivo
        self._wake = threading.Event()  # gravei na página aberta: leva já
        self._open: dict | None = None  # página aberta na tela {pid, at, spot}
        self._live_at: dict = {}  # o que a linha "ao vivo" já leu e gravou desta página
        self._peers: list[dict] = []  # quem mais está nela agora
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

        def live() -> None:
            wait = LIVE
            while not self.sync._stop.is_set():
                self._wake.wait(wait)
                self._wake.clear()
                try:
                    wait = LIVE if self.live() else 5.0  # rede fora: não insiste
                except Exception:
                    log.warning("cadernos: falha ao vivo", exc_info=True)
                    wait = 5.0
                self.sync._stop.wait(0.3)  # descanso entre uma e outra, mesmo com muita gravação

        threading.Thread(target=live, name="ao vivo", daemon=True).start()

    # ------------------------------------------------------------------ escrever juntos (0.8.21)
    def live(self) -> bool:
        """A página aberta na tela: leva o que escrevi, traz o que os outros escreveram e quem está nela.
        False = a pasta não respondeu."""
        op, was, base = self._open, self._live_at, self.base()
        if op and time.time() - op["at"] > LIVE_FOR:
            op = None
        p = op and base and self.db.one(f"{ROW} AND p.id = ?", (op["pid"],))
        st = self.db.settings()
        if not p or not p["book_sid"] or not p["shared_book"] or not st.get("team_id"):
            p = None
        d = p and self._dir(base, p["shared_book"])
        me = st.get("team_id") or ""
        here = d and d / "vivo" / p["shared_id"]
        if was and was["here"] != here:  # fechei ou troquei de página: tiro o meu sinal
            self._live_at, self._peers = {}, []
            try:
                (was["here"] / f"{was['me']}.json").unlink(missing_ok=True)
            except OSError:
                pass  # passa do prazo sozinho (HERE)
        if not p:
            return True
        if not self._live_at:
            self._live_at = {"here": here, "me": me, "key": None, "spot": None, "beat": 0.0, "now": 0.0,
                             "list": 0.0, "ids": [], "who": {}}  # fmt: skip
        at = self._live_at
        try:
            with self._page_lock:
                self._push_page(base, p["id"], self._me(st))
                self._live_read(d / f"p-{p['shared_id']}.json", p, at)
                self._push_page(base, p["id"], self._me(st))  # juntou com o que chegou: já devolve
            self._live_people(here, op, me, at)
        except OSError as exc:
            log.info("cadernos: ao vivo sem a pasta (%s)", type(exc).__name__)
            self._peers = []
            return False
        return True

    def _live_read(self, f: Path, p: dict, at: dict) -> None:
        """Abre o arquivo direto: a lista da pasta de rede fica até 10 s atrasada no Windows."""
        with open(f, "rb") as src:
            s = os.fstat(src.fileno())
            key = (s.st_mtime_ns, s.st_size)
            if key == at["key"]:
                return
            raw = src.read()
        try:
            data = json.loads(raw)
        except ValueError:
            return  # no meio da gravação de alguém: a próxima lê
        at["key"] = key
        if not isinstance(data, dict) or str(data.get("id")) != p["shared_id"]:
            return
        book = None if p["own_share"] else self.store._book(p["book_id"])
        self._page_in(book, data, p["own_share"])

    def _live_people(self, here: Path, op: dict, me: str, at: dict) -> None:
        now = time.time()
        mine = here / f"{me}.json"
        if op["spot"] != at["spot"] or now - at["beat"] > BEAT:
            here.mkdir(parents=True, exist_ok=True)
            with open(mine, "wb") as out:
                out.write(json.dumps({"spot": op["spot"]}).encode())
            # a hora vem do servidor da pasta: o relógio de cada computador pode estar diferente
            at["now"] = mine.stat().st_mtime
            at["beat"], at["spot"] = now, op["spot"]
        if now - at["list"] > 3:
            at["list"] = now
            at["ids"] = [f.stem for f in here.glob("*.json") if f.stem != me]
        clock = at["now"] + now - at["beat"]
        nicks = {x.get("id"): x.get("nick") or "?" for x in self.sync.people(wait=False)}
        peers = []
        for i in at["ids"]:
            try:
                with open(here / f"{i}.json", "rb") as src:
                    seen = os.fstat(src.fileno()).st_mtime
                    raw = src.read(2000)
            except OSError:
                continue  # saiu agora
            if clock - seen > HERE or i not in nicks:
                continue
            try:
                at["who"][i] = _spot(json.loads(raw).get("spot"))
            except (ValueError, AttributeError):
                pass  # gravando neste instante: vale a posição de antes
            peers.append({"id": i, "nick": nicks[i], "spot": at["who"].get(i)})
        self._peers = peers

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
    def watch(self, pid: int | None = None, spot: dict | None = None) -> None:
        """A tela está com uma página da equipe aberta (e o cursor em `spot`): ela passa a andar ao vivo."""
        self.hot = time.time()
        if pid:
            was, self._open = self._open, {"pid": pid, "at": self.hot, "spot": _spot(spot)}
            if not was or (was["pid"], was["spot"]) != (pid, self._open["spot"]):
                self._wake.set()  # o cursor andou: avisa já

    def left(self, pid: int) -> None:
        if self._open and self._open["pid"] == pid:
            self._open = None
            self._wake.set()

    def _people(self, to: list | None) -> str:
        """As pessoas escolhidas, conferidas, como vai para o banco ('' = todos)."""
        from .store import Invalid

        if to is None:
            return ""
        names = {p["id"]: p["nick"] for p in self.sync.members()}
        ids = list(dict.fromkeys(str(x) for x in to if str(x) in names))
        if not ids:
            raise Invalid("escolha pelo menos uma pessoa")
        return json.dumps([{"id": x, "nick": names[x]} for x in ids], ensure_ascii=False)

    def _owned(self, row: dict) -> None:
        from .store import Invalid

        if row["share_owner"] and row["share_owner"] != self.db.settings().get("team_id"):
            raise Invalid("só quem compartilhou escolhe as pessoas")

    def share_book(self, bid: int, on: bool = True, to: list | None = None) -> dict:
        """`to` = só estas pessoas; None = todos da equipe. Trocar de um para o outro recomeça (quem não
        ficou deixa de ver)."""
        b = self.store._book(bid)
        who = self._people(to) if on else ""
        if b["shared_id"] and b["share_owner"]:
            self._owned(b)
        if on and b["shared_id"] and bool(who) == bool(b["share_to"]):
            with self.db.tx() as c:
                c.execute("UPDATE notebooks SET share_to = ? WHERE id = ?", (who, bid))
        else:
            if b["shared_id"]:
                self._gone(b["shared_id"])
                self.store.nb_unlink(book=bid)
            if on:
                me = self.db.settings().get("team_id") or ""
                for p in self.db.all(
                    "SELECT id FROM notebook WHERE book_id = ? AND own_share IS NOT NULL AND share_owner = ?",
                    (bid, me),
                ):
                    self.share_page(p["id"], False)  # agora vai junto com o caderno
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE notebooks SET shared_id = ?, shared_sum = '', share_to = ?, share_owner = ? WHERE id = ?",
                        (("g-" if who else "") + new_id(), who, me if who else "", bid),
                    )
                    # a pasta NÃO vai junto: o que mais tiver nela (lembretes, outros cadernos) continua só meu.
                    # Para os outros, o caderno aparece solto, a não ser que a pasta toda seja compartilhada.
        self.hot = time.time()
        return self.store._book(bid)

    def share_page(self, pid: int, on: bool = True, to: list | None = None) -> dict:
        """Uma página sozinha (sem o resto do caderno e sem as subpáginas)."""
        from .store import Invalid

        p = self.store._nb_row(pid)
        me = self.db.settings().get("team_id") or ""
        if p["own_share"]:
            self._owned(p)
        if not on:
            if p["own_share"]:
                self._gone(p["own_share"])
                self.store.nb_unlink(page=pid)
        else:
            if p["inbox"]:
                raise Invalid("salve o rascunho em um caderno antes")
            if not p["own_share"] and p["book_id"] and self.store._book(p["book_id"])["shared_id"]:
                raise Invalid("o caderno desta página já é compartilhado")
            who = self._people(to)
            with self.db.tx() as c:
                if p["own_share"]:
                    c.execute("UPDATE notebook SET share_to = ? WHERE id = ?", (who, pid))
                else:
                    c.execute(
                        "UPDATE notebook SET own_share = ?, share_to = ?, share_owner = ?, shared_id = ?, "
                        "shared_book = NULL, shared_rev = 0, shared_sum = '' WHERE id = ?",
                        ("g-" + new_id(), who, me, new_id(), pid),
                    )
        self.hot = time.time()
        return self.store.notebook_page(pid)

    def _group(self, p: dict) -> dict | None:
        """De onde vem o compartilhar desta página: ela mesma ou o caderno. None = só minha."""
        if p["own_share"]:
            return {
                "sid": p["own_share"],
                "name": "",
                "to": people_of(p),
                "owner": p["share_owner"],
            }
        b = p["book_id"] and self.db.one("SELECT * FROM notebooks WHERE id = ?", (p["book_id"],))
        if not b or not b["shared_id"]:
            return None
        return {
            "sid": b["shared_id"],
            "name": b["name"],
            "to": people_of(b),
            "owner": b["share_owner"],
        }

    def share_folder(self, fid: int, on: bool = True) -> dict:
        f = self.store._folder(fid)
        if on and not f["shared_id"]:
            with self.db.tx() as c:
                c.execute("UPDATE nb_folders SET shared_id = ? WHERE id = ?", (new_id(), fid))
        for b in self.db.all("SELECT * FROM notebooks WHERE folder_id = ?", (fid,)):
            if (
                not b["share_to"] and bool(b["shared_id"]) != on
            ):  # só com algumas pessoas: fica como está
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
        g = self._group(p)
        if not g:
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
        names = {x["id"]: x["nick"] for x in g["to"]}
        if names and g["owner"] and g["owner"] != me:  # quem dividiu também está na página
            names[g["owner"]] = (
                next(
                    (
                        x.get("nick")
                        for x in self.sync.people(wait=False)
                        if x.get("id") == g["owner"]
                    ),
                    "",
                )
                or "quem compartilhou"
            )
        return {
            "shared": True,
            "with": [n for i, n in names.items() if i != me],  # vazio = todos da equipe
            "csig": csig(p["content"]),
            "rev": p["shared_rev"],
            "by": p["shared_by"],
            "at": p["shared_at"],
            "editing": editing,
            "here": self._peers if self._open and self._open["pid"] == pid else [],
            "sent": bool(p["shared_id"])
            and self._local_sig(p) == p["shared_sum"],  # já está na pasta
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
        self._wake.set()

    def notify(
        self, pid: int, to: list | None = None, msg: str = "", mention: bool = False
    ) -> dict:
        """Botão Notificar: vai no meu arquivo; o Track de cada um avisa (uma vez)."""
        from .store import Invalid

        p = self.store._nb_row(pid)
        g = self._group(p)
        if not g:
            raise Invalid("esta página não é compartilhada")
        if g["to"]:  # só quem participa recebe
            ids = {x["id"] for x in g["to"]} | {g["owner"]}
            to = [x for x in (to or ids) if x in ids]
            if not to:
                raise Invalid("essa pessoa não participa desta página")
        if not p[
            "shared_id"
        ]:  # ainda não foi para a pasta: ganha o id agora (a linha manda na próxima volta)
            with self.db.tx() as c:
                c.execute("UPDATE notebook SET shared_id = ? WHERE id = ?", (new_id(), pid))
            p = self.store._nb_row(pid)
        note = {
            "id": new_id(),
            "page": p["shared_id"],
            "book": g["name"],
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
                with (
                    self.db.tx() as c
                ):  # página que não é mais compartilhada: não precisa mais comparar
                    c.execute(
                        "DELETE FROM nb_base WHERE sid NOT IN (SELECT shared_id FROM notebook WHERE shared_id IS NOT NULL)"
                    )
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

    def _dir(self, base: Path, sid: str) -> Path:
        return (base.with_name(SOME) if sid.startswith("g-") else base) / sid

    # ---- as últimas versões que já estiveram na pasta (nb_base): dizem o que cada um mudou
    def _bases(self, sid: str) -> list[dict]:
        return self.db.all("SELECT * FROM nb_base WHERE sid = ? ORDER BY id", (sid,))

    def _base(self, sid: str) -> dict | None:
        return self.db.one("SELECT * FROM nb_base WHERE sid = ? ORDER BY id DESC LIMIT 1", (sid,))

    def _remember(
        self, sid: str, sig: str, rev: int, f: dict, parent: str | None, chain: list
    ) -> None:
        chain = [x for x in dict.fromkeys(str(c) for c in chain if c) if x != sig][-CHAIN:]
        with self.db.tx() as c:
            c.execute("DELETE FROM nb_base WHERE sid = ? AND sig = ?", (sid, sig))
            c.execute(
                "INSERT INTO nb_base (sid, sig, rev, title, icon, paper, content, removed, parent, chain) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (sid, sig, rev, f["title"], f["icon"], f["paper"], f["content"], bool(f["removed_at"]),
                 parent or "", json.dumps(chain)),
            )  # fmt: skip
            total = 0
            for i, (bid, size) in enumerate(c.execute(  # a que está na pasta agora fica sempre
                "SELECT id, length(content) FROM nb_base WHERE sid = ? AND sig NOT IN "
                "(SELECT shared_sum FROM notebook WHERE shared_id = ?) ORDER BY id DESC", (sid, sid)).fetchall()):  # fmt: skip
                total += size or 0
                if i >= BASES or (i > 1 and total > BASE_BYTES):
                    c.execute("DELETE FROM nb_base WHERE id = ?", (bid,))

    def _parent_sid(self, p: dict) -> str | None:
        """Página de cima, pelo id da equipe. Se ela ainda não chegou aqui, vale o que o arquivo dizia
        (senão a subpágina seria solta para todos)."""
        if p.get("own_share"):
            return None
        if p["parent_id"]:
            return self.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (p["parent_id"],))
        was = p["shared_id"] and self.db.scalar(
            "SELECT parent FROM nb_base WHERE sid = ? ORDER BY id DESC LIMIT 1", (p["shared_id"],)
        )
        return was if was and not self._find_parent(was, p["book_id"]) else None

    def _find_parent(self, sid: str | None, book_id: int | None) -> int | None:
        return sid and self.db.scalar(
            "SELECT id FROM notebook WHERE shared_id = ? AND book_id = ?", (sid, book_id)
        )

    def _local_sig(self, p: dict) -> str:
        """Assinatura da página como está aqui. Sozinha: a ordem na lista é de cada um, não conta."""
        return page_sig({**p, "position": 0.0} if p.get("own_share") else p, self._parent_sid(p))

    def _me(self, st: dict) -> dict:
        return {"by": st.get("team_id") or "", "by_name": st.get("team_nick") or ""}

    def push(self, base: Path, st: dict) -> None:
        from .team import _write_atomic

        me = self._me(st)
        for sid in st.get("nb_share_gone") or []:
            for name in ("caderno.json", "pasta.json", "pagina.json"):
                f = self._dir(base, sid) / name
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
            f = self._dir(base, b["shared_id"]) / "caderno.json"
            old = self.sync._load(f) or {}
            if b["share_to"]:
                fo = None  # a pasta é de cada um
            _write_atomic(f, {
                "id": b["shared_id"], "name": b["name"], "icon": b["icon"], "color": b["color"],
                **({"to": people_of(b), "owner": b["share_owner"]} if b["share_to"] else {}),
                "folder": {"id": fo["shared_id"], "name": fo["name"], "color": fo["color"]} if fo and fo["shared_id"] else None,
                "created_by": old.get("created_by") or me["by_name"], "removed": False, "at": now_iso(), **me,
            })  # fmt: skip
            with self.db.tx() as c:
                c.execute("UPDATE notebooks SET shared_sum = ? WHERE id = ?", (sig, b["id"]))
        rows = self.db.all(ROW)
        for p in rows:  # páginas novas num caderno da equipe ganham um id
            if p["book_sid"] and not p["shared_id"]:
                p["shared_id"] = new_id()
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE notebook SET shared_id = ? WHERE id = ?", (p["shared_id"], p["id"])
                    )
        have = {r["sid"] for r in self.db.all("SELECT DISTINCT sid FROM nb_base")}
        for p in rows:
            self._push_page(base, p["id"], me, have)
        self.push_stickies(base, me)

    def _push_page(self, base: Path, pid: int, me: dict, have: set | None = None) -> None:
        """Leva uma página para a pasta, se ela mudou aqui."""
        with self._page_lock:
            p = self.db.one(f"{ROW} AND p.id = ?", (pid,))
            if p:
                self._push_row(base, p, me, have)

    def _push_row(self, base: Path, p: dict, me: dict, have: set | None) -> None:
        from .team import _write_atomic

        if p["own_share"] and not self._solo_out(base, p, me):
            return
        if (
            p["shared_book"] and p["shared_book"] != p["book_sid"]
        ):  # saiu do caderno da equipe (ou ele foi apagado)
            f = self._dir(base, p["shared_book"]) / f"p-{p['shared_id']}.json"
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
            return
        if not p["book_sid"]:
            return
        sig = self._local_sig(p)
        if sig == p["shared_sum"]:
            if (
                have is not None and p["shared_id"] not in have
            ):  # veio da versão anterior: a de agora é a que todos têm
                self._remember(p["shared_id"], sig, p["shared_rev"], p, self._parent_sid(p), [])
            return
        f = self._dir(base, p["book_sid"]) / f"p-{p['shared_id']}.json"
        old = self.sync._load(f)
        if old is None and f.exists():
            self.pending = True
            return  # em uso na rede: não grava às cegas (voltaria para a versão 1); tenta de novo
        solo = bool(p["own_share"])
        if old and p["shared_sum"] and self.page_file_sig(old, solo) != p["shared_sum"]:
            self.pending = True
            self._seen.pop(str(f), None)
            return  # alguém mudou antes: a leitura (pull) junta as duas e esta volta grava
        rev = int((old or {}).get("rev") or 0) + 1
        parent, last = self._parent_sid(p), self._base(p["shared_id"])
        chain = [
            *json.loads(last["chain"] if last else "[]"),
            last["sig"] if last else "",
            p["shared_sum"],
        ]
        chain = [x for x in dict.fromkeys(chain) if x and x != sig][-CHAIN:]
        # antes de gravar: se a rede gravar e responder erro, a próxima leitura reconhece que fui eu
        self._remember(p["shared_id"], sig, rev, p, parent, chain)
        _write_atomic(f, {
            "id": p["shared_id"], "title": p["title"], "icon": p["icon"], "paper": p["paper"], "content": p["content"],
            "parent": parent, "position": 0.0 if solo else p["position"], "removed": bool(p["removed_at"]),
            "rev": rev, "chain": chain, "at": now_iso(), **me,
        })  # fmt: skip
        self._seen.pop(str(f), None)
        with self.db.tx() as c:
            c.execute(
                "UPDATE notebook SET shared_rev = ?, shared_by = ?, shared_at = ?, shared_sum = ?, shared_book = ? WHERE id = ?",
                (rev, me["by_name"], now_iso(), sig, p["book_sid"], p["id"]),
            )

    def _solo_out(self, base: Path, p: dict, me: dict) -> bool:
        """pagina.json de uma página compartilhada sozinha. False = eu saí dela agora."""
        from .team import _write_atomic

        if p["share_owner"] != me["by"]:
            if p["removed_at"]:  # removi a que dividiram comigo: some só para mim
                self.store.nb_leave(p["own_share"], page=p["id"])
                return False
            return True
        sig = _sig(p["share_to"], me["by_name"], p["shared_id"])
        if self._psum.get(p["own_share"]) != sig:
            _write_atomic(self._dir(base, p["own_share"]) / "pagina.json", {
                "id": p["own_share"], "page": p["shared_id"], "to": people_of(p), "owner": me["by"],
                "removed": False, "at": now_iso(), **me})  # fmt: skip
            self._psum[p["own_share"]] = sig
        return True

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
                f = self._dir(base, s["shared_in"]) / f"l-{s['shared_id']}.json"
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
            f = self._dir(base, s["in_sid"]) / f"l-{sid}.json"
            old = self.sync._load(f)
            if old is None and f.exists():
                self.pending = True
                continue  # em uso na rede: tenta na próxima
            if old and s["shared_sum"] and self.sticky_file_sig(old) != s["shared_sum"]:
                self.pending = True
                self._seen.pop(str(f), None)
                continue  # alguém mudou antes: vale a da pasta
            rev = int((old or {}).get("rev") or 0) + 1
            self._mine[sid] = [*self._mine.get(sid, []), sig][-20:]
            _write_atomic(f, {
                "id": sid, "text": s["text"], "color": s["color"], "date": s["date"], "done": bool(s["done"]),
                "position": s["position"], "person": s["person"], "person_nick": s["person_nick"],
                "removed": bool(s["removed_at"]), "rev": rev, "at": now_iso(), **me,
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

    def page_file_sig(self, data: dict, solo: bool = False) -> str:
        f = self._page_fields(data, None)
        return page_sig(
            {**f, "position": 0.0} if solo else f, None if solo else data.get("parent") or None
        )

    def _sticky_fields(self, data: dict) -> dict:
        color = data.get("color") if data.get("color") in self.store.STICKY_COLORS else "yellow"
        return {
            "text": str(data.get("text") or "")[:4000], "color": color,
            "date": str(data["date"])[:10] if data.get("date") else None,
            "done": 1 if data.get("done") else 0, "position": float(data.get("position") or 0),
            "person": str(data.get("person") or "")[:40], "person_nick": str(data.get("person_nick") or "")[:40],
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
        if not base.is_dir() and not base.with_name(SOME).is_dir():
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
        st = self.db.settings()  # de agora: posso ter saído de algum nesta volta
        gone = set(st.get("nb_share_gone") or []) | set(st.get("nb_share_left") or [])
        me = st.get("team_id") or ""
        roots = [r for r in (base, base.with_name(SOME)) if r.is_dir()]
        for d in sorted(x for r in roots for x in r.iterdir() if x.is_dir()):
            if (d / "pagina.json").is_file():
                try:
                    self._solo_dir(d, gone, me)
                except Exception as exc:
                    self._broke(d / "pagina.json", exc)
                continue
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
            if not book and d.name in self._solo and not self._changed(cf):
                continue  # não é comigo, e nada mudou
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
                if data.get("to") and me not in {
                    data.get("owner"),
                    *(x.get("id") for x in data["to"]),
                }:
                    self._solo[d.name] = {}
                    if book:  # me tiraram: sai daqui (as páginas ficam em Removidas)
                        self.store.nb_unlink(book=book["id"])
                        self.store.notebook_book_remove(book["id"])
                    continue
                self._solo.pop(d.name, None)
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
                if not self._changed(f):
                    continue
                data = self.sync._load(f)
                if not data:
                    self._seen.pop(str(f), None)
                    continue
                pages.append((f, data))
            new = set()
            for f, data in pages:
                try:
                    with self._page_lock:
                        if f.name[2:-5] == self._live_id():  # ao vivo: pode ter mudado desde que li
                            data = self.sync._load(f) or data
                        if self._page_in(book, data):
                            new.add(str(data.get("id"))[:12])
                except Exception as exc:  # uma página ruim não segura as outras
                    self._broke(f, exc)
            for f, data in pages:  # pai depois: pode ter chegado na mesma leitura
                try:
                    self._parent_in(str(data.get("id"))[:12])
                except Exception as exc:
                    self._broke(f, exc)
            if new:  # subpágina que chegou antes da página de cima
                for r in self.db.all("SELECT shared_id FROM notebook WHERE book_id = ? AND parent_id IS NULL "
                                     "AND shared_id IS NOT NULL", (book["id"],)):  # fmt: skip
                    if (self._base(r["shared_id"]) or {}).get("parent") in new:
                        self._parent_in(r["shared_id"])
            self._stickies_in(d, {"book_id": book["id"], "folder_id": None})

    def _live_id(self) -> str:
        here = self._live_at.get("here")
        return here.name if here else ""

    def _solo_dir(self, d: Path, gone: set, me: str) -> None:
        """Uma página compartilhada sozinha. Quem recebe guarda em qualquer caderno (chega em "Compartilhadas
        comigo"); parou de compartilhar ou me tiraram = vai para Removidas."""
        pf = d / "pagina.json"
        if self._changed(pf) or d.name not in self._solo:
            data = self.sync._load(pf)
            if not data:
                self._seen.pop(str(pf), None)
                return
            self._solo[d.name] = data
        info = self._solo[d.name]
        local = self.db.one("SELECT * FROM notebook WHERE own_share = ?", (d.name,))
        if d.name in gone or (info.get("owner") == me and not local):
            return
        to = [x for x in info.get("to") or [] if isinstance(x, dict)]
        if info.get("removed") or (
            to and me not in {info.get("owner"), *(x.get("id") for x in to)}
        ):
            if local and info.get("owner") != me:
                self.store.nb_unlink(page=local["id"])
                self.store.notebook_remove(local["id"])
            return
        f = d / f"p-{str(info.get('page'))[:12]}.json"
        if self._changed(f) or not local:
            data = self.sync._load(f)
            if not data:
                self._seen.pop(str(f), None)
                return
            if f.name[2:-5] == self._live_id():
                return  # a linha "ao vivo" cuida dela
            book = None
            if not local:
                if data.get("removed"):
                    return
                book = self._others_book()
            if self._page_in(book, data, d.name):
                row = self.db.one(
                    "SELECT * FROM notebook WHERE shared_id = ?", (str(data.get("id"))[:12],)
                )
                who = str(info.get("by_name") or "Alguém da equipe")[:40]
                self.sync._say(
                    f"📄 {who} compartilhou uma página com você"
                    if to
                    else f"📄 {who} compartilhou uma página",
                    f"“{row['title'] or 'Sem título'}” está nas Anotações, em {book['name']}.",
                    book=book["id"],
                )
        if info.get("owner") != me:
            with self.db.tx() as c:
                c.execute(
                    "UPDATE notebook SET share_to = ?, share_owner = ? WHERE own_share = ?",
                    (
                        json.dumps(to, ensure_ascii=False) if to else "",
                        str(info.get("owner") or "")[:40],
                        d.name,
                    ),
                )

    def _others_book(self) -> dict:
        bid = self.db.settings().get("nb_from_others")
        row = bid and self.db.one(
            "SELECT * FROM notebooks WHERE id = ? AND shared_id IS NULL", (bid,)
        )
        if not row:
            row = self.store.notebook_book_create("Compartilhadas comigo", "🤝")
            self.db.set_settings({"nb_from_others": row["id"]})
        return row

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
        sig = self.sticky_file_sig(data)
        if local and sig == local["shared_sum"]:
            return  # igual ao que já está aqui
        if local and sig in self._mine.get(sid, []):  # fui eu que gravei: o de agora é o daqui
            with self.db.tx() as c:
                c.execute(
                    "UPDATE stickies SET shared_sum = ?, shared_rev = ? WHERE id = ?",
                    (sig, rev, local["id"]),
                )
            self.pending = True
            return
        vals = {
            **self._sticky_fields(data),
            "removed_at": ((local or {}).get("removed_at") or now_iso()) if data.get("removed") else None,
            **where, "shared_id": sid, "shared_in": d.name, "shared_rev": rev, "shared_by": str(data.get("by_name") or "")[:40],
        }  # fmt: skip
        if not local and data.get("removed"):
            return
        old_app = "person" not in data and local and local["person"]
        if old_app:  # quem gravou tem versão antiga e não conhece a pessoa: fica a marcada aqui
            vals |= {"person": local["person"], "person_nick": local["person_nick"]}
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
            c.execute(
                "UPDATE stickies SET shared_sum = ? WHERE id = ?",
                (sig if old_app else sticky_sig(s), lid),
            )
        me = self.db.settings().get("team_id")
        if (
            vals["person"] == me
            and (local or {}).get("person") != me
            and not vals["removed_at"]
            and not vals["done"]
        ):
            self.sync._say(
                f"📌 {vals['shared_by'] or 'Alguém'} marcou você num lembrete",
                vals["text"][:200],
                goto="stickies",
            )

    def _own_folder(self, book: dict) -> int | None:
        """Caderno da equipe guardado numa pasta só minha: continua nela (a pasta não vai para a equipe)."""
        f = book["folder_id"] and self.db.one(
            "SELECT shared_id FROM nb_folders WHERE id = ?", (book["folder_id"],)
        )
        return book["folder_id"] if f and not f["shared_id"] else None

    def _book_in(self, sid: str, data: dict, book: dict | None) -> dict:
        fo = data.get("folder") or None
        fid = None
        to = json.dumps(data["to"], ensure_ascii=False) if data.get("to") else ""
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
                c.execute(
                    "UPDATE notebooks SET shared_id = ?, share_to = ?, share_owner = ? WHERE id = ?",
                    (sid, to, str(data.get("owner") or "")[:40], book["id"]),
                )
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
                        "UPDATE notebooks SET name = ?, icon = ?, color = ?, folder_id = ?, share_to = ?, share_owner = ? WHERE id = ?",
                        (
                            data.get("name") or book["name"],
                            data.get("icon") or book["icon"],
                            data.get("color") or "",
                            book["folder_id"] if to else fid or self._own_folder(book),
                            to or book["share_to"],
                            str(data.get("owner") or "")[:40],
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

    def _page_in(self, book: dict | None, data: dict, solo: str | None = None) -> bool:
        """Página que está na pasta. O que mudou aqui e lá se junta; devolve True se ela é nova aqui."""
        psid, rev = str(data.get("id"))[:12], int(data.get("rev") or 0)
        sig = self.page_file_sig(data, bool(solo))
        parent = None if solo else str(data.get("parent") or "") or None
        who, at = str(data.get("by_name") or "")[:40], str(data.get("at") or "")[:19]
        chain = [str(x) for x in data["chain"]] if isinstance(data.get("chain"), list) else None
        say = None
        with self.store.nb_lock:  # a tela não grava no meio (a página é lida DEPOIS da rede)
            local = self.db.one("SELECT * FROM notebook WHERE shared_id = ?", (psid,))
            fields = self._page_fields(data, local)
            if not local:
                if data.get("removed"):
                    return False  # removida antes de eu ver: não precisa trazer
                with self.db.tx() as c:
                    c.execute(
                        "INSERT INTO notebook (title, icon, content, position, book_id, paper, created_at, updated_at, inbox, "
                        "shared_id, shared_rev, shared_by, shared_at, shared_book, shared_sum, own_share) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)",
                        (fields["title"], fields["icon"], fields["content"], fields["position"], book["id"], fields["paper"],
                         now_iso(), now_iso(), psid, rev, who, at, solo or book["shared_id"], sig, solo),
                    )  # fmt: skip
                self._remember(psid, sig, rev, fields, parent, chain or [])
                return True
            cur = local["shared_sum"]
            if sig == cur:
                if rev > local["shared_rev"]:  # mesmo conteúdo, versão nova: só acompanha o número
                    with self.db.tx() as c:
                        c.execute(
                            "UPDATE notebook SET shared_rev = ? WHERE id = ?", (rev, local["id"])
                        )
                return False  # igual ao que já está aqui
            bases = {b["sig"]: b for b in self._bases(psid)}
            older = [
                *(json.loads(bases[cur]["chain"]) if cur in bases else []),
                *(chain or []),
                cur,
            ]
            mine = data.get("by") == self.db.settings().get("team_id")
            if sig not in bases and sig in (
                json.loads(bases[cur]["chain"]) if cur in bases else []
            ):  # antiga demais: só a assinatura
                bases[sig] = {**fields, "sig": sig, "rev": rev, "removed": bool(data.get("removed")),
                              "parent": parent or "", "chain": json.dumps(chain or [])}  # fmt: skip
            if sig in bases and (
                mine or (cur not in chain if chain is not None else rev <= local["shared_rev"])
            ):
                # nada de novo: fui eu que gravei (a rede respondeu erro) ou a rede mostrou o arquivo antigo.
                # O que está aqui continua, e volta para a pasta se for diferente
                self._remember(psid, sig, rev, {**bases[sig], "removed_at": bases[sig]["removed"]},
                               bases[sig]["parent"], [*json.loads(bases[sig]["chain"]), *older])  # fmt: skip
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE notebook SET shared_sum = ?, shared_rev = ? WHERE id = ?",
                        (sig, rev, local["id"]),
                    )
                self.pending = True
                return False
            if chain is not None:  # a última versão que os dois tinham
                base = next((bases[x] for x in reversed(chain) if x in bases), None)
                if (
                    not base and rev > local["shared_rev"]
                ):  # fiquei muito tempo fora: vale a última que vi
                    base = bases.get(cur)
            elif rev > local["shared_rev"]:
                base = bases.get(cur)
            else:  # gravada por uma versão antiga do Track, ao mesmo tempo que a minha
                base = next((b for b in reversed(bases.values()) if b["rev"] == rev - 1), None)
            changed = self._local_sig(local) != cur  # eu também mudei
            both = None
            if base:
                both = nbmerge.merge3(base["content"], local["content"], fields["content"])
                if both is not None and len(both) > self.store.NB_MAX:
                    both = None
            if both is not None:
                theirs = fields
                for k in ("title", "icon", "paper"):
                    if theirs[k] == base[k]:
                        fields = {**fields, k: local[k]}
                if bool(theirs["removed_at"]) == bool(base["removed"]):
                    fields = {**fields, "removed_at": local["removed_at"]}
                lost_title = local["title"] not in (base["title"], fields["title"])
                fields = {**fields, "content": both}
                lost = False
            else:  # sem o que comparar: vale a da pasta, e a minha vai para Versões
                lost_title = fields["title"] != local["title"]
                lost = fields["content"] != local["content"]
                if not changed and (rev > local["shared_rev"] or (chain and cur in chain)):
                    lost = lost_title = False  # aqui ninguém tinha mexido
            if solo:
                fields = {k: v for k, v in fields.items() if k != "position"}
            text_changed = fields["content"] != local["content"]
            if text_changed:
                self.store._nb_snapshot(
                    {**local, "updated_at": "2000-01-01T00:00:00"} if lost else local,
                    fields["content"],
                )
            fields["updated_at"] = (
                now_iso()
                if text_changed or fields["title"] != local["title"]
                else local["updated_at"]
            )
            before = bases.get(cur)
            with self.db.tx() as c:
                c.execute(
                    f"UPDATE notebook SET {', '.join(f'{k} = ?' for k in fields)}, book_id = ?, shared_rev = ?, "
                    "shared_by = ?, shared_at = ?, shared_book = ?, shared_sum = ? WHERE id = ?",
                    (*fields.values(), local["book_id"] if solo else book["id"], rev, who, at,
                     solo or book["shared_id"], sig, local["id"]),
                )  # fmt: skip
            moved = bool(before) and (self._parent_sid(local) or "") != before["parent"]
            self._remember(psid, sig, rev, self._page_fields(data, local), parent, older)
            if moved and (parent or "") == before["parent"]:
                self._keep_parent.add(psid)  # eu mudei de lugar e o outro não: fica onde pus
            if changed or both is not None and both != self._page_fields(data, None)["content"]:
                self.pending = True  # a minha parte vai para a pasta nesta mesma volta
            if (lost or lost_title) and not mine:
                was = f" O seu título era “{local['title'] or 'Sem título'}”." if lost_title else ""
                say = (
                    f"📓 {who or 'Alguém'} mudou “{fields['title'] or 'Sem título'}” junto com você",
                    "Ficou a versão que está na pasta da área."
                    + (" A sua está na página, em ⋯ › Versões anteriores." if lost else "")
                    + was,
                )
        if say:
            self.sync._say(*say, book=local["book_id"])
        return False

    def _parent_in(self, psid: str) -> None:
        row = self.db.one(
            "SELECT id, parent_id, book_id, own_share FROM notebook WHERE shared_id = ?", (psid,)
        )
        if not row or row["own_share"]:
            return
        if psid in self._keep_parent:
            self._keep_parent.discard(psid)
            return
        want = self._find_parent((self._base(psid) or {}).get("parent"), row["book_id"]) or None
        if want != row["parent_id"] and want != row["id"]:
            with self.db.tx() as c:
                c.execute("UPDATE notebook SET parent_id = ? WHERE id = ?", (want, row["id"]))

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
            body = str(n.get("msg") or "").strip() or (
                f"No caderno {str(n['book'])[:60]}. Abra em Anotações."
                if n.get("book")
                else "Abra em Anotações."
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


def _spot(x) -> dict | None:
    """Onde a pessoa está na página, conferido: dia do calendário, linha, tamanho e letra. Nunca o texto."""
    if not isinstance(x, dict):
        return None
    out = {
        k: max(0, min(int(x[k]), 1_000_000)) for k in ("i", "h", "o") if isinstance(x.get(k), int)
    }
    if isinstance(x.get("d"), str) and len(x["d"]) == 10:
        out["d"] = x["d"]
    return out or None


def editing(st: dict) -> dict:
    ed = st.get("nb_editing") or {}
    try:
        if (datetime.now() - datetime.fromisoformat(ed["at"])).total_seconds() < EDITING_S:
            return {"page": ed["page"], "at": ed["at"]}
    except (KeyError, ValueError, TypeError):
        pass
    return {}
