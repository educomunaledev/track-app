"""Atalhos "Track" na área de trabalho e no menu Iniciar, apontando para a cópia instalada.

Usa o WScript.Shell pelo pythonnet (já carregado pela janela), como o BAI. Cada versão nova
instalada atualiza os atalhos para ela.
"""

from __future__ import annotations

import logging
from pathlib import Path

from . import APP_NAME, paths

log = logging.getLogger("track")


def _folders() -> list[Path]:
    from System import Environment  # pythonnet

    sf = Environment.SpecialFolder
    return [
        Path(str(Environment.GetFolderPath(sf.DesktopDirectory))),
        Path(str(Environment.GetFolderPath(sf.Programs))),  # menu Iniciar
    ]


def ensure(exe: Path | None = None) -> list[str]:
    """Cria/atualiza os atalhos. Devolve o que mudou (para o registro)."""
    exe = Path(exe or paths.main_exe()).resolve()
    changed: list[str] = []
    try:
        import clr  # noqa: F401
        from System import Activator, Array, Object, Type
        from System.Reflection import BindingFlags

        def invoke(obj, name, flag, *args):
            return obj.GetType().InvokeMember(
                name, flag, None, obj, Array[Object](list(args)) if args else None
            )

        shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"))
        for folder in _folders():
            if not folder.is_dir():
                continue
            link = folder / f"{APP_NAME}.lnk"
            sc = invoke(shell, "CreateShortcut", BindingFlags.InvokeMethod, str(link))
            before = (
                str(invoke(sc, "TargetPath", BindingFlags.GetProperty) or "")
                if link.exists()
                else ""
            )
            if before.lower() == str(exe).lower():
                continue
            for prop, value in (
                ("TargetPath", str(exe)),
                ("WorkingDirectory", str(exe.parent)),
                ("IconLocation", f"{exe},0"),
                ("Description", f"{APP_NAME} · to-do gamificado"),
            ):
                invoke(sc, prop, BindingFlags.SetProperty, value)
            invoke(sc, "Save", BindingFlags.InvokeMethod)
            changed.append(str(link))
    except Exception:
        log.warning("não deu para criar os atalhos", exc_info=True)
    return changed
