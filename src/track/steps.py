"""Primeiros passos (0.8.17): o que falta configurar, só para quem está começando.

Quem liga é o db._seed(), quando o banco nasce ("card"); atualização nunca liga, e a tela só pode
encolher para "list" (sem o cartão no Quadro, só em Configurações). Cada passo se marca sozinho pela
configuração de verdade; `steps_ok` guarda o que a pessoa conferiu ou disse que não precisa.

O dono (team.OWNER) vê outra coisa, "Equipe: o que falta". Os outros admins não veem.
"""

from . import team as tm


def _items(st: dict, auto: bool) -> list[dict]:
    ok, lead = set(st.get("steps_ok") or []), st.get("steps_lead")
    real = [
        ("lead", lead is not None),
        ("team", bool(st.get("team_dir"))),
        ("tickets", bool(st.get("tickets_enabled") and st.get("tickets_path") and st.get("tickets_name"))),
        ("autostart", auto),
        ("alerts", False),
        ("outlook", bool(st.get("outlook_enabled"))),
    ]  # fmt: skip
    if lead:
        real.insert(2, ("strip", bool(st.get("team_dir") and st.get("team_strip"))))
    return [{"id": k, "done": done or k in ok, "skipped": not done and k in ok} for k, done in real]


def owner(st: dict) -> bool:
    return bool(tm.OWNER and st.get("team_dir") and st.get("team_id") == tm.OWNER)


def status(st: dict, auto: bool) -> dict | None:
    """Vai em /api/state. None = a pessoa já usava o Track (ou é outro admin): não aparece nada."""
    new, boss = st.get("steps") in ("card", "list"), owner(st)
    if not new and not boss:
        return None
    return {"card": st.get("steps") == "card", "lead": st.get("steps_lead"),
            "items": _items(st, auto) if new else [], "owner": boss}  # fmt: skip


def pending(st: dict, team) -> list[dict]:
    """Para o dono: quem da equipe ainda está sem o nome na lista de chamados ou com eles desligados."""
    if not owner(st):
        return []
    ok = set(st.get("steps_ok") or [])
    return [{"id": p["id"], "nick": p["nick"], "need": "on" if p["name"] else "name"}
            for p in team.ticket_team()["team"]
            if (not p["name"] or p["on"] is False) and f"p:{p['id']}" not in ok]  # fmt: skip


def clean(data: dict, st: dict) -> None:
    """O que a tela pode gravar (PATCH /api/settings)."""
    if "steps" in data and not (st.get("steps") and data["steps"] == "list"):
        data.pop("steps")  # nunca liga de novo nem aparece para quem já usava
    if "steps_lead" in data:
        data["steps_lead"] = bool(data["steps_lead"])
    if "steps_ok" in data:
        got = data["steps_ok"] if isinstance(data["steps_ok"], list) else []
        data["steps_ok"] = list(dict.fromkeys(str(x)[:40] for x in got))[:200]
