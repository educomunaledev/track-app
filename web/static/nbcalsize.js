// Track · tamanho dos dias no calendário do mês das Anotações: arrastar as linhas, como no Excel.
// Largura = `width` (%) nos títulos Dom..Sáb; altura mínima = `height` (px) na semana. Vai junto com a página.
const EDGE = 4, MIN_W = 6, MIN_H = 36, MAX_H = 700;

const heads = (table) => [...table.rows].find((r) => r.cells.length === 7 && r.cells[0].tagName === "TH")?.cells;
const tidy = (el) => { if (!el.getAttribute("style")) el.removeAttribute("style"); };

/** Largura de cada dia da semana, em % (sempre soma 100). */
export function widths(table) {
  const w = [...(heads(table) || [])].map((c) => parseFloat(c.style.width) || 100 / 7), all = w.reduce((a, b) => a + b, 0);
  return w.map((x) => (x * 100) / all);
}
/** A coluna `i` passa a ter `to` %; as colunas `others` dividem a diferença, cada uma na sua proporção. */
export function spread(w, i, to, others) {
  const room = others.reduce((a, k) => a + w[k], 0) + w[i];
  const v = Math.max(MIN_W, Math.min(to, room - MIN_W * others.length));
  const out = [...w];
  out[i] = v;
  let left = room - v, open = [...others];
  while (open.length) { // quem ficaria menor que o mínimo para no mínimo, e o resto divide o que sobra
    const sum = open.reduce((a, k) => a + w[k], 0), low = open.filter((k) => (w[k] * left) / sum < MIN_W);
    if (!low.length) { for (const k of open) out[k] = (w[k] * left) / sum; break; }
    for (const k of low) { out[k] = MIN_W; left -= MIN_W; }
    open = open.filter((k) => !low.includes(k));
  }
  return out;
}
function setWidths(table, w) {
  [...heads(table)].forEach((c, k) => { if (w) c.style.width = `${w[k].toFixed(2)}%`; else c.style.removeProperty("width"); tidy(c); });
}
function setHeight(tr, px) {
  if (px) tr.style.height = `${Math.round(Math.max(MIN_H, Math.min(MAX_H, px)))}px`; else tr.style.removeProperty("height");
  tidy(tr);
}

/** Botão direito no dia: maior, menor ou padrão. */
export function resizeDay(td, step) {
  const table = td.closest("table.nb-cal"), tr = td.parentElement, i = td.cellIndex;
  if (!step) { setWidths(table, null); for (const r of table.rows) setHeight(r, 0); return; }
  const h = tr.getBoundingClientRect().height;
  if (heads(table)) { const w = widths(table); setWidths(table, spread(w, i, w[i] + step * 5, [0, 1, 2, 3, 4, 5, 6].filter((k) => k !== i))); }
  setHeight(tr, h + step * 30);
}
export const resized = (table) => !!table.querySelector('th[style*="width"], tr[style*="height"]');

export function daySizes(ed, { changed, hold }) {
  let drag = null, moved = false;
  function edge(e) {
    const cell = e.target.closest?.("table.nb-cal td, table.nb-cal th"), tr = cell?.parentElement;
    if (!cell || !ed.contains(cell) || tr.cells.length !== 7) return null;
    const table = cell.closest("table"), r = cell.getBoundingClientRect(), i = cell.cellIndex;
    if (heads(table)) {
      if (r.right - e.clientX <= EDGE && i < 6) return { kind: "col", table, i };
      if (e.clientX - r.left <= EDGE && i > 0) return { kind: "col", table, i: i - 1 };
    }
    if (cell.tagName === "TD") {
      if (r.bottom - e.clientY <= EDGE) return { kind: "row", tr };
      const up = tr.previousElementSibling;
      if (e.clientY - r.top <= EDGE && up?.cells[0]?.tagName === "TD") return { kind: "row", tr: up };
    }
    return null;
  }
  const cursor = (k) => { ed.classList.toggle("nb-rs-col", k === "col"); ed.classList.toggle("nb-rs-row", k === "row"); };
  const own = (e) => { e.preventDefault(); e.stopPropagation(); };
  function move(e) {
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 2) moved = true;
    if (!moved) return;
    if (drag.kind === "col") setWidths(drag.table, spread(drag.w, drag.i, drag.w[drag.i] + ((e.clientX - drag.x) / drag.full) * 100, drag.right));
    else setHeight(drag.tr, drag.h + e.clientY - drag.y);
  }
  function end() {
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    drag = null; cursor(""); hold(false);
    if (moved) changed();
  }
  ed.addEventListener("pointerdown", (e) => {
    moved = false;
    const at = !e.button && edge(e);
    if (!at) return;
    own(e);
    drag = { ...at, x: e.clientX, y: e.clientY };
    if (at.kind === "col") Object.assign(drag, { w: widths(at.table), full: at.table.getBoundingClientRect().width, right: [0, 1, 2, 3, 4, 5, 6].filter((k) => k > at.i) });
    else drag.h = at.tr.getBoundingClientRect().height;
    hold(true);
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  }, true);
  ed.addEventListener("mousedown", (e) => { if (drag) own(e); }, true);
  ed.addEventListener("click", (e) => { if (moved || edge(e)) { moved = false; own(e); } }, true);
  ed.addEventListener("dblclick", (e) => {
    const at = edge(e);
    if (!at) return;
    own(e);
    if (at.kind === "col") setWidths(at.table, null); else setHeight(at.tr, 0);
    changed();
  }, true);
  ed.addEventListener("mousemove", (e) => {
    if (drag) { e.stopPropagation(); return; }
    const at = e.buttons ? null : edge(e);
    cursor(at?.kind);
    if (!at) return;
    e.stopPropagation();
    ed.title = at.kind === "col" ? "Arraste para mudar a largura · dois cliques volta ao padrão" : "Arraste para mudar a altura · dois cliques volta ao padrão";
  }, true);
}
