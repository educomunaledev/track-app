"""Regras do Track: tarefas, colunas, etiquetas, recorrências, lembretes e progresso.

A API (api.py) e o agendador (reminders.py) só falam com o banco por aqui.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
import re
import sqlite3
import threading
from datetime import date, datetime, timedelta

from . import errors, nbmerge
from . import gamification as gm
from . import holidays as hol
from . import pet as petmod
from . import recurrence as rec
from .db import Database, now_iso, today_iso

log = logging.getLogger("track")

TASK_FIELDS = {
    "title",
    "notes",
    "priority",
    "effort",
    "due_date",
    "due_time",
    "plan_date",
    "waiting_for",
    "checklist",
    "agenda",
    "size",
    "pin_date",
    "done_note",
}
AGENDAS = {"me", "area"}
NEAR_WORKDAYS = 2  # designada: sai do Radar para Pendente N dias úteis antes do prazo
REC_NEAR = 2  # recorrente: passa do Radar para Pendente N dias antes (dá para mudar em cada uma)
REC_AHEAD = 45  # a próxima só aparece no Radar até N dias antes (anual não fica o ano todo lá)
STATUSES = ("todo", "doing", "waiting", "finishing")  # waiting = waiting_since preenchido
SIZES = {"auto", "s", "m", "l"}  # auto = grande com anotação/checklist, senão pequeno (tela decide)
FIRE_MIN = 2  # criada e concluída em menos de N min não conta para o desconto (como no ranking)
COLUMN_KINDS = {"normal", "today", "waiting", "radar", "done"}
PALETTE = ["#ff6b6b", "#ff9f43", "#feca57", "#26de81", "#2bcbba", "#45aaf2", "#7c8cff", "#a55eea",
           "#fd79a8", "#8b93a7"]  # fmt: skip


class NotFound(LookupError):
    pass


def next_workday(d: date) -> date:
    """Dia seguinte, pulando sábado e domingo."""
    n = d + timedelta(days=1)
    while n.weekday() >= 5:
        n += timedelta(days=1)
    return n


class Invalid(ValueError):
    pass


def _check_date(v: str | None, label: str) -> str | None:
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(v).isoformat()
    except (TypeError, ValueError) as exc:
        raise Invalid(f"{label}: data inválida ({v})") from exc


def _check_time(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(v)):
        raise Invalid(f"horário inválido ({v})")
    return v


# ------------------------------------------------------------ adição rápida
_WEEKDAYS = {
    "seg": 0, "segunda": 0, "ter": 1, "terca": 1, "terça": 1, "qua": 2, "quarta": 2,
    "qui": 3, "quinta": 3, "sex": 4, "sexta": 4, "sab": 5, "sáb": 5, "sabado": 5, "sábado": 5,
    "dom": 6, "domingo": 6,
}  # fmt: skip
_PRIORITIES = {"alta": 2, "a": 2, "media": 1, "média": 1, "m": 1, "baixa": 0, "b": 0}


def parse_when(word: str, today: date) -> date | None:
    w = word.lower()
    if w in {"hoje", "hj"}:
        return today
    if w in {"amanha", "amanhã", "amn"}:
        return today + timedelta(days=1)
    if w in _WEEKDAYS:
        ahead = (_WEEKDAYS[w] - today.weekday()) % 7 or 7
        return today + timedelta(days=ahead)
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?", w)
    if m:
        d, mo, y = int(m[1]), int(m[2]), m[3]
        year = (int(y) + 2000 if len(y) == 2 else int(y)) if y else today.year
        try:
            out = date(year, mo, d)
        except ValueError:
            return None
        if not y and out < today:
            out = date(year + 1, mo, d)
        return out
    m = re.fullmatch(r"\+(\d{1,3})d?", w)
    if m:
        return today + timedelta(days=int(m[1]))
    return None


def parse_quick(text: str, today: date | None = None) -> dict:
    """ "Relatório mensal #financeiro !alta @sexta 14h" → título, etiquetas, prioridade, prazo."""
    today = today or date.today()
    out: dict = {"tags": []}
    words = []
    for tok in text.split():
        low = tok.lower()
        if tok.startswith("#") and len(tok) > 1:
            out["tags"].append(tok[1:])
        elif tok.startswith("!") and low[1:] in _PRIORITIES:
            out["priority"] = _PRIORITIES[low[1:]]
        elif tok.startswith("@") and (d := parse_when(tok[1:], today)):
            out["due_date"] = d.isoformat()
        elif re.fullmatch(r"\d{1,2}(h|:\d{2}|h\d{2})", low):
            h, _, mi = low.replace("h", ":").partition(":")
            if int(h) < 24 and int(mi or 0) < 60:
                out["due_time"] = f"{int(h):02d}:{int(mi or 0):02d}"
            else:
                words.append(tok)
        else:
            words.append(tok)
    out["title"] = " ".join(words).strip() or text.strip()
    if "due_time" in out and "due_date" not in out:
        out["due_date"] = today.isoformat()
    return out


class Store:
    def __init__(self, db: Database) -> None:
        self.db = db
        self.nb_lock = threading.RLock()  # gravar página: a tela e a linha da equipe, uma por vez
        self._dress_pack()

    # ======================================================== colunas
    def columns(self, include_archived: bool = False) -> list[dict]:
        sql = "SELECT * FROM columns" + ("" if include_archived else " WHERE archived = 0")
        return self.db.all(sql + " ORDER BY position, id")

    def column(self, cid: int) -> dict:
        c = self.db.one("SELECT * FROM columns WHERE id = ?", (cid,))
        if not c:
            raise NotFound("coluna não encontrada")
        return c

    def column_of_kind(self, kind: str) -> dict | None:
        return self.db.one(
            "SELECT * FROM columns WHERE kind = ? AND archived = 0 ORDER BY position LIMIT 1",
            (kind,),
        )

    def default_column(self) -> dict:
        """Pendente."""
        for kind in ("normal", "today", "radar"):
            c = self.column_of_kind(kind)
            if c:
                return c
        return self.columns()[0]

    def create_column(
        self, name: str, color: str | None = None, icon: str = "", kind: str = "normal"
    ) -> dict:
        name = (name or "").strip()
        if not name:
            raise Invalid("dê um nome para a coluna")
        if kind not in COLUMN_KINDS:
            raise Invalid("tipo de coluna inválido")
        pos = (self.db.scalar("SELECT MAX(position) FROM columns") or 0) + 1
        n = self.db.scalar("SELECT COUNT(*) FROM columns") or 0
        with self.db.tx() as c:
            cur = c.execute(
                "INSERT INTO columns (name, color, icon, position, kind) VALUES (?,?,?,?,?)",
                (name[:60], color or PALETTE[n % len(PALETTE)], icon[:8], pos, kind),
            )
        return self.column(cur.lastrowid)

    def update_column(self, cid: int, data: dict) -> dict:
        col = self.column(cid)
        sets, args = [], []
        for key in ("name", "color", "icon", "kind"):
            if key in data and data[key] is not None:
                val = str(data[key]).strip()
                if key == "name" and not val:
                    raise Invalid("dê um nome para a coluna")
                if key == "kind" and val not in COLUMN_KINDS:
                    raise Invalid("tipo de coluna inválido")
                sets.append(f"{key} = ?")
                args.append(val[:60])
        if sets:
            with self.db.tx() as c:
                c.execute(f"UPDATE columns SET {', '.join(sets)} WHERE id = ?", (*args, cid))
        if data.get("kind") == "done" and col["kind"] != "done":
            # virou coluna de concluídas: o que já está nela conta como feito
            for t in self.db.all(
                "SELECT id FROM tasks WHERE column_id = ? AND completed_at IS NULL", (cid,)
            ):
                self._complete(t["id"])
        return self.column(cid)

    def reorder_columns(self, ids: list[int]) -> list[dict]:
        with self.db.tx() as c:
            for pos, cid in enumerate(ids):
                c.execute("UPDATE columns SET position = ? WHERE id = ?", (pos, cid))
        return self.columns()

    def delete_column(self, cid: int, move_to: int | None = None) -> None:
        self.column(cid)
        n = self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE column_id = ? AND archived = 0", (cid,)
        )
        active = [c for c in self.columns() if c["id"] != cid]
        if not active:
            raise Invalid("o quadro precisa de pelo menos uma coluna")
        if n and move_to is None:
            raise Invalid("a coluna tem tarefas: escolha para onde elas vão")
        target = move_to or active[0]["id"]
        if target == cid:
            raise Invalid("escolha outra coluna para as tarefas")
        self.column(target)
        with self.db.tx() as c:
            c.execute("UPDATE tasks SET column_id = ? WHERE column_id = ?", (target, cid))
            c.execute("UPDATE recurrences SET column_id = NULL WHERE column_id = ?", (cid,))
            c.execute("DELETE FROM columns WHERE id = ?", (cid,))

    # ======================================================== etiquetas
    def tags(self) -> list[dict]:
        return self.db.all(
            "SELECT t.*, (SELECT COUNT(*) FROM task_tags tt JOIN tasks k ON k.id = tt.task_id "
            "WHERE tt.tag_id = t.id AND k.archived = 0) AS uses FROM tags t ORDER BY name"
        )

    def tag_id(self, name: str, c=None) -> int:
        name = name.strip().lstrip("#")[:40]
        if not name:
            raise Invalid("etiqueta vazia")
        conn = c or self.db.conn
        with self.db.lock:
            row = conn.execute("SELECT id FROM tags WHERE name = ?", (name,)).fetchone()
            if row:
                return row[0]
            n = conn.execute("SELECT COUNT(*) FROM tags").fetchone()[0]
            cur = conn.execute(
                "INSERT INTO tags (name, color) VALUES (?, ?)",
                (name, PALETTE[(n + 5) % len(PALETTE)]),
            )
            return cur.lastrowid

    def create_tag(self, name: str, color: str | None = None) -> dict:
        name = (name or "").strip().lstrip("#")[:40]
        if not name:
            raise Invalid("escreva o nome da etiqueta")
        if self.db.one("SELECT id FROM tags WHERE name = ?", (name,)):
            raise Invalid("já existe uma etiqueta com esse nome")
        tid = self.tag_id(name)
        if color:
            self.update_tag(tid, {"color": color})
        return self.db.one("SELECT * FROM tags WHERE id = ?", (tid,))

    def update_tag(self, tid: int, data: dict) -> dict:
        if not self.db.one("SELECT id FROM tags WHERE id = ?", (tid,)):
            raise NotFound("etiqueta não encontrada")
        with self.db.tx() as c:
            if "name" in data:
                name = str(data["name"] or "").strip().lstrip("#")[:40]
                if not name:
                    raise Invalid("a etiqueta precisa de um nome")
                clash = c.execute(
                    "SELECT id FROM tags WHERE name = ? AND id != ?", (name, tid)
                ).fetchone()
                if clash:
                    raise Invalid("já existe uma etiqueta com esse nome")
                c.execute("UPDATE tags SET name = ? WHERE id = ?", (name, tid))
            if data.get("color"):
                if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(data["color"])):
                    raise Invalid("cor inválida")
                c.execute("UPDATE tags SET color = ? WHERE id = ?", (data["color"], tid))
        return self.db.one("SELECT * FROM tags WHERE id = ?", (tid,))

    def delete_tag(self, tid: int) -> None:
        with self.db.tx() as c:
            c.execute("DELETE FROM tags WHERE id = ?", (tid,))

    def _set_tags(self, c, task_id: int, names: list[str]) -> None:
        c.execute("DELETE FROM task_tags WHERE task_id = ?", (task_id,))
        for name in names:
            if str(name).strip():
                c.execute(
                    "INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)",
                    (task_id, self.tag_id(str(name), c)),
                )

    # ======================================================== tarefas
    def _hydrate(self, rows: list[dict]) -> list[dict]:
        if not rows:
            return rows
        ids = [r["id"] for r in rows]
        marks = ",".join("?" * len(ids))
        tags: dict[int, list] = {}
        for r in self.db.all(
            f"SELECT tt.task_id, g.id, g.name, g.color FROM task_tags tt JOIN tags g ON g.id = tt.tag_id "
            f"WHERE tt.task_id IN ({marks}) ORDER BY g.name",
            tuple(ids),
        ):
            tags.setdefault(r["task_id"], []).append(
                {"id": r["id"], "name": r["name"], "color": r["color"]}
            )
        rem: dict[int, list] = {}
        for r in self.db.all(
            f"SELECT * FROM reminders WHERE task_id IN ({marks}) ORDER BY remind_at", tuple(ids)
        ):
            rem.setdefault(r["task_id"], []).append(r)
        xp: dict[int, int] = {
            r["task_id"]: r["xp"]
            for r in self.db.all(
                f"SELECT task_id, SUM(xp) AS xp FROM xp_log WHERE task_id IN ({marks}) GROUP BY task_id",
                tuple(ids),
            )
        }
        spent: dict[int, dict] = {}
        for r in self.db.all(
            f"SELECT task_id, SUM(seconds) AS s, MAX(CASE WHEN ended_at IS NULL THEN started_at END) AS on_ "
            f"FROM time_log WHERE task_id IN ({marks}) GROUP BY task_id",
            tuple(ids),
        ):
            spent[r["task_id"]] = r
        for r in rows:
            sp = spent.get(r["id"])
            r["time_spent"] = (sp["s"] or 0) if sp else 0  # segundos já fechados
            r["timer_on"] = sp["on_"] if sp else None  # início do cronômetro ligado
            r["checklist"] = json.loads(r["checklist"] or "[]")
            r["files"] = json.loads(r["files"] or "[]")
            r["tags"] = tags.get(r["id"], [])
            r["reminders"] = rem.get(r["id"], [])
            r["xp"] = xp.get(r["id"], 0)
            r["status_set"] = bool(
                r["status"] or r["waiting_since"]
            )  # alguém já escolheu um status
            r["status"], r["status_since"] = status_of(r)
        return rows

    def tasks(
        self,
        column_id: int | None = None,
        include_archived: bool = False,
        search: str | None = None,
        tag: str | None = None,
    ) -> list[dict]:
        where, args = [], []
        if not include_archived:
            where.append("t.archived = 0")
        if column_id is not None:
            where.append("t.column_id = ?")
            args.append(column_id)
        if search:
            where.append("(t.title LIKE ? OR t.notes LIKE ? OR t.waiting_for LIKE ?)")
            args += [f"%{search}%"] * 3
        if tag:
            where.append(
                "t.id IN (SELECT tt.task_id FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE g.name = ?)"
            )
            args.append(tag)
        sql = "SELECT t.* FROM tasks t" + (f" WHERE {' AND '.join(where)}" if where else "")
        return self._hydrate(self.db.all(sql + " ORDER BY t.position, t.id", tuple(args)))

    def task(self, tid: int) -> dict:
        row = self.db.one("SELECT * FROM tasks WHERE id = ?", (tid,))
        if not row:
            raise NotFound("tarefa não encontrada")
        return self._hydrate([row])[0]

    def _clean(self, data: dict) -> dict:
        out = {}
        for k in TASK_FIELDS & data.keys():
            v = data[k]
            if k == "title":
                v = (v or "").strip()
                if not v:
                    raise Invalid("a tarefa precisa de um título")
                v = v[:300]
            elif k == "notes":
                v = (v or "")[:20000]
            elif k == "waiting_for":
                v = (v or "").strip()[:200]
            elif k == "done_note":
                v = str(v or "").strip()[:2000]
            elif k == "priority":
                v = int(v)
                if v not in (0, 1, 2):
                    raise Invalid("prioridade inválida")
            elif k == "effort":
                if v not in gm.EFFORT_XP:
                    raise Invalid("esforço inválido (P, M ou G)")
            elif k == "agenda":
                # "both" = minha e também da área: agenda me + also_area
                if v not in AGENDAS and v != "both":
                    raise Invalid("agenda inválida (me, area ou both)")
                out["also_area"] = 1 if v == "both" else 0
                if v == "both":
                    v = "me"
            elif k == "size":
                if v not in SIZES:
                    raise Invalid("tamanho inválido (auto, s, m ou l)")
            elif k == "pin_date":
                # 📌 "furou a fila" na ordem por data: guarda a chave de ordem do vizinho
                # (ex.: "2026-12-20 99:99~"); vazio = volta para a ordem da data
                v = (
                    str(v or "") if str(v or "").strip() else None
                )  # o espaço do fim faz parte da chave
                if v and not re.fullmatch(r"\d{4}-\d{2}-\d{2}[ 0-9:~]{0,20}", v):
                    raise Invalid("ordem inválida")
            elif k in ("due_date", "plan_date"):
                v = _check_date(v, "prazo" if k == "due_date" else "data planejada")
            elif k == "due_time":
                v = _check_time(v)
            elif k == "checklist":
                items = v or []
                v = json.dumps(
                    [
                        {"text": str(i.get("text", ""))[:300], "done": bool(i.get("done"))}
                        for i in items
                    ][:100],
                    ensure_ascii=False,
                )
            out[k] = v
        return out

    def _status_fields(self, data: dict, old: dict | None = None) -> dict:
        """`status` (todo|doing|waiting|finishing) vira as colunas do banco.

        `status_since` só vem do Desfazer, para a contagem de dias não recomeçar.
        """
        new = data["status"]
        if new not in STATUSES:
            raise Invalid("status inválido (todo, doing, waiting ou finishing)")
        since = _check_date(data.get("status_since"), "data do status")
        since = min(since, today_iso()) if since else None
        if old and old["status"] == new:
            since = since or old["status_since"]
        since = since or today_iso()
        if new == "waiting":
            return {"status": "", "status_since": None, "waiting_since": since}
        return {
            # "todo" escolhido de propósito fica gravado (≠ "", nunca mexeu): o Radar entra no farol
            "status": new,
            "status_since": None if new == "todo" else since,
            "waiting_since": None,
            "waiting_for": "",
        }

    def create_task(self, data: dict) -> dict:
        if data.get("quick"):
            parsed = parse_quick(data["quick"])
            data = {
                **parsed,
                **{k: v for k, v in data.items() if k != "quick" and v not in (None, "")},
            }
            data["tags"] = list(dict.fromkeys((data.get("tags") or []) + parsed["tags"]))
        fields = self._clean({"title": data.get("title", ""), **data})
        cid = data.get("column_id") or self.default_column()["id"]
        if data.get("by_date"):  # designada: longe do prazo fica no Radar e anda sozinha
            radar = self.column_of_kind("radar")
            far = radar and self._far(fields.get("due_date"))
            cid = radar["id"] if far else self.default_column()["id"]
            fields["rec_auto"] = 2 if far else 3
        col = self.column(int(cid))
        stamp = now_iso()
        top = data.get("position") == "top"
        pos = (
            (
                self.db.scalar("SELECT MIN(position) FROM tasks WHERE column_id = ?", (col["id"],))
                or 0
            )
            - 1
            if top
            else (
                self.db.scalar("SELECT MAX(position) FROM tasks WHERE column_id = ?", (col["id"],))
                or 0
            )
            + 1
        )
        fields.setdefault("size", "auto")
        fields.update(
            column_id=col["id"],
            position=pos,
            created_at=stamp,
            updated_at=stamp,
            recurrence_id=data.get("recurrence_id"),
        )
        if col["kind"] == "waiting" or data.get("waiting") or fields.get("waiting_for"):
            fields["waiting_since"] = today_iso()
        if data.get("status"):
            fields.update(self._status_fields(data))
        elif not fields.get("waiting_since"):
            fields["status"] = "todo"  # nasce "A fazer" (até no Radar): aparece no farol até mudar
        keys = ", ".join(fields)
        with self.db.tx() as c:
            cur = c.execute(
                f"INSERT INTO tasks ({keys}) VALUES ({', '.join('?' * len(fields))})",
                tuple(fields.values()),
            )
            tid = cur.lastrowid
            if data.get("tags"):
                self._set_tags(c, tid, data["tags"])
        result = self.task(tid)
        if col["kind"] == "done":
            result = {**self.task(tid), "reward": self._complete(tid)}
        return result

    def update_task(self, tid: int, data: dict) -> dict:
        old = self.task(tid)
        fields = self._clean(data)
        # "aguardando alguém": marca o dia em que começou a esperar (para cobrar depois)
        if data.get("status"):
            fields.update(self._status_fields(data, old))
        elif "waiting" in data:
            if data["waiting"] and not old["waiting_since"]:
                fields["waiting_since"] = today_iso()
            elif not data["waiting"]:
                fields["waiting_since"] = None
                fields["waiting_for"] = ""
        elif fields.get("waiting_for") and not old["waiting_since"]:
            fields["waiting_since"] = today_iso()
        if ("due_date" in fields or "plan_date" in fields) and "pin_date" not in fields:
            if (
                fields.get("due_date", old["due_date"]) != old["due_date"]
                or fields.get("plan_date", old["plan_date"]) != old["plan_date"]
            ):
                fields["pin_date"] = None  # mudou a data de verdade: o 📌 da ordem sai
        if "due_date" in fields or "due_time" in fields:
            # prazo mudou: os avisos automáticos do prazo antigo podem voltar a sair
            with self.db.tx() as c:
                c.execute("DELETE FROM sent_notices WHERE key LIKE ?", (f"due:{tid}:%",))
        if fields:
            fields["updated_at"] = now_iso()
            sets = ", ".join(f"{k} = ?" for k in fields)
            with self.db.tx() as c:
                c.execute(f"UPDATE tasks SET {sets} WHERE id = ?", (*fields.values(), tid))
        if "tags" in data:
            with self.db.tx() as c:
                self._set_tags(c, tid, data["tags"] or [])
        if data.get("by_date") or fields.get("due_date", old["due_date"]) != old["due_date"]:
            self._by_date(tid, bool(data.get("by_date")))
        result = self.task(tid)
        if "column_id" in data and int(data["column_id"]) != old["column_id"]:
            return self.move_task(tid, int(data["column_id"]))
        return result

    def _far(self, due: str | None, today: date | None = None) -> bool:
        """Ainda longe do prazo (ou sem prazo): lugar de tarefa designada é o Radar."""
        if not due:
            return True
        d, n = date.fromisoformat(due), NEAR_WORKDAYS
        while n:
            d -= timedelta(days=1)
            n -= hol.is_workday(d)
        return d > (today or date.today())

    def _by_date(self, tid: int, adopt: bool = False, today: date | None = None) -> None:
        """Tarefa designada anda sozinha: Radar enquanto o prazo está longe, Pendente quando chega perto
        (em Hoje ela aparece no dia). rec_auto = 2: no Radar; 3: em Pendente. Quem mexe na coluna à mão
        manda: `move_task` zera. `adopt` = começar a andar (criada antes de existir isto)."""
        t = self.db.one(
            "SELECT id, due_date, column_id, rec_auto, recurrence_id, completed_at, archived "
            "FROM tasks WHERE id = ?",
            (tid,),
        )
        radar, normal = self.column_of_kind("radar"), self.default_column()
        if not t or not radar or t["recurrence_id"] or t["completed_at"] or t["archived"]:
            return
        if t["rec_auto"] not in (2, 3) and not (adopt and t["column_id"] == normal["id"]):
            return
        far = self._far(t["due_date"], today)
        here, want = (radar, 2) if far else (normal, 3)
        if t["column_id"] not in (radar["id"], normal["id"]):
            return
        if t["column_id"] != here["id"]:
            self.move_task(tid, here["id"], 0)
        with self.db.tx() as c:
            c.execute("UPDATE tasks SET rec_auto = ? WHERE id = ?", (want, tid))

    def _by_date_all(self, today: date) -> None:
        if not self.db.settings().get("asked_radar"):
            # uma vez: demandas aceitas antes desta versão que ninguém mexeu passam a andar sozinhas
            self.db.set_settings({"asked_radar": True})
            for r in self.db.all(
                "SELECT t.id FROM tasks t JOIN team_requests r ON r.task_id = t.id AND r.dir = 'in' "
                "WHERE r.status = 'accepted' AND t.rec_auto = 0 AND t.due_date IS NOT NULL "
                "AND t.updated_at = t.created_at"
            ):
                self._by_date(r["id"], True, today)
        for r in self.db.all(
            "SELECT id, due_date FROM tasks WHERE rec_auto = 2 AND recurrence_id IS NULL "
            "AND completed_at IS NULL AND archived = 0 AND due_date IS NOT NULL"
        ):
            if not self._far(r["due_date"], today):
                self._by_date(r["id"], today=today)

    def move_task(self, tid: int, column_id: int, index: int | None = None) -> dict:
        """Move para a coluna (na posição `index`; sem índice, vai para o fim).

        Entrar numa coluna "Feito" conclui e dá XP; sair dela desfaz.
        """
        task = self.task(tid)
        dest = self.column(column_id)
        src = self.column(task["column_id"])
        ids = [
            r["id"]
            for r in self.db.all(
                "SELECT id FROM tasks WHERE column_id = ? AND archived = 0 AND id != ? ORDER BY position, id",
                (column_id, tid),
            )
        ]
        ids.insert(len(ids) if index is None else max(0, min(index, len(ids))), tid)
        with self.db.tx() as c:
            for pos, i in enumerate(ids):
                c.execute("UPDATE tasks SET position = ? WHERE id = ?", (pos, i))
            c.execute(
                "UPDATE tasks SET column_id = ?, updated_at = ? WHERE id = ?",
                (column_id, now_iso(), tid),
            )
            if dest["id"] != src["id"]:  # mudou de coluna: daqui em diante não anda mais sozinha
                c.execute("UPDATE tasks SET rec_auto = 0 WHERE id = ?", (tid,))
            if dest["kind"] == "waiting" and not task["waiting_since"]:
                c.execute("UPDATE tasks SET waiting_since = ? WHERE id = ?", (today_iso(), tid))
            elif src["kind"] == "waiting" and dest["kind"] not in ("waiting", "done"):
                c.execute("UPDATE tasks SET waiting_since = NULL WHERE id = ?", (tid,))
        reward = None
        if dest["kind"] == "done" and not task["completed_at"]:
            reward = self._complete(tid, src["kind"])
            if task["recurrence_id"]:
                self.generate_recurring()  # entregou: a próxima já aparece no Radar
        elif dest["kind"] != "done" and task["completed_at"]:
            self._uncomplete(tid)
        out = self.task(tid)
        if reward:
            out["reward"] = reward
        return out

    def complete_task(self, tid: int) -> dict:
        done = self.column_of_kind("done")
        if done is None:
            done = self.create_column("Feito", "#26de81", "✅", "done")
        return self.move_task(tid, done["id"], 0)

    def reopen_task(self, tid: int, column_id: int | None = None) -> dict:
        target = column_id or self.default_column()["id"]
        return self.move_task(tid, target, 0)

    def delete_task(self, tid: int) -> None:
        self.task(tid)
        with self.db.tx() as c:
            c.execute("DELETE FROM tasks WHERE id = ?", (tid,))

    def archive_task(self, tid: int, archived: bool = True) -> dict:
        with self.db.tx() as c:
            if archived:
                c.execute("UPDATE tasks SET archived = 1 WHERE id = ?", (tid,))
            else:
                c.execute("UPDATE tasks SET archived = 0, removed_at = NULL WHERE id = ?", (tid,))
        return self.task(tid)

    # ------------------------------------------------------------ removidas (lixeira)
    def remove_task(self, tid: int) -> dict:
        """Tira do quadro, mas guarda em "Removidas" (dá para restaurar)."""
        self.task(tid)
        with self.db.tx() as c:
            c.execute(
                "UPDATE tasks SET archived = 1, removed_at = ? WHERE id = ?", (now_iso(), tid)
            )
        return self.task(tid)

    def restore_task(self, tid: int) -> dict:
        return self.archive_task(tid, False)

    def removed_tasks(self) -> list[dict]:
        rows = self.db.all(
            "SELECT * FROM tasks WHERE removed_at IS NOT NULL ORDER BY removed_at DESC, id DESC"
        )
        return self._hydrate(rows)

    def purge_removed(self, ids: list[int] | None = None) -> int:
        """Exclui de vez. Sem `ids`, esvazia todas as removidas."""
        sql = "DELETE FROM tasks WHERE removed_at IS NOT NULL"
        args: tuple = ()
        if ids is not None:
            ids = [int(i) for i in ids]
            if not ids:
                return 0
            sql += f" AND id IN ({','.join('?' * len(ids))})"
            args = tuple(ids)
        with self.db.tx() as c:
            return c.execute(sql, args).rowcount

    # ------------------------------------------------------------ fim do dia
    _OPEN_TODAY = (
        "FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.archived = 0 "
        "AND t.completed_at IS NULL AND c.kind IN ('normal', 'radar') "
        "AND (t.plan_date IS NULL OR t.plan_date <= :d) AND (t.plan_date <= :d OR t.due_date <= :d)"
    )

    def day_balance(self, today: date | None = None) -> dict:
        """O que foi feito hoje e o que ficou (mesma regra da coluna Hoje)."""
        d = (today or date.today()).isoformat()
        left = self._hydrate(
            self.db.all(
                f"SELECT t.* {self._OPEN_TODAY} ORDER BY t.due_date, t.priority DESC", {"d": d}
            )
        )
        done = self._hydrate(
            self.db.all(
                "SELECT * FROM tasks WHERE removed_at IS NULL AND substr(completed_at, 1, 10) = ? "
                "ORDER BY completed_at",
                (d,),
            )
        )
        late = [t for t in left if t["due_date"] and t["due_date"] < d]
        return {"date": d, "done": done, "left": left, "late": len(late)}

    def postpone_today(self, today: date | None = None) -> dict:
        """Joga o que ficou de hoje para o próximo dia útil (data planejada; o prazo não muda)."""
        day = today or date.today()
        nxt = next_workday(day)
        d = day.isoformat()
        with self.db.tx() as c:
            ids = [r[0] for r in c.execute(f"SELECT t.id {self._OPEN_TODAY}", {"d": d})]
            c.executemany(
                "UPDATE tasks SET plan_date = ?, updated_at = ? WHERE id = ?",
                [(nxt.isoformat(), now_iso(), i) for i in ids],
            )
        self.log_event("eod", day)
        return {"moved": len(ids), "to": nxt.isoformat(), "reward": self.game_reward()}

    # ------------------------------------------------------------ relatório / exportação
    def done_tasks(self) -> list[dict]:
        """Todas as concluídas (inclusive as que já saíram do quadro), menos as removidas."""
        rows = self.db.all(
            "SELECT t.*, c.kind AS col_kind, c.name AS col_name FROM tasks t "
            "JOIN columns c ON c.id = t.column_id "
            "WHERE t.removed_at IS NULL AND t.completed_at IS NOT NULL "
            "ORDER BY t.completed_at DESC"
        )
        return self._hydrate(rows)

    def report(self, days: int | None = None, today: date | None = None) -> dict:
        """Tudo para exportar: Hoje, Pendente, Radar, Aguardando e Concluídas (dos últimos
        `days` dias; sem `days`, todas). Removidas ficam de fora."""
        day = today or date.today()
        d = day.isoformat()
        since = (day - timedelta(days=days - 1)).isoformat() if days else None
        rows = self.db.all(
            "SELECT t.*, c.kind AS col_kind, c.name AS col_name FROM tasks t "
            "JOIN columns c ON c.id = t.column_id WHERE t.removed_at IS NULL "
            "AND (t.archived = 0 OR t.completed_at IS NOT NULL) "
            "ORDER BY t.due_date IS NULL, t.due_date, t.due_time, t.priority DESC, t.position"
        )
        tasks = self._hydrate(rows)

        def for_today(t: dict) -> bool:
            p, du = t["plan_date"], t["due_date"]
            if p and p > d:
                return False
            return bool((p and p <= d) or (du and du <= d))

        open_ = [t for t in tasks if not t["completed_at"] and t["col_kind"] != "done"]
        hoje = [t for t in open_ if t["col_kind"] in ("normal", "radar") and for_today(t)]
        hoje_ids = {t["id"] for t in hoje}
        pend = [t for t in open_ if t["col_kind"] == "normal" and t["id"] not in hoje_ids]
        radar = [t for t in open_ if t["col_kind"] == "radar" and t["id"] not in hoje_ids]
        waiting = [t for t in open_ if t["waiting_since"]]
        done = sorted(
            (
                t
                for t in tasks
                if t["completed_at"] and (not since or t["completed_at"][:10] >= since)
            ),
            key=lambda t: t["completed_at"],
            reverse=True,
        )
        on_time = sum(1 for t in done if t["due_date"] and t["completed_at"][:10] <= t["due_date"])
        return {
            "generated_at": now_iso(),
            "today": d,
            "days": days,
            "since": since,
            "groups": [
                {"key": "today", "name": "Hoje", "emoji": "☀️", "tasks": hoje},
                {"key": "pending", "name": "Pendente", "emoji": "📌", "tasks": pend},
                {"key": "radar", "name": "Radar", "emoji": "📡", "tasks": radar},
                {"key": "waiting", "name": "Aguardando", "emoji": "⏳", "tasks": waiting},
                {"key": "done", "name": "Concluído", "emoji": "✅", "tasks": done},
            ],
            "stats": {
                "open": len(open_),
                "late": sum(1 for t in open_ if t["due_date"] and t["due_date"] < d),
                "done": len(done),
                "on_time": on_time,
                "xp": sum(int(t.get("xp") or 0) for t in done),
            },
        }

    def duplicate_task(self, tid: int) -> dict:
        t = self.task(tid)
        data = {k: t[k] for k in TASK_FIELDS - {"done_note"}}
        data["title"] = t["title"] + " (cópia)"
        data["checklist"] = [{"text": i["text"], "done": False} for i in t["checklist"]]
        col = self.column(t["column_id"])
        data["column_id"] = t["column_id"] if col["kind"] != "done" else self.default_column()["id"]
        data["tags"] = [g["name"] for g in t["tags"]]
        return self.create_task(data)

    def archive_old_done(self, days: int) -> int:
        limit = (datetime.now() - timedelta(days=days)).isoformat(timespec="minutes")
        with self.db.tx() as c:
            cur = c.execute(
                "UPDATE tasks SET archived = 1 WHERE archived = 0 AND completed_at IS NOT NULL "
                "AND completed_at < ? AND column_id IN (SELECT id FROM columns WHERE kind = 'done')",
                (limit,),
            )
        return cur.rowcount

    # ------------------------------------------------------------ conclusão e XP
    def _complete(self, tid: int, from_kind: str | None = None) -> dict:
        self.timer_stop(tid)  # concluiu: o cronômetro dela para
        t = self.task(tid)
        before = self.progress()
        today = date.today()
        xp = gm.task_xp(
            t["priority"],
            t["due_date"],
            today,
            checklist_items=len(t["checklist"]),
            waited=bool(t["waiting_since"]),
        )
        stamp = now_iso()
        coins = gm.task_coins(xp)
        with self.db.tx() as c:
            c.execute("UPDATE tasks SET completed_at = ? WHERE id = ?", (stamp, tid))
            c.execute(
                "INSERT INTO xp_log (task_id, xp, reason, at) VALUES (?, ?, 'concluída', ?)",
                (tid, xp, stamp),
            )
            c.execute(
                "INSERT INTO coin_log (amount, reason, task_id, at) VALUES (?, 'tarefa', ?, ?)",
                (coins, tid, stamp),
            )
            c.execute("DELETE FROM reminders WHERE task_id = ? AND sent_at IS NULL", (tid,))
            c.execute("UPDATE tasks SET remind_paused = NULL WHERE id = ?", (tid,))
        after = self.progress()
        ti = today.isoformat()
        was_for_today = (t["due_date"] or "9") <= ti or t["plan_date"] == ti
        today_zero = was_for_today and not self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE archived = 0 AND completed_at IS NULL "
            "AND (due_date <= ? OR plan_date = ?)",
            (ti, ti),
        )
        if today_zero:
            self.log_event("today_zero", today)
        game = self.game_reward(today, today_zero)
        return {
            **game,
            "coins": coins + game["coins"],
            "xp": xp,
            "on_time": bool(t["due_date"] and today.isoformat() <= t["due_date"]),
            "level_up": after["level"]["level"] > before["level"]["level"],
            "level": after["level"],
            "streak": after["streak"],
        }

    def _uncomplete(self, tid: int) -> None:
        t = self.task(tid)
        if t["recurrence_id"]:  # reabriu (ou Ctrl+Z): a próxima que nasceu ao concluir sai
            self._rec_drop_next(t["recurrence_id"], t["completed_at"] or "")
            if t["rec_day"]:  # tinha contado para a semana da entrega: volta para o dia dela
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE tasks SET due_date = rec_day, rec_day = NULL WHERE id = ?", (tid,)
                    )
        got = self.db.scalar("SELECT COALESCE(SUM(xp), 0) FROM xp_log WHERE task_id = ?", (tid,))
        coins = self.db.scalar(
            "SELECT COALESCE(SUM(amount), 0) FROM coin_log WHERE task_id = ?", (tid,)
        )
        with self.db.tx() as c:
            if coins:  # devolve os ossinhos da tarefa (o saldo pode ficar menor, nunca some item)
                c.execute(
                    "INSERT INTO coin_log (amount, reason, task_id, at) VALUES (?, 'reaberta', ?, ?)",
                    (-coins, tid, now_iso()),
                )
            c.execute("UPDATE tasks SET completed_at = NULL WHERE id = ?", (tid,))
            if got:
                c.execute(
                    "INSERT INTO xp_log (task_id, xp, reason, at) VALUES (?, ?, 'reaberta', ?)",
                    (tid, -got, now_iso()),
                )

    # ======================================================== lembretes
    def add_reminder(self, tid: int, remind_at: str) -> dict:
        self.task(tid)
        try:
            at = datetime.fromisoformat(remind_at).isoformat(timespec="minutes")
        except (TypeError, ValueError) as exc:
            raise Invalid("data/hora do lembrete inválida") from exc
        with self.db.tx() as c:
            c.execute("INSERT INTO reminders (task_id, remind_at) VALUES (?, ?)", (tid, at))
            c.execute("UPDATE tasks SET remind_paused = NULL WHERE id = ?", (tid,))
        return self.task(tid)

    def delete_reminder(self, rid: int) -> None:
        with self.db.tx() as c:
            c.execute("DELETE FROM reminders WHERE id = ?", (rid,))

    def snooze(self, tid: int, minutes: int | str, base: datetime | None = None) -> dict:
        """Adia: minutos, "tomorrow" (na hora do resumo) ou "none" (sem hora: só o 🔕 no cartão)."""
        if minutes == "none":
            self.task(tid)
            with self.db.tx() as c:
                c.execute("UPDATE tasks SET remind_paused = ? WHERE id = ?", (now_iso(), tid))
            return self.task(tid)
        return self.add_reminder(tid, self.snooze_time(minutes, base))

    def snooze_time(self, minutes: int | str, base: datetime | None = None) -> str:
        if minutes == "tomorrow":
            hh, _, mm = str(self.db.settings().get("summary_time") or "09:00").partition(":")
            return (
                f"{(date.today() + timedelta(days=1)).isoformat()}T{int(hh):02d}:{int(mm or 0):02d}"
            )
        try:
            n = max(1, int(minutes))
        except (TypeError, ValueError) as exc:
            raise Invalid("tempo para adiar inválido") from exc
        at = max(base or datetime.now(), datetime.now()) + timedelta(minutes=n)
        return at.isoformat(timespec="minutes")

    def postpone_reminder(self, rid: int, minutes: int | str) -> dict:
        """Adia um lembrete que ainda não tocou (na ficha): conta a partir da hora dele."""
        r = self.db.one("SELECT * FROM reminders WHERE id = ? AND sent_at IS NULL", (rid,))
        if not r:
            raise NotFound("esse lembrete já tocou ou foi apagado")
        out = self.snooze(r["task_id"], minutes, datetime.fromisoformat(r["remind_at"]))
        self.delete_reminder(rid)
        return self.task(out["id"])

    def resume_reminder(self, tid: int) -> dict:
        """Tira o "adiado sem hora" sem marcar outro lembrete."""
        self.task(tid)
        with self.db.tx() as c:
            c.execute("UPDATE tasks SET remind_paused = NULL WHERE id = ?", (tid,))
        return self.task(tid)

    # ======================================================== recorrências
    def recurrences(self) -> list[dict]:
        rows = self.db.all("SELECT * FROM recurrences ORDER BY active DESC, title")
        today = date.today()
        for r in rows:
            r["rule"] = json.loads(r["rule"])
            r["tags"] = json.loads(r["tags"] or "[]")
            r["checklist"] = json.loads(r["checklist"] or "[]")
            r["rule_text"] = rec.describe(r["rule"])
            start = date.fromisoformat(r["start_date"])
            after = (
                max(today - timedelta(days=1), date.fromisoformat(r["last_date"]))
                if r["last_date"]
                else today - timedelta(days=1)
            )
            nxt = rec.next_after(r["rule"], start, after) if r["active"] else None
            # a próxima pode já estar no Quadro (nasce antes do dia): vale a data dela
            made = r["active"] and self.db.scalar(
                "SELECT MIN(due_date) FROM tasks WHERE recurrence_id = ? AND completed_at IS NULL "
                "AND archived = 0 AND due_date >= ?",
                (r["id"], today.isoformat()),
            )
            r["next_date"] = made or (nxt.isoformat() if nxt else None)
            r["open_tasks"] = self.db.scalar(
                "SELECT COUNT(*) FROM tasks WHERE recurrence_id = ? AND completed_at IS NULL AND archived = 0",
                (r["id"],),
            )
        return rows

    def recurrence(self, rid: int) -> dict:
        for r in self.recurrences():
            if r["id"] == rid:
                return r
        raise NotFound("recorrência não encontrada")

    def _rec_fields(self, data: dict) -> dict:
        out = {}
        if "title" in data:
            title = (data["title"] or "").strip()
            if not title:
                raise Invalid("a recorrência precisa de um título")
            out["title"] = title[:300]
        if "notes" in data:
            out["notes"] = (data["notes"] or "")[:20000]
        if "rule" in data:
            try:
                out["rule"] = json.dumps(rec.validate(data["rule"] or {}))
            except rec.RuleError as exc:
                raise Invalid(str(exc)) from exc
        if "start_date" in data:
            out["start_date"] = _check_date(data["start_date"], "início") or today_iso()
        if "column_id" in data:
            out["column_id"] = int(data["column_id"]) if data["column_id"] else None
        if "priority" in data:
            out["priority"] = int(data["priority"])
        if "agenda" in data:
            if data["agenda"] not in AGENDAS:
                raise Invalid("agenda inválida (me ou area)")
            out["agenda"] = data["agenda"]
        if "effort" in data:
            if data["effort"] not in gm.EFFORT_XP:
                raise Invalid("esforço inválido")
            out["effort"] = data["effort"]
        if "due_time" in data:
            out["due_time"] = _check_time(data["due_time"])
        if "lead_days" in data:
            out["lead_days"] = max(0, min(60, int(data["lead_days"] or 0)))
        if "tags" in data:
            out["tags"] = json.dumps(
                [str(t).lstrip("#") for t in data["tags"] or []], ensure_ascii=False
            )
        if "checklist" in data:
            out["checklist"] = json.dumps(
                [{"text": str(i.get("text", "")), "done": False} for i in data["checklist"] or []],
                ensure_ascii=False,
            )
        if "active" in data:
            out["active"] = int(bool(data["active"]))
        return out

    def create_recurrence(self, data: dict) -> dict:
        data = {"start_date": today_iso(), **data}
        if "rule" not in data:
            raise Invalid("escolha como a tarefa se repete")
        fields = self._rec_fields({"title": data.get("title", ""), **data})
        if "lead_days" not in data and self._rec_spaced(json.loads(fields["rule"])):
            fields["lead_days"] = REC_NEAR
        fields["created_at"] = now_iso()
        # não cria tarefas para datas anteriores ao início
        start = date.fromisoformat(fields["start_date"])
        fields["last_date"] = (start - timedelta(days=1)).isoformat()
        with self.db.tx() as c:
            cur = c.execute(
                f"INSERT INTO recurrences ({', '.join(fields)}) VALUES ({', '.join('?' * len(fields))})",
                tuple(fields.values()),
            )
        if data.get("task_id"):  # veio do "Repetir" da ficha: o próprio cartão é a primeira vez
            self._rec_adopt(cur.lastrowid, int(data["task_id"]))
        self.generate_recurring()
        return self.recurrence(cur.lastrowid)

    def update_recurrence(self, rid: int, data: dict) -> dict:
        self.recurrence(rid)
        fields = self._rec_fields(data)
        if fields:
            with self.db.tx() as c:
                c.execute(
                    f"UPDATE recurrences SET {', '.join(f'{k} = ?' for k in fields)} WHERE id = ?",
                    (*fields.values(), rid),
                )
            self._rec_drop_next(rid)  # a próxima nasce de novo, já com a regra nova
            if {"rule", "start_date", "due_time"} & fields.keys():
                # o cartão que era da pessoa (veio do "Repetir") não é apagado: só muda de data
                row = self.db.one(
                    "SELECT id FROM tasks WHERE recurrence_id = ? AND rec_auto = 2 "
                    "AND completed_at IS NULL AND archived = 0",
                    (rid,),
                )
                if row:
                    self._rec_adopt(rid, row["id"], keep=False)
        self.generate_recurring()
        return self.recurrence(rid)

    def delete_recurrence(self, rid: int, delete_open: bool = False) -> None:
        self._rec_drop_next(rid)
        with self.db.tx() as c:
            if delete_open:
                c.execute(
                    "DELETE FROM tasks WHERE recurrence_id = ? AND completed_at IS NULL", (rid,)
                )
            c.execute("DELETE FROM recurrences WHERE id = ?", (rid,))

    def skip_occurrence(self, rid: int, day: str, create: bool = False) -> dict:
        """Tira uma data da recorrência (o tracejado some do Calendário).

        Com `create`, a data vira tarefa de verdade agora (aparece no Quadro, ligada à recorrência).
        """
        r = self.recurrence(rid)
        try:
            d = date.fromisoformat(day)
        except (TypeError, ValueError) as exc:
            raise Invalid("data inválida") from exc
        rule = dict(r["rule"])
        rule["skip"] = sorted({*(rule.get("skip") or []), d.isoformat()})
        rule = rec.validate(rule)
        with self.db.tx() as c:
            c.execute("UPDATE recurrences SET rule = ? WHERE id = ?", (json.dumps(rule), rid))
        task = None
        if create:
            row = self.db.one(
                "SELECT id FROM tasks WHERE recurrence_id = ? AND due_date = ?",
                (rid, d.isoformat()),
            )
            task = (
                self.task(row["id"])
                if row
                else self._rec_task(
                    self.db.one("SELECT * FROM recurrences WHERE id = ?", (rid,)), d
                )
            )
        return {"recurrence": self.recurrence(rid), "task": task}

    @staticmethod
    def _rec_spaced(rule: dict) -> bool:
        """Repetição espaçada: a próxima aparece no Radar. Quase diária só entra no Quadro perto do dia."""
        f = rule.get("freq")
        if f == "daily":
            return int(rule.get("interval") or 1) > 3
        if f == "weekly":
            return int(rule.get("interval") or 1) > 1 or len(rule.get("weekdays") or []) <= 3
        return f != "weekdays"

    def _rec_adopt(self, rid: int, tid: int, keep: bool = True) -> bool:
        """Liga um cartão que já existe à recorrência, na próxima data dela. Antes o "Repetir" criava
        outro cartão, e o que estava no Radar ficava sem prazo: nunca ia para Pendente nem para Hoje.

        rec_auto = 2: anda sozinho do Radar, como o 1, mas nunca é apagado (é da pessoa)."""
        r = self.recurrence(rid)
        t = self.db.one(
            "SELECT t.*, c.kind FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.id = ?",
            (tid,),
        )
        if not t or t["completed_at"] or t["archived"] or t["recurrence_id"] not in (None, rid):
            return False
        start, day = date.fromisoformat(r["start_date"]), None
        if keep and t["due_date"]:  # o prazo que ele já tem é uma das datas: fica (mesmo atrasado)
            due = date.fromisoformat(t["due_date"])
            day = due if rec.occurrences(r["rule"], start, due, due) else None
        after = max(start, date.today()) - timedelta(days=1)
        while not day:
            after = rec.next_after(r["rule"], start, after)
            if not after:
                return False
            if not self.db.one(
                "SELECT id FROM tasks WHERE recurrence_id = ? AND due_date = ? AND id != ?",
                (rid, after.isoformat(), tid),
            ):
                day = after
        with self.db.tx() as c:
            c.execute(
                "UPDATE tasks SET recurrence_id = ?, due_date = ?, due_time = COALESCE(?, due_time), "
                "pin_date = NULL, rec_auto = ?, updated_at = ? WHERE id = ?",
                (
                    rid,
                    day.isoformat(),
                    r["due_time"],
                    2 if t["kind"] == "radar" else 0,
                    now_iso(),
                    tid,
                ),
            )
            c.execute("UPDATE recurrences SET last_date = ? WHERE id = ?", (day.isoformat(), rid))
        return True

    def _rec_relink(self) -> None:
        """Uma vez só: cartões do Radar que ficaram soltos pelo "Repetir" antigo (mesmo título, sem
        prazo, criados antes da recorrência) passam a ser a próxima vez dela."""
        if self.db.settings().get("rec_linked"):
            return
        self.db.set_settings({"rec_linked": True})
        for r in self.db.all("SELECT * FROM recurrences WHERE active = 1"):
            lost = self.db.one(
                "SELECT t.id FROM tasks t JOIN columns c ON c.id = t.column_id WHERE c.kind = 'radar' "
                "AND t.archived = 0 AND t.completed_at IS NULL AND t.recurrence_id IS NULL "
                "AND t.due_date IS NULL AND t.title = ? AND t.created_at <= ? ORDER BY t.id DESC LIMIT 1",
                (r["title"], r["created_at"]),
            )
            if not lost:
                continue
            self._rec_drop_next(r["id"])  # a cópia que ninguém mexeu sai: fica um cartão só
            if not self.db.one(
                "SELECT id FROM tasks WHERE recurrence_id = ? AND completed_at IS NULL AND archived = 0",
                (r["id"],),
            ):
                self._rec_adopt(r["id"], lost["id"])

    def _rec_drop_next(self, rid: int, after: str = "") -> None:
        """Apaga a próxima que nasceu sozinha no Radar e ninguém mexeu (regra mudou, pausou, reabriu)."""
        today = date.today()
        row = self.db.one(
            "SELECT id, due_date FROM tasks WHERE recurrence_id = ? AND rec_auto = 1 AND archived = 0 "
            "AND completed_at IS NULL AND due_date > ? AND updated_at = created_at AND created_at >= ? "
            "AND NOT EXISTS (SELECT 1 FROM reminders x WHERE x.task_id = tasks.id) "
            "AND NOT EXISTS (SELECT 1 FROM time_log x WHERE x.task_id = tasks.id)",
            (rid, today.isoformat(), after),
        )
        if not row:
            return
        back = min(today, date.fromisoformat(row["due_date"]) - timedelta(days=1))
        with self.db.tx() as c:
            c.execute("DELETE FROM tasks WHERE id = ?", (row["id"],))
            c.execute("UPDATE recurrences SET last_date = ? WHERE id = ?", (back.isoformat(), rid))

    def _rec_next(self, r: dict, today: date) -> dict | None:
        """Põe no Radar a PRÓXIMA data de uma recorrente espaçada (só uma por vez)."""
        rule = json.loads(r["rule"])
        radar = self.column_of_kind("radar")
        if not radar or not self._rec_spaced(rule):
            return None
        # tem uma aberta, ou a próxima foi removida de propósito: espera
        if self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE recurrence_id = ? AND completed_at IS NULL "
            "AND (archived = 0 OR (removed_at IS NOT NULL AND due_date >= ?))",
            (r["id"], today.isoformat()),
        ):
            return None
        after = max(today, date.fromisoformat(r["last_date"])) if r["last_date"] else today
        d = rec.next_after(rule, date.fromisoformat(r["start_date"]), after)
        if not d or d > today + timedelta(days=REC_AHEAD):
            return None
        t = None
        if not self.db.one(
            "SELECT id FROM tasks WHERE recurrence_id = ? AND due_date = ?",
            (r["id"], d.isoformat()),
        ):
            t = self._rec_task({**r, "column_id": radar["id"]}, d)
        with self.db.tx() as c:
            c.execute("UPDATE recurrences SET last_date = ? WHERE id = ?", (d.isoformat(), r["id"]))
            if t:  # status vazio = nunca mexeu; no farol conta como "A fazer"
                c.execute("UPDATE tasks SET rec_auto = 1, status = '' WHERE id = ?", (t["id"],))
        return self.task(t["id"]) if t else None

    def _rec_promote(self, today: date) -> None:
        """Radar → Pendente quando falta pouco. Quem foi arrastada pela pessoa (rec_auto = 0) fica onde está."""
        radar = self.column_of_kind("radar")
        if not radar:
            return
        for t in self.db.all(
            "SELECT t.id, t.due_date, r.lead_days, r.column_id AS dest FROM tasks t "
            "LEFT JOIN recurrences r ON r.id = t.recurrence_id WHERE (t.rec_auto = 1 OR t.recurrence_id IS NOT NULL) "
            "AND t.rec_auto > 0 "
            "AND t.completed_at IS NULL AND t.archived = 0 AND t.due_date IS NOT NULL AND t.column_id = ?",
            (radar["id"],),
        ):
            lead = REC_NEAR if t["lead_days"] is None else t["lead_days"]
            if date.fromisoformat(t["due_date"]) - timedelta(days=lead) > today:
                continue
            dest = t["dest"] and self.db.one(
                "SELECT id FROM columns WHERE id = ? AND archived = 0", (t["dest"],)
            )
            self.move_task(t["id"], dest["id"] if dest else self.default_column()["id"])

    def _rec_this_week(self, today: date) -> None:
        """Semanal feita antes da semana dela conta para a semana em que foi feita, e a do dia certo volta.

        A do Radar já nasce com a data da semana seguinte: arrastar para Hoje e concluir deixava essa
        data como concluída também. Se esta semana já tem a dela, a pessoa adiantou de propósito: fica.
        """
        for t in self.db.all(
            "SELECT t.id, t.due_date, t.completed_at, t.recurrence_id AS rid, r.rule FROM tasks t "
            "JOIN recurrences r ON r.id = t.recurrence_id WHERE t.completed_at IS NOT NULL "
            "AND t.removed_at IS NULL AND t.due_date > ? ORDER BY t.due_date",
            (today.isoformat(),),
        ):
            rule = json.loads(t["rule"])
            if rule.get("freq") != "weekly" or int(rule.get("interval") or 1) != 1:
                continue
            day = date.fromisoformat(t["completed_at"][:10])
            sunday = day - timedelta(days=(day.weekday() + 1) % 7)
            saturday = sunday + timedelta(days=6)
            if t["due_date"] <= saturday.isoformat() or self.db.one(
                "SELECT id FROM tasks WHERE recurrence_id = ? AND id != ? AND due_date BETWEEN ? AND ?",
                (t["rid"], t["id"], sunday.isoformat(), saturday.isoformat()),
            ):
                continue
            self._rec_drop_next(t["rid"])  # a de daqui a duas semanas, que nasceu no lugar dela
            with self.db.tx() as c:
                c.execute(
                    "UPDATE tasks SET due_date = ?, rec_day = ? WHERE id = ?",
                    (day.isoformat(), t["due_date"], t["id"]),
                )
                c.execute(
                    "UPDATE recurrences SET last_date = ? WHERE id = ?", (day.isoformat(), t["rid"])
                )

    def _rec_task(self, r: dict, d: date) -> dict:
        col_id = r["column_id"]
        if not col_id or not self.db.one(
            "SELECT id FROM columns WHERE id = ? AND archived = 0", (col_id,)
        ):
            col_id = self.default_column()["id"]
        return self.create_task(
            {
                "title": r["title"],
                "notes": r["notes"],
                "priority": r["priority"],
                "agenda": r.get("agenda") or "me",
                "due_date": d.isoformat(),
                "due_time": r["due_time"],
                "checklist": json.loads(r["checklist"] or "[]"),
                "tags": json.loads(r["tags"] or "[]"),
                "column_id": col_id,
                "recurrence_id": r["id"],
            }
        )

    def generate_recurring(self, today: date | None = None) -> list[dict]:
        """Cria as tarefas das recorrências que já "chegaram" (data - antecedência <= hoje).

        Se o computador ficou desligado e passaram várias datas, cria só a mais recente das
        perdidas (fica atrasada), para não encher o quadro de repetições.
        As espaçadas já mostram a próxima no Radar, e ela vai para Pendente `lead_days` antes.
        """
        today = today or date.today()
        created = []
        self._rec_relink()
        self._rec_this_week(today)
        self._rec_promote(today)
        self._by_date_all(today)
        for r in self.db.all("SELECT * FROM recurrences WHERE active = 1"):
            rule = json.loads(r["rule"])
            start = date.fromisoformat(r["start_date"])
            last = (
                date.fromisoformat(r["last_date"]) if r["last_date"] else start - timedelta(days=1)
            )
            horizon = today + timedelta(days=r["lead_days"])
            dates = rec.occurrences(rule, start, last + timedelta(days=1), horizon)
            if not dates:
                nxt = self._rec_next(r, today)
                if nxt:
                    created.append(nxt)
                continue
            missed = [d for d in dates if d < today]
            todo = ([missed[-1]] if missed else []) + [d for d in dates if d >= today]
            for d in todo:
                exists = self.db.one(
                    "SELECT id FROM tasks WHERE recurrence_id = ? AND due_date = ?",
                    (r["id"], d.isoformat()),
                )
                if exists:
                    continue
                created.append(self._rec_task(r, d))
            with self.db.tx() as c:
                c.execute(
                    "UPDATE recurrences SET last_date = ? WHERE id = ?",
                    (dates[-1].isoformat(), r["id"]),
                )
        return created

    # ======================================================== calendário
    def calendar(self, start: str, end: str, month: str | None = None) -> dict:
        out = self._calendar(start, end)
        sd, ed = date.fromisoformat(out["start"]), date.fromisoformat(out["end"])
        out["holidays"] = hol.between(sd, ed)
        out["events"] = self.cal_events_between(sd, ed)
        if month and re.fullmatch(r"\d{4}-\d{2}", month):
            y, m = int(month[:4]), int(month[5:])
            if 1 <= m <= 12:
                out["month"] = hol.month_summary(y, m, date.fromisoformat(today_iso()))
                first = date(y, m, 1)
                last = (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
                out["month"]["holidays"] = hol.between(first, last)
        return out

    def _calendar(self, start: str, end: str) -> dict:
        s, e = _check_date(start, "início"), _check_date(end, "fim")
        if not s or not e:
            raise Invalid("informe o período")
        rows = self.db.all(
            "SELECT * FROM tasks WHERE archived = 0 AND ("
            "(due_date BETWEEN ? AND ?) OR (plan_date BETWEEN ? AND ?) OR "
            "(completed_at IS NOT NULL AND substr(completed_at, 1, 10) BETWEEN ? AND ? AND due_date IS NULL AND plan_date IS NULL))",
            (s, e, s, e, s, e),
        )
        tasks = self._hydrate(rows)
        projected = []
        sd, ed = date.fromisoformat(s), date.fromisoformat(e)
        for r in self.db.all("SELECT * FROM recurrences WHERE active = 1"):
            rule = json.loads(r["rule"])
            start_d = date.fromisoformat(r["start_date"])
            last = (
                date.fromisoformat(r["last_date"])
                if r["last_date"]
                else start_d - timedelta(days=1)
            )
            for d in rec.occurrences(rule, start_d, max(sd, last + timedelta(days=1)), ed):
                projected.append(
                    {
                        "recurrence_id": r["id"],
                        "title": r["title"],
                        "date": d.isoformat(),
                        "due_time": r["due_time"],
                        "priority": r["priority"],
                        "agenda": r.get("agenda") or "me",
                    }
                )
        unscheduled = self._hydrate(
            self.db.all(
                "SELECT t.* FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.archived = 0 "
                "AND t.completed_at IS NULL AND t.due_date IS NULL AND t.plan_date IS NULL "
                "AND c.kind != 'done' ORDER BY c.position, t.position"
            )
        )
        return {
            "tasks": tasks,
            "projected": projected,
            "unscheduled": unscheduled,
            "start": s,
            "end": e,
        }

    # ======================================================== eventos do Calendário
    # Compromisso, evento, aniversário ou data especial: só aparece no Calendário (não vai para o
    # Quadro nem dá XP). Agenda = me | area | world (Datas comemorativas). Pode repetir e avisar antes.
    EVENT_KINDS = {"appt", "event", "bday", "date"}
    EVENT_AGENDAS = {"me", "area", "world"}
    EVENT_REPEATS = {"", "weekly", "monthly", "yearly"}
    EVENT_REMINDS = {0, 15, 30, 60, 120, 1440, 2880, 10080}

    def _event(self, eid: int) -> dict:
        row = self.db.one("SELECT * FROM cal_events WHERE id = ?", (eid,))
        if not row:
            raise NotFound("evento não encontrado")
        return row

    def _event_clean(self, data: dict, partial: bool = False) -> dict:
        out: dict = {}
        if "title" in data or not partial:
            out["title"] = str(data.get("title") or "").strip()[:200]
            if not out["title"]:
                raise Invalid("escreva o nome do evento")
        if "kind" in data or not partial:
            out["kind"] = data.get("kind") or "event"
            if out["kind"] not in self.EVENT_KINDS:
                raise Invalid("tipo de evento desconhecido")
        if "date" in data or not partial:
            out["date"] = _check_date(data.get("date"), "data")
            if not out["date"]:
                raise Invalid("escolha a data")
        for k in ("time", "end_time"):
            if k in data:
                out[k] = _check_time(data.get(k) or None)
        if "agenda" in data or not partial:
            out["agenda"] = data.get("agenda") or "me"
            if out["agenda"] not in self.EVENT_AGENDAS:
                raise Invalid("agenda desconhecida")
        if "repeat" in data or not partial:
            out["repeat"] = data.get("repeat") or ""
            if out["repeat"] not in self.EVENT_REPEATS:
                raise Invalid("repetição desconhecida")
        if "remind" in data:
            v = data.get("remind")
            out["remind"] = None if v in (None, "", "none") else int(v)
            if out["remind"] is not None and out["remind"] not in self.EVENT_REMINDS:
                raise Invalid("lembrete inválido")
        if "notes" in data:
            out["notes"] = str(data.get("notes") or "")[:2000]
        return out

    def cal_event_create(self, data: dict) -> dict:
        v = self._event_clean(data)
        v.setdefault("time", None)
        v.setdefault("end_time", None)
        v.setdefault("remind", None)
        v.setdefault("notes", "")
        now = now_iso()
        with self.db.tx() as c:
            eid = c.execute(
                "INSERT INTO cal_events (title, kind, date, time, end_time, agenda, repeat, remind, notes, "
                "created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    v["title"],
                    v["kind"],
                    v["date"],
                    v["time"],
                    v["end_time"],
                    v["agenda"],
                    v["repeat"],
                    v["remind"],
                    v["notes"],
                    now,
                    now,
                ),  # fmt: skip
            ).lastrowid
        return self._event(eid)

    def cal_event_update(self, eid: int, data: dict) -> dict:
        self._event(eid)
        v = self._event_clean(data, partial=True)
        if v:
            v["updated_at"] = now_iso()
            sets = ", ".join(f"{k} = ?" for k in v)
            with self.db.tx() as c:
                c.execute(f"UPDATE cal_events SET {sets} WHERE id = ?", (*v.values(), eid))
                c.execute("DELETE FROM sent_notices WHERE key LIKE ?", (f"evt:{eid}:%",))
        return self._event(eid)

    def cal_event_remove(self, eid: int) -> dict:
        ev = self._event(eid)
        with self.db.tx() as c:
            c.execute("DELETE FROM cal_events WHERE id = ?", (eid,))
        return ev

    @staticmethod
    def event_dates(ev: dict, start: date, end: date) -> list[date]:
        """Dias em que o evento acontece entre start e end (repetição a partir da data dele)."""
        first = date.fromisoformat(ev["date"])
        rep = ev.get("repeat") or ""
        out: list[date] = []
        if not rep:
            return [first] if start <= first <= end else []
        if rep == "weekly":
            d = (
                first
                if first >= start
                else first + timedelta(days=((start - first).days + 6) // 7 * 7)
            )
            while d <= end:
                out.append(d)
                d += timedelta(days=7)
            return out
        y, m = max(first, start).year, max(first, start).month
        if rep == "yearly":
            m = first.month
            y = max(first, start).year - 1
        while True:
            if rep == "monthly":
                last = (date(y, m, 1) + timedelta(days=32)).replace(day=1) - timedelta(days=1)
                d = date(y, m, min(first.day, last.day))  # dia 31 cai no último dia do mês
                m += 1
                if m > 12:
                    y, m = y + 1, 1
            else:
                try:
                    d = date(y, first.month, first.day)
                except ValueError:  # 29/02 em ano que não tem
                    d = date(y, 2, 28)
                y += 1
            if d > end:
                return out
            if d >= start and d >= first:
                out.append(d)

    def cal_events_between(self, start: date, end: date) -> list[dict]:
        out = []
        for ev in self.db.all("SELECT * FROM cal_events ORDER BY time IS NOT NULL, time, id"):
            for d in self.event_dates(ev, start, end):
                out.append({**ev, "day": d.isoformat()})
        return out

    # ======================================================== hoje
    def today_view(self) -> dict:
        today = today_iso()
        rows = self.db.all(
            "SELECT t.* FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.archived = 0 AND ("
            "(t.completed_at IS NULL AND c.kind != 'done' AND (t.due_date <= ? OR t.plan_date <= ?))"
            " OR substr(t.completed_at, 1, 10) = ?) ORDER BY t.completed_at IS NOT NULL, "
            "t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.priority DESC, t.position",
            (today, today, today),
        )
        tasks = self._hydrate(rows)
        overdue = [
            t for t in tasks if not t["completed_at"] and t["due_date"] and t["due_date"] < today
        ]
        done = [t for t in tasks if t["completed_at"]]
        pending = [t for t in tasks if not t["completed_at"] and t not in overdue]
        upcoming = self._hydrate(
            self.db.all(
                "SELECT t.* FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.archived = 0 "
                "AND t.completed_at IS NULL AND c.kind != 'done' AND t.due_date > ? AND t.due_date <= ? "
                "ORDER BY t.due_date, t.due_time",
                (today, (date.today() + timedelta(days=7)).isoformat()),
            )
        )
        nudge = self.db.settings()["waiting_nudge_days"]
        limit = (date.today() - timedelta(days=nudge)).isoformat()
        waiting = self._hydrate(
            self.db.all(
                "SELECT t.* FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.archived = 0 "
                "AND t.completed_at IS NULL AND t.waiting_since IS NOT NULL AND t.waiting_since <= ? "
                "ORDER BY t.waiting_since",
                (limit,),
            )
        )
        return {
            "date": today,
            "overdue": overdue,
            "pending": pending,
            "done": done,
            "upcoming": upcoming,
            "waiting_stale": waiting,
        }

    # ======================================================== progresso
    def progress(self) -> dict:
        total = self.db.scalar("SELECT COALESCE(SUM(xp), 0) FROM xp_log") or 0
        days = {
            date.fromisoformat(r["d"])
            for r in self.db.all(
                "SELECT DISTINCT substr(completed_at, 1, 10) AS d FROM tasks WHERE completed_at > ?",
                (self.db.settings().get("game_reset_at") or "",),
            )
        }
        weekends = bool(self.db.settings().get("weekend_streak"))
        return {
            "level": gm.level_info(max(0, total)),
            "streak": gm.streak(days, date.today(), weekends),
            "best_streak": self._best_streak(days, weekends),
        }

    @staticmethod
    def _best_streak(days: set[date], weekends: bool) -> int:
        best = 0
        for d in days:
            best = max(best, gm.streak(days, d, weekends))
        return best

    def reset_game(self, at: str | None = None) -> str:
        """Recomeça nível, XP, ossinhos e sequência do zero. Devolve o nome da cópia de segurança.

        Tarefas, Anotações, cachorro, itens comprados e conquistas ficam (as conquistas apagadas
        voltariam na hora, pagando ossinhos, porque contam as tarefas antigas).
        `at` = hora do recomeço da equipe: quem só atualizar dias depois mantém o que ganhou desde lá."""
        at = at or datetime.now().isoformat(timespec="seconds")
        copy = self.db.backup_named(f"antes-de-zerar-{datetime.now():%Y-%m-%d-%H%M%S-%f}")
        with self.db.tx() as c:
            for table, col in (("xp_log", "xp"), ("coin_log", "amount")):
                c.execute(f"DELETE FROM {table} WHERE at < ?", (at,))
                # tarefa antiga reaberta depois do recomeço: sobrou só o desconto
                c.execute(
                    f"DELETE FROM {table} WHERE task_id IN "
                    f"(SELECT task_id FROM {table} WHERE task_id IS NOT NULL GROUP BY task_id HAVING SUM({col}) < 0)"
                )
            # compra feita com ossinhos de antes não pode deixar o saldo devendo
            c.execute("DELETE FROM coin_log WHERE reason = 'compra'")
        self.db.set_settings({"game_reset_at": at, "pet_look": 0})
        return copy.name

    def lost_coins(self) -> dict:
        """Ossinhos que a pessoa tinha quando o ranking foi zerado e ainda não recuperou.

        A conta sai da cópia feita antes de zerar: tudo o que ganhou menos o que gastou até ali. O que
        ganhou depois do recomeço já está no saldo de hoje, então não entra (não paga duas vezes)."""
        st = self.db.settings()
        back = set(st.get("coins_back") or [])
        files = sorted((self.db.file.parent / "backups").glob("antes-de-zerar-*.db"))
        total, found = 0, []
        for i, f in enumerate(files):
            if f.name in back:
                continue
            try:
                # a hora do recomeço desta cópia está na cópia seguinte (ou no banco de agora)
                at = st.get("game_reset_at") if f == files[-1] else self._reset_at_in(files[i + 1])
                con = sqlite3.connect(f"{f.resolve().as_uri()}?mode=ro&immutable=1", uri=True)
                try:
                    # compras depois do recomeço saíram do extrato ao zerar: descontadas aqui
                    n = con.execute(
                        "SELECT COALESCE(SUM(amount), 0) FROM coin_log WHERE at < ? OR reason = 'compra'",
                        (at or "9",),
                    ).fetchone()[0]
                finally:
                    con.close()
            except (sqlite3.Error, OSError):
                log.warning("cópia %s não abriu", f.name, exc_info=True)
                continue
            found.append(f.name)
            total += max(0, int(n or 0))
        return {"amount": total, "files": found}

    @staticmethod
    def _reset_at_in(file) -> str:
        con = sqlite3.connect(f"{file.resolve().as_uri()}?mode=ro&immutable=1", uri=True)
        try:
            row = con.execute("SELECT value FROM settings WHERE key = 'game_reset_at'").fetchone()
        finally:
            con.close()
        return json.loads(row[0]) if row else ""

    def recover_coins(self) -> dict:
        """Devolve uma vez só. Fica fora do ranking, do XP e da retrospectiva (motivo 'recuperado')."""
        lost = self.lost_coins()
        if lost["amount"] <= 0:
            raise Invalid("não há ossinhos para recuperar")
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO coin_log (amount, reason, at) VALUES (?, 'recuperado', ?)",
                (lost["amount"], now_iso()),
            )
        self.db.set_settings(
            {"coins_back": [*(self.db.settings().get("coins_back") or []), *lost["files"]]}
        )
        return {**self.pet(), "recovered": lost["amount"]}

    def game_card(self) -> dict:
        """Conquistas e números do jogo para a equipe ver (Ranking › pessoa › Conquistas). Só contagens."""
        s, p, q = self.stats(), self.progress(), self.db.scalar
        dated = s["on_time"] + s["late_done"]
        return {
            "ach": {r["code"]: r["unlocked_at"][:10] for r in self.db.all("SELECT code, unlocked_at FROM achievements")},
            "xp": p["level"]["xp"],
            "best_streak": p["best_streak"],
            "done": s["done_total"],
            "on_time": round(100 * s["on_time"] / dated) if dated else None,
            "active_days": s["active_days"],
            "items": s["items"],
            "challenges": s["challenges"],
            "missions": q("SELECT COUNT(*) FROM challenges WHERE code LIKE 'd\\_%' ESCAPE '\\' AND code != 'd_all'") or 0,
            "chests": q("SELECT COUNT(*) FROM challenges WHERE code = 'chest'") or 0,
            "wallet": self.wallet(),
            "since": (q("SELECT MIN(created_at) FROM tasks") or "")[:10],
        }  # fmt: skip

    def stats(self) -> dict:
        today = today_iso()
        q = self.db.scalar
        level = self.progress()
        return {
            "done_total": q("SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL") or 0,
            "done_today": q(
                "SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) = ?", (today,)
            )
            or 0,
            "on_time": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND due_date IS NOT NULL "
                "AND substr(completed_at, 1, 10) <= due_date"
            )
            or 0,
            "big_done": q("SELECT COUNT(*) FROM xp_log WHERE xp >= 50") or 0,
            "waiting_done": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND waiting_since IS NOT NULL"
            )
            or 0,
            "recurring_done": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND recurrence_id IS NOT NULL"
            )
            or 0,
            "streak": level["streak"],
            "level": level["level"]["level"],
            "active_days": q(
                "SELECT COUNT(DISTINCT substr(completed_at, 1, 10)) FROM tasks "
                "WHERE completed_at IS NOT NULL"
            )
            or 0,
            "early_done": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL "
                "AND substr(completed_at, 12, 5) < '09:00'"
            )
            or 0,
            "late_done": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND due_date IS NOT NULL "
                "AND substr(completed_at, 1, 10) > due_date"
            )
            or 0,
            "big_checklist": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL "
                "AND json_array_length(checklist) >= 10"
            )
            or 0,
            "area_done": q(
                "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND agenda = 'area'"
            )
            or 0,
            "eod": q("SELECT COUNT(*) FROM events WHERE kind = 'eod'") or 0,
            "exports": q("SELECT COUNT(*) FROM events WHERE kind = 'export'") or 0,
            "pet_named": int(bool(str(self.db.settings().get("pet_name") or "").strip())),
            "items": q("SELECT COUNT(*) FROM pet_items") or 0,
            "challenges": q(
                "SELECT COUNT(*) FROM challenges WHERE code NOT LIKE 'd\\_%' ESCAPE '\\' AND code != 'chest'"
            )
            or 0,  # missões do dia e baú ficam na mesma tabela, mas não são desafios
        }

    def check_achievements(self, today_zero: bool = False) -> list[dict]:
        have = {r["code"] for r in self.db.all("SELECT code FROM achievements")}
        new = gm.earned({**self.stats(), "today_zero": today_zero}) - have
        stamp = now_iso()
        out = []
        with self.db.tx() as c:
            for code in sorted(new):
                c.execute(
                    "INSERT INTO achievements (code, unlocked_at) VALUES (?, ?)", (code, stamp)
                )
                coins = gm.ach_coins(code)
                c.execute(
                    "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'conquista', ?, ?)",
                    (coins, code, stamp),
                )
                _, icon, name, desc = gm.ACH_BY_CODE[code]
                out.append({"code": code, "icon": icon, "name": name, "desc": desc, "coins": coins})
        return out

    # ======================================================== eventos, desafios, ossinhos
    def log_event(self, kind: str, day: date | None = None) -> None:
        d = (day or date.today()).isoformat()
        if kind == "today_zero" and self.db.scalar(
            "SELECT 1 FROM events WHERE kind = ? AND day = ?", (kind, d)
        ):
            return  # Hoje zerado conta uma vez por dia
        with self.db.tx() as c:
            c.execute("INSERT INTO events (kind, day, at) VALUES (?, ?, ?)", (kind, d, now_iso()))

    def _period_stats(self, start: date, end: date) -> dict:
        a, b = start.isoformat(), end.isoformat()
        q = self.db.scalar
        rng = "substr(completed_at, 1, 10) BETWEEN ? AND ?"
        days = [
            date.fromisoformat(r["d"])
            for r in self.db.all(f"SELECT DISTINCT substr(completed_at, 1, 10) AS d FROM tasks WHERE {rng}", (a, b))
        ]  # fmt: skip
        return {
            "done": q(f"SELECT COUNT(*) FROM tasks WHERE {rng}", (a, b)) or 0,
            "on_time": q(
                f"SELECT COUNT(*) FROM tasks WHERE {rng} AND due_date IS NOT NULL "
                "AND substr(completed_at, 1, 10) <= due_date",
                (a, b),
            )
            or 0,
            "waiting": q(
                f"SELECT COUNT(*) FROM tasks WHERE {rng} AND waiting_since IS NOT NULL", (a, b)
            )
            or 0,
            "zero_days": q(
                "SELECT COUNT(DISTINCT day) FROM events WHERE kind = 'today_zero' AND day BETWEEN ? AND ?",
                (a, b),
            )
            or 0,
            "weekdays": sum(1 for d in days if d.weekday() < 5),
        }

    def challenges(self, today: date | None = None) -> list[dict]:
        """Desafios do período atual, com progresso; os completos voltam no próximo período."""
        day = today or date.today()
        done = {
            (r["code"], r["period"]): r["done_at"] for r in self.db.all("SELECT * FROM challenges")
        }
        times = {}
        for r in self.db.all("SELECT code, COUNT(*) AS n FROM challenges GROUP BY code"):
            times[r["code"]] = r["n"]
        cache: dict[str, dict] = {}
        out = []
        for code, kind, icon, name, desc, key, goal, coins in gm.CHALLENGES:
            period, start, end = gm.period_range(kind, day)
            if period not in cache:
                cache[period] = self._period_stats(start, end)
            value = cache[period][key]
            out.append({
                "code": code, "kind": kind, "icon": icon, "name": name, "desc": desc,
                "goal": goal, "value": min(value, goal), "coins": coins, "period": period,
                "resets": (end + timedelta(days=1)).isoformat(),
                "done_at": done.get((code, period)), "times": times.get(code, 0),
            })  # fmt: skip
        return out

    def check_challenges(self, today: date | None = None) -> list[dict]:
        new = []
        stamp = now_iso()
        for ch in self.challenges(today):
            if ch["done_at"] or ch["value"] < ch["goal"]:
                continue
            with self.db.tx() as c:
                c.execute(
                    "INSERT OR IGNORE INTO challenges (code, period, done_at) VALUES (?, ?, ?)",
                    (ch["code"], ch["period"], stamp),
                )
                c.execute(
                    "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'desafio', ?, ?)",
                    (ch["coins"], f"{ch['code']}:{ch['period']}", stamp),
                )
            new.append({**ch, "done_at": stamp, "times": ch["times"] + 1})
        return new

    def xmas_gift(self, today: date | None = None) -> list[dict]:
        """Presente de Natal: ossinhos uma vez por Natal (dezembro até 6/1), para todos comprarem a roupa da época.
        Motivo 'presente': fora do ranking, do XP e da retrospectiva."""
        d = today or date.today()
        if "natal" not in petmod.seasons(d) or os.environ.get(
            "TRACK_NO_GIFT"
        ):  # os testes contam ossinhos exatos
            return []
        year = d.year if d.month == 12 else d.year - 1
        if self.db.settings().get("xmas_gift") == year:
            return []
        self.db.set_settings({"xmas_gift": year})
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'presente', ?, ?)",
                (petmod.XMAS_GIFT, f"natal-{year}", now_iso()),
            )
        return [
            {
                "icon": "🎁",
                "name": "Presente de Natal",
                "desc": "Ossinhos para escolher uma roupa de Natal na loja da casinha",
                "coins": petmod.XMAS_GIFT,
            }
        ]

    def game_reward(self, today: date | None = None, today_zero: bool = False) -> dict:
        """Confere desafios e conquistas depois de qualquer ação que conte para eles."""
        ch = self.check_challenges(today)
        ms = self.check_missions(today)
        ach = self.check_achievements(today_zero)
        gifts = self.xmas_gift(today)
        coins = sum(c["coins"] for c in ch + ms + gifts) + sum(a["coins"] for a in ach)
        return {
            "gifts": gifts,
            "challenges": ch,
            "missions": ms,
            "achievements": ach,
            "coins": coins,
            "wallet": self.wallet(),
        }

    # ======================================================== missões do dia
    def _day_stats(self, day: date) -> dict:
        d = day.isoformat()

        def q(where: str) -> int:
            sql = f"SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) = ? AND {where}"
            return self.db.scalar(sql, (d,)) or 0

        return {
            "done": q("1"),
            "high": q("priority = 2"),
            "on_time": q("due_date IS NOT NULL AND substr(completed_at, 1, 10) <= due_date"),
            "early": q("substr(completed_at, 12, 2) < '11'"),
            "rescue": q("due_date IS NOT NULL AND due_date < substr(completed_at, 1, 10)"),
            "waiting": q("waiting_since IS NOT NULL"),
            "area": q("agenda = 'area'"),
            "zero": self.db.scalar(
                "SELECT COUNT(*) FROM events WHERE kind = 'today_zero' AND day = ?", (d,)
            ) or 0,
            "created": self.db.scalar(
                "SELECT COUNT(*) FROM tasks WHERE substr(created_at, 1, 10) = ? AND recurrence_id IS NULL",
                (d,),
            ) or 0,
            "xp": self.db.scalar(
                "SELECT COALESCE(SUM(xp), 0) FROM xp_log WHERE substr(at, 1, 10) = ?", (d,)
            ) or 0,
            "notes": self.db.scalar(
                "SELECT COUNT(*) FROM notebook WHERE removed_at IS NULL AND substr(updated_at, 1, 10) = ?",
                (d,),
            ) or 0,
        }  # fmt: skip

    def _possible_missions(self, day: date) -> set[str]:
        d = day.isoformat()
        base = (
            "SELECT COUNT(*) FROM tasks t JOIN columns c ON c.id = t.column_id "
            "WHERE t.archived = 0 AND t.removed_at IS NULL AND t.completed_at IS NULL "
            "AND c.kind IN ('normal', 'radar')"
        )

        def n(extra: str = "", args: tuple = ()) -> int:
            return self.db.scalar(f"{base} {extra}", args) or 0

        out = set()
        if n() >= 5:
            out.add("many_open")
        if n("AND t.priority = 2"):
            out.add("high_open")
        if n("AND t.due_date IS NOT NULL") >= 2:
            out.add("due_open")
        if datetime.now().hour < 10 or day != date.today():
            out.add("morning")
        if n("AND t.due_date < ?", (d,)):
            out.add("late_open")
        if n("AND (t.plan_date <= ? OR t.due_date <= ?)", (d, d)):
            out.add("today_open")
        if n("AND t.waiting_since IS NOT NULL"):
            out.add("waiting_open")
        if n("AND t.agenda = 'area'") >= 2:
            out.add("area_open")
        return out

    def missions(self, today: date | None = None) -> dict:
        """As 3 missões do dia (sorteadas na primeira vez que o dia é pedido e guardadas)."""
        day = today or date.today()
        key = day.isoformat()
        saved = self.db.settings().get("missions_day") or {}
        if saved.get("day") != key or not saved.get("codes"):
            codes = gm.pick_missions(day, self._possible_missions(day))
            self.db.set_settings({"missions_day": {"day": key, "codes": codes}})
        else:
            codes = [c for c in saved["codes"] if c in gm.MISSION_BY_CODE]
        stats = self._day_stats(day)
        done = {r["code"]: r["done_at"] for r in self.db.all(
            "SELECT code, done_at FROM challenges WHERE period = ? AND code LIKE 'd\\_%' ESCAPE '\\'", (key,))}  # fmt: skip
        items = []
        for code in codes:
            _, icon, name, desc, stat, goal, coins, _need = gm.MISSION_BY_CODE[code]
            items.append({"code": code, "icon": icon, "name": name, "desc": desc, "goal": goal,
                          "value": min(stats[stat], goal), "coins": coins, "done_at": done.get(code)})  # fmt: skip
        return {"day": key, "items": items, "bonus": gm.MISSION_BONUS, "bonus_at": done.get("d_all"),
                "all_done": bool(items) and all(i["done_at"] for i in items)}  # fmt: skip

    def check_missions(self, today: date | None = None) -> list[dict]:
        m = self.missions(today)
        new, stamp = [], now_iso()
        for it in m["items"]:
            if it["done_at"] or it["value"] < it["goal"]:
                continue
            self._pay_mission(it["code"], m["day"], it["coins"], stamp)
            it["done_at"] = stamp
            new.append({**it, "kind": "mission"})
        if m["items"] and all(i["done_at"] for i in m["items"]) and not m["bonus_at"]:
            self._pay_mission("d_all", m["day"], gm.MISSION_BONUS, stamp)
            new.append({"code": "d_all", "icon": "🌟", "name": "Missões do dia completas",
                        "desc": "As 3 missões de hoje", "coins": gm.MISSION_BONUS, "kind": "mission"})  # fmt: skip
        return new

    def _pay_mission(self, code: str, day: str, coins: int, stamp: str) -> None:
        with self.db.tx() as c:
            got = c.execute(
                "INSERT OR IGNORE INTO challenges (code, period, done_at) VALUES (?, ?, ?)",
                (code, day, stamp),
            ).rowcount
            if got:
                c.execute(
                    "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'missão', ?, ?)",
                    (coins, f"{code}:{day}", stamp),
                )

    # ======================================================== baú semanal
    @staticmethod
    def _week_start(d: date) -> date:
        return d - timedelta(days=(d.weekday() + 1) % 7)  # domingo

    def _weekdays_done(self, start: date, end: date) -> int:
        days = self.db.all(
            "SELECT DISTINCT substr(completed_at, 1, 10) AS d FROM tasks "
            "WHERE substr(completed_at, 1, 10) BETWEEN ? AND ?",
            (start.isoformat(), end.isoformat()),
        )
        return sum(1 for r in days if date.fromisoformat(r["d"]).weekday() < 5)

    def chest(self, today: date | None = None) -> dict:
        """Baú da semana passada (dom-sáb): abre se teve entrega em CHEST_DAYS dias úteis."""
        day = today or date.today()
        cur = self._week_start(day)
        last = cur - timedelta(days=7)
        row = self.db.one(
            "SELECT done_at FROM challenges WHERE code = 'chest' AND period = ?",
            (last.isoformat(),),
        )
        got = self._weekdays_done(last, cur - timedelta(days=1))
        saved = self.db.settings().get("chest_last") or {}
        return {
            "week": last.isoformat(), "week_end": (cur - timedelta(days=1)).isoformat(),
            "days": got, "goal": gm.CHEST_DAYS, "ready": got >= gm.CHEST_DAYS and not row,
            "opened_at": row["done_at"] if row else None,
            "last": saved if saved.get("week") == last.isoformat() else None,
            "this_week": self._weekdays_done(cur, day), "next": (cur + timedelta(days=7)).isoformat(),
        }  # fmt: skip

    def chest_open(self, today: date | None = None, rnd: random.Random | None = None) -> dict:
        ch = self.chest(today)
        if ch["opened_at"]:
            raise Invalid("o baú desta semana já foi aberto")
        if not ch["ready"]:
            raise Invalid(f"o baú abre com entregas em {gm.CHEST_DAYS} dias úteis da semana")
        rnd = rnd or random.Random()
        owned = set(self.owned_items())
        rare = sorted(petmod.CHEST_ONLY - owned)
        stamp = now_iso()
        if rare and rnd.random() < 0.5:
            item = rnd.choice(rare)
            prize = {"week": ch["week"], "kind": "item", "item": item, "name": petmod.ITEMS[item][2],
                     "slot": petmod.ITEMS[item][1]}  # fmt: skip
        else:
            coins = rnd.choice(gm.CHEST_COINS) if rare else 150
            prize = {"week": ch["week"], "kind": "coins", "coins": coins}
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO challenges (code, period, done_at) VALUES ('chest', ?, ?)",
                (ch["week"], stamp),
            )
            if prize["kind"] == "item":
                c.execute(
                    "INSERT INTO pet_items (item, bought_at) VALUES (?, ?)", (prize["item"], stamp)
                )
            else:
                c.execute(
                    "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'baú', ?, ?)",
                    (prize["coins"], ch["week"], stamp),
                )
        self.db.set_settings({"chest_last": prize})
        return {"prize": prize, "chest": self.chest(today), "reward": self.game_reward(today)}

    # ======================================================== retrospectiva do mês
    def month_recap(self, ym: str | None = None, today: date | None = None) -> dict:
        day = today or date.today()
        try:
            y, m = (int(x) for x in (ym or day.strftime("%Y-%m")).split("-"))
            start = date(y, m, 1)
        except (ValueError, TypeError) as exc:
            raise Invalid("mês inválido (use AAAA-MM)") from exc
        end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        prev_s = (start - timedelta(days=1)).replace(day=1)
        return {
            "month": start.strftime("%Y-%m"),
            **self._recap(start, end, prev_s, day, 3),
        }

    def year_recap(self, year: int | None = None, today: date | None = None) -> dict:
        """O ano inteiro, com as entregas de cada mês."""
        day = today or date.today()
        y = year or day.year
        if not 2000 <= y <= 2100:
            raise Invalid("ano inválido")
        n = {r["m"]: r["n"] for r in self.db.all(
            "SELECT substr(completed_at, 1, 7) AS m, COUNT(*) AS n FROM tasks "
            "WHERE substr(completed_at, 1, 4) = ? GROUP BY m", (str(y),))}  # fmt: skip
        return {
            "year": y,
            "months": [n.get(f"{y}-{m:02d}", 0) for m in range(1, 13)],
            **self._recap(date(y, 1, 1), date(y, 12, 31), date(y - 1, 1, 1), day, 5),
        }

    def recap_window(self, today: date | None = None) -> dict:
        """Quando a retrospectiva fica à mostra: dos 2 últimos dias do mês aos 2 primeiros do seguinte.
        Valem os úteis também: se o mês vira no fim de semana, o período cresce para alcançá-los.
        `month` = mês da vez; `ready` = já é o último dia útil (hora de avisar e abrir sozinha)."""
        day = today or date.today()
        this = day.replace(day=1)
        end = (this + timedelta(days=32)).replace(day=1) - timedelta(days=1)

        def workday(d: date, step: int, n: int) -> date:  # o n-ésimo dia útil a partir de `d`
            while True:
                n -= hol.is_workday(d)
                if not n:
                    return d
                d += timedelta(days=step)

        if day <= max(this + timedelta(days=1), workday(this, 1, 2)):
            return {"month": (this - timedelta(days=1)).strftime("%Y-%m"), "ready": True}
        last = workday(end, -1, 1)
        if os.environ.get("TRACK_RECAP_JA"):  # simulado: mostra sem esperar o fim do mês
            last = min(last, day)
        if day >= min(last, end - timedelta(days=1), workday(end, -1, 2)):
            return {"month": this.strftime("%Y-%m"), "ready": day >= last}
        return {"month": None, "ready": False}

    def recap_month(self, today: date | None = None, ready: bool = True) -> str | None:
        """Mês da vez, se teve entrega. `ready` = só a partir do último dia útil."""
        w = self.recap_window(today)
        if not w["month"] or (ready and not w["ready"]):
            return None
        n = self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 7) = ?", (w["month"],)
        )
        return w["month"] if n else None

    BACK_DAYS = (
        7  # dias sem abrir para o cachorro dar as boas-vindas (feriado prolongado não chega nisso)
    )
    NEW_YEAR_DAYS = 15  # até que dia de janeiro vale o "Feliz ano novo"

    def welcome_back(self, last: str = "", today: date | None = None) -> dict:
        """A pessoa está com a janela à vista: anota o dia e diz se é hora das boas-vindas.
        `last` = última abertura que a tela conhecia, para quem ainda não tem `back_last` (até a 0.8.23)."""
        d = today or date.today()
        st = self.db.settings()
        if st.get("onboard"):  # primeiro acesso: ninguém está voltando
            return {"kind": None}
        test = bool(os.environ.get("TRACK_VOLTA_JA"))  # simulado: mostra sem esperar a data
        year = d.year + (test and d.month == 12)
        try:
            gone = (d - date.fromisoformat(st.get("back_last") or last)).days
        except ValueError:
            gone = 0
        fresh = (d.month == 1 and d.day <= self.NEW_YEAR_DAYS) or test
        kind = None
        if fresh and (st.get("back_year") or 0) < year:
            kind = "year"
        elif gone >= self.BACK_DAYS or (test and not self.__dict__.get("_back_shown")):
            kind = "away"
        self._back_shown = True
        new = {"back_last": d.isoformat(), **({"back_year": year} if kind == "year" else {})}
        if any(st.get(k) != v for k, v in new.items()):
            self.db.set_settings(new)
        if not st.get("back_popup", True) or st.get("notify_off"):
            kind = None
        return {"kind": kind, "year": year}

    def recap_due(self, today: date | None = None) -> dict:
        """Mês para abrir sozinho: uma vez, só com entregas, e desligável (`recap_popup`)."""
        st = self.db.settings()
        if not st.get("recap_popup", True) or st.get("notify_off"):
            return {"month": None}
        ym = self.recap_month(today)
        return {"month": ym if ym and (st.get("recap_seen") or "") < ym else None}

    def _recap(self, start: date, end: date, prev_s: date, day: date, top_tags: int) -> dict:
        partial = start <= day <= end
        if partial:
            end = day
        a, b = start.isoformat(), end.isoformat()
        rng = "substr(t.completed_at, 1, 10) BETWEEN ? AND ?"
        q = self.db.scalar
        done = q(f"SELECT COUNT(*) FROM tasks t WHERE {rng}", (a, b)) or 0
        with_due = (
            q(f"SELECT COUNT(*) FROM tasks t WHERE {rng} AND t.due_date IS NOT NULL", (a, b)) or 0
        )
        on_time = q(f"SELECT COUNT(*) FROM tasks t WHERE {rng} AND t.due_date IS NOT NULL "
                    "AND substr(t.completed_at, 1, 10) <= t.due_date", (a, b)) or 0  # fmt: skip
        best = self.db.one(
            f"SELECT substr(t.completed_at, 1, 10) AS d, COUNT(*) AS n FROM tasks t WHERE {rng} "
            "GROUP BY d ORDER BY n DESC, d LIMIT 1", (a, b))  # fmt: skip
        days = (
            q(
                f"SELECT COUNT(DISTINCT substr(t.completed_at, 1, 10)) FROM tasks t WHERE {rng}",
                (a, b),
            )
            or 0
        )
        xp = (
            q(
                "SELECT COALESCE(SUM(xp), 0) FROM xp_log WHERE substr(at, 1, 10) BETWEEN ? AND ?",
                (a, b),
            )
            or 0
        )
        coins = q("SELECT COALESCE(SUM(amount), 0) FROM coin_log WHERE amount > 0 AND reason NOT IN ('recuperado', 'presente') "
                  "AND substr(at, 1, 10) BETWEEN ? AND ?", (a, b)) or 0  # fmt: skip
        tags = self.db.all(
            f"SELECT g.name, g.color, COUNT(*) AS n FROM tasks t JOIN task_tags tt ON tt.task_id = t.id "
            f"JOIN tags g ON g.id = tt.tag_id WHERE {rng} GROUP BY g.id ORDER BY n DESC, g.name LIMIT ?", (a, b, top_tags))  # fmt: skip
        top = self.db.one(
            f"SELECT t.title, SUM(x.xp) AS xp FROM tasks t JOIN xp_log x ON x.task_id = t.id WHERE {rng} "
            "GROUP BY t.id ORDER BY xp DESC LIMIT 1", (a, b))  # fmt: skip
        area = q(f"SELECT COUNT(*) FROM tasks t WHERE {rng} AND t.agenda = 'area'", (a, b)) or 0
        per = "substr(done_at, 1, 10) BETWEEN ? AND ?"
        missions = q(f"SELECT COUNT(*) FROM challenges WHERE {per} AND code LIKE 'd\\_%' ESCAPE '\\' "
                     "AND code != 'd_all'", (a, b)) or 0  # fmt: skip
        challenges = q(f"SELECT COUNT(*) FROM challenges WHERE {per} AND code NOT LIKE 'd\\_%' ESCAPE '\\' "
                       "AND code != 'chest'", (a, b)) or 0  # fmt: skip
        ach = [gm.ACH_BY_CODE[r["code"]][1:3] for r in self.db.all(
            "SELECT code FROM achievements WHERE substr(unlocked_at, 1, 10) BETWEEN ? AND ? ORDER BY unlocked_at",
            (a, b)) if r["code"] in gm.ACH_BY_CODE]  # fmt: skip
        hour = self.db.one(
            "SELECT CAST(substr(t.completed_at, 12, 2) AS INTEGER) AS h, COUNT(*) AS n FROM tasks t "
            f"WHERE {rng} AND length(t.completed_at) > 12 GROUP BY h ORDER BY n DESC, h LIMIT 1", (a, b))  # fmt: skip
        done_on = {r["d"] for r in self.db.all(
            f"SELECT DISTINCT substr(t.completed_at, 1, 10) AS d FROM tasks t WHERE {rng}", (a, b))}  # fmt: skip
        off = {x["date"] for x in hol.between(start, end) if x["kind"] in ("national", "off")}
        run = best_run = 0  # dias seguidos com entrega (fim de semana e feriado não quebram)
        for i in range((end - start).days + 1):
            d = start + timedelta(days=i)
            if d.isoformat() in done_on:
                run += 1
                best_run = max(best_run, run)
            elif d.weekday() < 5 and d.isoformat() not in off:
                run = 0
        pages = (
            q(
                "SELECT COUNT(*) FROM notebook WHERE substr(created_at, 1, 10) BETWEEN ? AND ?",
                (a, b),
            )
            or 0
        )
        rows = self.db.all(
            f"SELECT t.title, t.checklist, t.priority, t.due_date, t.completed_at AS at FROM tasks t WHERE {rng} "
            "ORDER BY t.completed_at, t.id", (a, b))  # fmt: skip
        hours, week, per_day = [0] * 24, [0] * 7, {}  # semana começa no domingo
        checks = early = high = 0
        for r in rows:
            d = date.fromisoformat(r["at"][:10])
            week[(d.weekday() + 1) % 7] += 1
            per_day[r["at"][:10]] = per_day.get(r["at"][:10], 0) + 1
            if len(r["at"]) > 12:
                hours[int(r["at"][11:].split(":")[0]) % 24] += 1
            checks += sum(1 for c in json.loads(r["checklist"] or "[]") if c.get("done"))
            early += bool(r["due_date"] and r["at"][:10] < r["due_date"])
            high += r["priority"] == 2
        worked = q("SELECT COALESCE(SUM(seconds), 0) FROM time_log WHERE ended_at IS NOT NULL "
                   "AND substr(started_at, 1, 10) BETWEEN ? AND ?", (a, b)) or 0  # fmt: skip
        bought = [petmod.ITEMS[i][2] for i, at in sorted(self.owned_items().items(), key=lambda x: x[1])
                  if i in petmod.ITEMS and a <= at[:10] <= b]  # fmt: skip
        ends = (
            [{"title": r["title"], "d": r["at"][:10]} for r in (rows[0], rows[-1])]
            if len(rows) > 1
            else []
        )
        prev = q("SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) BETWEEN ? AND ?",
                 (prev_s.isoformat(), (start - timedelta(days=1)).isoformat())) or 0  # fmt: skip
        weekdays = sum(
            1 for i in range((end - start).days + 1) if (start + timedelta(days=i)).weekday() < 5
        )
        return {
            "start": a, "end": b, "partial": partial,
            "done": done, "prev_done": prev, "on_time": on_time, "with_due": with_due,
            "on_time_pct": round(100 * on_time / with_due) if with_due else None,
            "best_day": best, "active_days": days, "weekdays": weekdays, "xp": xp, "coins": coins,
            "tags": tags, "top_task": top, "area": area, "missions": missions,
            "challenges": challenges, "achievements": [{"icon": i, "name": n} for i, n in ach],
            "hours": hours, "week": week, "days": per_day, "checks": checks, "early": early, "high": high,
            "worked": worked, "bought": bought, "first": ends[0] if ends else None, "last": ends[1] if ends else None,
            "pages": pages, "hour": hour, "best_run": best_run, "level": self.progress()["level"],
        }  # fmt: skip

    def wallet(self) -> int:
        return self.db.scalar("SELECT COALESCE(SUM(amount), 0) FROM coin_log") or 0

    # ======================================================== mascote (casinha, loja, armário)
    def owned_items(self) -> dict[str, str]:
        """Itens comprados: {id: quando}."""
        rows = self.db.all("SELECT * FROM pet_items")
        return {r["item"].removeprefix(petmod.LATER): r["bought_at"] for r in rows}

    def pet(self) -> dict:
        st = self.db.settings()
        owned = self.owned_items()
        level = self.progress()["level"]["level"]
        first = self.db.scalar("SELECT MIN(created_at) FROM tasks")
        since = (first or now_iso())[:10]
        look = int(st.get("pet_look") or 0)
        dogs = self.dogs(st, level, set(owned))
        fire = self.fire()
        return {
            "fire": fire,
            "dog": next(d["id"] for d in dogs if d["active"]),
            "dogs": dogs,
            "max_dogs": petmod.MAX_DOGS,
            "name": st.get("pet_name") or "",
            "look": look if 1 <= look <= level or look == petmod.LOOK_BARE else 0,
            "outfit": petmod.clean_outfit(st.get("pet_outfit") or {}, set(owned)),
            "anim": bool(st.get("pet_anim", True)),
            "breed": st.get("pet_breed") if st.get("pet_breed") in petmod.BREED_KEYS else "vira",
            "color": st.get("pet_color") if st.get("pet_color") in petmod.COLOR_KEYS else "",
            "breeds": [{"key": k, "name": n} for k, n in petmod.BREEDS],
            "colors": [{"key": k, "name": n} for k, n in petmod.COLORS],
            "house": petmod.clean_house(st.get("pet_house")),
            "temper": st.get("pet_temper") if st.get("pet_temper") in petmod.TEMPERS else "surprise",
            "gender": st.get("pet_gender") if st.get("pet_gender") in petmod.GENDERS else "",
            "extra": petmod.clean_extra(st.get("pet_extra")),
            "coats": petmod.clean_coats(st.get("pet_coats")),
            "extra_opts": {
                "marks": [{"key": a, "name": b} for a, b in petmod.MARK_COLORS],
                "eyes": [{"key": a, "name": b} for a, b in petmod.EYE_COLORS],
                "collar": [{"key": a, "name": b} for a, b in petmod.COLLAR_COLORS],
                "tag": [{"key": a, "name": b} for a, b in petmod.COLLAR_TAGS],
            },
            "house_opts": {
                k: [{"key": a, "name": b, "item": petmod.HOUSE_PAID.get(a) if k == "style" else None,
                     "owned": k != "style" or a not in petmod.HOUSE_PAID or petmod.HOUSE_PAID[a] in owned}
                    for a, b in v]
                for k, v in (("style", petmod.HOUSE_STYLES), ("roof", petmod.HOUSE_ROOFS), ("wall", petmod.HOUSE_WALLS))
            },
            "level": level,
            "wallet": self.wallet(),
            "since": since,
            "days": (date.today() - date.fromisoformat(since)).days + 1,
            "slots": [{"key": k, "name": n} for k, n in petmod.SLOTS],
            "items": [
                {**i, "owned": i["id"] in owned, "full": i["price"],
                 "price": petmod.sale(i["price"], fire["pct"])}
                for i in petmod.catalog()
            ],
            "seasons": [petmod.SEASON_NAMES[k] for k in sorted(petmod.seasons(date.today()))],
            "coin_log": [{**r, "label": self._coin_label(r)} for r in self.db.all(
                "SELECT c.amount, c.reason, c.ref, c.at, t.title FROM coin_log c "
                "LEFT JOIN tasks t ON t.id = c.task_id ORDER BY c.id DESC LIMIT 15")],
        }  # fmt: skip

    @staticmethod
    def _coin_label(r: dict) -> str:
        ref = r.get("ref") or ""
        if r["reason"] == "conquista" and ref in gm.ACH_BY_CODE:
            return gm.ACH_BY_CODE[ref][2]
        if r["reason"] == "desafio" and ref.split(":")[0] in gm.CH_BY_CODE:
            return gm.CH_BY_CODE[ref.split(":")[0]][3]
        if r["reason"] == "compra" and ref in petmod.ITEMS:
            return petmod.ITEMS[ref][2]
        if r["reason"] == "missão":
            code = ref.split(":")[0]
            return "As 3 do dia" if code == "d_all" else gm.MISSION_BY_CODE.get(code, ("",) * 3)[2]
        if r["reason"] == "baú":
            return f"semana de {ref[8:10]}/{ref[5:7]}" if len(ref) == 10 else ""
        return r.get("title") or ""

    # ---- vários cachorros: XP, ossinhos, itens e casinha são de todos; aparência é de cada um
    def _dog_list(self, st: dict) -> tuple[list[dict], str]:
        """Lista crua, com o escolhido atualizado pelas configurações pet_* (que valem por cima)."""
        cur = str(st.get("pet_dog") or "1")
        raw = [dict(d) for d in st.get("pets") or [] if isinstance(d, dict) and d.get("id")]
        mine = {"id": cur, **{k: st.get(key) for k, (key, _) in petmod.DOG_FIELDS.items()}}
        if any(d["id"] == cur for d in raw):
            return [mine if d["id"] == cur else d for d in raw], cur
        return [mine, *raw], cur

    def dogs(
        self, st: dict | None = None, level: int | None = None, owned: set | None = None
    ) -> list[dict]:
        st = st or self.db.settings()
        level = level or self.progress()["level"]["level"]
        if owned is None:
            owned = set(self.owned_items())
        raw, cur = self._dog_list(st)
        house = {k: v for k, v in (st.get("pet_outfit") or {}).items() if k in petmod.SHARED_SLOTS}
        out = []
        for d in raw:
            look = int(d.get("look") or 0)
            wear = {
                k: v for k, v in (d.get("outfit") or {}).items() if k not in petmod.SHARED_SLOTS
            }
            out.append({
                "id": d["id"],
                "active": d["id"] == cur,
                "name": str(d.get("name") or "")[:24],
                "look": look if 1 <= look <= level or look == petmod.LOOK_BARE else 0,
                "outfit": petmod.clean_outfit({**wear, **house}, owned),
                "breed": d.get("breed") if d.get("breed") in petmod.BREED_KEYS else "vira",
                "color": d.get("color") if d.get("color") in petmod.COLOR_KEYS else "",
                "extra": petmod.clean_extra(d.get("extra")),
                "coats": petmod.clean_coats(d.get("coats")),
                "gender": d.get("gender") if d.get("gender") in petmod.GENDERS else "",
                "temper": d.get("temper") if d.get("temper") in petmod.TEMPERS else "surprise",
            })  # fmt: skip
        return out

    def _dress_pack(self) -> None:
        """Uma vez: a roupa comprada antes da 0.8.5 (vestia só um) vai para os outros cachorros.
        Só entra em lugar vazio: o que cada um já veste, ou a pessoa tirou, fica como está."""
        st = self.db.settings()
        if st.get("pets_dressed"):
            return
        dogs, cur = self._dog_list(st)
        dogs.sort(key=lambda d: d["id"] != cur)  # vale primeiro a roupa do escolhido
        wear: dict = {}
        for d in dogs:
            for slot, item in (d.get("outfit") or {}).items():
                if slot not in petmod.SHARED_SLOTS and item != "none":
                    wear.setdefault(slot, item)
        values: dict = {"pets_dressed": True}
        if len(dogs) > 1 and wear:
            dogs = [{**d, "outfit": {**wear, **(d.get("outfit") or {})}} for d in dogs]
            values["pets"] = dogs
            values["pet_outfit"] = next(d["outfit"] for d in dogs if d["id"] == cur)
        self.db.set_settings(values)

    def _dog_switch(self, dogs: list[dict], dog_id: str) -> None:
        """Grava a lista e põe este cachorro nas configurações pet_*. O cenário e os enfeites da casinha ficam."""
        new = next(d for d in dogs if d["id"] == dog_id)
        now = self.db.settings().get("pet_outfit") or {}
        house = {k: v for k, v in now.items() if k in petmod.SHARED_SLOTS}
        wear = {k: v for k, v in (new.get("outfit") or {}).items() if k not in petmod.SHARED_SLOTS}
        values = {
            key: new[k] if new.get(k) is not None else base
            for k, (key, base) in petmod.DOG_FIELDS.items()
        }
        self.db.set_settings(
            {**values, "pet_outfit": {**wear, **house}, "pets": dogs, "pet_dog": dog_id}
        )

    def dog_add(self) -> dict:
        dogs, _ = self._dog_list(self.db.settings())
        if len(dogs) >= petmod.MAX_DOGS:
            raise Invalid(f"a casinha comporta até {petmod.MAX_DOGS} cachorros")
        used = {d["id"] for d in dogs}
        dog_id = next(str(n) for n in range(1, 99) if str(n) not in used)
        # já chega diferente dos outros, para dar para ver quem é quem
        have = {d.get("breed") or "vira" for d in dogs}
        breed = next((k for k, _ in petmod.BREEDS if k not in have), "vira")
        dogs.append({"id": dog_id, "breed": breed})
        self._dog_switch(dogs, dog_id)
        return self.pet()

    def dog_use(self, dog_id: str) -> dict:
        dogs, cur = self._dog_list(self.db.settings())
        if not any(d["id"] == dog_id for d in dogs):
            raise NotFound("cachorro não encontrado")
        if dog_id != cur:
            self._dog_switch(dogs, dog_id)
        return self.pet()

    def dog_remove(self, dog_id: str) -> dict:
        dogs, cur = self._dog_list(self.db.settings())
        rest = [d for d in dogs if d["id"] != dog_id]
        if len(rest) == len(dogs):
            raise NotFound("cachorro não encontrado")
        if not rest:
            raise Invalid("é o único cachorro da casinha")
        if dog_id == cur:
            self._dog_switch(rest, rest[0]["id"])
        else:
            self.db.set_settings({"pets": rest})
        return self.pet()

    def pet_update(
        self,
        name: str | None = None,
        look: int | None = None,
        outfit: dict | None = None,
        breed: str | None = None,
        color: str | None = None,
        house: dict | None = None,
        extra: dict | None = None,
        temper: str | None = None,
        gender: str | None = None,
    ) -> dict:
        values: dict = {}
        if gender is not None:
            if gender not in petmod.GENDERS:
                raise Invalid("gênero desconhecido")
            values["pet_gender"] = gender
        if temper is not None:
            if temper not in petmod.TEMPERS:
                raise Invalid("jeito desconhecido")
            values["pet_temper"] = temper
        if extra is not None:
            if not isinstance(extra, dict):
                raise Invalid("cores inválidas")
            values["pet_extra"] = petmod.clean_extra(
                extra, petmod.clean_extra(self.db.settings().get("pet_extra"))
            )
        if house is not None:
            if not isinstance(house, dict):
                raise Invalid("casinha inválida")
            owned = set(self.owned_items())
            values["pet_house"] = petmod.clean_house(
                house, petmod.clean_house(self.db.settings().get("pet_house")), owned
            )
        if breed is not None:
            if breed not in petmod.BREED_KEYS:
                raise Invalid("raça desconhecida")
            values["pet_breed"] = breed
            st = self.db.settings()
            old = st.get("pet_breed") or "vira"
            if (
                breed != old
            ):  # guarda as cores desta raça e traz as da outra (nunca usada = cor típica)
                coats = petmod.clean_coats(st.get("pet_coats"))
                now = petmod.clean_extra(st.get("pet_extra"))
                kept = {k: now[k] for k in petmod.COAT_KEYS}
                coats[old] = {"color": st.get("pet_color") or "", **kept}
                new = coats.get(breed, {})
                values["pet_coats"] = petmod.clean_coats(coats)
                values["pet_color"] = new.get("color", "")
                own = {k: new.get(k, "") for k in petmod.COAT_KEYS}
                values["pet_extra"] = petmod.clean_extra({**own, **(extra or {})}, now)
        if color is not None:
            if color and color not in petmod.COLOR_KEYS:
                raise Invalid("cor desconhecida")
            values["pet_color"] = color
        if name is not None:
            name = name.strip()
            if len(name) > 24:
                raise Invalid("nome com no máximo 24 letras")
            values["pet_name"] = name
        if look is not None:
            level = self.progress()["level"]["level"]
            if int(look) != petmod.LOOK_BARE and not 0 <= int(look) <= level:
                raise Invalid("esse visual ainda está bloqueado")
            values["pet_look"] = int(look)
        if outfit is not None:
            owned = set(self.owned_items())
            values["pet_outfit"] = petmod.clean_outfit(outfit, owned)
        if values:
            self.db.set_settings(values)
        reward = self.game_reward()
        return {**self.pet(), "reward": reward}

    def fire(self, today: date | None = None) -> dict:
        """On fire: entregas de hoje dão desconto na loja. Criada e concluída em seguida não conta;
        reabrir tira da conta."""
        n = self.db.scalar(
            "SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) = ? AND removed_at IS NULL "
            "AND (julianday(completed_at) - julianday(created_at)) * 1440 >= ?",
            ((today or date.today()).isoformat(), FIRE_MIN),
        )  # fmt: skip
        return petmod.fire(n or 0)

    def pet_buy(self, item: str, shown: int | None = None) -> dict:
        it = petmod.ITEMS.get(item)
        if not it:
            raise NotFound("item não encontrado")
        _, slot, name, price, min_level = it
        if item in self.owned_items():
            raise Invalid("você já tem esse item")
        if item in petmod.CHEST_ONLY:
            raise Invalid(f"{name} só sai no baú semanal")
        season = petmod.SEASON_OF.get(item)
        if season and season not in petmod.seasons(date.today()):
            raise Invalid(f"{name} só aparece na época de {petmod.SEASON_NAMES[season]}")
        if self.progress()["level"]["level"] < min_level:
            raise Invalid(f"{name} libera no nível {min_level}")
        price = petmod.sale(price, self.fire()["pct"])
        if shown is not None and shown < price:  # virou o dia ou reabriu tarefa: não cobra surpresa
            raise Invalid(f"o desconto mudou: agora {name} custa {price} ossinhos")
        if self.wallet() < price:
            raise Invalid(f"faltam {price - self.wallet()} ossinhos para {name}")
        stamp = now_iso()
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO pet_items (item, bought_at) VALUES (?, ?)",
                (petmod.saved_as(item), stamp),
            )
            c.execute(
                "INSERT INTO coin_log (amount, reason, ref, at) VALUES (?, 'compra', ?, ?)",
                (-price, item, stamp),
            )
        if slot == "home":  # modelo de casinha: já troca
            return self.pet_update(house={"style": petmod.HOME_STYLE[item]})
        st = self.db.settings()
        if (
            slot not in petmod.SHARED_SLOTS
        ):  # roupa: os outros cachorros já vestem também (pedido do Edu)
            cur = str(st.get("pet_dog") or "1")
            others = [
                {**d, "outfit": {**(d.get("outfit") or {}), slot: item}}
                if isinstance(d, dict) and d.get("id") and d["id"] != cur
                else d
                for d in st.get("pets") or []
            ]
            if others:
                self.db.set_settings({"pets": others})
        outfit = {**(st.get("pet_outfit") or {}), slot: item}  # já veste
        return self.pet_update(outfit=outfit)

    def progress_page(self) -> dict:
        unlocked = {r["code"]: r["unlocked_at"] for r in self.db.all("SELECT * FROM achievements")}
        weeks = []
        monday = date.today() - timedelta(days=date.today().weekday())
        for i in range(11, -1, -1):
            ws = monday - timedelta(weeks=i)
            we = ws + timedelta(days=6)
            n = self.db.scalar(
                "SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) BETWEEN ? AND ?",
                (ws.isoformat(), we.isoformat()),
            )
            weeks.append({"week": ws.isoformat(), "done": n or 0})
        days = []
        for i in range(83, -1, -1):  # 12 semanas, para o "mapa de calor"
            d = date.today() - timedelta(days=i)
            n = self.db.scalar(
                "SELECT COUNT(*) FROM tasks WHERE substr(completed_at, 1, 10) = ?", (d.isoformat(),)
            )
            days.append({"date": d.isoformat(), "done": n or 0})
        recent = self.db.all(
            "SELECT x.xp, x.reason, x.at, t.title FROM xp_log x LEFT JOIN tasks t ON t.id = x.task_id "
            "ORDER BY x.id DESC LIMIT 15"
        )
        return {
            **self.progress(),
            "stats": self.stats(),
            "achievements": [
                {
                    "code": c,
                    "icon": i,
                    "name": n,
                    "desc": d,
                    "unlocked_at": unlocked.get(c),
                    "coins": gm.ach_coins(c),
                }
                for c, i, n, d in gm.ACHIEVEMENTS
            ],
            "challenges": self.challenges(),
            "missions": self.missions(),
            "chest": self.chest(),
            "wallet": self.wallet(),
            "weeks": weeks,
            "days": days,
            "recent_xp": recent,
            "recap": self.recap_month(ready=False),  # mês à mostra no alto do Progresso (ou nada)
        }

    # ======================================================== modelos de tarefa
    TEMPLATE_KEYS = {"title", "notes", "priority", "effort", "agenda", "size", "due_time",
                     "checklist", "tags", "due_in", "today", "radar"}  # fmt: skip

    def _tpl_data(self, data: dict) -> dict:
        out = {k: data[k] for k in self.TEMPLATE_KEYS & data.keys()}
        if not str(out.get("title") or "").strip():
            raise Invalid("o modelo precisa de um título para a tarefa")
        self._clean({k: v for k, v in out.items() if k in TASK_FIELDS})  # valida os campos
        if out.get("due_in") not in (None, ""):
            try:
                out["due_in"] = max(0, min(365, int(out["due_in"])))
            except (TypeError, ValueError) as exc:
                raise Invalid("prazo do modelo inválido (dias)") from exc
        else:
            out.pop("due_in", None)
        out["checklist"] = [{"text": str(i.get("text", ""))[:300]} for i in out.get("checklist") or []
                            if str(i.get("text", "")).strip()][:100]  # fmt: skip
        out["tags"] = [str(t)[:40] for t in out.get("tags") or []][:20]
        return out

    def _tpl_row(self, r: dict) -> dict:
        return {**r, "data": json.loads(r["data"] or "{}")}

    def templates(self) -> list[dict]:
        return [
            self._tpl_row(r) for r in self.db.all("SELECT * FROM templates ORDER BY position, id")
        ]

    def template(self, tid: int) -> dict:
        r = self.db.one("SELECT * FROM templates WHERE id = ?", (tid,))
        if not r:
            raise NotFound("modelo não encontrado")
        return self._tpl_row(r)

    def template_save(self, data: dict, tid: int | None = None) -> dict:
        name = str(data.get("name") or "").strip()[:80]
        body = self._tpl_data(data.get("data") or {})
        name = name or body["title"].strip()[:80]
        icon = str(data.get("icon") or "📋")[:8]
        dump = json.dumps(body, ensure_ascii=False)
        with self.db.tx() as c:
            if tid:
                self.template(tid)
                c.execute(
                    "UPDATE templates SET name = ?, icon = ?, data = ? WHERE id = ?",
                    (name, icon, dump, tid),
                )
            else:
                pos = (self.db.scalar("SELECT MAX(position) FROM templates") or 0) + 1
                tid = c.execute(
                    "INSERT INTO templates (name, icon, data, position, created_at) VALUES (?, ?, ?, ?, ?)",
                    (name, icon, dump, pos, now_iso()),
                ).lastrowid
        return self.template(tid)

    def template_from_task(self, task_id: int, name: str = "") -> dict:
        t = self.task(task_id)
        data = {
            k: t[k]
            for k in ("title", "notes", "priority", "effort", "agenda", "size", "due_time")
            if t.get(k) is not None
        }
        data["checklist"] = [{"text": i["text"]} for i in t["checklist"]]
        data["tags"] = [g["name"] for g in t["tags"]]
        if t["due_date"]:
            base = date.fromisoformat((t["created_at"] or now_iso())[:10])
            data["due_in"] = max(0, (date.fromisoformat(t["due_date"]) - base).days)
        return self.template_save({"name": name or t["title"], "data": data})

    def template_delete(self, tid: int) -> None:
        self.template(tid)
        with self.db.tx() as c:
            c.execute("DELETE FROM templates WHERE id = ?", (tid,))

    def template_use(self, tid: int, extra: dict | None = None, today: date | None = None) -> dict:
        """Cria a tarefa a partir do modelo (prazo = hoje + due_in, pulando fim de semana)."""
        day = today or date.today()
        body = dict(self.template(tid)["data"])
        due_in = body.pop("due_in", None)
        data = {k: v for k, v in body.items() if k in TASK_FIELDS or k == "tags"}
        if due_in is not None:
            due = day + timedelta(days=due_in)
            while due.weekday() >= 5:  # prazo cai em dia útil
                due += timedelta(days=1)
            data["due_date"] = due.isoformat()
        if body.get("today"):
            data["plan_date"] = day.isoformat()
        if body.get("radar"):
            radar = self.db.one(
                "SELECT id FROM columns WHERE kind = 'radar' AND archived = 0 ORDER BY position LIMIT 1"
            )
            if radar:
                data["column_id"] = radar["id"]
        data.update({k: v for k, v in (extra or {}).items() if v not in (None, "")})
        task = self.create_task({**data, "position": "top"})
        with self.db.tx() as c:
            c.execute("UPDATE templates SET used = used + 1 WHERE id = ?", (tid,))
        return task

    # ======================================================== tempo gasto
    def _running(self) -> dict | None:
        return self.db.one("SELECT * FROM time_log WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1")

    def timer(self) -> dict | None:
        """Cronômetro ligado agora (só um por vez), com o título da tarefa."""
        r = self._running()
        if not r:
            return None
        t = self.db.one("SELECT title FROM tasks WHERE id = ?", (r["task_id"],))
        return {
            "task_id": r["task_id"],
            "started_at": r["started_at"],
            "title": t["title"] if t else "",
        }

    def timer_start(self, task_id: int) -> dict:
        t = self.task(task_id)
        if t["completed_at"]:
            raise Invalid("a tarefa já foi concluída")
        cur = self._running()
        if cur and cur["task_id"] == task_id:
            return self.task(task_id)
        self.timer_stop()
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO time_log (task_id, started_at) VALUES (?, ?)", (task_id, _now_s())
            )
        return self.task(task_id)

    def timer_stop(self, task_id: int | None = None) -> dict | None:
        """Para o cronômetro ligado (de qualquer tarefa, ou só se for desta)."""
        cur = self._running()
        if not cur or (task_id is not None and cur["task_id"] != task_id):
            return None
        end = datetime.now().replace(microsecond=0)
        try:
            secs = int((end - datetime.fromisoformat(cur["started_at"])).total_seconds())
        except ValueError:
            secs = 0
        secs = max(
            0, min(secs, 16 * 3600)
        )  # esqueceu ligado de um dia para o outro: no máximo 16 h
        with self.db.tx() as c:
            c.execute(
                "UPDATE time_log SET ended_at = ?, seconds = ? WHERE id = ?",
                (end.isoformat(timespec="seconds"), secs, cur["id"]),
            )
        return self.task(cur["task_id"])

    def time_add(self, task_id: int, minutes: int) -> dict:
        self.task(task_id)
        try:
            minutes = int(minutes)
        except (TypeError, ValueError) as exc:
            raise Invalid("minutos inválidos") from exc
        if not 1 <= minutes <= 24 * 60:
            raise Invalid("use de 1 minuto a 24 horas")
        now = _now_s()
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO time_log (task_id, started_at, ended_at, seconds) VALUES (?, ?, ?, ?)",
                (task_id, now, now, minutes * 60),
            )
        return self.task(task_id)

    def time_entries(self, task_id: int) -> list[dict]:
        self.task(task_id)
        return self.db.all(
            "SELECT * FROM time_log WHERE task_id = ? ORDER BY id DESC LIMIT 100", (task_id,)
        )

    def time_delete(self, entry_id: int) -> dict:
        r = self.db.one("SELECT task_id FROM time_log WHERE id = ?", (entry_id,))
        if not r:
            raise NotFound("registro de tempo não encontrado")
        with self.db.tx() as c:
            c.execute("DELETE FROM time_log WHERE id = ?", (entry_id,))
        return self.task(r["task_id"])

    # ======================================================== busca global (Ctrl+K)
    def search(self, q: str, limit: int = 8) -> dict:
        words = _norm(q).split()
        if not words:
            return {"tasks": [], "pages": [], "recurrences": [], "templates": [], "stickies": []}

        def hit(*texts: str) -> bool:
            blob = _norm(" ".join(t or "" for t in texts))
            return all(w in blob for w in words)

        tasks = []
        rows = self.db.all(
            "SELECT t.id, t.title, t.notes, t.due_date, t.plan_date, t.completed_at, t.checklist, t.waiting_for, t.done_note, "
            "c.kind FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.removed_at IS NULL "
            "ORDER BY (t.completed_at IS NOT NULL), COALESCE(t.completed_at, t.updated_at) DESC LIMIT 5000"
        )  # fmt: skip
        tag_rows = self.db.all(
            "SELECT tt.task_id, g.name FROM task_tags tt JOIN tags g ON g.id = tt.tag_id"
        )
        tag_map: dict[int, list[str]] = {}
        for r in tag_rows:
            tag_map.setdefault(r["task_id"], []).append(r["name"])
        for r in rows:
            if hit(
                r["title"],
                r["notes"],
                r["done_note"],
                r["checklist"],
                r["waiting_for"],
                " ".join(tag_map.get(r["id"], [])),
            ):
                tasks.append(
                    {
                        k: r[k]
                        for k in ("id", "title", "due_date", "plan_date", "completed_at", "kind")
                    }
                )
                if len(tasks) >= limit * 2:
                    break
        pages = []
        for r in self.db.all(
            "SELECT id, title, icon, updated_at FROM notebook WHERE removed_at IS NULL ORDER BY updated_at DESC"
        ):
            text = self._page_text(r["id"], r["updated_at"])
            if hit(r["title"], text):
                pages.append({**r, "snippet": _snippet(text, words)})
                if len(pages) >= limit:
                    break
        recs = [
            {"id": r["id"], "title": r["title"], "agenda": r.get("agenda")}
            for r in self.db.all("SELECT * FROM recurrences ORDER BY title")
            if hit(r["title"], r.get("notes"))
        ][:limit]
        tpls = [{"id": t["id"], "name": t["name"], "icon": t["icon"]} for t in self.templates()
                if hit(t["name"], t["data"].get("title"))][:limit]  # fmt: skip
        names = {b["id"]: b["name"] for b in self.db.all("SELECT id, name FROM notebooks")}
        stks = [{"id": s["id"], "text": s["text"], "done": s["done"], "date": s["date"],
                 "book": names.get(s["book_id"], "")}
                for s in self.stickies() if hit(s["text"])][:limit]  # fmt: skip
        return {
            "tasks": tasks,
            "pages": pages,
            "recurrences": recs,
            "templates": tpls,
            "stickies": stks,
        }

    def _page_text(self, pid: int, stamp: str) -> str:
        cache = self.__dict__.setdefault("_page_cache", {})
        hit = cache.get(pid)
        if hit and hit[0] == stamp:
            return hit[1]
        html = self.db.scalar("SELECT content FROM notebook WHERE id = ?", (pid,)) or ""
        text = _html_text(html)
        cache[pid] = (stamp, text)
        return text

    # ---------- marcas no texto (como no OneNote): ⭐ ❓ 📌 💡 num parágrafo, juntadas numa tela só
    NB_TAGS = ("star", "ask", "pin", "idea")

    def nb_marks(self) -> list[dict]:
        books = {b["id"]: b for b in self.notebooks()}
        out = []
        for r in self.db.all(
            "SELECT id, title, icon, book_id, inbox, updated_at, content FROM notebook "
            "WHERE removed_at IS NULL AND content LIKE '%data-tag=%' ORDER BY updated_at DESC"
        ):
            b = books.get(r["book_id"]) or {}
            for n, (tag, text) in enumerate(_tagged(r["content"] or "")):
                if tag not in self.NB_TAGS:
                    continue
                out.append({"page": r["id"], "title": r["title"], "icon": r["icon"], "n": n, "tag": tag,
                            "text": text[:200], "book": "Rascunho" if r["inbox"] else b.get("name", ""),
                            "updated_at": r["updated_at"]})  # fmt: skip
        return out[:500]

    # ---------- modelos de página feitos pela pessoa ("Salvar como modelo")
    NB_TPL_MAX = 30

    def nb_templates(self) -> list[dict]:
        return [t for t in self.db.settings().get("nb_templates") or [] if isinstance(t, dict)]

    def nb_template_add(self, name: str, icon: str, content: str) -> dict:
        content = str(content or "")
        if len(content) > 3_000_000:
            raise Invalid("página grande demais para virar modelo (tire imagens grandes)")
        tpls = self.nb_templates()
        if len(tpls) >= self.NB_TPL_MAX:
            raise Invalid(f"no máximo {self.NB_TPL_MAX} modelos: apague um antes")
        t = {"id": max([x.get("id", 0) for x in tpls] + [0]) + 1,
             "name": str(name or "").strip()[:60] or "Meu modelo",
             "icon": (str(icon or "").strip() or "📄")[:8], "content": content}  # fmt: skip
        self.db.set_settings({"nb_templates": [*tpls, t]})
        return t

    def nb_template_remove(self, tid: int) -> dict:
        self.db.set_settings(
            {"nb_templates": [t for t in self.nb_templates() if t.get("id") != tid]}
        )
        return {"ok": True}

    # ======================================================== caderno
    NB_PAPERS = ("plain", "lines", "grid")
    NB_MAX = 8_000_000  # ~8 MB por página (desenhos e imagens coladas ocupam)

    def _nb_row(self, pid: int) -> dict:
        row = self.db.one("SELECT * FROM notebook WHERE id = ?", (pid,))
        if not row:
            raise NotFound("página não encontrada")
        return row

    def notebook_pages(self, removed: bool = False) -> list[dict]:
        """Lista das páginas (sem o conteúdo, que pode ser grande)."""
        self._nb_books_ok()
        cond = "IS NOT NULL" if removed else "IS NULL"
        order = "removed_at DESC" if removed else "position, id"
        return self.db.all(
            "SELECT id, title, icon, paper, position, book_id, parent_id, inbox, created_at, updated_at, removed_at, "
            "shared_id, shared_by, shared_at, own_share, share_to, share_owner, "
            "length(content) AS size, substr(content, 1, 4000) AS head "
            f"FROM notebook WHERE removed_at {cond} ORDER BY {order}"
        )

    # ---------- cadernos (cada um com suas páginas)
    def _nb_books_ok(self) -> None:
        """Garante um caderno quando há páginas e põe página sem caderno (ou de caderno apagado) no primeiro."""
        orphans = self.db.scalar(
            "SELECT COUNT(*) FROM notebook WHERE book_id IS NULL OR book_id NOT IN (SELECT id FROM notebooks)"
        )
        if not orphans:
            return
        first = self.db.scalar("SELECT id FROM notebooks ORDER BY position, id LIMIT 1")
        with self.db.tx() as c:
            if not first:
                first = c.execute(
                    "INSERT INTO notebooks (name, icon, position, created_at) VALUES ('Meu caderno', '📒', 1, ?)",
                    (now_iso(),),
                ).lastrowid
            c.execute(
                "UPDATE notebook SET book_id = ? WHERE book_id IS NULL OR book_id NOT IN (SELECT id FROM notebooks)",
                (first,),
            )

    def notebooks(self) -> list[dict]:
        self._nb_books_ok()
        return self.db.all(
            "SELECT b.*, (SELECT COUNT(*) FROM notebook p WHERE p.book_id = b.id AND p.removed_at IS NULL "
            "AND p.inbox = 0) AS pages "
            "FROM notebooks b ORDER BY b.position, b.id"
        )

    def _book(self, bid: int) -> dict:
        row = self.db.one("SELECT * FROM notebooks WHERE id = ?", (bid,))
        if not row:
            raise NotFound("caderno não encontrado")
        return row

    def notebook_book_create(
        self, name: str, icon: str = "📒", color: str = "", folder_id: int | None = None
    ) -> dict:
        name = str(name or "").strip()[:60] or "Novo caderno"
        pos = (self.db.scalar("SELECT MAX(position) FROM notebooks") or 0) + 1
        folder = self._folder(int(folder_id))["id"] if folder_id else None
        with self.db.tx() as c:
            bid = c.execute(
                "INSERT INTO notebooks (name, icon, color, folder_id, position, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    name,
                    (str(icon or "").strip() or "📒")[:8],
                    _color(color),
                    folder,
                    pos,
                    now_iso(),
                ),
            ).lastrowid
        return self._book(bid)

    def notebook_book_update(self, bid: int, data: dict) -> dict:
        self._book(bid)
        values: dict = {}
        if "name" in data:
            values["name"] = str(data["name"] or "").strip()[:60] or "Sem nome"
        if "icon" in data:
            values["icon"] = (str(data["icon"] or "").strip() or "📒")[:8]
        if "position" in data:
            values["position"] = float(data["position"])
        if "color" in data:
            values["color"] = _color(data["color"])
        if "folder_id" in data:
            values["folder_id"] = (
                self._folder(int(data["folder_id"]))["id"] if data["folder_id"] else None
            )
        if values:
            sets = ", ".join(f"{k} = ?" for k in values)
            with self.db.tx() as c:
                c.execute(f"UPDATE notebooks SET {sets} WHERE id = ?", (*values.values(), bid))
        return self._book(bid)

    # ---------- pastas (agrupam cadernos; apagar a pasta não apaga os cadernos)
    def nb_folders(self) -> list[dict]:
        return self.db.all("SELECT * FROM nb_folders ORDER BY position, id")

    def _folder(self, fid: int) -> dict:
        row = self.db.one("SELECT * FROM nb_folders WHERE id = ?", (fid,))
        if not row:
            raise NotFound("pasta não encontrada")
        return row

    def nb_folder_create(self, name: str, color: str = "") -> dict:
        name = str(name or "").strip()[:60] or "Nova pasta"
        pos = (self.db.scalar("SELECT MAX(position) FROM nb_folders") or 0) + 1
        with self.db.tx() as c:
            fid = c.execute(
                "INSERT INTO nb_folders (name, color, position, created_at) VALUES (?, ?, ?, ?)",
                (name, _color(color), pos, now_iso()),
            ).lastrowid
        return self._folder(fid)

    def nb_folder_update(self, fid: int, data: dict) -> dict:
        self._folder(fid)
        values: dict = {}
        if "name" in data:
            values["name"] = str(data["name"] or "").strip()[:60] or "Sem nome"
        if "color" in data:
            values["color"] = _color(data["color"])
        if "position" in data:
            values["position"] = float(data["position"])
        if values:
            sets = ", ".join(f"{k} = ?" for k in values)
            with self.db.tx() as c:
                c.execute(f"UPDATE nb_folders SET {sets} WHERE id = ?", (*values.values(), fid))
        return self._folder(fid)

    def nb_folder_remove(self, fid: int) -> dict:
        """Apaga só a pasta: os cadernos dela ficam soltos (nada vai para Removidas)."""
        f = self._folder(fid)
        if f.get("shared_id"):  # da equipe: deixa de ser para todos (nbshare.py)
            gone = [g for g in self.db.settings().get("nb_share_gone") or [] if g != f["shared_id"]]
            self.db.set_settings({"nb_share_gone": [*gone, f["shared_id"]][-50:]})
        with self.db.tx() as c:
            n = c.execute(
                "UPDATE notebooks SET folder_id = NULL WHERE folder_id = ?", (fid,)
            ).rowcount
            c.execute("UPDATE stickies SET folder_id = NULL WHERE folder_id = ?", (fid,))
            c.execute("DELETE FROM nb_folders WHERE id = ?", (fid,))
        return {"freed_books": n}

    # ---------- subpáginas: até 3 níveis (página › subpágina › sub-subpágina), no mesmo caderno
    NB_DEPTH = 3

    def _nb_depth(self, pid: int | None) -> int:
        """Nível da página (1 = sem pai). Pai removido ou de outro caderno não conta."""
        depth, seen = 0, set()
        while pid and pid not in seen:
            seen.add(pid)
            depth += 1
            pid = self.db.scalar(
                "SELECT parent_id FROM notebook WHERE id = ? AND removed_at IS NULL", (pid,)
            )
        return depth

    def _nb_subtree(self, pid: int) -> list[int]:
        out, todo = [], [pid]
        while todo:
            cur = todo.pop()
            out.append(cur)
            todo += [
                r["id"] for r in self.db.all("SELECT id FROM notebook WHERE parent_id = ?", (cur,))
            ]
        return out

    def _nb_height(self, pid: int) -> int:
        kids = [r["id"] for r in self.db.all(
            "SELECT id FROM notebook WHERE parent_id = ? AND removed_at IS NULL", (pid,))]  # fmt: skip
        return 1 + max((self._nb_height(k) for k in kids), default=0)

    def _nb_parent_ok(self, pid: int | None, parent: int) -> dict:
        row = self._nb_row(parent)
        if row["removed_at"]:
            raise Invalid("a página de cima foi removida")
        if pid is not None and parent in self._nb_subtree(pid):
            raise Invalid("uma página não pode ficar dentro dela mesma")
        height = self._nb_height(pid) if pid is not None else 1
        if self._nb_depth(parent) + height > self.NB_DEPTH:
            raise Invalid("no máximo 3 níveis (página › subpágina › sub-subpágina)")
        return row

    def nb_search(self, q: str, limit: int = 40) -> list[dict]:
        """Busca no texto de todas as páginas (como no OneNote): título, caderno e um trecho."""
        words = _norm(q).split()
        if not words:
            return []
        books = {b["id"]: b for b in self.notebooks()}
        out = []
        for r in self.db.all(
            "SELECT id, title, icon, book_id, inbox, updated_at FROM notebook "
            "WHERE removed_at IS NULL ORDER BY updated_at DESC"
        ):
            text = self._page_text(r["id"], r["updated_at"])
            blob = _norm(f"{r['title']} {text}")
            if all(w in blob for w in words):
                in_title = all(w in _norm(r["title"]) for w in words)
                b = books.get(r["book_id"]) or {}
                if r["inbox"]:
                    b = {"name": "Rascunho", "icon": "📝"}
                out.append({**r, "book": b.get("name", ""), "book_icon": b.get("icon", ""),
                            "hits": sum(blob.count(w) for w in words), "in_title": in_title,
                            "snippet": _snippet(text, words, 140)})  # fmt: skip
        out.sort(key=lambda x: (not x["in_title"], -x["hits"]))
        return out[:limit]

    def notebook_book_remove(self, bid: int) -> dict:
        """Apaga o caderno; as páginas dele vão para Removidas (restaurar põe no primeiro caderno).
        Caderno da equipe: some para todos (nbshare.py manda na próxima volta)."""
        b = self._book(bid)
        if b["share_to"] and b["share_owner"] != self.db.settings().get("team_id"):
            self.nb_leave(b["shared_id"], book=bid)  # caderno que alguém dividiu comigo: só eu saio
        elif b.get("shared_id"):
            gone = [g for g in self.db.settings().get("nb_share_gone") or [] if g != b["shared_id"]]
            self.db.set_settings({"nb_share_gone": [*gone, b["shared_id"]][-50:]})
        stamp = now_iso()
        with self.db.tx() as c:
            n = c.execute(
                "UPDATE notebook SET removed_at = ? WHERE book_id = ? AND removed_at IS NULL AND inbox = 0",
                (stamp, bid),
            ).rowcount
            c.execute("UPDATE notebook SET book_id = NULL WHERE book_id = ?", (bid,))
            c.execute("UPDATE stickies SET book_id = NULL WHERE book_id = ?", (bid,))
            c.execute("DELETE FROM notebooks WHERE id = ?", (bid,))
        self._nb_books_ok()  # rascunhos que estavam presos a este caderno vão para outro (continuam rascunho)
        return {"removed_pages": n}

    def nb_leave(self, sid: str, book: int | None = None, page: int | None = None) -> None:
        """Sair do que alguém compartilhou só com algumas pessoas: aqui vira anotação comum, e não volta."""
        left = [x for x in self.db.settings().get("nb_share_left") or [] if x != sid]
        self.db.set_settings({"nb_share_left": [*left, sid][-200:]})
        self.nb_unlink(book=book, page=page)

    def nb_unlink(self, book: int | None = None, page: int | None = None) -> None:
        clear = "shared_id = NULL, shared_book = NULL, shared_rev = 0, shared_sum = ''"
        with self.db.tx() as c:
            if page:
                c.execute(
                    f"UPDATE notebook SET {clear}, own_share = NULL, share_to = '', share_owner = '' WHERE id = ?",
                    (page,),
                )
            if book:
                c.execute(
                    "UPDATE notebooks SET shared_id = NULL, shared_sum = '', share_to = '', share_owner = '' WHERE id = ?",
                    (book,),
                )
                c.execute(
                    f"UPDATE notebook SET {clear} WHERE book_id = ? AND own_share IS NULL", (book,)
                )
                c.execute(
                    "UPDATE stickies SET shared_id = NULL, shared_in = NULL, shared_rev = 0, shared_sum = '' "
                    "WHERE book_id = ?",
                    (book,),
                )

    def notebook_page(self, pid: int) -> dict:
        row = self._nb_row(pid)
        return {**row, "csig": csig(row["content"])}

    def notebook_create(
        self,
        title: str = "",
        content: str = "",
        icon: str = "📄",
        book_id: int | None = None,
        paper: str = "plain",
        parent_id: int | None = None,
        inbox: bool = False,
    ) -> dict:
        now = now_iso()
        self._nb_books_ok()
        if inbox:
            parent_id = None
        if parent_id:
            book_id = self._nb_parent_ok(None, int(parent_id))[
                "book_id"
            ]  # subpágina fica no caderno do pai
        if book_id:
            self._book(int(book_id))
        else:
            book_id = self.db.scalar("SELECT id FROM notebooks ORDER BY position, id LIMIT 1")
            if not book_id:
                book_id = self.notebook_book_create("Meu caderno")["id"]
        if paper not in self.NB_PAPERS:
            paper = "plain"
        if parent_id:  # subpágina nova vai para o fim das irmãs
            last = self.db.scalar(
                "SELECT MAX(position) FROM notebook WHERE removed_at IS NULL AND parent_id = ?",
                (int(parent_id),),
            )
            pos = (last if last is not None else 0) + 1
        else:
            first = self.db.one(
                "SELECT MIN(position) AS p FROM notebook WHERE removed_at IS NULL AND book_id = ?",
                (book_id,),
            )
            pos = (first["p"] if first and first["p"] is not None else 1) - 1  # a nova fica em cima
        with self.db.tx() as c:
            pid = c.execute(
                "INSERT INTO notebook (title, icon, content, position, book_id, parent_id, paper, "
                "created_at, updated_at, inbox) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    (title or "").strip()[:120],
                    icon or "📄",
                    content or "",
                    pos,
                    int(book_id),
                    int(parent_id) if parent_id else None,
                    paper,
                    now,
                    now,
                    1 if inbox else 0,
                ),
            ).lastrowid
        return self._nb_row(pid)

    def notebook_update(self, pid: int, data: dict) -> dict:
        """Muda a página. Com `was` (assinatura do texto que o editor abriu), o texto que chegou da equipe
        nesse meio-tempo não é apagado: responde `stale`, a tela manda também a `base`, e os dois se juntam."""
        with self.nb_lock:
            return self._notebook_update(pid, data)

    def _notebook_update(self, pid: int, data: dict) -> dict:
        cur = self._nb_row(pid)
        values: dict = {}
        merged = False
        if "content" in data and "was" in data:
            content = str(data["content"] or "")
            if cur["content"] != content and csig(cur["content"]) != data["was"]:
                if "base" not in data:
                    return {"id": pid, "stale": True}
                both = nbmerge.merge3(str(data["base"] or ""), content, cur["content"])
                if (
                    both is None or len(both) > self.NB_MAX
                ):  # não deu para juntar: a da pasta vai para Versões
                    self._nb_snapshot({**cur, "updated_at": "2000-01-01T00:00:00"}, content)
                elif both != content:
                    data, merged = {**data, "content": both}, True
        if "title" in data:
            values["title"] = str(data["title"] or "").strip()[:120]
        if "icon" in data:
            values["icon"] = (str(data["icon"] or "").strip() or "📄")[:8]
        if "paper" in data:
            if data["paper"] not in self.NB_PAPERS:
                raise Invalid("folha desconhecida")
            values["paper"] = data["paper"]
        if "content" in data:
            content = str(data["content"] or "")
            if len(content) > self.NB_MAX:
                raise Invalid("a página ficou grande demais (imagens/desenhos); divida em outra")
            values["content"] = content
        if "position" in data:
            values["position"] = float(data["position"])
        if "inbox" in data:  # rascunho ↔ caderno (salvar o rascunho = inbox 0 + book_id)
            values["inbox"] = 1 if data["inbox"] else 0
            if values["inbox"]:
                values["parent_id"] = None
        if "parent_id" in data and not values.get("inbox"):
            parent = int(data["parent_id"]) if data["parent_id"] else None
            values["parent_id"] = parent
            if parent:
                values["inbox"] = 0
            if parent:
                values["book_id"] = self._nb_parent_ok(pid, parent)["book_id"]
        if data.get("book_id") and "book_id" not in values:
            values["book_id"] = self._book(int(data["book_id"]))["id"]
            if "parent_id" not in values:
                cur = self._nb_row(pid)
                par = cur["parent_id"] and self.db.one(
                    "SELECT book_id FROM notebook WHERE id = ?", (cur["parent_id"],)
                )
                if par and par["book_id"] != values["book_id"]:
                    values["parent_id"] = None  # foi para outro caderno: sai de baixo do pai
        if not values:
            return self._nb_row(pid)
        if "content" in values:
            self._nb_snapshot(self._nb_row(pid), values["content"])
        if set(values) - {"position", "book_id", "parent_id", "inbox"}:
            values["updated_at"] = now_iso()
        sets = ", ".join(f"{k} = ?" for k in values)
        with self.db.tx() as c:
            c.execute(f"UPDATE notebook SET {sets} WHERE id = ?", (*values.values(), pid))
            if "book_id" in values:  # as subpáginas vão junto
                kids = self._nb_subtree(pid)[1:]
                if kids:
                    c.execute(
                        f"UPDATE notebook SET book_id = ? WHERE id IN ({','.join('?' * len(kids))})",
                        (values["book_id"], *kids),
                    )
        row = self.notebook_page(pid)
        return {**row, "merged": True} if merged else row

    def notebook_remove(self, pid: int, removed: bool = True) -> dict:
        self._nb_row(pid)
        with self.db.tx() as c:
            c.execute(
                "UPDATE notebook SET removed_at = ? WHERE id = ?",
                (now_iso() if removed else None, pid),
            )
        if not removed:
            self._nb_books_ok()  # o caderno dela foi apagado: volta no primeiro
        return self._nb_row(pid)

    # ---------- versões anteriores da página (para desfazer um apagão sem esperar o backup do dia)
    NB_VER_GAP = 300  # s parado antes de voltar a escrever = guarda como estava
    NB_VER_EVERY = 600  # escrevendo sem parar: uma versão a cada 10 min
    NB_VER_KEEP = 40  # versões por página
    NB_VER_BYTES = 40_000_000  # e no máximo ~40 MB por página (imagens coladas pesam)

    def _nb_snapshot(self, old: dict, new: str) -> None:
        """Antes de gravar o texto novo, guarda o anterior quando faz sentido (pausa, a cada 10 min ou
        quando o texto encolheu muito de uma vez)."""
        before = old["content"] or ""
        if before == new or not _html_text(before).strip() and "<img" not in before:
            return
        last = self.db.one(
            "SELECT saved_at, content FROM nb_versions WHERE page_id = ? ORDER BY id DESC LIMIT 1",
            (old["id"],),
        )
        if last and last["content"] == before:
            return
        now = datetime.now()
        changed = _dt(old["updated_at"]) or now
        shrank = len(before) > 300 and len(new) < len(before) * 0.5
        if not (
            not last
            or shrank
            or (now - changed).total_seconds() >= self.NB_VER_GAP
            or (changed - (_dt(last["saved_at"]) or changed)).total_seconds() >= self.NB_VER_EVERY
        ):
            return
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO nb_versions (page_id, title, content, saved_at) VALUES (?, ?, ?, ?)",
                (old["id"], old["title"] or "", before, old["updated_at"] or now_iso()),
            )
            rows = c.execute(
                "SELECT id, length(content) FROM nb_versions WHERE page_id = ? ORDER BY id DESC",
                (old["id"],),
            ).fetchall()
            total, drop = 0, []
            for i, (vid, size) in enumerate(rows):
                total += size or 0
                if i >= self.NB_VER_KEEP or (i > 0 and total > self.NB_VER_BYTES):
                    drop.append(vid)
            if drop:
                c.execute(
                    f"DELETE FROM nb_versions WHERE id IN ({','.join('?' * len(drop))})", drop
                )

    def nb_versions(self, pid: int) -> list[dict]:
        self._nb_row(pid)
        rows = self.db.all(
            "SELECT id, title, saved_at, length(content) AS size, substr(content, 1, 3000) AS head "
            "FROM nb_versions WHERE page_id = ? ORDER BY id DESC",
            (pid,),
        )
        for r in rows:
            head = re.sub(r"<[^>]*$", "", r.pop("head"))  # corte no meio de uma tag (imagem colada)
            r["preview"] = _html_text(head)[:160]
        return rows

    def nb_version(self, vid: int) -> dict:
        row = self.db.one("SELECT * FROM nb_versions WHERE id = ?", (vid,))
        if not row:
            raise NotFound("versão não encontrada")
        return row

    def nb_version_restore(self, vid: int) -> dict:
        """Volta a página para a versão escolhida (a de agora vira uma versão, dá para voltar)."""
        v = self.nb_version(vid)
        cur = self._nb_row(v["page_id"])
        if cur["content"] != v["content"] and cur["content"]:
            with self.db.tx() as c:
                c.execute(
                    "INSERT INTO nb_versions (page_id, title, content, saved_at) VALUES (?, ?, ?, ?)",
                    (cur["id"], cur["title"] or "", cur["content"], now_iso()),
                )
        with self.db.tx() as c:
            c.execute(
                "UPDATE notebook SET content = ?, updated_at = ? WHERE id = ?",
                (v["content"], now_iso(), cur["id"]),
            )
        return self._nb_row(cur["id"])

    # ---------- lembretes (post-its)
    STICKY_COLORS = ("yellow", "pink", "blue", "green", "orange", "purple")

    def _sticky(self, sid: int) -> dict:
        row = self.db.one("SELECT * FROM stickies WHERE id = ?", (sid,))
        if not row:
            raise NotFound("lembrete não encontrado")
        return row

    def stickies(self) -> list[dict]:
        return self.db.all(
            "SELECT * FROM stickies WHERE removed_at IS NULL ORDER BY done, position, id"
        )

    def _sticky_values(self, data: dict) -> dict:
        values: dict = {}
        if "text" in data:
            values["text"] = str(data["text"] or "")[:4000]
        if "color" in data:
            values["color"] = data["color"] if data["color"] in self.STICKY_COLORS else "yellow"
        if "date" in data:
            d = data["date"] or None
            if d:
                try:
                    d = date.fromisoformat(str(d)).isoformat()
                except ValueError as e:
                    raise Invalid("data inválida") from e
            values["date"] = d
        if "done" in data:
            values["done"] = 1 if data["done"] else 0
        if "person" in data:  # de quem é (só faz sentido em lembrete da equipe)
            values["person"] = str(data["person"] or "")[:40]
            values["person_nick"] = (
                str(data.get("person_nick") or "")[:40] if data["person"] else ""
            )
        if "position" in data:
            values["position"] = float(data["position"])
        if "book_id" in data:  # caderno do projeto (vazio = geral)
            values["book_id"] = self._book(int(data["book_id"]))["id"] if data["book_id"] else None
            if values["book_id"]:
                values["folder_id"] = None
        if "folder_id" in data and not values.get("book_id"):  # ou a pasta (0.8.3): um dos dois
            values["folder_id"] = (
                self._folder(int(data["folder_id"]))["id"] if data["folder_id"] else None
            )
            if values["folder_id"]:
                values["book_id"] = None
        return values

    def sticky_create(self, data: dict) -> dict:
        values = self._sticky_values(data)
        if "position" not in values:  # novo entra na frente
            values["position"] = (self.db.scalar("SELECT MIN(position) FROM stickies") or 0) - 1
        values.setdefault("text", "")
        values.setdefault("color", "yellow")
        values["created_at"] = values["updated_at"] = now_iso()
        with self.db.tx() as c:
            sid = c.execute(
                f"INSERT INTO stickies ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})",
                tuple(values.values()),
            ).lastrowid
        return self._sticky(sid)

    def sticky_update(self, sid: int, data: dict) -> dict:
        self._sticky(sid)
        values = self._sticky_values(data)
        if values:
            if set(values) - {"position"}:
                values["updated_at"] = now_iso()
            sets = ", ".join(f"{k} = ?" for k in values)
            with self.db.tx() as c:
                c.execute(f"UPDATE stickies SET {sets} WHERE id = ?", (*values.values(), sid))
        return self._sticky(sid)

    def sticky_remove(self, sid: int, removed: bool = True) -> dict:
        self._sticky(sid)
        with self.db.tx() as c:
            c.execute(
                "UPDATE stickies SET removed_at = ? WHERE id = ?",
                (now_iso() if removed else None, sid),
            )
            # removidos há mais de 30 dias saem de vez
            c.execute(
                "DELETE FROM stickies WHERE removed_at IS NOT NULL AND removed_at < ?",
                ((datetime.now() - timedelta(days=30)).isoformat(timespec="minutes"),),
            )
        return self._sticky(sid)

    def notebook_purge(self, ids: list[int] | None = None) -> int:
        sql = "DELETE FROM notebook WHERE removed_at IS NOT NULL"
        args: tuple = ()
        if ids is not None:
            ids = [int(i) for i in ids]
            if not ids:
                return 0
            sql += f" AND id IN ({','.join('?' * len(ids))})"
            args = tuple(ids)
        with self.db.tx() as c:
            n = c.execute(sql, args).rowcount
            c.execute("DELETE FROM nb_versions WHERE page_id NOT IN (SELECT id FROM notebook)")
            return n

    # ======================================================== exportar / importar
    TABLES = ["columns", "tags", "recurrences", "tasks", "task_tags", "reminders", "xp_log",
              "achievements", "settings", "sent_notices", "coin_log", "challenges", "pet_items",
              "events", "nb_folders", "notebooks", "notebook", "templates", "time_log",
              "cal_events", "team_requests", "stickies", "tickets"]  # fmt: skip

    def export(self) -> dict:
        from . import __version__

        return {
            "app": "Track",
            "version": __version__,
            "exported_at": now_iso(),
            "data": {t: self.db.all(f"SELECT * FROM {t}") for t in self.TABLES},
        }

    def import_(self, payload: dict) -> dict:
        if payload.get("app") != "Track" or not isinstance(payload.get("data"), dict):
            raise Invalid(errors.tag("TRK-206", "Este arquivo não é um backup do Track"))
        data = payload["data"]
        with self.db.tx() as c:
            c.execute("PRAGMA defer_foreign_keys = ON")
            was = {r[0]: r[1] for r in c.execute("SELECT id, created_at FROM notebook")}
            c.execute("DELETE FROM nb_base")
            for t in reversed(self.TABLES):
                if t == "team_requests" and t not in data:
                    continue  # backup de antes da 0.7.10 não traz as sugestões: ficam as daqui
                c.execute(f"DELETE FROM {t}")
            for t in self.TABLES:
                cols = {r[1] for r in c.execute(f"PRAGMA table_info({t})")}
                for row in data.get(t, []):
                    row = {k: v for k, v in row.items() if k in cols}
                    if row:
                        c.execute(
                            f"INSERT INTO {t} ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})",
                            tuple(row.values()),
                        )
            # versões anteriores não vão no arquivo: só ficam as das páginas que são as mesmas daqui
            # (de outro computador, o mesmo número é outra página)
            same = {
                r[0]
                for r in c.execute("SELECT id, created_at FROM notebook")
                if was.get(r[0]) == r[1]
            }
            for (pid,) in c.execute("SELECT DISTINCT page_id FROM nb_versions").fetchall():
                if pid not in same:
                    c.execute("DELETE FROM nb_versions WHERE page_id = ?", (pid,))
        self._nb_books_ok()  # backup antigo (sem cadernos): as páginas vão para o primeiro
        return {t: len(data.get(t, [])) for t in self.TABLES}


def csig(content: str) -> str:
    """Assinatura do texto de uma página: a tela sabe se o que ela abriu ainda é o que está gravado."""
    return hashlib.sha1((content or "").encode("utf-8")).hexdigest()[:16]


def status_of(r) -> tuple[str, str | None]:
    """Status da tarefa e desde quando, a partir da linha do banco."""
    if r["waiting_since"]:
        return "waiting", r["waiting_since"]
    if r["status"] in ("doing", "finishing"):
        return r["status"], r["status_since"]
    return "todo", None


def _dt(v) -> datetime | None:
    try:
        return datetime.fromisoformat(str(v))
    except (TypeError, ValueError):
        return None


def _color(v) -> str:
    """Cor #rrggbb (ou vazio = sem cor)."""
    v = str(v or "").strip()
    if not v:
        return ""
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", v):
        raise Invalid("cor inválida (use #rrggbb)")
    return v.lower()


def _now_s() -> str:
    return datetime.now().replace(microsecond=0).isoformat(timespec="seconds")


def _norm(text: str) -> str:
    """Minúsculas e sem acento (busca acha "reuniao" em "Reunião")."""
    import unicodedata

    t = unicodedata.normalize("NFD", str(text or "").lower())
    return "".join(ch for ch in t if unicodedata.category(ch) != "Mn")


def _tagged(html: str) -> list[tuple[str, str]]:
    """Blocos com data-tag, na ordem em que aparecem na página (a mesma do querySelectorAll): (marca, texto)."""
    from html.parser import HTMLParser

    void = {"br", "img", "hr", "path", "input", "meta", "link"}

    class P(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.order, self.open, self.depth = [], [], 0

        def handle_starttag(self, tag, attrs):
            if tag in void:
                return
            self.depth += 1
            mark = dict(attrs).get("data-tag")
            if mark:
                item = [mark, [], self.depth]
                self.order.append(item)
                self.open.append(item)

        def handle_endtag(self, tag):
            if tag in void:
                return
            if self.open and self.open[-1][2] == self.depth:
                self.open.pop()
            self.depth -= 1

        def handle_data(self, data):
            for o in self.open:
                o[1].append(data)

    p = P()
    try:
        p.feed(re.sub(r"<(svg|style|script)\b.*?</\1>", " ", html, flags=re.S | re.I))
    except Exception:  # noqa: BLE001 - HTML estranho: fica o que deu para ler
        pass
    return [(m, re.sub(r"\s+", " ", "".join(parts)).strip()) for m, parts, _ in p.order]


def _html_text(html: str) -> str:
    import html as htmlmod

    t = re.sub(r"<(svg|style|script)\b.*?</\1>", " ", html, flags=re.S | re.I)
    t = re.sub(r"<img\b[^>]*>", " ", t, flags=re.I)
    t = re.sub(r"<(br|/p|/li|/h\d|/tr|/div)\b[^>]*>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"[ \t]+", " ", htmlmod.unescape(t)).strip()


def _snippet(text: str, words: list[str], size: int = 90) -> str:
    flat = re.sub(r"\s+", " ", text)
    pos = _norm(flat).find(words[0]) if words else -1
    if pos < 0:
        return flat[:size]
    start = max(0, pos - 30)
    out = flat[start : start + size]
    return ("…" if start else "") + out + ("…" if start + size < len(flat) else "")
