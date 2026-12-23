"""Abrir o Track junto com o Windows (chave Run do usuário, sem precisar de administrador).

O valor aponta para o Track.exe em uso. Como cada versão nova fica numa pasta nova, ao abrir
o Track corrige o caminho se a opção estiver ligada (`refresh`).
"""

from __future__ import annotations

import os
import sys

from . import APP_NAME, paths

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
# o Gerenciador de Tarefas guarda aqui o liga/desliga dele (1º byte ímpar = desligado)
APPROVED_KEY = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
FLAG = "--bandeja"
BOOT = "--windows"  # foi o Windows que abriu (ao entrar na conta), e não o Track se reabrindo


def _command() -> str:
    return f'"{paths.main_exe()}" {FLAG} {BOOT}'


def _read() -> str | None:
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            return winreg.QueryValueEx(k, APP_NAME)[0]
    except (ImportError, OSError):
        return None


def _blocked() -> bool:
    """Desligado no Gerenciador de Tarefas: a chave Run continua lá, mas o Windows não abre."""
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPROVED_KEY) as k:
            value = winreg.QueryValueEx(k, APP_NAME)[0]
        return bool(value) and value[0] % 2 == 1
    except (ImportError, OSError, TypeError):
        return False


def _mine() -> bool:
    """Com TRACK_HOME (testes, simulado) não mexe: a chave é uma só, a do Track de verdade."""
    return paths.FROZEN and sys.platform == "win32" and not os.environ.get("TRACK_HOME")


def status() -> dict:
    value = _read()
    return {
        "available": _mine(),
        "enabled": value is not None and not _blocked(),
        "current": value == _command(),
    }


def _write() -> None:
    import winreg

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
        winreg.SetValueEx(k, APP_NAME, 0, winreg.REG_SZ, _command())


def _delete(key: str) -> None:
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, APP_NAME)
    except FileNotFoundError:
        pass


def set_enabled(enabled: bool) -> dict:
    if not _mine():
        return {**status(), "error": "só funciona no Track.exe"}
    if enabled:
        _write()
        if _blocked():  # a pessoa ligou aqui: vale também no Gerenciador de Tarefas
            _delete(APPROVED_KEY)
    else:
        _delete(RUN_KEY)
    return status()


def refresh() -> None:
    """Ligado mas apontando para outra pasta (versão antiga): passa a apontar para esta."""
    st = status()
    if st["available"] and st["enabled"] and not st["current"]:
        _write()
