"""Fotos do Track para o site, sempre com dados fictícios: python site/fotos.py

Cria uma pasta temporária com equipe de exemplo, abre o Track nela sem janela e fotografa pelo Edge.
Não toca nos dados de ninguém. Grava em site/src/img, com a assinatura do autor no canto.
Com --epocas PASTA, fotografa o Parque em cada época do ano em vez de refazer as fotos do site.
"""

import asyncio
import base64
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import websockets
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT, IMG = HERE.parent, HERE / "src" / "img"
EDGE = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe"
AUTHOR = "Track · Eduardo Comunale"
W, H = 1360, 800
# o Parque segue a data e a hora: a foto do site usa um dia comum, de manhã
CLOCK = "(()=>{const D=window.__D||=Date;window.Date=class extends D{constructor(...a){a.length?super(...a):super(%r)}}})();"
PLAIN = "2027-03-01T10:00:00"
SEASONS = {"normal": PLAIN, "natal": "2026-12-22T10:00:00", "carnaval": "2027-02-09T10:00:00", "pascoa": "2027-03-26T10:00:00",
           "junina": "2027-06-24T10:00:00", "halloween": "2027-10-31T10:00:00", "halloween-noite": "2027-10-31T20:00:00",
           "junina-noite": "2027-06-24T20:00:00"}  # fmt: skip


def sample(base: Path) -> Path:
    """Banco de exemplo feito com as peças do simulado, em outra pasta."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import simulado as sim

    sim.DATA, sim.HOME, sim.EQUIPE = base, base / "meu-pc", base / "equipe"
    sim.EQUIPE.mkdir(parents=True)
    dia, version = sim.dia, sim.pet and __import__("track").__version__
    s = sim.novo_banco(sim.HOME, team_id=sim.EU, team_nick="Você", pet_name="Caramelo", pet_gender="m",
                       team_share="all", news_seen=version, recap_popup=False, theme="light", steps="")  # fmt: skip
    with s.db.tx() as c:
        c.execute(
            "INSERT INTO xp_log (xp, reason, at) VALUES (1650, 'exemplo', ?)",
            (f"{dia(-200)}T09:00",),
        )
        c.execute(
            "INSERT INTO coin_log (amount, reason, at) VALUES (900, 'exemplo', ?)",
            (f"{dia(-200)}T09:00",),
        )
    for i, n in enumerate(sim.dias_uteis(24)):
        sim.feita(s, sim.FEITAS[i % len(sim.FEITAS)], n, priority=i % 3)
    for t in ("Pagar o boleto", "Responder o Bruno"):
        s.complete_task(s.create_task({"title": t, "due_date": dia(0)})["id"])
    radar = s.column_of_kind("radar")["id"]
    for t in (
        {"title": "Enviar relatório", "due_date": dia(0), "due_time": "17:00", "priority": 2, "tags": ["financeiro"],
         "checklist": [{"text": "Baixar os dados", "done": True}, {"text": "Conferir totais"}, {"text": "Enviar"}]},
        {"title": "Revisar apresentação", "due_date": dia(0), "status": "doing", "priority": 1},
        {"title": "Marcar dentista", "due_date": dia(0), "tags": ["pessoal"]},
        {"title": "Conferir as notas", "due_date": dia(2), "tags": ["mensal"]},
        {"title": "Contrato do fornecedor", "due_date": dia(3), "waiting_for": "Jurídico", "status": "waiting", "agenda": "area"},
        {"title": "Agendar reunião", "due_date": dia(6), "agenda": "area"},
        {"title": "Curso de Excel", "column_id": radar, "tags": ["estudo"]},
        {"title": "Trocar de operadora", "column_id": radar, "tags": ["casa"]},
        {"title": "Organizar as pastas do projeto", "column_id": radar},
    ):  # fmt: skip
        s.create_task(t)
    book = s.notebook_book_create("Projeto Alfa", "📘", "#4a7bd0")["id"]
    note = (
        "<h1>Reunião de início</h1><p>Combinado com a <b>Ana</b> e o <b>Bruno</b>.</p><h2>O que ficou decidido</h2>"
        "<ul><li>Entrega na sexta, com revisão na quinta</li><li>Uma página só, fácil de ler</li></ul>"
        '<h2>Próximos passos</h2><ul class="nb-check"><li data-done="1">Reunir os números</li>'
        "<li>Montar o rascunho</li><li>Pedir a opinião do time</li></ul>"
        "<table><tbody><tr><th>Etapa</th><th>Quem</th><th>Quando</th></tr><tr><td>Rascunho</td><td>Ana</td><td>terça</td></tr>"
        "<tr><td>Revisão</td><td>Bruno</td><td>quinta</td></tr></tbody></table>"
    )
    s.notebook_create("Ideias para o painel", "<p>Um gráfico por página.</p>", "💡", book)
    page = s.notebook_create("Reunião de início", note, "📝", book)["id"]
    home = s.notebook_book_create("Casa", "📗", "#3a9d6b")["id"]
    s.notebook_create("Lista de compras", "<p>Café, pão e frutas.</p>", "🛒", home)
    for item in ("rug_red", "bowl_basic"):
        s.pet_buy(item)
    sim.TeamSync(s, cache_ttl=0).join(str(sim.EQUIPE), "Você", "Equipe de exemplo")
    s.db.conn.close()
    for i, name in enumerate(sim.COLEGAS):
        sim.montar_colega(name, i, base)
    sim.arrumar_casas()
    for name, c in sim.COLEGAS.items():  # republica com a casinha pronta
        s = sim.Store(sim.Database(base / "colegas" / name / "track.db"))
        s.db.set_settings({"tickets_enabled": False})
        sim.TeamSync(s, cache_ttl=0).join(str(sim.EQUIPE), c["nick"])
        s.db.conn.close()
    (base / "pagina.txt").write_text(str(page))
    return sim.HOME


class Tab:
    """O mínimo do protocolo do Edge: abrir, rodar script e fotografar."""

    def __init__(self, ws):
        self.ws, self.n = ws, 0

    async def send(self, method, **params):
        self.n += 1
        await self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            m = json.loads(await self.ws.recv())
            if m.get("id") == self.n:
                if "error" in m:
                    raise RuntimeError(m["error"])
                return m["result"]

    async def js(self, code, wait=0.0):
        r = await self.send(
            "Runtime.evaluate", expression=code, awaitPromise=True, returnByValue=True
        )
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"])
        await asyncio.sleep(wait)
        return r["result"].get("value")

    async def size(self, w, h, scale=1.0, mobile=False):
        await self.send(
            "Emulation.setDeviceMetricsOverride",
            width=w,
            height=h,
            deviceScaleFactor=scale,
            mobile=mobile,
        )

    async def photo(self) -> Image.Image:
        data = (await self.send("Page.captureScreenshot", format="png"))["data"]
        return Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Edge:
    """Edge sem janela, com perfil temporário. Uso: async with Edge(pasta) as tab."""

    def __init__(self, folder: Path):
        self.folder, self.port = folder, free_port()

    async def __aenter__(self) -> Tab:
        args = [
            "--headless=new",
            f"--remote-debugging-port={self.port}",
            f"--user-data-dir={self.folder}",
        ]
        self.proc = subprocess.Popen(
            [EDGE, *args, "--no-first-run", "--hide-scrollbars", "about:blank"]
        )
        for _ in range(60):
            try:
                tabs = json.load(
                    urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json", timeout=2)
                )
                url = next(t["webSocketDebuggerUrl"] for t in tabs if t["type"] == "page")
                break
            except (OSError, StopIteration):
                await asyncio.sleep(0.25)
        self.ws = await websockets.connect(url, max_size=None)
        return Tab(self.ws)

    async def __aexit__(self, *_):
        try:
            await Tab(self.ws).send("Browser.close")
        except Exception:
            self.proc.terminate()
        self.proc.wait(20)


def sign(im: Image.Image, size=22, pad=16) -> Image.Image:
    """Assinatura discreta no canto de baixo."""
    im = im.convert("RGBA")
    layer = Image.new("RGBA", im.size)
    d, f = ImageDraw.Draw(layer), ImageFont.truetype("seguisb.ttf", size)
    x0, y0, x1, y1 = d.textbbox((0, 0), AUTHOR, font=f)
    w, h = x1 - x0 + pad * 2, y1 - y0 + pad * 1.3
    x, y = im.width - w - pad, im.height - h - pad
    d.rounded_rectangle((x, y, x + w, y + h), h / 2, fill=(28, 33, 53, 175))
    d.text((x + pad - x0, y + pad * 0.65 - y0), AUTHOR, font=f, fill=(255, 255, 255, 235))
    return Image.alpha_composite(im, layer).convert("RGB")


async def shoot(base: Path, port: int):
    url, page = f"http://127.0.0.1:{port}/", (base / "pagina.txt").read_text()
    async with Edge(base / "edge") as tab:
        await tab.size(W, H, 1.5)
        await tab.send("Emulation.setFocusEmulationEnabled", enabled=True)
        await tab.send("Page.navigate", url=url)
        await asyncio.sleep(5)
        clean = "document.querySelectorAll('.toast-x').forEach(b=>b.click());"
        await tab.js(clean)
        mod = ("const mod=async(n)=>import(performance.getEntriesByType('resource')"
               ".find(r=>r.name.endsWith('/'+n+'.js')).name);")  # fmt: skip
        park = lambda when, tab: (f"{CLOCK % when}(async()=>{{{mod}document.querySelector('.pk-box header>.icon-btn')?.click();"  # noqa: E731
                                  f"await (await mod('petpark')).openPark();[...document.querySelectorAll('.pk-tabs button')][{tab}].click()}})()")  # fmt: skip
        if "--epocas" in sys.argv:
            await tab.js("document.querySelector('[data-view=ranking]')?.click()", 2)
            for name, when in SEASONS.items():
                await tab.js(park(when, 1), 3)
                (await tab.photo()).save(Path(sys.argv[-1]) / f"parque-{name}.png")
            return
        steps = {
            "quadro": "document.querySelector('[data-view=board]')?.click()",
            "anotacoes": f"(async()=>{{{mod}(await mod('notebook')).openNotebookPage({page})}})()",
            "equipe": "document.querySelector('[data-view=ranking]')?.click();setTimeout(()=>[...document.querySelectorAll('button')]"
            ".find(b=>b.textContent.trim()==='Mês')?.click(),1200)",
            "casinha": f"(async()=>{{{mod}(await mod('pethouse')).openPetHouse('shop')}})()",
            "cafe": "document.querySelector('.modal .icon-btn[aria-label=Fechar]')?.click();"
            + park(PLAIN, 0),
            "parque": park(PLAIN, 1),
        }
        for name, code in steps.items():
            await tab.js(code, 3.5)
            await tab.js(clean, 0.6)
            im = sign(await tab.photo())
            im.save(IMG / f"{name}.webp", quality=84, method=6)
            print(name, im.size, (IMG / f"{name}.webp").stat().st_size // 1024, "KB")


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    port = free_port()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        base = Path(tmp)
        home = sample(base)
        env = {
            **os.environ,
            "TRACK_HOME": str(home),
            "PYTHONPATH": str(ROOT / "src"),
            "TRACK_NO_GIFT": "1",
        }
        app = subprocess.Popen([sys.executable, "-m", "track", "app", "--porta", str(port), "--sem-janela"],
                               env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # fmt: skip
        try:
            time.sleep(4)
            asyncio.run(shoot(base, port))
        finally:
            app.terminate()
            app.wait(10)


if __name__ == "__main__":
    main()
