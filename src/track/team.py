r"""Equipe pela pasta compartilhada da área (sem servidor).

Cada Track grava SÓ o próprio arquivo em `<pasta>\pessoas\<id>.json` e lê o dos outros.
Ninguém grava no arquivo de ninguém: sem briga de arquivo. Gravação = arquivo temporário +
renomear (quem lê nunca pega um arquivo pela metade). A linha de sincronização roda a cada
3 s: grava se algo mudou (ou a cada minuto, para mostrar quem está com o Track aberto) e a
tela pergunta a cada 5 s. Sem rede (VPN caída) o Track segue normal e volta a sincronizar.

O que vai para a pasta (fase 1): apelido, mascote, XP de tarefas por dia (com teto diário e
sem tarefa criada e concluída em menos de 2 min) e quantas concluiu por dia. Nada de títulos,
notas ou Anotações.
"""

from __future__ import annotations

import json
import logging
import os
import re
import secrets
import tempfile
import threading
import time
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

from . import __version__, errors, lines, nbshare
from . import gamification as gm
from . import pet as petmod
from .files import TaskFiles
from .files import clean as clean_files
from .store import status_of

log = logging.getLogger(__name__)

FORMAT = 1  # versão do arquivo da pessoa
CAP_DAY = 300  # teto de XP por dia no ranking (o XP do jogo não muda)
QUICK_MIN = 2  # tarefa criada e concluída em menos disso não conta no ranking
KEEP_DAYS = 400  # dias de histórico no arquivo (dá para o ranking do ano)
SLOW_ROUND = (
    8  # s: volta da linha "equipe" mais longa que isso vai para o log, com o tempo de cada parte
)
HEARTBEAT = 60  # s: regrava para os outros saberem que está aberto
GONE = 15  # s: o arquivo precisa faltar esse tempo para a pessoa sair da lista
ONLINE = 150  # s: "aberto agora" se gravou há menos disso
PERIODS = ("day", "week", "month", "year")
METRICS = {
    "xp": "xp_days",
    "coins": "coin_days",
    "done": "done_days",
}  # ranking por XP, ossinhos ou tarefas
LOGO_MAX = 90_000  # data URL da imagem do logotipo (a tela reduz para 96 px)
SHARES = ("rank", "area", "all")  # o que a equipe vê do meu quadro (padrão: só demandas da área)
MAX_TASKS = 400
REQ_FIELDS = ("title", "notes", "due_date", "due_time", "priority", "agenda", "checklist")
SHARE_FIELDS = ("title", "due_date", "due_time", "priority")  # o que quem dividiu muda em todos
SHARE_DAYS = 60  # demanda compartilhada concluída continua no arquivo por N dias
SHARE_WAIT = 4  # s parado antes de mandar a edição para os outros (não avisa a cada letra)
NOTES_WAIT = 8  # o mesmo, quando só as anotações mudaram (texto longo, com pausas para pensar)
NOTES_MAX = 10000
DONE_WAIT = 6  # s concluída antes de contar para quem sugeriu (dá tempo de desfazer)
# Track de quem desenvolve e dá suporte: sempre admin (um reset não tira)
try:
    from .owner import OWNER
except ImportError:  # na cópia pública não existe: ninguém vira admin sozinho
    OWNER = ""
FAIL_GRACE = 25  # s de falha seguida antes de dizer "sem conexão" (rede pisca e volta)
DONE_DAYS = 7  # concluídas dos últimos N dias vão para o Concluído do colega
# brincadeiras com quem está no pódio: (tipo, frase do aviso). Não mexem em XP nem em ossinhos.
FUN = {
    "clap": ("react", "👏 {who} aplaudiu você no pódio"),
    "fire": ("react", "🔥 {who} disse que você está pegando fogo"),
    "wow": ("react", "😱 {who} ficou de queixo caído com você"),
    "bark": ("prank", "🐶 {dog} latiu para {pet} no pódio"),
    "ball": ("prank", "🎾 {dog} jogou uma bolinha em {pet}"),
    "steal": ("prank", "🦴 {dog} tentou roubar o osso de {pet}"),
    # 0.7.16 (versões antigas ignoram os tipos que não conhecem)
    "coffee": ("react", "☕ {who} chamou você para um café"),
    "thanks": ("react", "🙏 {who} agradeceu você"),
    "strong": ("react", "💪 {who} mandou força para você"),
    "party": ("react", "🎉 {who} disse que você mandou bem"),
    "water": ("prank", "💦 {dog} molhou {pet} com a mangueira"),
    "sock": ("prank", "🧦 {dog} roubou a meia de {pet}"),
    "dig": ("prank", "🕳️ {dog} cavou um buraco perto de {pet}"),
    "balloon": ("prank", "🎈 {dog} amarrou um balão em {pet}"),
    "snowball": ("prank", "❄️ {dog} jogou uma bola de neve em {pet}"),
    "confetti": ("prank", "🎊 {dog} jogou confete em {pet}"),
    "cheer": ("cheer", "👏 {who} aplaudiu você por {what}"),
    "visit": ("visit", "🐾 {dog} veio visitar a sua casinha"),
    "call": ("call", "📣 {who} chamou você para o {what}"),  # 0.8.0, do Parque/Escritório
    # 0.8.16, nos destaques da semana passada (`last_week`): só aparecem lá, sem aviso
    "w_wow": ("week", ""),
    "w_yay": ("week", ""),
    "w_rigged": ("week", ""),
}
MONTH_SHOWN = 7  # vencedor do mês: até este dia do mês seguinte (as reações duram FUN_DAYS)
RECORD_WEEKS = (
    4  # recorde só depois de tantas semanas com pontos (senão toda semana nova é recorde)
)
FUN_DAY = {
    "react": 5,
    "prank": 6,
    "cheer": 10,
    "visit": 6,
    "call": 5,
}  # quantas cada um manda por dia
FUN_SEASON = {"snowball": "natal", "confetti": "carnaval"}  # travessura que só existe na época
FUN_NEW = {"0.7.16": {"coffee", "thanks", "strong", "party", "water", "sock", "dig", "balloon",
                      "snowball", "confetti", "cheer", "visit"}, "0.8.0": {"call"},
           "0.8.16": {"w_wow", "w_yay", "w_rigged"}}  # fmt: skip
BACK_HOURS = 24  # dá para revidar uma travessura até N horas depois
# travessura que deixa marca: por quantas horas fica à vista. Só visual (0.7.17)
MARK_HOURS = {"balloon": 8, "sock": 8, "dig": 6, "steal": 4, "snowball": 4, "confetti": 4,
              "water": 2, "ball": 2}  # fmt: skip
MARK_ON_SENDER = {"sock", "steal"}  # a marca é o troféu: aparece em quem aprontou
MARK_MAX = 2  # por pessoa; a mais nova tira a mais antiga
VISIT_MIN = 60  # a visita fica na casinha do colega por N minutos
BELL_S = 1.0  # de quanto em quanto tempo olho o meu sino (um arquivo pequeno, aberto direto)
BELL_MAX = 16_000  # bytes: passou disso, o dono do sino recomeça o arquivo
GUESTS_MAX = 16  # visitas ao mesmo tempo (a cena mostra 12 cachorros; o resto fica embaixo dela)
# "Aconteceu na equipe": (ícone, passado, infinitivo); vão no meu arquivo por MOMENT_DAYS dias
MOMENTS = {
    "level": ("🎉", "chegou ao nível {n}", "chegar ao nível {n}"),
    "ach": ("🏅", "ganhou a conquista {name}", "ganhar a conquista {name}"),
    "missions": ("🎯", "fez as 3 missões do dia", "fazer as 3 missões do dia"),
    "chest": ("🎁", "abriu o baú da semana", "abrir o baú da semana"),
    "streak": ("🔥", "chegou a {n} dias seguidos", "chegar a {n} dias seguidos"),
}
MOMENT_DAYS = 3
FUN_DAYS = 7  # ficam no arquivo (e no pódio) por N dias
EVENT_PAST, EVENT_NEXT = 7, 28  # eventos do Calendário: de -7 a +28 dias


def _now() -> str:
    return datetime.now().replace(microsecond=0).isoformat(timespec="seconds")


def clean_nick(nick: str) -> str:
    n = re.sub(r"\s+", " ", str(nick or "")).strip()[:24]
    if not n:
        raise ValueError("escolha um apelido (aparece para a equipe)")
    return n


def folder(db) -> Path | None:
    raw = (db.settings().get("team_dir") or "").strip()
    return Path(raw) if raw else None


def suggested_dir() -> str:
    """Pasta `equipe` ao lado da pasta `versoes` (que todos da área já usam para atualizar)."""
    try:
        from . import updater

        v = updater.versions_dir()
    except Exception:
        v = None
    return str(v.parent / "equipe") if v else ""


def people_dir(base: Path) -> Path:
    return base / "pessoas"


def clean_team_name(name: str) -> str:
    n = re.sub(r"\s+", " ", str(name or "")).strip()[:40]
    if not n:
        raise ValueError("escreva um nome para a equipe")
    return n


def clean_logo(logo) -> dict | None:
    """Logotipo da equipe: {"emoji": "🦉"} ou {"img": "data:image/png;base64,..."} (pequena)."""
    if not logo:
        return None
    if not isinstance(logo, dict):
        raise ValueError("logotipo inválido")
    if logo.get("emoji"):
        e = str(logo["emoji"]).strip()
        if not e or len(e) > 8:
            raise ValueError("use um emoji só")
        return {"emoji": e}
    img = str(logo.get("img") or "")
    if not re.fullmatch(r"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+", img):
        raise ValueError("imagem inválida (use PNG ou JPG)")
    if len(img) > LOGO_MAX:
        raise ValueError("imagem grande demais")
    return {"img": img}


def read_info(base: Path) -> dict:
    """`equipe.json` na pasta: nome da equipe (qualquer membro pode mudar; vale para todos)."""
    for last in (False, True):
        try:
            data = json.loads((base / "equipe.json").read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except OSError:
            return {}
        except ValueError:  # pegou no meio de uma gravação: lê de novo
            if not last:
                time.sleep(0.05)
    return {}


def read_info_safe(base: Path) -> dict:
    """Para regravar: se o arquivo existe e não deu para ler agora, desiste (senão perdia o resto)."""
    for wait in (0.1, 0.3, None):
        try:
            data = json.loads((base / "equipe.json").read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except FileNotFoundError:
            return {}
        except (OSError, ValueError) as exc:
            if wait is None:
                raise ValueError("a pasta da equipe está ocupada; tente de novo") from exc
            time.sleep(wait)
    return {}


def peek(raw_dir: str) -> dict:
    """O que já existe numa pasta, sem entrar: nome da equipe e quantas pessoas."""
    p = Path(str(raw_dir or "").strip().strip('"'))
    if not str(raw_dir or "").strip() or not (p.is_absolute() or str(p).startswith("\\\\")):
        return {"ok": False, "exists": False, "name": "", "people": 0}
    try:
        exists = p.is_dir()
        n = len(list(people_dir(p).glob("*.json"))) if exists else 0
    except OSError as exc:
        return {"ok": False, "exists": False, "name": "", "people": 0, "error": _why(exc)}
    return {
        "ok": True,
        "exists": exists,
        "name": read_info(p).get("name", "") if exists else "",
        "people": n,
    }


# ------------------------------------------------------------ o meu arquivo
def _rev(data: dict | None) -> int:
    v = (data or {}).get("rev")
    return v if isinstance(v, int) and v > 0 else 0


def _admins(info: dict) -> list[str]:
    """Todos os admins: o primeiro (`admin`, que as versões antigas leem) e os incluídos depois."""
    more = info.get("admins") if isinstance(info.get("admins"), list) else []
    return [a for a in dict.fromkeys([info.get("admin"), *more]) if a and isinstance(a, str)]


def clean_notes(text) -> str:
    return str(text or "").strip()[:NOTES_MAX].strip()


def _swap_notes(cur: str, old: str, new: str) -> str:
    """Troca nas anotações da pessoa só o trecho que veio de quem mandou; o que ela escreveu fica.
    Se ela mexeu no trecho, a versão nova entra no fim (nada se perde)."""
    if old:
        m = re.search(r"(?:\A|(?<=\n\n))" + re.escape(old) + r"(?=\n|\Z)", cur)
        if m:
            return (cur[: m.start()] + new + cur[m.end() :]).strip()
    return f"{cur}\n\n{new}".strip() if new else cur


def _share_of(req: dict) -> dict:
    """Dados da demanda compartilhada que vieram no pedido, conferidos ({} = sugestão comum)."""
    s = req.get("share")
    if not isinstance(s, dict) or not re.fullmatch(r"[0-9a-f]{6,32}", str(s.get("id") or "")):
        return {}
    raw = s.get("people") if isinstance(s.get("people"), list) else []
    people = [
        {"id": str(p["id"])[:32], "nick": str(p.get("nick") or "?")[:24]}
        for p in raw[:50]
        if isinstance(p, dict) and p.get("id")
    ]
    return {"share_id": s["id"], "share_people": json.dumps(people, ensure_ascii=False)}


def _out(row) -> dict:
    """Pedido do banco para a tela (checklist vira lista)."""
    return {
        **dict(row),
        "checklist": json.loads(row["checklist"] or "[]"),
        "files": json.loads(dict(row).get("files") or "[]"),
        "share_people": json.loads(row["share_people"] or "[]"),
    }


def _changes(old: dict, new: dict) -> list[str]:
    """O que mudou no pedido, para o aviso: "prazo 20/12 → 22/12; prioridade alta"."""

    def due(r) -> str:
        if not r["due_date"]:
            return "sem prazo"
        d = date.fromisoformat(r["due_date"]).strftime("%d/%m")
        return f"{d} {r['due_time']}" if r["due_time"] else d

    out = []
    if old["title"] != new["title"]:
        out.append(f"antes: {old['title'][:60]}")
    if due(old) != due(new):
        out.append(f"prazo {due(old)} → {due(new)}")
    if old["priority"] != new["priority"]:
        out.append("prioridade " + ("baixa", "normal", "alta")[new["priority"]])
    for k, label in (("notes", "anotações"), ("checklist", "checklist"), ("agenda", "agenda")):
        if old[k] != new[k]:
            out.append(label)
    return out


def shared_states(store) -> dict:
    """Como está a MINHA parte de cada demanda compartilhada: {share_id: {...}}. Sem título nem texto."""
    since = (date.today() - timedelta(days=SHARE_DAYS)).isoformat()
    out = {}
    for r in store.db.all(
        "SELECT * FROM tasks WHERE share_id != '' AND (completed_at IS NULL OR completed_at >= ?) ORDER BY id",
        (since,),
    ):
        items = json.loads(r["checklist"] or "[]")
        state = "removed" if r["removed_at"] else "done" if r["completed_at"] else status_of(r)[0]
        out[r["share_id"]] = {
            "state": state,
            "done_at": r["completed_at"],
            "check": [sum(1 for i in items if i.get("done")), len(items)] if items else None,
        }
    return out


def shared_board(store, share: str) -> dict:
    """Quadro e eventos que a equipe pode ver. Só título, coluna, datas, prioridade, agenda e
    status; nunca notas, checklist (só a contagem), etiquetas ou Outlook. #privado nunca vai."""
    if share not in ("area", "all"):
        return {"tasks": [], "events": []}
    db = store.db
    today = date.today()
    t0 = today.isoformat()
    since = (today - timedelta(days=DONE_DAYS)).isoformat()
    # chamado da lista é demanda da área: aparece também em "só da área"
    area = "" if share == "all" else (
        "AND (t.agenda = 'area' OR t.also_area = 1 OR t.id IN (SELECT task_id FROM tickets))")  # fmt: skip
    tks = {x["task_id"]: x["id"] for x in db.all("SELECT id, task_id FROM tickets")}
    rows = db.all(
        "SELECT t.id, t.title, t.due_date, t.due_time, t.plan_date, t.priority, t.agenda, t.also_area, t.size, "
        "t.waiting_for, t.waiting_since, t.status, t.status_since, t.completed_at, t.checklist, t.position, c.kind "
        "FROM tasks t JOIN columns c ON c.id = t.column_id "
        f"WHERE t.removed_at IS NULL AND t.archived = 0 {area} "
        "AND (t.completed_at IS NULL OR t.completed_at >= ?) "
        "AND t.id NOT IN (SELECT tt.task_id FROM task_tags tt JOIN tags g ON g.id = tt.tag_id "
        "  WHERE LOWER(g.name) IN ('privado', 'privada', 'pessoal')) "
        "ORDER BY t.completed_at IS NOT NULL, t.position LIMIT ?",
        (since, MAX_TASKS),
    )
    # tarefa que nasceu de uma sugestão: leva o id do pedido (aleatório) para quem sugeriu se reconhecer
    reqs = {
        x["task_id"]: x["id"]
        for x in db.all(
            "SELECT id, task_id FROM team_requests WHERE dir = 'in' AND task_id IS NOT NULL"
        )
    }
    tasks = []
    for r in rows:
        if r["completed_at"]:
            col = "done"
        else:
            p, d = r["plan_date"], r["due_date"]
            dated = not (p and p > t0) and bool((p and p <= t0) or (d and d <= t0))
            col = "today" if r["kind"] in ("normal", "radar") and dated else r["kind"]
            if col not in ("today", "normal", "radar"):
                col = "normal"
        try:
            items = json.loads(r["checklist"] or "[]")
        except ValueError:
            items = []
        tasks.append(
            {
                "id": r["id"],
                "title": r["title"],
                "col": col,
                "due": r["due_date"],
                "time": r["due_time"],
                "plan": r["plan_date"],
                "prio": r["priority"],
                "agenda": "both" if r["also_area"] else r["agenda"],
                "waiting": r["waiting_for"] if r["waiting_since"] else "",
                "status": status_of(r)[0],
                "since": status_of(r)[1],
                "set": True,  # colega até a 0.8.17: sem isto, o Radar não aparece no farol dele
                "done_at": r["completed_at"],
                "check": [sum(1 for i in items if i.get("done")), len(items)] if items else None,
                "req": reqs.get(r["id"], ""),
                "tk": tks.get(r["id"]),  # número do chamado
            }
        )
    evs = store.cal_events_between(
        today - timedelta(days=EVENT_PAST), today + timedelta(days=EVENT_NEXT)
    )
    events = [
        {
            "title": e["title"],
            "day": e["day"],
            "time": e["time"],
            "end": e["end_time"],
            "kind": e["kind"],
            "agenda": e["agenda"],
        }  # fmt: skip
        for e in evs
        if share == "all" or e["agenda"] in ("area", "world")
    ]
    return {"tasks": tasks, "events": events}


def my_card(store) -> dict:
    db = store.db
    st = db.settings()
    since = (date.today() - timedelta(days=KEEP_DAYS)).isoformat()
    since = max(since, st.get("game_reset_at") or "")  # ranking zerado: só conta o que veio depois
    xp_days: dict[str, int] = {}
    for r in db.all(
        "SELECT substr(x.at, 1, 10) AS d, SUM(x.xp) AS xp FROM xp_log x "
        "LEFT JOIN tasks t ON t.id = x.task_id WHERE x.at >= ? AND NOT ("
        "  t.completed_at IS NOT NULL AND "
        "  (julianday(t.completed_at) - julianday(t.created_at)) * 1440 < ?"
        ") GROUP BY d",
        (since, QUICK_MIN),
    ):
        xp = max(0, min(CAP_DAY, int(r["xp"] or 0)))
        if xp:
            xp_days[r["d"]] = xp
    done_days = {
        r["d"]: r["n"]
        for r in db.all(
            "SELECT substr(completed_at, 1, 10) AS d, COUNT(*) AS n FROM tasks "
            "WHERE completed_at > ? AND removed_at IS NULL GROUP BY d",
            (since,),
        )
    }
    coin_days = {
        r["d"]: r["n"]
        for r in db.all(
            "SELECT substr(at, 1, 10) AS d, SUM(amount) AS n FROM coin_log "
            "WHERE at >= ? AND amount > 0 AND reason NOT IN ('recuperado', 'presente') GROUP BY d",
            (since,),
        )
    }
    total = db.scalar("SELECT COALESCE(SUM(xp), 0) FROM xp_log") or 0
    level = gm.level_info(max(0, total))["level"]
    days = {
        date.fromisoformat(r["d"])
        for r in db.all(
            "SELECT DISTINCT substr(completed_at, 1, 10) AS d FROM tasks WHERE completed_at > ?",
            (since,),
        )
    }
    streak = gm.streak(days, date.today(), bool(st.get("weekend_streak")))
    return {
        "format": FORMAT,
        "id": st.get("team_id"),
        "nick": st.get("team_nick") or "",
        "app": __version__,
        "tickets": bool(st.get("tickets_enabled") and st.get("tickets_path")),
        "reset": st.get("team_reset_id") or "",
        "named": st.get("team_named_id") or "",  # última troca de apelido do admin já aplicada
        "back": st.get("team_removed_id") or "",  # voltou depois desta remoção
        "pet": {
            "id": str(st.get("pet_dog") or "1"),
            "name": st.get("pet_name") or "",
            "level": level,
            "title": gm.LEVEL_TITLES[min(level, len(gm.LEVEL_TITLES)) - 1],
            "look": st.get("pet_look") or 0,
            "outfit": st.get("pet_outfit") or {},
            "breed": st.get("pet_breed") or "vira",
            "color": st.get("pet_color") or "",
            "extra": st.get("pet_extra") or {},
            "house": petmod.clean_house(st.get("pet_house")),
            "temper": st.get("pet_temper") or "surprise",
            "gender": st.get("pet_gender") or "",
            # os outros cachorros (versões antigas ignoram e mostram só o escolhido)
            "others": [
                {k: d[k] for k in (*petmod.DOG_FIELDS, "id") if k != "coats"}
                for d in store.dogs(st, level)
                if not d["active"]
            ],
            "toys": [
                {"id": r["item"], "name": petmod.ITEMS[r["item"]][2]}
                for r in db.all("SELECT item FROM pet_items ORDER BY item")
                if r["item"] in petmod.ITEMS and petmod.ITEMS[r["item"]][1] == "toy"
            ],
        },
        "game": store.game_card(),
        "shares": shared_states(store),
        "streak": streak,
        "coin_days": coin_days,
        "xp_days": xp_days,
        "done_days": done_days,
        "share": st.get("team_share") if st.get("team_share") in SHARES else "area",
        "play": bool(st.get("team_play", True)),
        "jokes": bool(st.get("team_jokes", True)),
        "fun": recent_fun(st.get("team_fun")) if st.get("team_play", True) else [],
        "marks_off": [str(i)[:40] for i in (st.get("team_marks_off") or [])][-60:],
        "moments": moments(db, st, streak),
        "nb_notes": nbshare.my_notes(st),  # "Notificar" das anotações da equipe
        "nb_editing": nbshare.editing(st),
        "board_day": date.today().isoformat(),
        **shared_board(store, st.get("team_share") or "area"),
    }


def recent_fun(items) -> list[dict]:
    """Só o que está inteiro e é dos últimos FUN_DAYS dias (o arquivo do colega pode vir com qualquer coisa)."""
    since = (date.today() - timedelta(days=FUN_DAYS - 1)).isoformat()
    return [
        {"id": e["id"], "to": e["to"], "kind": e["kind"], "at": e["at"],
         **({"ok": bool(e["ok"])} if "ok" in e else {}),
         **{k: str(e[k])[:60] for k in ("ref", "back") if e.get(k)},
         **({"dogs": [str(d)[:8] for d in e["dogs"][:petmod.MAX_DOGS]]}
            if isinstance(e.get("dogs"), list) and e["dogs"] else {})}
        for e in (items if isinstance(items, list) else [])
        if isinstance(e, dict) and e.get("kind") in FUN and str(e.get("at") or "") >= since
        and e.get("id") and e.get("to")
    ]  # fmt: skip


def travelers(e: dict, pet: dict) -> list[dict]:
    """Quais cachorros da pessoa foram nesta visita. O evento guarda quem foi (0.8.12): antes valia o
    escolhido de agora, e a visita trocava de cachorro quando o dono mexia na casinha dele."""
    others = [d for d in pet.get("others") or [] if isinstance(d, dict)]
    pack = {str(d.get("id") or ""): d for d in [*others, pet]}
    base = {"level": pet.get("level") or 1}
    went = [{**base, **{k: v for k, v in pack[i].items() if k != "others"}} for i in e.get("dogs") or [] if i in pack]  # fmt: skip
    return went or [{**base, **{k: v for k, v in pet.items() if k != "others"}}]


def moments(db, st: dict, streak: int) -> list[dict]:
    """O que aconteceu comigo nos últimos dias e a equipe pode aplaudir. Só números, nunca títulos."""
    since = (date.today() - timedelta(days=MOMENT_DAYS - 1)).isoformat()
    reset = st.get("team_reset_id") or ""
    out = []
    # nível: soma o XP até antes da janela e vê onde passou de nível dentro dela
    total = db.scalar("SELECT COALESCE(SUM(xp), 0) FROM xp_log WHERE at < ?", (since,)) or 0
    level = gm.level_info(max(0, total))["level"]
    for r in db.all("SELECT xp, at FROM xp_log WHERE at >= ? ORDER BY at, id", (since,)):
        total += r["xp"] or 0
        now = gm.level_info(max(0, total))["level"]
        if now > level:
            out.append({"id": f"l{now}{reset}", "kind": "level", "at": r["at"], "n": now})
        level = now
    for r in db.all("SELECT code, unlocked_at FROM achievements WHERE unlocked_at >= ?", (since,)):
        a = gm.ACH_BY_CODE.get(r["code"])
        if a:
            out.append({"id": f"a{r['code']}{reset}", "kind": "ach", "at": r["unlocked_at"],
                        "name": f"{a[1]} {a[2]}"})  # fmt: skip
    for r in db.all(
        "SELECT code, period, done_at FROM challenges WHERE code IN ('d_all', 'chest') AND done_at >= ?",
        (since,),
    ):
        kind = "missions" if r["code"] == "d_all" else "chest"
        out.append({"id": f"{kind[0]}{r['period']}", "kind": kind, "at": r["done_at"]})
    if streak >= 5 and streak % 5 == 0:
        last = db.scalar("SELECT MAX(completed_at) FROM tasks WHERE completed_at IS NOT NULL") or ""
        if last[:10] >= since:
            out.append({"id": f"s{streak}{last[:10]}", "kind": "streak", "at": last, "n": streak})
    return sorted(out, key=lambda m: m["at"], reverse=True)[:12]


def moment_text(m: dict, past: bool = True) -> str:
    _, done, todo = MOMENTS[m["kind"]]
    return (done if past else todo).format(n=m.get("n") or "", name=m.get("name") or "")


def clean_moments(items) -> list[dict]:
    """Momentos do arquivo de um colega, conferidos."""
    since = (date.today() - timedelta(days=MOMENT_DAYS - 1)).isoformat()
    out = []
    for m in items if isinstance(items, list) else []:
        if not isinstance(m, dict) or m.get("kind") not in MOMENTS or not m.get("id"):
            continue
        at = str(m.get("at") or "")
        if at < since:
            continue
        n = m.get("n") if isinstance(m.get("n"), int) else None
        out.append({"id": str(m["id"])[:40], "kind": m["kind"], "at": at[:19], "n": n,
                    "name": str(m.get("name") or "")[:60]})  # fmt: skip
    return out


def _ver(v: str) -> tuple:
    try:
        return tuple(int(x) for x in str(v).split("."))
    except ValueError:
        return (0,)


def base_dir(where: str) -> Path:
    """A pasta dos chamados: aceita também o caminho da própria planilha."""
    p = Path(where)
    return p.parent if p.suffix.lower().startswith(".xls") else p


def _near(base: Path, path: Path) -> str:
    """A pasta dos chamados vista da pasta da equipe: serve mesmo se a letra da unidade muda."""
    try:
        rel = os.path.relpath(path, base)
    except ValueError:  # outra unidade ou outro servidor
        return str(path)
    return rel if rel.count("..") <= 3 else str(path)


def _write_over(path: Path, body: bytes) -> None:
    """Grava no próprio arquivo, sem trocar: serve quando outro computador está lendo.

    Uma gravação só, completada com espaços (JSON aceita) até um tamanho que quase nunca muda:
    quem lê nesse instante pega o arquivo inteiro, o de antes ou o de agora.
    """
    with open(path, "r+b", buffering=0) as f:
        size = max(os.fstat(f.fileno()).st_size, -(-len(body) // 4096) * 4096)
        f.write(body.ljust(size))


def _write_atomic(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.stem}.{os.getpid()}.tmp")
    body = json.dumps(data, ensure_ascii=False, sort_keys=True).encode("utf-8")
    try:
        tmp.write_bytes(body)
        # outro Track lendo o arquivo neste instante trava a troca no Windows: espera e tenta de novo
        for wait in (0.05, 0.1, 0.2, 0.4, None):
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if wait is None:
                    break
                time.sleep(wait)
        # o Windows não troca um arquivo aberto, mesmo só para leitura (com muita gente na
        # equipe acontece sempre), nem um que outra pessoa criou, em algumas pastas
        _write_over(path, body)
        tmp.unlink(missing_ok=True)
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


class TeamSync:
    """Sincroniza com a pasta em segundo plano; a tela lê da memória (sem esperar a rede).

    A linha `equipe` (a cada 3 s) grava o meu arquivo se algo mudou e relê a pasta. Ranking,
    quadro do colega e Configurações respondem na hora com a última leitura; o meu cartão é
    sempre o de agora (lido do banco local)."""

    def __init__(self, store, cache_ttl: float = 8.0, notify=None) -> None:
        self.store = store
        self.files = TaskFiles(store, lambda: folder(self.db))  # anexos (0.8.15)
        self.nb = nbshare.NbShare(self)  # anotações da equipe (0.8.3)
        self.lines = lines.Lines(self)  # demandas designadas nas páginas (0.8.22)
        self.notify = (
            notify  # (título, texto, kind=...) -> aviso na tela e no Windows (Scheduler.push)
        )
        self.db = store.db
        self.lock = threading.RLock()
        self.cache_ttl = cache_ttl  # leitura da pasta mais velha que isso: relê na hora
        self._last_body = ""
        self._last_write = 0.0
        self._files: dict[str, tuple[float, int, dict]] = {}
        self._people: list[dict] = []
        self._bell_at: tuple[Path, int] | None = None  # (meu sino, até onde já li)
        self._fun_lock = threading.Lock()  # a volta e o sino avisam: um de cada vez
        self._guests: dict[str, list[dict]] = {}  # visita de Track antigo -> quem eu vi chegar
        self._missing: dict[str, float] = {}  # arquivo -> desde quando não aparece na pasta
        self.grace = GONE if cache_ttl else 0
        self._read_at = 0.0
        self._loaded = False  # já leu a pasta com sucesso pelo menos uma vez
        self._info: dict = {}
        self._tickets_next = 0.0  # pasta dos chamados: quando tentar de novo
        self._tickets_wait = 60.0 if cache_ttl else 0.0
        self._suggested: str | None = None
        self._fp = None
        self._card: dict | None = None
        self._noted: set[str] = set()  # quedas já anotadas em errors.py
        self._fails: dict[str, tuple[float, str]] = {}  # gravar/ler -> (desde quando, motivo)
        # aceitar (tela) e receber edição (linha `equipe`) ao mesmo tempo: a edição se perdia
        self._req_lock = threading.RLock()
        self._share_wait: dict[str, tuple[dict, float]] = {}
        self._done_wait: dict[tuple, float] = {}  # (pedido, comentário) -> desde quando vi assim
        self.fail_grace = FAIL_GRACE if cache_ttl else 0
        self.last_ok = ""
        self._stop = threading.Event()
        self._sync_lock = threading.Lock()  # uma volta por vez (linha `equipe` x botão Atualizar)
        # separado do `lock`: gravar na rede pode levar segundos e a tela usa o `lock` (card)
        self._write_lock = threading.Lock()
        # equipe.json: uma alteração por vez (ler, mudar e gravar), e a leitura antiga não a desfaz
        self._info_lock = threading.RLock()
        self._info_n = 0
        self._thread: threading.Thread | None = None

    # ---------------------------------------------------- conexão com a pasta
    # Uma falha solta é normal (arquivo sendo lido por outro Track, Wi-Fi que pisca): só vira "sem
    # conexão" se continuar por FAIL_GRACE s. Antes, um tropeço ficava na tela até a próxima gravação.
    @property
    def error(self) -> str:
        now = time.time()
        return next((why for t, why in self._fails.values() if now - t >= self.fail_grace), "")

    def _failed(self, op: str, exc: OSError) -> None:
        if op not in self._fails:
            log.info("equipe: falha ao %s a pasta: %r", op, exc)
        since = self._fails.get(op, (time.time(),))[0]
        self._fails[op] = (since, _why(exc))
        if op not in self._noted and time.time() - since >= self.fail_grace:
            self._noted.add(op)  # uma vez por queda (a volta é a cada 3 s)
            errors.record(errors.classify(exc, "team"), f"{errors.where(exc)} · {op}")

    def _worked(self, op: str) -> None:
        old = self._fails.pop(op, None)
        self._noted.discard(op)
        if old and time.time() - old[0] >= self.fail_grace:
            log.info("equipe: voltou a %s a pasta (ficou %.0f s sem)", op, time.time() - old[0])

    def check_folder(self) -> dict:
        """Configurações › Equipe › Testar conexão: cada passo, para saber onde está o problema."""
        base = folder(self.db)
        if not base:
            return {
                "ok": False,
                "dir": "",
                "steps": [["Entrar na equipe", False, "este Track não está em nenhuma equipe"]],
            }
        steps = []

        def step(name: str, fn) -> bool:
            t = time.time()
            try:
                txt = fn()
                steps.append([name, True, f"{txt} · {time.time() - t:.1f} s"])
                return True
            except OSError as exc:
                steps.append([name, False, _why(exc)])
                return False

        def write() -> str:
            fd, name = tempfile.mkstemp(prefix=".teste-", dir=people_dir(base))
            os.write(fd, b"ok")
            os.close(fd)
            os.replace(name, name + "2")
            os.unlink(name + "2")
            return "gravou e trocou um arquivo"

        ok = step("Achar a pasta", lambda: f"{len(os.listdir(base))} itens")
        ok = ok and step("Ler a equipe", lambda: f"{len(os.listdir(people_dir(base)))} arquivos")
        ok = ok and step("Gravar", write)

        def change() -> str:
            f = base / "equipe.json"
            if not f.exists():
                return "ainda não existe"
            with open(f, "r+b"):  # só abre para gravar; não muda nada
                return "pode alterar"

        ok = ok and step("Alterar o arquivo da equipe", change)
        if ok:
            self.publish(force=True)
            self.refresh()
        return {"ok": ok and not self._fails, "steps": steps, "dir": str(base)}

    # ---------------------------------------------------- ciclo
    def start(self, every: float = 3.0) -> None:
        if self._thread:
            return

        def loop() -> None:
            wait = min(every, 0.5)  # a primeira leitura não espera a volta inteira
            while not self._stop.wait(wait):
                wait = every
                try:
                    if folder(self.db):
                        self._round()
                except Exception as exc:  # nunca derruba o programa
                    log.warning("equipe: falha ao sincronizar", exc_info=True)
                    if (spot := errors.where(exc)) not in self._noted:
                        self._noted.add(spot)
                        errors.record("TRK-310", spot)

        self._thread = threading.Thread(target=loop, name="equipe", daemon=True)
        self._thread.start()
        self.nb.start()  # anotações da equipe na linha delas

        def bell() -> None:
            wait = BELL_S
            while not self._stop.wait(wait):
                try:
                    wait = BELL_S if self.check_bell() else 10.0  # rede fora: não insiste
                except Exception:
                    log.warning("equipe: falha no sino", exc_info=True)
                    wait = 10.0

        threading.Thread(target=bell, name="sino", daemon=True).start()

    # ---------------------------------------------------- sino: brincadeira e visita chegam na hora (0.8.12)
    # A volta da linha `equipe` lê o arquivo de todos, e o Windows guarda a lista da pasta da rede por uns
    # 10 s: o aviso podia levar 1 min. Quem manda escreve também uma linha em `sinais/<id de quem recebe>.txt`,
    # que o dono abre direto a cada segundo. Se a linha se perder, o caminho de sempre entrega.
    def _bell_file(self, pid: str) -> Path | None:
        base = folder(self.db)
        ok = base and re.fullmatch(r"[\w-]{4,40}", str(pid or ""))
        return base / "sinais" / f"{pid}.txt" if ok else None

    def _ring(self, to: str, ev: dict) -> None:
        f = self._bell_file(to)
        if not f:
            return
        line = json.dumps(
            {"from": self.db.settings().get("team_id"), "fun": ev}, ensure_ascii=False
        )
        try:
            f.parent.mkdir(parents=True, exist_ok=True)
            with open(f, "ab") as out:
                out.write(line.encode("utf-8") + b"\n")
        except OSError as exc:
            log.info("equipe: sino não tocou (%s); vai pelo caminho de sempre", _why(exc))

    def check_bell(self) -> bool:
        """Lê o que chegou no meu sino e avisa. Devolve False se a pasta não respondeu."""
        f = self._bell_file(self.db.settings().get("team_id") or "")
        if not f or not self._loaded:  # sem equipe, ou a primeira leitura ainda não acabou
            return True
        try:
            if (
                self._bell_at is None or self._bell_at[0] != f
            ):  # ao abrir, o que já estava lá vem pela volta normal
                f.parent.mkdir(parents=True, exist_ok=True)
                with open(f, "ab") as own:  # já deixa criado: o Windows demora a notar arquivo novo
                    self._bell_at = (f, own.tell())
                return True
            with open(f, "rb") as src:
                size, pos = src.seek(0, os.SEEK_END), self._bell_at[1]
                src.seek(pos if pos <= size else 0)
                body = src.read(64_000)
                pos = src.tell()
            cut = body.rfind(b"\n") + 1  # linha pela metade: fica para a próxima
            pos -= len(body) - cut
            if pos > BELL_MAX:
                with open(f, "wb"):
                    pos = 0
            self._bell_at = (f, pos)
        except OSError:
            return False
        got = False
        for raw in body[:cut].splitlines():
            try:
                d = json.loads(raw)
                evs, who = recent_fun([d["fun"]]), str(d["from"])
            except (ValueError, TypeError, KeyError):
                continue
            for ev in evs:
                got = self._add_fun(who, ev) or got
        if got:
            self.check_fun()
        return True

    def _add_fun(self, who: str, ev: dict) -> bool:
        """Põe o que veio pelo sino no que já li do arquivo da pessoa, até a próxima leitura trazer."""
        got = False
        for p in [*(x[2] for x in self._files.values()), *self._people]:
            if p.get("id") == who and p.get("play", True):
                fun = p["fun"] if isinstance(p.get("fun"), list) else []
                if not any(isinstance(e, dict) and e.get("id") == ev["id"] for e in fun):
                    p["fun"] = [*fun, ev]
                    got = True
        return got

    def stop(self) -> None:
        self._stop.set()

    def _round(self, force: bool = False) -> None:
        with self._sync_lock:
            took, t0 = [], time.monotonic()

            def step(name, fn, *a, **k):
                t = time.monotonic()
                fn(*a, **k)
                took.append((name, time.monotonic() - t))

            step("gravar", self.publish, force=force)
            step("ler", self.refresh)
            # "Notificar" das anotações: só memória, logo depois de ler (antes do que demora na rede)
            step("recados", self.nb.notes, self.db.settings())
            # o que vira aviso primeiro (pedidos, edições, concluídas); dono e chamados podem demorar na rede
            step("pedidos", self.check_mail)
            step("compartilhadas", self.check_shares)
            step("concluidas", self.check_done)
            step("designadas", self.lines.run)
            step("limpeza", self.lines.check_clean)
            step("anexos", self.files.sync, wait=not self.cache_ttl)
            step("brincadeiras", self.check_fun)
            step("gravar de novo", self.publish)  # o que mudou nesta volta vai já, não na próxima
            step("dono", self.check_owner)
            step("chamados", self.check_tickets)
            if not self.nb._thread or force:  # testes (sem linhas) e Atualizar: aqui mesmo
                step("cadernos", self.nb.run, force)
            total = time.monotonic() - t0
            if total > SLOW_ROUND:  # rede lenta: o log mostra qual parte pesa
                log.info("equipe: volta lenta %.1f s (%s)", total,
                         ", ".join(f"{n} {s:.1f}" for n, s in took if s >= 0.5))  # fmt: skip

    def sync_now(self) -> dict:
        """Botão Atualizar do Ranking: grava o meu e lê o de todos agora, sem esperar a próxima volta."""
        if not folder(self.db):
            return {"ok": False, "error": "este Track não está em nenhuma equipe"}
        self._round(force=True)
        why = next(
            (w for _, w in self._fails.values()), ""
        )  # aqui sem tolerância: a pessoa pediu agora
        return {"ok": not why, "error": why, "at": _now()}

    # ---------------------------------------------------- o meu cartão (banco local, rápido)
    def _fingerprint(self) -> str:
        """Muda a cada gravação no banco (contador do SQLite, uma conexão só) ou virada do dia."""
        with self.db.lock:
            n = self.db.conn.total_changes
        return f"{n}|{date.today().isoformat()}"

    def card(self) -> dict:
        with self.lock:
            fp = self._fingerprint()
            if fp != self._fp or self._card is None:
                self._card, self._fp = my_card(self.store), fp
            return self._card

    def publish(self, force: bool = False) -> bool:
        """Grava o meu arquivo se mudou (ou passou do HEARTBEAT). Devolve True se gravou."""
        with self._write_lock:
            base = folder(self.db)
            if not base or not self.db.settings().get("team_id"):
                return False
            card = self.card()
            body = json.dumps(card, sort_keys=True, ensure_ascii=False)
            stale = time.time() - self._last_write >= HEARTBEAT
            if not force and body == self._last_body and not stale:
                return False
            try:
                _write_atomic(people_dir(base) / f"{card['id']}.json", {**card, "seen_at": _now()})
            except OSError as exc:
                self._failed("gravar", exc)
                return False
            self._last_body, self._last_write = body, time.time()
            self._worked("gravar")
            self.last_ok = _now()
            return True

    # ---------------------------------------------------- leitura da pasta (rede)
    def refresh(self) -> None:
        base = folder(self.db)
        if not base:
            self._people, self._info, self._read_at = [], {}, time.time()
            return
        out = []
        try:
            # scandir: a lista já traz data e tamanho (no Windows, uma ida só à rede em vez de uma
            # por pessoa). Se a rede cai, dá erro em vez de uma lista vazia.
            with os.scandir(people_dir(base)) as it:
                found = [
                    (e.name, e.stat()) for e in it if e.name.endswith(".json") and e.name[0] != "."
                ]
        except OSError as exc:
            self._failed("ler", exc)
            self._read_at = time.time()
            return
        self._worked("ler")
        seen = set()
        for name, s in found:
            f = people_dir(base) / name
            try:
                hit = self._files.get(f.name)
                if hit and hit[0] == s.st_mtime and hit[1] == s.st_size:
                    data = hit[2]
                else:
                    data = json.loads(f.read_text(encoding="utf-8"))
                    if not isinstance(data, dict) or not data.get("id"):
                        continue
                    self._files[f.name] = (s.st_mtime, s.st_size, data)
                seen.add(f.name)
                out.append(data)
            except (OSError, ValueError):
                # sendo trocado agora: fica a última leitura (senão a pessoa piscava no ranking)
                if f.name in self._files:
                    seen.add(f.name)
                    out.append(self._files[f.name][2])
        now = time.time()
        for k in list(self._files):
            if k in seen:
                self._missing.pop(k, None)
            elif now - self._missing.setdefault(k, now) < self.grace:
                out.append(self._files[k][2])
            else:  # saiu da equipe
                self._files.pop(k, None)
                self._missing.pop(k, None)
        # equipe.json sendo trocado agora: fica o que já sabia (senão o nome e o admin piscavam)
        n = self._info_n
        info = read_info(base)
        if info and n == self._info_n:  # alguém gravou aqui enquanto a rede lia: vale o gravado
            self._info = info
        self._people, self._read_at = self._managed(out), time.time()
        self._loaded = True
        self._apply_reset()
        self._apply_admin()

    # ---------------------------------------------------- zerar o ranking de todos
    # Ninguém mexe no arquivo de ninguém: quem zera grava `reset` em equipe.json e cada Track, ao
    # ler a pasta, zera os próprios números (com cópia de segurança antes). Só uma vez por pedido.
    def _reset_info(self) -> dict:
        r = self._info.get("reset")
        return r if isinstance(r, dict) and r.get("id") else {}

    def _apply_reset(self) -> None:
        r = self._reset_info()
        with self.lock:
            if not r or self.db.settings().get("team_reset_id") == r["id"]:
                return
            copy = self.store.reset_game(str(r.get("at") or "") or None)
            self.db.set_settings({"team_reset_id": str(r["id"])})
        log.info("equipe: ranking zerado por %s (cópia em backups/%s)", r.get("by"), copy)
        self._kick()
        self._say(
            "🏁 O ranking recomeçou do zero",
            f"{r.get('by') or 'A equipe'} zerou nível, XP e ossinhos de todos. Suas tarefas continuam iguais.",
            kind="reset",
        )

    def reset_all(self) -> dict:
        base = folder(self.db)
        if not base:
            raise ValueError("entre na equipe primeiro")
        me = self.db.settings().get("team_id")
        info = read_info(base)
        if _admins(info) and me not in _admins(info):
            raise ValueError("só um admin da equipe pode zerar")
        nick = self.db.settings().get("team_nick") or ""
        self._save_info(
            admin=info.get("admin") or me,
            reset={"id": secrets.token_hex(6), "at": _now(), "by": nick},
        )
        self._apply_reset()
        return self.status()

    # ---------------------------------------------------- admin da equipe
    # O admin também não mexe no arquivo de ninguém: grava a ordem em equipe.json (`names`,
    # `removed`) e cada Track aplica em si uma vez. Enquanto a pessoa não abre o Track, os outros
    # já mostram o apelido novo e escondem quem saiu. É combinado, não segurança: quem tem acesso
    # de gravação à pasta consegue mexer no arquivo à mão.
    def _order(self, kind: str, pid: str | None) -> dict:
        all_ = self._info.get(kind)
        o = all_.get(pid) if isinstance(all_, dict) and pid else None
        return o if isinstance(o, dict) and o.get("id") else {}

    def _managed(self, people: list[dict]) -> list[dict]:
        out = []
        for p in people:
            gone, named = self._order("removed", p["id"]), self._order("names", p["id"])
            if gone and p.get("back") != gone["id"]:
                continue
            if named.get("nick") and p.get("named") != named["id"]:
                p = {**p, "nick": str(named["nick"])[:24]}
            out.append(p)
        return out

    def _apply_admin(self) -> None:
        st = self.db.settings()
        me, who = st.get("team_id"), "O admin"
        mine = me in _admins(self._info)
        if mine != bool(st.get("team_admin_told")):
            self.db.set_settings({"team_admin_told": mine})
            if mine and self._info.get("admin") != me:
                self._say(
                    "👑 Você agora é admin da equipe",
                    "Configurações › Equipe: apelidos, pessoas e zerar o ranking.",
                    kind="info",
                )
        gone, named = self._order("removed", me), self._order("names", me)
        if gone and gone["id"] != st.get("team_removed_id"):
            self.db.set_settings({"team_removed_id": gone["id"]})
            self.leave()
            self._say(
                "👋 Você saiu da equipe",
                f"{gone.get('by') or who} tirou você do ranking. Suas tarefas, XP e cachorro continuam iguais.",
                kind="reset",
            )
        elif named.get("nick") and named["id"] != st.get("team_named_id"):
            nick = str(named["nick"])[:24]
            self.db.set_settings({"team_nick": nick, "team_named_id": named["id"]})
            self._kick()
            self._say(
                f"✏️ Seu apelido agora é {nick}",
                f"{named.get('by') or who} mudou na equipe. Para trocar: Configurações › Equipe.",
                kind="reset",
            )

        tk = self._order("ticket_names", me)  # nome na lista de chamados, definido pelo admin
        if tk.get("name") and tk["id"] != st.get("tickets_named_id"):
            name = str(tk["name"])[:120]
            self.db.set_settings({"tickets_name": name, "tickets_named_id": tk["id"]})
            if name != st.get("tickets_name") and st.get("tickets_enabled"):
                self._say(f"🎫 Seus chamados são os de {name}",
                          f"{tk.get('by') or who} definiu o seu nome na lista.", kind="info")  # fmt: skip

    def ticket_team(self) -> dict:
        """Nomes na lista de chamados: quem definiu o meu (trava a escolha) e, para admin, os de todos."""
        me = self.db.settings().get("team_id")
        if not me or not folder(self.db):
            return {"locked": "", "team": []}
        admin, mine = me in _admins(self._info), self._order("ticket_names", me)
        team = [
            {"id": p["id"], "nick": p.get("nick") or "?",
             "name": self._order("ticket_names", p["id"]).get("name") or "",
             "on": p.get("tickets")}  # None = versão antiga, não informa
            for p in self._people if p.get("id") != me
        ] if admin else []  # fmt: skip
        return {"locked": "" if admin or not mine.get("name") else mine.get("by") or "O admin",
                "team": sorted(team, key=lambda p: p["nick"].lower())}  # fmt: skip

    # ---------------------------------------------------- chamados ligados sozinhos (0.7.22)
    def check_tickets(self) -> None:
        """O admin deu o nome a alguém: o Track dessa pessoa liga os chamados na mesma pasta.

        O que a pessoa fez à mão vale mais: pasta escolhida por ela ou chamados desligados ficam
        como estão. Cada indicação é aplicada uma vez só, então desligar depois também vale.
        """
        base = folder(self.db)
        if not base or time.time() < self._tickets_next:
            return
        st, info = self.db.settings(), self._info
        me = st.get("team_id")
        at = info.get("tickets_dir")
        at = at if isinstance(at, dict) and at.get("id") and at.get("path") else {}
        admins = _admins(info)
        if me in admins and (not at or at.get("by_id") == me or at.get("by_id") not in admins):
            # quem indica é um admin só: dois não ficam trocando a pasta um do outro
            if not st.get("tickets_enabled") or not st.get("tickets_path"):
                return
            if not info.get("ticket_names"):
                return
            path = _near(base, base_dir(str(st["tickets_path"])))
            if at.get("path") == path:
                return
            try:
                self._save_info(tickets_dir={"id": secrets.token_hex(6), "path": path, "by_id": me})
            except ValueError:
                log.warning("equipe: não deu para indicar a pasta dos chamados", exc_info=True)
                self._tickets_next = time.time() + self._tickets_wait
            return
        name = self._order("ticket_names", me).get("name")
        if not at or not name or st.get("tickets_dir_id") == at["id"]:
            return
        path = os.path.normpath(os.path.join(base, str(at["path"])))
        try:
            found = Path(path).is_dir()
        except OSError:
            found = False
        if not found:  # rede fora ou sem acesso à pasta: tenta mais tarde
            self._tickets_next = time.time() + self._tickets_wait
            return
        st = self.db.settings()  # de novo: a pessoa pode ter mexido enquanto a rede respondia
        on, cur = bool(st.get("tickets_enabled")), str(st.get("tickets_path") or "")
        new = {"tickets_dir_id": at["id"]}
        take = not cur or (on and cur == st.get("tickets_auto_path"))
        if take:
            new |= {"tickets_enabled": True, "tickets_path": path, "tickets_auto_path": path}
        self.db.set_settings(new)
        if take and not on:
            self._say("🎫 Seus chamados agora entram no Quadro",
                      f"São os de {name}. Para desligar: Configurações › Chamados.", kind="info")  # fmt: skip

    def check_owner(self) -> bool:
        """O dono (OWNER) entra sozinho em `admins` se não estiver (reset, ou alguém tirou).
        Só grava se leu o equipe.json direito: arquivo vazio na leitura não apaga o resto."""
        base, me = folder(self.db), self.db.settings().get("team_id")
        if not OWNER or me != OWNER or not base or me in _admins(self._info):
            return False
        info = read_info(base)
        if not info or me in _admins(info):
            return False
        try:
            self._save_info(
                admins=[a for a in dict.fromkeys([*_admins(info), me]) if a != info.get("admin")]
            )
        except ValueError:
            log.warning("equipe: não deu para incluir o dono entre os admins", exc_info=True)
            return False
        self._apply_admin()
        return True

    def admin_action(self, action: str, pid: str = "", nick: str = "") -> dict:
        with self._info_lock:
            return self._admin_action(action, pid, nick)

    def _admin_action(self, action: str, pid: str, nick: str) -> dict:
        base, st = folder(self.db), self.db.settings()
        if not base:
            raise ValueError("entre na equipe primeiro")
        me = st.get("team_id")
        info = read_info_safe(base)
        first, admins = info.get("admin"), _admins(info)
        if action == "claim":
            if admins and me not in admins:
                raise ValueError("a equipe já tem um admin; peça para ser incluído")
            return self._save_info(admin=first or me)
        if me not in admins:
            raise ValueError("só um admin da equipe pode fazer isso")
        if pid not in {p["id"] for p in self.people()}:
            raise LookupError("essa pessoa não está na equipe")
        if action == "rename" and pid == me:
            return self.rename(nick)
        if pid == me:
            raise ValueError("escolha outra pessoa")
        order = {"id": secrets.token_hex(6), "at": _now(), "by": st.get("team_nick") or ""}
        if pid == first and action in ("remove", "revoke"):
            raise ValueError("o primeiro admin não pode ser tirado por outro admin")
        if pid == OWNER and action in ("remove", "revoke"):
            raise ValueError("quem desenvolve o Track continua admin")

        def add(kind: str, extra: dict) -> None:
            old = info.get(kind) if isinstance(info.get(kind), dict) else {}
            self._save_info(**{kind: {**old, pid: {**order, **extra}}})

        if action == "ticket":  # vazio = a pessoa volta a escolher
            add("ticket_names", {"name": re.sub(r"\s+", " ", nick).strip()[:120]})
        elif action == "rename":
            add("names", {"nick": clean_nick(nick)})
        elif action == "remove":
            add("removed", {})
            try:  # some na hora também para quem está numa versão antiga
                (people_dir(base) / f"{pid}.json").unlink(missing_ok=True)
            except OSError:
                log.warning("equipe: não deu para apagar o arquivo de quem saiu", exc_info=True)
            self._files.pop(f"{pid}.json", None)
            if pid in admins:
                self._save_info(admins=[a for a in admins if a not in (pid, first)])
        elif (
            action == "grant"
        ):  # mais um; `admin` continua sendo o primeiro (versões antigas só leem ele)
            self._save_info(admins=[a for a in dict.fromkeys([*admins, pid]) if a != first])
        elif action == "revoke":
            self._save_info(admins=[a for a in admins if a not in (pid, first)])
        elif action == "transfer":
            if me != first:
                raise ValueError("só o primeiro admin pode passar o cargo")
            self._save_info(admin=pid, admins=[a for a in admins if a not in (pid, me)])
        else:
            raise ValueError("ação inválida")
        self._people = self._managed(self._people)
        return self.status()

    def _admin_info(self, me: str | None) -> dict:
        admin, admins = self._info.get("admin") or "", _admins(self._info)
        mine = me in admins
        nicks = [p.get("nick") or "?" for p in self._people if p.get("id") in admins]
        nick = " e ".join([", ".join(nicks[:-1]), nicks[-1]] if len(nicks) > 1 else nicks)
        members = [
            {"id": p["id"], "nick": p.get("nick") or "?", "app": p.get("app") or "",
             "admin": p["id"] in admins, "first": p["id"] in (admin, OWNER), "owner": p["id"] == OWNER,
             "seen_at": p.get("seen_at"), "pet": (p.get("pet") or {}).get("name") or ""}
            for p in self._people if p.get("id") != me
        ] if mine else []  # fmt: skip
        members.sort(key=lambda p: p["nick"].lower())
        return {"id": admin or (admins[0] if admins else ""), "me": mine, "first": mine and admin == me,
                "nick": nick or "", "members": members}  # fmt: skip

    def people(self, wait: bool = True) -> list[dict]:
        """Todos da pasta, com o meu cartão de agora no lugar do meu arquivo.

        Com a linha `equipe` ligada, quem lê a pasta é ela: antes, se a rede demorava mais que
        `cache_ttl`, a tela relia tudo e travava. Só espera se ainda não houve leitura nenhuma
        (`wait`; o Ranking e o Status nem isso: mostram "lendo a pasta")."""
        if self._thread:
            if wait and not self._read_at:
                self.refresh()
        elif time.time() - self._read_at > self.cache_ttl:
            self.refresh()
        st = self.db.settings()
        me = st.get("team_id")
        out = [p for p in self._people if p.get("id") != me]
        if me and folder(self.db):
            out.append({**self.card(), "seen_at": _now()})
        return out

    # ---------------------------------------------------- entrar / sair
    def join(self, raw_dir: str, nick: str, team_name: str = "") -> dict:
        nick = clean_nick(nick)
        p = Path(str(raw_dir or "").strip().strip('"'))
        if not str(p) or not (p.is_absolute() or str(p).startswith("\\\\")):
            raise ValueError(
                "informe o caminho completo da pasta (ex.: \\\\servidor\\Area\\Track\\equipe)"
            )
        try:
            people_dir(p).mkdir(parents=True, exist_ok=True)
            probe = people_dir(p) / f".teste-{secrets.token_hex(3)}"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
        except OSError as exc:
            raise ValueError(f"não deu para gravar nessa pasta: {_why(exc)}") from exc
        st = self.db.settings()
        tid = st.get("team_id") or secrets.token_hex(6)
        self.db.set_settings({"team_dir": str(p), "team_nick": nick, "team_id": tid})
        # quem entra agora não perde o que já tem por um "zerar" antigo (o ranking só conta depois dele)
        old = read_info(p).get("reset")
        self.db.set_settings({"team_reset_id": old.get("id", "") if isinstance(old, dict) else ""})
        # ordens antigas do admin para mim também não valem de novo (voltei, com este apelido)
        self._info = read_info(p)
        self.db.set_settings({
            "team_removed_id": self._order("removed", tid).get("id", ""),
            "team_named_id": self._order("names", tid).get("id", ""),
        })  # fmt: skip
        self._last_body = ""
        self.publish(force=True)
        self.refresh()
        if team_name.strip() and not self._info.get("name"):  # pasta nova: quem cria dá o nome
            self.set_team_name(team_name)
        return self.status()

    def rename(self, nick: str) -> dict:
        self.db.set_settings({"team_nick": clean_nick(nick)})
        self._kick()
        return self.status()

    def _kick(self) -> None:
        """Grava já, mas sem a tela esperar a rede."""
        threading.Thread(target=lambda: self.publish(force=True), daemon=True).start()

    def _save_info(self, **changes) -> dict:
        base = folder(self.db)
        if not base:
            raise ValueError("entre na equipe primeiro")
        with self._info_lock:
            info = {
                **read_info_safe(base),
                **changes,
                "by": self.db.settings().get("team_nick") or "",
                "at": _now(),
            }
            try:
                _write_atomic(base / "equipe.json", info)
            except OSError as exc:
                raise ValueError(f"não deu para gravar na pasta: {_why(exc)}") from exc
            self._info_n += 1
            self._info = info
        return self.status()

    def set_team_name(self, name: str) -> dict:
        return self._save_info(name=clean_team_name(name))

    def set_team_logo(self, logo) -> dict:
        return self._save_info(logo=clean_logo(logo))

    def set_share(self, share: str) -> dict:
        if share not in SHARES:
            raise ValueError("opção inválida")
        self.db.set_settings({"team_share": share})
        self._kick()
        return self.status()

    def person(self, pid: str) -> dict:
        """Quadro e Calendário de alguém da equipe (eu também), como a equipe vê."""
        st = self.status()
        if not st["enabled"]:
            raise ValueError("entre na equipe primeiro")
        for p in self.people():
            if p.get("id") == pid:
                seen = _parse(p.get("seen_at"))
                return {
                    "id": pid,
                    "me": pid == st["id"],
                    "nick": p.get("nick") or "?",
                    "pet": p.get("pet") or {},
                    "jokes": bool(p.get("jokes")),
                    "game": self._game(p),
                    "share": p.get("share") or "rank",
                    "board_day": p.get("board_day") or "",
                    "tasks": p.get("tasks") or [],
                    "events": p.get("events") or [],
                    "sent": self.sent_to(pid),
                    "cheers": self._cheers(pid, st),
                    "seen_at": p.get("seen_at"),
                    "online": bool(seen and (datetime.now() - seen).total_seconds() < ONLINE),
                    "error": self.error,
                }
        raise LookupError("essa pessoa saiu da equipe")

    def _cheers(self, pid: str, st: dict) -> dict:
        """Palmas nas tarefas concluídas desta pessoa: {ref: [apelidos]}, as minhas e se dá para aplaudir."""
        people = self.people(wait=False)
        nick = {p["id"]: p.get("nick") or "?" for p in people if p.get("id")}
        target = next((p for p in people if p.get("id") == pid), {})
        got: dict = {}
        mine = []
        there = self._there(pid) if st.get("play") else []
        for e in self._fun(people) if st.get("play") else []:
            if e["kind"] == "cheer" and e["to"] == pid and e.get("ref"):
                got.setdefault(e["ref"], []).append(nick.get(e["from"], "?"))
                if e["from"] == st.get("id"):
                    mine.append(e["ref"])
        can = bool(st.get("play")) and pid != st.get("id") and bool(target.get("play", True))
        return {"got": got, "mine": mine, "can": can, "there": there}

    def _there(self, pid: str) -> list[str]:
        """Meus cachorros que estão agora na casinha desta pessoa."""
        st = self.db.settings()
        since = datetime.now() - timedelta(minutes=VISIT_MIN)
        return [
            d
            for e in recent_fun(st.get("team_fun"))
            if e["kind"] == "visit" and e["to"] == pid and (_parse(e["at"]) or since) > since
            for d in e.get("dogs") or [str(st.get("pet_dog") or "1")]
        ]

    @staticmethod
    def _game(p: dict) -> dict | None:
        """Conquistas com nome e os números do jogo; None = Track antigo, ainda não manda."""
        g = p.get("game")
        if not isinstance(g, dict):
            return None
        got = g.get("ach") if isinstance(g.get("ach"), dict) else {}
        return {
            **{k: v for k, v in g.items() if k != "ach"},
            "streak": p.get("streak") or 0,
            "achievements": [
                {"icon": i, "name": n, "desc": d, "unlocked_at": got.get(c)}
                for c, i, n, d in gm.ACHIEVEMENTS
            ],
        }

    def leave(self) -> dict:
        base, tid = folder(self.db), self.db.settings().get("team_id")
        with self._write_lock:  # uma gravação em andamento não recria o arquivo depois
            self.db.set_settings({"team_dir": ""})
            if base and tid:
                try:
                    (people_dir(base) / f"{tid}.json").unlink(missing_ok=True)
                except OSError:
                    log.warning("equipe: não deu para apagar o meu arquivo", exc_info=True)
        self._last_body, self._fails, self._loaded = "", {}, False
        self._people, self._info, self._files, self._read_at = [], {}, {}, 0.0
        return self.status()

    def status(self) -> dict:
        """Sem tocar na rede (o nome da equipe vem da última leitura)."""
        st = self.db.settings()
        base = folder(self.db)
        if self._suggested is None:
            self._suggested = suggested_dir()
        return {
            "enabled": bool(base),
            "dir": str(base) if base else "",
            "nick": st.get("team_nick") or "",
            "id": st.get("team_id") or "",
            "suggested": self._suggested,
            "team_name": self._info.get("name", "") if base else "",
            "team_logo": self._info.get("logo") if base else None,
            "share": st.get("team_share") if st.get("team_share") in SHARES else "area",
            "play": bool(st.get("team_play", True)),
            "strip": bool(st.get("team_strip")),
            "jokes": bool(st.get("team_jokes", True)),
            "can_reset": bool(base)
            and (not _admins(self._info) or st.get("team_id") in _admins(self._info)),
            "reset": self._reset_info() if base else {},
            "admin": self._admin_info(st.get("team_id"))
            if base
            else {"id": "", "me": False, "first": False, "nick": "", "members": []},
            "error": self.error,
            "last_ok": self.last_ok,
            "loading": bool(base) and bool(self._thread) and not self._loaded,
        }

    # ---------------------------------------------------- pedidos (sugerir tarefa)
    # Quem sugere grava pedidos/<id do colega>/<pedido>.json; o Track do colega traz para o banco,
    # avisa e, ao responder, grava respostas/<id de quem mandou>/<pedido>.json e apaga o pedido.
    def _say(self, title: str, body: str, kind: str = "team", **more) -> None:
        if self.notify:
            try:
                self.notify(title, body, kind=kind, **more)
            except Exception:
                log.warning("equipe: falha ao avisar", exc_info=True)

    def _req_fields(self, data: dict, strict: bool = True) -> dict:
        """Campos de um pedido, conferidos. `strict=False` (arquivo de outro Track): campo ruim
        vira o padrão em vez de erro."""

        def check(fn, default, msg: str):
            try:
                return fn()
            except (TypeError, ValueError, AttributeError) as exc:
                if strict:
                    raise ValueError(msg) from exc
                return default

        def one_of(value, options):
            if value not in options:
                raise ValueError
            return value

        title = re.sub(r"\s+", " ", str(data.get("title") or "")).strip()[:300]
        if not title:
            raise ValueError("escreva o que é a tarefa")
        due, tm = data.get("due_date") or None, data.get("due_time") or None
        if due:
            due = check(lambda: date.fromisoformat(str(due)).isoformat(), None, "prazo inválido")
        if tm:
            tm = check(
                lambda: datetime.strptime(str(tm), "%H:%M").strftime("%H:%M"), None, "hora inválida"
            )
        prio = data.get("priority")
        prio = check(
            lambda: one_of(1 if prio is None else int(prio), (0, 1, 2)), 1, "prioridade inválida"
        )
        agenda = check(
            lambda: one_of(data.get("agenda") or "me", ("me", "area", "both")),
            "me",
            "agenda inválida",
        )
        raw = data.get("checklist") or []
        if isinstance(raw, str):  # do banco
            raw = check(lambda: json.loads(raw), [], "checklist inválido")
        texts = [
            str(i.get("text") or "") if isinstance(i, dict) else str(i)
            for i in (raw if isinstance(raw, list) else [])
        ]
        texts = [t.strip()[:300] for t in texts if t.strip()][:50]
        return {
            "title": title,
            "notes": clean_notes(data.get("notes")),
            "due_date": due,
            "due_time": tm if due else None,
            "priority": prio,
            "agenda": agenda,
            "checklist": json.dumps(list(dict.fromkeys(texts)), ensure_ascii=False),
        }

    def _send_request(self, base: Path, row: dict) -> None:
        """Grava pedidos/<para quem>/<pedido>.json com a versão atual (a enviada ou a editada)."""
        st = self.db.settings()
        req = {"id": row["id"], "format": FORMAT, "from": st["team_id"], "from_nick": st.get("team_nick") or "",
               "to": row["peer_id"], "at": row["created_at"], "rev": row["rev"],
               **{k: row[k] for k in REQ_FIELDS}, "checklist": json.loads(row["checklist"] or "[]")}  # fmt: skip
        if row.get(
            "share_id"
        ):  # dividida com mais gente (versões antigas ignoram e veem uma sugestão)
            req["share"] = {
                "id": row["share_id"],
                "people": json.loads(row.get("share_people") or "[]"),
            }
        if row.get("quiet"):  # quem mudou escolheu não avisar
            req["quiet"] = True
        if row.get("by") == row["peer_id"]:  # a própria pessoa se designou: não precisa aceitar
            req["take"] = True
        if row.get("cancel"):
            req["cancel"] = True
            if row.get("undo"):  # foi engano: sai do quadro da pessoa mesmo já aceita
                req["undo"] = True
        try:
            _write_atomic(base / "pedidos" / row["peer_id"] / f"{row['id']}.json", req)
        except OSError as exc:
            raise ValueError(f"não deu para gravar na pasta: {_why(exc)}") from exc

    def _peer(self, to: str) -> tuple[Path, dict]:
        base = folder(self.db)
        if not base or not self.db.settings().get("team_id"):
            raise ValueError("entre na equipe primeiro")
        if not re.fullmatch(r"[0-9a-f]{4,32}", str(to or "")):
            raise ValueError("pessoa inválida")
        peer = next((p for p in self.people() if p.get("id") == to), None)
        if not peer:
            raise ValueError("essa pessoa saiu da equipe")
        return base, peer

    def suggest(self, to: str, data: dict, rid: str = "", by: str = "") -> dict:
        base, peer = self._peer(to)
        row = {"id": rid or secrets.token_hex(8), "dir": "out", "peer_id": to, "peer_nick": peer.get("nick") or "",
               "created_at": _now(), "rev": 0, **self._req_fields(data)}  # fmt: skip
        self._send_request(base, {**row, "by": by})
        self._insert_request(row)
        return {**self.requests(), "id": row["id"]}

    def _insert_request(self, row: dict) -> None:
        with self.db.tx() as c:
            c.execute(
                f"INSERT INTO team_requests ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})",
                tuple(row.values()),
            )

    def _update_request(self, rid: str, way: str, fields: dict) -> None:
        with self.db.tx() as c:
            c.execute(
                f"UPDATE team_requests SET {', '.join(f'{k} = ?' for k in fields)} WHERE id = ? AND dir = ?",
                (*fields.values(), rid, way),
            )

    def edit_request(
        self, rid: str, data: dict, from_screen: bool = False, quiet: bool | None = None
    ) -> dict:
        """Muda uma sugestão que eu já mandei. Esperando resposta: a pessoa vê a versão nova.
        Aceita: o Track dela muda a tarefa e avisa. Recusada: vai de novo para ela responder."""
        row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'out'", (rid,))
        if not row:
            raise LookupError("sugestão não encontrada")
        row = dict(row)
        if from_screen and row["share_id"]:
            raise ValueError("é uma demanda compartilhada: mude na sua tarefa e todos recebem")
        new = self._req_fields({**row, **{k: v for k, v in data.items() if k in REQ_FIELDS}})
        if all(new[k] == row[k] for k in REQ_FIELDS) and row["status"] != "declined":
            return self.requests()
        base, _ = self._peer(row["peer_id"])
        if quiet is None:  # a chave "Avisar quem faz" vale para toda edição
            quiet = not self.db.settings().get("tell_edits", True)
        new.update(rev=row["rev"] + 1, edited_at=_now(), edit_state="")
        if row["status"] == "declined":
            new.update(status="pending", reason="", answered_at=None)
        self._send_request(base, {**row, **new, "quiet": quiet})
        self._update_request(rid, "out", new)
        return self.requests()

    def delete_request(self, rid: str) -> dict:
        """Exclui uma sugestão que eu mandei. Sem resposta: some do sino da pessoa. Aceita e aberta:
        sai do quadro dela (vai para Removidas). Concluída ou recusada: só sai da minha lista."""
        row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'out'", (rid,))
        if not row:
            raise LookupError("sugestão não encontrada")
        row = dict(row)
        if row["share_id"]:
            raise ValueError("é uma demanda compartilhada: tire as pessoas pela sua tarefa")
        if row["status"] != "declined" and row["edit_state"] not in ("done", "removed"):
            base, _ = self._peer(row["peer_id"])
            self._send_request(base, {**row, "rev": row["rev"] + 1, "cancel": True})
        self._forget(rid)
        return self.requests()

    def _edited(self, row: dict, req: dict, rev: int) -> None:
        """Chegou uma versão nova de um pedido que já está aqui."""
        who = row["peer_nick"] or "Alguém"
        if req.get("cancel"):  # quem mandou desistiu (ou excluiu a sugestão)
            if row["status"] in ("pending", "later"):
                self._say(f"↩️ {who} cancelou um pedido", row["title"][:120], kind="info")
            elif (
                row["status"] == "accepted"
                and row["task_id"]
                and (not row["share_id"] or req.get("undo"))
            ):
                # já estava no quadro: aberta vai para Removidas (dá para restaurar); concluída fica
                t = self.db.one(
                    "SELECT completed_at, removed_at FROM tasks WHERE id = ?", (row["task_id"],)
                )
                if t and not t["completed_at"] and not t["removed_at"]:
                    self.store.remove_task(row["task_id"])
                    self._say(f"↩️ {who} excluiu uma tarefa que tinha sugerido", row["title"][:120]
                              + "\nFoi para Configurações › Removidas, se quiser restaurar.", kind="info")  # fmt: skip
            if row["status"] in ("pending", "later") or not row["share_id"] or req.get("undo"):
                with self.db.tx() as c:
                    c.execute("DELETE FROM team_requests WHERE id = ? AND dir = 'in'", (row["id"],))
            self._drop_request(row["id"])
            return
        new = self._req_fields(req, strict=False)
        with self._req_lock:
            row = dict(
                self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'in'", (row["id"],))
                or row
            )
            changes = _changes(row, new)
            fields = {**new, "rev": rev, "edited_at": _now(), "edit_state": "applied"}
            said = f"✎ {who} mudou a tarefa que sugeriu"
            if row["status"] == "accepted":
                fields["edit_state"] = self._edit_task(row, new)
                said = {
                    "applied": f"✎ {who} mudou uma tarefa do seu quadro",
                    "done": f"✎ {who} mudou uma tarefa que você já concluiu",
                    "removed": f"✎ {who} mudou uma tarefa que você removeu",
                }[fields["edit_state"]]
            elif row["status"] == "declined":
                fields.update(status="pending", reason="", answered_at=None)
                said = f"🔔 {who} mudou e sugeriu de novo"
            self._update_request(row["id"], "in", fields)
        body = new["title"][:120] + (f"\n{'; '.join(changes)}" if changes else "")
        if new["notes"] and new["notes"] != row["notes"]:  # mostra um pedaço do que ela escreveu
            # só o que entrou de novo no fim, se foi isso; senão o começo do texto
            text = (
                new["notes"].removeprefix(row["notes"]) if row["notes"] else new["notes"]
            ).strip()
            text = re.sub(r"\s+", " ", text or new["notes"])
            body += f"\n📝 {text[:160]}{'…' if len(text) > 160 else ''}"
        if not req.get("quiet"):
            self._say(said, body)
        self._reply(row["id"])

    def _edit_task(self, row: dict, new: dict) -> str:
        """Leva a edição para a tarefa já aceita: só o que quem mandou mudou. O que a pessoa fez
        nela (itens marcados, itens e notas dela, coluna, dia para fazer) fica."""
        t = self.db.one("SELECT * FROM tasks WHERE id = ?", (row["task_id"],))
        if not t or t["removed_at"]:
            return "removed"
        if t["completed_at"]:
            return "done"
        patch = {
            k: new[k]
            for k in ("title", "due_date", "due_time", "priority", "agenda")
            if new[k] != row[k]
        }
        if new["notes"] != row["notes"]:
            patch["notes"] = _swap_notes(t["notes"] or "", row["notes"], new["notes"])
        if new["checklist"] != row["checklist"]:
            old, want = json.loads(row["checklist"] or "[]"), json.loads(new["checklist"])
            cur = json.loads(t["checklist"] or "[]")
            keep = [i for i in cur if i.get("text") in want or i.get("text") not in old]
            have = {i.get("text") for i in keep}
            patch["checklist"] = keep + [{"text": x, "done": False} for x in want if x not in have]
        if patch:
            self.store.update_task(t["id"], patch)
        return "applied"

    def _reply(self, rid: str) -> None:
        """Conta para quem mandou como o pedido está aqui; respondido, o arquivo sai da pasta."""
        base, me = folder(self.db), self.db.settings()
        row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'in'", (rid,))
        if not base or not row or not row["peer_id"]:
            return
        try:
            # concluída: `done_at` faz o Track de quem sugeriu avisar (só o que terminou depois desta versão)
            task = self.db.one("SELECT completed_at FROM tasks WHERE id = ?", (row["task_id"],))
            done = (task or {}).get("completed_at") if row["edit_state"] == "done" else None
            since = me.get("team_done_since")
            extra = {}
            if done and since and (done >= since or row["done_note"]):
                extra = {"done_at": done, "note": row["done_note"]}
                sent = json.loads(row["files"] or "[]")
                if sent:
                    extra["files"] = sent
                    if any(f["kind"] == "file" for f in sent):
                        self.files.send(rid)  # o arquivo vai depois, sem atrasar o aviso
            _write_atomic(base / "respostas" / row["peer_id"] / f"{rid}.json", {
                **extra,
                "id": rid, "answer": row["status"], "reason": row["reason"], "by": me.get("team_nick") or "",
                "at": row["answered_at"] or _now(), "rev": row["rev"], "edit": row["edit_state"]})  # fmt: skip
            if row["status"] in ("accepted", "declined"):
                f = base / "pedidos" / me.get("team_id", "") / f"{rid}.json"
                if _rev(self._load(f)) <= row["rev"]:  # chegou edição agora: fica para a leitura
                    f.unlink(missing_ok=True)
            self._unsent(rid, False)
        except OSError:  # sem rede agora: check_mail tenta de novo (antes a resposta se perdia)
            log.warning("equipe: não deu para responder o pedido", exc_info=True)
            self._unsent(rid, True)

    def _unsent(self, rid: str, add: bool) -> None:
        with self.lock:
            cur = self.db.settings().get("team_unsent") or []
            if add != (rid in cur):
                new = [*cur, rid] if add else [x for x in cur if x != rid]
                self.db.set_settings({"team_unsent": new})

    def _drop_request(self, rid: str) -> None:
        base, me = folder(self.db), self.db.settings().get("team_id") or ""
        try:
            if base:
                (base / "pedidos" / me / f"{rid}.json").unlink(missing_ok=True)
        except OSError:
            pass

    def check_mail(self) -> int:
        """Traz pedidos novos e respostas da pasta. Devolve quantos avisos deu."""
        base = folder(self.db)
        me = self.db.settings().get("team_id")
        if not base or not me:
            return 0
        said = 0
        if not self._fails:
            for rid in self.db.settings().get("team_unsent") or []:
                self._reply(rid)
        for f in self._ls(base / "pedidos" / me):
            req = self._load(f)
            if not req or not str(req.get("title") or "").strip() or req.get("to") != me:
                continue
            rid = str(req.get("id") or f.stem)
            # o pedido fica na pasta até eu responder; se já está no banco, só interessa se mudou
            row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'in'", (rid,))
            if row:
                if _rev(req) > row["rev"] and str(req.get("from") or "") == row["peer_id"]:
                    self._edited(dict(row), req, _rev(req))
                    said += 1
                continue
            if req.get("cancel"):
                self._drop_request(rid)
                continue
            share, fields = _share_of(req), self._req_fields(req, strict=False)
            self._insert_request({
                "id": rid, "dir": "in", "peer_id": str(req.get("from") or ""),
                "peer_nick": clean_nick(req.get("from_nick") or "?") if req.get("from_nick") else "?",
                "created_at": req.get("at") or _now(), "rev": _rev(req), **fields, **share,
            })  # fmt: skip
            due = fields["due_date"]
            auto = self.db.settings().get("team_auto") or req.get("take")
            if auto and self._auto(rid, req, bool(share)):
                said += 1
                continue
            self._say(
                f"🔔 {req.get('from_nick') or 'Alguém'} "
                + ("quer dividir uma demanda com você" if share else "sugeriu uma tarefa"),
                str(req["title"])[:120]
                + (f" · prazo {date.fromisoformat(due).strftime('%d/%m')}" if due else ""),
            )
            if _rev(req):  # editada antes de chegar aqui: confirma a versão
                self._reply(rid)
            said += 1
        for f in self._ls(base / "respostas" / me):
            ans = self._load(f)
            rid = str((ans or {}).get("id") or f.stem)
            row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'out'", (rid,))
            if ans and row and ans.get("answer") in ("accepted", "declined", "later", "pending"):
                said += self._answered(base, dict(row), ans)
            try:
                f.unlink()
            except OSError:
                pass
        # adiado: volta a avisar no dia seguinte
        today = date.today().isoformat()
        for r in self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'in' AND status = 'later' AND snooze_until <= ?",
            (today,),
        ):
            with self.db.tx() as c:
                c.execute(
                    "UPDATE team_requests SET status = 'pending', snooze_until = NULL WHERE id = ? AND dir = 'in'",
                    (r["id"],),
                )
            with self.db.tx() as c:  # já avisou hoje: o lembrete de "sem resposta" não repete
                c.execute(
                    "INSERT OR IGNORE INTO sent_notices (key, sent_at) VALUES (?, ?)",
                    (f"askback:{r['id']}:{today}", _now()),
                )
            self._say(f"🔔 Lembrete: pedido de {r['peer_nick']}", r["title"][:120])
            said += 1
        return said

    def _auto(self, rid: str, req: dict, share: bool) -> bool:
        """ "Colocar direto no Quadro" ligado: aceita sozinho e deixa só um aviso silencioso."""
        try:
            tid = self.answer(rid, "accepted")["task_id"]
        except (ValueError, LookupError):  # não deu: fica no sino, perguntando como sempre
            log.warning("equipe: não deu para aceitar sozinho", exc_info=True)
            return False
        t = self.store.task(tid)
        where = "Já está no Radar" if t["rec_auto"] == 2 else "Já está no Quadro"
        due = f" · prazo {date.fromisoformat(t['due_date']).strftime('%d/%m')}" if t["due_date"] else ""  # fmt: skip
        who = req.get("from_nick") or "Alguém"
        self._say(
            f"📥 {who} " + ("dividiu uma demanda com você" if share else "mandou uma tarefa"),
            f"{t['title'][:120]}{due}\n{where}.", kind="added", task_id=tid,
        )  # fmt: skip
        return True

    def _answered(self, base: Path, row: dict, ans: dict) -> int:
        """Resposta (ou confirmação de edição) de um pedido que eu mandei."""
        answer, rev = ans["answer"], _rev(ans)
        fields = {
            "status": answer,
            "answered_at": None if answer == "pending" else ans.get("at") or _now(),
            "reason": str(ans.get("reason") or "")[:300],
            "ack_rev": max(row["ack_rev"], rev),
        }
        edit = ans.get("edit") if ans.get("edit") in ("applied", "done", "removed") else ""
        if rev >= row["rev"] and edit:
            fields["edit_state"] = edit
            fields["done_at"] = (
                str(ans.get("done_at") or "")[:19] or None if edit == "done" else None
            )
        note = str(ans.get("note") or "")[:2000] if ans.get("done_at") else ""
        if edit == "done" and rev >= row["rev"]:
            fields["done_note"] = note
            files = clean_files(ans.get("files"))
            if ans.get("done_at"):
                fields["files"] = json.dumps(files, ensure_ascii=False)
        self._update_request(row["id"], "out", fields)
        # respondeu a versão antiga enquanto eu editava: a nova vai de novo, para não se perder
        if rev < row["rev"] and (answer == "accepted" or "rev" in ans):
            try:
                self._send_request(base, {**row, **fields})
            except ValueError:
                log.warning("equipe: não deu para mandar a edição de novo", exc_info=True)
        who = row["peer_nick"] or "A pessoa"
        said = 0
        late = rev > row["ack_rev"] and rev >= row["rev"] and edit in ("done", "removed")
        if ans.get("done_at") and edit == "done" and rev >= row["rev"]:
            key, seen = f"pedido:{row['id']}", self.db.settings().get("team_share_seen") or []
            if key not in seen:
                self.db.set_settings({"team_share_seen": [*seen, key][-300:]})
            if not late:
                short = note[:200] + ("…" if len(note) > 200 else "")
                clip = f"\n📎 {len(files)} {'anexo' if len(files) == 1 else 'anexos'}: Demandas da equipe › Sugeridas por você" if files else ""  # fmt: skip
                body = row["title"][:120] + (f"\n💬 {short}" if note else "") + clip
                if key not in seen:
                    self._say(f"🏁 {who} concluiu a tarefa que você sugeriu", body)
                elif note and note != row["done_note"]:
                    self._say(f"💬 {who} comentou na tarefa que você sugeriu", body)
                elif files and fields["files"] != row["files"]:
                    self._say(f"📎 {who} anexou na tarefa que você sugeriu", body)
                else:  # reabriu e concluiu de novo: um aviso só
                    return 0
                return 1
        if answer != "pending" and (answer != row["status"] or not edit):
            verb = {
                "accepted": f"✅ {who} aceitou a demanda",
                "declined": f"✖️ {who} recusou a demanda",
                "later": f"⏰ {who} vai ver a demanda depois",
            }[answer]
            why = f"\nMotivo: {ans['reason']}" if ans.get("reason") else ""
            self._say(verb, f"{row['title'][:100]}{why}")
            said += 1
        if late:
            what = "já tinha concluído" if edit == "done" else "tinha removido"
            self._say(f"{who} {what} a tarefa", f"{row['title'][:100]} (a sua edição não entrou)")
            said += 1
        return said

    @staticmethod
    def _ls(d: Path) -> list[Path]:
        try:
            return sorted(d.glob("*.json")) if d.is_dir() else []
        except OSError:
            return []

    @staticmethod
    def _load(f: Path) -> dict | None:
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
        except (OSError, ValueError):
            return None

    def answer(self, rid: str, answer: str, reason: str = "") -> dict:
        with self._req_lock:
            task_id = self._accept(rid, answer, reason)
        if self.cache_ttl:  # na tela não espera a rede; nos testes (cache_ttl 0) grava já
            threading.Thread(target=self._reply, args=(rid,), daemon=True).start()
        else:
            self._reply(rid)
        return {**self.requests(), "task_id": task_id}

    def _accept(self, rid: str, answer: str, reason: str) -> int | None:
        """Grava a resposta no banco; aceito, cria a tarefa e devolve o id dela."""
        if answer not in ("accepted", "declined", "later"):
            raise ValueError("resposta inválida")
        row = self.db.one("SELECT * FROM team_requests WHERE id = ? AND dir = 'in'", (rid,))
        if not row:
            raise LookupError("pedido não encontrado")
        if row["status"] in ("accepted", "declined"):
            raise ValueError("esse pedido já foi respondido")
        reason = re.sub(r"\s+", " ", reason or "").strip()[:300]
        task_id = None
        if answer == "accepted":
            mine = row["peer_id"] == self.db.settings().get("team_id")
            note = (
                ""
                if mine
                else f"Sugerida por {row['peer_nick']} (equipe)."
                + (f"\n\n{row['notes']}" if row["notes"] else "")
            )
            if row["share_id"]:
                me = self.db.settings().get("team_id")
                names = [
                    p["nick"] for p in json.loads(row["share_people"] or "[]") if p["id"] != me
                ]
                note = f"Demanda compartilhada com {', '.join(names)}." + (
                    f"\n\n{row['notes']}" if row["notes"] else ""
                )
            t = self.store.create_task({
                "title": row["title"], "notes": note, "due_date": row["due_date"], "due_time": row["due_time"],
                "priority": row["priority"], "agenda": row["agenda"],
                "checklist": [{"text": x, "done": False} for x in json.loads(row["checklist"] or "[]")],
                "by_date": True, "position": "top",  # Radar até o prazo chegar perto
            })  # fmt: skip
            task_id = t["id"]
            if row["share_id"]:
                with self.db.tx() as c:
                    c.execute(
                        "UPDATE tasks SET share_id = ? WHERE id = ?", (row["share_id"], task_id)
                    )
        snooze = (date.today() + timedelta(days=1)).isoformat() if answer == "later" else None
        with self.db.tx() as c:
            c.execute(
                "UPDATE team_requests SET status = ?, answered_at = ?, reason = ?, snooze_until = ?, task_id = ? "
                "WHERE id = ? AND dir = 'in'",
                (answer, _now(), reason, snooze, task_id, rid),
            )
        return task_id

    def dated_requests(self, start: str, end: str) -> list[dict]:
        """Pedidos com prazo esperando a minha resposta: aparecem tracejados no Calendário."""
        rows = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'in' AND status IN ('pending', 'later') "
            "AND due_date BETWEEN ? AND ? ORDER BY due_time IS NULL, due_time",
            (start, end),
        )
        return [_out(r) for r in rows]

    # ---------------------------------------------------- demanda compartilhada (dividir com a equipe)
    # Cada pessoa tem a PRÓPRIA tarefa (com o seu XP), ligadas pelo mesmo share_id. O convite vai como
    # um pedido (nada entra no quadro de ninguém sem aceite) e cada Track publica só como está a sua
    # parte (`shares` no arquivo da pessoa). Quem dividiu muda título, prazo e prioridade para todos.
    def members(self) -> list[dict]:
        me = self.db.settings().get("team_id")
        if not folder(self.db):
            return []
        out = [
            {"id": p["id"], "nick": p.get("nick") or "?", "pet": p.get("pet") or {}}
            for p in self.people()
            if p.get("id") != me
        ]
        return sorted(out, key=lambda p: p["nick"].lower())

    def _share_rows(self, sid: str) -> dict[str, dict]:
        """Convites que EU mandei desta demanda: {id da pessoa: pedido}."""
        rows = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'out' AND share_id != '' AND share_id = ?",
            (sid,),
        )
        return {r["peer_id"]: dict(r) for r in rows}

    def share_task(self, tid: int, to: list, split: dict | None = None, notes: bool = True) -> dict:
        t = self.store.task(tid)
        if t["completed_at"] or t["removed_at"]:
            raise ValueError("só dá para compartilhar uma demanda aberta")
        me = self.db.settings()
        rows = self._share_rows(t["share_id"])
        if t["share_id"] and not rows:
            raise ValueError("só quem começou a compartilhar pode incluir mais gente")
        to = list(dict.fromkeys(str(x) for x in to if str(x) != me.get("team_id")))
        if not to:
            raise ValueError("escolha pelo menos uma pessoa")
        sid = t["share_id"] or secrets.token_hex(6)
        peers, base = [], None
        for pid in to:
            if rows.get(pid, {}).get("status") in ("pending", "later", "accepted"):
                continue
            base, peer = self._peer(pid)
            peers.append((pid, peer.get("nick") or "?"))
        if not peers:
            raise ValueError("essas pessoas já estão na demanda")
        people = [{"id": me.get("team_id"), "nick": me.get("team_nick") or "?"}]
        people += [
            {"id": r["peer_id"], "nick": r["peer_nick"]}
            for r in rows.values()
            if r["status"] != "declined"
        ]
        people += [{"id": p, "nick": n} for p, n in peers]
        open_items = [i["text"] for i in t["checklist"] if not i.get("done")]
        who = {
            str(k): str(v) for k, v in (split or {}).items() if v
        }  # texto do item -> id da pessoa
        for pid, nick in peers:
            fields = self._req_fields({
                "title": t["title"], "notes": t["notes"] if notes else "", "due_date": t["due_date"],
                "due_time": t["due_time"], "priority": t["priority"],
                "agenda": "both" if t["also_area"] else t["agenda"],
                "checklist": [x for x in open_items if who.get(x, pid) == pid],
            })  # fmt: skip
            row = {"id": secrets.token_hex(8), "dir": "out", "peer_id": pid, "peer_nick": nick,
                   "created_at": _now(), "rev": 0, "task_id": tid, "share_id": sid,
                   "share_people": json.dumps(people, ensure_ascii=False), **fields}  # fmt: skip
            self._send_request(base, row)
            if pid in rows:  # tinha recusado: convite novo no lugar
                self._forget(rows[pid]["id"])
            self._insert_request(row)
            with self.db.tx() as c:
                c.execute("UPDATE tasks SET share_id = ? WHERE id = ?", (sid, tid))
        self.share_notes(tid, notes)
        # no meu checklist, o item dado para alguém mostra de quem é
        names = dict(peers)
        if any(v in names for v in who.values()):
            items = [
                {**i, "text": f"{i['text']} (com {names[who[i['text']]]})"}
                if not i.get("done") and who.get(i["text"]) in names
                else i
                for i in t["checklist"]
            ]
            self.store.update_task(tid, {"checklist": items})
        return {"people": self.shares().get(sid, [])}

    def share_notes(self, tid: int, on: bool) -> dict:
        """Liga ou desliga mandar as MINHAS anotações da demanda para quem participa, inclusive o que
        eu escrever depois. Desligar não apaga o que já foi."""
        sid = self.store.task(tid)["share_id"]
        if not self._share_rows(sid):
            raise ValueError("só quem compartilhou manda as anotações")
        cur = [x for x in self.db.settings().get("team_share_notes") or [] if x != sid]
        self.db.set_settings({"team_share_notes": [*cur, sid][-500:] if on else cur})
        return {"people": self.shares().get(sid, [])}

    def _forget(self, rid: str) -> None:
        with self.db.tx() as c:
            c.execute("DELETE FROM team_requests WHERE id = ? AND dir = 'out'", (rid,))

    def unshare(self, tid: int, pid: str, undo: bool = False) -> dict:
        """Cancela o convite de quem ainda não aceitou. `undo` = designei errado: tira também de quem
        já aceitou (a tarefa dela vai para Removidas; concluída fica)."""
        sid = self.store.task(tid)["share_id"]
        row = self._share_rows(sid).get(pid)
        if not row:
            raise ValueError("essa pessoa não está na demanda")
        if row["status"] == "accepted" and not undo:
            raise ValueError("a pessoa já aceitou: agora a tarefa também é dela")
        if row["status"] != "declined":
            base = folder(self.db)
            if not base:
                raise ValueError("entre na equipe primeiro")
            self._send_request(base, {**row, "rev": row["rev"] + 1, "cancel": True, "undo": undo})
        self._forget(row["id"])
        if not self._share_rows(sid):
            with self.db.tx() as c:
                c.execute("UPDATE tasks SET share_id = '' WHERE id = ?", (tid,))
        return {"people": self.shares().get(sid, [])}

    def shares(self) -> dict:
        """{share_id: [pessoas e como está a parte de cada uma]}. Só memória e banco (sem rede)."""
        out: dict[str, dict] = {
            r["share_id"]: {}
            for r in self.db.all("SELECT DISTINCT share_id FROM tasks WHERE share_id != ''")
        }
        if not out:
            return {}
        me = self.db.settings().get("team_id")
        files = {p.get("id"): p for p in self._people}
        for r in self.db.all(
            "SELECT * FROM team_requests WHERE share_id != '' ORDER BY created_at"
        ):
            group = out.get(r["share_id"])
            if group is None:
                continue
            for p in json.loads(r["share_people"] or "[]"):
                group.setdefault(p["id"], {"nick": p["nick"], "state": "unknown"})
            if r["dir"] == "out":
                group[r["peer_id"]] = {
                    "nick": r["peer_nick"], "state": r["status"], "reason": r["reason"], "mine": True,
                }  # fmt: skip
        own = self.card().get("shares") or {}
        with_notes = self.db.settings().get("team_share_notes") or []
        res = {}
        for sid, group in out.items():
            rows = []
            for pid, g in group.items():
                f = files.get(pid) or {}
                states = own if pid == me else f.get("shares")
                st = states.get(sid) if isinstance(states, dict) else None
                if isinstance(st, dict) and g["state"] != "declined":
                    g = {**g, **{k: st.get(k) for k in ("state", "done_at", "check")}}
                if pid == me:
                    g = {**g, "notes": sid in with_notes}
                rows.append({**g, "id": pid, "me": pid == me, "nick": f.get("nick") or g["nick"]})
            if rows:
                res[sid] = sorted(rows, key=lambda p: (not p["me"], p["nick"].lower()))
        return res

    def check_shares(self) -> int:
        """Quem dividiu: manda para os outros o que mudou na tarefa e fica sabendo quem concluiu."""
        rows = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'out' AND share_id != '' AND status != 'declined'"
        )
        if not rows:
            return 0
        groups, said = self.shares(), 0
        with_notes = self.db.settings().get("team_share_notes") or []
        for r in rows:
            t = self.db.one(
                "SELECT * FROM tasks WHERE id = ? AND share_id = ?", (r["task_id"], r["share_id"])
            )
            if not t or t["removed_at"]:
                continue
            group = groups.get(r["share_id"]) or []
            p = next((x for x in group if x["id"] == r["peer_id"]), {})
            if p.get("state") == "done":
                key = f"{r['id']}:{p.get('done_at')}"
                seen = self.db.settings().get("team_share_seen") or []
                if key not in seen:
                    self.db.set_settings({"team_share_seen": [*seen, key][-300:]})
                    n = sum(1 for x in group if x["state"] == "done")
                    self._say(
                        f"🏁 {p['nick']} concluiu a parte na demanda",
                        f"{t['title'][:100]}\n{n} de {len(group)} concluíram",
                    )
                    said += 1
                continue
            now = {k: t[k] for k in SHARE_FIELDS}
            if r["share_id"] in with_notes:
                now["notes"] = clean_notes(t["notes"])
            changed = [k for k in now if now[k] != r[k]]
            if t["completed_at"] or not changed:
                self._share_wait.pop(r["id"], None)
                continue
            # espera a pessoa parar de digitar antes de mandar
            was = self._share_wait.get(r["id"])
            if self.cache_ttl and (not was or was[0] != now):
                self._share_wait[r["id"]] = (now, time.time())
                continue
            if self.cache_ttl and time.time() - was[1] < (
                NOTES_WAIT if changed == ["notes"] else SHARE_WAIT
            ):
                continue
            self._share_wait.pop(r["id"], None)
            try:
                self.edit_request(r["id"], now)
            except (ValueError, LookupError):
                log.info("equipe: a edição da demanda compartilhada fica para depois")
        return said

    def suggested_by(self) -> dict:
        """{id da tarefa: quem sugeriu}: a tela diz para quem o comentário da conclusão vai."""
        if not folder(self.db):
            return {}
        return {
            r["task_id"]: r["peer_nick"] or "quem sugeriu"
            for r in self.db.all(
                "SELECT task_id, peer_nick FROM team_requests WHERE dir = 'in' AND status = 'accepted' "
                "AND share_id = '' AND task_id IS NOT NULL"
            )
        }

    def check_done(self) -> int:
        """Conta para quem sugeriu que a tarefa foi concluída (ou reaberta). `edit_state` do pedido
        recebido guarda o que já foi contado; demanda compartilhada tem o caminho dela (check_shares)."""
        if not self.db.settings().get("team_done_since"):
            # primeira vez com esta função: o que já estava concluído atualiza sem avisar ninguém
            self.db.set_settings({"team_done_since": _now()[:16]})
        rows = self.db.all(
            "SELECT r.id, t.completed_at, t.done_note, t.files FROM team_requests r JOIN tasks t ON t.id = r.task_id "
            "WHERE r.dir = 'in' AND r.status = 'accepted' AND r.share_id = '' AND t.removed_at IS NULL "
            "AND ((t.completed_at IS NOT NULL) != (r.edit_state = 'done') "
            "OR (t.completed_at IS NOT NULL AND (t.done_note != r.done_note OR t.files != r.files)))"
        )
        now, n = time.time(), 0
        # mudou o comentário: conta de novo a espera (não manda pela metade)
        old = self._done_wait
        self._done_wait = {
            k: old.get(k, now) for k in ((r["id"], r["done_note"], r["files"]) for r in rows)
        }
        for r in rows:
            if (
                self.cache_ttl
                and now - self._done_wait[r["id"], r["done_note"], r["files"]] < DONE_WAIT
            ):
                continue
            if r["completed_at"]:
                fields = {"edit_state": "done", "done_note": r["done_note"], "files": r["files"]}
            else:
                fields = {"edit_state": "applied"}
            self._update_request(r["id"], "in", fields)
            self._reply(r["id"])  # sem rede: fica em team_unsent e vai depois
            n += 1
        return n

    def sent_to(self, pid: str) -> list[dict]:
        """O que eu sugeri para essa pessoa: sem resposta primeiro, depois as mais novas."""
        rows = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'out' AND peer_id = ? "
            "ORDER BY status NOT IN ('pending', 'later'), created_at DESC LIMIT 60",
            (pid,),
        )
        return [_out(r) for r in rows]

    def requests(self) -> dict:
        inbox = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'in' AND status IN ('pending', 'later') ORDER BY created_at DESC"
        )
        sent = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'out' ORDER BY created_at DESC LIMIT 30"
        )
        done = self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'in' AND status IN ('accepted', 'declined') "
            "ORDER BY answered_at DESC LIMIT 10"
        )
        inbox, sent, done = ([_out(r) for r in rows] for rows in (inbox, sent, done))
        return {"inbox": inbox, "sent": sent, "answered": done,
                "count": sum(1 for r in inbox if r["status"] == "pending")}  # fmt: skip

    def asks(self) -> list[dict]:
        """Demandas esperando a minha resposta: aparecem no Quadro, tracejadas, até eu responder."""
        return [
            {**_out(r), "far": self.store._far(r["due_date"])}
            for r in self.db.all(
                "SELECT * FROM team_requests WHERE dir = 'in' AND status IN ('pending', 'later') "
                "ORDER BY created_at DESC"
            )
        ]

    def demands(self) -> dict:
        """Janela Demandas da equipe: tudo o que eu recebi e mandei, com as datas. Só banco e memória.

        `state`: ask (sem resposta) | later | open | done | declined | removed."""
        shared = self.shares()

        def parts(sid: str) -> dict:
            return {p["id"]: p for p in shared.get(sid) or []}

        received, sent = [], []
        for r in self.db.all(
            "SELECT r.*, t.id AS tid, t.completed_at, t.removed_at, t.status AS t_status, t.status_since, "
            "t.waiting_since FROM team_requests r LEFT JOIN tasks t ON t.id = r.task_id "
            "WHERE r.dir = 'in' ORDER BY r.created_at DESC LIMIT 300"
        ):
            d, state = _out(r), r["status"]
            if state == "accepted":
                state = "removed" if not r["tid"] or r["removed_at"] else "done" if r["completed_at"] else "open"  # fmt: skip
            doing = status_of({**dict(r), "status": r["t_status"]})[0] if state == "open" else ""
            received.append({
                **d, "state": {"pending": "ask"}.get(state, state), "doing": doing,
                "done_at": r["completed_at"], "task_id": r["tid"] if state in ("open", "done") else None,
            })  # fmt: skip
        for r in self.db.all(
            "SELECT * FROM team_requests WHERE dir = 'out' ORDER BY created_at DESC LIMIT 300"
        ):
            d, state, doing = _out(r), r["status"], ""
            if state == "accepted":
                state = r["edit_state"] if r["edit_state"] in ("done", "removed") else "open"
                part = parts(r["share_id"]).get(r["peer_id"]) if r["share_id"] else None
                if part and part["state"] in ("done", "removed"):
                    state, d["done_at"] = part["state"], part.get("done_at")
                elif part and part["state"] in ("todo", "doing", "waiting", "finishing"):
                    doing = part["state"]
            d["files"] = [{**f, "here": self.files.here(f)} for f in d["files"]]
            sent.append({**d, "state": {"pending": "ask"}.get(state, state), "doing": doing})
        return {"received": received, "sent": sent}

    # ---------------------------------------------------- reações e travessuras no pódio
    # Vão no MEU arquivo (`fun`); o Track de cada um lê a pasta, mostra no pódio e avisa o dono.
    def _fun(self, people: list[dict]) -> list[dict]:
        ok = {p["id"] for p in people if p.get("play", True)}
        out = [
            {**e, "from": p["id"]}
            for p in people
            if p["id"] in ok
            for e in recent_fun(p.get("fun"))
            if e["to"] in ok and e["to"] != p["id"]
        ]
        return sorted(out, key=lambda e: str(e["at"]), reverse=True)

    def _marks(self, people: list[dict]) -> list[dict]:
        """O que as travessuras deixaram e ainda está à vista, por pessoa (`on` = em quem aparece).
        Sai sozinho com o tempo; antes disso, só quem levou tira (`marks_off` no arquivo dela)."""
        now = datetime.now()
        off = {
            p["id"]: set(map(str, p["marks_off"]))
            for p in people
            if isinstance(p.get("marks_off"), list)
        }
        seen: dict[str, set] = {}
        out = []
        for e in self._fun(people):  # da mais nova para a mais velha
            at, hours = _parse(e["at"]), MARK_HOURS.get(e["kind"])
            if not at or not hours or (e["kind"] == "steal" and not e.get("ok")):
                continue
            until = at + timedelta(hours=hours)
            if now >= until:
                continue
            on = e["from"] if e["kind"] in MARK_ON_SENDER else e["to"]
            kinds = seen.setdefault(on, set())
            if e["kind"] in kinds or len(kinds) >= MARK_MAX:
                continue
            kinds.add(e["kind"])  # a que foi tirada conta: a antiga que ela cobriu não volta
            if e["id"] in off.get(e["to"], ()):
                continue
            out.append({"id": e["id"], "kind": e["kind"], "on": on, "from": e["from"], "to": e["to"],
                        "until": until.isoformat(timespec="minutes")})  # fmt: skip
        return out

    def clear_mark(self, mark: str) -> dict:
        """Estourar o balão, se secar, tapar o buraco… Só quem levou a travessura."""
        with self.lock:
            me = self.db.settings().get("team_id")
            m = next((m for m in self._marks(self.people(wait=False)) if m["id"] == mark), None)
            if not m:
                raise ValueError("isso já saiu")
            if m["to"] != me:
                raise ValueError("só quem levou a travessura pode tirar")
            off = self.db.settings().get("team_marks_off") or []
            self.db.set_settings({"team_marks_off": [*off, mark][-60:]})
        self._kick()
        return {"ok": True}

    def my_marks(self) -> list[dict]:
        """As marcas que estão no meu cachorro (casinha)."""
        st = self.db.settings()
        me = st.get("team_id")
        if not folder(self.db) or not me or not st.get("team_play", True):
            return []
        people = self.people(wait=False)
        nick = {p["id"]: p.get("nick") or "?" for p in people}
        return [
            {
                **m,
                "who": nick.get(m["from"] if m["to"] == me else m["to"], "?"),
                "mine": m["to"] == me,
            }
            for m in self._marks(people)
            if m["on"] == me
        ]

    def _moments(self, people: list[dict]) -> list[dict]:
        """ "Aconteceu na equipe": momentos de todos (versão antiga não manda), do mais novo ao mais velho."""
        out = [
            {**m, "from": p["id"], "text": moment_text(m)}
            for p in people
            if p.get("id")
            for m in clean_moments(p.get("moments"))
        ]
        return sorted(out, key=lambda m: m["at"], reverse=True)[:20]

    def _fun_left(self) -> dict:
        today = date.today().isoformat()
        sent = [e for e in recent_fun(self.db.settings().get("team_fun")) if e["at"] >= today]
        return {
            t: max(0, n - sum(FUN[e["kind"]][0] == t for e in sent)) for t, n in FUN_DAY.items()
        }

    def send_fun(
        self,
        to: str,
        kind: str,
        period: str = "week",
        metric: str = "xp",
        ref: str = "",
        back: str = "",
        dogs: list | None = None,
    ) -> dict:
        """Reação/travessura (pódio), aplauso (`cheer` + `ref` = "t<id da tarefa>" ou "m<id do momento>"),
        visita à casinha e revide (`back` = id da travessura que recebi: fora do limite e do pódio)."""
        if kind not in FUN:
            raise ValueError("brincadeira inválida")
        group = FUN[kind][0]
        if group == "week":
            return self._react_week(kind, str(ref or ""))
        if kind in FUN_SEASON and FUN_SEASON[kind] not in petmod.seasons(date.today()):
            raise ValueError("essa travessura só existe na época dela")
        with self.lock:
            r = self.ranking(period, None, metric)
            rows = {p["id"]: p for p in r["people"]}
            me, peer = rows.get(r["id"]), rows.get(to)
            if not me:
                raise ValueError("entre na equipe primeiro")
            if not r["play"]:
                raise ValueError("ligue as brincadeiras em Configurações › Equipe")
            if not peer or peer is me:
                raise ValueError("pessoa inválida")
            if not peer["play"]:
                raise ValueError(f"{peer['nick']} prefere não receber brincadeiras")
            mine = recent_fun(self.db.settings().get("team_fun"))
            today = date.today().isoformat()
            ev = {"id": secrets.token_hex(6), "to": to, "kind": kind, "at": _now()}
            if back:  # revidar: só travessura, uma vez, e só o que veio dessa pessoa para mim
                orig = next((e for e in r["fun"] if e["id"] == back), None)
                if group != "prank" or not orig or orig["to"] != me["id"] or orig["from"] != to \
                        or FUN[orig["kind"]][0] != "prank":  # fmt: skip
                    raise ValueError("não dá para revidar essa")
                if (
                    datetime.now() - (_parse(orig["at"]) or datetime.min)
                ).total_seconds() > BACK_HOURS * 3600:
                    raise ValueError("passou o tempo de revidar")
                if any(e.get("back") == back for e in mine):
                    raise ValueError("você já revidou essa")
                ev["back"] = back
            else:
                if group in ("react", "prank") and (peer["pos"] > 3 or not peer["score"]):
                    raise ValueError(f"{peer['nick']} não está mais no pódio")
                if not self._fun_left()[group]:
                    what = {
                        "react": "reações",
                        "prank": "travessuras",
                        "cheer": "palmas",
                        "visit": "visitas",
                        "call": "chamadas",
                    }[group]
                    raise ValueError(f"você já usou as {FUN_DAY[group]} {what} de hoje")
                if group == "react" and any(
                    e["to"] == to and e["kind"] == kind and e["at"] >= today for e in mine
                ):
                    raise ValueError("você já mandou essa reação hoje")
                if group == "cheer":
                    ref = str(ref or "")[:60]
                    if not ref:
                        raise ValueError("aplaudir o quê?")
                    if any(
                        e["kind"] == "cheer" and e["to"] == to and e.get("ref") == ref for e in mine
                    ):
                        raise ValueError("você já aplaudiu")
                    ev["ref"] = ref
                if (
                    group == "visit"
                ):  # um ou mais cachorros por visita; quem já está lá não vai de novo
                    raw, cur = self.store._dog_list(self.db.settings())
                    have, there = [d["id"] for d in raw], self._there(to)
                    want = [str(d) for d in dogs or [cur]]
                    ev["dogs"] = [d for d in have if d in want and d not in there]
                    if not ev["dogs"]:
                        raise ValueError(f"já está na casinha de {peer['nick']}")
            if kind == "call":
                ev["ref"] = "office" if ref == "office" else "park"
            if kind == "steal":  # só muda a cena: ninguém perde ossinho
                ev["ok"] = secrets.randbelow(2) == 1
            self.db.set_settings({"team_fun": [*mine, ev]})
            app = (
                next((p.get("app") for p in self.people(wait=False) if p.get("id") == to), "") or ""
            )
            old = peer["old"] or any(
                _ver(app) < _ver(v) and kind in ks for v, ks in FUN_NEW.items()
            )
            only_one = len(ev.get("dogs") or []) > 1 and _ver(app) < _ver("0.8.12")
        threading.Thread(target=self._ring, args=(to, ev), name="tocar", daemon=True).start()
        self._kick()
        return {"id": ev["id"], "left": self._fun_left(), "old": old, "only_one": only_one}

    def _react_week(self, kind: str, key: str) -> dict:
        """Reação a um destaque da semana passada: uma por destaque. Outra troca, a mesma de novo tira.
        Com empate, vai para todos os empatados."""
        with self.lock:
            r = self.ranking("week")
            rows = {p["id"]: p for p in r["people"]}
            best = next((b for b in (r["last"] or {}).get("items", []) if b["key"] == key), None)
            if r["id"] not in rows:
                raise ValueError("entre na equipe primeiro")
            if not r["play"]:
                raise ValueError("ligue as brincadeiras em Configurações › Equipe")
            if not best:
                raise ValueError("esse destaque mudou, veja de novo")
            others = [i for i in best["ids"] if i != r["id"]]
            if not others:
                raise ValueError("esse destaque é seu: deixe a equipe reagir")
            to = [i for i in others if rows[i]["play"]]
            if not to:
                raise ValueError("essa pessoa prefere não receber brincadeiras")
            ref = best["ref"]
            mine = recent_fun(self.db.settings().get("team_fun"))
            had = {e["to"]: e for e in mine if FUN[e["kind"]][0] == "week" and e.get("ref") == ref}
            rest = [e for e in mine if e not in had.values()]
            off = any(e["kind"] == kind for e in had.values())
            evs = [] if off else [
                {"id": had[i]["id"] if i in had else secrets.token_hex(6), "to": i, "kind": kind,
                 "at": _now(), "ref": ref} for i in to]  # fmt: skip
            self.db.set_settings({"team_fun": [*rest, *evs]})
        for ev in evs:
            if ev["to"] not in had:
                threading.Thread(
                    target=self._ring, args=(ev["to"], ev), name="tocar", daemon=True
                ).start()
        self._kick()
        return {"on": not off, "old": bool(evs) and all(rows[i]["old"] or _ver(rows[i]["app"]) < _ver("0.8.16") for i in to)}  # fmt: skip

    def last_week(self, people: list[dict], ref: date | None = None) -> dict | None:
        """Destaques da semana passada (dom-sáb), com as reações; do dia 1 ao 7, também quem venceu o mês.
        Só o melhor de cada coisa: nunca quem fez menos. None = nada para mostrar."""
        if len(people) < 2:
            return None
        ref = ref or date.today()
        start, end = period_range("week", ref - timedelta(days=7))
        reset = self._reset_info()
        rday = _parse(reset.get("at")) if reset else None

        def days(p: dict, key: str) -> dict[date, int]:
            """Os dias da pessoa, sem nada de antes do recomeço (igual ao ranking)."""
            lo = date.min
            if rday:
                lo = rday.date() + timedelta(days=p.get("reset") != reset["id"])
            return {d: n for d, n in _days(p.get(key)) if lo <= d <= end}

        def weeks(by_day: dict[date, int]) -> dict[date, int]:
            """Soma de cada semana (pelo domingo). Uma passada só: a tela pergunta a cada 4 s."""
            out: dict[date, int] = {}
            for d, n in by_day.items():
                sunday = d - timedelta(days=(d.weekday() + 1) % 7)
                out[sunday] = out.get(sunday, 0) + n
            return out

        def top(score: dict[str, int]) -> tuple[list[str], int]:
            n = max(score.values(), default=0)
            return ([i for i, v in score.items() if v == n] if n > 0 else []), n

        def lead(score: dict[str, int], ids: list[str], n: int) -> int:
            second = max((v for i, v in score.items() if i not in ids), default=0)
            return n - second if second else 0

        def record(by_week: dict[date, int]) -> int:
            """A semana passada passou de todas as outras? Devolve a melhor de antes (0 = não é recorde)."""
            old = [n for w, n in by_week.items() if w < start and n > 0]
            best = max(old, default=0)
            return best if len(old) >= RECORD_WEEKS and by_week.get(start, 0) > best else 0

        xp_day = {p["id"]: days(p, "xp_days") for p in people}
        done_day = {p["id"]: days(p, "done_days") for p in people}
        xp = {i: weeks(d) for i, d in xp_day.items()}
        done = {i: weeks(d) for i, d in done_day.items()}
        items: list[dict] = []

        now = {i: w.get(start, 0) for i, w in xp.items()}
        ids, n = top(now)
        if ids:
            row, w = 1, start - timedelta(days=7)  # vitórias seguidas, só de quem ganhou sozinho
            while len(ids) == 1 and top({i: x.get(w, 0) for i, x in xp.items()})[0] == ids:
                row, w = row + 1, w - timedelta(days=7)
            items.append({"key": "win", "ids": ids, "n": n, "lead": lead(now, ids, n), "row": row})
        if ref.day <= MONTH_SHOWN:
            m1, m2 = period_range("month", ref.replace(day=1) - timedelta(days=1))
            # o mês pode terminar depois do último sábado: aqui conta até o dia 30/31
            tot = {p["id"]: 0 for p in people}
            for p in people:
                lo = m1
                if rday:
                    lo = max(m1, rday.date() + timedelta(days=p.get("reset") != reset["id"]))
                tot[p["id"]] = _sum(p.get("xp_days"), lo, m2)
            ids, n = top(tot)
            if ids:
                items.append({"key": "month", "ids": ids, "n": n, "lead": lead(tot, ids, n),
                              "start": m1.isoformat()})  # fmt: skip
        ids, n = top({i: w.get(start, 0) for i, w in done.items()})
        if ids:
            items.append({"key": "done", "ids": ids, "n": n})
        before = start - timedelta(days=7)
        ids, n = top({i: now[i] - w[before] for i, w in xp.items() if w.get(before)})
        if ids:
            items.append({"key": "rise", "ids": ids, "n": n})
        ids, n = top({i: max((v for d, v in w.items() if d >= start), default=0) for i, w in done_day.items()})  # fmt: skip
        if n > 1:  # 1 tarefa num dia não é destaque
            when = {d for i in ids for d, v in done_day[i].items() if d >= start and v == n}
            items.append({"key": "day", "ids": ids, "n": n,
                          "d": when.pop().isoformat() if len(when) == 1 else ""})  # fmt: skip
        best = {i: r for i, w in xp.items() if (r := record(w))}
        if best:  # cada um contra si mesmo; quem mais passou do próprio recorde vem primeiro
            ids = sorted(best, key=lambda i: best[i] - now[i])
            items.append({"key": "best", "ids": ids, "n": now[ids[0]], "prev": best[ids[0]]})
        if not items:
            return None

        got = [e for e in self._fun(people) if FUN[e["kind"]][0] == "week"]
        for b in items:
            b["ref"] = f"w{b.pop('start', start.isoformat())}:{b['key']}"
            who: dict[
                str, str
            ] = {}  # uma por pessoa, a mais nova (com empate, chega uma por empatado)
            for e in got:
                if e.get("ref") == b["ref"] and e["to"] in b["ids"]:
                    who.setdefault(e["from"], e["kind"])
            b["react"] = {k: [i for i, v in who.items() if v == k] for k in dict.fromkeys(who.values())}  # fmt: skip
        team: dict[date, int] = {}
        for w in done.values():
            for d, v in w.items():
                team[d] = team.get(d, 0) + v
        prev = record(team)
        return {"start": start.isoformat(), "end": end.isoformat(), "items": items,
                "team": {"n": team[start], "prev": prev} if prev else None}  # fmt: skip

    def visits(self) -> list[dict]:
        """Cachorros dos colegas visitando a minha casinha agora (cada visita dura VISIT_MIN minutos)."""
        st = self.db.settings()
        me = st.get("team_id")
        if not folder(self.db) or not me or not st.get("team_play", True):
            return []
        people = {p["id"]: p for p in self.people(wait=False)}
        now = datetime.now()
        out: list[dict] = []
        for e in sorted(
            self._fun(list(people.values())), key=lambda e: str(e["at"])
        ):  # quem chegou antes fica no lugar dele
            at = _parse(e["at"])
            if (
                e["kind"] != "visit"
                or e["to"] != me
                or not at
                or (now - at).total_seconds() > VISIT_MIN * 60
            ):
                continue
            p = people.get(e["from"]) or {}
            for i, pet in enumerate(self._went(e, p)):
                key = f"{e['from']}/{pet.get('id') or i}"
                if any(v["key"] == key for v in out):
                    continue
                out.append({"key": key, "from": e["from"], "nick": p.get("nick") or "?", "pet": pet, "at": e["at"],
                            "jokes": bool(p.get("jokes")),
                            "until": (at + timedelta(minutes=VISIT_MIN)).isoformat(timespec="seconds")})  # fmt: skip
        return out[-GUESTS_MAX:]

    def _went(self, e: dict, p: dict) -> list[dict]:
        """`travelers`, com memória: Track antigo não diz quem foi, então vale o primeiro que vi."""
        if e.get("dogs"):
            return travelers(e, p.get("pet") or {})
        return self._guests.setdefault(e["id"], travelers(e, p.get("pet") or {}))

    def check_fun(self) -> int:
        """Avisa (uma vez, junto) o que chegou para mim. Devolve quantas novas."""
        with self._fun_lock:
            return self._check_fun()

    def _check_fun(self) -> int:
        st = self.db.settings()
        me = st.get("team_id")
        if not folder(self.db) or not me or not st.get("team_play", True):
            return 0
        people = {p["id"]: p for p in self.people()}
        mine = [e for e in self._fun(list(people.values())) if e["to"] == me and FUN[e["kind"]][0] != "week"]  # fmt: skip
        seen = st.get("team_fun_seen") or []
        new = [e for e in mine if e["id"] not in seen]
        if not new:
            return 0
        # guarda também os antigos: um arquivo que some por um instante não avisa de novo
        self.db.set_settings({"team_fun_seen": [*seen, *(e["id"] for e in new)][-300:]})

        mom = {m["id"]: m for m in moments(self.db, st, 0)}

        def what(ref: str) -> str:  # o que foi aplaudido, com o título que só eu tenho
            if ref in ("park", "office"):
                return "Parque" if ref == "park" else "Escritório"
            if ref.startswith("t") and ref[1:].isdigit():
                t = self.db.one("SELECT title FROM tasks WHERE id = ?", (int(ref[1:]),))
                if t:
                    title = t["title"] if len(t["title"]) <= 50 else t["title"][:49] + "…"
                    return f"concluir “{title}”"
                return "uma tarefa concluída"
            m = mom.get(ref[1:])
            return moment_text(m, past=False) if m else "algo que aconteceu"

        def text(e: dict) -> str:
            p = people[e["from"]]
            who = p.get("nick") or "Alguém"
            pet = p.get("pet") or {}
            kind = "A cachorrinha" if pet.get("gender") == "f" else "O cachorro"
            dog = pet.get("name") or f"{kind} de {who}"
            if e["kind"] == "visit":
                names = [d.get("name") or ("A cachorrinha" if d.get("gender") == "f" else "O cachorro") + f" de {who}"
                         for d in self._went(e, p)]  # fmt: skip
                dog = " e ".join([", ".join(names[:-1]), names[-1]] if names[1:] else names)
                if names[1:]:
                    return FUN["visit"][1].format(dog=dog).replace(" veio ", " vieram ")
            if e.get("back"):
                dog += " revidou e"
            return FUN[e["kind"]][1].format(
                who=who, dog=dog, pet=st.get("pet_name") or "você", what=what(e.get("ref") or "")
            )

        if len(new) == 1:
            e = new[0]
            hint = {
                "visit": "Abra a casinha para ver.",
                "call": "Fica no Ranking, botão Parque.",
                "prank": "No Ranking dá para revidar ou se livrar.",
            }
            self._say(text(e), hint.get(FUN[e["kind"]][0], "Veja no Ranking."), kind="fun")
        else:
            self._say(
                f"🎉 {len(new)} novidades para você no pódio",
                "\n".join(text(e) for e in new[:3]),
                kind="fun",
            )
        return len(new)

    # ---------------------------------------------------- ranking
    def status_board(self) -> dict:
        """Demandas abertas de todos, para agrupar por status. Só o que cada um já compartilha."""
        st = self.status()
        out = {**st, "people": [], "tasks": []}
        if not st["enabled"]:
            return out
        now = datetime.now()
        for p in self.people(wait=False):
            seen = _parse(p.get("seen_at"))
            n = 0
            for t in p.get("tasks") or []:
                # quem usa versão antiga não manda status: vale o "aguardando" que já existia
                status = t.get("status") or ("waiting" if t.get("waiting") else "todo")
                if t.get("col") == "done":  # o Radar entra, recorrente ou não (0.8.18)
                    continue
                out["tasks"].append({**t, "status": status, "who": p.get("id")})
                n += 1
            out["people"].append(
                {
                    "id": p.get("id"),
                    "nick": p.get("nick") or "?",
                    "me": p.get("id") == st["id"],
                    "pet": p.get("pet") or {},
                    "share": p.get("share") or "rank",
                    "online": bool(seen and (now - seen).total_seconds() < ONLINE),
                    "count": n,
                }
            )
        out["people"].sort(key=lambda p: p["nick"].lower())
        return out

    def ranking(self, period: str = "week", ref: date | None = None, metric: str = "xp") -> dict:
        period = period if period in PERIODS else "week"
        metric = metric if metric in METRICS else "xp"
        ref = ref or date.today()
        if not folder(self.db):
            return {**self.status(), "period": period, "metric": metric, "people": []}
        people = self.people(wait=False)
        st = self.status()
        start, end = period_range(period, ref)
        pstart, pend = period_range(period, start - timedelta(days=1))
        me = st["id"]
        now = datetime.now()
        rows = []
        reset = self._reset_info()
        rday = _parse(reset.get("at")) if reset else None
        for p in people:
            # não zerou ainda (Track fechado ou versão antiga): nada de antes do recomeço conta
            pending = bool(rday) and p.get("reset") != reset["id"]
            lo = (rday.date() + timedelta(days=1 if pending else 0)) if rday else date.min
            pet = p.get("pet") or {}
            if pending:
                pet = {**pet, "level": 1, "title": gm.LEVEL_TITLES[0], "look": 0}
            seen = _parse(p.get("seen_at"))
            row = {
                "id": p["id"],
                "nick": p.get("nick") or "?",
                "me": p["id"] == me,
                "streak": 0 if pending else p.get("streak") or 0,
                "pet": pet,
                "pending": pending,
                "app": p.get("app") or "",
                "online": bool(seen and (now - seen).total_seconds() < ONLINE),
                "seen_at": p.get("seen_at"),
                "newer": (p.get("format") or 0) > FORMAT,
                "play": bool(p.get("play", True)),
                "jokes": bool(p.get("jokes")),  # versão antiga não consegue desligar: sem piada
                "old": "play" not in p,  # versão sem brincadeiras: só vê quando atualizar
            }
            for m, key in METRICS.items():
                row[m] = _sum(p.get(key), max(start, lo), end)
            row["score"] = row[metric]
            row["prev"] = _sum(p.get(METRICS[metric]), max(pstart, lo), pend)
            rows.append(row)
        place(rows, "score")
        place(rows, "prev", key_out="prev_pos")
        rows.sort(key=lambda r: (r["pos"], r["nick"].lower()))
        return {
            **st,
            "period": period,
            "metric": metric,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "people": rows,
            "fun": [e for e in self._fun(people) if FUN[e["kind"]][0] not in ("call", "week")]
            if st["play"]
            else [],
            "marks": self._marks(people) if st["play"] else [],
            "fun_left": self._fun_left(),
            "fun_season": [k for k, s in FUN_SEASON.items() if s in petmod.seasons(date.today())],
            "moments": self._moments(people),
            "last": self.last_week(people),
            "team_xp": sum(r["xp"] for r in rows),
            "team_done": sum(r["done"] for r in rows),
            "team_coins": sum(r["coins"] for r in rows),
        }


def recap(sync: TeamSync, period: str, ref: date) -> dict | None:
    """Equipe na retrospectiva: totais, melhor dia e quem mais pontuou. Nunca diz quem fez menos."""
    if not folder(sync.db):
        return None
    r = sync.ranking(period, ref)
    people = [p for p in r["people"] if p["done"] or p["xp"]]
    if len(r["people"]) < 2 or not people:
        return None
    lo = (_parse((sync._reset_info() or {}).get("at")) or datetime.min).date().isoformat()
    days: dict[str, int] = {}
    for p in sync.people(wait=False):
        for d, n in (p.get("done_days") or {}).items():
            if max(r["start"], lo) <= str(d) <= r["end"] and isinstance(n, int):
                days[d] = days.get(d, 0) + n
    best = max(days.items(), key=lambda x: (x[1], x[0]), default=None)
    star = [p for p in people if p["pos"] == 1 and p["score"] > 0]
    return {
        "name": r.get("team_name") or "",
        "people": len(r["people"]),
        "done": r["team_done"],
        "xp": r["team_xp"],
        "best_day": {"d": best[0], "n": best[1]} if best else None,
        "stars": [{k: p[k] for k in ("id", "nick", "me", "pet", "xp", "done")} for p in star[:3]],
        "mine": next((p["done"] for p in people if p["me"]), 0),
    }


def place(rows: list[dict], field: str, key_out: str = "pos") -> None:
    """Posição com empate (1, 1, 3); quem tem 0 fica empatado no fim."""
    order = sorted(rows, key=lambda r: -r[field])
    last, pos = None, 0
    for i, r in enumerate(order, 1):
        if r[field] != last:
            pos, last = i, r[field]
        r[key_out] = pos


def period_range(period: str, ref: date) -> tuple[date, date]:
    if period == "day":
        return ref, ref
    if period == "week":  # domingo a sábado, como no resto do Track
        start = ref - timedelta(days=(ref.weekday() + 1) % 7)
        return start, start + timedelta(days=6)
    if period == "month":
        start = ref.replace(day=1)
        nxt = (start + timedelta(days=32)).replace(day=1)
        return start, nxt - timedelta(days=1)
    return ref.replace(month=1, day=1), ref.replace(month=12, day=31)


@lru_cache(maxsize=2048)
def _iso(d: str) -> date | None:
    try:
        return date.fromisoformat(d)
    except ValueError:
        return None


def _days(days: dict | None) -> list[tuple[date, int]]:
    """Os dias que dá para ler (o arquivo do colega pode vir com qualquer coisa)."""
    out = []
    for d, v in days.items() if isinstance(days, dict) else ():
        day = _iso(str(d))
        if day and isinstance(v, (int, float)):
            out.append((day, int(v)))
    return out


def _sum(days: dict | None, start: date, end: date) -> int:
    if not isinstance(days, dict):
        return 0
    a, b = start.isoformat(), end.isoformat()
    total = 0
    for d, v in days.items():
        if a <= str(d) <= b:
            try:
                total += int(v)
            except (TypeError, ValueError):
                pass
    return total


def _parse(s) -> datetime | None:
    try:
        return datetime.fromisoformat(str(s))
    except ValueError:
        return None


def _why(exc: OSError) -> str:
    code = errors.classify(exc, "team")
    text = {
        "TRK-301": "pasta não encontrada, está na rede da empresa ou na VPN?",
        "TRK-302": "o Windows não deixou gravar: sem permissão, ou o arquivo está preso por outro programa",
        "TRK-303": "a rede caiu",
        "TRK-304": "a pasta está cheia",
    }.get(code) or str(exc.strerror or exc)
    return errors.tag(code, text)
