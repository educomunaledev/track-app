from datetime import date, timedelta

from track import gamification as gm


def test_xp_and_bonus():
    d = date(2026, 12, 9)
    assert gm.task_xp(1, None, d) == 25
    assert gm.task_xp(2, "2026-12-09", d) == 45  # no prazo
    assert gm.task_xp(0, "2026-12-08", d) == 15  # atrasada: sem bônus
    assert gm.task_xp(0, None, d, checklist_items=3) == 24
    assert gm.task_xp(0, None, d, checklist_items=20) == 30  # checklist tem teto
    assert gm.task_xp(0, None, d, waited=True) == 20


def test_levels():
    assert gm.level_info(0)["level"] == 1
    assert gm.level_info(99)["level"] == 1
    assert gm.level_info(100)["level"] == 2
    info = gm.level_info(350)
    assert info["level"] == 3 and info["into"] == 50 and info["needed"] == 300


def test_streak_weekend_does_not_break():
    fri = date(2026, 12, 4)
    days = {fri, fri - timedelta(days=1), fri + timedelta(days=3)}  # qui, sex, seg
    assert gm.streak(days, fri + timedelta(days=3)) == 3
    assert gm.streak(days, fri + timedelta(days=3), weekends_count=True) == 1


def test_streak_today_still_open():
    today = date(2026, 12, 9)
    assert gm.streak({today - timedelta(days=1)}, today) == 1  # hoje ainda dá tempo
    assert gm.streak({today - timedelta(days=2)}, today) == 0


def test_earned():
    got = gm.earned({"done_total": 10, "streak": 7, "level": 5})
    assert {"first", "ten", "streak3", "streak7", "level5"} <= got
    assert "fifty" not in got
