"""API local do Track (só 127.0.0.1) e arquivos da interface."""

from __future__ import annotations

import json
import logging
import os
import re
import secrets
import threading
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import APP_NAME, __version__, autostart, errors, paths, steps, updater
from . import recurrence as rec
from .db import Database
from .files import MAX_MB
from .outlook import OutlookSync
from .reminders import Scheduler
from .store import Invalid, NotFound, Store, now_iso
from .team import TeamSync
from .team import folder as team_folder
from .team import recap as team_recap
from .tickets import TicketSync

log = logging.getLogger(__name__)

TOKEN_HEADER = "X-Track-Token"
TOKEN_COOKIE = "track_token"

# 0.2.0: o Python pega o tipo dos arquivos do registro do Windows. Em alguns Windows (o servidor
# da empresa) .js vem como "text/plain" e o navegador recusa os módulos: a tela ficava parada em
# "Carregando…". Aqui o tipo é fixo, sem depender do registro.
STATIC_TYPES = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


def fix_mimetypes() -> None:
    import mimetypes

    for ext, kind in STATIC_TYPES.items():
        mimetypes.add_type(kind, ext)


ASSET_PREFIX = f"/v/{__version__}"
# de que assunto é o erro, pelo endereço pedido (escolhe o código em errors.classify)
ERROR_AREAS = (("/api/export", "export"), ("/api/notebook/export", "export"), ("/api/history", "export"),
               ("/api/team", "team"), ("/api/update", "update"), ("/api/import", "data"))  # fmt: skip


def _route(request: Request) -> str:
    """O endereço sem os valores (/api/tasks/{id}): nada da pessoa vai no erro."""
    return getattr(request.scope.get("route"), "path", "") or "?"


def create_app(
    db: Database | None = None,
    token: str | None = None,
    scheduler: Scheduler | None = None,
    outlook: OutlookSync | None = None,
) -> FastAPI:
    fix_mimetypes()
    db = db or Database()
    store = Store(db)
    sched = scheduler or Scheduler(store)
    ol = outlook or OutlookSync(db.file.parent / "outlook.json")
    app = FastAPI(title=APP_NAME, version=__version__, docs_url=None, redoc_url=None)
    app.state.db, app.state.store, app.state.scheduler, app.state.token = db, store, sched, token
    app.state.outlook = ol
    team = app.state.team = TeamSync(store, notify=sched.push)
    tickets = app.state.tickets = TicketSync(store, notify=sched.push)
    updater.TEAM_DIR = lambda: team_folder(db)
    app.state.focus_window = None  # a janela preenche (desktop.py)
    app.state.request_quit = None
    app.state.reopen = None  # só no programa instalado (desktop.py)
    app.state.gpu_lost = None
    exported: dict = {}  # último arquivo exportado (para "mostrar na pasta")

    @app.middleware("http")
    async def no_stale_files(request: Request, call_next):
        # a janela (WebView2) guardava .js/.css de versões antigas: a porta é a mesma em toda
        # versão, então ela reaproveitava o Calendário velho. no-cache = sempre confere (ETag).
        resp = await call_next(request)
        if request.url.path.startswith(("/static/", "/v/")):
            resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.middleware("http")
    async def guard(request: Request, call_next):
        # outra página aberta no navegador não pode mexer nas tarefas: exige a chave da instância
        if token and request.url.path.startswith("/api/"):
            got = request.headers.get(TOKEN_HEADER) or request.cookies.get(TOKEN_COOKIE)
            if not got or not secrets.compare_digest(got, token):
                return JSONResponse({"detail": errors.tag("TRK-702")}, status_code=403)
        return await call_next(request)

    @app.exception_handler(NotFound)
    async def not_found(_: Request, exc: NotFound):
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.exception_handler(Invalid)
    async def invalid(_: Request, exc: Invalid):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    # falha de verdade (não é aviso de preenchimento): vai com código para a pessoa mandar (errors.py)
    @app.exception_handler(RequestValidationError)
    async def bad_request(request: Request, exc: RequestValidationError):
        spot = " ".join(str(p) for p in (exc.errors() or [{}])[0].get("loc", ()))
        ev = errors.record("TRK-704", f"{request.method} {_route(request)} · {spot}")
        return JSONResponse({"detail": errors.tag("TRK-704"), "where": ev["where"]}, 422)

    @app.exception_handler(Exception)
    async def broke(request: Request, exc: Exception):
        path = request.url.path
        area = next((a for p, a in ERROR_AREAS if path.startswith(p)), "")
        code = errors.classify(exc, area)
        ev = errors.record(code, f"{errors.where(exc)} · {request.method} {_route(request)}")
        title, _, fix = errors.CODES[code]
        return JSONResponse(
            {"detail": errors.tag(code, f"{title}. {fix}"), "where": ev["where"]}, 500
        )

    @app.get("/api/errors")
    def errors_list():
        return {"codes": errors.listing(), "recent": errors.recent()}

    @app.post("/api/errors")
    def errors_screen(data: dict = Body(default={})):
        return errors.record("TRK-703", str(data.get("where") or "tela"))

    @app.delete("/api/errors")
    def errors_clear():
        errors.clear()
        return {"ok": True}

    @app.post("/api/errors/open")
    def errors_open():
        folder = paths.log_dir()
        if folder.is_dir() and hasattr(os, "startfile"):
            os.startfile(folder)  # noqa: S606 (abre a pasta no Explorador)
        return {"ok": folder.is_dir()}

    # ------------------------------------------------------------ página
    @app.get("/", include_in_schema=False)
    def index():
        # os arquivos da tela saem num endereço com a versão (/v/0.4.5/main.js): a janela (WebView2)
        # guardava calendar.js etc. e seguia usando a cópia velha depois de atualizar. Os imports
        # "./core.js" herdam o endereço, então tudo troca junto a cada versão.
        html = (paths.WEB_DIR / "index.html").read_text(encoding="utf-8")
        html = html.replace('"/static/', f'"{ASSET_PREFIX}/')
        resp = HTMLResponse(html, headers={"Cache-Control": "no-store"})
        if token:
            resp.set_cookie(TOKEN_COOKIE, token, httponly=True, samesite="strict")
        return resp

    app.mount("/static", StaticFiles(directory=paths.WEB_DIR / "static"), name="static")
    app.mount(ASSET_PREFIX, StaticFiles(directory=paths.WEB_DIR / "static"), name="static_v")

    # ------------------------------------------------------------ estado geral
    def _pet_look() -> dict:
        st = db.settings()
        p = store.pet()
        return {
            "name": st.get("pet_name") or "",
            "look": p["look"],
            "outfit": p["outfit"],
            "anim": p["anim"],
            "breed": p["breed"],
            "color": p["color"],
            "gender": p["gender"],
            "extra": p["extra"],
            "dog": p["dog"],
            "dogs": p["dogs"],
        }

    @app.get("/api/state")
    def state():
        auto = autostart.status()
        return {
            "app": APP_NAME,
            "version": __version__,
            "today": date.today().isoformat(),
            "columns": store.columns(),
            "tasks": store.tasks(),
            "tags": store.tags(),
            "settings": db.settings(),
            "progress": {**store.progress(), "wallet": store.wallet(), "pet": _pet_look()},
            "autostart": auto,
            "steps": steps.status(db.settings(), bool(auto.get("enabled"))),
            "timer": store.timer(),
            "shares": team.shares(),
            "suggested": team.suggested_by(),
            "asks": team.asks(),
            "tickets": tickets.by_task(),
            "ticket_tab": tickets.tab(),
            "update": updater.PENDING["version"],
            "team_on": bool(db.settings().get("team_dir")),
        }

    # ------------------------------------------------------------ colunas
    @app.post("/api/columns")
    def column_create(data: dict = Body(...)):
        return store.create_column(
            data.get("name", ""),
            data.get("color"),
            data.get("icon", ""),
            data.get("kind", "normal"),
        )

    @app.patch("/api/columns/{cid}")
    def column_update(cid: int, data: dict = Body(...)):
        return store.update_column(cid, data)

    @app.delete("/api/columns/{cid}")
    def column_delete(cid: int, move_to: int | None = None):
        store.delete_column(cid, move_to)
        return {"ok": True}

    @app.post("/api/columns/order")
    def column_order(data: dict = Body(...)):
        return store.reorder_columns([int(i) for i in data.get("ids", [])])

    # ------------------------------------------------------------ tarefas
    @app.get("/api/tasks")
    def task_list(search: str | None = None, tag: str | None = None, archived: bool = False):
        return store.tasks(search=search, tag=tag, include_archived=archived)

    @app.post("/api/tasks")
    def task_create(data: dict = Body(...)):
        return store.create_task(data)

    @app.get("/api/tasks/{tid}")
    def task_get(tid: int):
        return store.task(tid)

    @app.patch("/api/tasks/{tid}")
    def task_update(tid: int, data: dict = Body(...)):
        return store.update_task(tid, data)

    @app.delete("/api/tasks/{tid}")
    def task_delete(tid: int):
        store.delete_task(tid)
        return {"ok": True}

    @app.post("/api/tasks/{tid}/move")
    def task_move(tid: int, data: dict = Body(...)):
        idx = data.get("index")
        return store.move_task(tid, int(data["column_id"]), None if idx is None else int(idx))

    @app.post("/api/tasks/{tid}/complete")
    def task_complete(tid: int):
        return store.complete_task(tid)

    @app.post("/api/tasks/{tid}/reopen")
    def task_reopen(tid: int, data: dict = Body(default={})):
        return store.reopen_task(tid, data.get("column_id"))

    @app.post("/api/tasks/{tid}/duplicate")
    def task_duplicate(tid: int):
        return store.duplicate_task(tid)

    @app.post("/api/tasks/{tid}/archive")
    def task_archive(tid: int, data: dict = Body(default={})):
        return store.archive_task(tid, bool(data.get("archived", True)))

    @app.post("/api/tasks/{tid}/remove")
    def task_remove(tid: int):
        return store.remove_task(tid)

    @app.post("/api/tasks/{tid}/restore")
    def task_restore(tid: int):
        return store.restore_task(tid)

    @app.get("/api/removed")
    def removed():
        return store.removed_tasks()

    @app.post("/api/removed/purge")
    def removed_purge(data: dict = Body(default={})):
        return {"deleted": store.purge_removed(data.get("ids"))}

    # ------------------------------------------------------------ modelos de tarefa
    @app.get("/api/templates")
    def templates():
        return store.templates()

    @app.post("/api/templates")
    def template_new(data: dict = Body(...)):
        return store.template_save(data)

    @app.patch("/api/templates/{tid}")
    def template_edit(tid: int, data: dict = Body(...)):
        return store.template_save(data, tid)

    @app.delete("/api/templates/{tid}")
    def template_del(tid: int):
        store.template_delete(tid)
        return {"ok": True}

    @app.post("/api/templates/{tid}/use")
    def template_use(tid: int, data: dict = Body(default={})):
        return store.template_use(tid, data)

    @app.post("/api/tasks/{tid}/template")
    def template_from_task(tid: int, data: dict = Body(default={})):
        return store.template_from_task(tid, str(data.get("name") or ""))

    # ------------------------------------------------------------ tempo gasto
    @app.post("/api/tasks/{tid}/timer")
    def timer_start(tid: int):
        return store.timer_start(tid)

    @app.post("/api/timer/stop")
    def timer_stop():
        return {"task": store.timer_stop()}

    @app.get("/api/tasks/{tid}/time")
    def time_list(tid: int):
        return store.time_entries(tid)

    @app.post("/api/tasks/{tid}/time")
    def time_add(tid: int, data: dict = Body(...)):
        return store.time_add(tid, data.get("minutes"))

    @app.delete("/api/time/{eid}")
    def time_del(eid: int):
        return store.time_delete(eid)

    # ------------------------------------------------------------ busca global (Ctrl+K)
    @app.get("/api/search")
    def search(q: str = ""):
        return store.search(q)

    # ------------------------------------------------------------ missões, baú, retrospectiva
    @app.get("/api/missions")
    def missions():
        return {**store.missions(), "chest": store.chest()}

    @app.post("/api/chest/open")
    def chest_open():
        return store.chest_open()

    @app.get("/api/recap")
    def recap(month: str | None = None, year: int | None = None):
        r = store.year_recap(year) if year else store.month_recap(month)
        period = "year" if year else "month"
        return {**r, "team": team_recap(team, period, date.fromisoformat(r["start"]))}

    @app.get("/api/recap/due")
    def recap_due():
        if (
            sched.visible is not None and not sched.visible()
        ):  # na bandeja: abre quando a pessoa abrir
            return {"month": None}
        return store.recap_due()

    @app.post("/api/back")
    def welcome_back(data: dict = Body(default={})):
        if sched.visible is not None and not sched.visible():  # na bandeja ninguém voltou ainda
            return {"kind": None, "hidden": True}
        return store.welcome_back(str(data.get("last") or ""))

    @app.post("/api/recap/seen")
    def recap_seen(data: dict = Body(default={})):
        ym = str(data.get("month") or "")
        store.month_recap(ym)  # mês inválido não entra
        # aberta à mão no meio do mês não gasta a do último dia útil
        if not data.get("manual") or store.recap_due()["month"] == ym:
            db.set_settings({"recap_seen": ym})
        return {"ok": True}

    # ------------------------------------------------------------ caderno
    @app.get("/api/notebook")
    def nb_list(removed: bool = False):
        return store.notebook_pages(removed)

    @app.post("/api/notebook")
    def nb_create(data: dict = Body(default={})):
        return store.notebook_create(
            data.get("title") or "",
            data.get("content") or "",
            data.get("icon") or "📄",
            data.get("book_id"),
            data.get("paper") or "plain",
            data.get("parent_id"),
            bool(data.get("inbox")),
        )

    @app.post("/api/events")
    def event_create(data: dict = Body(...)):
        return store.cal_event_create(data)

    @app.patch("/api/events/{eid}")
    def event_update(eid: int, data: dict = Body(...)):
        return store.cal_event_update(eid, data)

    @app.delete("/api/events/{eid}")
    def event_remove(eid: int):
        return store.cal_event_remove(eid)

    @app.get("/api/notebook/marks")
    def nb_marks():
        return store.nb_marks()

    @app.get("/api/nb-templates")
    def nb_templates():
        return store.nb_templates()

    @app.post("/api/nb-templates")
    def nb_template_add(data: dict = Body(...)):
        return store.nb_template_add(
            data.get("name") or "", data.get("icon") or "", data.get("content") or ""
        )

    @app.delete("/api/nb-templates/{tid}")
    def nb_template_del(tid: int):
        return store.nb_template_remove(tid)

    @app.get("/api/notebook/search")
    def nb_search(q: str = ""):
        return store.nb_search(q)

    @app.get("/api/nb-folders")
    def nb_folders():
        return store.nb_folders()

    @app.post("/api/nb-folders")
    def nb_folder_create(data: dict = Body(...)):
        return store.nb_folder_create(data.get("name") or "", data.get("color") or "")

    @app.patch("/api/nb-folders/{fid}")
    def nb_folder_update(fid: int, data: dict = Body(...)):
        return store.nb_folder_update(fid, data)

    @app.delete("/api/nb-folders/{fid}")
    def nb_folder_remove(fid: int):
        return store.nb_folder_remove(fid)

    @app.get("/api/notebooks")
    def books():
        return store.notebooks()

    @app.post("/api/notebooks")
    def book_new(data: dict = Body(default={})):
        b = store.notebook_book_create(
            data.get("name") or "",
            data.get("icon") or "📒",
            data.get("color") or "",
            data.get("folder_id"),
        )
        team.nb.follow_folder(b["id"])
        return store._book(b["id"])

    @app.patch("/api/notebooks/{bid}")
    def book_edit(bid: int, data: dict = Body(...)):
        before = store._book(bid)["folder_id"]
        b = store.notebook_book_update(bid, data)
        if b["folder_id"] != before:
            team.nb.follow_folder(bid)
        return store._book(bid)

    @app.delete("/api/notebooks/{bid}")
    def book_del(bid: int):
        return store.notebook_book_remove(bid)

    @app.post("/api/notebook/export")
    def nb_export(data: dict = Body(...)):
        """Salva a página (ou o caderno) no formato pedido na pasta Downloads e abre."""
        import os

        from . import nbexport

        path = nbexport.export(data, paths.export_dir())
        exported["last"] = path
        if data.get("open", True) and hasattr(os, "startfile"):
            try:
                os.startfile(path)  # noqa: S606
            except OSError:
                pass
        return {"path": str(path), "name": path.name, "folder": str(path.parent)}

    @app.get("/api/notebook/{pid}")
    def nb_get(pid: int):
        return store.notebook_page(pid)

    # anotações da equipe (0.8.3, nbshare.py): ligar/desligar, quem mexeu, Notificar. Nada aqui toca na rede.
    @app.post("/api/notebooks/{bid}/team")
    def book_team(bid: int, data: dict = Body(...)):
        if data.get("on", True) and not team.db.settings().get("team_id"):
            raise Invalid("entre numa equipe antes (Configurações › Equipe)")
        return team.nb.share_book(bid, bool(data.get("on", True)), data.get("to"))

    @app.post("/api/notebook/{pid}/team")
    def page_team(pid: int, data: dict = Body(...)):
        if data.get("on", True) and not team.db.settings().get("team_id"):
            raise Invalid("entre numa equipe antes (Configurações › Equipe)")
        return team.nb.share_page(pid, bool(data.get("on", True)), data.get("to"))

    @app.post("/api/nb-folders/{fid}/team")
    def folder_team(fid: int, data: dict = Body(...)):
        if data.get("on", True) and not team.db.settings().get("team_id"):
            raise Invalid("entre numa equipe antes (Configurações › Equipe)")
        return team.nb.share_folder(fid, bool(data.get("on", True)))

    @app.get("/api/notebook/{pid}/team")
    def nb_team_info(pid: int, spot: str = "", leave: bool = False):
        if leave:  # saiu da página: o meu sinal some da tela dos outros
            team.nb.left(pid)
            return {"shared": False}
        try:
            where = json.loads(spot) if spot else None
        except ValueError:
            where = None
        team.nb.watch(pid, where)
        return team.nb.info(pid)

    @app.post("/api/notebook/sync")
    def notebook_sync():
        """Sincronizar agora: relê a pasta da equipe inteira e grava o que falta."""
        return team.nb.resync()

    @app.post("/api/notebook/{pid}/notify")
    def nb_notify(pid: int, data: dict = Body(default={})):
        return team.nb.notify(
            pid, data.get("to") or [], data.get("msg") or "", bool(data.get("mention"))
        )

    @app.patch("/api/notebook/{pid}")
    def nb_update(pid: int, data: dict = Body(...)):
        page = store.notebook_update(pid, data)
        if "content" in data or "title" in data:
            team.nb.typed(pid)
        if "content" in data:  # missão "Anotado"
            ms = store.check_missions()
            if ms:
                page["reward"] = {"missions": ms, "wallet": store.wallet()}
        return page

    @app.post("/api/notebook/{pid}/remove")
    def nb_remove(pid: int):
        return store.notebook_remove(pid)

    @app.post("/api/notebook/{pid}/restore")
    def nb_restore(pid: int):
        return store.notebook_remove(pid, False)

    @app.get("/api/notebook/{pid}/versions")
    def nb_versions(pid: int):
        return store.nb_versions(pid)

    @app.get("/api/nb-versions/{vid}")
    def nb_version(vid: int):
        return store.nb_version(vid)

    @app.post("/api/nb-versions/{vid}/restore")
    def nb_version_restore(vid: int):
        return store.nb_version_restore(vid)

    # lembretes (post-its) das Anotações
    @app.get("/api/stickies")
    def stickies():
        return store.stickies()

    @app.post("/api/stickies")
    def sticky_new(data: dict = Body(default={})):
        return store.sticky_create(data)

    @app.patch("/api/stickies/{sid}")
    def sticky_edit(sid: int, data: dict = Body(...)):
        return store.sticky_update(sid, data)

    @app.post("/api/stickies/{sid}/remove")
    def sticky_remove(sid: int):
        return store.sticky_remove(sid)

    @app.post("/api/stickies/{sid}/restore")
    def sticky_restore(sid: int):
        return store.sticky_remove(sid, False)

    @app.post("/api/notebook/purge")
    def nb_purge(data: dict = Body(default={})):
        return {"deleted": store.notebook_purge(data.get("ids"))}

    @app.get("/api/day-balance")
    def day_balance():
        b = store.day_balance()
        return {**b, "text": sched.evening_text(date.today())}

    @app.post("/api/tasks/postpone-today")
    def postpone_today():
        return store.postpone_today()

    @app.get("/api/report")
    def report(days: int | None = None):
        return store.report(days if days and days > 0 else None)

    @app.post("/api/tasks/{tid}/snooze")
    def task_snooze(tid: int, data: dict = Body(...)):
        return store.snooze(tid, data.get("minutes") or 15)

    @app.delete("/api/tasks/{tid}/snooze")
    def task_snooze_clear(tid: int):
        return store.resume_reminder(tid)

    @app.post("/api/reminders/{rid}/snooze")
    def reminder_snooze(rid: int, data: dict = Body(...)):
        return store.postpone_reminder(rid, data.get("minutes") or 5)

    @app.post("/api/tasks/{tid}/reminders")
    def reminder_add(tid: int, data: dict = Body(...)):
        # hora que já passou sairia da lista no mesmo minuto, parecendo que o lembrete sumiu
        at = str(data.get("remind_at") or "")
        if at and at[:16] < datetime.now().isoformat(timespec="minutes"):
            raise Invalid("essa hora já passou; escolha um horário mais para a frente")
        return store.add_reminder(tid, at)

    @app.delete("/api/reminders/{rid}")
    def reminder_delete(rid: int):
        store.delete_reminder(rid)
        return {"ok": True}

    @app.post("/api/quick-parse")
    def quick_parse(data: dict = Body(...)):
        from .store import parse_quick

        return parse_quick(data.get("text", ""))

    # ------------------------------------------------------------ etiquetas
    @app.get("/api/tags")
    def tag_list():
        return store.tags()

    @app.post("/api/tags")
    def tag_create(data: dict = Body(...)):
        return store.create_tag(str(data.get("name") or ""), data.get("color"))

    @app.patch("/api/tags/{tid}")
    def tag_update(tid: int, data: dict = Body(...)):
        return store.update_tag(tid, data)

    @app.delete("/api/tags/{tid}")
    def tag_delete(tid: int):
        store.delete_tag(tid)
        return {"ok": True}

    # ------------------------------------------------------------ recorrências
    @app.get("/api/recurrences")
    def rec_list():
        return store.recurrences()

    @app.post("/api/recurrences")
    def rec_create(data: dict = Body(...)):
        return store.create_recurrence(data)

    @app.patch("/api/recurrences/{rid}")
    def rec_update(rid: int, data: dict = Body(...)):
        return store.update_recurrence(rid, data)

    @app.delete("/api/recurrences/{rid}")
    def rec_delete(rid: int, delete_open: bool = False):
        store.delete_recurrence(rid, delete_open)
        return {"ok": True}

    @app.post("/api/recurrences/{rid}/skip")
    def rec_skip(rid: int, data: dict = Body(...)):
        return store.skip_occurrence(rid, data.get("date"), bool(data.get("create")))

    @app.post("/api/recurrences/preview")
    def rec_preview(data: dict = Body(...)):
        try:
            rule = rec.validate(data.get("rule") or {})
        except rec.RuleError as exc:
            raise Invalid(str(exc)) from exc
        start = date.fromisoformat(data.get("start_date") or date.today().isoformat())
        dates = rec.occurrences(rule, start, start, start + timedelta(days=800), limit=6)
        return {"text": rec.describe(rule), "dates": [d.isoformat() for d in dates]}

    # ------------------------------------------------------------ visões
    @app.get("/api/calendar")
    def calendar(start: str, end: str, month: str | None = None):
        out = store.calendar(start, end, month)
        if db.settings().get("outlook_enabled"):
            s_d, e_d = date.fromisoformat(out["start"]), date.fromisoformat(out["end"])
            if not ol.cache.get("synced_at"):
                ol.sync(s_d, e_d)  # nunca leu com sucesso: lê agora, para não abrir vazio
            else:
                ol.refresh_soon(s_d, e_d)
            out["outlook"] = ol.events(out["start"], out["end"])
            out["outlook_status"] = ol.status()
        out["requests"] = team.dated_requests(out["start"], out["end"])
        return out

    # ------------------------------------------------------------ Outlook (só leitura)
    @app.get("/api/outlook")
    def outlook_status():
        return {"enabled": bool(db.settings().get("outlook_enabled")), **ol.status()}

    @app.post("/api/outlook/sync")
    def outlook_sync():
        if not db.settings().get("outlook_enabled"):
            raise Invalid("Ligue a leitura do Outlook nas Configurações.")
        return {"enabled": True, **ol.sync()}

    @app.get("/api/today")
    def today():
        return store.today_view()

    @app.get("/api/progress")
    def progress():
        reward = (
            store.game_reward()
        )  # paga o que ficou pronto sem ação (ex.: missão de ontem à noite)
        return {**store.progress_page(), "reward": reward}

    # ------------------------------------------------------------ mascote: casinha, loja, armário
    @app.get("/api/pet")
    def pet_get():
        return store.pet()

    @app.patch("/api/pet")
    def pet_patch(data: dict = Body(default={})):
        return store.pet_update(
            data.get("name"),
            data.get("look"),
            data.get("outfit"),
            data.get("breed"),
            data.get("color"),
            data.get("house"),
            data.get("extra"),
            data.get("temper"),
            data.get("gender"),
        )

    @app.get("/api/pet/lost")
    def pet_lost():
        return {"amount": store.lost_coins()["amount"]}

    @app.post("/api/pet/recover")
    def pet_recover():
        return store.recover_coins()

    @app.post("/api/pet/dogs")
    def dog_add():
        return store.dog_add()

    @app.post("/api/pet/dogs/{dog_id}/use")
    def dog_use(dog_id: str):
        return store.dog_use(dog_id)

    @app.delete("/api/pet/dogs/{dog_id}")
    def dog_remove(dog_id: str):
        return store.dog_remove(dog_id)

    @app.post("/api/pet/buy")
    def pet_buy(data: dict = Body(default={})):
        return store.pet_buy(
            str(data.get("item", "")),
            int(data["price"]) if str(data.get("price") or "").isdigit() else None,
        )

    # ------------------------------------------------------------ chamados da lista
    @app.get("/api/tickets")
    def tickets_status():
        return {**tickets.status(), **team.ticket_team()}

    @app.get("/api/tickets/list")
    def tickets_list():
        return tickets.board()

    @app.patch("/api/tickets")
    def tickets_set(data: dict = Body(...)):
        if "tickets_name" in data and team.ticket_team()["locked"]:
            raise Invalid("O admin da equipe definiu o seu nome na lista. Peça para ele mudar.")
        return tickets.configure(data)

    @app.post("/api/tickets/sync")
    def tickets_sync(data: dict = Body(default={})):
        if data.get("ask"):
            return tickets.ask()
        return tickets.now(force=False)  # só relê a pasta (a tela está esperando a resposta)

    @app.post("/api/tickets/login")
    def tickets_login():
        tickets.writer.login()  # a janela da lista abre; a pessoa entra com a própria conta
        return tickets.writer.status()

    @app.post("/api/tickets/{tid}/close")
    def tickets_close(tid: int):
        tickets.writer.push(tid)
        return tickets.writer.status()

    @app.post("/api/tickets/{tid}/open")
    def tickets_open(tid: int):
        import webbrowser

        url = tickets.link(tid)
        if not url:
            raise Invalid("Este chamado não tem endereço para abrir.")
        webbrowser.open(url)
        return {"ok": True}

    # ------------------------------------------------------------ equipe (pasta da área)
    @app.get("/api/team")
    def team_get():
        return team.status()

    @app.post("/api/team")
    def team_join(data: dict = Body(default={})):
        try:
            if data.get("dir") is None and team.status()["enabled"]:
                return team.rename(str(data.get("nick", "")))
            return team.join(
                str(data.get("dir", "")),
                str(data.get("nick", "")),
                str(data.get("team_name") or ""),
            )
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/name")
    def team_name(data: dict = Body(default={})):
        try:
            return team.set_team_name(str(data.get("name", "")))
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/reset")
    def team_reset(data: dict = Body(default={})):
        if data.get("confirm") != "ZERAR":
            raise Invalid("escreva ZERAR para confirmar")
        try:
            return team.reset_all()
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/admin")
    def team_admin(data: dict = Body(default={})):
        try:
            return team.admin_action(
                str(data.get("action") or ""),
                str(data.get("id") or ""),
                str(data.get("nick") or ""),
            )
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/suggest")
    def team_suggest(data: dict = Body(default={})):
        try:
            return team.suggest(str(data.get("to") or ""), data)
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/notebook/lines")
    def notebook_lines(data: dict = Body(default={})):
        """De quem é cada linha designada da página, e como está (só banco, sem rede)."""
        return [team.lines.info(x) for x in (data.get("lines") or [])[:300] if isinstance(x, dict)]

    @app.post("/api/notebook/line")
    def notebook_line(data: dict = Body(default={})):
        """Mudar, trocar quem faz ou excluir a demanda de uma linha."""
        try:
            return team.lines.change(data)
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/clean")
    def team_clean_list():
        return team.lines.repeated()

    @app.post("/api/team/clean")
    def team_clean(data: dict = Body(default={})):
        """Tira as repetidas que a pessoa marcou (vão para Removidas)."""
        try:
            return team.lines.clean(data.get("keys") or [])
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/clean/ask")
    def team_clean_ask():
        try:
            return team.lines.ask_clean()
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/people")
    def team_people():
        return team.members()

    @app.post("/api/team/refresh")
    def team_refresh():
        return team.sync_now()

    @app.post("/api/team/check")
    def team_check():
        return team.check_folder()

    @app.post("/api/tasks/{tid}/share")
    def task_share(tid: int, data: dict = Body(default={})):
        try:
            return team.share_task(
                tid, data.get("to") or [], data.get("split") or {}, bool(data.get("notes", True))
            )
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/tasks/{tid}/share/notes")
    def task_share_notes(tid: int, data: dict = Body(default={})):
        try:
            return team.share_notes(tid, bool(data.get("on")))
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.delete("/api/tasks/{tid}/share/{pid}")
    def task_unshare(tid: int, pid: str, undo: bool = False):
        try:
            return team.unshare(tid, pid, undo)
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/requests")
    def team_requests():
        return team.requests()

    @app.get("/api/team/demands")
    def team_demands():
        return team.demands()

    @app.patch("/api/team/requests/{rid}")
    def team_request_edit(rid: str, data: dict = Body(default={})):
        try:
            return team.edit_request(rid, data, from_screen=True)
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.delete("/api/team/requests/{rid}")
    def team_request_delete(rid: str):
        try:
            return team.delete_request(rid)
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/requests/{rid}/answer")
    def team_answer(rid: str, data: dict = Body(default={})):
        try:
            return team.answer(rid, str(data.get("answer") or ""), str(data.get("reason") or ""))
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/logo")
    def team_logo(data: dict = Body(default={})):
        try:
            return team.set_team_logo(data.get("logo"))
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/share")
    def team_share(data: dict = Body(default={})):
        try:
            return team.set_share(str(data.get("share", "")))
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.post("/api/team/fun")
    def team_fun(data: dict = Body(default={})):
        try:
            return team.send_fun(
                str(data.get("to") or ""),
                str(data.get("kind") or ""),
                str(data.get("period") or "week"),
                str(data.get("metric") or "xp"),
                str(data.get("ref") or ""),
                str(data.get("back") or ""),
                data["dogs"] if isinstance(data.get("dogs"), list) else None,
            )
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/visits")
    def team_visits():
        st = db.settings()
        host = {"nick": st.get("team_nick") or "", "jokes": bool(st.get("team_jokes", True))}
        return {"visits": team.visits(), "marks": team.my_marks(), "host": host}

    @app.delete("/api/team/marks/{mark}")
    def team_mark_off(mark: str):
        try:
            return team.clear_mark(mark)
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/person/{pid}")
    def team_person(pid: str):
        try:
            return team.person(pid)
        except LookupError as exc:
            raise NotFound(str(exc)) from exc
        except ValueError as exc:
            raise Invalid(str(exc)) from exc

    @app.get("/api/team/peek")
    def team_peek(dir: str = ""):
        from .team import peek

        return peek(dir)

    @app.delete("/api/team")
    def team_leave():
        return team.leave()

    @app.get("/api/team/status")
    def team_status_board():
        return team.status_board()

    @app.get("/api/team/ranking")
    def team_ranking(period: str = "week", ref: str | None = None, metric: str = "xp"):
        d = None
        if ref:
            try:
                d = date.fromisoformat(ref)
            except ValueError as exc:
                raise Invalid("data inválida") from exc
        return team.ranking(period, d, metric)

    # ------------------------------------------------------------ configurações
    @app.get("/api/settings")
    def settings_get():
        return {**db.settings(), "autostart": autostart.status()}

    @app.post("/api/gpu-lost")
    def gpu_lost():
        """A tela percebeu que o desenho pela placa de vídeo caiu (janela só com o fundo por alguns
        segundos). Anota e, da próxima abertura em diante, desenha sem ela."""
        st = db.settings()
        log.warning("a placa de vídeo caiu na janela do Track (desenho reiniciado)")
        first = not st.get("gpu_off")
        db.set_settings(
            {"gpu_lost": [*(st.get("gpu_lost") or []), now_iso()][-10:], "gpu_off": True}
        )
        if app.state.gpu_lost:
            app.state.gpu_lost()
        return {"turned_off": first, "reopen": app.state.reopen is not None}

    @app.post("/api/reopen")
    def reopen():
        """Fecha e abre de novo (o desenho sem a placa de vídeo só vale ao abrir)."""
        if app.state.reopen is None:
            raise Invalid("Feche o Track pela bandeja e abra de novo.")
        threading.Timer(0.5, app.state.reopen).start()
        return {"ok": True}

    @app.patch("/api/settings")
    def settings_set(data: dict = Body(...)):
        for k in (
            "pet_name",
            "pet_look",
            "pet_outfit",
            "pet_breed",
            "pet_color",
            "pet_house",
            "pet_temper",
            "pet_gender",
            "pet_extra",
            "missions_day",
            "chest_last",
            "team_dir",
            "team_nick",
            "team_id",
            "team_share",
            "team_reset_id",
            "team_fun",
            "team_fun_seen",
            "team_marks_off",
            "game_reset_at",
            "notices_later",
            "notice_box",
            "pets",
            "pet_dog",
            "rec_linked",
            "asked_radar",
            "team_clean_id",
            "pets_dressed",
            "coins_back",
            "team_unsent",
            "team_share_seen",
            "team_share_notes",
            "team_done_since",
            "team_admin_told",
            "tickets_enabled",
            "tickets_path",
            "tickets_name",
            "tickets_refresh",
            "tickets_write",
            "tickets_write_since",
            "tickets_linked",
            "tickets_since",
            "tickets_uid",
            "tickets_dir_id",
            "tickets_auto_path",
            "tickets_named_id",
            "gpu_lost",
            "back_last",
            "back_year",
            "ui_zoom",
        ):  # só pelo próprio programa
            data.pop(k, None)
        for k in ("team_play", "team_jokes", "team_strip", "recap_popup", "back_popup", "team_auto", "tell_edits", "notifications", "notify_off", "notify_tasks",
                  "notify_team", "notify_fun", "notify_update", "notify_game", "notify_tickets", "gpu_off"):  # fmt: skip
            if k in data:
                data[k] = bool(data[k])
        if "onboard" in data:
            data["onboard"] = False  # a tela só pode encerrar o primeiro acesso, nunca religar
            if db.settings().get("onboard"):  # quem acabou de chegar não está "voltando"
                now = date.today()
                data |= {"back_last": now.isoformat(), "back_year": now.year}
        steps.clean(data, db.settings())
        if "summary_time" in data:
            from .store import _check_time

            data["summary_time"] = _check_time(data["summary_time"]) or "09:00"
        if "evening_time" in data:
            from .store import _check_time

            data["evening_time"] = _check_time(data["evening_time"]) or "18:00"
        if "outlook_enabled" in data:
            data["outlook_enabled"] = bool(data["outlook_enabled"])
            if not data["outlook_enabled"]:
                ol.clear()  # desligou: apaga a cópia das reuniões
        return {**db.set_settings(data), "autostart": autostart.status()}

    @app.get("/api/steps/people")
    def steps_people():
        return {"people": steps.pending(db.settings(), team)}

    @app.post("/api/autostart")
    def autostart_set(data: dict = Body(...)):
        return autostart.set_enabled(bool(data.get("enabled")))

    # ------------------------------------------------------------ avisos
    @app.get("/api/notices")
    def notices(since: int = 0):
        return sched.since(since)

    @app.get("/api/notices/box")
    def notice_box():
        return sched.box()

    @app.post("/api/notices/box/read")
    def notice_box_read():
        return sched.box_read()

    @app.delete("/api/notices/box")
    def notice_box_clear():
        return sched.box_clear()

    @app.post("/api/notices/{nid}/act")
    def notice_act(nid: int, data: dict = Body(default={})):
        # respondido dentro da janela: o cartão do canto da tela some junto
        return sched.act(nid, str(data.get("action") or "close"))

    @app.post("/api/notices/test")
    def notice_test():
        return sched.push(
            "🎉 Teste do Track",
            "Se você está vendo isto, os avisos estão funcionando.",
            None,
            "test",
        )

    @app.get("/api/summary")
    def summary():
        return {"text": sched.summary_text(date.today(), db.settings())}

    # ------------------------------------------------------------ backup
    @app.get("/api/export")
    def export():
        import json

        body = json.dumps(store.export(), ensure_ascii=False, indent=1)
        name = f"track-{date.today().isoformat()}.json"
        return Response(
            body,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )

    @app.post("/api/export/file")
    def export_file(data: dict = Body(default={})):
        """Salva Excel, Word ou backup .json na pasta Downloads e (por padrão) abre o arquivo."""
        import json
        import os

        from . import office

        fmt = data.get("format", "xlsx")
        if fmt not in ("xlsx", "docx", "json"):
            raise Invalid("formato inválido (xlsx, docx ou json)")
        days = data.get("days")
        days = int(days) if days else None
        folder = paths.export_dir()
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y-%m-%d %Hh%M")
        kind = "relatorio-semanal" if data.get("weekly") else "tarefas"
        if fmt == "json":
            path = folder / f"Track-backup {stamp}.json"
            path.write_text(json.dumps(store.export(), ensure_ascii=False, indent=1), "utf-8")
        else:
            rep = store.report(days)
            path = folder / f"Track-{kind} {stamp}.{fmt}"
            if fmt == "xlsx":
                office.write_xlsx(path, rep)
            else:
                title = "Relatório da semana" if data.get("weekly") else "Relatório do Track"
                office.write_docx(path, rep, title)
        exported["last"] = path
        if data.get("open", True) and hasattr(os, "startfile"):
            try:
                os.startfile(path if fmt != "json" else folder)  # noqa: S606 (abre no Excel/Word)
            except OSError:
                pass
        reward = None
        if fmt != "json":
            store.log_event("export")
            reward = store.game_reward()
        return {"path": str(path), "name": path.name, "folder": str(folder), "reward": reward}

    @app.post("/api/export/reveal")
    def export_reveal():
        """Mostra o último arquivo exportado no Explorador."""
        import subprocess

        last = exported.get("last")
        if last and last.exists():
            subprocess.Popen(["explorer", "/select,", str(last)])  # noqa: S603, S607
        return {"ok": bool(last)}

    # ------------------------------------------------------------ histórico semanal
    @app.get("/api/history")
    def history_status():
        from . import history

        return history.status(db)

    @app.post("/api/history")
    def history_set(data: dict = Body(...)):
        """Liga/desliga e troca a pasta. Pasta nova: salva todas as semanas de novo lá."""
        from . import history

        changes: dict = {}
        if "enabled" in data:
            changes["history_enabled"] = bool(data["enabled"])
        if "dir" in data:
            raw = str(data.get("dir") or "").strip().strip('"')
            if raw and not Path(raw).is_absolute():
                raise Invalid(
                    "Use o caminho completo da pasta (ex.: C:\\Users\\voce\\OneDrive\\Track)"
                )
            changes["history_dir"] = raw
            changes["history_last_week"] = ""
        db.set_settings(changes)
        if changes.get("history_enabled") or "dir" in changes:
            return history.run(store)
        return history.status(db)

    @app.post("/api/history/run")
    def history_run():
        from . import history

        return history.run(store, force=True)

    @app.post("/api/history/open")
    def history_open():
        from . import history

        base = history.folder(db.settings())
        if base.is_dir() and hasattr(os, "startfile"):
            os.startfile(base)  # noqa: S606 (abre a pasta no Explorador)
        return {"ok": base.is_dir()}

    @app.post("/api/import")
    def import_(data: dict[str, Any] = Body(...)):
        _safety_copy(db)
        return store.import_(data)

    # ------------------------------------------------------------ atualização
    @app.get("/api/update")
    def update_status():
        return updater.status()

    @app.post("/api/update/folder")
    def update_folder(data: dict = Body(...)):
        try:
            updater.set_versions_dir(str(data.get("path") or ""))
            updater.write_info(versions_dir_chosen=True)
        except (ValueError, OSError) as exc:
            return JSONResponse({"detail": f"Pasta inválida: {exc}"}, status_code=400)
        return updater.status()

    @app.post("/api/update/auto")
    def update_auto(data: dict = Body(...)):
        updater.write_info(auto=bool(data.get("on")))
        return {"auto": updater.auto_on()}

    @app.post("/api/update/start")
    def update_start():
        quit_app = app.state.request_quit or (lambda: None)
        return updater.start_update(lambda: threading.Timer(1.0, quit_app).start())

    @app.get("/api/update/job")
    def update_job():
        return updater.job_status()

    @app.post("/api/update/apply")
    def update_apply():
        quit_app = app.state.request_quit or (lambda: None)
        try:
            return updater.apply_newer(lambda: threading.Timer(1.0, quit_app).start())
        except Exception as exc:
            return JSONResponse({"detail": updater.friendly(exc)}, status_code=400)

    @app.post("/api/update/force")
    def update_force():
        quit_app = app.state.request_quit or (lambda: None)
        try:
            return updater.force_update(lambda: threading.Timer(1.0, quit_app).start())
        except Exception as exc:  # zip incompleto/corrompido, sem permissão etc.
            return JSONResponse({"detail": updater.friendly(exc)}, status_code=400)

    @app.post("/api/update/releases")
    def update_releases():
        import webbrowser

        webbrowser.open(updater.RELEASES_URL)
        return {"url": updater.RELEASES_URL}

    # ------------------------------------------------------------ anexos (files.py)
    @app.post("/api/tasks/{tid}/files")
    async def file_add(tid: int, request: Request, name: str = ""):
        size = int(request.headers.get("content-length") or 0)
        f, tmp = await run_in_threadpool(team.files.begin, tid, name, size)
        try:
            with open(tmp, "wb") as out:  # em pedaços: arquivo grande não enche a memória
                got = 0
                async for chunk in request.stream():
                    got += len(chunk)
                    if got > MAX_MB << 20:
                        raise Invalid(f"O arquivo passa de {MAX_MB} MB. Cole o caminho da pasta.")
                    await run_in_threadpool(out.write, chunk)
            return await run_in_threadpool(team.files.finish, tid, f, tmp)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise

    @app.post("/api/tasks/{tid}/links")
    def file_link(tid: int, data: dict = Body(...)):
        return team.files.add_link(tid, str(data.get("path") or ""))

    @app.delete("/api/tasks/{tid}/files/{fid}")
    def file_remove(tid: int, fid: str):
        return team.files.remove(tid, fid)

    @app.post("/api/files/{fid}/open")
    def file_open(fid: str, data: dict = Body(default={})):
        team.files.open(fid, bool(data.get("folder")))
        return {"ok": True}

    @app.post("/api/open-link")
    def open_link(data: dict = Body(...)):
        """Link das Anotações no navegador da pessoa. Só endereço de site ou e-mail."""
        import webbrowser

        url = str(data.get("url") or "").strip()
        if not re.match(r"(https?://[^\s/]|mailto:\S)", url, re.I) or re.search(
            r"[\x00-\x20]", url
        ):
            raise Invalid("Esse endereço não dá para abrir.")
        webbrowser.open(url[:4000])
        return {"ok": True}

    # ------------------------------------------------------------ janela
    @app.post("/api/focus")
    def focus():
        if app.state.focus_window:
            app.state.focus_window()
        return {"ok": True}

    @app.post("/api/quit")
    def quit_():
        if app.state.request_quit:
            app.state.request_quit()
        return {"ok": True}

    return app


def _safety_copy(db: Database) -> None:
    """Antes de importar: cópia do banco atual em backups\\antes-de-importar-*.db."""
    import sqlite3
    from datetime import datetime

    folder = db.file.parent / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"antes-de-importar-{datetime.now():%Y%m%d-%H%M%S}.db"
    with db.lock:
        dst = sqlite3.connect(target)
        try:
            db.conn.backup(dst)
        finally:
            dst.close()
