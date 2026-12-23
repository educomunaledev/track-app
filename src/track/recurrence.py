"""Demandas recorrentes: em que datas uma regra cai.

Regra (dicionário guardado como JSON):
    {"freq": "daily",   "interval": 1}                       a cada N dias
    {"freq": "weekdays"}                                     dias úteis (seg-sex)
    {"freq": "weekly",  "interval": 1, "weekdays": [0, 3]}   semanal (0 = segunda)
    {"freq": "monthly", "interval": 1, "day": 5}             todo dia 5 (31 vira o último dia)
    {"freq": "monthly_nth", "nth": 1, "weekday": 0}          1ª segunda do mês (nth -1 = última)
    {"freq": "monthly_business", "nth": 5}                   5º dia útil (nth -1 = último dia útil)
    {"freq": "yearly"}                                       todo ano no dia/mês do início
Opcional em mensais e anuais: "adjust": "before" | "after" (caiu no fim de semana: passa para
a sexta antes ou a segunda depois).
"""

from __future__ import annotations

import calendar
from datetime import date, timedelta

WEEKDAY_NAMES = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
WEEKDAY_SHORT = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]
FREQS = {"daily", "weekdays", "weekly", "monthly", "monthly_nth", "monthly_business", "yearly"}


class RuleError(ValueError):
    pass


def validate(rule: dict) -> dict:
    freq = rule.get("freq")
    if freq not in FREQS:
        raise RuleError(f"frequência desconhecida: {freq!r}")
    out: dict = {"freq": freq}
    interval = int(rule.get("interval") or 1)
    if interval < 1 or interval > 366:
        raise RuleError("intervalo deve ser entre 1 e 366")
    if freq in {"daily", "weekly", "monthly"}:
        out["interval"] = interval
    if freq == "weekly":
        days = sorted({int(d) for d in rule.get("weekdays") or []})
        if not days or any(d < 0 or d > 6 for d in days):
            raise RuleError("escolha pelo menos um dia da semana")
        out["weekdays"] = days
    if freq == "monthly":
        day = int(rule.get("day") or 1)
        if not 1 <= day <= 31:
            raise RuleError("dia do mês deve ser entre 1 e 31")
        out["day"] = day
    if freq == "monthly_nth":
        nth, wd = int(rule.get("nth") or 1), int(rule.get("weekday") or 0)
        if nth not in {1, 2, 3, 4, -1} or not 0 <= wd <= 6:
            raise RuleError("semana do mês inválida")
        out.update(nth=nth, weekday=wd)
    if freq == "monthly_business":
        nth = int(rule.get("nth") or 1)
        if nth != -1 and not 1 <= nth <= 23:
            raise RuleError("dia útil deve ser entre 1 e 23 (ou -1 para o último)")
        out["nth"] = nth
    if freq in {"monthly", "monthly_nth", "yearly"} and rule.get("adjust") in {"before", "after"}:
        out["adjust"] = rule["adjust"]
    # datas puladas ("excluir só esta" no Calendário)
    skip = set()
    for x in rule.get("skip") or []:
        try:
            skip.add(date.fromisoformat(str(x)).isoformat())
        except ValueError:
            continue
    if skip:
        out["skip"] = sorted(skip)[-300:]
    return out


def _add_months(year: int, month: int, n: int) -> tuple[int, int]:
    m = year * 12 + (month - 1) + n
    return m // 12, m % 12 + 1


def _clamp(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _adjust(d: date, how: str | None) -> date:
    if how == "before":
        while d.weekday() >= 5:
            d -= timedelta(days=1)
    elif how == "after":
        while d.weekday() >= 5:
            d += timedelta(days=1)
    return d


def _business_day(year: int, month: int, nth: int) -> date:
    last = calendar.monthrange(year, month)[1]
    days = [date(year, month, d) for d in range(1, last + 1) if date(year, month, d).weekday() < 5]
    if nth == -1:
        return days[-1]
    return days[min(nth, len(days)) - 1]


def _nth_weekday(year: int, month: int, nth: int, weekday: int) -> date:
    last = calendar.monthrange(year, month)[1]
    days = [
        date(year, month, d)
        for d in range(1, last + 1)
        if date(year, month, d).weekday() == weekday
    ]
    return days[-1] if nth == -1 else days[min(nth, len(days)) - 1]


def occurrences(rule: dict, start: date, frm: date, to: date, limit: int = 1000) -> list[date]:
    """Datas da regra entre frm e to (inclusive), nunca antes de start."""
    rule = validate(rule)
    skip = set(rule.get("skip") or [])
    if skip:
        found = occurrences({**rule, "skip": []}, start, frm, to, limit + len(skip))
        return [d for d in found if d.isoformat() not in skip][:limit]
    freq = rule["freq"]
    lo = max(start, frm)
    out: list[date] = []
    if lo > to:
        return out
    if freq in {"daily", "weekdays", "weekly"}:
        d = lo
        start_monday = start - timedelta(days=start.weekday())
        while d <= to and len(out) < limit:
            if freq == "daily":
                ok = (d - start).days % rule["interval"] == 0
            elif freq == "weekdays":
                ok = d.weekday() < 5
            else:
                weeks = (d - start_monday).days // 7
                ok = weeks % rule["interval"] == 0 and d.weekday() in rule["weekdays"]
            if ok:
                out.append(d)
            d += timedelta(days=1)
        return out
    # mensais e anuais: uma data candidata por mês
    step = 12 if freq == "yearly" else rule.get("interval", 1)
    y, m = start.year, start.month
    # começa um período antes de lo (o ajuste de fim de semana pode trazer a data para trás)
    while (y, m) < _add_months(lo.year, lo.month, -1):
        y, m = _add_months(y, m, step)
    while len(out) < limit:
        if freq == "monthly":
            d = _clamp(y, m, rule["day"])
        elif freq == "monthly_nth":
            d = _nth_weekday(y, m, rule["nth"], rule["weekday"])
        elif freq == "monthly_business":
            d = _business_day(y, m, rule["nth"])
        else:
            d = _clamp(y, m, start.day)
        d = _adjust(d, rule.get("adjust"))
        if d > to and date(y, m, 1) > to:
            break
        if lo <= d <= to:
            out.append(d)
        y, m = _add_months(y, m, step)
    return out


def next_after(rule: dict, start: date, after: date) -> date | None:
    """Primeira data depois de `after` (procura até 3 anos à frente)."""
    found = occurrences(rule, start, after + timedelta(days=1), after + timedelta(days=1100), 1)
    return found[0] if found else None


def describe(rule: dict) -> str:
    """Texto curto em português, para a tela."""
    try:
        rule = validate(rule)
    except RuleError:
        return "regra inválida"
    freq, n = rule["freq"], rule.get("interval", 1)
    adj = {"before": " (fim de semana: antes)", "after": " (fim de semana: depois)"}.get(
        rule.get("adjust", ""), ""
    )
    if freq == "daily":
        return "Todo dia" if n == 1 else f"A cada {n} dias"
    if freq == "weekdays":
        return "Dias úteis (seg a sex)"
    if freq == "weekly":
        days = ", ".join(WEEKDAY_SHORT[d] for d in rule["weekdays"])
        return f"Toda semana: {days}" if n == 1 else f"A cada {n} semanas: {days}"
    if freq == "monthly":
        base = f"Todo dia {rule['day']}" if n == 1 else f"A cada {n} meses, dia {rule['day']}"
        return base + adj
    if freq == "monthly_nth":
        which = "Última" if rule["nth"] == -1 else f"{rule['nth']}ª"
        return f"{which} {WEEKDAY_NAMES[rule['weekday']]} do mês" + adj
    if freq == "monthly_business":
        return "Último dia útil do mês" if rule["nth"] == -1 else f"{rule['nth']}º dia útil do mês"
    return "Todo ano" + adj
