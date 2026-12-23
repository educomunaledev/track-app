"""Reuniões do Outlook clássico (só leitura) para o Calendário.

Lê a agenda padrão do Outlook que já está aberto no PC (COM, `GetActiveObject`): não pede login,
não abre o Outlook sozinho e nunca grava nada nele. O resultado fica num cache
(`outlook.json` na pasta do usuário) para o Calendário abrir rápido e funcionar com o Outlook
fechado; a leitura roda em segundo plano quando o cache passa de STALE_MIN minutos.

Campos lidos: assunto, início, fim, dia inteiro, local, se é recorrente, situação (cancelada,
recusada, livre/ocupado). De propósito NÃO lê corpo, organizador nem participantes (o Outlook
pode mostrar o aviso de "um programa está tentando acessar endereços de e-mail").

Desenvolvimento/testes: `TRACK_OUTLOOK_FAKE=arquivo.json` (lista de reuniões no formato de
saída) troca o Outlook pelo arquivo.
"""

from __future__ import annotations

import ctypes
import json
import logging
import os
import threading
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from . import errors, paths

log = logging.getLogger("track.outlook")

STALE_MIN = 10  # minutos até ler de novo
BEFORE, AFTER = 45, 120  # janela lida em volta de hoje (dias)
MAX_ITEMS = 3000  # trava de segurança (recorrentes sem fim)


class OutlookError(Exception):
    def __init__(self, status: str, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


# ------------------------------------------------------------ datas no formato do Windows
class _SYSTEMTIME(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ushort) for n in
                ("wYear", "wMonth", "wDayOfWeek", "wDay", "wHour", "wMinute", "wSecond", "wMs")]  # fmt: skip


def win_datetime_text(dt: datetime) -> str:
    """Data e hora no formato curto do Windows do usuário (o `Restrict` do Outlook exige isso)."""
    st = _SYSTEMTIME(dt.year, dt.month, 0, dt.day, dt.hour, dt.minute, 0, 0)
    k32 = ctypes.windll.kernel32
    buf = ctypes.create_unicode_buffer(80)
    k32.GetDateFormatEx(None, 1, ctypes.byref(st), None, buf, 80, None)  # DATE_SHORTDATE
    d = buf.value
    k32.GetTimeFormatEx(None, 2, ctypes.byref(st), None, buf, 80)  # TIME_NOSECONDS
    return f"{d} {buf.value}"


def _naive(v) -> datetime:
    # o pywin32 devolve a hora local marcada como UTC: usa os números como estão
    return datetime(v.year, v.month, v.day, v.hour, v.minute)


def normalize(raw: dict) -> dict:
    """Uma reunião no formato que vai para a tela."""
    start, end = raw["start"], raw["end"]
    return {
        "id": raw.get("id") or f"{raw['title']}|{start}",
        "title": (raw.get("title") or "(sem assunto)").strip(),
        "start": start,
        "end": end,
        "date": start[:10],
        "time": None if raw.get("all_day") else start[11:16],
        "end_time": None if raw.get("all_day") else end[11:16],
        "all_day": bool(raw.get("all_day")),
        "location": (raw.get("location") or "").strip(),
        "recurring": bool(raw.get("recurring")),
        "busy": int(raw.get("busy", 2)),
        "tentative": int(raw.get("busy", 2)) == 1,
    }


LAST_INFO: dict = {}  # diagnóstico da última leitura (vai para a tela de Configurações)


def _local(it, name: str) -> datetime:
    """Horário local sem fuso. Usa o campo UTC (StartUTC/EndUTC) e converte, porque o pywin32
    marca o Start como UTC mesmo sendo hora local, e isso varia entre versões."""
    try:
        v = getattr(it, name + "UTC")
        if v.tzinfo is not None:
            v = v.astimezone()  # UTC -> hora deste PC
        else:
            v = v.replace(tzinfo=UTC).astimezone()
        return datetime(v.year, v.month, v.day, v.hour, v.minute)
    except Exception:
        return _naive(getattr(it, name))


def _collect(items, s_dt: datetime, e_dt: datetime, cap: int) -> tuple[list[dict], dict]:
    out: list[dict] = []
    seen = skipped = 0
    first_error = None
    it = items.GetFirst()
    while it is not None and seen < cap:
        seen += 1
        try:
            if getattr(it, "Class", 26) == 26:  # olAppointment (pula outros tipos)
                st, en = _local(it, "Start"), _local(it, "End")
                if st >= e_dt:
                    break  # ordenado por início: o resto é depois da janela
                canceled = it.MeetingStatus in (5, 7)  # olMeetingCanceled / ReceivedAndCanceled
                declined = it.ResponseStatus == 4  # olResponseDeclined
                if en > s_dt and not canceled and not declined:
                    out.append(
                        normalize(
                            {
                                "id": f"{it.EntryID}|{st.isoformat()}",
                                "title": it.Subject,
                                "start": st.isoformat(timespec="minutes"),
                                "end": en.isoformat(timespec="minutes"),
                                "all_day": bool(it.AllDayEvent),
                                "location": it.Location,
                                "recurring": bool(it.IsRecurring),
                                "busy": it.BusyStatus,
                            }
                        )
                    )
        except Exception as exc:
            skipped += 1
            if first_error is None:
                first_error = f"{type(exc).__name__}: {exc}"[:200]
                log.warning("item do Outlook ignorado", exc_info=True)
        it = items.GetNext()
    return out, {"seen": seen, "skipped": skipped, "error": first_error}


def read_com(start: date, end: date) -> list[dict]:
    """Lê do Outlook aberto. Levanta OutlookError com status: missing | closed | error."""
    try:
        import pythoncom
        import win32com.client
        import win32timezone  # noqa: F401  o pywin32 importa por dentro ao converter datas
    except ImportError as exc:  # pragma: no cover - só sem pywin32
        raise OutlookError(
            "missing", errors.tag("TRK-501", "Leitura do Outlook indisponível nesta versão")
        ) from exc
    pythoncom.CoInitialize()
    try:
        try:
            app = win32com.client.GetActiveObject("Outlook.Application")
        except Exception as exc:
            raise OutlookError(
                "closed", errors.tag("TRK-502", "Abra o Outlook para o Track ler as reuniões")
            ) from exc
        folder = app.GetNamespace("MAPI").GetDefaultFolder(9)  # olFolderCalendar
        s_dt, e_dt = (
            datetime.combine(start, datetime.min.time()),
            datetime.combine(end + timedelta(days=1), datetime.min.time()),
        )

        def fresh():
            items = folder.Items
            items.Sort("[Start]")  # Sort antes de IncludeRecurrences (exigência do Outlook)
            items.IncludeRecurrences = True
            return items

        flt = f"[Start] < '{win_datetime_text(e_dt)}' AND [End] > '{win_datetime_text(s_dt)}'"
        try:
            out, info = _collect(fresh().Restrict(flt), s_dt, e_dt, MAX_ITEMS)
        except Exception as exc:
            log.warning("Restrict recusou o filtro %r (%s)", flt, exc)
            out, info = [], {"seen": 0, "skipped": 0, "error": "filtro recusado"}
        log.info("Outlook (filtro %r): %s, %d na janela", flt, info, len(out))
        if not out:
            # o filtro de data pode não bater com o formato do Windows: confere tudo aqui
            out, info2 = _collect(fresh(), s_dt, e_dt, MAX_ITEMS * 10)
            log.info("Outlook (sem filtro): %s, %d na janela", info2, len(out))
            info = {**info2, "fallback": True}
        LAST_INFO.clear()
        LAST_INFO.update({**info, "filter": flt, "total": folder.Items.Count})
        return out
    except OutlookError:
        raise
    except Exception as exc:
        log.warning("falha ao ler o Outlook", exc_info=True)
        errors.record("TRK-503", exc=exc)
        raise OutlookError("error", errors.tag("TRK-503")) from exc
    finally:
        pythoncom.CoUninitialize()


def read_fake(file: str, start: date, end: date) -> list[dict]:
    rows = json.loads(Path(file).read_text(encoding="utf-8"))
    s, e = start.isoformat(), (end + timedelta(days=1)).isoformat()
    return [normalize(r) for r in rows if r["start"] < e and r["end"] > s]


class OutlookSync:
    """Cache + leitura em segundo plano. Uma leitura por vez."""

    def __init__(self, cache_file: Path | None = None, reader=None) -> None:
        self.file = cache_file or paths.user_dir() / "outlook.json"
        self._reader = reader
        self._lock = threading.Lock()
        self._busy = False
        self._queued = False
        self.cache = self._load()

    def _load(self) -> dict:
        try:
            return json.loads(self.file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {
                "status": "never",
                "message": "",
                "synced_at": None,
                "range": None,
                "events": [],
            }

    def _save(self) -> None:
        try:
            self.file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.file.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.cache, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.file)
        except OSError:
            log.warning("não deu para salvar o cache do Outlook", exc_info=True)

    def _read(self, start: date, end: date) -> list[dict]:
        if self._reader:
            return self._reader(start, end)
        fake = os.environ.get("TRACK_OUTLOOK_FAKE")
        if fake:
            return read_fake(fake, start, end)
        return read_com(start, end)

    @staticmethod
    def window(start: date | None = None, end: date | None = None) -> tuple[date, date]:
        today = date.today()
        s, e = today - timedelta(days=BEFORE), today + timedelta(days=AFTER)
        if start and start < s:
            s = start
        if end and end > e:
            e = end
        if (e - s).days > 400:  # nunca mais de ~1 ano por leitura
            s = (start or today) - timedelta(days=7)
            e = s + timedelta(days=400)
        return s, e

    def sync(self, start: date | None = None, end: date | None = None) -> dict:
        """Lê agora (bloqueia). Mantém as reuniões antigas se a leitura falhar."""
        with self._lock:
            if self._busy:
                return self.status()
            self._busy = True
        s, e = self.window(start, end)
        try:
            events = self._read(s, e)
            self.cache = {
                "status": "ok",
                "message": "",
                "synced_at": datetime.now().isoformat(timespec="seconds"),
                "range": [s.isoformat(), e.isoformat()],
                "events": sorted(events, key=lambda x: x["start"]),
                "diag": dict(LAST_INFO),
            }
            log.info("Outlook: %d reuniões entre %s e %s", len(events), s, e)
        except Exception as exc:
            if not isinstance(exc, OutlookError):
                log.warning("falha inesperada ao ler o Outlook", exc_info=True)
                errors.record("TRK-503", exc=exc)
                exc = OutlookError("error", errors.tag("TRK-503"))
            self.cache = {**self.cache, "status": exc.status, "message": exc.message,
                          "tried_at": datetime.now().isoformat(timespec="seconds")}  # fmt: skip
        finally:
            with self._lock:
                self._busy = False
        self._save()
        return self.status()

    def stale(self, start: date | None = None, end: date | None = None) -> bool:
        last = self.cache.get("tried_at") or self.cache.get("synced_at")
        if not last:
            return True
        if datetime.now() - datetime.fromisoformat(last) > timedelta(minutes=STALE_MIN):
            return True
        rng = self.cache.get("range")
        if start and end and rng and self.cache.get("status") == "ok":
            return start.isoformat() < rng[0] or end.isoformat() > rng[1]
        return False

    def refresh_soon(self, start: date | None = None, end: date | None = None) -> None:
        """Se o cache está velho, lê em segundo plano (não trava a tela)."""
        if self._busy or self._queued or not self.stale(start, end):
            return
        self._queued = True  # a tela já sabe que vem leitura nova (busy)

        def run():
            try:
                self.sync(start, end)
            finally:
                self._queued = False

        threading.Thread(target=run, daemon=True, name="outlook").start()

    def events(self, start: str, end: str) -> list[dict]:
        e = (date.fromisoformat(end) + timedelta(days=1)).isoformat()
        return [x for x in self.cache.get("events", []) if x["start"] < e and x["end"] > start]

    def status(self) -> dict:
        c = self.cache
        return {
            "status": c.get("status", "never"),
            "message": c.get("message", ""),
            "synced_at": c.get("synced_at"),
            "count": len(c.get("events", [])),
            "busy": self._busy or self._queued,
            "diag": c.get("diag") or {},
            "range": c.get("range"),
            "first": (c.get("events") or [{}])[0].get("start"),
            "last": (c.get("events") or [{}])[-1].get("start"),
            "tried_at": c.get("tried_at"),
        }

    def clear(self) -> None:
        self.cache = {
            "status": "never",
            "message": "",
            "synced_at": None,
            "range": None,
            "events": [],
        }
        try:
            self.file.unlink()
        except OSError:
            pass
