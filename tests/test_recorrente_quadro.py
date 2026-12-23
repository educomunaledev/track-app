"""0.7.17: recorrente no Quadro antes do dia, lembrete num caderno e fundo das tabelas no Exportar."""

import zipfile
from datetime import date, timedelta

import pytest

from track import nbexport
from track.store import Invalid, NotFound

T = date.today()


def kinds(store, rid):
    cols = {c["id"]: c["kind"] for c in store.columns()}
    return [
        (cols[t["column_id"]], t["due_date"])
        for t in sorted(store.tasks(), key=lambda x: x["due_date"] or "")
        if t["recurrence_id"] == rid and not t["completed_at"]
    ]


def day(n):
    return (T + timedelta(days=n)).isoformat()


def weekly(store, n, **kw):
    """Semanal que cai daqui a n dias."""
    d = T + timedelta(days=n)
    return store.create_recurrence(
        {
            "title": "Relatório",
            "rule": {"freq": "weekly", "weekdays": [d.weekday()]},
            "start_date": d.isoformat(),
            **kw,
        }
    )


def test_anda_sozinha_do_radar_ao_dia(store):
    r = weekly(store, 5)
    assert r["lead_days"] == 2 and r["next_date"] == day(5)
    assert kinds(store, r["id"]) == [("radar", day(5))]
    t = store.tasks()[0]
    assert t["status"] == "todo"  # no farol, já aparece em "A fazer" (0.8.18)
    store.generate_recurring(T + timedelta(days=2))
    assert kinds(store, r["id"]) == [("radar", day(5))]
    store.generate_recurring(T + timedelta(days=3))
    assert kinds(store, r["id"]) == [("normal", day(5))]  # 2 dias antes
    store.generate_recurring(T + timedelta(days=5))
    assert kinds(store, r["id"]) == [("normal", day(5))]  # a tela mostra em Hoje; não duplica


def test_concluir_traz_a_proxima_e_reabrir_tira(store):
    r = weekly(store, 0)
    assert kinds(store, r["id"]) == [("normal", day(0))]  # uma por vez
    tid = store.tasks()[0]["id"]
    store.complete_task(tid)
    assert kinds(store, r["id"]) == [("radar", day(7))]
    store.reopen_task(tid)
    assert kinds(store, r["id"]) == [("normal", day(0))]
    store.complete_task(tid)
    assert kinds(store, r["id"]) == [("radar", day(7))]


def test_arrastada_fica_onde_a_pessoa_pos(store):
    r = weekly(store, 5)
    tid = store.tasks()[0]["id"]
    normal, radar = store.column_of_kind("normal")["id"], store.column_of_kind("radar")["id"]
    store.move_task(tid, normal)
    store.generate_recurring()
    assert kinds(store, r["id"]) == [("normal", day(5))]
    store.move_task(tid, radar)
    store.generate_recurring(T + timedelta(days=4))
    assert kinds(store, r["id"]) == [("radar", day(5))]


def test_mudar_pausar_remover_e_excluir(store):
    r = weekly(store, 5)
    d = T + timedelta(days=6)
    store.update_recurrence(
        r["id"], {"title": "Novo", "rule": {"freq": "weekly", "weekdays": [d.weekday()]}}
    )
    assert kinds(store, r["id"]) == [("radar", day(6))]
    assert store.tasks()[0]["title"] == "Novo"
    store.update_recurrence(r["id"], {"active": False})
    assert kinds(store, r["id"]) == []
    store.update_recurrence(r["id"], {"active": True})
    assert kinds(store, r["id"]) == [("radar", day(6))]
    # removeu a próxima: não aparece outra no lugar até a data passar
    store.remove_task(store.tasks()[0]["id"])
    store.generate_recurring()
    assert kinds(store, r["id"]) == []
    store.generate_recurring(T + timedelta(days=7))
    assert kinds(store, r["id"]) == [("radar", day(13))]
    # com anotação da pessoa, a tarefa não some quando a regra muda
    tid = store.tasks()[0]["id"]
    with store.db.tx() as c:
        c.execute(
            "UPDATE tasks SET notes = 'x', updated_at = '2999-01-01T00:00' WHERE id = ?", (tid,)
        )
    store.delete_recurrence(r["id"])
    assert [t["id"] for t in store.tasks()] == [tid]


def test_quase_diaria_e_longe_nao_enchem(store):
    tomorrow = day(1)
    for rule in (
        {"freq": "daily"},
        {"freq": "weekly", "weekdays": [0, 1, 2, 3, 4, 5, 6]},
    ):
        r = store.create_recurrence({"title": "D", "rule": rule, "start_date": tomorrow})
        assert r["lead_days"] == 0 and kinds(store, r["id"]) == []
    r = store.create_recurrence(
        {"title": "Anual", "rule": {"freq": "yearly"}, "start_date": day(60)}
    )
    assert kinds(store, r["id"]) == []
    store.generate_recurring(T + timedelta(days=15))
    assert kinds(store, r["id"]) == [("radar", day(60))]


def test_lembrete_no_caderno(store):
    b = store.notebook_book_create("Projeto Alfa")
    s = store.sticky_create({"text": "Cobrar retorno", "book_id": b["id"]})
    assert s["book_id"] == b["id"]
    assert store.search("cobrar")["stickies"][0]["book"] == "Projeto Alfa"
    with pytest.raises(NotFound):
        store.sticky_update(s["id"], {"book_id": 9999})
    assert store.sticky_update(s["id"], {"book_id": None})["book_id"] is None
    store.sticky_update(s["id"], {"book_id": b["id"]})
    store.notebook_book_remove(b["id"])
    assert store.stickies()[0]["book_id"] is None  # volta para o geral, não some


@pytest.mark.parametrize(
    ("fmt", "part", "want"),
    [
        ("docx", "word/document.xml", 'w:fill="FFE08A"'),
        ("xlsx", "xl/styles.xml", 'rgb="FFFFE08A"'),
        ("pptx", "ppt/slides/slide2.xml", 'val="FFE08A"'),
        ("html", None, "background:#FFE08A"),
    ],
)
def test_fundo_da_tabela_vai_no_arquivo(tmp_path, fmt, part, want):
    rows = [
        [{"text": "Mês", "head": True, "bg": "#ffe08a"}, {"text": "Valor", "head": True}],
        [{"text": "Jan"}, {"text": "10", "bg": "#ffe08a"}],
    ]
    page = {"title": "T", "blocks": [{"t": "table", "rows": rows}]}
    out = nbexport.export({"format": fmt, "pages": [page]}, tmp_path)
    if part:
        with zipfile.ZipFile(out) as z:
            text = z.read(part).decode()
            if fmt == "xlsx":
                sheet = z.read("xl/worksheets/sheet1.xml").decode()
                assert 's="5"' in sheet and 's="4"' in sheet and 's="1"' in sheet
    else:
        text = out.read_text("utf-8")
    assert want in text
    assert issubclass(nbexport.ExportError, Invalid)


def radar_task(store, **kw):
    return store.create_task(
        {"title": "Relatório", "column_id": store.column_of_kind("radar")["id"], **kw}
    )


def test_repetir_usa_o_proprio_cartao_do_radar(store):
    """O cartão já estava no Radar: ele mesmo ganha a data e anda sozinho (antes ficava parado lá)."""
    t = radar_task(store, notes="minhas notas")
    r = weekly(store, 5, lead_days=1, task_id=t["id"])
    assert [x["id"] for x in store.tasks()] == [t["id"]]  # não nasce outro cartão
    assert kinds(store, r["id"]) == [("radar", day(5))]
    store.generate_recurring(T + timedelta(days=3))
    assert kinds(store, r["id"]) == [("radar", day(5))]
    store.generate_recurring(T + timedelta(days=4))
    assert kinds(store, r["id"]) == [("normal", day(5))]
    assert store.task(t["id"])["notes"] == "minhas notas"
    store.complete_task(t["id"])
    # feita antes da semana dela: conta para esta, e a do dia certo continua aberta
    next_week = 5 > 5 - T.weekday() if T.weekday() < 6 else False
    assert kinds(store, r["id"]) == [("radar", day(5 if next_week else 12))]


def test_repetir_no_proprio_dia_e_mudar_a_regra(store):
    t = radar_task(store)
    r = weekly(store, 0, lead_days=1, task_id=t["id"])
    assert kinds(store, r["id"]) == [("normal", day(0))]
    t2 = radar_task(store, title="Outra")
    r2 = weekly(store, 5, task_id=t2["id"])
    d = T + timedelta(days=6)
    store.update_recurrence(r2["id"], {"rule": {"freq": "weekly", "weekdays": [d.weekday()]}})
    assert kinds(store, r2["id"]) == [("radar", day(6))]  # o cartão é o mesmo, com a data nova
    assert store.task(t2["id"])["due_date"] == day(6)


def test_cartao_solto_do_repetir_antigo_volta_a_andar(store):
    t = radar_task(store)
    store.db.set_settings({"rec_linked": True})
    r = weekly(store, 5)  # jeito antigo: nasceu uma cópia e o cartão ficou solto
    assert len(store.tasks()) == 2
    store.db.set_settings({"rec_linked": False})
    store.generate_recurring()
    assert [x["id"] for x in store.tasks()] == [t["id"]]
    assert kinds(store, r["id"]) == [("radar", day(5))]


def test_rotina_do_dia_tenta_de_novo_se_falhar(store, monkeypatch):
    from track.reminders import Scheduler

    s = Scheduler(store)
    calls = []
    real = store.generate_recurring

    def fail(today):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("banco ocupado")
        return real(today)

    monkeypatch.setattr(store, "generate_recurring", fail)
    for _ in range(3):
        s.tick()
    assert len(calls) == 2


def test_semanal_feita_antes_vale_so_para_esta_semana(store):
    r = weekly(store, 7)  # esta semana não tem a dela
    tid = store.tasks()[0]["id"]
    store.complete_task(tid)
    done = store.task(tid)
    assert done["due_date"] == day(0)  # conta para esta semana
    assert kinds(store, r["id"]) == [("radar", day(7))]  # a da semana que vem continua aberta
    cal = store.calendar(day(7), day(7))
    assert [bool(t["completed_at"]) for t in cal["tasks"]] == [False] and not cal["projected"]
    store.generate_recurring()
    assert len(kinds(store, r["id"])) == 1
    store.reopen_task(tid)  # desfez: volta para o dia dela, sem cópia
    assert [d for _, d in kinds(store, r["id"])] == [day(7)]
    store.complete_task(tid)
    assert [d for _, d in kinds(store, r["id"])] == [day(7)]


def test_semanal_adiantada_quando_esta_semana_ja_tem_a_dela(store):
    r = weekly(store, 0)
    first = store.tasks()[0]["id"]
    store.complete_task(first)
    nxt = next(t for t in store.tasks() if not t["completed_at"])
    store.complete_task(nxt["id"])  # adiantou a da semana que vem de propósito
    assert store.task(nxt["id"])["due_date"] == day(7)
    assert kinds(store, r["id"]) == [("radar", day(14))]


def test_concluida_antes_desta_versao_se_acerta(store):
    r = weekly(store, 7)
    tid = store.tasks()[0]["id"]
    keep = store._rec_this_week
    store._rec_this_week = lambda _t: None  # como era até a 0.8.14
    store.complete_task(tid)
    assert kinds(store, r["id"]) == [("radar", day(14))]
    store._rec_this_week = keep
    store.generate_recurring()
    assert kinds(store, r["id"]) == [("radar", day(7))]
    assert store.task(tid)["due_date"] == day(0)
