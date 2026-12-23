"""Aconteceu na equipe (momentos + palmas), reações e travessuras novas, revidar e visita (0.7.16)."""

import time
from datetime import datetime, timedelta

import pytest

from track import team as tm
from track.db import Database
from track.store import Store
from track.team import TeamSync


def make(tmp_path, name):
    s = Store(Database(tmp_path / f"{name}.db"))
    return s, TeamSync(s, cache_ttl=0)


def done_task(store, title, minutes_ago=30):
    t = store.create_task({"title": title})
    store.complete_task(t["id"])
    old = (datetime.now() - timedelta(minutes=minutes_ago)).isoformat(timespec="minutes")
    with store.db.tx() as c:
        c.execute("UPDATE tasks SET created_at = ? WHERE id = ?", (old, t["id"]))
    return t


def dupla(tmp_path):
    pasta = str(tmp_path / "eq")
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    avisos = []
    ta.notify = lambda t, b, kind="": avisos.append((t, b))
    te.join(pasta, "Edu")
    ta.join(pasta, "Ana")
    return edu, te, ana, ta, avisos


def test_momentos_vao_no_arquivo_sem_titulos(tmp_path):
    edu, te, ana, ta, _ = dupla(tmp_path)
    for i in range(12):  # 1ª conquista + passa do nível 1 para o 2
        done_task(ana, f"Planilha secreta {i}")
    ana.game_reward()
    ta.publish(force=True)
    raw = next((tmp_path / "eq" / "pessoas").glob(f"{ta.status()['id']}.json")).read_text(
        encoding="utf-8"
    )
    assert "Planilha secreta" not in raw
    ms = te.ranking("week")["moments"]
    kinds = {m["kind"] for m in ms}
    assert "level" in kinds and "ach" in kinds
    lv = next(m for m in ms if m["kind"] == "level")
    assert lv["from"] == ta.status()["id"] and lv["text"] == f"chegou ao nível {lv['n']}"
    # arquivo de colega com lixo não quebra
    assert (
        tm.clean_moments(
            [{"kind": "xx", "id": "1"}, "a", {"kind": "level", "id": "x", "at": "2000-01-01"}]
        )
        == []
    )


def test_aplaudir_tarefa_e_momento(tmp_path):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    eu, ela = te.status()["id"], ta.status()["id"]
    t = done_task(ana, "Fechar o mês")
    ana.game_reward()  # 1ª conquista vira momento
    ta.publish(force=True)
    # aplaudir não depende do pódio nem da posição
    te.send_fun(ela, "cheer", ref=f"t{t['id']}")
    with pytest.raises(ValueError, match="já aplaudiu"):
        te.send_fun(ela, "cheer", ref=f"t{t['id']}")
    with pytest.raises(ValueError, match="o quê"):
        te.send_fun(ela, "cheer")
    te.publish(force=True)
    assert ta.check_fun() == 1
    assert avisos[-1][0] == "👏 Edu aplaudiu você por concluir “Fechar o mês”"
    c = te.person(ela)["cheers"]
    assert c["got"] == {f"t{t['id']}": ["Edu"]} and c["mine"] == [f"t{t['id']}"] and c["can"]
    assert not ta.person(ela)["cheers"]["can"]  # não aplaude a si mesmo

    m = next(
        m
        for m in te.ranking("week")["moments"]
        if m["from"] == ela and m["kind"] == "ach" and "Primeira de muitas" in m["text"]
    )  # antes das 9h vem também "Madrugador"
    te.send_fun(ela, "cheer", ref=f"m{m['id']}")
    te.publish(force=True)
    ta.check_fun()
    assert avisos[-1][0] == "👏 Edu aplaudiu você por ganhar a conquista 🎯 Primeira de muitas"
    assert not any(e["from"] == ela for e in te.ranking("week")["fun"]) and eu


def test_reacoes_novas_travessura_da_epoca_e_revide(tmp_path, monkeypatch):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    eu, ela = te.status()["id"], ta.status()["id"]
    done_task(ana, "a")
    done_task(ana, "b")
    ta.publish(force=True)
    te.publish(force=True)
    for k in ("coffee", "thanks", "strong", "party"):
        te.send_fun(ela, k)
    monkeypatch.setattr(tm.petmod, "seasons", lambda d: set())
    with pytest.raises(ValueError, match="época"):
        te.send_fun(ela, "snowball")
    monkeypatch.setattr(tm.petmod, "seasons", lambda d: {"natal"})
    assert te.ranking("week")["fun_season"] == ["snowball"]
    for k in ("water", "sock", "snowball"):
        te.send_fun(ela, k)
    monkeypatch.setitem(tm.FUN_DAY, "prank", 3)
    with pytest.raises(ValueError, match="já usou"):
        te.send_fun(ela, "dig")
    te.publish(force=True)
    ta.check_fun()
    prank = next(e for e in ta.ranking("week")["fun"] if e["kind"] == "water")

    # Ana está na frente: normalmente não apronta com o Edu, mas revidar pode (fora do limite)
    with pytest.raises(ValueError):
        ta.send_fun(eu, "ball")
    ta.send_fun(eu, "balloon", back=prank["id"])
    with pytest.raises(ValueError, match="já revidou"):
        ta.send_fun(eu, "ball", back=prank["id"])
    with pytest.raises(ValueError, match="revidar"):
        ta.send_fun(eu, "ball", back="naoexiste")
    with pytest.raises(ValueError, match="revidar"):  # reação não se revida
        ta.send_fun(eu, "clap", back=prank["id"])
    ta.publish(force=True)
    avisos_edu = []
    te.notify = lambda t, b, kind="": avisos_edu.append(t)
    te.check_fun()
    assert avisos_edu == ["🎈 O cachorro de Ana revidou e amarrou um balão em você"]


def test_visita_na_casinha(tmp_path):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    ela = ta.status()["id"]
    edu.db.set_settings({"pet_name": "Thor"})
    te.publish(force=True)
    te.send_fun(ela, "visit")
    with pytest.raises(ValueError, match="já está na casinha"):
        te.send_fun(ela, "visit")
    te.publish(force=True)
    ta.check_fun()
    assert avisos[-1] == ("🐾 Thor veio visitar a sua casinha", "Abra a casinha para ver.")
    v = ta.visits()
    assert len(v) == 1 and v[0]["nick"] == "Edu" and v[0]["pet"]["name"] == "Thor"
    assert v[0]["jokes"] is True  # com visita em casa, o cachorro dela conta piada do dono
    assert te.visits() == []
    # passou a hora: vai embora
    mine = edu.db.settings()["team_fun"]
    mine[0]["at"] = (datetime.now() - timedelta(minutes=tm.VISIT_MIN + 1)).isoformat(
        timespec="seconds"
    )
    edu.db.set_settings({"team_fun": mine})
    te.publish(force=True)
    assert ta.visits() == []


def test_visita_de_varios_cachorros(tmp_path):
    """0.8.12: vai mais de um, todos os colegas cabem e ninguém troca de cachorro no meio da visita."""
    edu, te, ana, ta, avisos = dupla(tmp_path)
    ela = ta.status()["id"]
    edu.db.set_settings({"pet_name": "Thor"})
    edu.dog_add()
    edu.pet_update(name="Luna")
    a, b = [d["id"] for d in edu.pet()["dogs"]]
    te.send_fun(ela, "visit", dogs=[a])
    te.publish(force=True)
    ta.check_fun()
    assert avisos[-1][0] == "🐾 Thor veio visitar a sua casinha"
    # o escolhido do Edu agora é a Luna, mas quem está lá continua sendo o Thor
    assert [v["pet"]["name"] for v in ta.visits()] == ["Thor"]
    assert te.person(ela)["cheers"]["there"] == [a]

    te.send_fun(ela, "visit", dogs=[a, b, "99"])  # o Thor já está lá: vai só a Luna
    te.publish(force=True)
    assert [v["pet"]["name"] for v in ta.visits()] == ["Thor", "Luna"]
    # mais colegas chegam: ninguém some e quem já estava fica no mesmo lugar
    old = edu.db.settings()["team_fun"]
    for e in old:  # chegaram um minuto antes
        e["at"] = (datetime.now() - timedelta(minutes=1)).isoformat(timespec="seconds")
    edu.db.set_settings({"team_fun": old})
    te.publish(force=True)
    for i in range(4):
        s, t = make(tmp_path, f"c{i}")
        s.db.set_settings({"pet_name": f"Rex{i}"})
        t.join(str(tmp_path / "eq"), f"Colega{i}")
        t.send_fun(ela, "visit")
        t.publish(force=True)
    got = ta.visits()
    assert [v["pet"]["name"] for v in got][:2] == ["Thor", "Luna"] and len(got) == 6
    assert len({v["key"] for v in got}) == 6


def test_sino_avisa_sem_esperar_a_volta(tmp_path):
    """A visita chega pelo sino, antes de o arquivo da pessoa ser relido, e o aviso sai uma vez só."""
    edu, te, ana, ta, avisos = dupla(tmp_path)
    ela = ta.status()["id"]
    ta.refresh()
    ta.cache_ttl = 999  # daqui em diante a Ana não relê a pasta
    assert ta.check_bell() and avisos == []  # abre o sino
    te._kick = lambda: None  # o arquivo do Edu ainda nem foi gravado
    te.send_fun(ela, "visit")
    fim = time.time() + 5
    while not avisos and time.time() < fim:
        ta.check_bell()
        time.sleep(0.02)
    assert len(avisos) == 1 and "veio visitar" in avisos[0][0]
    assert len(ta.visits()) == 1
    ta.cache_ttl = 0
    te.publish(force=True)
    ta.refresh()
    ta.check_fun()
    assert len(avisos) == 1  # chegou também pelo caminho de sempre: não repete
    # lixo no arquivo não atrapalha
    with open(ta._bell_file(ela), "ab") as f:
        f.write(b'{"from": 3}\nxx\n{"meio')
    assert ta.check_bell() and len(avisos) == 1


def test_visita_de_track_antigo_nao_troca(tmp_path):
    """Versão antiga não diz qual cachorro foi: vale o primeiro que apareceu."""
    edu, te, ana, ta, avisos = dupla(tmp_path)
    ela = ta.status()["id"]
    edu.db.set_settings({"pet_name": "Thor"})
    te.send_fun(ela, "visit")
    mine = edu.db.settings()["team_fun"]
    del mine[0]["dogs"]
    edu.db.set_settings({"team_fun": mine})
    te.publish(force=True)
    assert ta.visits()[0]["pet"]["name"] == "Thor"
    edu.dog_add()
    edu.pet_update(name="Luna")
    te.publish(force=True)
    assert [v["pet"]["name"] for v in ta.visits()] == ["Thor"]


def test_chamar_para_o_parque(tmp_path):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    ela = ta.status()["id"]
    te.send_fun(ela, "call", ref="office")
    te.publish(force=True)
    ta.check_fun()
    assert avisos[-1] == (
        "📣 Edu chamou você para o Escritório",
        "Fica no Ranking, botão Parque.",
    )
    # é só um aviso: não aparece no pódio nem na lista de brincadeiras
    assert all(e["kind"] != "call" for e in ta.ranking("week")["fun"])
    for _ in range(4):
        te.send_fun(ela, "call", ref="qualquer")
    with pytest.raises(ValueError, match="chamadas"):
        te.send_fun(ela, "call")


def test_bola_de_neve_vale_para_qualquer_um_do_podio(tmp_path, monkeypatch):
    edu, te, ana, ta, avisos = dupla(tmp_path)
    eu = te.status()["id"]
    monkeypatch.setattr(tm.petmod, "seasons", lambda d: {"natal"})
    done_task(ana, "a")
    done_task(ana, "b")
    ta.publish(force=True)
    te.publish(force=True)
    with pytest.raises(ValueError, match="pódio"):  # quem não pontuou não está no pódio
        ta.send_fun(eu, "snowball")
    done_task(edu, "c")
    te.publish(force=True)
    ta.send_fun(eu, "bark")  # 0.8.16: quem está na frente apronta também
    assert (
        ta.send_fun(eu, "snowball")["left"]["prank"] == tm.FUN_DAY["prank"] - 2
    )  # gasta uma das travessuras do dia
