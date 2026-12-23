from datetime import date

from track import holidays as hol


def test_pascoa_e_moveis():
    assert hol.easter(2024) == date(2024, 3, 31)
    assert hol.easter(2025) == date(2025, 4, 20)
    assert hol.easter(2026) == date(2026, 4, 5)
    d = {x["name"]: x["date"] for x in hol.holidays(2026)}
    assert d["Sexta-feira Santa"] == "2026-04-03"
    assert d["Corpus Christi"] == "2026-06-04"
    assert d["Dia das Mães"] == "2026-05-10"
    assert d["Dia dos Pais"] == "2026-08-09"
    carnaval = [x["date"] for x in hol.holidays(2026) if x["name"] == "Carnaval"]
    assert carnaval == ["2026-02-16", "2026-02-17"]


def test_consciencia_negra_so_desde_2024():
    assert any(x["date"] == "2024-11-20" for x in hol.holidays(2024))
    assert not any(x["date"] == "2023-11-20" for x in hol.holidays(2023))


def test_dias_uteis():
    # dez/2026: 23 dias de semana, menos o Natal (sexta) = 22
    m = hol.month_summary(2026, 12, today=date(2026, 12, 9))
    # 23 dias de seg-sex, menos Natal (25) e as folgas 24 e 31 = 20
    assert m["business"] == 20 and m["without_optional"] == 20
    assert m["remaining"] == 14  # 9 a 31, sem fins de semana, sem o Natal e sem as folgas 24 e 31
    # fev/2026: 20 dias de semana; Carnaval e Cinzas são facultativos
    f = hol.month_summary(2026, 2, today=date(2026, 12, 9))
    assert f["business"] == 20 and f["without_optional"] == 17 and f["remaining"] is None
    # abr/2026: 22 dias de semana, menos Sexta Santa (3) e Tiradentes (21, terça) = 20
    assert hol.month_summary(2026, 4)["business"] == 20


def test_between_cruza_o_ano():
    xs = hol.between(date(2026, 12, 28), date(2027, 1, 3))
    assert [x["date"] for x in xs] == ["2026-12-31", "2027-01-01"]


def test_api_calendario_com_feriados(client):
    r = client.get("/api/calendar?start=2026-11-30&end=2027-01-03&month=2026-12")
    assert r.status_code == 200
    j = r.json()
    assert any(x["name"] == "Natal" for x in j["holidays"])
    assert j["month"]["business"] == 20
    assert all(x["date"].startswith("2026-12") for x in j["month"]["holidays"])
    assert (
        client.get("/api/calendar?start=2026-12-01&end=2026-12-31&month=xx").json().get("month")
        is None
    )
