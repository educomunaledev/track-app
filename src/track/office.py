"""Exportar para Excel (.xlsx) e Word (.docx) sem bibliotecas externas.

Os dois formatos são arquivos .zip com XML dentro; aqui só montamos o mínimo que o Office
abre sem reclamar (planilha com cabeçalho fixo e filtro; documento com títulos e tabelas).
"""

from __future__ import annotations

import re
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path
from xml.sax.saxutils import escape

PRIO = {0: "Baixa", 1: "Normal", 2: "Alta"}
AGENDA = {"me": "Minha", "area": "Área"}
_BAD = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff￾￿]")


def _x(text: object) -> str:
    return escape(_BAD.sub("", "" if text is None else str(text)))


def br_date(s: str | None) -> str:
    if not s:
        return ""
    try:
        if len(s) > 10:
            return datetime.fromisoformat(s).strftime("%d/%m/%Y %H:%M")
        return datetime.fromisoformat(s).strftime("%d/%m/%Y")
    except ValueError:
        return s


# ------------------------------------------------------------------ semanas (domingo a sábado)
def week_start(d: date) -> date:
    """Domingo da semana de `d` (a semana do Track começa no domingo)."""
    return d - timedelta(days=(d.weekday() + 1) % 7)


def week_label(start: date) -> str:
    end = start + timedelta(days=6)
    return f"{start:%d/%m} a {end:%d/%m/%Y}"


def done_week(t: dict) -> date | None:
    c = t.get("completed_at")
    return week_start(date.fromisoformat(c[:10])) if c else None


def by_week(tasks: list[dict]) -> list[tuple[date, list[dict]]]:
    """Concluídas agrupadas por semana, da mais recente para a mais antiga."""
    weeks: dict[date, list[dict]] = {}
    for t in tasks:
        w = done_week(t)
        if w:
            weeks.setdefault(w, []).append(t)
    return sorted(weeks.items(), reverse=True)


# ------------------------------------------------------------------ linhas das tarefas
HEADERS = [
    ("Tarefa", 46),
    ("Situação", 13),
    ("Agenda", 9),
    ("Prioridade", 11),
    ("Prazo", 17),
    ("Dia para fazer", 14),
    ("Concluída em", 17),
    ("Semana", 19),
    ("Etiquetas", 18),
    ("Aguardando", 20),
    ("Checklist", 10),
    ("Tempo (min)", 11),
    ("XP", 6),
    ("Notas", 50),
]


def task_row(t: dict, status: str) -> list:
    due = br_date(t.get("due_date"))
    if due and t.get("due_time"):
        due += f" {t['due_time']}"
    check = t.get("checklist") or []
    waiting = ""
    if t.get("waiting_since"):
        waiting = f"{t.get('waiting_for') or 'alguém'} desde {br_date(t['waiting_since'])}"
    return [
        t.get("title", ""),
        status,
        AGENDA.get(t.get("agenda"), ""),
        PRIO.get(t.get("priority"), ""),
        due,
        br_date(t.get("plan_date")),
        br_date(t.get("completed_at")),
        week_label(done_week(t)) if t.get("completed_at") else "",
        ", ".join("#" + g["name"] for g in t.get("tags") or []),
        waiting,
        f"{sum(1 for i in check if i.get('done'))}/{len(check)}" if check else "",
        round((t.get("time_spent") or 0) / 60) or "",
        int(t.get("xp") or 0) if t.get("completed_at") else "",
        _notes(t),
    ]


def _notes(t: dict) -> str:
    """Anotações + o comentário da conclusão, se tiver."""
    done = f"Comentário ao concluir: {t['done_note']}" if t.get("done_note") else ""
    return "\n\n".join(x for x in (t.get("notes") or "", done) if x)


def _period(rep: dict) -> str:
    if rep.get("period_label"):
        return rep["period_label"]
    return (
        f"concluídas dos últimos {rep['days']} dias" if rep.get("days") else "todas as concluídas"
    )


# ------------------------------------------------------------------ Excel
_CT_XLSX = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
{sheets}
</Types>"""
_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="{target}"/>
</Relationships>"""
_STYLES_XLSX = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF3B3F99"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5B5FC7"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""


def _col(n: int) -> str:
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _cell(ref: str, v: object, style: int) -> str:
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return f'<c r="{ref}" s="{style}"><v>{v}</v></c>'
    return (
        f'<c r="{ref}" t="inlineStr" s="{style}"><is><t xml:space="preserve">{_x(v)}</t></is></c>'
    )


def _sheet(headers: list[tuple[str, int]], rows: list[list], table: bool = True) -> str:
    cols = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>'
        for i, (_, w) in enumerate(headers)
    )
    out = []
    if table:
        out.append(
            '<row r="1">'
            + "".join(_cell(f"{_col(i)}1", n, 1) for i, (n, _) in enumerate(headers))
            + "</row>"
        )
    start = 2 if table else 1
    for r, row in enumerate(rows, start=start):
        style = 3 if not table and r == 1 else (2 if table else 0)
        out.append(
            f'<row r="{r}">'
            + "".join(_cell(f"{_col(i)}{r}", v, style) for i, v in enumerate(row) if v != "")
            + "</row>"
        )
    views = (
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" '
        'activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        if table
        else '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
    )
    last = max(1, len(rows) + 1)
    filt = f'<autoFilter ref="A1:{_col(len(headers) - 1)}{last}"/>' if table and rows else ""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f"{views}<cols>{cols}</cols><sheetData>{''.join(out)}</sheetData>{filt}</worksheet>"
    )


WEEK_HEADERS = [
    ("Semana", 22),
    ("Concluídas", 12),
    ("No prazo", 10),
    ("XP", 8),
    ("Tarefas", 110),
]


def week_rows(done: list[dict]) -> list[list]:
    rows = []
    for start, tasks in by_week(done):
        tasks = sorted(tasks, key=lambda t: t["completed_at"])
        on_time = sum(
            1 for t in tasks if t.get("due_date") and t["completed_at"][:10] <= t["due_date"]
        )
        rows.append(
            [
                week_label(start),
                len(tasks),
                on_time,
                sum(int(t.get("xp") or 0) for t in tasks),
                " · ".join(t.get("title", "") for t in tasks),
            ]
        )
    return rows


def write_xlsx(path: Path, rep: dict, title: str = "Track · relatório de tarefas") -> Path:
    groups = rep["groups"]
    st = rep["stats"]
    stats = [
        ("Em aberto", st.get("open")),
        ("Atrasadas", st.get("late")),
        ("Concluídas no período", st.get("done")),
        ("Entregues no prazo", st.get("on_time")),
        ("XP ganho no período", st.get("xp")),
    ]
    resumo = [
        [title],
        ["Gerado em", br_date(rep["generated_at"])],
        ["Período", _period(rep)],
        [],
        *([[f"{g['name']}", len(g["tasks"])] for g in groups] if len(groups) > 1 else []),
        [],
        *[[k, v] for k, v in stats if v is not None],
    ]
    sheets = [("Resumo", _sheet([("", 28), ("", 40)], resumo, table=False))]
    done = next((g["tasks"] for g in groups if g["key"] == "done"), [])
    if done:
        sheets.append(("Por semana", _sheet(WEEK_HEADERS, week_rows(done))))
    if len(groups) > 1:
        tudo = [task_row(t, g["name"]) for g in groups if g["key"] != "waiting" for t in g["tasks"]]
        sheets.append(("Tudo", _sheet(HEADERS, tudo)))
    for g in groups:
        sheets.append((g["name"], _sheet(HEADERS, [task_row(t, g["name"]) for t in g["tasks"]])))

    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            _CT_XLSX.format(
                sheets="".join(
                    f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
                    'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                    for i in range(1, len(sheets) + 1)
                )
            ),
        )
        z.writestr("_rels/.rels", _RELS.format(target="xl/workbook.xml"))
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            + "".join(
                f'<sheet name="{_x(n)}" sheetId="{i}" r:id="rId{i}"/>'
                for i, (n, _) in enumerate(sheets, start=1)
            )
            + "</sheets></workbook>",
        )
        z.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(
                f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                f'relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
                for i in range(1, len(sheets) + 1)
            )
            + f'<Relationship Id="rId{len(sheets) + 1}" Type="http://schemas.openxmlformats.org/'
            'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        )
        z.writestr("xl/styles.xml", _STYLES_XLSX)
        for i, (_, xml) in enumerate(sheets, start=1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", xml)
    return path


# ------------------------------------------------------------------ Word
_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_CT_DOCX = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>"""
_STYLES_DOCX = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="{_W}"><w:docDefaults><w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="pt-BR"/>
</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="3B3F99"/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>
<w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:color w:val="3B3F99"/><w:sz w:val="40"/></w:rPr></w:style>
</w:styles>"""


def _run(text: str, bold: bool = False, color: str | None = None, size: int | None = None) -> str:
    props = ("<w:b/>" if bold else "") + (f'<w:color w:val="{color}"/>' if color else "")
    props += f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>' if size else ""
    rpr = f"<w:rPr>{props}</w:rPr>" if props else ""
    return f'<w:r>{rpr}<w:t xml:space="preserve">{_x(text)}</w:t></w:r>'


def _p(*runs: str, style: str | None = None) -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f"<w:p>{ppr}{''.join(runs)}</w:p>"


def _table(headers: list[tuple[str, int]], rows: list[list[list[str]]]) -> str:
    """rows: cada célula é uma lista de parágrafos já montados."""
    borders = "".join(
        f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="D0D3E2"/>'
        for s in ("top", "left", "bottom", "right", "insideH", "insideV")
    )
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for _, w in headers)
    head = (
        "<w:tr><w:trPr><w:tblHeader/></w:trPr>"
        + "".join(
            f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="5B5FC7"/></w:tcPr>'
            f"{_p(_run(n, True, 'FFFFFF', 18))}</w:tc>"
            for n, w in headers
        )
        + "</w:tr>"
    )
    body = []
    for i, row in enumerate(rows):
        fill = '<w:shd w:val="clear" w:color="auto" w:fill="F4F5FB"/>' if i % 2 else ""
        body.append(
            "<w:tr><w:trPr><w:cantSplit/></w:trPr>"
            + "".join(
                f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>{fill}</w:tcPr>{"".join(cell) or _p()}</w:tc>'
                for (_, w), cell in zip(headers, row, strict=False)
            )
            + "</w:tr>"
        )
    return (
        f'<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>{borders}</w:tblBorders>'
        '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="90" w:type="dxa"/>'
        '<w:bottom w:w="40" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr>'
        f"<w:tblGrid>{grid}</w:tblGrid>{head}{''.join(body)}</w:tbl>"
    )


def _task_cells(t: dict, done: bool) -> list[list[str]]:
    title = [_p(_run(t.get("title", ""), True))]
    extra = []
    if t.get("tags"):
        extra.append(", ".join("#" + g["name"] for g in t["tags"]))
    if t.get("waiting_since"):
        extra.append(
            f"aguardando {t.get('waiting_for') or 'alguém'} desde {br_date(t['waiting_since'])}"
        )
    if extra:
        title.append(_p(_run(" · ".join(extra), color="6B7080", size=17)))
    if t.get("notes"):
        for line in str(t["notes"]).splitlines()[:6]:
            if line.strip():
                title.append(_p(_run(line, color="6B7080", size=17)))
    if t.get("done_note"):
        text = " ".join(str(t["done_note"]).split())
        title.append(_p(_run(f"Comentário: {text}", color="6B7080", size=17)))
    due = br_date(t.get("due_date"))
    if due and t.get("due_time"):
        due += f" {t['due_time']}"
    when = br_date(t.get("completed_at")) if done else br_date(t.get("plan_date"))
    return [
        title,
        [_p(_run(due))],
        [_p(_run(when))],
        [_p(_run(AGENDA.get(t.get("agenda"), "")))],
        [_p(_run(PRIO.get(t.get("priority"), "")))],
    ]


def write_docx(path: Path, rep: dict, title: str = "Relatório do Track") -> Path:
    st = rep["stats"]
    opened = (
        f"{st['open']} em aberto ({st['late']} atrasada(s)) · "
        if st.get("open") is not None
        else ""
    )
    parts = [
        _p(_run(title), style="Title"),
        _p(_run(f"Gerado em {br_date(rep['generated_at'])} · {_period(rep)}", color="6B7080")),
        _p(
            _run("Resumo: ", True),
            _run(
                f"{opened}{st['done']} concluída(s) no período"
                f" · {st['on_time']} no prazo · {st['xp']} XP"
            ),
        ),
    ]
    for g in rep["groups"]:
        done = g["key"] == "done"
        parts.append(_p(_run(f"{g['emoji']} {g['name']} ({len(g['tasks'])})"), style="Heading1"))
        if not g["tasks"]:
            parts.append(_p(_run("Nada aqui.", color="6B7080")))
            continue
        headers = [
            ("Tarefa", 4700),
            ("Prazo", 1500),
            ("Concluída em" if done else "Dia p/ fazer", 1500),
            ("Agenda", 1000),
            ("Prioridade", 1300),
        ]
        if not done:
            parts.append(_table(headers, [_task_cells(t, done) for t in g["tasks"]]))
            continue
        for start, tasks in by_week(g["tasks"]):
            parts.append(
                _p(
                    _run(
                        f"Semana de {week_label(start)} · {len(tasks)} concluída(s)", True, "3B3F99"
                    )
                )
            )
            parts.append(_table(headers, [_task_cells(t, done) for t in tasks]))
    sect = (
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="850" '
        'w:bottom="1000" w:left="850" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr>'
    )
    doc = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{_W}">'
        f"<w:body>{''.join(parts)}{sect}</w:body></w:document>"
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", _CT_DOCX)
        z.writestr("_rels/.rels", _RELS.format(target="word/document.xml"))
        z.writestr(
            "word/_rels/document.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
            'relationships/styles" Target="styles.xml"/></Relationships>',
        )
        z.writestr("word/styles.xml", _STYLES_DOCX)
        z.writestr("word/document.xml", doc)
    return path
