"""Gera a versão de dois cliques do Track: dist/Track-<versão>.zip

    python scripts/build_exe.py

Requer: pip install pyinstaller
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from track import __version__  # noqa: E402

LEIA_ME = r"""Track {version} · seu to-do gamificado
=========================================

COMO USAR
1. Descompacte esta pasta num lugar fixo (ex.: Documentos\Track).
   Não rode de dentro do .zip nem da pasta Downloads.
2. Dê dois cliques em Track.exe.
3. Em Configurações, ligue "Abrir junto com o Windows" para os lembretes
   funcionarem sempre.

FECHAR
O X da janela esconde o Track na bandeja (perto do relógio), para ele
continuar lembrando você. Para fechar de vez: botão direito no ícone > Sair.

ATUALIZAR
Baixe o zip novo, descompacte numa pasta nova e abra o Track.exe novo.
Suas tarefas ficam em %LOCALAPPDATA%\Track e não se perdem.
(Feche o Track antigo pela bandeja antes.)

SE ALGO DER ERRADO
O registro fica em %LOCALAPPDATA%\Track\logs\track.log
Se o Windows avisar que o programa não é reconhecido (SmartScreen):
"Mais informações" > "Executar assim mesmo" (o Track não é assinado).

O Track roda só neste computador: nada é enviado para a internet.
"""


def version_file(path: Path) -> None:
    t = tuple(([int(x) for x in __version__.split(".")] + [0])[:4])
    path.write_text(
        f"""VSVersionInfo(
  ffi=FixedFileInfo(filevers={t}, prodvers={t}, mask=0x3f, flags=0x0, OS=0x40004,
                    fileType=0x1, subtype=0x0, date=(0, 0)),
  kids=[
    StringFileInfo([StringTable('041604B0', [
      StringStruct('CompanyName', 'Eduardo Comunale'),
      StringStruct('LegalCopyright', '© {date.today().year} Eduardo Comunale'),
      StringStruct('FileDescription', 'Track · to-do gamificado'),
      StringStruct('FileVersion', '{__version__}'),
      StringStruct('InternalName', 'Track'),
      StringStruct('OriginalFilename', 'TrackApp.exe'),
      StringStruct('ProductName', 'Track'),
      StringStruct('ProductVersion', '{__version__}')])]),
    VarFileInfo([VarStruct('Translation', [0x0416, 1200])])
  ]
)
""",
        encoding="utf-8",
    )


def build_launcher(out: Path, build: Path) -> None:
    """Track.exe = janela de abertura (C#), com o compilador que já vem no Windows."""
    src = ROOT / "packaging" / "abertura"
    info = build / "AssemblyInfo.cs"
    info.write_text(
        "using System.Reflection;\n"
        '[assembly: AssemblyTitle("Track · to-do gamificado")]\n'
        '[assembly: AssemblyProduct("Track")]\n'
        '[assembly: AssemblyCompany("Eduardo Comunale")]\n'
        f'[assembly: AssemblyCopyright("© {date.today().year} Eduardo Comunale")]\n'
        f'[assembly: AssemblyVersion("{__version__}.0")]\n'
        f'[assembly: AssemblyFileVersion("{__version__}.0")]\n'
        f'[assembly: AssemblyInformationalVersion("{__version__}")]\n',
        encoding="utf-8-sig",
    )
    net = Path(os.environ["WINDIR"]) / "Microsoft.NET" / "Framework64" / "v4.0.30319"
    subprocess.run(
        [
            str(net / "csc.exe"), "/nologo", "/target:winexe", "/optimize+", "/warnaserror+",
            "/codepage:65001", "/platform:anycpu",
            f"/out:{out / 'Track.exe'}",
            f"/win32icon:{ROOT / 'web' / 'static' / 'icons' / 'track.ico'}",
            f"/win32manifest:{src / 'app.manifest'}",
            "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll",
            str(src / "Abertura.cs"), str(info),
        ],
        check=True,
    )  # fmt: skip


def main() -> None:
    import PyInstaller.__main__

    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    version_file(build / "version_info.txt")
    PyInstaller.__main__.run(
        [
            str(ROOT / "packaging" / "track.spec"),
            "--noconfirm",
            "--clean",
            "--distpath",
            str(ROOT / "dist"),
            "--workpath",
            str(build / "pyinstaller"),
        ]
    )
    out = ROOT / "dist" / "Track"
    # o .NET da janela própria aceita carregar os componentes mesmo marcados como baixados
    (out / "TrackApp.exe.config").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n  <runtime>\n'
        '    <loadFromRemoteSources enabled="true" />\n  </runtime>\n</configuration>\n',
        encoding="utf-8",
    )
    build_launcher(out, build)
    (out / "LEIA-ME.txt").write_text(LEIA_ME.format(version=__version__), encoding="utf-8-sig")
    zpath = ROOT / "dist" / f"Track-{__version__}.zip"
    zpath.unlink(missing_ok=True)
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in out.rglob("*"):
            z.write(f, Path("Track") / f.relative_to(out))
    size = zpath.stat().st_size / 1024 / 1024
    print(f"Pronto: {zpath} ({size:.0f} MB)")
    shutil.rmtree(build / "pyinstaller", ignore_errors=True)


if __name__ == "__main__":
    main()
