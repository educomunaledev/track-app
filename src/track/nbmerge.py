"""Juntar duas versões da mesma página das Anotações (0.8.21).

`merge3(base, mine, theirs)`: `base` é a última versão que os dois tinham em comum. O que só um mudou
entra; linha nova dos dois lados fica (as minhas primeiro); apagar só vale se o outro não mexeu na linha.
Funções puras, sem banco nem rede. Devolve None se o HTML não é bem formado (quem chama decide).
"""

from __future__ import annotations

import re
from difflib import SequenceMatcher
from html.parser import HTMLParser

VOID = {"br", "img", "hr", "col", "input", "wbr", "meta", "link", "source", "area", "embed"}
WHOLE = {"figure", "svg", "img"}  # desenho e imagem não se misturam por dentro: ficam os dois
FRAME = {"table", "thead", "tbody", "tfoot", "tr", "td", "th", "ul", "ol"}  # estrutura, não texto
LIKE = 0.5  # textos parecidos a partir daqui = a mesma linha editada
_IDENT = re.compile(r'data-(?:date|month)="([^"]*)"')


class Node:
    __slots__ = ("tag", "start", "kids", "end", "html", "_text")

    def __init__(self, tag: str, start: str, kids: list | None = None, end: str = "") -> None:
        self.tag, self.start, self.kids, self.end = (
            tag,
            start,
            kids if kids is not None else [],
            end,
        )
        self.html = ""
        self._text: str | None = None

    def seal(self) -> Node:
        self.html = self.start + "".join(k.html for k in self.kids) + self.end
        return self

    @property
    def text(self) -> str:
        if self._text is None:
            raw = self.start if self.tag == "#" else "".join(k.text for k in self.kids)
            self._text = " ".join(raw.replace("&nbsp;", " ").split()) if self.tag != "!" else ""
        return self._text

    def ident(self) -> str:
        """Dia do quadradinho, semana da linha ou mês da tabela: nunca confunde um dia com outro."""
        if self.tag in ("td", "table"):
            m = _IDENT.search(self.start)
        elif self.tag == "tr":
            m = _IDENT.search(self.html)
        else:
            return ""
        return m.group(1) if m else ""


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.root = Node("", "")
        self.stack = [self.root]
        self.bad = False

    def _leaf(self, tag: str, raw: str) -> None:
        kids = self.stack[-1].kids
        if tag == "#" and kids and kids[-1].tag == "#":  # "a &amp; b" é um texto só
            kids[-1] = Node("#", kids[-1].start + raw).seal()
        else:
            kids.append(Node(tag, raw).seal())

    def handle_starttag(self, tag, attrs):
        raw = self.get_starttag_text() or ""
        if tag in VOID:
            self._leaf(tag, raw)
            return
        n = Node(tag, raw)
        self.stack[-1].kids.append(n)
        self.stack.append(n)

    def handle_startendtag(self, tag, attrs):
        self._leaf(tag, self.get_starttag_text() or "")

    def handle_endtag(self, tag):
        if len(self.stack) < 2 or self.stack[-1].tag != tag:
            self.bad = True
            return
        n = self.stack.pop()
        n.end = f"</{tag}>"
        n.seal()

    def handle_data(self, data):
        self._leaf("#", data)

    def handle_entityref(self, name):
        self._leaf("#", f"&{name};")

    def handle_charref(self, name):
        self._leaf("#", f"&#{name};")

    def handle_comment(self, data):
        self._leaf("!", f"<!--{data}-->")


def parse(html: str) -> Node | None:
    """Árvore da página, ou None se ao montar de volta não sair exatamente o mesmo texto."""
    r = _Reader()
    try:
        r.feed(html)
        r.close()
    except (AssertionError, ValueError, RecursionError):
        return None
    if r.bad or len(r.stack) != 1:
        return None
    return r.root if r.root.seal().html == html else None


def _score(b: Node, x: Node) -> float:
    if b.tag != x.tag:
        return 0.0
    ib, ix = b.ident(), x.ident()
    if ib or ix:
        return 2.0 if ib == ix else 0.0
    tb, tx = b.text[:400], x.text[:400]
    same = 1.0 if tb == tx else SequenceMatcher(None, tb, tx, autojunk=False).ratio()
    if b.tag in FRAME:
        return 0.55 + same / 2
    return same if same >= LIKE else 0.0


def _pair(base: list[Node], other: list[Node]) -> dict[int, int]:
    """Posição na base -> posição do mesmo pedaço na outra versão, sempre na mesma ordem."""
    out: dict[int, int] = {}
    blocks = SequenceMatcher(
        None, [n.html for n in base], [n.html for n in other], autojunk=False
    ).get_matching_blocks()
    i = j = 0
    for bi, oj, size in blocks:
        out.update(_near(base, other, i, bi, j, oj))
        out.update({bi + k: oj + k for k in range(size)})
        i, j = bi + size, oj + size
    return out


def _near(base, other, i0, i1, j0, j1) -> dict[int, int]:
    n, m = i1 - i0, j1 - j0
    if not n or not m or n * m > 20_000:
        return {}
    sc = [[_score(base[i0 + i], other[j0 + j]) for j in range(m)] for i in range(n)]
    best = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            best[i][j] = max(best[i + 1][j], best[i][j + 1])
            if sc[i][j]:
                best[i][j] = max(best[i][j], sc[i][j] + best[i + 1][j + 1])
    out, i, j = {}, 0, 0
    while i < n and j < m:
        if sc[i][j] and best[i][j] == sc[i][j] + best[i + 1][j + 1]:
            out[i0 + i] = j0 + j
            i, j = i + 1, j + 1
        elif best[i][j] == best[i + 1][j]:
            i += 1
        else:
            j += 1
    return out


def _gaps(pairs: dict[int, int], size: int, total: int) -> list[list[int]]:
    """O que cada versão pôs antes de cada pedaço da base (o último = depois de tudo)."""
    gaps: list[list[int]] = [[] for _ in range(size + 1)]
    where = {j: i for i, j in pairs.items()}
    slot = 0
    for j in range(total):
        if j in where:
            slot = where[j] + 1
        else:
            gaps[slot].append(j)
    return gaps


def _merge_lists(base: list[Node], mine: list[Node], theirs: list[Node]) -> list[Node]:
    pm, pt = _pair(base, mine), _pair(base, theirs)
    gm, gt = _gaps(pm, len(base), len(mine)), _gaps(pt, len(base), len(theirs))
    out: list[Node] = []
    # os espaços de um trecho em que os dois trocaram tudo contam como um lugar só, para a linha igual
    # escrita pelos dois não sair em dobro
    fresh: list[str] = []
    for i in range(len(base) + 1):
        news = [mine[j] for j in gm[i]]
        fresh += [n.html for n in news]
        for j in gt[i]:
            if theirs[j].html in fresh:
                fresh.remove(theirs[j].html)
            else:
                news.append(theirs[j])
        out += news
        if i == len(base):
            break
        b = base[i]
        m = mine[pm[i]] if i in pm else None
        t = theirs[pt[i]] if i in pt else None
        if m is not None or t is not None:
            fresh = []
        if m is None and t is None:
            continue
        if m is None or t is None:
            left = t if m is None else m
            if left.html != b.html:  # um apagou, o outro editou: a edição fica
                out.append(left)
            continue
        out += _merge_node(b, m, t)
    return out


def _merge_node(b: Node, m: Node, t: Node) -> list[Node]:
    if m.html == t.html or t.html == b.html:
        return [m]
    if m.html == b.html:
        return [t]
    if m.tag == "#":
        return [Node("#", _merge_words(b.start, m.start, t.start)).seal()]
    if m.tag in WHOLE or m.tag in VOID or m.tag == "!":
        return [m, t]
    start = t.start if m.start == b.start else m.start
    return [Node(m.tag, start, _merge_lists(b.kids, m.kids, t.kids), m.end).seal()]


_LETTER = re.compile(r"&\w+;|.", re.S)  # "&amp;" é uma letra só
_WORD = re.compile(r"\s*\S+|\s+$")


def _edits(b: str, x: str) -> list[tuple[int, int, list[str]]]:
    """O que `x` mudou em `b`, até a letra: [(de, até, letras no lugar)]. Compara por palavra e apara as pontas
    iguais (comparar tudo por letra casaria pedaços de palavras diferentes)."""
    wb, wx = _WORD.findall(b), _WORD.findall(x)
    at, out = [0], []
    for w in wb:
        at.append(at[-1] + len(_LETTER.findall(w)))
    for op, i1, i2, j1, j2 in SequenceMatcher(None, wb, wx, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        old, new = (_LETTER.findall("".join(w)) for w in (wb[i1:i2], wx[j1:j2]))
        i = 0
        while i < min(len(old), len(new)) and old[i] == new[i]:
            i += 1
        j = 0
        while j < min(len(old), len(new)) - i and old[-1 - j] == new[-1 - j]:
            j += 1
        out.append((at[i1] + i, at[i2] - j, new[i : len(new) - j]))
    return out


def _merge_letters(b: str, m: str, t: str) -> str | None:
    """Os dois escrevendo na mesma linha, em pontos diferentes (até dentro da mesma palavra).
    None = mexeram no mesmo trecho."""
    em, et = _edits(b, m), _edits(b, t)
    same = [e for e in em if e in et]  # a mesma mudança dos dois lados entra uma vez
    todo = [(*e[:2], 0, e[2]) for e in em] + [(*e[:2], 1, e[2]) for e in et if e not in same]
    todo.sort(key=lambda e: e[:3])
    for x, y in zip(todo, todo[1:], strict=False):
        if x[1] > y[0] or (x[0] == y[0] and x[1] == y[1] and x[1] > x[0]):
            return None
        both_new = x[0] == x[1] == y[0] == y[1]
        if both_new and len(x[3]) > 11 and len(y[3]) > 11 and not y[3][0].isspace():
            y[3].insert(0, " ")  # dois textos inteiros no mesmo ponto não ficam colados
    letters, out, at = _LETTER.findall(b), [], 0
    for lo, hi, _, new in todo:
        out += [*letters[at:lo], *new]
        at = hi
    return "".join([*out, *letters[at:]])


def _merge_words(b: str, m: str, t: str) -> str:
    if (fine := _merge_letters(b, m, t)) is not None:
        return fine

    def cut(s: str) -> list[Node]:
        return [Node("w", x).seal() for x in re.findall(r"\s*\S+|\s+$", s)]

    def exact(x: list[Node], y: list[Node]) -> dict[int, int]:
        blocks = SequenceMatcher(
            None, [n.html for n in x], [n.html for n in y], autojunk=False
        ).get_matching_blocks()
        return {i + k: j + k for i, j, size in blocks for k in range(size)}

    wb, wm, wt = cut(b), cut(m), cut(t)
    pm, pt = exact(wb, wm), exact(wb, wt)
    gm, gt = _gaps(pm, len(wb), len(wm)), _gaps(pt, len(wb), len(wt))
    out: list[str] = []
    for i in range(len(wb) + 1):
        mine = [wm[j].html for j in gm[i]]
        new = [wt[j].html for j in gt[i]]
        if new != mine:
            if mine and new and not new[0][:1].isspace():
                new[0] = " " + new[0]
            mine += new
        out += mine
        if i < len(wb) and i in pm and i in pt:
            out.append(wb[i].html)
    return "".join(out)


def merge3(base: str, mine: str, theirs: str) -> str | None:
    if mine == theirs or theirs == base:
        return mine
    if mine == base:
        return theirs
    trees = [parse(x) for x in (base, mine, theirs)]
    if any(t is None for t in trees):
        return None
    b, m, t = trees
    try:
        out = "".join(n.html for n in _merge_lists(b.kids, m.kids, t.kids))
    except RecursionError:
        return None
    return out if parse(out) is not None else None
