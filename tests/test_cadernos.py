"""0.5.0: vários cadernos (cada um com suas páginas) e exportar páginas (Word, Excel, PowerPoint...)."""

import base64
import csv
import sqlite3
import struct
import zipfile
import zlib
from xml.dom import minidom

import pytest

from track import db as dbmod
from track import nbexport
from track.db import Database
from track.store import Invalid, NotFound, Store


def test_banco_antigo_poe_paginas_no_primeiro_caderno(tmp_path):
    path = tmp_path / "velho.db"
    conn = sqlite3.connect(path)
    for i, sql in enumerate(dbmod.MIGRATIONS[:6], start=1):
        conn.executescript(sql + f"; PRAGMA user_version = {i};")
    conn.execute(
        "INSERT INTO notebook (title, content, created_at, updated_at) VALUES ('Antiga', '<p>oi</p>', '2026-12-01', '2026-12-01')"
    )
    conn.commit()
    conn.close()
    d = Database(path)
    s = Store(d)
    books = s.notebooks()
    assert [b["name"] for b in books] == ["Meu caderno"]
    assert books[0]["pages"] == 1
    assert s.notebook_pages()[0]["book_id"] == books[0]["id"]
    d.close()


def test_criar_renomear_mover_e_remover_caderno(store):
    first = store.notebooks()[0]
    estudos = store.notebook_book_create("  Estudos  ", "📘")
    assert estudos["name"] == "Estudos" and estudos["icon"] == "📘"
    assert [b["name"] for b in store.notebooks()] == ["Meu caderno", "Estudos"]

    a = store.notebook_create("Página A")  # sem caderno: vai para o primeiro
    b = store.notebook_create("Página B", book_id=estudos["id"], paper="grid")
    assert a["book_id"] == first["id"] and b["book_id"] == estudos["id"] and b["paper"] == "grid"
    with pytest.raises(NotFound):
        store.notebook_create("x", book_id=999)

    # mover página não muda a data de edição
    moved = store.notebook_update(a["id"], {"book_id": estudos["id"], "position": -5})
    assert moved["book_id"] == estudos["id"] and moved["updated_at"] == a["updated_at"]

    store.notebook_book_update(estudos["id"], {"name": "Reuniões", "position": 0})
    assert [b["name"] for b in store.notebooks()] == ["Reuniões", "Meu caderno"]

    # remover o caderno: páginas vão para Removidas; restaurar põe no primeiro caderno
    assert store.notebook_book_remove(estudos["id"]) == {"removed_pages": 2}
    assert store.notebook_pages() == []
    assert len(store.notebook_pages(removed=True)) == 2
    back = store.notebook_remove(b["id"], removed=False)
    assert back["book_id"] == first["id"]
    assert [p["title"] for p in store.notebook_pages()] == ["Página B"]


def test_sem_nenhum_caderno_cria_um_ao_criar_pagina(store):
    for b in store.notebooks():
        store.notebook_book_remove(b["id"])
    assert store.notebooks() == []
    p = store.notebook_create("Nova")
    assert [b["name"] for b in store.notebooks()] == ["Meu caderno"]
    assert p["book_id"] == store.notebooks()[0]["id"]


def test_backup_traz_os_cadernos(store):
    b = store.notebook_book_create("Estudos")
    store.notebook_create("Página", book_id=b["id"])
    data = store.export()
    assert {x["name"] for x in data["data"]["notebooks"]} == {"Meu caderno", "Estudos"}
    store.import_(data)
    assert [x["name"] for x in store.notebooks()] == ["Meu caderno", "Estudos"]
    assert store.notebook_pages()[0]["book_id"] == b["id"]


def test_api_cadernos(client):
    r = client.post("/api/notebooks", json={"name": "Projetos"})
    bid = r.json()["id"]
    p = client.post("/api/notebook", json={"title": "Kickoff", "book_id": bid}).json()
    assert p["book_id"] == bid
    assert client.patch(f"/api/notebooks/{bid}", json={"icon": "💼"}).json()["icon"] == "💼"
    names = [b["name"] for b in client.get("/api/notebooks").json()]
    assert names == ["Meu caderno", "Projetos"]
    assert client.delete(f"/api/notebooks/{bid}").json() == {"removed_pages": 1}


# ------------------------------------------------------------ exportar
def _png(w=8, h=4):
    raw = b"".join(b"\x00" + b"\x5b\x5f\xc7" * w for _ in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )
    return "data:image/png;base64," + base64.b64encode(png).decode()


def R(text, **k):
    return {"text": text, **k}


PAGE = {
    "title": "Reunião / alinhamento",
    "blocks": [
        {"t": "h", "level": 1, "runs": [R("Pauta")]},
        {
            "t": "p",
            "runs": [
                R("Texto "),
                R("negrito", b=True),
                R(" vermelho", color="#e03131"),
                R(" & <x>", bg="#ffe066"),
            ],
        },
        {"t": "li", "kind": "ul", "depth": 0, "runs": [R("Item")]},
        {"t": "li", "kind": "check", "depth": 1, "done": True, "runs": [R("Feito")]},
        {"t": "li", "kind": "ol", "depth": 0, "n": 2, "runs": [R("Segundo")]},
        {"t": "quote", "runs": [R("Citação")]},
        {"t": "hr"},
        {"t": "h", "level": 2, "runs": [R("Números")]},
        {
            "t": "table",
            "rows": [
                [{"text": "Mês", "head": True}, {"text": "Valor", "head": True}],
                [{"text": "Jan"}, {"text": "1.234,56"}],
                [{"text": "Fev"}, {"text": "10%"}],
            ],
        },  # fmt: skip
        {"t": "img", "src": _png(), "w": 400, "h": 200},
        {"t": "code", "text": "SELECT 1\nFROM x"},
    ],
}
PAGE2 = {
    "title": "Reunião / alinhamento",
    "blocks": [{"t": "p", "runs": [R("Oi")]}],
}  # mesmo nome: aba (2)


def _xml_ok(z):
    for n in z.namelist():
        if n.endswith(".xml") or n.endswith(".rels"):
            minidom.parseString(z.read(n))  # XML bem formado (o Office recusa o arquivo se não for)


@pytest.mark.parametrize("fmt", sorted(nbexport.FORMATS))
def test_exporta_todos_os_formatos(tmp_path, fmt):
    path = nbexport.export(
        {"format": fmt, "name": "Ata: semana 1", "pages": [PAGE, PAGE2]}, tmp_path
    )
    assert path.exists() and path.suffix == f".{fmt}"
    assert ":" not in path.name  # nome de arquivo válido no Windows
    if fmt in ("docx", "xlsx", "pptx"):
        with zipfile.ZipFile(path) as z:
            _xml_ok(z)
            names = z.namelist()
        if fmt == "docx":
            assert "word/media/imagem1.png" in names
        if fmt == "pptx":
            assert any(n.startswith("ppt/media/") for n in names)
            assert sum(n.startswith("ppt/slides/slide") for n in names) >= 4
        if fmt == "xlsx":
            assert "xl/worksheets/sheet2.xml" in names
    else:
        text = path.read_text("utf-8-sig")
        assert "pauta" in text.lower() and "Segundo" in text


def test_excel_numero_brasileiro_e_abas_com_nome_unico(tmp_path):
    assert nbexport.as_number("1.234,56") == 1234.56
    assert nbexport.as_number("10%") == 0.1
    assert nbexport.as_number("42") == 42
    assert nbexport.as_number("12/12") is None and nbexport.as_number("abc") is None
    assert nbexport._sheet_names([PAGE, PAGE2]) == [
        "Reunião   alinhamento",
        "Reunião   alinhamento (2)",
    ]
    path = nbexport.export({"format": "xlsx", "pages": [PAGE]}, tmp_path)
    with zipfile.ZipFile(path) as z:
        sheet = z.read("xl/worksheets/sheet1.xml").decode()
    assert "<v>1234.56</v>" in sheet and "<v>0.1</v>" in sheet


def test_csv_e_markdown(tmp_path):
    rows = list(
        csv.reader(
            nbexport.export({"format": "csv", "pages": [PAGE]}, tmp_path).open(
                encoding="utf-8-sig"
            ),
            delimiter=";",
        )
    )
    assert ["Mês", "Valor"] in rows and ["Jan", "1.234,56"] in rows
    md = nbexport.export({"format": "md", "pages": [PAGE]}, tmp_path).read_text("utf-8")
    assert "**negrito**" in md and "- [x] Feito" in md and "| Mês | Valor |" in md
    assert "\\<x>" not in md and "> Citação" in md


def test_exportar_invalido(tmp_path):
    with pytest.raises(Invalid):
        nbexport.export({"format": "exe", "pages": [PAGE]}, tmp_path)
    with pytest.raises(Invalid):
        nbexport.export({"format": "docx", "pages": []}, tmp_path)
    assert nbexport.image("data:image/svg+xml;base64,AAAA") is None  # só png/jpeg/gif


def test_api_exportar(client, isolated_home):
    r = client.post(
        "/api/notebook/export",
        json={"format": "txt", "name": "Teste", "pages": [PAGE], "open": False},
    )
    assert r.status_code == 200
    assert r.json()["name"].startswith("Teste ")
    assert (isolated_home / "exportacoes" / r.json()["name"]).exists()
    assert (
        client.post("/api/notebook/export", json={"format": "zip", "pages": [PAGE]}).status_code
        == 400
    )


def test_pastas_cor_e_subpaginas(store):
    s = store
    f = s.nb_folder_create("Trabalho", "#3E63DD")
    assert f["color"] == "#3e63dd"
    b = s.notebook_book_create("Projetos", "📘", "#30a46c", f["id"])
    assert b["folder_id"] == f["id"] and b["color"] == "#30a46c"
    with pytest.raises(Invalid):
        s.notebook_book_update(b["id"], {"color": "azul"})
    pai = s.notebook_create("Pai", book_id=b["id"])
    filho = s.notebook_create("Filho", parent_id=pai["id"])
    neto = s.notebook_create("Neto", parent_id=filho["id"])
    assert filho["book_id"] == b["id"] and neto["parent_id"] == filho["id"]
    with pytest.raises(Invalid):  # 4º nível não
        s.notebook_create("Bisneto", parent_id=neto["id"])
    with pytest.raises(Invalid):  # dentro dela mesma não
        s.notebook_update(pai["id"], {"parent_id": neto["id"]})
    # mudar o pai de caderno leva as subpáginas junto
    outro = s.notebook_book_create("Outro")
    s.notebook_update(pai["id"], {"book_id": outro["id"]})
    assert {
        p["book_id"] for p in s.notebook_pages() if p["id"] in (pai["id"], filho["id"], neto["id"])
    } == {outro["id"]}
    # apagar a pasta solta os cadernos (não remove nada)
    assert s.nb_folder_remove(f["id"])["freed_books"] == 1
    assert s._book(b["id"])["folder_id"] is None


def test_busca_no_caderno(store):
    s = store
    s.notebook_create("Reunião de metas", "<p>Falar com a equipe sobre o painel</p>")
    s.notebook_create("Outra", "<p>painel de vendas e <b>painel</b> de custos</p>")
    r = s.nb_search("painel")
    assert [x["title"] for x in r] == ["Outra", "Reunião de metas"]  # mais ocorrências primeiro
    assert "painel" in r[0]["snippet"]
    assert s.nb_search("reuniao")[0]["title"] == "Reunião de metas"  # sem acento, no título
    assert s.nb_search("") == []
