"""0.8.15: anexos da tarefa e a volta deles para quem sugeriu. Dados fictícios."""

import json
import time

import pytest

from test_compartilhar import make
from track import files
from track.store import Invalid


@pytest.fixture
def aberto(monkeypatch):
    out = []
    monkeypatch.setattr(files, "_start", out.append)
    return out


def put(tf, tid, name="Relatório.xlsx", body=b"dados"):
    f, tmp = tf.begin(tid, name, len(body))
    tmp.write_bytes(body)
    return tf.finish(tid, f, tmp)["files"][-1]


def test_anexar_abrir_e_tirar_pela_tela(client, tmp_path, aberto):
    tid = client.post("/api/tasks", json={"title": "Com arquivo"}).json()["id"]
    r = client.post(f"/api/tasks/{tid}/files", params={"name": "..\\x/Plano 1.xlsx"}, content=b"a" * 3000)  # fmt: skip
    f = r.json()["files"][0]
    assert f["name"] == "Plano 1.xlsx" and f["size"] == 3000 and f["kind"] == "file"
    assert client.post(f"/api/files/{f['id']}/open", json={}).json()["ok"]
    assert aberto[0].read_bytes() == b"a" * 3000 and tmp_path in aberto[0].parents
    assert client.post("/api/files/000000000000/open", json={}).status_code == 404
    for bad in ("virus.exe", "x.bat", "atalho.lnk", "a.exe. "):
        r = client.post(f"/api/tasks/{tid}/files", params={"name": bad}, content=b"a")
        assert r.status_code == 400, bad
    left = client.delete(f"/api/tasks/{tid}/files/{f['id']}").json()["files"]
    assert left == [] and client.get("/api/state").json()["tasks"][0]["files"] == []


def test_grande_demais_vira_caminho(client, monkeypatch):
    monkeypatch.setattr(files, "MAX_MB", 0)
    tid = client.post("/api/tasks", json={"title": "x"}).json()["id"]
    r = client.post(f"/api/tasks/{tid}/files", params={"name": "a.zip"}, content=b"a" * 10)
    assert r.status_code == 400 and "caminho da pasta" in r.json()["detail"]


@pytest.mark.parametrize("text, path, name", [
    ('"\\\\srv\\Area\\Relatórios"', "\\\\srv\\Area\\Relatórios", "Relatórios"),
    ("file://srv/Area/Rel%20A.xlsx", "\\\\srv\\Area\\Rel A.xlsx", "Rel A.xlsx"),
    ("file:///Q:/Area/x.pdf", "Q:\\Area\\x.pdf", "x.pdf"),
    ("https://exemplo.com/p/doc", "https://exemplo.com/p/doc", "exemplo.com › doc"),
])  # fmt: skip
def test_caminhos_que_servem(text, path, name):
    f = files.link(text)
    assert (f["path"], f["name"]) == (path, name)


@pytest.mark.parametrize("text", ["", "relatório", "calc.exe", "\\\\srv", "javascript:x", "ftp://a/b", "\\\\.\\pipe\\x", "\\\\?\\C:\\x"])  # fmt: skip
def test_caminhos_que_nao_servem(text):
    with pytest.raises(Invalid):
        files.link(text)


def test_abrir_caminho(store, tmp_path, aberto):
    tf = files.TaskFiles(store)
    tid = store.create_task({"title": "x"})["id"]
    d = tmp_path / "pasta da área"
    d.mkdir()
    (d / "roda.bat").write_text("x")
    a = tf.add_link(tid, str(d))["files"][0]
    b = tf.add_link(tid, str(d / "roda.bat"))["files"][1]
    c = tf.add_link(tid, str(tmp_path / "sumiu"))["files"][2]
    tf.open(a["id"])
    tf.open(b["id"])  # programa: abre a pasta, não roda
    assert aberto == [d, d]
    with pytest.raises(Invalid):
        tf.open(c["id"])
    with pytest.raises(Invalid):
        tf.add_link(tid, str(d))


def test_o_que_vem_de_fora_e_conferido():
    ok = {"id": "a" * 12, "kind": "file", "name": "..\\..\\a.pdf", "size": 3}
    got = files.clean([ok, {**ok, "id": "../../x"}, {**ok, "name": "a.exe"}, {**ok, "size": "z"}, 7,
                       {"id": "b" * 12, "kind": "link", "path": "javascript:x"}])  # fmt: skip
    assert got == [{**ok, "name": "a.pdf"}]


@pytest.fixture
def dupla(tmp_path):
    _, te, _, said = make(tmp_path, "edu")
    ana, ta, ana_id, _ = make(tmp_path, "ana")
    te.files.root = lambda: tmp_path / "casa-edu"
    ta.files.root = lambda: tmp_path / "casa-ana"
    ta.check_done()
    te.suggest(ana_id, {"title": "Planilha"})
    ta.check_mail()
    rid = ta.requests()["inbox"][0]["id"]
    tid = ta.answer(rid, "accepted")["task_id"]
    te.check_mail()
    said.clear()
    return te, said, ana, ta, tid, rid


def test_vai_para_quem_sugeriu_ao_concluir(dupla, tmp_path, aberto):
    te, said, ana, ta, tid, rid = dupla
    f = put(ta.files, tid)
    ta.files.add_link(tid, "\\\\srv\\Area\\Pasta")
    ta.check_done(), te.check_mail()
    assert not said  # só quando concluir
    ana.complete_task(tid)
    ta.check_done(), te.check_mail()
    assert len(said) == 1 and "2 anexos" in str(said[0])  # o aviso não espera o arquivo
    got = te.demands()["sent"][0]["files"]
    assert [x["here"] for x in got] == [False, True]
    with pytest.raises(Invalid):
        te.files.open(f["id"])
    ta.files.sync(wait=True), te.files.sync(wait=True)
    te.files.open(f["id"])
    assert aberto[0].read_bytes() == b"dados" and "casa-edu" in str(aberto[0])
    base = te.files.team_folder()
    assert not list((base / "anexos").iterdir())  # a pasta da equipe não enche
    ta.files.sync(wait=True)
    assert not list((base / "anexos").iterdir())
    said.clear()
    put(ta.files, tid, "Outro.pdf")  # anexou depois de concluir
    ta.check_done(), te.check_mail()
    assert len(said) == 1 and "anexou" in str(said[0])


def test_rede_fora_fica_na_fila(dupla, monkeypatch):
    te, _, ana, ta, tid, rid = dupla
    put(ta.files, tid)
    ana.complete_task(tid)
    ta.check_done()
    real = files.TaskFiles._copy

    def off(*_):
        raise OSError("rede")

    monkeypatch.setattr(files.TaskFiles, "_copy", staticmethod(off))
    ta.files.sync(wait=True)
    assert ta.db.settings()["team_files_out"] == [rid]
    monkeypatch.setattr(files.TaskFiles, "_copy", staticmethod(real))
    ta.files.sync(wait=True), te.check_mail(), te.files.sync(wait=True)
    assert te.demands()["sent"][0]["files"][0]["here"] and not ta.db.settings()["team_files_out"]


def test_limpeza_so_tira_o_que_ninguem_usa(store):
    tf = files.TaskFiles(store)
    a, b = (store.create_task({"title": x})["id"] for x in "ab")
    fa, fb = put(tf, a), put(tf, b)
    store.delete_task(b)
    assert tf.tidy() == 0  # ainda guarda uma semana
    assert tf.tidy(time.time() + 8 * 86400) == 1
    assert tf.here(fa) and not tf.here(fb)


def test_resposta_de_versao_antiga_nao_traz_anexos(dupla):
    te, said, ana, ta, tid, rid = dupla
    ana.complete_task(tid)
    ta.check_done()
    f = next((te.files.team_folder() / "respostas").rglob("*.json"))
    d = json.loads(f.read_text("utf-8"))
    d.pop("files", None)
    f.write_text(json.dumps(d), "utf-8")
    te.check_mail()
    assert said and te.demands()["sent"][0]["files"] == []
