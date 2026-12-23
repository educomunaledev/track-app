import sqlite3
from datetime import date

from track import db as dbmod


def test_old_board_becomes_three_columns(tmp_path):
    """Banco da 0.2.x (5 colunas + uma criada pela pessoa) abre na 0.3.0 com 3 colunas."""
    f = tmp_path / "old.db"
    conn = sqlite3.connect(f)
    conn.executescript(dbmod.MIGRATIONS[0] + "; PRAGMA user_version = 1;")
    cols = [("Hoje", "today"), ("A fazer", "normal"), ("Aguardando", "waiting"),
            ("Radar", "radar"), ("Feito", "done"), ("Projetos", "normal")]  # fmt: skip
    for pos, (name, kind) in enumerate(cols):
        conn.execute(
            "INSERT INTO columns (id, name, color, icon, position, kind) VALUES (?,?,?,?,?,?)",
            (pos + 1, name, "#fff", "", pos, kind),
        )
    stamp = "2026-12-01T10:00"
    tasks = [("hoje sem data", 1), ("a fazer", 2), ("esperando", 3), ("ideia", 4),
             ("feita", 5), ("projeto", 6)]  # fmt: skip
    for i, (title, cid) in enumerate(tasks):
        conn.execute(
            "INSERT INTO tasks (title, column_id, position, created_at, updated_at, completed_at) "
            "VALUES (?,?,?,?,?,?)",
            (title, cid, i, stamp, stamp, stamp if cid == 5 else None),
        )
    conn.execute(
        "INSERT INTO recurrences (title, rule, start_date, column_id, created_at) "
        "VALUES ('rec', '{\"freq\": \"daily\"}', '2026-12-01', 3, ?)",
        (stamp,),
    )
    conn.commit()
    conn.close()

    db = dbmod.Database(f)
    cols = db.all("SELECT * FROM columns ORDER BY position")
    assert [(c["name"], c["kind"]) for c in cols] == [
        ("Pendente", "normal"),
        ("Radar", "radar"),
        ("Concluído", "done"),
    ]
    by = {t["title"]: t for t in db.all("SELECT * FROM tasks")}
    pend = cols[0]["id"]
    order = [
        t["title"]
        for t in db.all("SELECT title FROM tasks WHERE column_id = ? ORDER BY position", (pend,))
    ]
    assert order == ["hoje sem data", "a fazer", "esperando", "projeto"]
    assert by["hoje sem data"]["plan_date"] == date.today().isoformat()
    assert by["esperando"]["waiting_since"]
    assert by["ideia"]["column_id"] == cols[1]["id"]
    assert by["feita"]["column_id"] == cols[2]["id"]
    assert by["a fazer"]["agenda"] == "me" and by["a fazer"]["size"] == "auto"
    assert db.one("SELECT column_id FROM recurrences")["column_id"] == pend
    db.close()
