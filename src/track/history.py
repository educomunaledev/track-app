r"""Histórico semanal: guarda fora do programa tudo o que foi concluído, organizado por semana.

Toda semana fechada (domingo a sábado) vira um Excel em `<pasta>\AAAA\Semana AAAA-MM-DD a
AAAA-MM-DD.xlsx`, e `<pasta>\Track - tudo o que fiz.xlsx` é refeito com todas as concluídas (aba
"Por semana"). Padrão: Documentos\Track - histórico (pode ser o OneDrive). Roda na rotina diária
(`reminders.daily`) e pelo botão "Salvar agora" em Configurações › Exportar.

Na primeira vez salva todas as semanas que já têm concluídas. Depois, só as que fecharam desde
a última (`history_last_week`). Arquivo aberto no Excel não é sobrescrito: fica o erro na tela.
"""

from __future__ import annotations

import logging
import os
import threading
from datetime import date, timedelta
from pathlib import Path

from . import errors, office, paths
from .db import now_iso
from .store import Store

log = logging.getLogger("track.history")
_lock = threading.Lock()
FULL_NAME = "Track - tudo o que fiz.xlsx"


def folder(settings: dict) -> Path:
    chosen = str(settings.get("history_dir") or "").strip().strip('"')
    return Path(chosen) if chosen else paths.history_default_dir()


def week_file(base: Path, start: date) -> Path:
    end = start + timedelta(days=6)
    return base / str(start.year) / f"Semana {start.isoformat()} a {end.isoformat()}.xlsx"


def _rep(tasks: list[dict], label: str) -> dict:
    on_time = sum(1 for t in tasks if t.get("due_date") and t["completed_at"][:10] <= t["due_date"])
    return {
        "generated_at": now_iso(),
        "period_label": label,
        "groups": [{"key": "done", "name": "Concluído", "emoji": "✅", "tasks": tasks}],
        "stats": {
            "done": len(tasks),
            "on_time": on_time,
            "xp": sum(int(t.get("xp") or 0) for t in tasks),
        },
    }


def _write(path: Path, rep: dict, title: str) -> None:
    """Grava num arquivo temporário e troca: nunca deixa um Excel pela metade."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.stem + ".tmp.xlsx")
    office.write_xlsx(tmp, rep, title)
    try:
        os.replace(tmp, path)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise


def run(store: Store, today: date | None = None, force: bool = False) -> dict:
    """Salva as semanas fechadas que faltam. `force` (botão): roda mesmo desligado, refaz o
    arquivo completo e recria arquivos de semana apagados."""
    db = store.db
    today = today or date.today()
    with _lock:
        st = db.settings()
        if not st.get("history_enabled") and not force:
            return status(db)
        this_week = office.week_start(today)
        closed = this_week - timedelta(days=7)  # última semana fechada (domingo)
        last = st.get("history_last_week") or ""
        if not force and last >= closed.isoformat():
            return status(db)
        base = folder(st)
        done = store.done_tasks()
        weeks = [(w, ts) for w, ts in office.by_week(done) if w < this_week]
        saved, error = 0, ""
        try:
            for w, ts in weeks:
                path = week_file(base, w)
                if (not last or w.isoformat() > last) or (force and not path.exists()):
                    ts = sorted(ts, key=lambda t: t["completed_at"])
                    label = f"semana de {office.week_label(w)}"
                    _write(path, _rep(ts, label), f"Track · semana de {office.week_label(w)}")
                    saved += 1
            if done:
                first = min(t["completed_at"] for t in done)
                label = f"tudo o que foi concluído desde {office.br_date(first[:10])}"
                _write(base / FULL_NAME, _rep(done, label), "Track · tudo o que fiz")
        except PermissionError as exc:
            name = Path(exc.filename or "").name or "o arquivo"
            error = errors.tag(
                "TRK-604", f"Não deu para gravar {name}: feche o Excel e tente de novo"
            )
            errors.record("TRK-604", exc=exc)
        except OSError as exc:
            error = errors.tag("TRK-605", f"Pasta inacessível, {base}: {exc.strerror or exc}")
            errors.record("TRK-605", exc=exc)
        changes = {"history_last_run": now_iso(), "history_error": error}
        if not error:
            changes["history_last_week"] = max(closed.isoformat(), last)
        db.set_settings(changes)
        if error:
            log.warning("histórico semanal: %s", error)
        elif saved:
            log.info("histórico semanal: %s semana(s) salvas em %s", saved, base)
        out = status(db)
        out["saved"] = saved
        return out


def status(db) -> dict:
    st = db.settings()
    base = folder(st)
    last = st.get("history_last_week") or ""
    try:
        files = sum(1 for _ in base.glob("*/Semana *.xlsx")) if base.is_dir() else 0
    except OSError:
        files = 0
    return {
        "enabled": bool(st.get("history_enabled")),
        "dir": str(base),
        "custom": bool(str(st.get("history_dir") or "").strip()),
        "default_dir": str(paths.history_default_dir()),
        "exists": base.is_dir(),
        "files": files,
        "full": (base / FULL_NAME).exists(),
        "last_week": office.week_label(date.fromisoformat(last)) if last else "",
        "last_run": st.get("history_last_run") or "",
        "error": st.get("history_error") or "",
    }
