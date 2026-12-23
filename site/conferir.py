"""Fotografa o site montado em vários tamanhos: python site/conferir.py [pasta de saída]

Com --capa, refaz a imagem do link (site/src/img/capa.png, 1200x630).
"""

import asyncio
import functools
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from fotos import HERE, IMG, Edge

SIZES = {
    "grande": (1440, 810),
    "notebook": (1366, 650),
    "baixa": (1093, 520),
    "celular": (375, 812),
    "iphone-safari": (390, 664),  # altura que sobra com as barras do Safari
}
PLACES = {"1-topo": "0", "2-quadro": "T[1]+(m?700:B)", "3-calendario": "T[3]+(m?500:100)", "4-cachorro": "T[4]+100",
          "5-equipe": "T[5]+(m?500:180)", "6-telas": "document.querySelector('#telas').getBoundingClientRect().top+scrollY-80",
          "7-fim": "document.body.scrollHeight"}  # fmt: skip


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


async def cover(tab, url):
    """Capa do link: a abertura do site, sem botões, com o nome do autor."""
    await tab.size(1200, 630)
    await tab.send("Page.navigate", url=url)
    await asyncio.sleep(3)
    css = ("header,#day,.hero .row,.hero .fine{display:none!important}.hero .wrap{padding:0 70px!important;gap:24px!important}"
           ".hero h1{font-size:88px!important}.hero p{font-size:25px!important;max-width:19em!important}.hero .by{font-size:23px!important}")  # fmt: skip
    await tab.js(
        f"document.head.append(Object.assign(document.createElement('style'),{{textContent:{css!r}}}))",
        1.5,
    )
    (await tab.photo()).save(IMG / "capa.png", optimize=True)


async def main():
    handler = functools.partial(Quiet, directory=str(HERE / "publicar"))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        async with Edge(Path(tmp)) as tab:
            if "--capa" in sys.argv:
                return await cover(tab, url)
            out = Path(sys.argv[1])
            out.mkdir(parents=True, exist_ok=True)
            for name, (w, h) in SIZES.items():
                await tab.size(w, h, mobile=w < 760)
                await tab.send("Page.navigate", url=url)
                await asyncio.sleep(2)
                over = await tab.js("document.documentElement.scrollWidth-innerWidth")
                print(name, "sobra para o lado:", over)
                for place, y in PLACES.items():
                    code = f"(()=>{{const T=__track.tops(),m=innerWidth<760,B=innerHeight;scrollTo({{top:{y},behavior:'instant'}})}})()"
                    await tab.js(code, 1.3)
                    (await tab.photo()).save(out / f"{name}-{place}.png")
    server.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
