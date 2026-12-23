"""Feriados nacionais do Brasil, pontos facultativos e datas comemorativas (funções puras).

Só datas nacionais: feriados estaduais e municipais variam por cidade e não entram.
- national: feriado nacional (lei), não é dia útil.
- optional: ponto facultativo (Carnaval, Quarta de Cinzas, Corpus Christi); conta como útil, mas
  a conta mostra também quantos ficam se a empresa folgar.
- off: folga da empresa do Edu (vésperas de Natal e Ano Novo); NÃO é dia útil (pedido do Edu).
- world: data comemorativa (Dia das Mães, Dia dos Namorados etc.); só aparece no calendário.
"""

from __future__ import annotations

from datetime import date, timedelta

FIXED_NATIONAL = [
    (1, 1, "Confraternização Universal"),
    (4, 21, "Tiradentes"),
    (5, 1, "Dia do Trabalho"),
    (9, 7, "Independência do Brasil"),
    (10, 12, "Nossa Senhora Aparecida"),
    (11, 2, "Finados"),
    (11, 15, "Proclamação da República"),
    (11, 20, "Dia da Consciência Negra"),  # nacional desde 2024
    (12, 25, "Natal"),
]

FIXED_WORLD = [
    (3, 8, "Dia Internacional da Mulher"),
    (3, 22, "Dia Mundial da Água"),
    (4, 22, "Dia da Terra"),
    (6, 5, "Dia Mundial do Meio Ambiente"),
    (6, 12, "Dia dos Namorados"),
    (10, 31, "Halloween"),
]

# folga na empresa: não conta como dia útil
FIXED_OFF = [
    (12, 24, "Véspera de Natal"),
    (12, 31, "Véspera de Ano Novo"),
]


def easter(year: int) -> date:
    """Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    month = (h + l_ - 7 * m + 114) // 31
    day = (h + l_ - 7 * m + 114) % 31 + 1
    return date(year, month, day)


def _nth_sunday(year: int, month: int, n: int) -> date:
    d = date(year, month, 1)
    d += timedelta(days=(6 - d.weekday()) % 7)
    return d + timedelta(weeks=n - 1)


def holidays(year: int) -> list[dict]:
    """Todas as datas do ano, ordenadas: {date, name, kind}."""
    out: list[tuple[date, str, str]] = []
    for m, d, name in FIXED_NATIONAL:
        if (m, d) == (11, 20) and year < 2024:
            continue
        out.append((date(year, m, d), name, "national"))
    p = easter(year)
    out += [
        (p - timedelta(days=48), "Carnaval", "optional"),
        (p - timedelta(days=47), "Carnaval", "optional"),
        (p - timedelta(days=46), "Quarta-feira de Cinzas (até 14h)", "optional"),
        (p - timedelta(days=2), "Sexta-feira Santa", "national"),
        (p, "Páscoa", "world"),
        (p + timedelta(days=60), "Corpus Christi", "optional"),
        (_nth_sunday(year, 5, 2), "Dia das Mães", "world"),
        (_nth_sunday(year, 8, 2), "Dia dos Pais", "world"),
    ]
    out += [(date(year, m, d), name, "world") for m, d, name in FIXED_WORLD]
    out += [(date(year, m, d), name, "off") for m, d, name in FIXED_OFF]
    out.sort(key=lambda x: (x[0], x[2] not in ("national", "off")))
    return [{"date": d.isoformat(), "name": n, "kind": k} for d, n, k in out]


def between(start: date, end: date) -> list[dict]:
    """Datas entre start e end (inclusive), podendo cruzar a virada do ano."""
    s, e = start.isoformat(), end.isoformat()
    return [x for y in range(start.year, end.year + 1) for x in holidays(y) if s <= x["date"] <= e]


def _month_days(year: int, month: int) -> list[date]:
    d = date(year, month, 1)
    days = []
    while d.month == month:
        days.append(d)
        d += timedelta(days=1)
    return days


def is_workday(d: date) -> bool:
    """Seg-sex fora de feriado nacional e folga (24/12 e 31/12)."""
    off = {x["date"] for x in holidays(d.year) if x["kind"] in ("national", "off")}
    return d.weekday() < 5 and d.isoformat() not in off


def month_summary(year: int, month: int, today: date | None = None) -> dict:
    """Dias úteis do mês (seg-sex menos feriados nacionais e folgas: 24/12 e 31/12).

    business: dias úteis; without_optional: tirando também os pontos facultativos em dia de semana;
    remaining: dias úteis de hoje até o fim do mês (None se hoje não está no mês).
    """
    today = today or date.today()
    hol = holidays(year)
    national = {x["date"] for x in hol if x["kind"] in ("national", "off")}
    optional = {x["date"] for x in hol if x["kind"] == "optional"} - national
    work = [
        d for d in _month_days(year, month) if d.weekday() < 5 and d.isoformat() not in national
    ]
    opt = [d for d in work if d.isoformat() in optional]
    remaining = None
    if (today.year, today.month) == (year, month):
        remaining = sum(1 for d in work if d >= today)
    return {
        "month": f"{year:04d}-{month:02d}",
        "business": len(work),
        "without_optional": len(work) - len(opt),
        "remaining": remaining,
    }
