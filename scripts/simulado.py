r"""Simulado: um Track igual ao do PC da empresa, com equipe e chamados fictícios, para achar erros.

    python scripts/simulado.py programa   copia dist/Track (gere antes com build_exe.py)
    python scripts/simulado.py abrir      cria os dados se faltarem, liga os colegas e abre o Track
    python scripts/simulado.py zerar      apaga só os dados do simulado e cria de novo

Tudo fica em simulado/ (fora do Git). Não toca no Track instalado: outra pasta de dados, outra trava
de instância e nada de atalhos ou "abrir com o Windows". Os colegas e o "servidor" são os próprios
TeamSync/TicketSync do programa, rodando aqui com bancos deles: o que aparece é o caminho real.
O painel (http://127.0.0.1:8799) faz acontecer o que no trabalho depende dos outros.
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import os
import random
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "simulado"
DATA = BASE / "dados"
HOME = DATA / "meu-pc"
EQUIPE = DATA / "rede" / "equipe"
LISTA = DATA / "rede" / "lista.csv"  # faz o papel da lista do Microsoft Lists
PROGRAMA = BASE / "programa" / "Track"
os.environ["TRACK_HOME"] = str(DATA / "servidor")  # nada deste processo vai para o Track de verdade
sys.path.insert(0, str(ROOT / "src"))

from track import pet, tickets  # noqa: E402
from track.db import Database  # noqa: E402
from track.store import Store  # noqa: E402
from track.team import TeamSync  # noqa: E402
from track.tickets import TicketError, TicketSync, rows_of  # noqa: E402

PORT = 8799
log = logging.getLogger("simulado")
EU, MEU_NOME = "ed0000000001", "Silva, Edu"
COLEGAS = {
    "ana": {"id": "a10000000001", "nick": "Ana", "lista": "Moraes, Ana", "dog": ("Mel", "poodle", "f")},
    "bruno": {"id": "b20000000002", "nick": "Bruno", "lista": "Reis, Bruno", "dog": ("Thor", "lhasa", "m")},
    "carla": {"id": "c30000000003", "nick": "Carla", "lista": "Dias, Carla", "dog": ("Pipoca", "shihtzu", "f")},
    "diego": {"id": "d40000000004", "nick": "Diego", "lista": "Nunes, Diego", "dog": ("Faísca", "vira", "m")},
}  # fmt: skip
HEAD = ["ID", "Title", "Solicitante", "Categoria", "Projeto", "Prioridade", "Severidade", "Status",
        "Responsável", "Descrição", "Ações Realizadas"]  # fmt: skip
PEDIDOS = [
    ("Incluir filtro por região no painel", "Dashboard", "Projeto Alfa", "Alta"),
    ("Corrigir total da aba de visitas", "Correção", "Projeto Beta", "Média"),
    ("Nova base de metas do trimestre", "Base de dados", "Projeto Gama", "Baixa"),
    ("Liberar acesso ao relatório mensal", "Acesso", "Projeto Alfa", "Baixa"),
    ("Gráfico de evolução por produto", "Dashboard", "Projeto Delta", "Média"),
    ("Planilha com diferença de valores", "Correção", "Projeto Beta", "Alta"),
]
FEITAS = ["Atualizar base semanal", "Enviar relatório da área", "Conferir totais do painel", "Reunião de alinhamento",
          "Revisar fórmulas da planilha", "Responder dúvidas do time", "Publicar painel de metas",
          "Ajustar filtros do relatório", "Validar extração", "Documentar o processo"]  # fmt: skip
NO_WINDOW = 0x08000000


def dia(n: int) -> str:
    return (date.today() + timedelta(days=n)).isoformat()


# ------------------------------------------------------------ a lista de chamados
_lista = threading.RLock()


def ler_lista() -> list[dict]:
    with _lista, LISTA.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def gravar_lista(rows: list[dict]) -> None:
    with _lista:
        tmp = LISTA.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, HEAD)
            w.writeheader()
            w.writerows(rows)
        os.replace(tmp, LISTA)


def novo_chamado(rows: list[dict], dono: str) -> dict:
    n = max([int(r["ID"]) for r in rows] or [10]) + 1
    titulo, cat, proj, prio = PEDIDOS[n % len(PEDIDOS)]
    quem = random.choice(["Costa, Lia", "Prado, Igor"])
    texto = f"Pedido fictício número {n}, para testar o Track."
    r = dict(zip(HEAD, [str(n), titulo, quem, cat, proj, prio, "Baixa", "Novo", dono, texto, ""], strict=True))  # fmt: skip
    rows.append(r)
    return r


def criar_planilha(xlsx: Path) -> None:
    """Planilha de verdade, ligada à lista.csv: "Passar para este" funciona com o Excel deste PC."""
    q = f'let t=Table.PromoteHeaders(Csv.Document(File.Contents("{LISTA}"),[Delimiter=",",Encoding=65001])) in t'
    con = "OLEDB;Provider=Microsoft.Mashup.OleDb.1;Data Source=$Workbook$;Location=Chamados"
    xl = wb = ws = tab = None
    try:
        import pythoncom
        import win32com.client

        pythoncom.CoInitialize()
        xl = win32com.client.DispatchEx("Excel.Application")
        xl.DisplayAlerts = False
        wb = xl.Workbooks.Add()
        wb.Queries.Add("Chamados", q)
        ws = wb.Worksheets(1)
        tab = ws.ListObjects.Add(0, con, True, 1, ws.Range("A1"))
        tab.QueryTable.CommandType = 2
        tab.QueryTable.CommandText = "SELECT * FROM [Chamados]"
        tab.QueryTable.Refresh(False)
        wb.SaveAs(str(xlsx), 51)
    except Exception:
        log.warning("sem Excel: a planilha fica só de enfeite", exc_info=True)
        xlsx.write_bytes(b"simulado")
    finally:
        tab = ws = None  # noqa: F841 - solta o Excel antes de fechar
        if wb is not None:
            wb.Close(False)
        if xl is not None:
            xl.Quit()
        wb = xl = None


# ------------------------------------------------------------ dados
def feita(s: Store, titulo: str, atras: int, **campos) -> None:
    """Tarefa concluída `atras` dias atrás, com XP e ossinhos naquela data."""
    t = s.create_task({"title": titulo, **campos})
    top = {x: s.db.scalar(f"SELECT COALESCE(MAX(id), 0) FROM {x}") for x in ("xp_log", "coin_log")}
    s.complete_task(t["id"])
    d = date.today() - timedelta(days=atras)
    fim = f"{d}T{random.randint(10, 17)}:{random.randint(10, 59)}"
    ini = f"{d - timedelta(days=1)}T09:00"
    with s.db.tx() as c:
        c.execute("UPDATE tasks SET completed_at = ?, created_at = ? WHERE id = ?", (fim, ini, t["id"]))  # fmt: skip
        for x, n in top.items():
            c.execute(f"UPDATE {x} SET at = ? WHERE id > ?", (fim, n))


def dias_uteis(n: int) -> list[int]:
    return [i for i in range(1, n) if (date.today() - timedelta(days=i)).weekday() < 5]


def novo_banco(pasta: Path, **conf) -> Store:
    pasta.mkdir(parents=True, exist_ok=True)
    s = Store(Database(pasta / "track.db"))
    s.db.set_settings({"onboard": False, "team_dir": str(EQUIPE), **conf})
    return s


def liberar() -> None:
    """Nível máximo e muitos ossinhos para testar tudo (uma vez; data antiga, para não mexer no ranking da semana)."""
    s = Store(Database(HOME / "track.db"))
    if not s.db.scalar("SELECT COUNT(*) FROM coin_log WHERE reason = 'simulado'"):
        with s.db.tx() as c:
            c.execute("INSERT INTO coin_log (amount, reason, at) VALUES (50000, 'simulado', ?)", (f"{dia(-200)}T09:00",))  # fmt: skip
            c.execute("INSERT INTO xp_log (xp, reason, at) VALUES (12000, 'simulado', ?)", (f"{dia(-200)}T09:00",))  # fmt: skip
    s.db.conn.close()


def ano_de_exemplo() -> None:
    """Entregas nos meses anteriores deste ano (minhas e dos colegas), para a retrospectiva do ano ter o que mostrar.
    Ela também abre sozinha na próxima vez que o Track do simulado abrir. Uma vez só."""
    marca, hoje = "Retrospectiva de exemplo", date.today()
    if hoje.month == 1:
        return
    sorte = random.Random(8)
    for pasta in (HOME, *(DATA / "colegas" / n for n in COLEGAS)):
        s = Store(Database(pasta / "track.db"))
        if not s.db.scalar("SELECT COUNT(*) FROM tasks WHERE title = ?", (marca,)):
            col, rows = s.column_of_kind("done")["id"], []
            for m in range(1, hoje.month):
                for k in range(sorte.randint(8, 22)):
                    d = date(hoje.year, m, sorte.randint(1, 28))
                    d -= timedelta(days=max(0, d.weekday() - 4)) if d.day > 2 else timedelta(0)
                    rows.append(
                        (
                            marca if not rows else FEITAS[k % len(FEITAS)],
                            d,
                            sorte.choice((9, 10, 10, 11, 15, 16)),
                        )
                    )
            with s.db.tx() as c:
                for titulo, d, hora in rows:
                    fim, ini = f"{d}T{hora:02d}:20", f"{d - timedelta(days=2)}T09:00"
                    t = c.execute("INSERT INTO tasks (title, column_id, position, due_date, created_at, updated_at, completed_at, archived) "
                                  "VALUES (?, ?, 0, ?, ?, ?, ?, 1)", (titulo, col, d.isoformat(), ini, fim, fim)).lastrowid  # fmt: skip
                    c.execute(
                        "INSERT INTO xp_log (task_id, xp, reason, at) VALUES (?, 25, 'concluída', ?)",
                        (t, fim),
                    )
            if pasta == HOME:
                s.db.set_settings({"recap_seen": "", "recap_popup": True})
        s.db.conn.close()


# casinha, roupa e segundo cachorro de cada colega, para o Parque e as visitas terem o que mostrar
CASAS = {
    "ana": ({"style": "chale", "roof": "azul", "wall": "branca"}, {"neck": "collar_name", "deco": "lamp"},
            {"collar": "rosa", "tag": "coracao", "text": "Mel"}, "nice", None),
    "bruno": ({"style": "castelo", "roof": "verde"}, {"neck": "collar_spike"}, {"collar": "preto", "tag": "placa", "text": "Thor"},
              "wild", ("Luna", "husky", "f")),
    "carla": ({"style": "iglu"}, {}, {}, "nice", ("Bento", "pug", "m")),
    "diego": ({"style": "foguete", "roof": "laranja"}, {}, {}, "surprise", None),
}  # fmt: skip


def arrumar_casas() -> None:
    for nome, (casa, roupa, extra, jeito, outro) in CASAS.items():
        s = Store(Database(DATA / "colegas" / nome / "track.db"))
        if not s.db.settings().get("pet_house"):
            itens = [
                *roupa.values(),
                *(pet.HOUSE_PAID[casa["style"]] for _ in [0] if casa["style"] in pet.HOUSE_PAID),
            ]
            with s.db.tx() as c:
                for i in itens:
                    if i in pet.ITEMS:
                        c.execute("INSERT OR IGNORE INTO pet_items (item, bought_at) VALUES (?, ?)", (pet.saved_as(i), f"{dia(-5)}T09:00"))  # fmt: skip
            s.db.set_settings({"pet_house": pet.clean_house(casa), "pet_temper": jeito, "pet_extra": pet.clean_extra(extra),
                               "pet_outfit": {k: v for k, v in roupa.items() if v in pet.ITEMS}})  # fmt: skip
            if outro:
                s.dog_add()
                s.pet_update(name=outro[0], breed=outro[1], gender=outro[2])
                s.dog_use("1")
        s.db.conn.close()


def montar_meu_pc(chamados: Path) -> None:
    s = novo_banco(HOME, team_id=EU, team_nick="Edu", pet_name="Simulado", pet_gender="m", team_share="all",
                   news_seen="0.7.21", tickets_enabled=True, tickets_path=str(chamados),
                   tickets_name=MEU_NOME, outlook_enabled=True)  # fmt: skip
    for i, n in enumerate(dias_uteis(24)):
        for k in range(1 + (i % 3 == 0)):
            feita(s, FEITAS[(i + k) % len(FEITAS)], n, priority=(i + k) % 3, agenda="area" if i % 2 else "me")  # fmt: skip
    radar = s.column_of_kind("radar")["id"]
    for t in (
        {"title": "Fechar indicadores do mês", "due_date": dia(0), "due_time": "17:00", "priority": 2,
         "agenda": "area", "tags": ["Entregas"],
         "checklist": [{"text": "Baixar bases", "done": True}, {"text": "Conferir totais"}, {"text": "Enviar para a área"}]},
        {"title": "Responder e-mail do time comercial", "due_date": dia(0), "tags": ["AD-HOC"]},
        {"title": "Revisar painel de metas", "due_date": dia(-1), "priority": 1, "status": "doing", "tags": ["Entregas"]},
        {"title": "Base de clientes fictícios", "due_date": dia(2), "waiting_for": "Equipe de TI", "status": "waiting", "agenda": "area"},
        {"title": "Preparar apresentação da área", "due_date": dia(5), "agenda": "both",
         "notes": "Modelo em https://example.com/modelo\nTrazer os números do trimestre."},
        {"title": "Um título bem comprido para ver como o cartão se comporta quando a demanda tem um nome enorme", "due_date": dia(3)},
        {"title": "Organizar pastas do projeto", "column_id": radar},
        {"title": "Estudar novas funções do Power BI", "column_id": radar, "tags": ["Estudo"]},
    ):  # fmt: skip
        s.create_task(t)
    amanha = min(date.today().weekday() + 1, 4)
    for r in (
        {"title": "Enviar resumo semanal", "rule": {"freq": "weekly", "weekdays": [amanha]}, "agenda": "area", "tags": ["Semanal"]},
        {"title": "Conferir atualização das bases", "rule": {"freq": "weekly", "weekdays": [0, 1, 2, 3, 4]}},
        {"title": "Fechamento mensal", "rule": {"freq": "monthly", "day": 28}, "agenda": "area"},
    ):  # fmt: skip
        s.create_recurrence(r)
    passos = [{"text": "Entender o pedido"}, {"text": "Extrair"}, {"text": "Validar"}]
    s.template_save({"name": "Pedido de dados", "data": {"title": "Pedido de dados", "due_in": 2, "checklist": passos}})  # fmt: skip
    for e in ({"title": "Reunião geral da área", "date": dia(1), "time": "10:00", "end_time": "11:00", "agenda": "area"},
              {"title": "Aniversário da Ana", "date": dia(6), "agenda": "area", "repeat": "yearly"}):  # fmt: skip
        s.cal_event_create(e)
    livro = s.notebook_book_create("Projeto Alfa", "📘", "#4a7bd0")["id"]
    s.notebook_create("Reunião de início", "<h2>Combinados</h2><ul><li>Entrega na sexta</li>"
                      "<li>Base em https://example.com/base</li></ul>", "📝", livro)  # fmt: skip
    s.notebook_create("Dúvidas do relatório", "<p>Conferir a regra do total com a Ana.</p>", "❓", livro)  # fmt: skip
    s.sticky_create({"text": "Pedir acesso à pasta nova", "color": "yellow", "date": dia(1)})
    s.sticky_create({"text": "Ideia: painel único de metas", "color": "blue", "book_id": livro})
    with s.db.tx() as c:  # saldo para testar a loja
        c.execute("INSERT INTO coin_log (amount, reason, at) VALUES (800, 'recuperado', ?)", (f"{dia(-30)}T09:00",))  # fmt: skip
    for item in ("ball", "rug_red", "bowl_basic"):
        s.pet_buy(item)
    reunioes = []
    for n in range(-5, 15):
        if (date.today() + timedelta(days=n)).weekday() < 5:
            reunioes.append({"title": "Daily do time", "start": f"{dia(n)}T09:30", "end": f"{dia(n)}T09:45", "recurring": True})  # fmt: skip
        if n % 7 == 2:
            reunioes.append({"title": "Alinhamento de indicadores", "start": f"{dia(n)}T14:00", "end": f"{dia(n)}T15:00", "location": "Sala Azul"})  # fmt: skip
    (DATA / "reunioes.json").write_text(json.dumps(reunioes, ensure_ascii=False), "utf-8")
    TeamSync(s, cache_ttl=0).join(str(EQUIPE), "Edu", "Equipe simulada")
    s.db.conn.close()


def montar_colega(nome: str, forca: int, chamados: Path) -> None:
    c = COLEGAS[nome]
    dog, raca, sexo = c["dog"]
    s = novo_banco(DATA / "colegas" / nome, team_id=c["id"], team_nick=c["nick"], pet_name=dog, pet_gender=sexo,
                   team_share={"bruno": "all", "diego": "rank"}.get(nome, "area"))  # fmt: skip
    s.pet_update(breed=raca)
    if nome in ("ana", "carla"):
        s.db.set_settings({"tickets_enabled": True, "tickets_path": str(chamados), "tickets_name": c["lista"]})  # fmt: skip
    for i, n in enumerate(dias_uteis(20)):
        for k in range((i + forca) % 3):
            feita(s, FEITAS[(i * 2 + k) % len(FEITAS)], n, priority=k, agenda="area")
    for i, t in enumerate(("Consolidar respostas", "Painel de acompanhamento", "Mapa de fontes", "Revisão do glossário")):  # fmt: skip
        s.create_task({"title": t, "agenda": "area", "due_date": dia(i), "status": ("todo", "doing", "finishing", "todo")[i]})  # fmt: skip
    TeamSync(s, cache_ttl=0).join(str(EQUIPE), c["nick"])
    s.db.conn.close()


def montar(pasta_chamados: str) -> None:
    (DATA / "rede" / "versoes").mkdir(parents=True, exist_ok=True)
    chamados = DATA / "rede" / pasta_chamados
    chamados.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    for dono in (MEU_NOME, "Moraes, Ana", MEU_NOME, "Reis, Bruno", "", "Dias, Carla", MEU_NOME):
        novo_chamado(rows, dono)
    rows[0]["Status"], rows[0]["Ações Realizadas"] = "Concluído", "Entregue (exemplo)."
    gravar_lista(rows)
    criar_planilha(chamados / "chamados.xlsx")
    montar_meu_pc(chamados)
    for i, nome in enumerate(COLEGAS):
        montar_colega(nome, i, chamados)
    f = EQUIPE / "equipe.json"
    info = json.loads(f.read_text("utf-8"))
    # a Ana e a Carla já têm nome na lista; o Bruno e o Diego ficam para testar
    agora = datetime.now().isoformat(timespec="seconds")
    info["admin"] = EU
    info["ticket_names"] = {
        COLEGAS[n]["id"]: {"id": secrets.token_hex(4), "name": COLEGAS[n]["lista"], "by": "Edu", "at": agora}
        for n in ("ana", "carla")
    }  # fmt: skip
    f.write_text(json.dumps(info, ensure_ascii=False), "utf-8")
    (DATA / "simulado.json").write_text(json.dumps({"chamados": pasta_chamados}), "utf-8")


# ------------------------------------------------------------ colegas e servidor vivos
class Antigo(TeamSync):
    """Colega que ainda não atualizou: não informa os chamados e não liga sozinho."""

    def card(self) -> dict:
        return {**{k: v for k, v in super().card().items() if k != "tickets"}, "app": "0.7.20"}

    def check_tickets(self) -> None:
        pass


class Colega:
    def __init__(self, nome: str) -> None:
        self.nome, self.c = nome, COLEGAS[nome]
        self.store = Store(Database(DATA / "colegas" / nome / "track.db"))
        self.team = (Antigo if nome == "diego" else TeamSync)(self.store)
        self.tk = TicketSync(self.store)
        self.lock = threading.RLock()

    def start(self) -> None:
        self.team.start()
        self.tk.start()
        threading.Thread(target=self._viver, daemon=True, name=self.nome).start()

    def _viver(self) -> None:
        while True:
            time.sleep(4)
            try:
                with self.lock:
                    self._responder()
            except Exception:
                log.warning("%s: falha", self.nome, exc_info=True)

    def _responder(self) -> None:
        """Ana aceita e conclui; Bruno recusa; Carla só aceita; Diego nunca responde."""
        if self.nome == "diego":
            return
        agora = datetime.now()

        def faz(at: str) -> float:
            return (agora - datetime.fromisoformat(at)).total_seconds()

        for r in self.team.requests()["inbox"]:
            if faz(r["created_at"]) < 15:
                continue
            if self.nome == "bruno":
                self.team.answer(r["id"], "declined", "Estou sem espaço esta semana")
            else:
                self.team.answer(r["id"], "accepted")
        if self.nome != "ana":
            return
        for r in self.store.db.all(
            "SELECT t.id, q.answered_at FROM team_requests q JOIN tasks t ON t.id = q.task_id "
            "WHERE q.dir = 'in' AND q.status = 'accepted' AND t.completed_at IS NULL AND t.removed_at IS NULL"
        ):
            if faz(r["answered_at"]) > 75:
                self.store.update_task(r["id"], {"done_note": "Feito! Qualquer coisa me avise."})
                self.store.complete_task(r["id"])

    # ---- o que o painel manda fazer
    def mandar(self, prazo: bool) -> str:
        verbo, n = random.choice(["Conferir", "Montar", "Atualizar"]), random.randint(10, 99)
        self.team.suggest(EU, {
            "title": f"{verbo} planilha {n}", "notes": "Pedido fictício.", "due_date": dia(1) if prazo else None,
            "priority": int(prazo), "checklist": [{"text": "Primeira parte"}, {"text": "Segunda parte"}],
        })  # fmt: skip
        return f"{self.c['nick']} mandou uma demanda. Chega no 🔔 em alguns segundos."

    def dividir(self) -> str:
        t = self.store.create_task({
            "title": f"Entrega em dupla {random.randint(10, 99)}", "due_date": dia(3), "agenda": "area",
            "notes": f"Orientações de {self.c['nick']}: usar o modelo novo.",
        })  # fmt: skip
        self.team.share_task(t["id"], [EU])
        return f"{self.c['nick']} dividiu uma demanda com você."

    def concluir(self) -> str:
        t = self.store.create_task({"title": random.choice(FEITAS), "agenda": "area", "due_date": dia(0), "priority": 2})  # fmt: skip
        with self.store.db.tx() as c:  # menos de 2 min entre criar e concluir não conta no ranking
            c.execute("UPDATE tasks SET created_at = ? WHERE id = ?", (f"{dia(-1)}T09:00", t["id"]))
        self.store.complete_task(t["id"])
        return f"{self.c['nick']} concluiu uma tarefa e ganhou pontos no Ranking."

    def brincar(self, grupo: str) -> str:
        tipos = {"prank": ["bark", "ball", "water", "sock", "dig", "balloon"],
                 "react": ["clap", "fire", "coffee", "party"], "visit": ["visit"]}[grupo]  # fmt: skip
        self.team.send_fun(EU, random.choice(tipos))
        return f"{self.c['nick']} mandou uma brincadeira para você."


class Servidor:
    """O computador da área que atualiza a planilha (o mesmo código, sem abrir o Excel)."""

    def __init__(self, chamados: Path) -> None:
        self.ligado, self.falhar = True, False
        self.store = Store(Database(DATA / "servidor" / "track.db"))
        if not self.store.db.settings().get("tickets_path"):
            self.store.db.set_settings({
                "onboard": False, "tickets_enabled": True, "tickets_path": str(chamados),
                "tickets_refresh": True, "tickets_since": time.time(),
            })  # fmt: skip
        self.tk = TicketSync(self.store, reader=self._ler)

    def _ler(self, _sheet: Path) -> dict:
        time.sleep(3)  # o Excel de verdade leva uns segundos
        if self.falhar:
            self.falhar = False
            raise TicketError("TRK-802")
        return {"rows": rows_of([HEAD, *[[r[k] for k in HEAD] for r in ler_lista()]]), "link": ""}

    def start(self) -> None:
        def loop() -> None:
            while True:
                if self.ligado:
                    try:
                        self.tk.round()
                    except Exception:
                        log.warning("servidor: falha", exc_info=True)
                time.sleep(5)

        threading.Thread(target=loop, daemon=True, name="servidor").start()


class Simulado:
    def __init__(self) -> None:
        conf = json.loads((DATA / "simulado.json").read_text("utf-8"))
        self.chamados = DATA / "rede" / conf["chamados"]
        tickets.socket.gethostname = lambda: "SERVIDOR-SIMULADO"
        self.gente = {n: Colega(n) for n in COLEGAS}
        self.servidor = Servidor(self.chamados)
        self.fim = threading.Event()

    def start(self) -> None:
        self.servidor.start()
        for c in self.gente.values():
            c.start()

    def estado(self) -> dict:
        s = self.servidor
        try:
            data = json.loads((self.chamados / "chamados-track.json").read_text("utf-8"))
        except (OSError, ValueError):
            data = {}
        return {
            "servidor": s.ligado, "passou": not s.store.db.settings().get("tickets_refresh"),
            "falhar": s.falhar, "por": data.get("by") or "", "at": data.get("at") or "",
            "nomes": [MEU_NOME, *[c["lista"] for c in COLEGAS.values()]], "eu": MEU_NOME,
            "lista": [{"id": r["ID"], "titulo": r["Title"], "dono": r["Responsável"], "status": r["Status"]}
                      for r in reversed(ler_lista())],
            "gente": [{"k": k, "nick": c["nick"]} for k, c in COLEGAS.items()],
        }  # fmt: skip

    def fazer(self, a: str, d: dict) -> str:
        s = self.servidor
        if a in ("mandar", "prazo", "dividir", "concluir", "prank", "react", "visit"):
            c = self.gente[d["quem"]]
            with c.lock:
                if a in ("mandar", "prazo"):
                    return c.mandar(a == "prazo")
                if a in ("dividir", "concluir"):
                    return getattr(c, a)()
                return c.brincar(a)
        if a == "abrir":
            abrir_track()
            return "Abrindo o Track do simulado."
        if a == "servidor":
            s.ligado = not s.ligado
            return "Servidor ligado." if s.ligado else "Servidor desligado."
        if a == "assumir":
            s.store.db.set_settings({"tickets_refresh": True, "tickets_since": time.time()})
            return "O servidor voltou a atualizar. O seu Track deve parar sozinho e avisar."
        if a == "falhar":
            s.falhar = True
            return "A próxima atualização do servidor vai falhar (TRK-802)."
        if a == "agora":
            if not s.ligado:
                raise ValueError("O servidor está desligado.")
            threading.Thread(target=lambda: s.tk.round(force=True), daemon=True).start()
            return "Servidor atualizando agora."
        return self._na_lista(a, d) + " Chega na próxima atualização do servidor."

    def _na_lista(self, a: str, d: dict) -> str:
        with _lista:
            rows = ler_lista()
            r = next((x for x in rows if x["ID"] == str(d.get("id"))), None)
            if a == "chamado":
                r = novo_chamado(rows, d.get("dono") or "")
                msg = f"Chamado {r['ID']} criado."
            elif not r:
                raise ValueError("Esse chamado não está mais na lista.")
            elif a == "dono":
                r["Responsável"], msg = (
                    d.get("dono") or "",
                    f"Chamado {r['ID']} mudou de responsável.",
                )
            elif a == "status":
                r["Status"] = "Novo" if r["Status"] == "Concluído" else "Concluído"
                msg = f"Chamado {r['ID']}: {r['Status']}."
            elif a == "excluir":
                rows.remove(r)
                msg = f"Chamado {r['ID']} excluído. Sai do Quadro depois de duas atualizações."
            else:
                raise ValueError("Ação desconhecida.")
            gravar_lista(rows)
        return msg


# ------------------------------------------------------------ o Track aberto
def vivo() -> dict:
    """Dados do Track do simulado, se ele está aberto e respondendo."""
    try:
        info = json.loads((HOME / "instance.json").read_text("utf-8"))
        url = f"http://127.0.0.1:{info['port']}/api/notices"
        req = urllib.request.Request(url, headers={"X-Track-Token": info["token"]})
        urllib.request.urlopen(req, timeout=2).read()
        return info
    except Exception:
        return {}


def abrir_track() -> None:
    exe = PROGRAMA / "Track.exe"
    env = {**os.environ, "TRACK_HOME": str(HOME), "TRACK_NO_LOCAL": "1",
           "TRACK_OUTLOOK_FAKE": str(DATA / "reunioes.json"), "TRACK_RECAP_JA": "1",
           "TRACK_VOLTA_JA": "1"}  # fmt: skip
    subprocess.Popen([str(exe)], env=env, cwd=str(exe.parent))


def fechar_track() -> None:
    """Só o Track do simulado: o número do processo vem da pasta dele, e só se ele responde."""
    pid = vivo().get("pid")
    if pid:
        subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True, creationflags=NO_WINDOW, check=False)  # fmt: skip
        time.sleep(1.5)


def painel(acao: str = "estado") -> bool:
    """O simulado já está rodando? Com `encerrar`, pede para ele parar."""
    try:
        body = None if acao == "estado" else b"{}"
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}/{acao}", data=body, headers={"X-Simulado": "1"})  # fmt: skip
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.headers.get("X-Quem") == "simulado"
    except Exception:
        return False


def servir(sim: Simulado) -> None:
    page = Path(__file__).with_name("simulado.html").read_bytes()

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a) -> None:
            pass

        def _send(self, body, kind: str = "application/json", code: int = 200) -> None:
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Quem", "simulado")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/":
                return self._send(page, "text/html")
            return self._send(sim.estado()) if self.path == "/estado" else self._send({}, code=404)

        def do_POST(self) -> None:
            if not self.headers.get("X-Simulado"):  # outra página do navegador não manda aqui
                return self._send({}, code=403)
            d = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            a = self.path.strip("/")
            if a == "encerrar":
                self._send({"msg": "Simulado encerrado. Pode fechar esta página."})
                return sim.fim.set()
            try:
                return self._send({"msg": sim.fazer(a, d)})
            except Exception as exc:
                log.info("painel %s: %s", a, exc)
                return self._send({"erro": str(exc) or "Não deu certo."})

    ThreadingHTTPServer.daemon_threads = True
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()


# ------------------------------------------------------------ comandos
def programa() -> None:
    src = ROOT / "dist" / "Track"
    if not (src / "Track.exe").is_file():
        raise SystemExit("Gere o programa antes: python scripts/build_exe.py")
    if vivo():
        raise SystemExit("Encerre o simulado antes (botão no painel).")
    if PROGRAMA.exists():
        shutil.rmtree(PROGRAMA)
    shutil.copytree(src, PROGRAMA)


def abrir_tudo() -> None:
    abrir_track()
    webbrowser.open(f"http://127.0.0.1:{PORT}/")


def main() -> None:
    ap = argparse.ArgumentParser(description="Simulado do Track com dados fictícios")
    ap.add_argument("acao", choices=["programa", "abrir", "zerar"])
    ap.add_argument("--chamados", default="Chamados BI", help="nome da pasta dos chamados")
    ap.add_argument("--sem-janela", action="store_true", help="não abre o Track nem o navegador")
    a = ap.parse_args()
    BASE.mkdir(exist_ok=True)
    logging.basicConfig(filename=BASE / "simulado.log", level=logging.INFO, encoding="utf-8",
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")  # fmt: skip
    if a.acao == "programa":
        return programa()
    if a.acao == "abrir" and painel():  # já está rodando: só traz de volta
        return abrir_tudo()
    if a.acao == "zerar":
        painel("encerrar")
        time.sleep(1)
        fechar_track()
    if DATA.exists() and (a.acao == "zerar" or not (DATA / "simulado.json").is_file()):
        shutil.rmtree(DATA)  # só simulado/dados, que este script cria
    if not DATA.exists():
        montar(a.chamados)
    liberar()
    ano_de_exemplo()
    arrumar_casas()
    sim = Simulado()
    servir(sim)
    sim.start()
    if not a.sem_janela:
        abrir_tudo()
    sim.fim.wait()
    time.sleep(0.5)
    fechar_track()
    os._exit(0)


if __name__ == "__main__":
    main()
