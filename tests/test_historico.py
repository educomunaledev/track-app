"""Histórico semanal: um Excel por semana fechada + o arquivo com tudo."""

import zipfile
from datetime import date

from track import history, office


def _done(store, title, when):
    t = store.create_task({"title": title})
    store.complete_task(t["id"])
    with store.db.tx() as c:
        c.execute("UPDATE tasks SET completed_at = ? WHERE id = ?", (when, t["id"]))
    return t


def _sheets(path):
    with zipfile.ZipFile(path) as z:
        return z.read("xl/workbook.xml").decode(), "".join(
            z.read(n).decode() for n in z.namelist() if n.startswith("xl/worksheets/")
        )


def test_salva_semanas_fechadas_e_o_arquivo_completo(store, isolated_home):
    _done(store, "Semana passada", "2026-11-30T10:00")  # semana 29/11 a 05/12
    _done(store, "Semana retrasada", "2026-11-22T09:00")  # domingo 22/11
    _done(store, "Esta semana", "2026-12-08T15:00")  # semana em andamento: não tem arquivo
    out = history.run(store, today=date(2026, 12, 10))
    base = isolated_home / "historico"
    assert out["error"] == "" and out["saved"] == 2 and out["dir"] == str(base)
    files = sorted(p.name for p in base.glob("2026/*.xlsx"))
    assert files == ["Semana 2026-11-22 a 2026-11-28.xlsx", "Semana 2026-11-29 a 2026-12-05.xlsx"]
    _, data = _sheets(base / "2026" / files[1])
    assert "Semana passada" in data and "Esta semana" not in data
    book, data = _sheets(base / history.FULL_NAME)
    assert '"Por semana"' in book
    assert all(x in data for x in ("Semana passada", "Semana retrasada", "Esta semana"))
    assert out["last_week"] == office.week_label(date(2026, 11, 29))


def test_so_roda_uma_vez_por_semana_e_pega_as_novas(store, isolated_home):
    _done(store, "A", "2026-11-30T10:00")
    history.run(store, today=date(2026, 12, 10))
    # mesma semana: não refaz nada
    assert "saved" not in history.run(store, today=date(2026, 12, 12))
    _done(store, "B", "2026-12-09T10:00")
    out = history.run(store, today=date(2026, 12, 13))  # domingo: fechou 06/12 a 12/12
    assert out["saved"] == 1
    assert (isolated_home / "historico" / "2026" / "Semana 2026-12-06 a 2026-12-12.xlsx").exists()


def test_desligado_nao_grava_mas_o_botao_grava(store, isolated_home):
    store.db.set_settings({"history_enabled": False})
    _done(store, "A", "2026-11-30T10:00")
    history.run(store, today=date(2026, 12, 10))
    assert not (isolated_home / "historico").exists()
    out = history.run(store, today=date(2026, 12, 10), force=True)
    assert out["saved"] == 1 and out["full"]


def test_removidas_ficam_de_fora(store, isolated_home):
    t = _done(store, "Removida", "2026-11-30T10:00")
    store.remove_task(t["id"])
    _done(store, "Fica", "2026-11-30T11:00")
    history.run(store, today=date(2026, 12, 10))
    _, data = _sheets(isolated_home / "historico" / history.FULL_NAME)
    assert "Fica" in data and "Removida" not in data


def test_pasta_inacessivel_vira_erro_na_tela(store, tmp_path):
    bloqueio = tmp_path / "arquivo"
    bloqueio.write_text("x")
    store.db.set_settings({"history_dir": str(bloqueio / "sub")})
    _done(store, "A", "2026-11-30T10:00")
    out = history.run(store, today=date(2026, 12, 10))
    assert out["error"] and store.db.settings()["history_last_week"] == ""


def test_api_trocar_pasta_salva_tudo_de_novo(client, tmp_path):
    t = client.post("/api/tasks", json={"title": "Feita"}).json()
    client.post(f"/api/tasks/{t['id']}/complete")
    assert client.get("/api/history").json()["enabled"] is True
    nova = tmp_path / "OneDrive" / "Track"
    r = client.post("/api/history", json={"dir": str(nova)})
    assert r.status_code == 200 and r.json()["dir"] == str(nova)
    assert client.post("/api/history", json={"dir": "relativa"}).status_code == 400
    r = client.post("/api/history/run").json()
    assert r["full"] and (nova / history.FULL_NAME).exists()
