"""Duas pessoas na mesma página da equipe (0.8.21): as mudanças se juntam, nada some e ninguém recebe
aviso da própria alteração."""

import random
import re

import pytest

from test_cadernos_equipe import dupla, make, volta  # noqa: F401  (dupla = fixture)
from track import nbmerge, team
from track.nbmerge import merge3


def cal(**dias):
    """Calendário do mês como o editor grava: um quadradinho por dia."""
    tds = [
        f'<td data-date="2026-12-{d:02d}"><div class="nb-dn"><b>{d}</b></div>{dias.get(f"d{d}", "<div><br></div>")}</td>'
        for d in range(1, 15)
    ]
    rows = "".join(f"<tr>{''.join(tds[i : i + 7])}</tr>" for i in range(0, 14, 7))
    return f'<h2>Dezembro</h2><table class="nb-cal" data-month="2026-12"><tbody>{rows}</tbody></table><p>fim</p>'


@pytest.fixture
def pagina(dupla):  # noqa: F811
    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Dezembro", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Dezembro")
    meus = []
    te.notify = lambda t, b, kind="", **_: meus.append(t)
    return edu, te, p["id"], ana, ta, pa["id"], meus, avisos


def texto(store, pid):
    return store.notebook_page(pid)["content"]


# ------------------------------------------------------------------ a conta de juntar
def test_junta_dias_diferentes_e_linhas_do_mesmo_dia():
    a, b = cal(d3="<div>Relatório</div>"), cal(d9="<div>Folga</div>")
    assert merge3(cal(), a, b) == cal(d3="<div>Relatório</div>", d9="<div>Folga</div>")
    r = merge3(cal(), cal(d3="<div>Relatório</div>"), cal(d3="<div>Folga</div>"))
    assert "Relatório" in r and "Folga" in r and r.count("<td") == 14


def test_marca_de_enviada_nao_duplica_a_linha():
    base = cal(d3="<div>Relatório</div><div>Folga</div>")
    a = cal(d3='<div class="nb-sent" data-task="7">Relatório</div><div>Folga</div>')
    b = cal(d3="<div>Relatório</div><div>Folga da Ana</div>")
    r = merge3(base, a, b)
    assert r == cal(d3='<div class="nb-sent" data-task="7">Relatório</div><div>Folga da Ana</div>')


def test_apagar_vale_se_o_outro_nao_mexeu_e_editar_ganha_de_apagar():
    base = cal(d3="<div>Relatório</div><div>Folga</div>")
    assert merge3(base, cal(d3="<div>Folga</div>"), base) == cal(d3="<div>Folga</div>")
    r = merge3(
        base, cal(d3="<div>Folga</div>"), cal(d3="<div>Relatório final</div><div>Folga</div>")
    )
    assert "Relatório final" in r and r.count("Folga") == 1


def test_html_torto_nao_e_juntado():
    assert merge3("<p>a</p>", "<p>a<b>", "<p>b</p>") is None


def test_juntar_sorteado_nunca_perde_linha_nova():
    rnd = random.Random(7)
    for n in range(400):
        base = {f"d{d}": f"<div>base {d}</div>" for d in rnd.sample(range(1, 15), 5)}
        lados = []
        for quem in "ab":
            x = dict(base)
            for k in range(rnd.randint(1, 5)):
                d = f"d{rnd.randint(1, 14)}"
                nova = f"<div>{quem} linha {n} {k}</div>"
                x[d] = (
                    nova + x.get(d, "")
                    if rnd.random() < 0.3
                    else x.get(d, "").replace("<br>", "") + nova
                )
            lados.append(cal(**x))
        r = merge3(cal(**base), *lados)
        assert r is not None and nbmerge.parse(r) is not None
        for lado in lados:
            for linha in re.findall(r"[ab] linha \d+ \d+", lado):
                assert r.count(f">{linha}<") == 1, (linha, n)
        assert r.count("<td") == 14 and all(
            r.count(f"base {d[1:]}<") == cal(**base).count(f"base {d[1:]}<") for d in base
        )
        assert merge3(cal(**base), lados[0], cal(**base)) == lados[0]
        assert merge3(cal(**base), cal(**base), lados[1]) == lados[1]


# ------------------------------------------------------------------ na pasta da equipe
def test_os_dois_escrevem_no_calendario_e_fica_tudo(pagina):
    edu, te, p, ana, ta, pa, meus, avisos = pagina
    avisos.clear()
    edu.notebook_update(p, {"content": cal(d3="<div>Relatório</div>")})
    ana.notebook_update(pa, {"content": cal(d9="<div>Folga</div>")})
    volta(te, ta, te, ta)
    assert texto(edu, p) == texto(ana, pa) == cal(d3="<div>Relatório</div>", d9="<div>Folga</div>")
    assert not meus and not avisos  # nada se perdeu: não precisa avisar


def test_gravacao_que_nao_foi_confirmada_nao_volta_nem_avisa(pagina, monkeypatch):
    """A rede gravou o arquivo, mas respondeu erro: antes, a minha versão velha voltava por cima."""
    edu, te, p, ana, ta, pa, meus, _ = pagina
    de_verdade = team._write_atomic
    falhas = []

    def cai_depois_de_gravar(path, data):
        de_verdade(path, data)
        if path.name.startswith("p-") and not falhas:
            falhas.append(1)
            raise OSError("a rede caiu")

    monkeypatch.setattr(team, "_write_atomic", cai_depois_de_gravar)
    edu.notebook_update(p, {"content": cal(d3="<div>Rela</div>")})
    volta(te)
    assert falhas
    edu.notebook_update(p, {"content": cal(d3="<div>Relatório</div>", d4="<div>Mais</div>")})
    volta(te, ta)
    certo = cal(d3="<div>Relatório</div>", d4="<div>Mais</div>")
    assert texto(edu, p) == certo and texto(ana, pa) == certo
    assert not meus


def test_rede_que_devolve_arquivo_antigo_nao_desfaz(pagina):
    edu, te, p, ana, ta, pa, meus, _ = pagina
    arq = next(te.nb.base().rglob("p-*.json"))
    antigo = arq.read_bytes()
    edu.notebook_update(p, {"content": cal(d3="<div>Relatório</div>")})
    volta(te)
    novo = arq.read_bytes()
    arq.write_bytes(antigo)  # leitura atrasada
    te.nb._seen.clear()
    volta(te)
    assert "Relatório" in texto(edu, p) and not meus
    arq.write_bytes(novo)
    te.nb._seen.clear()
    volta(te, ta)
    assert "Relatório" in texto(ana, pa) and "Relatório" in texto(edu, p) and not meus


def test_um_gravou_por_cima_do_outro_no_mesmo_instante(pagina):
    """Os dois leram a mesma versão e gravaram juntos: o segundo arquivo não tem a mudança do primeiro."""
    edu, te, p, ana, ta, pa, meus, avisos = pagina
    arq = next(te.nb.base().rglob("p-*.json"))
    antes = arq.read_bytes()
    edu.notebook_update(p, {"content": cal(d3="<div>Relatório</div>")})
    volta(te)
    arq.write_bytes(antes)  # a Ana ainda via a de antes quando gravou
    ana.notebook_update(pa, {"content": cal(d9="<div>Folga</div>")})
    ta.nb.push(ta.nb.base(), ana.db.settings())
    te.nb._seen.clear()
    volta(te, ta, te, ta)
    for t in (texto(edu, p), texto(ana, pa)):
        assert "Relatório" in t and "Folga" in t
    assert not meus


def test_escreveu_enquanto_a_pasta_era_lida(pagina, monkeypatch):
    """A página era lida do banco antes da rede: o que eu escrevia nesse meio-tempo sumia."""
    edu, te, p, ana, ta, pa, meus, _ = pagina
    ana.notebook_update(pa, {"content": cal(d9="<div>Folga</div>")})
    volta(ta)
    ler = te._load

    def devagar(f):
        r = ler(f)
        if f.name.startswith("p-"):
            edu.notebook_update(p, {"content": cal(d3="<div>Relatório</div>")})
        return r

    monkeypatch.setattr(te, "_load", devagar)
    te.nb.pull(te.nb.base(), edu.db.settings())
    monkeypatch.undo()
    volta(te, ta)
    assert "Relatório" in texto(ana, pa) and "Folga" in texto(edu, p)
    assert "Relatório" in texto(edu, p)


def test_titulo_de_um_e_texto_do_outro(pagina):
    edu, te, p, ana, ta, pa, *_ = pagina
    edu.notebook_update(p, {"title": "Dezembro 2026"})
    ana.notebook_update(pa, {"content": cal(d9="<div>Folga</div>")})
    volta(te, ta, te, ta)
    for s, i in ((edu, p), (ana, pa)):
        pg = s.notebook_page(i)
        assert pg["title"] == "Dezembro 2026" and "Folga" in pg["content"]


# ------------------------------------------------------------------ o editor aberto
def test_editor_aberto_nao_apaga_o_que_chegou(client):
    pg = client.post("/api/notebook", json={"title": "Mês", "content": cal()}).json()
    url = f"/api/notebook/{pg['id']}"
    aberto = client.get(url).json()
    client.patch(url, json={"content": cal(d9="<div>Folga</div>")})  # chegou da pasta
    meu = cal(d3="<div>Relatório</div>")
    r = client.patch(url, json={"content": meu, "was": aberto["csig"]}).json()
    assert r.get("stale") and "Relatório" not in client.get(url).json()["content"]
    r = client.patch(url, json={"content": meu, "was": aberto["csig"], "base": cal()}).json()
    assert (
        r["merged"] and r["content"] == cal(d3="<div>Relatório</div>", d9="<div>Folga</div>") != meu
    )
    r2 = client.patch(url, json={"content": cal(), "was": r["csig"]}).json()
    assert not r2.get("stale") and not r2.get("merged") and r2["csig"] == aberto["csig"]


# ------------------------------------------------------------------ só com algumas pessoas
@pytest.fixture
def trio(dupla, tmp_path):  # noqa: F811
    edu, te, ana, ta, avisos = dupla
    rafa, tr = make(tmp_path, "rafa")
    tr.join(str(tmp_path / "eq"), "Rafa")
    volta(te, ta, tr)
    ids = {x["nick"]: x["id"] for x in te.members()}
    return edu, te, ana, ta, rafa, tr, ids, avisos


def titulos(store):
    return {x["title"] for x in store.notebook_pages()}


def test_caderno_so_com_uma_pessoa(trio):
    edu, te, ana, ta, rafa, tr, ids, avisos = trio
    b = edu.notebook_book_create("Projeto")
    p = edu.notebook_create("Plano", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"], to=[ids["Ana"]])
    volta(te, ta, tr)
    assert "Plano" in titulos(ana) and "Plano" not in titulos(rafa)
    assert any("Projeto" in t for t, _ in avisos)
    assert not list(te.nb.base().glob("g-*"))  # versões antigas não enxergam
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Plano")
    ana.notebook_update(pa["id"], {"content": "<p>a</p><p>da Ana</p>"})
    volta(ta, te)
    assert "da Ana" in texto(edu, p["id"])
    assert te.nb.info(p["id"])["with"] == ["Ana"] and ta.nb.info(pa["id"])["with"] == ["Edu"]
    with pytest.raises(ValueError):  # só quem compartilhou escolhe
        ta.nb.share_book(pa["book_id"], to=[ids["Rafa"]])
    te.nb.share_book(b["id"], to=[ids["Ana"], ids["Rafa"]])
    volta(te, ta, tr)
    assert "Plano" in titulos(rafa) and "Plano" in titulos(ana)
    te.nb.share_book(b["id"], to=[ids["Rafa"]])  # tirou a Ana: sai de lá, continua aqui e no Rafa
    volta(te, ta, tr, te, ta, tr)
    assert "Plano" not in titulos(ana) and "Plano" in titulos(rafa) and "Plano" in titulos(edu)


def test_quem_recebeu_remove_so_para_si(trio):
    edu, te, ana, ta, rafa, tr, ids, _ = trio
    b = edu.notebook_book_create("Projeto")
    edu.notebook_create("Plano", "<p>a</p>", book_id=b["id"])
    solta = edu.notebook_create("Solta", "<p>s</p>", book_id=edu.notebook_book_create("Meu")["id"])
    te.nb.share_book(b["id"], to=[ids["Ana"], ids["Rafa"]])
    te.nb.share_page(solta["id"], to=[ids["Ana"], ids["Rafa"]])
    volta(te, ta, tr)
    ana.notebook_book_remove(next(x for x in ana.notebooks() if x["name"] == "Projeto")["id"])
    ana.notebook_remove(next(x for x in ana.notebook_pages() if x["title"] == "Solta")["id"])
    volta(ta, te, tr, ta, te, tr)
    assert not {"Plano", "Solta"} & titulos(ana)
    assert {"Plano", "Solta"} <= titulos(edu) and {"Plano", "Solta"} <= titulos(rafa)


def test_pagina_sozinha_vai_e_volta_sem_o_resto_do_caderno(trio):
    edu, te, ana, ta, rafa, tr, ids, avisos = trio
    b = edu.notebook_book_create("Meu")
    p = edu.notebook_create("Mês", cal(), book_id=b["id"])
    edu.notebook_create("Segredo", "<p>x</p>", book_id=b["id"])
    edu.notebook_create("Sub", "<p>x</p>", parent_id=p["id"])
    te.nb.share_page(p["id"], to=[ids["Ana"]])
    volta(te, ta, tr)
    assert "Mês" in titulos(ana) and not {"Segredo", "Sub"} & titulos(ana)
    assert "Mês" not in titulos(rafa)
    assert sum("compartilhou uma página" in t for t, _ in avisos) == 1
    pa = next(x for x in ana.notebook_pages() if x["title"] == "Mês")
    outro = ana.notebook_book_create("Da Ana")
    ana.notebook_update(pa["id"], {"book_id": outro["id"], "position": 9})  # guarda onde quiser
    ana.notebook_update(pa["id"], {"content": cal(d9="<div>Folga</div>")})
    edu.notebook_update(p["id"], {"content": cal(d3="<div>Relatório</div>")})
    volta(ta, te, ta, te)
    assert texto(ana, pa["id"]) == texto(edu, p["id"])
    assert "Folga" in texto(edu, p["id"]) and "Relatório" in texto(edu, p["id"])
    assert ana.notebook_page(pa["id"])["book_id"] == outro["id"]
    assert ana.notebook_page(pa["id"])["position"] == 9
    te.nb.share_page(p["id"], on=False)
    volta(te, ta, te, ta)
    assert "Mês" not in titulos(ana) and "Mês" in titulos(edu)


def test_de_todos_para_uma_pessoa_e_de_volta(trio):
    edu, te, ana, ta, rafa, tr, ids, _ = trio
    b = edu.notebook_book_create("Projeto")
    edu.notebook_create("Plano", "<p>a</p>", book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta, tr)
    assert "Plano" in titulos(rafa)
    te.nb.share_book(b["id"], to=[ids["Ana"]])
    volta(te, ta, tr, te, ta, tr)
    assert "Plano" in titulos(ana) and "Plano" not in titulos(rafa) and "Plano" in titulos(edu)
    te.nb.share_book(b["id"])
    volta(te, ta, tr, te, ta, tr)
    assert all("Plano" in titulos(s) for s in (edu, ana, rafa))
    assert len([x for x in ana.notebook_pages() if x["title"] == "Plano"]) == 1


def test_aviso_da_pagina_so_para_quem_participa(trio):
    edu, te, ana, ta, rafa, tr, ids, avisos = trio
    p = edu.notebook_create("Mês", cal(), book_id=edu.notebook_book_create("Meu")["id"])
    te.nb.share_page(p["id"], to=[ids["Ana"]])
    nota = te.nb.notify(p["id"], msg="mudei")["note"]
    assert ids["Rafa"] not in nota["to"] and ids["Ana"] in nota["to"]
    with pytest.raises(ValueError):
        te.nb.notify(p["id"], to=[ids["Rafa"]])


def test_subpagina_que_chega_antes_da_de_cima(dupla):  # noqa: F811
    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Cima", "<p>a</p>", book_id=b["id"])
    f = edu.notebook_create("Baixo", "<p>b</p>", parent_id=p["id"])
    te.nb.share_book(b["id"])
    volta(te)
    arq = next(te.nb.base().rglob(f"p-{edu.notebook_page(p['id'])['shared_id']}.json"))
    corpo = arq.read_bytes()
    arq.unlink()
    volta(ta)
    baixo = next(x for x in ana.notebook_pages() if x["title"] == "Baixo")
    ana.notebook_update(baixo["id"], {"content": "<p>b2</p>"})
    volta(ta)
    arq.write_bytes(corpo)
    volta(ta, te)
    cima = next(x for x in ana.notebook_pages() if x["title"] == "Cima")
    assert ana.notebook_page(baixo["id"])["parent_id"] == cima["id"]
    assert edu.notebook_page(f["id"])["parent_id"] == p["id"]


@pytest.mark.parametrize("semente", range(6))
def test_tres_escrevendo_com_a_rede_falhando(trio, monkeypatch, semente):
    """Cada linha escrita por qualquer um dos três chega em todos, uma vez só."""
    edu, te, ana, ta, rafa, tr, ids, avisos = trio
    rnd = random.Random(semente)
    b = edu.notebook_book_create("Entregas")
    edu.notebook_create("Mês", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta, tr)
    gente = [(s, t, next(x["id"] for x in s.notebook_pages() if x["title"] == "Mês"))
             for s, t in ((edu, te), (ana, ta), (rafa, tr))]  # fmt: skip
    avisos.clear()
    de_verdade, ler = team._write_atomic, team.TeamSync._load
    ruim = [True]

    def grava(path, data):
        if ruim[0] and path.name.startswith("p-") and rnd.random() < 0.3:
            if rnd.random() < 0.5:
                de_verdade(path, data)
            raise OSError("a rede caiu")
        de_verdade(path, data)

    monkeypatch.setattr(team, "_write_atomic", grava)
    monkeypatch.setattr(
        team.TeamSync,
        "_load",
        staticmethod(lambda f: None if ruim[0] and rnd.random() < 0.15 else ler(f)),
    )
    linhas = []
    for n in range(40):
        s, t, pid = rnd.choice(gente)
        linha, dia = f"linha {n} de {gente.index((s, t, pid))}", rnd.randint(1, 14)
        linhas.append(linha)
        marca = f"<b>{dia}</b></div>"
        s.notebook_update(
            pid, {"content": texto(s, pid).replace(marca, f"{marca}<div>{linha}</div>")}
        )
        for _, quem, _ in rnd.sample(gente, rnd.randint(0, 3)):
            volta(quem)
    ruim[0] = False
    for _ in range(4):
        volta(te, ta, tr)
    finais = {texto(s, pid) for s, _, pid in gente}
    assert len(finais) == 1
    final = finais.pop()
    assert [x for x in linhas if final.count(f">{x}<") != 1] == []
    assert not avisos


# ------------------------------------------------------------ escrever juntos, ao vivo
class Tela:
    """O que o editor faz: guarda o texto que abriu, grava com `was`/`base` e troca pelo que chegou."""

    def __init__(self, store, sync, titulo):
        self.s, self.t = store, sync
        self.pid = next(x["id"] for x in store.notebook_pages() if x["title"] == titulo)
        self.abrir()

    def abrir(self):
        p = self.s.notebook_page(self.pid)
        self.html = self.base = p["content"]
        self.csig = p["csig"]
        self.t.nb.watch(self.pid)

    def gravar(self):
        corpo = {"content": self.html, "was": self.csig}
        r = self.s.notebook_update(self.pid, corpo)
        if r.get("stale"):
            r = self.s.notebook_update(self.pid, {**corpo, "base": self.base})
        self.html = self.base = r["content"]
        self.csig = r["csig"]
        self.t.nb.typed(self.pid)

    def olhar(self):  # sem nada por gravar, troca pelo que chegou
        self.t.nb.watch(self.pid)
        if self.html == self.base:
            self.abrir()


@pytest.mark.parametrize("semente", range(8))
def test_tres_digitando_ao_vivo(trio, monkeypatch, semente):
    """Letra por letra, com gravação no meio da palavra, leitura atrasada e rede falhando."""
    edu, te, ana, ta, rafa, tr, ids, avisos = trio
    rnd = random.Random(semente)
    b = edu.notebook_book_create("Entregas")
    edu.notebook_create("Mês", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta, tr)
    telas = [Tela(s, t, "Mês") for s, t in ((edu, te), (ana, ta), (rafa, tr))]
    avisos.clear()
    ruim, de_verdade = [True], team._write_atomic

    def grava(path, data):
        if ruim[0] and path.name.startswith("p-") and rnd.random() < 0.15:
            if rnd.random() < 0.5:
                de_verdade(path, data)
            raise OSError("a rede caiu")
        de_verdade(path, data)

    monkeypatch.setattr(team, "_write_atomic", grava)
    todas, atual = [], {}
    for n in range(260):
        i = rnd.randrange(3)
        x = telas[i]
        if i not in atual:  # linha nova num dia qualquer
            linha, dia = f"p{i}n{n}" + "abcdefgh"[: rnd.randint(3, 8)], rnd.randint(1, 14)
            marca = f"<b>{dia}</b></div>"
            x.html = x.html.replace(marca, f"{marca}<div>{linha[:3]}</div>")
            atual[i] = [linha, linha[:3]]
            todas.append(linha)
        else:
            linha, tem = atual[i]
            mais = linha[: len(tem) + 2]
            assert x.html.count(f">{tem}<") == 1, (i, tem)
            x.html = x.html.replace(f">{tem}<", f">{mais}<")
            atual[i][1] = mais
            if mais == linha:
                del atual[i]
        if rnd.random() < 0.7:
            x.gravar()
        for j in rnd.sample(range(3), rnd.randint(0, 3)):
            telas[j].t.nb.live()
            telas[j].olhar()
        if rnd.random() < 0.1:
            volta(telas[rnd.randrange(3)].t)
    ruim[0] = False
    for _ in range(5):
        for x in telas:
            x.gravar()
            x.t.nb.live()
            x.olhar()
    finais = {x.s.notebook_page(x.pid)["content"] for x in telas}
    assert len(finais) == 1
    final = finais.pop()
    fim = [atual[i][1] if i in atual and atual[i][0] == w else w
           for w in todas for i in [int(w[1])]]  # fmt: skip
    assert [w for w in fim if final.count(f">{w}<") != 1] == []
    assert final.count("<div>p") == len(todas)  # nenhuma linha pela metade nem repetida
    assert not avisos


def test_quem_esta_na_pagina_e_onde(trio):
    edu, te, ana, ta, rafa, tr, ids, _ = trio
    b = edu.notebook_book_create("Entregas")
    p = edu.notebook_create("Mês", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta, tr)
    dela = next(x["id"] for x in ana.notebook_pages() if x["title"] == "Mês")
    ta.nb.watch(dela, {"i": 4, "h": 77, "o": 3, "d": "2027-01-05", "texto": "segredo"})
    te.nb.watch(p["id"])
    assert ta.nb.live() and te.nb.live()
    aqui = te.nb.info(p["id"])["here"]
    assert [x["nick"] for x in aqui] == ["Ana"]
    assert aqui[0]["spot"] == {"i": 4, "h": 77, "o": 3, "d": "2027-01-05"}
    assert "segredo" not in "".join(f.read_text() for f in te.nb.base().rglob("vivo/*/*.json"))
    ta.nb.left(dela)
    ta.nb.live()
    te.nb._live_at["list"] = 0
    te.nb.live()
    assert te.nb.info(p["id"])["here"] == []


def test_ao_vivo_chega_sem_a_volta_normal(dupla):  # noqa: F811
    edu, te, ana, ta, _ = dupla
    b = edu.notebook_book_create("Entregas")
    edu.notebook_create("Mês", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    a, e = Tela(ana, ta, "Mês"), Tela(edu, te, "Mês")
    e.html = e.html.replace("<b>3</b></div>", "<b>3</b></div><div>oi</div>")
    e.gravar()
    te.nb.live()
    ta.nb.live()
    a.olhar()
    assert "<div>oi</div>" in a.html


def test_muito_tempo_fora_ainda_junta(dupla):  # noqa: F811
    """300 gravações da Ana enquanto o Edu estava sem rede: o que ele escreveu entra junto."""
    edu, te, ana, ta, avisos = dupla
    b = edu.notebook_book_create("Entregas")
    edu.notebook_create("Mês", cal(), book_id=b["id"])
    te.nb.share_book(b["id"])
    volta(te, ta)
    a, e = Tela(ana, ta, "Mês"), Tela(edu, te, "Mês")
    avisos.clear()
    e.html = e.html.replace("<b>3</b></div>", "<b>3</b></div><div>do Edu</div>")
    e.gravar()
    a.html = a.html.replace("<b>9</b></div>", "<b>9</b></div><div>n0</div>")
    for n in range(300):
        a.html = a.html.replace(f"<div>n{n}</div>", f"<div>n{n + 1}</div>")
        a.gravar()
        ta.nb.watch(a.pid)
        ta.nb.live()
    te.nb.watch(e.pid)
    te.nb.live()
    final = edu.notebook_page(e.pid)["content"]
    assert "<div>do Edu</div>" in final and "<div>n300</div>" in final
    assert not avisos


def test_mesma_palavra_letra_por_letra():
    junta = lambda *x: nbmerge.merge3(*(f"<p>{y}</p>" for y in x))[3:-4]  # noqa: E731
    assert junta("aqui", "aquiá", "aquiAna") == "aquiáAna"
    assert junta("a casa", "a casa nova", "URGENTE: a casa") == "URGENTE: a casa nova"
    assert junta("casa &amp; rua", "casa &lt; rua", "casa &amp; ruas") == "casa &lt; ruas"
    assert junta("um dois três", "um três", "um dois três quatro") == "um três quatro"
    assert junta("plano", "planos", "planos") == "planos"
    assert junta("abc def", "abX def", "aYc def").count("def") == 1


@pytest.mark.parametrize("semente", range(6))
def test_dois_digitando_na_mesma_linha(semente):
    """Cada um no seu ponto da mesma linha: tudo o que foi digitado fica inteiro e uma vez só."""
    rnd = random.Random(semente)
    ele, ela = "Edu escreve no começo ", " e a Ana escreve no fim"
    base, i, j = "Reunião com todos", 0, 0
    while i < len(ele) or j < len(ela):
        n, k = min(len(ele), i + rnd.randint(0, 4)), min(len(ela), j + rnd.randint(0, 4))
        m = base[:i] + ele[i:n] + base[i:]
        t = base[: len(base)] + ela[j:k]
        base = nbmerge.merge3(f"<p>{base}</p>", f"<p>{m}</p>", f"<p>{t}</p>")[3:-4]
        i, j = n, k
    assert base == ele + "Reunião com todos" + ela


def test_um_muda_o_tamanho_do_dia_enquanto_o_outro_escreve():
    base = cal().replace("<tbody>", "<tbody><tr><th>Dom</th><th>Seg</th></tr>")
    largo = base.replace("<th>Seg</th>", '<th style="width: 30%">Seg</th>').replace(
        '<tr><td data-date="2026-12-01"', '<tr style="height: 150px"><td data-date="2026-12-01"'
    )
    escrito = base.replace(
        "<b>2</b></div><div><br></div>", "<b>2</b></div><div>Entregar o painel</div>"
    )
    assert largo != base != escrito
    for juntos in (merge3(base, largo, escrito), merge3(base, escrito, largo)):
        assert '<th style="width: 30%">Seg</th>' in juntos
        assert '<tr style="height: 150px">' in juntos
        assert juntos.count("Entregar o painel") == 1
        assert juntos.count("data-date") == 14
