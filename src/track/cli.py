"""Linha de comando.

python -m track                 abre o programa (janela + bandeja)
python -m track --bandeja       abre escondido na bandeja
python -m track app --porta 8790 --sem-janela   só o servidor, para desenvolver no navegador
"""

from __future__ import annotations

import argparse
import sys


def main(argv: list[str] | None = None) -> None:
    argv = sys.argv[1:] if argv is None else argv
    if not argv or argv[0] != "app":
        from .desktop import main as desktop_main

        desktop_main(argv)
        return
    ap = argparse.ArgumentParser(prog="track app")
    ap.add_argument("--porta", type=int, default=8790)
    ap.add_argument("--sem-janela", action="store_true", help="não abre janela nem bandeja")
    args = ap.parse_args(argv[1:])

    import logging

    import uvicorn

    from .api import create_app

    logging.basicConfig(level=logging.INFO)
    app = create_app()
    app.state.scheduler.start(every=15)
    app.state.team.start()
    app.state.tickets.start()
    print(f"Track em http://127.0.0.1:{args.porta}/")
    uvicorn.run(app, host="127.0.0.1", port=args.porta, log_level="warning")


if __name__ == "__main__":
    main()
