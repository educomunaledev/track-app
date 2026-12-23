"""Gamificação leve: XP por tarefa concluída, nível, sequência de dias e conquistas."""

from __future__ import annotations

from datetime import date, timedelta

EFFORT_XP = {"P": 10, "M": 25, "G": 50}  # 0.1.x: não é mais usado no cálculo (o programa decide)
BASE_XP = 15
PRIORITY_XP = {0: 0, 1: 10, 2: 20}
ON_TIME_BONUS = 10
CHECKLIST_XP = 3  # por item do checklist, até CHECKLIST_MAX
CHECKLIST_MAX = 15
WAITED_BONUS = 5  # dependia de alguém e mesmo assim saiu

LEVEL_TITLES = [
    "Estagiário do caos",
    "Organizador iniciante",
    "Caçador de pendências",
    "Domador de prazos",
    "Mestre das listas",
    "Ninja da produtividade",
    "Arquiteto do foco",
    "Lenda do to-do",
    "Entidade da entrega",
    "Divindade do Kanban",
]


def task_xp(
    priority: int,
    due_date: str | None,
    completed_on: date,
    checklist_items: int = 0,
    waited: bool = False,
) -> int:
    """XP decidido pelo programa: base + prioridade + no prazo + tamanho do checklist."""
    xp = BASE_XP + PRIORITY_XP.get(priority, 0)
    if due_date and completed_on.isoformat() <= due_date:
        xp += ON_TIME_BONUS
    xp += min(CHECKLIST_MAX, CHECKLIST_XP * max(0, checklist_items))
    if waited:
        xp += WAITED_BONUS
    return xp


def xp_for_level(level: int) -> int:
    """XP total para chegar ao nível (1 → 0, 2 → 100, 3 → 300, 4 → 600...)."""
    return 50 * level * (level - 1)


def level_info(total_xp: int) -> dict:
    level = 1
    while xp_for_level(level + 1) <= total_xp:
        level += 1
    floor, ceil = xp_for_level(level), xp_for_level(level + 1)
    title = LEVEL_TITLES[min(level - 1, len(LEVEL_TITLES) - 1)]
    return {
        "level": level,
        "title": title,
        "xp": total_xp,
        "into": total_xp - floor,
        "needed": ceil - floor,
        "next_at": ceil,
    }


def streak(days_done: set[date], today: date, weekends_count: bool = False) -> int:
    """Dias seguidos com pelo menos uma tarefa concluída, terminando hoje (ou no último dia
    que conta, se hoje ainda não teve nenhuma). Sem `weekends_count`, sábado e domingo não
    quebram a sequência (e só somam se tiveram tarefa concluída)."""

    def counts(d: date) -> bool:
        return weekends_count or d.weekday() < 5

    d = today
    if d not in days_done:  # hoje ainda dá tempo: começa do dia anterior
        d -= timedelta(days=1)
    total = 0
    for _ in range(3650):
        if d in days_done:
            total += 1
        elif counts(d):
            break
        d -= timedelta(days=1)
    return total


ACHIEVEMENTS = [
    ("first", "🎯", "Primeira de muitas", "Concluir a primeira tarefa"),
    ("ten", "🔟", "Embalou", "Concluir 10 tarefas"),
    ("fifty", "🏅", "Meio centenário", "Concluir 50 tarefas"),
    ("hundred", "💯", "Centenário", "Concluir 100 tarefas"),
    ("streak3", "🔥", "Esquentando", "3 dias seguidos concluindo tarefas"),
    ("streak7", "🌋", "Em chamas", "7 dias seguidos concluindo tarefas"),
    ("streak20", "☄️", "Imparável", "20 dias seguidos concluindo tarefas"),
    ("today_zero", "🧹", "Mesa limpa", "Concluir tudo o que era para hoje"),
    ("five_day", "⚡", "Dia produtivo", "Concluir 5 tarefas no mesmo dia"),
    ("on_time10", "⏰", "Pontual", "Entregar 10 tarefas dentro do prazo"),
    ("big", "🐘", "Elefante comido", "Concluir uma tarefa que valeu 50 XP ou mais"),
    ("waiting", "📨", "Cobrador oficial", "Resolver 5 tarefas que aguardavam terceiros"),
    ("recurring", "🔁", "Rotina em dia", "Concluir 10 tarefas recorrentes"),
    ("level5", "🚀", "Nível 5", "Chegar ao nível 5"),
    # 0.4.0
    ("level3", "🌱", "Pegando o jeito", "Chegar ao nível 3"),
    ("level10", "👑", "Divindade do Kanban", "Chegar ao nível 10"),
    ("two_fifty", "🎖️", "Veterano", "Concluir 250 tarefas"),
    ("five_hundred", "🏛️", "Monumento", "Concluir 500 tarefas"),
    ("streak40", "🌠", "Lenda viva", "40 dias seguidos concluindo tarefas"),
    ("ten_day", "🌪️", "Dia épico", "Concluir 10 tarefas no mesmo dia"),
    ("on_time50", "⌚", "Relógio suíço", "Entregar 50 tarefas dentro do prazo"),
    ("faithful", "🐾", "Fiel escudeiro", "Concluir tarefas em 30 dias diferentes"),
    ("early", "🌅", "Madrugador", "Concluir uma tarefa antes das 9h"),
    ("rescue", "🛟", "Resgate", "Concluir 5 tarefas que estavam atrasadas"),
    (
        "checklist10",
        "📋",
        "Mestre da checklist",
        "Concluir uma tarefa com 10 itens ou mais na checklist",
    ),
    ("area20", "🤝", "Time em dia", "Concluir 20 demandas da área"),
    ("eod5", "🌙", "Expediente encerrado", "Usar o Fechar o dia 5 vezes"),
    ("export", "📤", "Prestando contas", "Exportar o primeiro relatório"),
    ("pet_named", "🐶", "Melhores amigos", "Dar um nome ao seu mascote"),
    ("first_buy", "🛍️", "Estiloso", "Comprar o primeiro item na loja"),
    ("fashion", "👗", "Fashionista", "Ter 8 itens no armário"),
    ("challenge1", "🎯", "Desafiante", "Completar o primeiro desafio semanal ou mensal"),
    ("challenge10", "🏆", "Caçador de desafios", "Completar 10 desafios"),
]
ACH_BY_CODE = {a[0]: a for a in ACHIEVEMENTS}


def earned(stats: dict) -> set[str]:
    """Conquistas que as estatísticas já garantem (o chamador grava as novas)."""
    got = set()
    done = stats.get("done_total", 0)
    for code, n in (("first", 1), ("ten", 10), ("fifty", 50), ("hundred", 100)):
        if done >= n:
            got.add(code)
    s = stats.get("streak", 0)
    for code, n in (("streak3", 3), ("streak7", 7), ("streak20", 20)):
        if s >= n:
            got.add(code)
    if stats.get("today_zero"):
        got.add("today_zero")
    if stats.get("done_today", 0) >= 5:
        got.add("five_day")
    if stats.get("on_time", 0) >= 10:
        got.add("on_time10")
    if stats.get("big_done", 0) >= 1:
        got.add("big")
    if stats.get("waiting_done", 0) >= 5:
        got.add("waiting")
    if stats.get("recurring_done", 0) >= 10:
        got.add("recurring")
    for code, n in (("level3", 3), ("level5", 5), ("level10", 10)):
        if stats.get("level", 1) >= n:
            got.add(code)
    for code, n in (("two_fifty", 250), ("five_hundred", 500)):
        if done >= n:
            got.add(code)
    if s >= 40:
        got.add("streak40")
    if stats.get("done_today", 0) >= 10:
        got.add("ten_day")
    if stats.get("on_time", 0) >= 50:
        got.add("on_time50")
    simple = {  # código: (estatística, mínimo)
        "faithful": ("active_days", 30),
        "early": ("early_done", 1),
        "rescue": ("late_done", 5),
        "checklist10": ("big_checklist", 1),
        "area20": ("area_done", 20),
        "eod5": ("eod", 5),
        "export": ("exports", 1),
        "pet_named": ("pet_named", 1),
        "first_buy": ("items", 1),
        "fashion": ("items", 8),
        "challenge1": ("challenges", 1),
        "challenge10": ("challenges", 10),
    }
    for code, (key, n) in simple.items():
        if stats.get(key, 0) >= n:
            got.add(code)
    return got


# ------------------------------------------------------------ ossinhos (moeda da loja)
# XP só sobe o nível e nunca é gasto; os ossinhos são a moeda separada.
ACH_COINS = {
    "first": 20, "ten": 30, "fifty": 60, "hundred": 100, "two_fifty": 150, "five_hundred": 250,
    "streak3": 25, "streak7": 50, "streak20": 100, "streak40": 150,
    "level3": 40, "level5": 60, "level10": 150, "faithful": 80, "on_time50": 80,
    "challenge10": 80, "ten_day": 50,
}  # fmt: skip
DEFAULT_ACH_COINS = 30


def ach_coins(code: str) -> int:
    return ACH_COINS.get(code, DEFAULT_ACH_COINS)


def task_coins(xp: int) -> int:
    """1 a 5 ossinhos por tarefa, conforme o XP (15 XP = 1, 75+ XP = 5)."""
    return max(1, min(5, round(xp / 15)))


# ------------------------------------------------------------ desafios que voltam
# (código, período, ícone, nome, descrição, estatística do período, meta, ossinhos)
CHALLENGES = [
    ("w_done15", "week", "🏃", "Ritmo bom", "Concluir 15 tarefas na semana", "done", 15, 30),
    ("w_ontime5", "week", "⏰", "Semana pontual", "Entregar 5 tarefas no prazo", "on_time", 5, 30),
    ("w_zero4", "week", "🧹", "Semana em dia", "Zerar o Hoje em 4 dias da semana", "zero_days", 4, 40),
    ("w_five", "week", "🖐️", "Cinco de cinco", "Concluir algo em todos os dias úteis", "weekdays", 5, 50),
    ("w_waiting3", "week", "📨", "Cobrador da semana", "Resolver 3 tarefas que aguardavam terceiros", "waiting", 3, 30),
    ("m_done40", "month", "🏅", "Maratona do mês", "Concluir 40 tarefas no mês", "done", 40, 100),
    ("m_ontime20", "month", "🎯", "Mês pontual", "Entregar 20 tarefas no prazo no mês", "on_time", 20, 80),
    ("m_zero10", "month", "✨", "Mesa limpa do mês", "Zerar o Hoje em 10 dias do mês", "zero_days", 10, 100),
]  # fmt: skip
CH_BY_CODE = {c[0]: c for c in CHALLENGES}


def period_range(kind: str, d: date) -> tuple[str, date, date]:
    """(chave, início, fim) da semana (segunda a domingo) ou do mês de `d`."""
    if kind == "week":
        start = d - timedelta(days=d.weekday())
        y, w, _ = d.isocalendar()
        return f"{y}-W{w:02d}", start, start + timedelta(days=6)
    start = d.replace(day=1)
    nxt = (start + timedelta(days=32)).replace(day=1)
    return f"{d.year}-{d.month:02d}", start, nxt - timedelta(days=1)


# ------------------------------------------------------------ missões do dia
# (código, ícone, nome, descrição, conta, meta, ossinhos, precisa de) — 3 sorteadas por dia entre as
# possíveis (ex.: "Resgate" só se houver atrasada). Completar as 3 paga MISSION_BONUS.
MISSIONS = [
    ("d_done3", "🏁", "Três na conta", "Concluir 3 tarefas", "done", 3, 10, None),
    ("d_done5", "🚀", "Dia cheio", "Concluir 5 tarefas", "done", 5, 20, "many_open"),
    ("d_high", "🔴", "Prioridade primeiro", "Concluir 1 tarefa de prioridade alta", "high", 1, 15, "high_open"),
    ("d_ontime2", "⏰", "No relógio", "Entregar 2 tarefas dentro do prazo", "on_time", 2, 15, "due_open"),
    ("d_early", "🌅", "Começo rápido", "Concluir algo antes das 11h", "early", 1, 10, "morning"),
    ("d_rescue", "🛟", "Resgate do dia", "Concluir 1 tarefa atrasada", "rescue", 1, 15, "late_open"),
    ("d_zero", "🧹", "Mesa limpa", "Zerar o que era para hoje", "zero", 1, 20, "today_open"),
    ("d_waiting", "📨", "Cobrança feita", "Resolver 1 tarefa que aguardava alguém", "waiting", 1, 15, "waiting_open"),
    ("d_area2", "🤝", "Pelo time", "Concluir 2 demandas da área", "area", 2, 10, "area_open"),
    ("d_note", "📓", "Anotado", "Escrever ou editar uma página nas Anotações", "notes", 1, 10, None),
    ("d_plan", "🗂️", "Organizado", "Anotar 2 tarefas novas", "created", 2, 10, None),
    ("d_xp", "⭐", "Caçador de XP", "Juntar 60 XP hoje", "xp", 60, 15, None),
]  # fmt: skip
MISSION_BY_CODE = {m[0]: m for m in MISSIONS}
MISSION_BONUS = 15
MISSIONS_PER_DAY = 3


def pick_missions(day: date, possible: set[str]) -> list[str]:
    """Sorteio estável do dia (mesma semente = mesmas missões) entre as possíveis."""
    import random

    pool = [m[0] for m in MISSIONS if m[7] is None or m[7] in possible]
    rnd = random.Random(f"track-{day.isoformat()}")
    rnd.shuffle(pool)
    out: list[str] = []
    for code in pool:
        if code in ("d_done3", "d_done5") and {"d_done3", "d_done5"} & set(out):
            continue  # não duas de "conclua N"
        out.append(code)
        if len(out) == MISSIONS_PER_DAY:
            break
    return out


# ------------------------------------------------------------ baú semanal
CHEST_DAYS = 4  # dias úteis com entrega na semana (dom-sáb) para ganhar o baú
CHEST_COINS = [40, 50, 60, 80, 100, 120]
