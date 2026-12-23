"""Chamados de uma lista do Microsoft Lists no Quadro, pela planilha ligada à lista.

Desde a 0.8.15 o caminho normal é a leitura DIRETA: um Track conectado à lista (a pessoa entrou uma vez
com a própria conta, listweb.py) lê os chamados a cada 2 minutos e grava `chamados-track.json` na pasta.
Um só por vez: quem leu por último continua (`uid`); parou, outro conectado assume (`_my_turn`). A
planilha abaixo ficou de reserva e só entra quando ninguém conectado está lendo.

A pessoa exporta a lista para o Excel uma vez e salva o .xlsx numa pasta da área. Em UM computador
(`tickets_refresh`), o Track abre uma cópia da planilha num Excel escondido, atualiza, lê e grava
`chamados-track.json` na mesma pasta, só com os chamados abertos. Os outros Tracks leem só esse
arquivo (sem Excel e sem acesso à lista) e criam no Quadro os que estão no nome da pessoa.

Daqui nada é escrito na planilha nem na lista (encerrar o chamado, se a pessoa ligar: listweb.py). O Excel aberto aqui é sempre um novo, e
só ele é fechado à força se travar (por exemplo, pedindo login numa janela que ninguém vê).
"""

from __future__ import annotations

import contextlib
import json
import logging
import re
import secrets
import shutil
import socket
import threading
import time
import unicodedata
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urlsplit

from . import errors, paths
from .db import now_iso
from .listweb import ListWriter, NeedLogin, detail, pasted, problem
from .store import Invalid, Store
from .team import _swap_notes, _write_atomic, base_dir

log = logging.getLogger("track.tickets")

OUT = "chamados-track.json"
ASK = "chamados-pedido.json"  # alguém clicou em Atualizar: {id, by}
FAIL = "chamados-falha.json"  # a última falha de quem atualiza, para os outros verem
LIST = "chamados-lista.json"  # endereço da lista colado por alguém: {url, by}; vale para todos
EVERY_S = 120  # de quanto em quanto tempo a planilha é atualizada
EVERY_FAIL_S = 600  # falhou duas vezes seguidas: espera mais (não fica abrindo Excel à toa)
BUSY_S = 10  # o computador que atualiza olha mais vezes, por causa dos pedidos
LATE_MIN = 10  # a página passa a mostrar o atraso
TAKE_S = 210  # quem lê a lista ficou quieto por isso: outro conectado assume (+ até SPREAD_S)
SPREAD_S = 90  # cada computador espera um tanto diferente, para não assumirem juntos
FULL_S = 1800  # mesmo sem mudança na lista, relê tudo de tempos em tempos
FAIL_S = (120, 300, 900)  # a leitura direta falhou: espera cada vez mais
READ_S = 30  # de quanto em quanto tempo cada Track olha o arquivo
ACTIVE_S = 900  # atualizou há menos que isso: aquele computador está trabalhando
EXCEL_MAX_S = 90  # passou disso, o Excel está parado esperando alguém
STALE_MIN = 60  # sem atualização há mais que isso: avisa uma vez
DONE_MAX = 200  # concluídos que vão para a página
ONE_BY_ONE = 3  # até quantos chamados novos avisa um a um
GONE_MAX = 3  # sumiram mais que isso e mais da metade de uma vez: parece planilha incompleta

# título da coluna (sem acento, minúsculo) -> campo
COLUMNS = {
    "id": "id", "title": "title", "titulo": "title", "chamado": "title",
    "responsavel": "owner", "assigned to": "owner", "atribuido a": "owner",
    "solicitante": "asker", "projeto": "project", "categoria": "category",
    "prioridade": "priority", "severidade": "severity", "status": "status",
    "descricao": "text", "acoes realizadas": "actions",
}  # fmt: skip
CLOSED = ("conclu", "fechad", "encerrad", "resolvid", "cancelad", "closed", "done", "completed")
HIGH, MID = ("alta", "critic", "urgent", "high"), ("media", "normal", "medium")


class TicketError(Exception):
    def __init__(self, code: str, text: str | None = None) -> None:
        super().__init__(errors.tag(code, text) if text else errors.tag(code))
        self.code = code


def plain(text) -> str:
    """Sem acento, minúsculo e sem espaço sobrando: para comparar nomes e títulos."""
    t = unicodedata.normalize("NFKD", str(text or ""))
    return " ".join("".join(c for c in t if not unicodedata.combining(c)).lower().split())


def owners(text) -> list[str]:
    """ "Silva, Ana; Costa, Bruno" -> cada pessoa (a coluna pode aceitar várias)."""
    return [p.strip() for p in re.split(r"[;\n]", str(text or "")) if p.strip()]


# ------------------------------------------------------------ planilha
def find_sheet(where: str) -> Path | None:
    """A planilha escolhida: o próprio .xlsx ou o mais novo da pasta."""
    p = Path(where)
    if p.suffix.lower() in (".xlsx", ".xlsm", ".xlsb"):
        return p if p.is_file() else None
    found = [f for f in p.glob("*.xls[xmb]") if not f.name.startswith("~$")]
    return max(found, key=lambda f: f.stat().st_mtime, default=None)


def list_link(command) -> str:
    """Endereço do chamado na lista, tirado da ligação da planilha ("" se não der)."""
    text = command if isinstance(command, str) else "".join(command or ())
    web = re.search(r"<LISTWEB>(https://[^<]+)</LISTWEB>", text, re.I)
    root = re.search(r"<ROOTFOLDER>(/[^<]+)</ROOTFOLDER>", text, re.I)
    if not web or not root:
        return ""
    return f"https://{urlsplit(web[1]).netloc}{quote(root[1], safe='/%')}/DispForm.aspx?ID="


def read_excel(sheet: Path) -> dict:
    """Atualiza e lê uma CÓPIA da planilha num Excel próprio e escondido. {rows, link}"""
    try:
        import pythoncom
        import win32api
        import win32com.client
        import win32event
        import win32process
    except ImportError as exc:  # pragma: no cover - só sem pywin32
        raise TicketError("TRK-802") from exc
    copy = paths.user_dir().resolve() / f"chamados-lendo{sheet.suffix}"
    try:
        shutil.copyfile(sheet, copy)
    except OSError as exc:
        raise TicketError("TRK-801") from exc
    pythoncom.CoInitialize()
    xl = wb = tab = tables = None
    stuck = threading.Event()
    timer = proc = None
    try:
        xl = win32com.client.DispatchEx("Excel.Application")
        if xl.Visible or xl.Workbooks.Count:  # é um Excel que a pessoa está usando: não mexe
            xl = None
            raise TicketError("TRK-802")
        pid = win32process.GetWindowThreadProcessId(xl.Hwnd)[1]
        proc = win32api.OpenProcess(0x100001, False, pid)  # esperar e encerrar: só este Excel

        def kill() -> None:
            stuck.set()
            log.warning("Excel parado há %s s: fechando o que o Track abriu", EXCEL_MAX_S)
            with contextlib.suppress(Exception):
                win32api.TerminateProcess(proc, 1)

        timer = threading.Timer(EXCEL_MAX_S, kill)
        timer.daemon = True
        timer.start()
        xl.Visible = False
        xl.DisplayAlerts = False
        wb = xl.Workbooks.Open(str(copy), 0, True)
        tables = [t for ws in wb.Worksheets for t in ws.ListObjects]
        if not tables:
            raise TicketError("TRK-804")
        tab = tables[0]
        if not tab.QueryTable.Refresh(False):
            raise TicketError("TRK-802")
        values = tab.Range.Value
        try:
            link = list_link(tab.QueryTable.CommandText)
        except Exception:  # a ligação com a lista é um extra
            link = ""
        return {"rows": rows_of(values), "link": link}
    except TicketError:
        raise
    except Exception as exc:
        raise TicketError("TRK-803" if stuck.is_set() else "TRK-802") from exc
    finally:
        # solta tudo antes de fechar: referência solta depois enchia o abertura.log a cada volta
        tab = tables = None
        try:
            if wb is not None and not stuck.is_set():
                wb.Close(False)
            if xl is not None and not stuck.is_set():
                xl.Quit()
        except Exception:
            log.debug("Excel já tinha fechado", exc_info=True)
        wb = xl = None
        if timer:
            timer.cancel()
        pythoncom.CoUninitialize()
        if proc:  # saiu mesmo? (às vezes fica um Excel invisível para trás)
            if win32event.WaitForSingleObject(proc, 10_000) != win32event.WAIT_OBJECT_0:
                with contextlib.suppress(Exception):
                    win32api.TerminateProcess(proc, 1)
            proc.Close()
        copy.unlink(missing_ok=True)


def rows_of(values) -> list[dict]:
    """Linhas da tabela como dicionários, pelas colunas conhecidas."""
    head = [COLUMNS.get(plain(c)) for c in (values or [()])[0]]
    if not {"id", "title", "owner", "status"} <= set(head):
        raise TicketError("TRK-804")
    out = []
    for line in values[1:]:
        r = {k: v for k, v in zip(head, line, strict=False) if k}
        try:
            r["id"] = int(float(r["id"]))
        except (TypeError, ValueError):
            continue
        out.append({k: v if k == "id" else str(v if v is not None else "").strip()
                    for k, v in r.items()})  # fmt: skip
    return out


def pack(read: dict, now: datetime | None = None) -> dict:
    """O que vai para a pasta: abertos com os campos usados; encerrados sem a descrição."""
    done = [r["id"] for r in read["rows"] if plain(r["status"]).startswith(CLOSED)]
    open_ = [r for r in read["rows"] if r["id"] not in set(done)]
    brief = ("id", "title", "owner", "asker", "project", "category", "priority")
    old = [{k: r[k] for k in brief if k in r} for r in read["rows"] if r["id"] in set(done)]
    people = {p for r in read["rows"] for p in owners(r["owner"])}
    return {
        "v": 1,
        "at": (now or datetime.now()).isoformat(timespec="seconds"),
        "ts": (
            now or datetime.now()
        ).timestamp(),  # vale em qualquer fuso; `at` é a hora de quem gravou
        "by": socket.gethostname(),
        "link": read.get("link") or "",
        "tickets": open_,
        "closed": done,
        "done": sorted(old, key=lambda r: -r["id"])[:DONE_MAX],  # para a página; sem descrição
        "people": sorted(people, key=plain),
    }


# ------------------------------------------------------------ tarefa
def task_fields(t: dict) -> dict:
    """Como o chamado aparece no Track."""
    p = plain(t.get("priority"))
    top = [f"Aberto por {t['asker']}" if t.get("asker") else "", t.get("project")]
    more = [f"{label}: {t[k]}" for k, label in (("category", "Categoria"), ("severity", "Severidade")) if t.get(k)]  # fmt: skip
    notes = [
        "🎫 " + (" · ".join(x for x in top if x) or f"Chamado #{t['id']}"),
        f"{t['text']}\n"
        if t.get("text")
        else "",  # o pedido vem logo no começo: é o que aparece no cartão
        " · ".join(more),
        f"Ações realizadas: {t['actions']}" if t.get("actions") else "",
    ]
    return {
        "title": f"#{t['id']} · {t['title'] or 'Chamado sem título'}"[:300],
        "priority": 2 if p.startswith(HIGH) else 1 if p.startswith(MID) else 0,
        "notes": "\n".join(n for n in notes if n).strip(),
    }


def _text(f: Path) -> str:
    """Lê o arquivo; preso por um instante (antivírus, alguém gravando), tenta de novo já."""
    for wait in (0.05, 0.15, 0.3):
        try:
            return f.read_text(encoding="utf-8")
        except PermissionError:
            time.sleep(wait)
    return f.read_text(encoding="utf-8")


class TicketSync:
    """Linha de trás: atualiza a planilha (se for este computador) e traz os chamados da pessoa."""

    def __init__(self, store: Store, notify: Callable | None = None,
                 reader: Callable[[Path], dict] = read_excel) -> None:  # fmt: skip
        self.store, self.db, self.notify, self.reader = store, store.db, notify, reader
        self.data: dict = {}  # última leitura boa do arquivo da pasta
        self.typed = ""  # endereço da lista colado por alguém da área (LIST)
        self.error = ""
        self.busy = False
        self._next = 0.0  # quando dá para tentar a planilha de novo
        self._fails = 0  # falhas seguidas
        self._told_stale = False
        self._asked = ""  # último pedido atendido
        self.failure: dict = {}  # falha de quem atualiza, mais nova que os dados
        self._missing: dict[int, str] = {}  # sumiu da lista: {chamado: leitura em que sumiu}
        self._told_gone: set[int] = set()
        # leitura direta da lista
        self.link_error = ""  # por que este computador não conseguiu ler
        self._link_fails = 0
        self._link_next = 0.0  # quando dá para tentar de novo (monotonic)
        self._stamp, self._full_at, self._mine_at = "", 0.0, 0.0
        self._ts, self._quiet = 0.0, 0.0  # última hora vista no arquivo e quando ela mudou
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None
        self.writer = ListWriter(self)

    # -------------------------------------------------- linha
    def start(self) -> None:
        if self._thread:
            return

        def loop() -> None:
            wait = 5.0  # não disputa com a abertura do programa
            while not self._stop.is_set():
                self._wake.wait(wait)
                self._wake.clear()
                active = self.db.settings().get("tickets_refresh") or self._mine()
                wait = BUSY_S if active else READ_S
                try:
                    self.round()
                except Exception as exc:  # nunca derruba o programa
                    log.warning("chamados: falha", exc_info=True)
                    self._fail("TRK-806", exc)

        self._thread = threading.Thread(target=loop, name="chamados", daemon=True)
        self._thread.start()

    def wake(self) -> None:
        self._wake.set()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()

    def round(self, force: bool = False) -> None:
        st = self.db.settings()
        where = str(st.get("tickets_path") or "")
        if not st.get("tickets_enabled") or not where:
            return
        with self._lock:
            self.busy = True
            try:
                self._read_list(where)
                ok = self._read(where)
                direct, excel = self.direct(), bool(st.get("tickets_refresh"))
                asked = (excel or self._mine()) and self._request(where)
                if direct and self._my_turn(asked or force):
                    ok = (self._read_direct(where) and self._read(where)) or ok
                elif not direct or not self._mine():
                    self._rest()
                if (
                    excel
                    and not self._step_down()
                    and not self.live()
                    and self._due(asked or force)
                ):
                    ok = self._refresh(where) and self._read(where)
                if ok:
                    self._apply(str(st.get("tickets_name") or ""))
                self._stale()
            finally:
                self.busy = False

    # -------------------------------------------------- ler direto da lista
    def direct(self) -> bool:
        """Este Track está conectado à lista (a pessoa já entrou com a conta dela)?"""
        if not self.writer.web:
            return False
        path = self.writer.spot().get("path", "").lower()
        st = self.db.settings()
        # quem já encerrava pelo Track (0.8.12 a 0.8.14) já entrou: não precisa entrar de novo
        return bool(path) and (st.get("tickets_linked") == path
                               or (not st.get("tickets_linked") and bool(st.get("tickets_write"))))  # fmt: skip

    def linked(self) -> None:
        """Acabou de entrar na lista (ou de encerrar um chamado nela)."""
        path = self.writer.spot().get("path", "").lower()
        if path and self.db.settings().get("tickets_linked") != path:
            self.db.set_settings({"tickets_linked": path})
        if self.link_error:
            self.link_error, self._link_fails, self._link_next = "", 0, 0.0
        self._wake.set()

    def _mine(self) -> bool:
        """A última leitura direta foi deste Track: ele continua."""
        return self.data.get("src") == "list" and self.data.get("uid") == self._uid()

    def live(self) -> bool:
        """Alguém está lendo direto da lista agora."""
        return self.data.get("src") == "list" and time.monotonic() - self._quiet < TAKE_S + SPREAD_S + 60  # fmt: skip

    def _my_turn(self, force: bool) -> bool:
        now = time.monotonic()
        if self.writer.web.busy():  # janela de login aberta, ou encerrando um chamado
            return False
        if force:
            return True
        if now < self._link_next:
            return False
        if self.data.get("src") == "list" and not self._mine():
            return now - self._quiet >= TAKE_S + int(self._uid(), 16) % SPREAD_S
        return not self._mine_at or now - self._mine_at >= EVERY_S - 5

    def _rest(self) -> None:
        if self.writer.web and not self.writer.web.busy():
            self.writer.web.rest()

    def _read_direct(self, where: str) -> bool:
        now, base = time.monotonic(), self.writer.spot()
        known = self._mine() and now - self._full_at < FULL_S
        job = {"op": "read", "columns": COLUMNS, "stamp": self._stamp if known else ""}
        try:
            got = self.writer.web.run(base, [job], keep=True)[0]
        except NeedLogin:
            return self._no_link("TRK-807")
        except Exception as exc:
            return self._no_link("TRK-812", exc=exc)
        code = problem(got)
        if code:
            return self._no_link("TRK-812" if code == "TRK-809" else code, detail(got))
        if got.get("same"):
            data = {**self.data, "ts": datetime.now().timestamp()}
        else:
            rows = got["rows"]
            titles = {r["id"]: plain(r.get("title")) for r in rows}
            check = self.titles()  # endereço colado: é mesmo a lista dos chamados que já temos?
            if check and sum(titles.get(i) == plain(t) for i, t in check.items()) * 2 < len(check):
                return self._no_link("TRK-810")
            # conta que não vê todos os itens: os que faltam não podem parecer excluídos
            lost = [t["id"] for t in self.data.get("tickets") or [] if t["id"] not in titles]
            short = max(0, int(got.get("count") or 0) - len(rows))
            if lost and short > int(self.data.get("short") or 0):
                return self._no_link(
                    "TRK-811", f"{short} de {got['count']} fora do alcance da conta"
                )
            data = pack({"rows": rows, "link": self.base()})
            data["short"] = short
            # sumiu alguém: a próxima leitura é completa de novo, para confirmar antes de tirar do Quadro
            self._stamp = "" if lost else str(got.get("stamp") or "")
            self._full_at = now
        data |= {"src": "list", "uid": self._uid(), "since": self.data.get("since") or 0,
                 "req": self._asked, "by": socket.gethostname()}  # fmt: skip
        try:
            _write_atomic(base_dir(where) / OUT, data)
        except OSError as exc:
            return self._no_link("TRK-805", exc=exc)
        self._mine_at = now
        self.linked()
        self.link_error, self._link_fails, self.error = "", 0, ""
        if not got.get("same"):
            log.info("chamados: lista lida, %d abertos", len(data["tickets"]))
        return True

    def _no_link(self, code: str, why: str = "", exc: BaseException | None = None) -> bool:
        first = not self.db.settings().get("tickets_linked")
        self._link_next = time.monotonic() + FAIL_S[min(self._link_fails, len(FAIL_S) - 1)]
        self._link_fails += 1
        self._stamp = ""
        text = errors.tag(code)
        log.warning("chamados: não li direto da lista: %s %s", text, why, exc_info=exc)
        if code == "TRK-807" and first:
            self.db.set_settings({"tickets_linked": "-"})  # nunca entrou de verdade: não insiste
            return False
        if text != self.link_error:
            self.link_error = text
            errors.record(code, why, exc=exc)
        return False

    def connection(self) -> dict:
        """Como está a ligação deste Track com a lista, para Configurações › Chamados."""
        w = self.writer
        if not w.web:
            state = "no"
        elif w.state == "busy":
            state = "busy"
        elif not w.spot():
            state = "address"
        elif self.link_error or w.error:
            state = "error"
        else:
            state = "ok" if self.direct() else "new"
        return {"state": state, "error": self.link_error or w.error, "mine": self._mine(),
                "live": self.live(), "waiting": len(w.jobs())}  # fmt: skip

    # -------------------------------------------------- pedir a quem atualiza
    def ask(self) -> dict:
        """Botão Atualizar: aqui mesmo, se for este computador; senão, deixa o pedido na pasta."""
        st = self.db.settings()
        where = str(st.get("tickets_path") or "")
        here = self.direct() or (st.get("tickets_refresh") and not self.live())
        if here or not st.get("tickets_enabled") or not where:
            was = self.data.get("at")
            now = self.now()
            if not self.direct() or now["at"] != was or not self.live() or self._mine():
                return {**now, "asked": ""}
            # não consegui ler daqui, mas outro está lendo: peço a ele
        try:
            _write_atomic(base_dir(where) / ASK, {"id": secrets.token_hex(6), "by": socket.gethostname()})  # fmt: skip
        except OSError as exc:
            raise Invalid(errors.tag("TRK-805", "não deu para pedir a atualização na pasta")) from exc  # fmt: skip
        st = self.now(force=False)
        return {**st, "asked": st["by"] or "O computador que atualiza"}

    def _request(self, where: str) -> bool:
        """Há pedido novo? Pelo número e não pela hora: o relógio dos computadores é diferente."""
        try:
            rid = str(json.loads((base_dir(where) / ASK).read_text(encoding="utf-8"))["id"])
        except (OSError, ValueError, TypeError, KeyError):
            return False
        new = rid not in (self._asked, self.data.get("req"))
        self._asked = rid
        return new

    # -------------------------------------------------- um computador só
    def _uid(self) -> str:
        uid = self.db.settings().get("tickets_uid")
        if not uid:
            uid = secrets.token_hex(6)
            self.db.set_settings({"tickets_uid": uid})
        return uid

    def other(self) -> str:
        """Outro computador que fez a última atualização ("" = ninguém, ou fui eu)."""
        by = str(self.data.get("by") or "")
        mine = by == socket.gethostname() and self.data.get("uid") in (None, self._uid())
        return "" if mine else by

    def _step_down(self) -> bool:
        """Dois ligados: continua quem ligou por último (só liga confirmando); o outro para sozinho."""
        by = self.other()
        since = float(self.db.settings().get("tickets_since") or 0)
        if not by or float(self.data.get("since") or 0) <= since:
            return False
        self.db.set_settings({"tickets_refresh": False})
        self.error = ""
        log.info("chamados: outro computador passou a atualizar")
        self._say("🎫 Este computador parou de atualizar os chamados",
                  f"{by} passou a fazer isso. Seus chamados continuam chegando.")  # fmt: skip
        return True

    def _fail(self, code: str, exc: BaseException | None = None) -> bool:
        text = str(exc) if isinstance(exc, TicketError) else errors.tag(code)
        if text != self.error:  # a mesma falha a cada volta não enche a lista de erros
            self.error = text
            errors.record(code, exc=exc)
        return False

    def _age(self) -> float | None:
        """Segundos desde a última atualização da planilha."""
        try:
            return (datetime.now() - datetime.fromisoformat(self.data["at"])).total_seconds()
        except (KeyError, TypeError, ValueError):
            return None

    def _due(self, force: bool) -> bool:
        """Está na hora? Outro computador que já atualizou há pouco vale: não faz duas vezes."""
        if force:
            return True
        if datetime.now().timestamp() < self._next:
            return False
        age = self._age()
        return age is None or age >= EVERY_S - 5 or age < -300  # relógio de outro PC adiantado

    def _refresh(self, where: str) -> bool:
        try:
            try:
                sheet = find_sheet(where)
            except OSError as exc:
                raise TicketError("TRK-801") from exc
            if not sheet:
                raise TicketError("TRK-801")
            data = pack(self.reader(sheet))
            data["uid"], data["since"] = self._uid(), self.db.settings().get("tickets_since") or 0
            data["req"] = self._asked
            try:
                _write_atomic(base_dir(where) / OUT, data)
            except OSError as exc:
                raise TicketError("TRK-805") from exc
        except TicketError as exc:
            # um tropeço (rede, Excel ocupado) passa logo; só a falha que se repete espera mais
            self._fails += 1
            wait = EVERY_S if exc.code == "TRK-805" or self._fails < 2 else EVERY_FAIL_S
            self._next = datetime.now().timestamp() + wait
            with contextlib.suppress(OSError):
                _write_atomic(base_dir(where) / FAIL, {"code": exc.code, "by": socket.gethostname(),
                                                       "ts": datetime.now().timestamp()})  # fmt: skip
            log.warning("chamados: %s", exc, exc_info=True)
            return self._fail(exc.code, exc)
        self._next, self._fails, self.error = 0.0, 0, ""
        log.info("chamados: planilha atualizada, %d abertos", len(data["tickets"]))
        return True

    def _read(self, where: str) -> bool:
        try:
            f = base_dir(where) / OUT
            data = json.loads(_text(f))
            if not isinstance(data, dict) or not isinstance(data.get("tickets"), list):
                raise ValueError("formato")
            # o servidor pode estar em outro fuso: a hora é refeita no relógio deste computador
            # (arquivo da 0.7.19 não tem `ts`: vale a data do arquivo)
            ts = data.get("ts") or f.stat().st_mtime
            data["at"] = datetime.fromtimestamp(float(ts)).isoformat(timespec="seconds")
        except (OSError, ValueError, TypeError, OverflowError):
            return False  # rede fora ou ainda ninguém atualizou: fica a última leitura boa
        if float(ts) != self._ts:
            # quanto tempo faz que o arquivo não muda, contado aqui (a hora dos outros pode estar errada)
            old = 0.0 if self._ts else min(3600.0, max(0.0, time.time() - float(ts)))
            self._ts, self._quiet = float(ts), time.monotonic() - old
        self.data = data
        self.failure = self._failed(where, float(ts))
        return True

    # -------------------------------------------------- endereço da lista
    def _read_list(self, where: str) -> None:
        try:
            now = pasted(json.loads(_text(base_dir(where) / LIST))["url"])
        except FileNotFoundError:
            now = ""
        except (OSError, ValueError, TypeError, KeyError):
            return  # rede fora: fica o que já sabia
        if now != self.typed:
            self.typed = now
            self._new_list()

    def _new_list(self) -> None:
        self.link_error, self._link_fails, self._link_next, self._stamp = "", 0, 0.0, ""
        self.writer.forget()

    def base(self) -> str:
        """Endereço do chamado, sem o número: o colado vale mais que o da planilha."""
        return self.typed or str(self.data.get("link") or "")

    def titles(self) -> dict[int, str]:
        """{chamado: título} dos abertos, para conferir se o endereço colado é o da lista certa."""
        if not self.typed or self.typed == self.data.get("link"):
            return {}
        return {t["id"]: t["title"] for t in self.data.get("tickets") or [] if t.get("title")}

    def set_list(self, text: str) -> None:
        """Cola (ou apaga, com "") o endereço da lista para a área toda."""
        where = str(self.db.settings().get("tickets_path") or "")
        if not where:
            raise Invalid("Informe primeiro a pasta dos chamados.")
        url = pasted(text) if str(text or "").strip() else ""
        if not url and str(text or "").strip():
            raise Invalid("Esse link não mostra qual é a lista. Abra a lista no navegador e copie o endereço "
                          "da barra de cima (ele tem /Lists/ no meio); o link de Compartilhar não serve.")  # fmt: skip
        try:
            _write_atomic(base_dir(where) / LIST, {"url": url, "by": socket.gethostname()})
        except OSError as exc:
            raise Invalid(errors.tag("TRK-805", "não deu para gravar o endereço na pasta")) from exc
        self.typed = url
        self._new_list()

    @staticmethod
    def _failed(where: str, ts: float) -> dict:
        """A falha de quem atualiza, se aconteceu depois da última atualização boa."""
        try:
            f = json.loads((base_dir(where) / FAIL).read_text(encoding="utf-8"))
            if float(f["ts"]) > ts and f["code"] in errors.CODES:
                return {"by": str(f.get("by") or ""), "code": f["code"], "ts": float(f["ts"])}
        except (OSError, ValueError, TypeError, KeyError):
            pass
        return {}

    def _problem(self) -> str:
        """O que impede a atualização, para qualquer computador mostrar."""
        if self.live():
            return ""
        if self.db.settings().get("tickets_refresh"):
            return self.error
        f = self.failure
        return errors.tag(f["code"], f"{f['by']}: {errors.CODES[f['code']][0]}") if f else ""

    def _stale(self) -> None:
        age = self._age()
        old = age is not None and age > STALE_MIN * 60
        if old and not self._told_stale:
            at = datetime.fromisoformat(self.data["at"])
            why = ("A lista pediu a sua conta de novo: Configurações › Chamados › Entrar na lista."
                   if "TRK-807" in self.link_error else "Alguém conectado à lista precisa estar com o Track aberto.")  # fmt: skip
            self._say("⚠️ Os chamados pararam de atualizar",
                      f"Última atualização em {at:%d/%m às %H:%M}. {why}")  # fmt: skip
        self._told_stale = old

    # -------------------------------------------------- quadro
    def _say(self, title: str, body: str, kind: str = "ticket", task_id: int | None = None) -> None:
        if self.notify:
            self.notify(title, body, task_id=task_id, kind=kind)

    def _apply(self, name: str) -> None:
        if not name:
            return
        me = plain(name)
        known = {r["id"]: r for r in self.db.all("SELECT * FROM tickets")}
        new = []
        listed = {}
        for t in self.data["tickets"]:
            if not isinstance(t, dict) or not isinstance(t.get("id"), int):
                continue
            listed[t["id"]] = t
            if me not in [plain(p) for p in owners(t.get("owner"))]:
                continue
            row = known.get(t["id"])
            if row is None:
                new.append(t)
            elif not self.ahead(row) or row["state"] == "open":
                self._changed(row, t)
        closed = set(self.data.get("closed") or [])
        left = []  # agora são de outra pessoa: saem deste Quadro
        for tid, row in known.items():
            # "moved" com tarefa aberta = trocou de dono antes da 0.8.16, ou estava sem ninguém: sai agora também
            if row["state"] == "moved" and tid in listed and self._passed(row, listed[tid], me):
                left.append((tid, row))
            if row["state"] != "open" or (self.ahead(row) and not row["sent"]):
                continue
            if tid in closed:
                self._save(tid, state="closed")
                task = self._live(row)
                if task:
                    self._say("🎫 Chamado concluído no List", f"{task['title']}\nConcluir aqui também?",
                              "ticket_done", task["id"])  # fmt: skip
            elif tid in listed and me not in [plain(p) for p in owners(listed[tid].get("owner"))]:
                if self._passed(row, listed[tid], me):
                    left.append((tid, row))
                    continue
                self._save(tid, state="moved")
                task = self._live(row)
                if task and plain(row["owner"]) == me:  # trocar o próprio nome aqui não avisa
                    self._say("🎫 Chamado sem responsável",
                              f"{task['title']}\nTiraram o seu nome na lista. Fica aqui até alguém assumir.",
                              task_id=task["id"])  # fmt: skip
        self._leave(left, listed)
        self._gone(known, listed, closed)
        twins = self._twins()
        if twins:
            new = [t for t in new if not self._adopt(t, name, twins.get(t["id"]))]
            self._merge(twins)
        made = [self._create(t, name) for t in new]
        if 0 < len(made) <= ONE_BY_ONE:
            for task, t in zip(made, new, strict=True):
                self._say("🎫 Chamado novo para você",
                          task["title"] + (f"\nDe {t['asker']}" if t.get("asker") else ""), task_id=task["id"])  # fmt: skip
        elif made:
            self._say(f"🎫 {len(made)} chamados no seu Quadro",
                      "\n".join(t["title"] for t in made[:5]))  # fmt: skip

    def _twins(self) -> dict[int, dict]:
        """Tarefas abertas que um colega passou pelo Track e são de um chamado ("#12 · …"), sem ligação com ele."""
        out: dict[int, dict] = {}
        for t in self.db.all(
            "SELECT * FROM tasks WHERE removed_at IS NULL AND completed_at IS NULL AND title LIKE '#%' "
            "AND id IN (SELECT task_id FROM team_requests WHERE dir = 'in' AND status = 'accepted') "
            "AND id NOT IN (SELECT task_id FROM tickets WHERE task_id IS NOT NULL) ORDER BY id"
        ):
            m = re.match(r"#(\d+) · ", t["title"])
            if m:
                out.setdefault(int(m[1]), t)
        return out

    def _adopt(self, t: dict, name: str, twin: dict | None) -> bool:
        """O chamado chegou e o colega já tinha passado a demanda: liga o cartão que existe, sem criar outro."""
        if not twin:
            return False
        f = task_fields(t)
        self._link(twin, f["notes"], f["priority"])
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO tickets (id, task_id, title, notes, priority, owner, state) "
                "VALUES (?, ?, ?, ?, ?, ?, 'open')",
                (t["id"], twin["id"], f["title"], f["notes"], f["priority"], name),
            )
        return True

    def _link(self, twin: dict, asked: str, priority: int, **more) -> None:
        """Leva para o cartão do colega o que é do chamado (o prazo e as anotações dele ficam)."""
        text = more.pop("notes", twin["notes"] or "")
        if asked and asked not in text:
            text = _swap_notes(text, "", asked)
        self.store.update_task(
            twin["id"], {"notes": text, "priority": max(twin["priority"], priority), **more}
        )

    def _merge(self, twins: dict[int, dict]) -> None:
        """O mesmo chamado em dois cartões (veio pela lista e por um colega): fica o do colega, que tem o
        prazo e a resposta para quem pediu, com o que a pessoa fez no outro. O outro vai para Removidas."""
        for row in self.db.all("SELECT * FROM tickets WHERE state = 'open' AND sent = ''"):
            twin = twins.get(row["id"])
            if not twin:
                continue
            old = self.db.one("SELECT id, completed_at, removed_at FROM tasks WHERE id = ?", (row["task_id"],))  # fmt: skip
            if old and (old["completed_at"] or self.db.one(
                    "SELECT id FROM team_requests WHERE dir = 'in' AND task_id = ?", (old["id"],))):  # fmt: skip
                continue
            if not old or old["removed_at"]:  # a pessoa já tinha tirado o repetido
                self._link(twin, row["notes"], row["priority"])
                self._save(row["id"], task_id=twin["id"])
                continue
            a, b = self.store.task(old["id"]), self.store.task(twin["id"])
            more: dict = {}
            if a["due_date"] and not b["due_date"]:
                more |= {"due_date": a["due_date"], "due_time": a["due_time"]}
            if a["plan_date"] and not b["plan_date"]:
                more["plan_date"] = a["plan_date"]
            if a["status"] != "todo" and b["status"] == "todo":
                more |= {"status": a["status"], "waiting_for": a["waiting_for"]}
            have = {i["text"] for i in b["checklist"]}
            extra = [i for i in a["checklist"] if i["text"] not in have]
            if extra:
                more["checklist"] = [*b["checklist"], *extra]
            tags = [g["name"] for g in b["tags"]]
            if any(g["name"] not in tags for g in a["tags"]):
                more["tags"] = list(dict.fromkeys([*tags, *(g["name"] for g in a["tags"])]))
            wrote = _swap_notes(a["notes"] or "", row["notes"], "")  # o que a pessoa escreveu
            if wrote and wrote not in (b["notes"] or ""):
                more["notes"] = _swap_notes(b["notes"] or "", "", wrote)
            self._link(twin, row["notes"], row["priority"], **more)
            ids = {f["id"] for f in b["files"]}
            files = [*b["files"], *(f for f in a["files"] if f["id"] not in ids)]
            with self.db.tx() as c:
                c.execute("UPDATE time_log SET task_id = ? WHERE task_id = ?", (b["id"], a["id"]))
                if len(files) > len(ids):
                    c.execute("UPDATE tasks SET files = ? WHERE id = ?",
                              (json.dumps(files, ensure_ascii=False), b["id"]))  # fmt: skip
            self._save(row["id"], task_id=b["id"])
            self.store.remove_task(a["id"])
            self._say("🎫 Chamado repetido, agora num cartão só",
                      f"{b['title']}\nVeio pela lista e por um colega. O prazo e as anotações ficaram.",
                      task_id=b["id"])  # fmt: skip

    def _passed(self, row: dict, t: dict, me: str) -> bool:
        """O chamado era meu e agora é de outra pessoa, com a tarefa ainda aberta aqui."""
        who = [plain(p) for p in owners(t.get("owner"))]
        return bool(who) and me not in who and plain(row["owner"]) == me and bool(self._live(row))

    def _leave(self, left: list, listed: dict) -> None:
        """Mudou de responsável na lista: sai do Quadro para Removidas ("gone": se voltar para mim, volta)."""
        said = []
        for tid, row in left:
            task = self._live(row)
            self._save(tid, state="gone")
            self.store.remove_task(task["id"])
            said.append(f"{task['title']}\nAgora com {listed[tid]['owner']}.")
        if len(said) == 1:
            self._say("🎫 Chamado mudou de responsável",
                      f"{said[0]} Saiu do seu Quadro e está em Configurações › Removidas.")  # fmt: skip
        elif said:
            self._say(f"🎫 {len(said)} chamados mudaram de responsável",
                      "\n".join([*[s.split("\n")[0] for s in said[:4]], "Saíram do seu Quadro. Estão em Configurações › Removidas."]))  # fmt: skip

    def _gone(self, known: dict, listed: dict, closed: set) -> None:
        """Excluído na lista: sai do Quadro para Removidas (dá para restaurar).

        Só depois de faltar em duas atualizações da planilha: uma leitura incompleta não tira nada.
        """
        if not listed and not closed:  # planilha vazia não prova que excluíram
            return
        at = str(self.data.get("at") or "")
        rows = {i: r for i, r in known.items() if r["state"] in ("open", "moved")}
        self._missing = {i: self._missing.get(i, at) for i in rows if i not in listed and i not in closed}  # fmt: skip
        sure = [i for i, first in self._missing.items() if first != at]
        live = {i: self._live(r) for i, r in rows.items()}
        out = [i for i in sure if live[i]]
        if len(out) > GONE_MAX and len(out) * 2 > sum(1 for t in live.values() if t):
            if not set(out) <= self._told_gone:
                self._told_gone |= set(out)
                self._say("⚠️ Muitos chamados sumiram da lista",
                          f"{len(out)} de uma vez. Deixei no Quadro: confira se eles ainda estão na lista.")  # fmt: skip
            return
        for i in sure:
            # "gone" = fui eu que tirei (se voltar à lista, volta ao Quadro); "lost" = não estava aberto
            self._save(i, state="gone" if live[i] else "lost")
            if live[i]:
                self.store.remove_task(live[i]["id"])
        titles = [live[i]["title"] for i in out]
        if len(titles) == 1:
            self._say("🎫 Chamado excluído da lista",
                      f"{titles[0]}\nSaiu do Quadro. Está em Configurações › Removidas.")  # fmt: skip
        elif titles:
            self._say(f"🎫 {len(titles)} chamados excluídos da lista",
                      "\n".join([*titles[:4], "Saíram do Quadro. Estão em Configurações › Removidas."]))  # fmt: skip

    def ahead(self, row: dict) -> bool:
        """Mexi na lista depois desta leitura da planilha: ela ainda mostra o Status antigo."""
        ts, now = float(row["sent_ts"] or 0), datetime.now().timestamp()
        return bool(ts) and now - ts < 3600 and ts > float(self.data.get("ts") or 0)

    def _live(self, row: dict) -> dict | None:
        """A tarefa do chamado, se ainda está aberta no Quadro."""
        return self.db.one(
            "SELECT * FROM tasks WHERE id = ? AND removed_at IS NULL AND completed_at IS NULL",
            (row["task_id"],),
        )

    def _save(self, tid: int, **values) -> None:
        sets = ", ".join(f"{k} = ?" for k in values)
        with self.db.tx() as c:
            c.execute(f"UPDATE tickets SET {sets} WHERE id = ?", (*values.values(), tid))

    def _create(self, t: dict, name: str) -> dict:
        f = task_fields(t)
        task = self.store.create_task({**f, "agenda": "me"})
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO tickets (id, task_id, title, notes, priority, owner, state) "
                "VALUES (?, ?, ?, ?, ?, ?, 'open')",
                (t["id"], task["id"], f["title"], f["notes"], f["priority"], name),
            )
        return task

    def _changed(self, row: dict, t: dict) -> None:
        """Mudou na lista: leva só o que mudou. O que a pessoa escreveu ou moveu fica."""
        f = task_fields(t)
        diff = {k: v for k, v in f.items() if v != row[k]}
        back = row["state"] != "open"
        if not diff and not back:
            return
        if row["state"] == "gone" and self.db.one(
            "SELECT id FROM tasks WHERE id = ? AND removed_at IS NOT NULL", (row["task_id"],)
        ):
            self.store.restore_task(row["task_id"])
        task = self._live(row)
        if task and diff:
            patch = dict(diff)
            if "notes" in patch:
                patch["notes"] = _swap_notes(task["notes"] or "", row["notes"], f["notes"])
            self.store.update_task(task["id"], patch)
        self._save(t["id"], state="open", **f)
        if back and (row["state"] == "closed" or (row["state"] == "gone" and task)):
            what = "reaberto no List" if row["state"] == "closed" else "voltou para você"
            self._say(f"🎫 Chamado {what}", f["title"],
                      task_id=task["id"] if task else None)  # fmt: skip

    # -------------------------------------------------- tela
    def status(self) -> dict:
        st = self.db.settings()
        age = self._age()
        return {
            "enabled": bool(st.get("tickets_enabled")),
            "path": st.get("tickets_path") or "",
            "name": st.get("tickets_name") or "",
            "refresh": bool(st.get("tickets_refresh")),
            "other": self.other(),
            "error": self._problem(),
            "failed_at": self.failure.get("ts") or 0,
            "busy": self.busy,
            "at": self.data.get("at") or "",
            "by": self.data.get("by") or "",
            "stale": age is not None and age > STALE_MIN * 60,
            "open": len(self.data.get("tickets") or []),
            "people": self.data.get("people") or [],
            "mine": self.db.scalar("SELECT COUNT(*) FROM tickets WHERE state = 'open'") or 0,
            "write": self.writer.status(),
            "conn": self.connection(),
            "src": self.data.get("src") or "excel",
            "list": self.typed.removesuffix("/DispForm.aspx?ID="),
        }

    def configure(self, data: dict) -> dict:
        out = {k: bool(data[k]) for k in ("tickets_enabled", "tickets_refresh") if k in data}
        if "tickets_path" in data:
            path = str(data["tickets_path"] or "").strip().strip('"').strip()
            if path and not base_dir(path).is_dir():
                raise Invalid("Não achei essa pasta. Confira o caminho e se a rede está ligada.")
            out["tickets_path"] = path
        if "tickets_name" in data:
            out["tickets_name"] = str(data["tickets_name"] or "").strip()[:120]
        if "list" in data:
            self.set_list(str(data["list"] or ""))
        before = self.db.settings()
        if "tickets_write" in data:
            out["tickets_write"] = bool(data["tickets_write"])
            if out["tickets_write"] and not before.get("tickets_write"):
                out["tickets_write_since"] = now_iso()
        taken = None
        if out.get("tickets_refresh") and not before.get("tickets_refresh"):
            where = str(out.get("tickets_path", before.get("tickets_path")) or "")
            if where:
                self._read(where)
            by = self.other()
            if (
                by and self.data.get("src") != "list" and not data.get("force")
            ):  # já tem quem atualize: só passa para cá confirmando
                out.pop("tickets_refresh")
                taken = {"by": by, "active": (self._age() or 0) < ACTIVE_S}
            else:
                out["tickets_since"] = max(
                    datetime.now().timestamp(), float(self.data.get("since") or 0) + 1
                )
        self.db.set_settings(out)
        if out.get("tickets_path", before["tickets_path"]) != before["tickets_path"]:
            self.data, self.typed, self._ts = {}, "", 0.0
            self._new_list()
        self.error, self._next = "", 0.0
        st = self.now(force=bool(out.get("tickets_refresh")))
        return {**st, "taken": taken} if taken else st

    def now(self, force: bool = True) -> dict:
        self.round(force=force)
        return self.status()

    def tab(self) -> str:
        """Nome da aba: o da pasta da planilha ("" = sem aba)."""
        st = self.db.settings()
        if not st.get("tickets_enabled") or not st.get("tickets_path"):
            return ""
        return base_dir(str(st["tickets_path"])).name[:18] or "Chamados"

    def board(self) -> dict:
        """Todos os chamados, para a página."""
        st = self.status()
        me = plain(st["name"])
        tasks = {r["id"]: r["task_id"] for r in self.db.all(
            "SELECT k.id, k.task_id FROM tickets k JOIN tasks t ON t.id = k.task_id WHERE t.removed_at IS NULL")}  # fmt: skip

        # já encerrei na lista e a planilha ainda não mostrou
        sent = {r["id"] for r in self.db.all("SELECT * FROM tickets WHERE sent = 'closed'") if self.ahead(r)}  # fmt: skip

        def view(rows) -> list[dict]:
            return [
                {**r, "mine": bool(me) and me in [plain(p) for p in owners(r.get("owner"))],
                 "task_id": tasks.get(r["id"]), "sent": r["id"] in sent}
                for r in sorted(rows or [], key=lambda r: -r["id"])
            ]  # fmt: skip

        return {"at": st["at"], "stale": st["stale"], "by": st["by"], "error": st["error"],
                "late": bool(st["at"]) and (self._age() or 0) > LATE_MIN * 60, "link": bool(self.base()),
                "write": self.writer.status(), "tickets": view(self.data.get("tickets")), "done": view(self.data.get("done"))}  # fmt: skip

    def by_task(self) -> dict:
        """{id da tarefa: {id do chamado, se dá para abrir}} para a marca no cartão."""
        link = bool(self.base())
        return {r["task_id"]: {"id": r["id"], "link": link}
                for r in self.db.all("SELECT id, task_id FROM tickets")}  # fmt: skip

    def link(self, tid: int) -> str:
        base = self.base()
        return f"{base}{int(tid)}" if base.startswith("https://") else ""
