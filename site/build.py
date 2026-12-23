"""Monta o site em site/publicar (index.html e imagens). Só precisa do Python: python site/build.py

As bibliotecas do package-lock.json são baixadas uma vez, conferidas pelo código do próprio arquivo
e guardadas em site/node_modules. Não precisa do Node.
"""

import base64
import hashlib
import io
import json
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SRC, OUT, MODULES = HERE / "src", HERE / "publicar", HERE / "node_modules"
APP = HERE.parent / "web" / "static"
# endereços do site: conferir quando o repositório público existir; vazio = o link não aparece
SITE = "https://educomunaledev.github.io/track-app/"
REPO = "https://github.com/educomunaledev/track-app"
LINKS = {
    "repo": REPO,
    "zip": f"{REPO}/releases/latest/download/Track.zip",  # baixa na hora; todo release público leva esse nome fixo
    "autor": "https://github.com/educomunaledev",
    "linkedin": "https://www.linkedin.com/in/eduardo-comunale-3454b9199/",
}
# contador de visitas do GoatCounter (grátis, sem cookies): o nome escolhido no cadastro; vazio = o site não conta nada
CONTADOR = ""
PET = ["dogart", "dogline", "dogpose", "dogtrace", "dogview", "mascot", "petground"]


def esbuild_package():
    system = {"Windows": "win32", "Linux": "linux", "Darwin": "darwin"}[platform.system()]
    arch = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"
    return f"@esbuild/{system}-{arch}"


def install(name):
    """Baixa a biblioteca na versão travada e confere o conteúdo antes de abrir."""
    lock = json.loads((HERE / "package-lock.json").read_text(encoding="utf-8"))
    info, dest = lock["packages"][f"node_modules/{name}"], MODULES / name
    mark = dest / ".versao"
    if mark.exists() and mark.read_text() == info["version"]:
        return dest
    print("Baixando", name, info["version"])
    data = urllib.request.urlopen(info["resolved"], timeout=60).read()
    if "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode() != info["integrity"]:
        raise SystemExit(f"{name}: o arquivo baixado não confere com o package-lock.json")
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for item in tar.getmembers():
            item.name = item.name.partition("/")[2]
            if item.name:
                tar.extract(item, dest, filter="data")
    mark.write_text(info["version"])
    return dest


def sync_pet():
    """Os cachorros vêm do próprio Track, para o site não ficar com desenho antigo."""
    if not APP.exists():
        return
    (SRC / "pet").mkdir(exist_ok=True)
    for name in PET:
        text = (APP / f"{name}.js").read_text(encoding="utf-8")
        if name == "mascot":  # no site ele não para quando a janela perde o foco
            text, n = re.subn(r"function setQuiet\(q\) \{", "function setQuiet(q) { return;", text)
            if n != 1:
                raise SystemExit("setQuiet mudou no mascot.js: acerte o build.py")
        (SRC / "pet" / f"{name}.js").write_text(text, encoding="utf-8", newline="\n")


def font(package, family):
    file = (
        install(f"@fontsource-variable/{package}") / "files" / f"{package}-latin-wght-normal.woff2"
    )
    data = base64.b64encode(file.read_bytes()).decode()
    return (
        f'@font-face{{font-family:"{family}";src:url(data:font/woff2;base64,{data}) format("woff2");'
        "font-weight:100 900;font-display:block}"
    )


def main():
    tool = install(esbuild_package())
    exe = tool / "esbuild.exe" if platform.system() == "Windows" else tool / "bin" / "esbuild"
    exe.chmod(0o755)
    used = ["three", "lenis"]
    for name in used:
        install(name)
    sync_pet()
    OUT.mkdir(exist_ok=True)
    js = subprocess.run(
        [exe, "src/main.js", "--bundle", "--minify", "--format=iife", "--target=es2022"]
        + ["--charset=utf8", "--legal-comments=none", "--log-level=warning", f"--define:LINKS={json.dumps(LINKS)}"],
        check=True, cwd=HERE, capture_output=True,
    ).stdout.decode("utf-8")  # fmt: skip

    # regras do app que só servem para telas que o site não tem
    skip = r"\s*\.(ph-|pk-|pl-|rc-|rw-|prog|xp-)|button\.pl"
    pet = (SRC / "pet.css").read_text(encoding="utf-8").split("\n")
    css = font("unbounded", "Unbounded Variable") + font("onest", "Onest Variable")
    css += ".mascot{display:inline-block;flex:none;line-height:0}"
    css += ".mascot svg{width:100%;height:100%;display:block;overflow:visible}"
    css += "\n".join(line for line in pet if not re.match(skip, line))
    css += (SRC / "style.css").read_text(encoding="utf-8")

    html = (SRC / "index.html").read_text(encoding="utf-8")
    html = (
        html.replace("%SITE%", SITE)
        .replace("%AUTOR%", LINKS["autor"])
        .replace("%LINKEDIN%", LINKS["linkedin"])
    )
    count = f'<script data-goatcounter="https://{CONTADOR}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>'
    note = "<span>As visitas são contadas sem cookies e sem saber quem você é.</span>"
    html = html.replace("%CONTADOR%", count if CONTADOR else "")
    html = html.replace("%AVISO%", note if CONTADOR else "")
    html = html.replace("/*CSS*/", css).replace("/*JS*/", js.replace("</script", "<\\/script"))
    (OUT / "index.html").write_text(html, encoding="utf-8", newline="\n")
    shutil.copytree(SRC / "img", OUT / "img", dirs_exist_ok=True)
    for f in (SRC / "img").glob(
        "*.webp"
    ):  # foto menor para o celular: a grande engasgava a rolagem
        with Image.open(f) as im:
            small = im.resize((1020, im.height * 1020 // im.width), Image.LANCZOS)
            small.save(OUT / "img" / f"{f.stem}-m.webp", quality=84, method=6)

    # as licenças das bibliotecas acompanham o site
    parts = []
    for name in [*used, "@fontsource-variable/onest", "@fontsource-variable/unbounded"]:
        text = (MODULES / name / "LICENSE").read_text(encoding="utf-8")
        parts.append(f"{name}\n{'=' * len(name)}\n\n{text.strip()}\n")
    (OUT / "licencas.txt").write_text("\n\n".join(parts), encoding="utf-8", newline="\n")
    print("Pronto:", OUT, f"{len(html.encode()) // 1024} KB")


if __name__ == "__main__":
    sys.exit(main())
