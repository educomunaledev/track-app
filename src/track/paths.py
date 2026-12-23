r"""Onde o Track procura cada coisa, rodando pelo código-fonte ou como Track.exe.

- BUNDLE_DIR: recursos que vão dentro do programa (interface web/). Somente leitura.
- APP_DIR: a pasta do Track.exe (ou a raiz do projeto). Muda a cada versão descompactada.
- USER_DIR: %LOCALAPPDATA%\Track. Banco, backups e registros: sobrevivem à troca de versão.
  TRACK_HOME troca essa pasta (testes e desenvolvimento).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

FROZEN = bool(getattr(sys, "frozen", False))
_SOURCE_ROOT = Path(__file__).resolve().parents[2]

BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", _SOURCE_ROOT)) if FROZEN else _SOURCE_ROOT
APP_DIR = Path(sys.executable).resolve().parent if FROZEN else _SOURCE_ROOT
WEB_DIR = BUNDLE_DIR / "web"


def main_exe() -> Path:
    """O programa que a pessoa clica (Track.exe = janela de abertura; este processo é o TrackApp.exe).
    Atalhos e "abrir com o Windows" apontam para ele."""
    exe = Path(sys.executable)
    first = exe.with_name("Track.exe")
    return first if FROZEN and first.is_file() else exe


def user_dir() -> Path:
    home = os.environ.get("TRACK_HOME")
    if home:
        return Path(home)
    return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "Track"


def db_file() -> Path:
    return user_dir() / "track.db"


def backup_dir() -> Path:
    return user_dir() / "backups"


def log_dir() -> Path:
    return user_dir() / "logs"


def export_dir() -> Path:
    """Para onde vão as exportações (Excel, Word, backup .json): a pasta Downloads do usuário.

    A janela do Track (pywebview) não baixa arquivos; o servidor salva aqui e abre.
    Em testes (TRACK_HOME), fica dentro da pasta de teste.
    """
    if os.environ.get("TRACK_HOME"):
        return user_dir() / "exportacoes"
    down = Path.home() / "Downloads"
    return down if down.is_dir() else user_dir() / "exportacoes"


def documents_dir() -> Path:
    """Pasta Documentos de verdade (pode estar no OneDrive). Em testes, dentro da pasta de teste."""
    if os.environ.get("TRACK_HOME"):
        return user_dir()
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            buf = ctypes.create_unicode_buffer(wintypes.MAX_PATH)
            # CSIDL_PERSONAL = 5 (Documentos), já segue o redirecionamento para o OneDrive
            if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0 and buf.value:
                return Path(buf.value)
        except Exception:  # pragma: no cover - Windows sem shell32
            pass
    return Path.home() / "Documents"


def history_default_dir() -> Path:
    """Onde o histórico semanal é salvo se o Edu não escolher outra pasta."""
    if os.environ.get("TRACK_HOME"):
        return user_dir() / "historico"
    return documents_dir() / "Track - histórico"


def instance_file() -> Path:
    return user_dir() / "instance.json"
