"""Demanda designada numa linha das Anotações da equipe (0.8.22).

Quem designou tem os pedidos no próprio banco e é quem aplica qualquer mudança. Outro administrador também
pode mudar: o Track dele grava uma ordem em `ordens/<quem designou>/` e o de quem designou aplica na volta
da linha `equipe`. Para o administrador ver o que não é dele, cada Track grava `demandas/<id>.json` com as
demandas que estão nas páginas da equipe. `limpeza` acha as repetidas do PRÓPRIO quadro: nada sai sem a
pessoa confirmar.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

log = logging.getLogger("track")

RID = re.compile(r"[0-9a-f]{4,32}")
FIELDS = ("title", "notes", "due_date", "due_time", "priority", "checklist", "agenda")
PAGES = (
    "SELECT p.id, p.content, p.updated_at FROM notebook p LEFT JOIN notebooks b ON b.id = p.book_id "
    "WHERE p.inbox = 0 AND COALESCE(p.own_share, b.shared_id, p.shared_id) IS NOT NULL"
)


def same(text) -> str:
    return re.sub(r"\W+", "", str(text or "").lower())


class _Lines(HTMLParser):
    """Linhas de cada dia dos calendários de uma página: {day, text, to, req, task, owner}."""

    def __init__(self) -> None:
        super().__init__()
        self.out: list[dict] = []
        self.day, self.skip, self.cur, self.stack = "", 0, None, []

    def _end(self) -> None:
        if self.cur and self.cur["text"].strip():
            self.out.append({**self.cur, "text": re.sub(r"\s+", " ", self.cur["text"]).strip()})
        self.cur = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "td":
            self._end()
            self.day = a.get("data-date") or ""
        if tag in ("div", "p", "li", "br"):
            self._end()
        if tag not in ("br", "img", "hr"):
            self.stack.append(tag)
            if self.skip or "nb-dn" in (a.get("class") or "").split():
                self.skip += 1
        if self.day and not self.skip:
            self.cur = self.cur or {"day": self.day, "text": "", "to": "", "req": "", "task": "", "owner": ""}  # fmt: skip
            for k in ("to", "req", "task", "owner"):
                self.cur[k] = a.get(f"data-{k}") or self.cur[k]

    def handle_endtag(self, tag):
        if tag in self.stack:
            while self.stack.pop() != tag:
                self.skip = max(0, self.skip - 1)
            self.skip = max(0, self.skip - 1)
        if tag in ("div", "p", "li", "td"):
            self._end()
        if tag == "td":
            self.day = ""

    def handle_data(self, data):
        if self.day and not self.skip:
            self.cur = self.cur or {"day": self.day, "text": "", "to": "", "req": "", "task": "", "owner": ""}  # fmt: skip
            self.cur["text"] += data


def page_lines(content: str) -> list[dict]:
    p = _Lines()
    p.feed(content or "")
    p._end()
    return p.out


class Lines:
    def __init__(self, sync) -> None:
        self.sync, self.store, self.db = sync, sync.store, sync.store.db
        self._sent = ""  # o que já está em demandas/<eu>.json
        self._seen: dict[str, tuple[float, int]] = {}
        self._theirs: dict[str, dict] = {}  # id de quem designou -> {chave da linha: demanda}
        self._pages: tuple[str, list[dict]] = ("", [])

    # ------------------------------------------------ quem é quem
    @property
    def me(self) -> str:
        return self.db.settings().get("team_id") or ""

    def admins(self) -> list[str]:
        from .team import _admins

        return _admins(self.sync._info)

    def nick(self, pid: str) -> str:
        return next((p.get("nick") or "" for p in self.sync._people if p.get("id") == pid), "")

    # ------------------------------------------------ como está uma linha (só banco e memória)
    def info(self, line: dict) -> dict:
        """As demandas de uma linha. Minha: do banco. De outro: só administrador vê (`via` = de quem é).
        Linha antiga (sem o número do pedido) é achada pela pessoa, pelo dia e pelo título."""
        owner, me = str(line.get("owner") or ""), self.me
        ids = [str(x) for x in line.get("reqs") or []][:40]
        tid = line.get("task")
        st = self.db.settings()
        out: dict = {"reqs": [], "task": None, "inbox": None, "via": "", "me": st.get("team_nick") or "",
                     "admin": me in self.admins(), "owner_nick": self.nick(owner)}  # fmt: skip
        q = ",".join("?" * len(ids)) or "''"
        inbox = self.db.one(
            f"SELECT * FROM team_requests WHERE dir = 'in' AND id IN ({q})", tuple(ids)
        )
        if inbox:
            out["inbox"] = {k: inbox[k] for k in ("id", "status", "task_id", "peer_nick", "title")}
        if owner and owner != me:
            known = self._theirs.get(owner) or {}
            hit = known.get(f"t{tid}") if tid else None
            hit = hit or next((known[i] for i in ids if i in known), None)
            if hit and out["admin"]:
                out.update(reqs=hit.get("reqs") or [], task=hit.get("task"), via=owner, me=self.nick(owner))  # fmt: skip
            return out
        return {**out, **self._mine(ids, tid, line)}

    def _mine(self, ids: list[str], tid, line: dict | None = None) -> dict:
        from .team import _out

        q = ",".join("?" * len(ids)) or "''"
        sent = [dict(r) for r in self.db.all(
            f"SELECT * FROM team_requests WHERE dir = 'out' AND share_id = '' AND id IN ({q}) "
            "ORDER BY status = 'accepted' DESC, created_at, rowid", tuple(ids))]  # fmt: skip
        task = None
        t = self.db.one("SELECT * FROM tasks WHERE id = ?", (int(tid),)) if tid else None
        if t:
            share = self.sync._share_rows(t["share_id"]) if t["share_id"] else {}
            task = {
                **{k: t[k] for k in ("id", "title", "notes", "priority", "due_date", "due_time", "plan_date")},
                "checklist": [i.get("text") for i in json.loads(t["checklist"] or "[]")],
                "done": bool(t["completed_at"]), "gone": bool(t["removed_at"]),
                "people": [{"rid": r["id"], "id": p, "nick": r["peer_nick"], "status": r["status"]}
                           for p, r in share.items() if r["status"] != "declined"],
            }  # fmt: skip
        if line and not ids and not t and line.get("to"):
            to, title = [x.strip() for x in str(line["to"]).split(",")], same(line.get("title"))
            sent = [
                dict(r)
                for r in self.db.all(
                    "SELECT * FROM team_requests WHERE dir = 'out' AND share_id = '' AND due_date = ? ORDER BY created_at",
                    (str(line.get("day") or ""),),
                )
                if r["peer_nick"] in to and title and same(r["title"]) == title
            ]
        return {"reqs": [_out(r) for r in sent], "task": task}

    # ------------------------------------------------ mudar, trocar quem faz, excluir
    def change(self, data: dict) -> dict:
        """{owner, reqs, task, action: edit | who | drop, fields, to: [ids], tell}. De outra pessoa: vira
        uma ordem para o Track dela. Devolve {task, reqs, later} = as ligações da linha depois da mudança."""
        action, owner, me = data.get("action"), str(data.get("owner") or ""), self.me
        if action not in ("edit", "who", "drop"):
            raise ValueError("ação inválida")
        reqs = [x for x in map(str, data.get("reqs") or []) if RID.fullmatch(x)][:40]
        tid = int(data["task"]) if data.get("task") else None
        order = {"action": action, "reqs": reqs, "task": tid, "tell": bool(self.db.settings().get("tell_edits", True)),
                 "fields": {k: v for k, v in (data.get("fields") or {}).items() if k in FIELDS},
                 "to": [{"id": str(p), "rid": secrets.token_hex(8)} for p in dict.fromkeys(data.get("to") or [])]}  # fmt: skip
        if action == "who" and not order["to"]:
            raise ValueError("escolha pelo menos uma pessoa")
        if not owner or owner == me:
            return {**self.apply(order), "later": False}
        if me not in self.admins():
            raise ValueError("só administradores da equipe mudam a demanda de outra pessoa")
        info = self.info({"owner": owner, "reqs": reqs, "task": tid})
        if not info["via"]:
            raise ValueError(f"o Track de {info['owner_nick'] or 'quem designou'} ainda não mandou esta demanda. Ele precisa estar na versão 0.8.22")  # fmt: skip
        return {**self._order(owner, order, info), "later": True}

    def _order(self, owner: str, order: dict, info: dict) -> dict:
        from .team import _now, _write_atomic, folder

        base, oid = folder(self.db), secrets.token_hex(8)
        try:
            _write_atomic(base / "ordens" / owner / f"{oid}.json", {**order, "id": oid, "from": self.me, "at": _now()})  # fmt: skip
        except OSError as exc:
            raise ValueError("não deu para gravar na pasta da equipe") from exc
        # já mostro como vai ficar, até o Track de quem designou responder
        rows = [r for r in [info["task"], *info["reqs"]] if r]
        if order["action"] == "edit":
            for r in rows:
                r.update(order["fields"])
            return {"task": order["task"], "reqs": order["reqs"]}
        if order["action"] == "drop":
            return {"task": None, "reqs": []}
        keep, now = self._kept(info["task"], info["reqs"], owner)
        ids = [keep.get(p["id"]) or p["rid"] for p in order["to"] if keep.get(p["id"]) != "task"]
        stays = order["task"] if any(keep.get(p["id"]) == "task" for p in order["to"]) else None
        src = {k: v for k, v in (rows[0] if rows else {}).items() if k in FIELDS}
        seen = {r["id"]: r for r in info["reqs"]}
        new = {"task": info["task"] if stays else None, "reqs": [
            seen.get(i) or {**src, **order["fields"], "id": i, "peer_id": p, "peer_nick": self.nick(p), "status": "pending",
                            "edit_state": "", "share_id": "", "rev": 0, "ack_rev": 0, "reason": "", "files": [], "created_at": _now(), "edited_at": None}
            for p, i in ((p["id"], keep.get(p["id"]) or p["rid"]) for p in order["to"]) if i != "task"]}  # fmt: skip
        known = self._theirs.setdefault(owner, {})
        for k in [*ids, *([f"t{stays}"] if stays else [])]:
            known[k] = new
        return {"task": stays, "reqs": ids}

    @staticmethod
    def _kept(task: dict | None, reqs: list[dict], owner: str) -> tuple[dict, list]:
        """{pessoa: o pedido dela}, e os pedidos que sobram (a mesma pessoa duas vezes)."""
        keep, extra = {}, []
        if task:
            keep[owner] = "task"
            keep |= {p["id"]: p["rid"] for p in task["people"]}
        for r in reqs:
            if r["peer_id"] in keep:
                extra.append(r["id"])
            else:
                keep[r["peer_id"]] = r["id"]
        return keep, extra

    def apply(self, order: dict, by: str = "") -> dict:
        """Aplica no meu banco (as demandas são minhas)."""
        reqs, tid, tell, fields = order["reqs"], order["task"], order["tell"], order["fields"]
        cur = self._mine(reqs, tid)
        task, sent, sync = cur["task"], cur["reqs"], self.sync
        if task and task["gone"]:
            task = None
        live = [r for r in sent if r["edit_state"] not in ("done", "removed")]
        if order["action"] == "drop":
            self._drop(task, sent)
            return {"task": None, "reqs": []}
        if not task and not sent and order["action"] == "edit":
            raise ValueError("esta demanda não existe mais")
        if fields:
            if task and not task["done"]:
                self._edit_mine(task, fields, tell)
            for r in live:
                sync.edit_request(r["id"], fields, quiet=not tell)
        if order["action"] == "edit":
            return {"task": tid if task else None, "reqs": reqs}
        me, want = self.me, {p["id"]: p["rid"] for p in order["to"]}
        keep, extra = self._kept(task, sent, me)
        src = (task and self._mine([], tid)["task"]) or next(
            iter(self._mine(reqs, None)["reqs"]), {}
        )
        base = {**{k: src.get(k) for k in FIELDS if k in src}, **fields}
        ids: list[str] = []
        if task and me in want:  # continua minha: os outros dividem comigo
            shared = {p["id"] for p in task["people"]}
            for p in shared - set(want):
                sync.unshare(tid, p, True)
            new = [p for p in want if p != me and p not in shared]
            if new:
                sync.share_task(tid, new)
            for r in sent:
                if r["peer_id"] not in want or r["peer_id"] in new:
                    sync.delete_request(r["id"])
            t = self._mine([], tid)["task"]
            return {"task": tid, "reqs": [p["rid"] for p in t["people"]] + [r["id"] for r in sent if r["peer_id"] in want and r["peer_id"] not in new]}  # fmt: skip
        for p, rid in want.items():  # quem entra recebe antes de quem sai perder
            if keep.get(p) and keep[p] in {r["id"] for r in sent}:
                ids.append(keep[p])
                continue
            sync.suggest(p, {**base, "agenda": base.get("agenda") or "me"}, rid=rid, by=by or me)
            ids.append(rid)
        for r in sent:
            if r["peer_id"] not in want or r["id"] in extra:
                sync.delete_request(r["id"])
        if task:
            self._drop(task, [])
        return {"task": None, "reqs": ids}

    def _edit_mine(self, task: dict, fields: dict, tell: bool) -> None:
        f = dict(fields)
        if "due_date" in f and task["plan_date"] and not task["due_date"]:  # era "dia para fazer"
            f["plan_date"] = f.pop("due_date")
        if "checklist" in f:
            old = {i.get("text"): i for i in self.store.task(task["id"])["checklist"]}
            f["checklist"] = [old.get(x) or {"text": x, "done": False} for x in f["checklist"]]
        self.store.update_task(task["id"], f)
        now = {
            k: v for k, v in fields.items() if k in ("title", "due_date", "due_time", "priority")
        }
        for p in task["people"]:  # compartilhada: vai já, com ou sem aviso
            if now:
                self.sync.edit_request(p["rid"], now, quiet=not tell)

    def _drop(self, task: dict | None, reqs: list[dict]) -> None:
        """Excluir sempre avisa: uma tarefa não some do quadro de ninguém sem explicação."""
        for r in reqs:
            self.sync.delete_request(r["id"])
        if task:
            for p in task["people"]:
                self.sync.unshare(task["id"], p["id"], True)
            if not task["done"]:
                self.store.remove_task(task["id"])

    # ------------------------------------------------ pasta (só a linha `equipe`)
    def team_lines(self) -> list[dict]:
        """Linhas dos calendários de todas as páginas da equipe (refeito só quando uma página muda)."""
        key = self.db.one(
            "SELECT COUNT(*) || '|' || COALESCE(MAX(updated_at), '') || '|' || COALESCE(SUM(LENGTH(content)), 0) AS k "
            "FROM notebook WHERE removed_at IS NULL"
        )["k"]
        if key != self._pages[0]:
            rows = self.db.all(PAGES + " AND p.removed_at IS NULL")
            self._pages = (key, [x for r in rows if "nb-cal" in (r["content"] or "") for x in page_lines(r["content"])])  # fmt: skip
        return self._pages[1]

    def run(self) -> None:
        from .team import _write_atomic, folder

        base, me = folder(self.db), self.me
        if not base or not me:
            return
        self._orders(base, me)
        mine = {}
        for ln in self.team_lines():
            ids = [x for x in ln["req"].split(",") if RID.fullmatch(x)]
            if ln["owner"] != me or not (ids or ln["task"]):
                continue
            got = self._mine(ids, ln["task"] if ln["task"].isdigit() else None)
            for k in [*ids, *([f"t{ln['task']}"] if ln["task"] else [])]:
                mine[k] = got
        body = json.dumps(mine, ensure_ascii=False, sort_keys=True)
        f = base / "demandas" / f"{me}.json"
        if body != self._sent and (mine or self._sent):
            try:
                _write_atomic(f, {"id": me, "lines": mine})
                self._sent = body
            except OSError:
                log.info("equipe: demandas das anotações ficam para a próxima volta")
        if me in self.admins():
            self._read(base / "demandas", me)

    def _read(self, d: Path, me: str) -> None:
        for f in self.sync._ls(d):
            if f.stem == me:
                continue
            try:
                s = f.stat()
            except OSError:
                continue
            if self._seen.get(f.stem) == (s.st_mtime, s.st_size):
                continue
            data = self.sync._load(f)
            if data and isinstance(data.get("lines"), dict):
                self._theirs[f.stem] = {
                    k: v for k, v in data["lines"].items() if isinstance(v, dict)
                }
                self._seen[f.stem] = (s.st_mtime, s.st_size)

    def _orders(self, base: Path, me: str) -> None:
        got = [(f, self.sync._load(f)) for f in self.sync._ls(base / "ordens" / me)]
        for f, o in sorted(((f, o) for f, o in got if o), key=lambda x: str(x[1].get("at"))):
            if o.get("from") in self.admins():
                try:
                    self.apply({"action": o["action"], "reqs": [str(x) for x in o["reqs"]], "task": o["task"], "tell": bool(o["tell"]),
                                "fields": {k: v for k, v in o["fields"].items() if k in FIELDS},
                                "to": [p for p in o["to"] if RID.fullmatch(str(p.get("rid")))]}, by=o["from"])  # fmt: skip
                    who = self.nick(o["from"]) or "Um administrador"
                    said = {"edit": "mudou", "who": "trocou quem faz em", "drop": "excluiu"}[
                        o["action"]
                    ]
                    self.sync._say(f"👑 {who} {said} uma demanda que você designou", str(o["fields"].get("title") or "")[:120], kind="info")  # fmt: skip
                except (ValueError, LookupError, KeyError, TypeError, AttributeError):
                    log.warning("equipe: ordem de um administrador não entrou", exc_info=True)
            try:
                f.unlink(missing_ok=True)
            except OSError:
                pass

    # ------------------------------------------------ limpeza das repetidas (só o meu quadro)
    def repeated(self) -> list[dict]:
        """Demandas abertas do MEU quadro que parecem sobra de um calendário antigo. `sure` = existe outra
        igual que fica (vem marcada); as outras vêm desmarcadas, com o motivo, para a pessoa decidir.
        O que a pessoa criou e não está no calendário nunca aparece."""
        me = self.db.settings().get("team_nick") or ""
        cal: dict[tuple, list[dict]] = {}
        for ln in self.team_lines():
            if ln["to"] or ln["req"] or ln["task"]:
                cal.setdefault((same(ln["text"]), ln["day"][:7]), []).append(ln)
        rows = [dict(r) for r in self.db.all(
            "SELECT t.id, t.title, t.due_date, t.plan_date, t.notes, t.checklist, t.done_note, t.files, t.status, t.waiting_since, "
            "t.created_at, t.share_id, r.id AS rid, r.peer_nick, r.created_at AS sent_at, r.notes AS sent_notes, "
            "(SELECT COUNT(*) FROM time_log x WHERE x.task_id = t.id) + (SELECT COUNT(*) FROM reminders x WHERE x.task_id = t.id) AS used "
            "FROM tasks t LEFT JOIN team_requests r ON r.task_id = t.id AND r.dir = 'in' "
            "WHERE t.completed_at IS NULL AND t.archived = 0 AND t.recurrence_id IS NULL")]  # fmt: skip
        asks = [dict(r) for r in self.db.all(
            "SELECT id AS rid, title, due_date, peer_nick, created_at AS sent_at FROM team_requests "
            "WHERE dir = 'in' AND status IN ('pending', 'later') AND share_id = ''")]  # fmt: skip
        groups: dict[tuple, list[dict]] = {}
        for r in [*rows, *asks]:
            day = r["due_date"] or r.get("plan_date")
            if day and same(r["title"]):
                r["day"] = day
                groups.setdefault((same(r["title"]), day[:7]), []).append(r)
        out = []
        for key, items in groups.items():
            now = cal.get(key) or []
            linked = {x for ln in now for x in ln["req"].split(",") if x}
            days = {ln["day"] for ln in now if me in [x.strip() for x in ln["to"].split(",")]}
            days |= {ln["day"] for ln in now if ln["owner"] == self.me and ln["task"]}
            tasks = {
                int(ln["task"]) for ln in now if ln["owner"] == self.me and ln["task"].isdigit()
            }

            def rank(r, linked=linked, days=days, tasks=tasks):
                # a que está no calendário de agora vale mais; depois, a mandada por último
                return (r["rid"] in linked or r.get("id") in tasks, r["day"] in days, "id" in r, r["sent_at"] or r.get("created_at") or "")  # fmt: skip

            items.sort(key=rank, reverse=True)
            kept: list[dict] = []
            for r in items:
                live = r["rid"] in linked or r.get("id") in tasks
                # dois dias do mesmo mês que estão os dois no calendário: são duas entregas de verdade
                twin = next((k for k in kept if k["day"] == r["day"]), None)
                if live or (r["day"] in days and not twin):
                    kept.append(r)
                    continue
                stay = twin or (kept[0] if kept else None)
                worked = "id" in r and self._worked(r)
                if stay and r["rid"]:
                    why = f"Repetida: fica a do dia {self._dm(stay['day'])}"
                    out.append(self._row(r, why + (". Você já mexeu nesta" if worked else ""), not worked, stay))  # fmt: skip
                elif stay and twin:  # criada por mim, igual a outra no mesmo dia
                    out.append(
                        self._row(r, f"Igual a outra no dia {self._dm(stay['day'])}", False, stay)
                    )
                elif now and not days:
                    to = ", ".join(dict.fromkeys(ln["to"] for ln in now if ln["to"]))
                    out.append(self._row(r, f"No calendário de agora está com {to or 'outra pessoa'}", False, None))  # fmt: skip
                elif now and r["rid"]:
                    out.append(self._row(r, "O dia não é mais este no calendário", False, None))
                else:
                    kept.append(r)
        return sorted(out, key=lambda x: (not x["sure"], x["day"], x["title"]))

    @staticmethod
    def _dm(day: str) -> str:
        return f"{day[8:]}/{day[5:7]}"

    @staticmethod
    def _worked(r: dict) -> bool:
        """A pessoa já trabalhou nela: nunca vem marcada para sair."""
        items = json.loads(r["checklist"] or "[]")
        note = re.sub(r"^Sugerida por .*? \(equipe\)\.", "", r["notes"] or "").strip()
        return bool(
            r["used"] or r["done_note"] or r["share_id"] or r["waiting_since"] or r["status"] not in ("", "todo")
            or json.loads(r["files"] or "[]") or any(i.get("done") for i in items)
            or same(note) != same(r["sent_notes"])
        )  # fmt: skip

    def _row(self, r: dict, why: str, sure: bool, stay: dict | None) -> dict:
        return {"key": f"t{r['id']}" if r.get("id") else f"r{r['rid']}", "title": r["title"], "day": r["day"],
                "from": r["peer_nick"] or "", "why": why, "sure": sure, "waiting": not r.get("id"),
                "stays": {"title": stay["title"], "day": stay["day"]} if stay else None}  # fmt: skip

    def clean(self, keys: list[str]) -> dict:
        """Tira só o que a pessoa marcou E que ainda está na lista. Tarefas vão para Removidas."""
        ok = {x["key"] for x in self.repeated()}
        gone, asks = [], 0
        for k in dict.fromkeys(map(str, keys)):
            if k not in ok:
                continue
            if k[0] == "t":
                self.store.remove_task(int(k[1:]))
                gone.append(int(k[1:]))
            else:
                self.sync.answer(k[1:], "declined", "Repetida (limpeza)")
                asks += 1
        return {"tasks": gone, "asks": asks}

    def ask_clean(self) -> dict:
        """Administrador: pede para cada Track procurar as repetidas do próprio quadro."""
        if self.me not in self.admins():
            raise ValueError("só administradores podem pedir a limpeza")
        self.sync._save_info(clean={"id": secrets.token_hex(6), "at": datetime.now().isoformat(timespec="seconds"), "by": self.db.settings().get("team_nick") or ""})  # fmt: skip
        return {"mine": self.repeated()}

    def check_clean(self) -> None:
        c = self.sync._info.get("clean")
        if not isinstance(c, dict) or not c.get("id"):
            return
        if self.db.settings().get("team_clean_id") == c["id"]:
            return
        self.db.set_settings({"team_clean_id": str(c["id"])})
        n = len(self.repeated())
        if n and c.get("by") != self.db.settings().get("team_nick"):
            self.sync._say(f"🧹 {c.get('by') or 'A equipe'} pediu uma limpeza do Quadro",
                           f"Achei {n} {'demanda que parece repetida' if n == 1 else 'demandas que parecem repetidas'}. Nada sai sem você confirmar.",
                           kind="team", goto="clean")  # fmt: skip
