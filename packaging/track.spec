# -*- mode: python ; coding: utf-8 -*-
# Receita do PyInstaller para o Track.exe. Use: python scripts/build_exe.py
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_submodules

ROOT = Path(SPECPATH).parent  # noqa: F821 (SPECPATH vem do PyInstaller)

datas = [
    (str(ROOT / "web" / "index.html"), "web"),
    (str(ROOT / "web" / "static"), "web/static"),
]
hiddenimports = collect_submodules("uvicorn") + ["clr", "winreg", "pystray._win32"]
hiddenimports += ["pythoncom", "pywintypes", "win32com", "win32com.client", "win32timezone", "win32process", "win32api", "win32event"]  # Outlook
binaries = []
for pkg in ("webview", "pythonnet", "clr_loader"):  # janela própria (WebView2)
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(  # noqa: F821
    [str(ROOT / "packaging" / "track_entry.py")],
    pathex=[str(ROOT / "src")],
    datas=datas,
    binaries=binaries,
    hiddenimports=hiddenimports,
    excludes=[
        "tkinter", "matplotlib", "IPython", "jupyter", "notebook", "pytest", "numpy", "pandas",
        "scipy", "sqlalchemy", "pyarrow", "numba",
        "webview.platforms.gtk", "webview.platforms.qt", "webview.platforms.cocoa",
        "webview.platforms.android", "webview.platforms.cef",
        "pystray._xorg", "pystray._gtk", "pystray._appindicator", "pystray._darwin",
    ],
    noarchive=False,
)
pyz = PYZ(a.pure)  # noqa: F821
exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="TrackApp",  # o Track.exe é a janela de abertura (packaging/abertura)
    icon=str(ROOT / "web" / "static" / "icons" / "track.ico"),
    version=str(ROOT / "build" / "version_info.txt"),
    console=False,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="Track", upx=False)  # noqa: F821
