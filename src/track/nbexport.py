"""Exportar páginas do Caderno: Word, Excel, PowerPoint, CSV, HTML, Markdown e texto.

Sem bibliotecas: os arquivos do Office são zips de XML montados aqui (como em office.py).
A tela manda as páginas já "desmontadas" em blocos (ela tem o HTML e transforma os desenhos
em PNG), então este módulo não lê HTML:

    {"format": "docx", "name": "Reunião", "pages": [{"title": ..., "icon": ..., "blocks": [...]}]}

Blocos:  {"t": "h", "level": 1-4, "runs": [...]}   {"t": "p", "runs": [...], "align": "center"}
         {"t": "quote", "runs"}   {"t": "code", "text"}   {"t": "hr"}
         {"t": "li", "kind": "ul" | "ol" | "check", "depth": 0.., "n": 1.., "done": bool, "runs"}
         {"t": "table", "rows": [[{"text", "head": bool, "bg": "#rrggbb"?}]]}
         {"t": "img", "src": "data:image/png;base64,...", "w": px, "h": px}
Trecho (run): {"text", "b", "i", "u", "s", "color": "#rrggbb", "bg": "#rrggbb"}  ("\\n" = quebra)
"""

from __future__ import annotations

import base64
import csv
import html
import io
import re
import zipfile
from datetime import datetime
from pathlib import Path

from .office import _STYLES_XLSX, _col, _x
from .store import Invalid

FORMATS = {"docx", "xlsx", "pptx", "csv", "html", "md", "txt"}
MAX_IMG = 12_000_000  # bytes de uma imagem (base64 decodificado)


class ExportError(Invalid):
    pass


# ------------------------------------------------------------------ comum
def export(data: dict, folder: Path) -> Path:
    fmt = str(data.get("format") or "")
    if fmt not in FORMATS:
        raise ExportError("formato inválido")
    pages = [p for p in data.get("pages") or [] if isinstance(p, dict)]
    if not pages:
        raise ExportError("nada para exportar")
    name = safe_name(str(data.get("name") or pages[0].get("title") or "Caderno"))
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d %Hh%M")
    path = folder / f"{name} {stamp}.{fmt}"
    WRITERS[fmt](path, pages, str(data.get("name") or ""))
    return path


def safe_name(s: str) -> str:
    s = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", s).strip(" .")
    return (s or "Caderno")[:80]


def text_of(runs: list[dict] | None) -> str:
    return "".join(str(r.get("text", "")) for r in runs or [])


def blocks(page: dict) -> list[dict]:
    return [b for b in page.get("blocks") or [] if isinstance(b, dict)]


def _hex(c: object) -> str | None:
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(c or ""))
    return m.group(1).upper() if m else None


def _html_bg(c: dict) -> str:
    return f' style="background:#{_hex(c["bg"])}"' if _hex(c.get("bg")) else ""


def image(src: str) -> tuple[str, bytes] | None:
    """('png' | 'jpeg', bytes) de um data: URL; None se não for imagem aceita."""
    m = re.match(r"data:image/(png|jpe?g|gif);base64,(.+)", str(src or ""), re.S)
    if not m:
        return None
    try:
        raw = base64.b64decode(m.group(2), validate=False)
    except ValueError:
        return None
    if not raw or len(raw) > MAX_IMG:
        return None
    ext = {"jpg": "jpeg"}.get(m.group(1), m.group(1))
    return ext, raw


def li_prefix(b: dict) -> str:
    kind = b.get("kind")
    if kind == "check":
        return "☑ " if b.get("done") else "☐ "
    if kind == "ol":
        return f"{int(b.get('n') or 1)}. "
    return "• "


def table_rows(b: dict) -> list[list[str]]:
    return [
        [str(c.get("text", "")) for c in row if isinstance(c, dict)] for row in b.get("rows") or []
    ]


NUM = re.compile(r"-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?")


def as_number(s: str) -> float | int | None:
    """Número no jeito brasileiro (1.234,56) vira número de verdade no Excel."""
    t = s.strip().replace("R$", "").replace("%", "").strip()
    if not t or not NUM.fullmatch(t):
        return None
    v = float(t.replace(".", "").replace(",", "."))
    if s.strip().endswith("%"):
        return v / 100
    return int(v) if v.is_integer() and "," not in t else v


def lines(page: dict) -> list[list[str]]:
    """A página como linhas (texto numa coluna; tabela em várias). Usado no CSV e no Excel."""
    out: list[list[str]] = []
    for b in blocks(page):
        t = b.get("t")
        if t == "table":
            if out and out[-1]:
                out.append([])
            out.extend(table_rows(b))
            out.append([])
        elif t == "li":
            out.append(["   " * int(b.get("depth") or 0) + li_prefix(b) + text_of(b.get("runs"))])
        elif t in ("h", "p", "quote"):
            txt = text_of(b.get("runs")).strip()
            if txt:
                out.append([txt])
        elif t == "code":
            out.extend([[ln] for ln in str(b.get("text", "")).split("\n")])
        elif t == "img":
            out.append(["[imagem]"])
    while out and not out[-1]:
        out.pop()
    return out


# ------------------------------------------------------------------ texto, Markdown, HTML, CSV
def write_txt(path: Path, pages: list[dict], _name: str) -> None:
    parts = []
    for p in pages:
        out = [
            p.get("title") or "Sem título",
            "=" * max(3, len(p.get("title") or "Sem título")),
            "",
        ]
        for b in blocks(p):
            t = b.get("t")
            if t == "table":
                out.extend(" | ".join(r) for r in table_rows(b))
                out.append("")
            elif t == "hr":
                out.append("-" * 40)
            elif t == "img":
                out.append("[imagem]")
            elif t == "li":
                out.append("  " * int(b.get("depth") or 0) + li_prefix(b) + text_of(b.get("runs")))
            elif t == "code":
                out.append(str(b.get("text", "")))
            else:
                txt = text_of(b.get("runs"))
                out.append(txt.upper() if t == "h" and b.get("level") == 1 else txt)
                if t == "h":
                    out.append("")
        parts.append("\n".join(out).strip())
    path.write_text("\n\n\n".join(parts) + "\n", "utf-8-sig")


def _md_runs(runs: list[dict] | None) -> str:
    out = []
    for r in runs or []:
        t = str(r.get("text", ""))
        if not t.strip():
            out.append(t.replace("\n", "  \n"))
            continue
        lead, core, tail = re.match(r"(\s*)(.*?)(\s*)$", t, re.S).groups()
        core = re.sub(r"([\\`*_\[\]|])", r"\\\1", core).replace("\n", "  \n")
        if r.get("s"):
            core = f"~~{core}~~"
        if r.get("i"):
            core = f"*{core}*"
        if r.get("b"):
            core = f"**{core}**"
        if r.get("bg"):
            core = f"=={core}=="
        out.append(lead + core + tail)
    return "".join(out)


def write_md(path: Path, pages: list[dict], _name: str) -> None:
    parts = []
    for p in pages:
        out = [f"# {p.get('title') or 'Sem título'}", ""]
        prev = ""
        for b in blocks(p):
            t = b.get("t")
            if prev == "li" and t != "li":
                out.append("")  # sem a linha em branco, o que vem depois "gruda" na lista
            prev = t
            if t == "h":
                out += [
                    "",
                    "#" * min(6, int(b.get("level") or 1) + 1) + " " + _md_runs(b.get("runs")),
                    "",
                ]
            elif t == "p":
                out += [_md_runs(b.get("runs")), ""]
            elif t == "quote":
                out += ["> " + _md_runs(b.get("runs")), ""]
            elif t == "code":
                out += ["```", str(b.get("text", "")), "```", ""]
            elif t == "hr":
                out += ["---", ""]
            elif t == "li":
                pre = {
                    "check": "- [x] " if b.get("done") else "- [ ] ",
                    "ol": f"{int(b.get('n') or 1)}. ",
                }.get(b.get("kind"), "- ")
                out.append("    " * int(b.get("depth") or 0) + pre + _md_runs(b.get("runs")))
            elif t == "table":
                rows = table_rows(b)
                if rows:
                    width = max(len(r) for r in rows)
                    rows = [r + [""] * (width - len(r)) for r in rows]
                    cell = lambda s: s.replace("|", "\\|").replace("\n", " ")  # noqa: E731
                    out += [
                        "",
                        "| " + " | ".join(cell(c) for c in rows[0]) + " |",
                        "|" + " --- |" * width,
                    ]
                    out += ["| " + " | ".join(cell(c) for c in r) + " |" for r in rows[1:]]
                    out.append("")
            elif t == "img" and image(b.get("src", "")):
                out += [f"![imagem]({b['src']})", ""]
        parts.append(re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip())
    path.write_text("\n\n---\n\n".join(parts) + "\n", "utf-8")


def _html_runs(runs: list[dict] | None) -> str:
    out = []
    for r in runs or []:
        t = html.escape(str(r.get("text", ""))).replace("\n", "<br>")
        if r.get("b"):
            t = f"<b>{t}</b>"
        if r.get("i"):
            t = f"<i>{t}</i>"
        if r.get("u"):
            t = f"<u>{t}</u>"
        if r.get("s"):
            t = f"<s>{t}</s>"
        style = []
        if _hex(r.get("color")):
            style.append(f"color:#{_hex(r['color'])}")
        if _hex(r.get("bg")):
            style.append(f"background:#{_hex(r['bg'])}")
        out.append(f'<span style="{";".join(style)}">{t}</span>' if style else t)
    return "".join(out)


def write_html(path: Path, pages: list[dict], name: str) -> None:
    body = []
    for p in pages:
        body.append(f"<section><h1>{html.escape(p.get('title') or 'Sem título')}</h1>")
        stack: list[str] = []  # listas abertas

        def close_lists(depth: int = -1, stack: list[str] = stack) -> None:
            while len(stack) > depth + 1:
                body.append(f"</{stack.pop()}>")

        for b in blocks(p):
            t = b.get("t")
            if t == "li":
                d = int(b.get("depth") or 0)
                tag = "ol" if b.get("kind") == "ol" else "ul"
                close_lists(d)
                while len(stack) <= d:
                    cls = ' class="check"' if b.get("kind") == "check" else ""
                    body.append(f"<{tag}{cls}>")
                    stack.append(tag)
                box = ("☑ " if b.get("done") else "☐ ") if b.get("kind") == "check" else ""
                done = ' class="done"' if b.get("done") else ""
                body.append(f"<li{done}>{box}{_html_runs(b.get('runs'))}</li>")
                continue
            close_lists()
            align = (
                f' style="text-align:{b["align"]}"' if b.get("align") in ("center", "right") else ""
            )
            if t == "h":
                lv = min(4, int(b.get("level") or 1) + 1)
                body.append(f"<h{lv}{align}>{_html_runs(b.get('runs'))}</h{lv}>")
            elif t == "p":
                body.append(f"<p{align}>{_html_runs(b.get('runs')) or '&nbsp;'}</p>")
            elif t == "quote":
                body.append(f"<blockquote>{_html_runs(b.get('runs'))}</blockquote>")
            elif t == "code":
                body.append(f"<pre>{html.escape(str(b.get('text', '')))}</pre>")
            elif t == "hr":
                body.append("<hr>")
            elif t == "table":
                rows = "".join(
                    "<tr>" + "".join(
                        f"<{'th' if c.get('head') else 'td'}{_html_bg(c)}>{html.escape(str(c.get('text', ''))).replace(chr(10), '<br>')}"
                        f"</{'th' if c.get('head') else 'td'}>"
                        for c in row if isinstance(c, dict)
                    ) + "</tr>"
                    for row in b.get("rows") or []
                )  # fmt: skip
                body.append(f"<table>{rows}</table>")
            elif t == "img" and image(b.get("src", "")):
                body.append(f'<p><img src="{html.escape(b["src"], quote=True)}" alt=""></p>')
        close_lists()
        body.append("</section>")
    title = html.escape(name or pages[0].get("title") or "Caderno")
    path.write_text(
        f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>{title}</title>
<style>body{{font-family:Segoe UI,Calibri,sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#222;line-height:1.5}}
h1{{color:#3b3f99;border-bottom:2px solid #e3e5f5;padding-bottom:6px}}h2,h3,h4{{color:#3b3f99}}
table{{border-collapse:collapse;margin:10px 0;width:100%}}td,th{{border:1px solid #ccd;padding:5px 8px;text-align:left;vertical-align:top}}
th{{background:#eef0fb}}blockquote{{border-left:4px solid #c7cbef;margin:8px 0;padding:4px 12px;color:#555}}
pre{{background:#f4f4f8;padding:10px;border-radius:6px;overflow:auto}}img{{max-width:100%}}ul.check{{list-style:none;padding-left:18px}}
li.done{{color:#888;text-decoration:line-through}}section+section{{margin-top:48px}}
@media print{{section+section{{page-break-before:always}}}}</style></head><body>{"".join(body)}</body></html>""",
        "utf-8",
    )


def write_csv(path: Path, pages: list[dict], _name: str) -> None:
    buf = io.StringIO()
    w = csv.writer(
        buf, delimiter=";", lineterminator="\r\n"
    )  # ";" é o que o Excel em português abre certo
    for i, p in enumerate(pages):
        if len(pages) > 1:
            if i:
                w.writerow([])
            w.writerow([p.get("title") or "Sem título"])
        for row in lines(p):
            w.writerow(row)
    path.write_text(buf.getvalue(), "utf-8-sig")


# ------------------------------------------------------------------ Excel (uma aba por página)
def _xcell(ref: str, v: object, style: int) -> str:
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return f'<c r="{ref}" s="{style}"><v>{v}</v></c>'
    return (
        f'<c r="{ref}" t="inlineStr" s="{style}"><is><t xml:space="preserve">{_x(v)}</t></is></c>'
    )


def _xlsx_fills(pages: list[dict]) -> list[str]:
    """Cores de fundo usadas nas tabelas (cada uma vira dois estilos: célula e cabeçalho)."""
    out: dict[str, None] = {}
    for p in pages:
        for b in blocks(p):
            for row in (b.get("rows") or []) if b.get("t") == "table" else []:
                for c in row:
                    if isinstance(c, dict) and _hex(c.get("bg")):
                        out[_hex(c["bg"])] = None
    return list(out)


def _xlsx_styles(fills: list[str]) -> str:
    """Estilos do Excel + os das cores: célula = 4 + 2i, cabeçalho = 5 + 2i."""
    if not fills:
        return _STYLES_XLSX
    s = _STYLES_XLSX.replace(
        '<fonts count="3">', '<fonts count="4">').replace(
        "</fonts>", '<font><b/><sz val="11"/><color rgb="FF222222"/><name val="Calibri"/></font></fonts>')  # fmt: skip
    s = s.replace('<fills count="3">', f'<fills count="{3 + len(fills)}">').replace(
        "</fills>",
        "".join(
            f'<fill><patternFill patternType="solid"><fgColor rgb="FF{c}"/><bgColor indexed="64"/></patternFill></fill>'
            for c in fills
        )
        + "</fills>",
    )
    xf = '<xf numFmtId="0" fontId="{}" fillId="{}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
    return s.replace('<cellXfs count="4">', f'<cellXfs count="{4 + 2 * len(fills)}">').replace(
        "</cellXfs>",
        "".join(xf.format(0, 3 + i) + xf.format(3, 3 + i) for i in range(len(fills)))
        + "</cellXfs>",
    )


def _xlsx_sheet(page: dict, fills: list[str]) -> str:
    rows_xml = [f'<row r="1">{_xcell("A1", page.get("title") or "Sem título", 3)}</row>']
    r = 3
    widths: dict[int, int] = {0: 14}
    for b in blocks(page):
        t = b.get("t")
        if t == "table":
            for row in b.get("rows") or []:
                cells = []
                for ci, c in enumerate(x for x in row if isinstance(x, dict)):
                    text = str(c.get("text", ""))
                    head = bool(c.get("head"))
                    num = None if head else as_number(text)
                    widths[ci] = max(
                        widths.get(ci, 10), min(60, max(len(s) for s in text.split("\n")) + 2)
                    )
                    bg = _hex(c.get("bg"))
                    style = 4 + 2 * fills.index(bg) + head if bg else (1 if head else 2)
                    cells.append(_xcell(f"{_col(ci)}{r}", num if num is not None else text, style))
                rows_xml.append(f'<row r="{r}">{"".join(cells)}</row>')
                r += 1
            r += 1
            continue
        if t == "li":
            text = "   " * int(b.get("depth") or 0) + li_prefix(b) + text_of(b.get("runs"))
        elif t == "code":
            text = str(b.get("text", ""))
        elif t == "img":
            text = "[imagem: veja no Word ou PowerPoint]"
        elif t == "hr":
            r += 1
            continue
        else:
            text = text_of(b.get("runs")).strip()
        if not text:
            continue
        style = 3 if t == "h" else 0
        widths[0] = max(widths[0], min(90, len(text) + 2))
        rows_xml.append(f'<row r="{r}">{_xcell(f"A{r}", text, style)}</row>')
        r += 1
    cols = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>'
        for i, w in sorted(widths.items())
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetViews><sheetView workbookViewId="0"/></sheetViews><cols>{cols}</cols>'
        f"<sheetData>{''.join(rows_xml)}</sheetData></worksheet>"
    )


def _sheet_names(pages: list[dict]) -> list[str]:
    names, seen = [], set()
    for i, p in enumerate(pages, start=1):
        base = (
            re.sub(r"[\[\]:*?/\\]", " ", p.get("title") or f"Página {i}").strip()[:28]
            or f"Página {i}"
        )
        n, k = base, 2
        while n.lower() in seen:
            n = f"{base[:25]} ({k})"
            k += 1
        seen.add(n.lower())
        names.append(n)
    return names


def write_xlsx(path: Path, pages: list[dict], _name: str) -> None:
    names = _sheet_names(pages)
    n = len(pages)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + "".join(
                f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
                'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                for i in range(1, n + 1)
            )
            + "</Types>",
        )
        z.writestr("_rels/.rels", _rels([("officeDocument", "xl/workbook.xml")]))
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            + "".join(
                f'<sheet name="{_x(nm)}" sheetId="{i}" r:id="rId{i}"/>'
                for i, nm in enumerate(names, start=1)
            )
            + "</sheets></workbook>",
        )
        z.writestr(
            "xl/_rels/workbook.xml.rels",
            _rels(
                [("worksheet", f"worksheets/sheet{i}.xml") for i in range(1, n + 1)]
                + [("styles", "styles.xml")]
            ),
        )
        fills = _xlsx_fills(pages)
        z.writestr("xl/styles.xml", _xlsx_styles(fills))
        for i, p in enumerate(pages, start=1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", _xlsx_sheet(p, fills))


def _rels(items: list[tuple[str, str]], start: int = 1) -> str:
    base = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + "".join(
            f'<Relationship Id="rId{i}" Type="{base}{kind}" Target="{target}"/>'
            for i, (kind, target) in enumerate(items, start=start)
        )
        + "</Relationships>"
    )


# ------------------------------------------------------------------ Word
NS_W = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
)
DOCX_STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR"/>
</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:b/><w:color w:val="3B3F99"/><w:sz w:val="44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="300" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="3B3F99"/><w:sz w:val="34"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="3B3F99"/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
<w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:color w:val="44475A"/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>"""
JC = {"center": "center", "right": "right", "justify": "both"}
EMU_PX = 9525  # 1 px a 96 dpi


def _w_runs(runs: list[dict] | None, base: str = "") -> str:
    out = []
    for r in runs or []:
        props = base
        props += "<w:b/>" if r.get("b") else ""
        props += "<w:i/>" if r.get("i") else ""
        props += "<w:strike/>" if r.get("s") else ""
        props += '<w:u w:val="single"/>' if r.get("u") else ""
        if _hex(r.get("color")):
            props += f'<w:color w:val="{_hex(r["color"])}"/>'
        if _hex(r.get("bg")):
            props += f'<w:shd w:val="clear" w:color="auto" w:fill="{_hex(r["bg"])}"/>'
        rpr = f"<w:rPr>{props}</w:rPr>" if props else ""
        for i, part in enumerate(str(r.get("text", "")).split("\n")):
            if i:
                out.append(f"<w:r>{rpr}<w:br/></w:r>")
            if part:
                out.append(f'<w:r>{rpr}<w:t xml:space="preserve">{_x(part)}</w:t></w:r>')
    return "".join(out)


class _Docx:
    def __init__(self) -> None:
        self.media: list[tuple[str, bytes]] = []

    def picture(self, ext: str, raw: bytes, w: float, h: float, max_cm: float = 16.0) -> str:
        self.media.append((ext, raw))
        n = len(self.media)
        w = max(1.0, float(w or 600))
        h = max(1.0, float(h or 400))
        cx, cy = int(w * EMU_PX), int(h * EMU_PX)
        limit = int(max_cm * 360000)
        if cx > limit:
            cy, cx = int(cy * limit / cx), limit
        return (
            f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:docPr id="{n}" name="Imagem {n}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/>'
            '</wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="imagem{n}.{ext}"/><pic:cNvPicPr/></pic:nvPicPr>'
            f'<pic:blipFill><a:blip r:embed="rIdImg{n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
            "</wp:inline></w:drawing></w:r>"
        )

    def body(self, pages: list[dict]) -> str:
        out = []
        for pi, p in enumerate(pages):
            brk = "<w:pageBreakBefore/>" if pi else ""
            out.append(
                f'<w:p><w:pPr><w:pStyle w:val="Title"/>{brk}</w:pPr>{_w_runs([{"text": p.get("title") or "Sem título"}])}</w:p>'
            )
            for b in blocks(p):
                out.append(self.block(b))
        return "".join(out)

    def block(self, b: dict) -> str:
        t = b.get("t")
        jc = f'<w:jc w:val="{JC[b["align"]]}"/>' if b.get("align") in JC else ""
        if t == "h":
            lv = min(3, max(1, int(b.get("level") or 1)))
            return f'<w:p><w:pPr><w:pStyle w:val="Heading{lv}"/>{jc}</w:pPr>{_w_runs(b.get("runs"))}</w:p>'
        if t == "p":
            return f"<w:p><w:pPr>{jc}</w:pPr>{_w_runs(b.get('runs'))}</w:p>"
        if t == "quote":
            return (
                '<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C7CBEF"/></w:pBdr>'
                f'<w:ind w:left="360"/></w:pPr>{_w_runs(b.get("runs"), '<w:i/><w:color w:val="555555"/>')}</w:p>'
            )
        if t == "code":
            runs = [{"text": str(b.get("text", ""))}]
            return (
                '<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F6"/></w:pPr>'
                f"{_w_runs(runs, '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/>')}</w:p>"
            )
        if t == "hr":
            return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBCC"/></w:pBdr></w:pPr></w:p>'
        if t == "li":
            d = int(b.get("depth") or 0)
            prefix = li_prefix(b)
            runs = [{"text": prefix}] + list(b.get("runs") or [])
            if b.get("kind") == "check" and b.get("done"):
                runs = [{"text": prefix}] + [
                    {**r, "s": True, "color": "888888"} for r in b.get("runs") or []
                ]
            return (
                f'<w:p><w:pPr><w:spacing w:after="40"/><w:ind w:left="{360 + 360 * d}" w:hanging="280"/></w:pPr>'
                f"{_w_runs(runs)}</w:p>"
            )
        if t == "table":
            rows = [r for r in b.get("rows") or [] if r]
            if not rows:
                return ""
            width = max(len(r) for r in rows)
            col = 9000 // max(1, width)
            border = "".join(
                f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="C8CAD8"/>'
                for s in ("top", "left", "bottom", "right", "insideH", "insideV")
            )
            trs = []
            for row in rows:
                tcs = []
                for c in list(row) + [{}] * (width - len(row)):
                    c = c if isinstance(c, dict) else {}
                    bg = _hex(c.get("bg")) or ("EEF0FB" if c.get("head") else "")
                    shade = f'<w:shd w:val="clear" w:color="auto" w:fill="{bg}"/>' if bg else ""
                    runs = [{"text": str(c.get("text", "")), "b": bool(c.get("head"))}]
                    tcs.append(
                        f'<w:tc><w:tcPr><w:tcW w:w="{col}" w:type="dxa"/>{shade}</w:tcPr>'
                        f'<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>{_w_runs(runs)}</w:p></w:tc>'
                    )
                trs.append(f"<w:tr>{''.join(tcs)}</w:tr>")
            grid = "".join(f'<w:gridCol w:w="{col}"/>' for _ in range(width))
            return (
                f'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>{border}</w:tblBorders>'
                '<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar>'
                f"</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{''.join(trs)}</w:tbl><w:p/>"
            )
        if t == "img":
            img = image(b.get("src", ""))
            if not img:
                return ""
            return f"<w:p>{self.picture(img[0], img[1], b.get('w'), b.get('h'))}</w:p>"
        return ""


def write_docx(path: Path, pages: list[dict], _name: str) -> None:
    d = _Docx()
    body = d.body(pages)
    doc = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS_W}><w:body>{body}'
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" '
        'w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'
    )
    exts = sorted({e for e, _ in d.media})
    base = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'<Relationship Id="rIdStyles" Type="{base}styles" Target="styles.xml"/>'
        + "".join(
            f'<Relationship Id="rIdImg{i}" Type="{base}image" Target="media/imagem{i}.{e}"/>'
            for i, (e, _) in enumerate(d.media, start=1)
        )
        + "</Relationships>"
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            + "".join(f'<Default Extension="{e}" ContentType="image/{e}"/>' for e in exts)
            + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            "</Types>",
        )
        z.writestr("_rels/.rels", _rels([("officeDocument", "word/document.xml")]))
        z.writestr("word/document.xml", doc)
        z.writestr("word/styles.xml", DOCX_STYLES)
        z.writestr("word/_rels/document.xml.rels", rels)
        for i, (e, raw) in enumerate(d.media, start=1):
            z.writestr(f"word/media/imagem{i}.{e}", raw)


# ------------------------------------------------------------------ PowerPoint
# Um slide de capa por página e um slide por título (Título 1/2) com o texto em tópicos; tabela e
# imagem ganham slide próprio. Caixas de texto simples (sem depender de layouts do PowerPoint).
SW, SH = 12192000, 6858000  # 16:9
NS_P = (
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
)
LINES_PER_SLIDE = 11
ROWS_PER_SLIDE = 12


def _a_runs(
    runs: list[dict] | None, size: int = 2000, bold: bool = False, color: str | None = None
) -> str:
    out = []
    for r in runs or []:
        text = str(r.get("text", "")).replace("\n", " ")
        if not text:
            continue
        attrs = f' lang="pt-BR" sz="{size}"'
        attrs += ' b="1"' if (r.get("b") or bold) else ""
        attrs += ' i="1"' if r.get("i") else ""
        attrs += ' u="sng"' if r.get("u") else ""
        attrs += ' strike="sngStrike"' if r.get("s") else ""
        c = _hex(r.get("color")) or color
        fill = f'<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>' if c else ""
        hl = (
            f'<a:highlight><a:srgbClr val="{_hex(r["bg"])}"/></a:highlight>'
            if _hex(r.get("bg"))
            else ""
        )
        out.append(f'<a:r><a:rPr{attrs} dirty="0">{fill}{hl}</a:rPr><a:t>{_x(text)}</a:t></a:r>')
    return "".join(out)


def _sp(sid: int, name: str, x: int, y: int, w: int, h: int, paras: str, anchor: str = "t") -> str:
    return (
        f'<p:sp><p:nvSpPr><p:cNvPr id="{sid}" name="{name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
        f'<p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        f'<p:txBody><a:bodyPr wrap="square" anchor="{anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>{paras}</p:txBody></p:sp>'
    )


class _Slide:
    def __init__(self, title: str, kind: str = "body") -> None:
        self.title = title
        self.kind = kind  # cover | body | table | img
        self.paras: list[str] = []
        self.rows: list[list[dict]] = []
        self.img: tuple[str, bytes, float, float] | None = None
        self.sub = ""


def _plan_slides(pages: list[dict]) -> list[_Slide]:
    slides: list[_Slide] = []
    for p in pages:
        cover = _Slide(p.get("title") or "Sem título", "cover")
        cover.sub = f"Anotações do Track · {datetime.now().strftime('%d/%m/%Y')}"
        slides.append(cover)
        section = p.get("title") or "Sem título"
        cur: _Slide | None = None

        def body(section: str) -> _Slide:
            nonlocal cur
            if cur is None or len(cur.paras) >= LINES_PER_SLIDE:
                cont = cur is not None and cur.title.startswith(section)
                cur = _Slide(section + (" (cont.)" if cont else ""))
                slides.append(cur)
            return cur

        for b in blocks(p):
            t = b.get("t")
            if t == "h" and int(b.get("level") or 1) <= 2:
                section = text_of(b.get("runs")).strip() or section
                cur = None  # o slide nasce com o primeiro texto (tabela/imagem têm slide próprio)
            elif t in ("h", "p", "quote", "code"):
                runs = [{"text": str(b.get("text", ""))}] if t == "code" else b.get("runs")
                if not text_of(runs).strip():
                    continue
                bold = t == "h"
                size = 2000 if t != "code" else 1600
                body(section).paras.append(
                    f'<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>{_a_runs(runs, size, bold)}</a:p>'
                )
            elif t == "li":
                d = int(b.get("depth") or 0)
                char = {"check": "☑" if b.get("done") else "☐", "ol": None}.get(b.get("kind"), "•")
                bullet = (
                    '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>'
                    if char is None
                    else f'<a:buFont typeface="Segoe UI Symbol"/><a:buChar char="{char}"/>'
                )
                body(section).paras.append(
                    f'<a:p><a:pPr marL="{342900 + 342900 * d}" indent="-285750" lvl="{min(d, 8)}">{bullet}</a:pPr>'
                    f"{_a_runs(b.get('runs'), 2000 - 200 * min(d, 2))}</a:p>"
                )
            elif t == "table":
                rows = [r for r in b.get("rows") or [] if r]
                head = (
                    [rows[0]]
                    if rows and any(c.get("head") for c in rows[0] if isinstance(c, dict))
                    else []
                )
                rest = rows[len(head) :]
                for i in range(0, max(1, len(rest)), ROWS_PER_SLIDE):
                    s = _Slide(section, "table")
                    s.rows = head + rest[i : i + ROWS_PER_SLIDE]
                    slides.append(s)
                cur = None
            elif t == "img":
                img = image(b.get("src", ""))
                if img:
                    s = _Slide(section, "img")
                    s.img = (img[0], img[1], float(b.get("w") or 800), float(b.get("h") or 450))
                    slides.append(s)
                    cur = None
    return slides


def _slide_xml(s: _Slide, rid_img: str | None) -> str:
    shapes = []
    title_color = "3B3F99"
    if s.kind == "cover":
        shapes.append(_sp(2, "Título", 685800, 2286000, SW - 1371600, 1371600,
                          f'<a:p><a:pPr algn="ctr"/>{_a_runs([{"text": s.title}], 4400, True, title_color)}</a:p>', "b"))  # fmt: skip
        shapes.append(_sp(3, "Subtítulo", 685800, 3749040, SW - 1371600, 685800,
                          f'<a:p><a:pPr algn="ctr"/>{_a_runs([{"text": s.sub}], 1800, False, "6B6F80")}</a:p>'))  # fmt: skip
    else:
        shapes.append(_sp(2, "Título", 609600, 304800, SW - 1219200, 914400,
                          f"<a:p>{_a_runs([{'text': s.title}], 3200, True, title_color)}</a:p>", "b"))  # fmt: skip
        top, area_h = 1371600, SH - 1371600 - 457200
        if s.kind == "body":
            shapes.append(
                _sp(3, "Texto", 609600, top, SW - 1219200, area_h, "".join(s.paras) or "<a:p/>")
            )
        elif s.kind == "table" and s.rows:
            width = max(len(r) for r in s.rows)
            cw = (SW - 1219200) // max(1, width)
            rh = min(457200, area_h // max(1, len(s.rows)))
            trs = []
            for row in s.rows:
                tcs = []
                for c in list(row) + [{}] * (width - len(row)):
                    c = c if isinstance(c, dict) else {}
                    fill = _hex(c.get("bg")) or ("EEF0FB" if c.get("head") else "FFFFFF")
                    runs = (
                        _a_runs([{"text": str(c.get("text", "")), "b": bool(c.get("head"))}], 1400)
                        or ""
                    )
                    tcs.append(
                        f"<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>{runs}</a:p></a:txBody>"
                        '<a:tcPr marL="68580" marR="68580" marT="34290" marB="34290">'
                        + f'<a:lnL w="6350"><a:solidFill><a:srgbClr val="C8CAD8"/></a:solidFill></a:lnL>'
                        f'<a:lnR w="6350"><a:solidFill><a:srgbClr val="C8CAD8"/></a:solidFill></a:lnR>'
                        f'<a:lnT w="6350"><a:solidFill><a:srgbClr val="C8CAD8"/></a:solidFill></a:lnT>'
                        f'<a:lnB w="6350"><a:solidFill><a:srgbClr val="C8CAD8"/></a:solidFill></a:lnB>'
                        f'<a:solidFill><a:srgbClr val="{fill}"/></a:solidFill></a:tcPr></a:tc>'
                    )
                trs.append(f'<a:tr h="{rh}">{"".join(tcs)}</a:tr>')
            grid = "".join(f'<a:gridCol w="{cw}"/>' for _ in range(width))
            shapes.append(
                '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Tabela"/><p:cNvGraphicFramePr>'
                '<a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
                f'<p:xfrm><a:off x="609600" y="{top}"/><a:ext cx="{cw * width}" cy="{rh * len(s.rows)}"/></p:xfrm>'
                '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
                f'<a:tbl><a:tblPr firstRow="1"/><a:tblGrid>{grid}</a:tblGrid>{"".join(trs)}</a:tbl>'
                "</a:graphicData></a:graphic></p:graphicFrame>"
            )
        elif s.kind == "img" and s.img and rid_img:
            _, _, w, h = s.img
            max_w, max_h = SW - 1219200, area_h
            cx, cy = int(w * EMU_PX), int(h * EMU_PX)
            k = min(max_w / cx, max_h / cy, 1.6)
            cx, cy = int(cx * k), int(cy * k)
            x, y = (SW - cx) // 2, top + (area_h - cy) // 2
            shapes.append(
                '<p:pic><p:nvPicPr><p:cNvPr id="3" name="Imagem"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/>'
                f'</p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="{rid_img}"/><a:stretch><a:fillRect/>'
                f'</a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
                '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
            )
    return (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld {NS_P}><p:cSld><p:spTree>'
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        f"{''.join(shapes)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"
    )


PPT_THEME = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Track"><a:themeElements>'
    '<a:clrScheme name="Track"><a:dk1><a:srgbClr val="222222"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>'
    '<a:dk2><a:srgbClr val="3B3F99"/></a:dk2><a:lt2><a:srgbClr val="EEF0FB"/></a:lt2>'
    '<a:accent1><a:srgbClr val="5B5FC7"/></a:accent1><a:accent2><a:srgbClr val="26DE81"/></a:accent2>'
    '<a:accent3><a:srgbClr val="F5B041"/></a:accent3><a:accent4><a:srgbClr val="45AAF2"/></a:accent4>'
    '<a:accent5><a:srgbClr val="A78BFA"/></a:accent5><a:accent6><a:srgbClr val="FF6B6B"/></a:accent6>'
    '<a:hlink><a:srgbClr val="3D7BE0"/></a:hlink><a:folHlink><a:srgbClr val="7C5CFF"/></a:folHlink></a:clrScheme>'
    '<a:fontScheme name="Track"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>'
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'
    '<a:fmtScheme name="Track"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
    '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
    '<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
    '<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
    "<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>"
    "<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>"
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
)
PPT_MASTER = (
    f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster {NS_P}><p:cSld>'
    '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>'
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
    '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" '
    'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
    "<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>"
)
PPT_LAYOUT = (
    f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout {NS_P} type="blank" preserve="1">'
    '<p:cSld name="Em branco"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"
)


def write_pptx(path: Path, pages: list[dict], _name: str) -> None:
    slides = _plan_slides(pages)
    n = len(slides)
    base = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    exts = sorted({s.img[0] for s in slides if s.img})
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            + "".join(f'<Default Extension="{e}" ContentType="image/{e}"/>' for e in exts)
            + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
            '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
            '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
            '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
            + "".join(
                f'<Override PartName="/ppt/slides/slide{i}.xml" '
                'ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
                for i in range(1, n + 1)
            )
            + "</Types>",
        )
        z.writestr("_rels/.rels", _rels([("officeDocument", "ppt/presentation.xml")]))
        # rId1 = master, rId2..n+1 = slides, rId n+2 = tema
        z.writestr(
            "ppt/_rels/presentation.xml.rels",
            _rels(
                [("slideMaster", "slideMasters/slideMaster1.xml")]
                + [("slide", f"slides/slide{i}.xml") for i in range(1, n + 1)]
                + [("theme", "theme/theme1.xml")]
            ),
        )
        z.writestr(
            "ppt/presentation.xml",
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation {NS_P} saveSubsetFonts="1">'
            '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
            "<p:sldIdLst>"
            + "".join(f'<p:sldId id="{255 + i}" r:id="rId{i + 1}"/>' for i in range(1, n + 1))
            + f'</p:sldIdLst><p:sldSz cx="{SW}" cy="{SH}"/><p:notesSz cx="6858000" cy="9144000"/>'
            "<p:defaultTextStyle/></p:presentation>",
        )
        z.writestr("ppt/theme/theme1.xml", PPT_THEME)
        z.writestr("ppt/slideMasters/slideMaster1.xml", PPT_MASTER)
        z.writestr(
            "ppt/slideMasters/_rels/slideMaster1.xml.rels",
            _rels(
                [
                    ("slideLayout", "../slideLayouts/slideLayout1.xml"),
                    ("theme", "../theme/theme1.xml"),
                ]
            ),
        )
        z.writestr("ppt/slideLayouts/slideLayout1.xml", PPT_LAYOUT)
        z.writestr(
            "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
            _rels([("slideMaster", "../slideMasters/slideMaster1.xml")]),
        )
        img_n = 0
        for i, s in enumerate(slides, start=1):
            items = [("slideLayout", "../slideLayouts/slideLayout1.xml")]
            rid = None
            if s.img:
                img_n += 1
                name = f"imagem{img_n}.{s.img[0]}"
                z.writestr(f"ppt/media/{name}", s.img[1])
                items.append(("image", f"../media/{name}"))
                rid = "rId2"
            z.writestr(f"ppt/slides/slide{i}.xml", _slide_xml(s, rid))
            z.writestr(
                f"ppt/slides/_rels/slide{i}.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + "".join(
                    f'<Relationship Id="rId{k}" Type="{base}{kind}" Target="{t}"/>'
                    for k, (kind, t) in enumerate(items, start=1)
                )
                + "</Relationships>",
            )


WRITERS = {
    "docx": write_docx,
    "xlsx": write_xlsx,
    "pptx": write_pptx,
    "csv": write_csv,
    "html": write_html,
    "md": write_md,
    "txt": write_txt,
}
