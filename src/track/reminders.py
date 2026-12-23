"""Agendador: confere a cada 30 s o que precisa ser avisado.

- lembretes marcados na tarefa (inclui "adiar");
- tarefa com horário de entrega: aviso `due_lead_minutes` antes;
- resumo do dia no horário escolhido (atrasadas, de hoje, de amanhã, "aguardando" parado);
- uma vez por dia: cria as tarefas das recorrências, arquiva concluídas antigas e faz backup.

O aviso sai no canto da tela (`popup`, aviso.py; se não der, notificação do Windows pela bandeja) e
também fica na lista `feed`, que a tela consulta para mostrar dentro do programa. Responder em um
lugar (`act`) tira do outro.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from datetime import date, datetime, timedelta

from . import errors
from .db import now_iso
from .holidays import is_workday
from .store import Store

log = logging.getLogger("track")
STICKY = {
    "reminder",
    "due",
    "event",
    "team",
    "update",
    "ticket",
    "ticket_done",
    "recap",
}  # ficam até a pessoa responder
UPDATE_AGAIN = timedelta(hours=20)  # "Depois" na versão nova: lembra de novo no dia seguinte
BOX_MAX = 40  # avisos guardados na caixa do 🔔
# tipo do aviso -> configuração que deixa ele aparecer (os resumos têm a própria chave de ligar)
KINDS = {
    "reminder": "notify_tasks", "due": "notify_tasks", "event": "notify_tasks",
    "team": "notify_team", "info": "notify_team", "reset": "notify_team",
    "ticket": "notify_tickets", "ticket_done": "notify_tickets",
    "recap": "recap_popup", "fun": "notify_fun", "update": "notify_update",
}  # fmt: skip
MONTHS = ("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
          "outubro", "novembro", "dezembro")  # fmt: skip
ASK_AFTER_H = 24  # demanda de colega sem resposta: lembra depois disso, uma vez por dia útil
ASK_DUE_H = 2  # com prazo até hoje, lembra bem antes
MISSED_BUNDLE = 3  # mais que isso de uma vez (PC estava desligado): um aviso só


class Scheduler:
    def __init__(self, store: Store, notify: Callable[[str, str], None] | None = None) -> None:
        self.store = store
        self.db = store.db
        self.notify = notify  # bandeja; None = só dentro do programa
        # popup(item) -> bool: cartão do Track no canto da tela (desktop.py). False = usa `notify`
        self.popup: Callable[[dict], bool] | None = None
        self.on_done: Callable[[int], None] | None = None  # respondido: some o cartão do canto
        # a janela está na tela? (desktop.py; None = não dá para saber, trata como aberta)
        self.visible: Callable[[], bool] | None = None
        self.feed: list[dict] = []
        self._next_id = 1
        self._feed_lock = threading.Lock()
        self._daily_done: str | None = None
        self._daily_fails: tuple[str, int] = ("", 0)
        self._update_told: tuple[str, datetime] | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ------------------------------------------------------------ avisos
    def push(
        self,
        title: str,
        body: str,
        task_id: int | None = None,
        kind: str = "info",
        task_ids: list[int] | None = None,
        month: str | None = None,
        book: int | None = None,
        goto: str = "",
    ) -> dict:
        with self._feed_lock:
            item = {"id": self._next_id, "at": now_iso(), "title": title, "body": body,
                    "task_id": task_id, "kind": kind}  # fmt: skip
            if task_ids:
                item["task_ids"] = task_ids
            if month:
                item["month"] = month
            if book:  # caderno que chegou da equipe: o aviso tem "Abrir"
                item["book"] = book
            if goto:  # botão do aviso: "clean" (limpeza das repetidas) | "stickies" (lembretes)
                item["goto"] = goto
            self._next_id += 1
            quiet = self.silent(kind)
            if not quiet:
                self.feed.append(item)
                del self.feed[:-50]
            self._keep(item, read=not quiet and not self._holding())
        if quiet:
            log.info("aviso %s (%s): silencioso, só na caixa", item["id"], kind)
        else:
            self._announce(item)
        return item

    # ------------------------------------------------------------ o que a pessoa quer ver
    def silent(self, kind: str) -> bool:
        """Vai só para a caixa do 🔔, sem cartão nem aviso na tela?"""
        if kind == "test":
            return False
        st = self.db.settings()
        key = KINDS.get(kind)
        if key == "notify_tickets" and st.get(key) is None:
            key = "notify_team"  # nunca escolheu: vale a escolha de antes da 0.7.22
        return kind == "added" or bool(st.get("notify_off")) or not st.get(key, True)

    def _holding(self) -> bool:
        """ "Ao abrir o Track": com a janela escondida, os avisos esperam ela abrir."""
        if self.db.settings().get("notifications", True) or self.visible is None:
            return False
        return not self.visible()

    def _keep(self, item: dict, read: bool) -> None:
        if item["kind"] == "test":
            return
        old = self.db.settings().get("notice_box") or []
        if item["kind"] == "update":  # um só, o mais novo
            old = [i for i in old if i["kind"] != "update"]
        row = {k: item[k] for k in ("at", "title", "body", "kind", "task_id")}
        if item.get("month"):
            row["month"] = item["month"]
        if item.get("book"):
            row["book"] = item["book"]
        if item.get("goto"):
            row["goto"] = item["goto"]
        # `n` não volta a 1 quando o programa abre de novo (o `id` volta)
        row |= {"n": max((i["n"] for i in old), default=0) + 1, "read": read}
        self.db.set_settings({"notice_box": [*old, row][-BOX_MAX:]})

    def box(self) -> dict:
        items = self.db.settings().get("notice_box") or []
        return {"items": items[::-1], "unread": sum(1 for i in items if not i["read"])}

    def box_read(self) -> dict:
        with self._feed_lock:
            items = self.db.settings().get("notice_box") or []
            if any(not i["read"] for i in items):
                self.db.set_settings({"notice_box": [{**i, "read": True} for i in items]})
        return self.box()

    def box_clear(self) -> dict:
        with self._feed_lock:
            self.db.set_settings({"notice_box": []})
        return self.box()

    def _announce(self, item: dict) -> None:
        if item["kind"] != "test" and not self.db.settings().get("notifications", True):
            log.info("aviso %s (%s): avisos desligados nas Configurações", item["id"], item["kind"])
            return
        try:
            how = "cartão do Track" if self.popup and self.popup(item) else None
            if how is None and self.notify:
                self.notify(item["title"], item["body"])
                how = "notificação do Windows"
            # sem o texto: o registro pode ser mandado para alguém ajudar
            log.info("aviso %s (%s): %s", item["id"], item["kind"], how or "só na tela")
        except Exception:
            log.warning("falha ao mostrar notificação", exc_info=True)

    def since(self, last_id: int) -> list[dict]:
        if self._holding():
            return []
        with self._feed_lock:
            return [i for i in self.feed if i["id"] > last_id and not i.get("done")]

    def waiting(self) -> list[dict]:
        """Avisos importantes ainda sem resposta (a janela foi fechada com eles abertos)."""
        with self._feed_lock:
            return [i for i in self.feed if i["kind"] in STICKY and not i.get("done")]

    def act(self, nid: int, action: str) -> dict:
        """Resposta a um aviso: close | done (conclui) | snooze:<min|tomorrow|none>. Vale uma vez."""
        with self._feed_lock:
            item = next((i for i in self.feed if i["id"] == nid), None)
            if item is None or item.get("done"):
                return {"ok": False}
            item["done"] = True
        out: dict = {"ok": True}
        try:
            ids = item.get("task_ids") or ([item["task_id"]] if item.get("task_id") else [])
            if action == "done" and item.get("task_id"):
                out["reward"] = self.store.complete_task(item["task_id"]).get("reward")
            elif action.startswith("snooze:"):
                how = action.split(":", 1)[1]
                for tid in ids:
                    self.store.snooze(tid, how)
                if not ids and how != "none":
                    later = {"at": self.store.snooze_time(how)}
                    later |= {k: item[k] for k in ("title", "body", "kind")}
                    old = self.db.settings().get("notices_later") or []
                    self.db.set_settings({"notices_later": [*old, later]})
        except Exception:
            item["done"] = False  # não deu: continua valendo
            raise
        if self.on_done:
            self.on_done(nid)
        return out

    def update_notice(self, version: str | None, now: datetime | None = None) -> dict | None:
        """Versão nova: avisa ao abrir e de novo uma vez por dia, até atualizar. Nunca empilha."""
        now = now or datetime.now()
        open_ = [i for i in self.waiting() if i["kind"] == "update"]
        if not version:
            return None
        last = self._update_told
        if last and last[0] == version and (open_ or now - last[1] < UPDATE_AGAIN):
            return None
        for i in open_:  # era de uma versão que já foi superada
            self.act(i["id"], "close")
        self._update_told = (version, now)
        return self.push(
            f"⬆️ Saiu a versão {version} do Track",
            "Atualize agora: leva alguns segundos e suas tarefas continuam iguais.",
            None,
            "update",
        )

    def _sent(self, key: str) -> bool:
        return bool(self.db.one("SELECT key FROM sent_notices WHERE key = ?", (key,)))

    def _mark(self, key: str) -> None:
        with self.db.tx() as c:
            c.execute(
                "INSERT OR IGNORE INTO sent_notices (key, sent_at) VALUES (?, ?)", (key, now_iso())
            )

    # ------------------------------------------------------------ uma volta
    def tick(self, now: datetime | None = None) -> list[dict]:
        now = now or datetime.now()
        out: list[dict] = []
        if self._daily_done != now.date().isoformat():
            self.daily(now.date())
        settings = self.db.settings()
        out += self._custom(now)
        out += self._later(now, settings)
        out += self._due_soon(now, settings)
        out += self._events(now)
        out += self._summary(now, settings)
        out += self._unanswered(now)
        out += self._evening(now, settings)
        out += self._recap(now.date(), settings)
        return out

    def daily(self, today: date) -> None:
        self._daily_done = today.isoformat()
        try:
            created = self.store.generate_recurring(today)
            if created:
                log.info("%s tarefa(s) recorrente(s) criadas", len(created))
            self.store.archive_old_done(int(self.db.settings().get("archive_done_after_days", 14)))
            self.db.backup()
            old = (today - timedelta(days=60)).isoformat()
            with self.db.tx() as c:
                c.execute("DELETE FROM sent_notices WHERE sent_at < ?", (old,))
        except Exception as exc:
            log.exception("falha na rotina diária")
            # antes só tentava de novo no dia seguinte: a recorrente ficava parada o dia todo
            day, n = self._daily_fails
            n = n + 1 if day == today.isoformat() else 1
            self._daily_fails = (today.isoformat(), n)
            if n < 5:
                self._daily_done = None
            errors.record("TRK-207", exc=exc)
        try:
            from .files import TaskFiles

            TaskFiles(self.store).tidy()
        except Exception:
            log.exception("falha ao limpar anexos soltos")
        try:
            from . import history

            history.run(self.store, today)
        except Exception as exc:
            log.exception("falha no histórico semanal")
            errors.record("TRK-609", exc=exc)

    def _custom(self, now: datetime) -> list[dict]:
        stamp = now.isoformat(timespec="minutes")
        due = self.db.all(
            "SELECT r.id, r.task_id, r.remind_at, t.title, t.due_date, t.due_time FROM reminders r "
            "JOIN tasks t ON t.id = r.task_id WHERE r.sent_at IS NULL AND r.remind_at <= ? "
            "AND t.completed_at IS NULL AND t.archived = 0 ORDER BY r.remind_at",
            (stamp,),
        )
        if not due:
            return []
        with self.db.tx() as c:
            c.executemany(
                "UPDATE reminders SET sent_at = ? WHERE id = ?", [(stamp, r["id"]) for r in due]
            )
        if len(due) > MISSED_BUNDLE:
            names = "; ".join(r["title"] for r in due[:4]) + ("…" if len(due) > 4 else "")
            ids = list(dict.fromkeys(r["task_id"] for r in due))
            return [self.push(f"⏰ {len(due)} lembretes", names, None, "reminder", ids)]
        return [
            self.push("⏰ Lembrete", r["title"] + _due_text(r), r["task_id"], "reminder")
            for r in due
        ]

    def _later(self, now: datetime, settings: dict) -> list[dict]:
        """Avisos sem tarefa (evento do Calendário) que a pessoa adiou."""
        items = settings.get("notices_later") or []
        stamp = now.isoformat(timespec="minutes")
        due = [i for i in items if i["at"] <= stamp]
        if not due:
            return []
        self.db.set_settings({"notices_later": [i for i in items if i["at"] > stamp]})
        return [self.push(i["title"], i["body"], None, i["kind"]) for i in due]

    def _events(self, now: datetime) -> list[dict]:
        """Lembrete dos eventos do Calendário: X minutos antes (dia todo = conta a partir das 9h)."""
        rows = self.db.all("SELECT * FROM cal_events WHERE remind IS NOT NULL")
        if not rows:
            return []
        out = []
        today = now.date()
        for ev in rows:
            for d in self.store.event_dates(ev, today, today + timedelta(days=8)):
                at = datetime.fromisoformat(f"{d.isoformat()}T{ev['time'] or '09:00'}")
                fire = at - timedelta(minutes=int(ev["remind"]))
                if not (fire <= now <= max(at, fire) + timedelta(hours=2)):
                    continue
                key = f"evt:{ev['id']}:{d.isoformat()}"
                if self._sent(key):
                    continue
                self._mark(key)
                em = {"bday": "🎂", "appt": "🗓️", "date": "⭐"}.get(ev["kind"], "🎉")
                days = (d - today).days
                when = (
                    "hoje"
                    if days == 0
                    else "amanhã"
                    if days == 1
                    else f"em {days} dias ({d.strftime('%d/%m')})"
                )
                hour = f" às {ev['time']}" if ev["time"] else ""
                out.append(
                    self.push(f"{em} {ev['title']}", f"{when}{hour}".capitalize(), None, "event")
                )
        return out

    def _due_soon(self, now: datetime, settings: dict) -> list[dict]:
        lead = int(settings.get("due_lead_minutes") or 0)
        if lead <= 0:
            return []
        today = now.date().isoformat()
        rows = self.db.all(
            "SELECT t.id, t.title, t.due_date, t.due_time FROM tasks t JOIN columns c ON c.id = t.column_id "
            "WHERE t.archived = 0 AND t.completed_at IS NULL AND c.kind != 'done' "
            "AND t.due_date = ? AND t.due_time IS NOT NULL",
            (today,),
        )
        out = []
        for r in rows:
            at = datetime.fromisoformat(f"{r['due_date']}T{r['due_time']}")
            if at - timedelta(minutes=lead) <= now <= at + timedelta(minutes=60):
                key = f"due:{r['id']}:{r['due_date']}T{r['due_time']}"
                if self._sent(key):
                    continue
                self._mark(key)
                mins = int((at - now).total_seconds() // 60)
                when = (
                    f"em {mins} min"
                    if mins > 0
                    else ("agora" if mins == 0 else "já passou do horário")
                )
                out.append(
                    self.push(f"🔔 Entrega às {r['due_time']} ({when})", r["title"], r["id"], "due")
                )
        return out

    def _summary(self, now: datetime, settings: dict) -> list[dict]:
        if not settings.get("summary_enabled", True):
            return []
        hh, _, mm = str(settings.get("summary_time") or "09:00").partition(":")
        at = now.replace(hour=int(hh), minute=int(mm or 0), second=0, microsecond=0)
        key = f"summary:{now.date().isoformat()}"
        if now < at or self._sent(key):
            return []
        self._mark(key)
        text = self.summary_text(now.date(), settings)
        if not text:
            return []
        return [self.push("☀️ Seu dia no Track", text, None, "summary")]

    def _unanswered(self, now: datetime) -> list[dict]:
        """Demandas que um colega mandou e ainda esperam resposta: um aviso só, uma vez por dia útil."""
        today = now.date()
        key = f"asks:{today.isoformat()}"
        if now.hour < 9 or not is_workday(today) or self._sent(key):
            return []
        late = []
        for r in self.db.all(
            "SELECT id, title, peer_nick, due_date, created_at, edited_at FROM team_requests "
            "WHERE dir = 'in' AND status = 'pending' ORDER BY due_date IS NULL, due_date, created_at"
        ):
            try:
                since = datetime.fromisoformat(max(r["created_at"], r["edited_at"] or "")[:19])
            except ValueError:
                continue
            due = r["due_date"] and r["due_date"] <= today.isoformat()
            if now - since < timedelta(hours=ASK_DUE_H if due else ASK_AFTER_H):
                continue
            if self._sent(
                f"askback:{r['id']}:{today.isoformat()}"
            ):  # adiada que voltou e avisou hoje
                continue
            late.append((r, (today - since.date()).days, due))
        if not late:
            return []
        self._mark(key)
        lines = []
        for r, days, due in late[:3]:
            when = f"há {days} dia{'s' if days > 1 else ''}" if days else "de hoje"
            limit = ""
            if due:
                limit = (
                    " · prazo hoje" if r["due_date"] == today.isoformat() else " · prazo vencido"
                )
            lines.append(f"{r['title'][:70]} ({r['peer_nick']}, {when}{limit})")
        if len(late) > 3:
            lines.append(f"e mais {len(late) - 3}")
        n = len(late)
        title = f"📨 {n} demandas esperando a sua resposta" if n > 1 else "📨 Uma demanda espera a sua resposta"  # fmt: skip
        return [self.push(title, "\n".join(lines), None, "team")]

    def _evening(self, now: datetime, settings: dict) -> list[dict]:
        """Fim do dia: o que foi feito e o que ficou; a tela oferece "jogar para amanhã"."""
        if not settings.get("evening_enabled", True):
            return []
        hh, _, mm = str(settings.get("evening_time") or "18:00").partition(":")
        at = now.replace(hour=int(hh), minute=int(mm or 0), second=0, microsecond=0)
        key = f"evening:{now.date().isoformat()}"
        # só no mesmo dia: se o PC ligar no dia seguinte, não faz sentido mandar o de ontem
        if now < at or self._sent(key):
            return []
        self._mark(key)
        text = self.evening_text(now.date())
        if not text:
            return []
        return [self.push("🌙 Fim do dia", text, None, "evening")]

    def _recap(self, today: date, settings: dict) -> list[dict]:
        """Retrospectiva pronta: avisa no último dia útil e, se não foi vista, no começo do mês seguinte."""
        ym = self.store.recap_month(today)
        if not ym:
            return []
        after = ym != today.strftime("%Y-%m")
        key = f"recap:{ym}:{'depois' if after else 'dia'}"
        if self._sent(key) or (after and (settings.get("recap_seen") or "") >= ym):
            return []
        self._mark(key)
        name = MONTHS[int(ym[5:]) - 1]
        text = "Suas entregas, o seu melhor dia, a sua jornada e a equipe."
        return [self.push(f"✨ Sua retrospectiva de {name}", text, None, "recap", month=ym)]

    def evening_text(self, today: date) -> str:
        b = self.store.day_balance(today)
        done, left = len(b["done"]), len(b["left"])
        if not done and not left:
            return ""
        parts = [f"Você concluiu {done} hoje{' 🎉' if done else ''}"]
        if left:
            parts.append(
                f"ficaram {left}"
                + (f" ({b['late']} atrasada{'s' if b['late'] > 1 else ''})" if b["late"] else "")
            )
        else:
            parts.append("não ficou nada pendente para hoje. Bom descanso!")
        return " · ".join(parts)

    def summary_text(self, today: date, settings: dict) -> str:
        view = self.store.today_view()
        parts = []
        pend = len(view["pending"])
        if pend:
            parts.append(f"{pend} para hoje")
        if view["overdue"]:
            parts.append(f"{len(view['overdue'])} atrasada(s)")
        if settings.get("due_day_before", True):
            tomorrow = (today + timedelta(days=1)).isoformat()
            n = sum(1 for t in view["upcoming"] if t["due_date"] == tomorrow)
            if n:
                parts.append(f"{n} vence(m) amanhã")
        if view["waiting_stale"]:
            parts.append(
                f"{len(view['waiting_stale'])} aguardando há {settings.get('waiting_nudge_days', 3)}+ dias (cobrar?)"
            )
        paused = self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE remind_paused IS NOT NULL AND archived = 0 AND completed_at IS NULL"
        )
        if paused:
            parts.append(f"{paused} com lembrete adiado sem hora")
        return " · ".join(parts)

    # ------------------------------------------------------------ fio
    def start(self, every: float = 30) -> None:
        def loop() -> None:
            while not self._stop.is_set():
                try:
                    self.tick()
                except Exception as exc:
                    log.exception("falha no agendador")
                    errors.record("TRK-902", exc=exc)
                self._stop.wait(every)

        self._thread = threading.Thread(target=loop, name="lembretes", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()


def _due_text(r: dict) -> str:
    if not r.get("due_date"):
        return ""
    d = date.fromisoformat(r["due_date"])
    label = "hoje" if d == date.today() else d.strftime("%d/%m")
    return f" (entrega {label}{' às ' + r['due_time'] if r.get('due_time') else ''})"


def wait_forever() -> None:  # usado no modo sem janela
    while True:
        time.sleep(3600)
