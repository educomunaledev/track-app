"""Anotações da equipe (0.8.3, nbshare.py): pasta e caderno compartilhados, quem mexeu, Notificar."""

import pytest

from track import nbshare
from track.db import Database
from track.store import Store
from track.team import TeamSync


def make(tmp_path, name):
    s = Store(Database(tmp_path / f"{name}.db"))
    return s, TeamSync(s, cache_ttl=0)


@pytest.fixture
def dupla(tmp_path):
    pasta = str(tmp_path / "eq")
    edu, te = make(tmp_path, "edu")
    ana, ta = make(tmp_path, "ana")
    avisos = []
    ta.notify = lambda t, b, kind="", **_: avisos.append((t, b))
    te.join(pasta, "Edu")
    ta.join(pasta, "Ana")
    return edu, te, ana, ta, avisos


def volta(*syncs):
    for s in syncs:
        s._round(force=True)


def test_caderno_da_equipe_chega_com_pasta_e_paginas(dupla):
    edu, te, ana, ta, _ = dupla
    f = edu.nb_folder_create("Área")
    b = edu.notebook_book_create("Entregas", folder_id=f["id"])
    p = edu.notebook_create("Dezembro", "<p>calendário</p>", book_id=b["id"])
    edu.notebook_create("Detalhe", "<p>x</p>", parent_id=p["id"])
    edu.notebook_create("Só minha", "<p>segredo</p>")  # caderno pessoal: não vai
    te.nb.share_folder(f["id"])
    volta(te, ta)
    livros = {x["name"]: x for x in ana.notebooks()}
    assert "Entregas" in livros and livros["Entregas"]["shared_id"]
    pasta = ana.db.one("SELECT * FROM nb_folders WHERE id = ?", (livros["Entregas"]["folder_id"],))
    assert pasta["name"] == "Área"
    pags = {x["title"]: x for x in ana.notebook_pages()}
    assert "Só minha" not in pags
    assert pags["Detalhe"]["parent_id"] == pags["Dezembro"]["id"]
    assert pags["Dezembro"]["shared_by"] == "Edu"
    raw = "".join(x.read_text(encoding="utf-8") for x in (te.nb.base()).rglob("*.json"))
    assert "segredo" not in raw


def test_edicao_vai_e_volta_e_quem_mexeu(dupla):
    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    ana.notebook_update(pa["id"], {"content": "<p>a e b</p>"})
    volta(ta, te)
    assert edu.notebook_page(p["id"])["content"] == "<p>a e b</p>"
    info = te.nb.info(p["id"])
    assert info["shared"] and info["by"] == "Ana"
    edu.notebook_update(p["id"], {"title": "Dezembro 2026"})
    volta(te, ta)
    assert ana.notebook_page(pa["id"])["title"] == "Dezembro 2026"


def test_os_dois_mexem_juntos_nada_se_perde(dupla):
    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>base</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    edu.notebook_update(p["id"], {"content": "<p>do Edu</p>"})
    ana.notebook_update(pa["id"], {"content": "<p>da Ana</p>"})
    volta(te, ta, te)
    for s, i in ((ana, pa["id"]), (edu, p["id"])):  # desde a 0.8.21 as duas se juntam
        texto = s.notebook_page(i)["content"]
        assert "do Edu" in texto and "da Ana" in texto
    assert not any("junto com você" in t for t, _ in avisos)


def test_notificar_avisa_uma_vez(dupla):
    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    te.nb.notify(p["id"], msg="Atualizei as entregas")
    volta(te, ta)
    volta(ta)
    meus = [x for x in avisos if "Edu atualizou" in x[0]]
    assert len(meus) == 1 and meus[0][1] == "Atualizei as entregas"


def test_apagar_caderno_some_para_todos(dupla):
    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    bid = next(x["id"] for x in ana.notebooks() if x["name"] == "Entregas")
    ana.notebook_book_remove(bid)
    volta(ta, te)
    assert "Entregas" not in {x["name"] for x in edu.notebooks()}
    assert any(x["title"] == "Dezembro" for x in edu.notebook_pages(removed=True))


def test_lembretes_de_caderno_e_de_pasta_da_equipe(dupla):
    edu, te, ana, ta, _ = dupla
    f = edu.nb_folder_create("Área")
    b = edu.notebook_book_create("Entregas", folder_id=f["id"])
    edu.sticky_create({"text": "Fechar o mês dia 30", "book_id": b["id"]})
    edu.sticky_create({"text": "Reunião de área sexta", "folder_id": f["id"]})
    edu.sticky_create({"text": "Meu lembrete pessoal"})
    te.nb.share_folder(f["id"])
    volta(te, ta)
    st = {s["text"]: s for s in ana.stickies()}
    assert "Meu lembrete pessoal" not in st
    pasta = ana.db.one("SELECT id FROM nb_folders WHERE name = 'Área'")["id"]
    livro = next(x["id"] for x in ana.notebooks() if x["name"] == "Entregas")
    assert (
        st["Reunião de área sexta"]["folder_id"] == pasta
        and st["Reunião de área sexta"]["shared_by"] == "Edu"
    )
    assert st["Fechar o mês dia 30"]["book_id"] == livro
    # a Ana marca como feito e o Edu recebe
    ana.sticky_update(st["Fechar o mês dia 30"]["id"], {"done": True})
    volta(ta, te)
    assert next(s for s in edu.stickies() if s["text"].startswith("Fechar"))["done"] == 1
    # tirar da pasta da equipe = some para os outros
    mine = next(s for s in edu.stickies() if s["text"].startswith("Reunião"))
    edu.sticky_update(mine["id"], {"folder_id": None})
    volta(te, ta)
    assert "Reunião de área sexta" not in {s["text"] for s in ana.stickies()}


def test_lembrete_liga_a_pasta_ou_caderno_um_so(dupla):
    edu, *_ = dupla
    f = edu.nb_folder_create("Área")
    b = edu.notebook_book_create("Entregas")
    s = edu.sticky_create({"text": "x", "book_id": b["id"]})
    s = edu.sticky_update(s["id"], {"folder_id": f["id"]})
    assert s["folder_id"] == f["id"] and s["book_id"] is None
    edu.nb_folder_remove(f["id"])
    assert edu._sticky(s["id"])["folder_id"] is None


def test_compartilhar_caderno_nao_leva_a_pasta(dupla):
    edu, te, ana, ta, _ = dupla
    f = edu.nb_folder_create("Pessoal")
    b = edu.notebook_book_create("Entregas", folder_id=f["id"])
    edu.sticky_create({"text": "Consulta médica", "folder_id": f["id"]})
    te.nb.share_book(b["id"])
    volta(te, ta)
    assert edu._folder(f["id"])["shared_id"] is None
    assert "Consulta médica" not in {s["text"] for s in ana.stickies()}
    assert "Pessoal" not in {x["name"] for x in ana.nb_folders()}
    assert "Entregas" in {x["name"] for x in ana.notebooks()}


def test_caderno_continua_na_minha_pasta(dupla):
    edu, te, ana, ta, _ = dupla
    f = edu.nb_folder_create("Pessoal")
    b = edu.notebook_book_create("Entregas", folder_id=f["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    bid = next(x["id"] for x in ana.notebooks() if x["name"] == "Entregas")
    ana.notebook_book_update(bid, {"name": "Entregas 2026"})
    volta(ta, te, te)
    assert edu._book(b["id"])["name"] == "Entregas 2026"
    assert edu._book(b["id"])["folder_id"] == f["id"]


def test_aviso_ao_receber_pasta_com_o_conteudo(dupla):
    edu, te, ana, ta, avisos = dupla
    f = edu.nb_folder_create("Área")
    b = edu.notebook_book_create("Entregas", folder_id=f["id"])
    edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    edu.sticky_create({"text": "Fechar o mês", "folder_id": f["id"]})
    solto = edu.notebook_book_create("Metas")
    te.nb.share_folder(f["id"])
    te.nb.share_book(solto["id"])
    volta(te, ta)
    titulos = [t for t, _ in avisos]
    assert "📁 Edu compartilhou a pasta “Área”" in titulos
    assert "📓 Edu compartilhou o caderno “Metas”" in titulos
    assert not any("Entregas" in t for t in titulos)  # vem dentro do aviso da pasta, não sozinho
    corpo = next(b for t, b in avisos if "pasta" in t)
    assert "Entregas: 1 página (Dezembro)" in corpo and "1 lembrete" in corpo
    n = len(avisos)
    volta(te, ta)
    assert len(avisos) == n  # uma vez só


def test_caderno_novo_na_pasta_da_equipe_vai_junto_e_da_para_tirar(dupla):
    edu, te, ana, ta, _ = dupla
    f = edu.nb_folder_create("Área")
    te.nb.share_folder(f["id"])
    b = edu.notebook_book_create("Depois", folder_id=f["id"])
    te.nb.follow_folder(b["id"])  # a API chama ao criar ou mover para a pasta
    edu.notebook_create("Pauta", "<p>x</p>", book_id=b["id"])
    volta(te, ta)
    la = next(x for x in ana.notebooks() if x["name"] == "Depois")
    assert la["shared_id"]
    # quem recebeu também põe caderno na pasta e vai para o outro
    nb = ana.notebook_book_create("Da Ana", folder_id=la["folder_id"])
    ta.nb.follow_folder(nb["id"])
    volta(ta, te)
    assert any(x["name"] == "Da Ana" for x in edu.notebooks())
    # tirar um caderno pelo ⋯: sai dos outros, fica comigo na pasta e não volta sozinho
    te.nb.share_book(b["id"], False)
    volta(te, ta, te)
    assert not any(x["name"] == "Depois" for x in ana.notebooks())
    meu = edu._book(b["id"])
    assert meu["folder_id"] == f["id"] and not meu["shared_id"]
    # caderno movido de fora para a pasta também entra
    solto = edu.notebook_book_create("Solto")
    edu.notebook_book_update(solto["id"], {"folder_id": f["id"]})
    te.nb.follow_folder(solto["id"])
    assert edu._book(solto["id"])["shared_id"]


def test_api_caderno_na_pasta(client, tmp_path):
    client.post("/api/team", json={"dir": str(tmp_path / "eq"), "nick": "Edu"}).raise_for_status()
    f = client.post("/api/nb-folders", json={"name": "Área"}).json()
    assert client.post(f"/api/nb-folders/{f['id']}/team", json={"on": True}).status_code == 200
    b = client.post("/api/notebooks", json={"name": "Novo", "folder_id": f["id"]}).json()
    assert b["shared_id"]
    s = client.post("/api/notebooks", json={"name": "Fora"}).json()
    assert not s["shared_id"]
    s = client.patch(f"/api/notebooks/{s['id']}", json={"folder_id": f["id"]}).json()
    assert s["shared_id"]
    s2 = client.post("/api/notebooks", json={"name": "Fora2"}).json()
    assert not client.patch(f"/api/notebooks/{s2['id']}", json={"name": "x"}).json()["shared_id"]


def test_mencao_avisa_so_quem_foi_mencionado(dupla, tmp_path):
    edu, te, ana, ta, avisos = dupla
    bia, tb = make(tmp_path, "bia")
    tb.join(str(tmp_path / "eq"), "Bia")
    avisos_bia = []
    tb.notify = lambda t, b, kind="", **_: avisos_bia.append(t)
    b = edu.notebook_book_create("Projetos")
    p = edu.notebook_create("Painel", "<p>x</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta, tb)
    te.nb.notify(p["id"], [ana.db.settings()["team_id"]], "revisa o gráfico", mention=True)
    volta(te, ta, tb)
    assert any("mencionou você" in t for t, _ in avisos)
    assert not any("mencionou" in t for t in avisos_bia)


def test_recado_chega_sem_esperar_a_volta_dos_cadernos(dupla):
    import time

    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Projetos")
    p = edu.notebook_create("Painel", "<p>x</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    te.nb.notify(p["id"], [], "mudei o painel")
    te._round(force=True)
    ta.nb._last = time.time()  # os cadernos acabaram de rodar: esta volta não roda de novo
    ta._round()
    assert any("atualizou" in t for t, _ in avisos)


def test_pagina_ruim_na_pasta_nao_segura_as_outras(dupla, monkeypatch, tmp_path):
    monkeypatch.setenv("TRACK_HOME", str(tmp_path / "home"))  # errors.record grava aqui
    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p1 = edu.notebook_create("Primeira", "<p>a</p>", book_id=b["id"])
    edu.notebook_create("Segunda", "<p>b</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    te._round(force=True)
    sid = edu.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (p1["id"],))
    ruim = next(te.nb.base().rglob(f"p-{sid}.json"))
    import json

    data = json.loads(ruim.read_text(encoding="utf-8"))
    ruim.write_text(json.dumps({**data, "position": "não é número"}), encoding="utf-8")
    ta._round(force=True)
    titulos = {x["title"] for x in ana.notebook_pages()}
    assert "Segunda" in titulos and "Primeira" not in titulos  # a ruim não travou a outra
    ruim.write_text(json.dumps(data), encoding="utf-8")  # consertou: entra na próxima volta
    ta._round(force=True)
    assert "Primeira" in {x["title"] for x in ana.notebook_pages()}


def _pagina_na_pasta(te, edu, pid):
    sid = edu.db.scalar("SELECT shared_id FROM notebook WHERE id = ?", (pid,))
    return next(te.nb.base().rglob(f"p-{sid}.json"))


def test_mesma_versao_com_conteudo_diferente_fica_igual_a_pasta(dupla):
    import json

    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    f = _pagina_na_pasta(te, edu, p["id"])
    data = json.loads(f.read_text(encoding="utf-8"))
    # a Ana gravou ao mesmo tempo: mesmo número de versão, outro conteúdo (o último a gravar fica na pasta)
    f.write_text(json.dumps({**data, "content": "<p>da Ana</p>"}), encoding="utf-8")
    volta(te, ta)
    assert edu.notebook_page(p["id"])["content"] == "<p>da Ana</p>"
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    assert ana.notebook_page(pa["id"])["content"] == "<p>da Ana</p>"


def test_versao_menor_com_conteudo_novo_tambem_chega(dupla):
    import json

    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    for i in range(3):
        edu.notebook_update(p["id"], {"content": f"<p>v{i}</p>"})
        volta(te, ta)
    f = _pagina_na_pasta(te, edu, p["id"])
    data = json.loads(f.read_text(encoding="utf-8"))
    # Track antigo que não conseguiu ler o arquivo gravou como versão 1
    data.pop("chain")  # versão antiga não manda
    f.write_text(json.dumps({**data, "rev": 1, "content": "<p>reset</p>"}), encoding="utf-8")
    volta(te, ta)
    assert edu.notebook_page(p["id"])["content"] == "<p>reset</p>"


def test_arquivo_em_uso_nao_volta_a_versao_1(dupla, monkeypatch):
    import json

    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    edu.notebook_update(p["id"], {"content": "<p>b</p>"})
    volta(te, ta)
    f = _pagina_na_pasta(te, edu, p["id"])
    rev = json.loads(f.read_text(encoding="utf-8"))["rev"]
    edu.notebook_update(p["id"], {"content": "<p>c</p>"})
    real = te._load
    monkeypatch.setattr(te, "_load", lambda x: None if x == f else real(x))  # em uso na rede
    te._round(force=True)
    assert json.loads(f.read_text(encoding="utf-8"))["rev"] == rev  # não gravou às cegas
    assert te.nb.pending
    monkeypatch.setattr(te, "_load", real)
    volta(te, ta)
    data = json.loads(f.read_text(encoding="utf-8"))
    assert data["rev"] == rev + 1 and data["content"] == "<p>c</p>"
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    assert ana.notebook_page(pa["id"])["content"] == "<p>c</p>"


def test_versoes_diferentes_de_antes_nao_somem(dupla):
    """Antes da 0.8.6 cada Track podia ficar com a sua (mesma versão, outro texto). Na primeira leitura
    vale a da pasta, e a de quem estava diferente vai para Versões, com aviso."""
    import json

    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", "<p>do Edu</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    f = _pagina_na_pasta(te, edu, p["id"])
    data = json.loads(f.read_text(encoding="utf-8"))
    # a Ana estava com outro texto e outro título na mesma versão (o jeito antigo deixava assim)
    with ana.db.tx() as c:
        c.execute(
            "UPDATE notebook SET content = '<p>da Ana, planejamento longo</p>', title = 'Janeiro' WHERE id = ?",
            (pa["id"],),
        )
        linha = dict(c.execute("SELECT * FROM notebook WHERE id = ?", (pa["id"],)).fetchone())
        c.execute(
            "UPDATE notebook SET shared_sum = ? WHERE id = ?",
            (nbshare.page_sig(linha, None), pa["id"]),
        )
    f.write_text(json.dumps({**data, "content": "<p>da pasta</p>"}), encoding="utf-8")
    avisos.clear()
    volta(ta)
    assert ana.notebook_page(pa["id"])["content"] == "<p>da pasta</p>"
    vers = ana.db.all("SELECT content, title FROM nb_versions WHERE page_id = ?", (pa["id"],))
    assert any("da Ana" in v["content"] and v["title"] == "Janeiro" for v in vers)
    assert any("Versões anteriores" in b and "Janeiro" in b for _, b in avisos)
