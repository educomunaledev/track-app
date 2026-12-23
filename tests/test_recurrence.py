from datetime import date

import pytest

from track import recurrence as rec


def occ(rule, start, frm, to):
    return [
        d.isoformat()
        for d in rec.occurrences(
            rule, date.fromisoformat(start), date.fromisoformat(frm), date.fromisoformat(to)
        )
    ]


def test_daily_interval():
    assert occ({"freq": "daily", "interval": 3}, "2026-12-01", "2026-12-01", "2026-12-10") == [
        "2026-12-01",
        "2026-12-04",
        "2026-12-07",
        "2026-12-10",
    ]


def test_weekdays_skip_weekend():
    got = occ({"freq": "weekdays"}, "2026-12-04", "2026-12-04", "2026-12-08")
    assert got == ["2026-12-04", "2026-12-07", "2026-12-08"]  # sex, seg, ter


def test_weekly_every_two_weeks():
    got = occ(
        {"freq": "weekly", "interval": 2, "weekdays": [0, 4]},
        "2026-12-07",
        "2026-12-07",
        "2026-12-31",
    )
    assert got == ["2026-12-07", "2026-12-11", "2026-12-21", "2026-12-25"]


def test_monthly_day_31_clamps():
    got = occ({"freq": "monthly", "day": 31}, "2027-01-01", "2027-01-01", "2027-04-30")
    assert got == ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]


def test_monthly_adjust_weekend():
    # 2027-01-10 é domingo
    assert occ(
        {"freq": "monthly", "day": 10, "adjust": "before"}, "2027-01-01", "2027-01-01", "2027-01-31"
    ) == ["2027-01-08"]
    assert occ(
        {"freq": "monthly", "day": 10, "adjust": "after"}, "2027-01-01", "2027-01-01", "2027-01-31"
    ) == ["2027-01-11"]


def test_last_business_day():
    got = occ({"freq": "monthly_business", "nth": -1}, "2026-12-01", "2026-12-01", "2027-05-31")
    assert got == [
        "2026-12-31",
        "2027-01-29",
        "2027-02-26",
        "2027-03-31",
        "2027-04-30",
        "2027-05-31",
    ]


def test_fifth_business_day():
    assert occ(
        {"freq": "monthly_business", "nth": 5}, "2027-02-01", "2027-02-01", "2027-02-28"
    ) == ["2027-02-05"]


def test_nth_weekday():
    assert occ(
        {"freq": "monthly_nth", "nth": 1, "weekday": 0}, "2026-12-01", "2026-12-01", "2027-02-28"
    ) == ["2026-12-07", "2027-01-04", "2027-02-01"]
    assert occ(
        {"freq": "monthly_nth", "nth": -1, "weekday": 4}, "2026-12-01", "2026-12-01", "2026-12-31"
    ) == ["2026-12-25"]


def test_yearly_leap():
    assert occ({"freq": "yearly"}, "2028-02-29", "2028-01-01", "2030-12-31") == [
        "2028-02-29",
        "2029-02-28",
        "2030-02-28",
    ]


def test_never_before_start():
    assert occ({"freq": "daily"}, "2026-12-10", "2026-12-01", "2026-12-11") == [
        "2026-12-10",
        "2026-12-11",
    ]


def test_invalid_rules():
    with pytest.raises(rec.RuleError):
        rec.validate({"freq": "weekly", "weekdays": []})
    with pytest.raises(rec.RuleError):
        rec.validate({"freq": "xyz"})
    with pytest.raises(rec.RuleError):
        rec.validate({"freq": "monthly", "day": 40})


def test_describe():
    assert rec.describe({"freq": "monthly_business", "nth": -1}) == "Último dia útil do mês"
    assert rec.describe({"freq": "weekly", "weekdays": [0, 2]}) == "Toda semana: seg, qua"
