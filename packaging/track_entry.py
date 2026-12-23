"""Ponto de entrada do TrackApp.exe (quem a pessoa clica é o Track.exe: packaging/abertura).

Antes de carregar o resto (servidor, janela, .NET): liga com a janela de abertura,
registro da abertura e, se for o caso, instalação neste computador ou versão nova.
"""

import faulthandler
import sys

from track import early

early.trace(f"programa carregado: {sys.executable} {' '.join(sys.argv[1:])}".strip())
_fh = None
try:  # travou? em 120 s o abertura.log recebe onde cada fio estava
    _fh = open(early.log_file(), "a", encoding="utf-8")  # noqa: SIM115
    faulthandler.enable(_fh)
    faulthandler.dump_traceback_later(120, exit=False, file=_fh)
except OSError:
    pass

if "--bandeja" not in sys.argv:
    early.show_splash()

from track import updater  # noqa: E402

if updater.boot(sys.argv[1:]):
    early.trace("outra cópia assumiu; esta sai")
    sys.exit(0)

from track.desktop import main  # noqa: E402

if __name__ == "__main__":
    main(sys.argv[1:])
