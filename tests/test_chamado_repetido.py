"""0.8.16: o mesmo chamado pela lista e por um colega = um cartão só."""

import pytest

from test_chamados import line, sheet
from test_chamados_equipe import area, sync, team_of_two  # noqa: F401
from track.tickets import TicketSync


@pytest.fixture
def cena(tmp_path, area):  # noqa: F811
    """Ana tem o #12 e passa para o Caio pelo Track; `troca()` muda o responsável na lista."""
    sa, ta, ana, sc, tc, caio, said = team_of_two(tmp_path, area)
    sa.db.set_settings({"tickets_name": "Lima, Ana"})
    sync(ta, tc)
    dono = ["Lima, Ana"]
    w = TicketSync(
        sa, reader=lambda f: sheet(line(12, "Base", dono[0]), line(13, "Outro", dono[0]))
    )
    w._refresh(str(area))
    w.round()
    k = TicketSync(sc, notify=tc.notify)
    t = next(t for t in sa.tasks() if t["title"].startswith("#12"))
    sa.update_task(t["id"], {"due_date": "2027-01-08"})

    def passa(como="share"):
        if como == "share":
            ta.share_task(t["id"], [caio], None, True)
        else:
            ta.suggest(caio, {"title": t["title"], "due_date": "2027-01-08"})
        tc.refresh()
        tc.check_mail()
        rid = sc.db.one("SELECT id FROM team_requests WHERE dir = 'in'")["id"]
        tc.answer(rid, "accepted")

    def troca():
        dono[0] = "Reis, Caio"
        w._refresh(str(area))
        k.round()

    said.clear()
    return sc, k, passa, troca, said


def doze(store):
    return [t for t in store.tasks() if t["title"].startswith("#12")]


def ligado(store):
    return store.db.scalar("SELECT task_id FROM tickets WHERE id = 12")


@pytest.mark.parametrize("como", ["share", "sugestao"])
def test_colega_passou_antes_de_a_lista_mudar(cena, como):
    store, k, passa, troca, said = cena
    passa(como)
    troca()
    k.round()
    (t,) = doze(store)
    assert ligado(store) == t["id"] and t["due_date"] == "2027-01-08"
    assert t["notes"].count("🎫") == 1  # a descrição do chamado entra uma vez
    assert len([x for x in store.tasks() if x["title"].startswith("#13")]) == 1  # os outros, normal
    assert not any("repetido" in x for x, _ in said)


def test_lista_mudou_antes_e_junta_sem_perder_nada(cena):
    store, k, passa, troca, said = cena
    troca()
    (a,) = doze(store)
    store.update_task(a["id"], {
        "notes": a["notes"] + "\n\nLiguei para o cliente", "plan_date": "2026-12-23", "status": "doing",
        "checklist": [{"text": "Conferir", "done": True}], "tags": ["bi"],
    })  # fmt: skip
    passa()
    assert len(doze(store)) == 2
    k.round()
    k.round()
    (t,) = doze(store)
    assert t["id"] != a["id"] and ligado(store) == t["id"]
    assert (t["due_date"], t["plan_date"], t["status"]) == ("2027-01-08", "2026-12-23", "doing")
    assert "Liguei para o cliente" in t["notes"] and [i["text"] for i in t["checklist"]] == [
        "Conferir"
    ]
    assert [g["name"] for g in t["tags"]] == ["bi"]
    assert [x["id"] for x in store.removed_tasks()] == [a["id"]]
    assert sum("repetido" in x for x, _ in said) == 1  # avisa uma vez só


def test_restaurado_ou_escrito_a_mao_nao_some(cena):
    store, k, passa, troca, _ = cena
    troca()
    store.create_task({"title": "#12 · anotação minha"})  # não veio de colega
    k.round()
    assert len(doze(store)) == 2
    passa()
    k.round()
    store.restore_task(store.removed_tasks()[0]["id"])  # quis os dois: fica
    k.round()
    assert len(doze(store)) == 3


def test_repetido_que_a_pessoa_ja_tirou(cena):
    store, k, passa, troca, said = cena
    troca()
    azul = ligado(store)
    passa()
    store.remove_task(azul)
    k.round()
    (t,) = doze(store)
    assert ligado(store) == t["id"] and not any("repetido" in x for x, _ in said)


def test_concluido_nao_mexe(cena):
    store, k, passa, troca, _ = cena
    troca()
    azul = ligado(store)
    store.complete_task(azul)
    passa()
    k.round()
    assert ligado(store) == azul and not store.removed_tasks()
