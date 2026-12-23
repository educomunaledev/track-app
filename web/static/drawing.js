// Track · desenho do Caderno. O desenho fica na página como SVG (vetor: leve e editável de novo):
// <figure class="nb-draw" data-h="320"><svg viewBox="0 0 1000 320"><path .../></svg></figure>
// Largura sempre 1000 unidades; a altura muda (P/M/G). A "tinta" usa currentColor e acompanha o tema.
import { h, icon, confirmBox } from "./core.js";

const W = 1000;
const HEIGHTS = [["240", "P"], ["360", "M"], ["520", "G"], ["760", "GG"]];
const COLORS = [["currentColor", "Tinta (acompanha o tema)"], ["#e5484d", "Vermelho"], ["#f76b15", "Laranja"], ["#f5c400", "Amarelo"],
  ["#30a46c", "Verde"], ["#0f9fb5", "Azul-piscina"], ["#3e63dd", "Azul"], ["#8e4ec6", "Roxo"], ["#d6409f", "Rosa"], ["#8b8d98", "Cinza"]];
const SIZES = [[3, "Fina"], [6, "Média"], [12, "Grossa"], [24, "Bem grossa"]];
const TOOLS = [["pen", "✏️", "Caneta"], ["marker", "🖍️", "Marca-texto"], ["line", "╱", "Linha reta"], ["arrow", "➜", "Seta"],
  ["rect", "▭", "Retângulo"], ["ellipse", "◯", "Círculo"], ["eraser", "🧽", "Borracha (apaga o traço inteiro)"]];

export function drawingHTML(inner, height = 320) {
  return `<figure class="nb-draw" contenteditable="false" data-h="${height}"><svg viewBox="0 0 ${W} ${height}" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">${inner || ""}</svg></figure>`;
}

const r1 = (n) => Math.round(n * 10) / 10;
function smooth(pts) {
  if (pts.length === 1) { const [x, y] = pts[0]; return `M${r1(x)} ${r1(y)}l0.1 0`; }
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i], [nx, ny] = pts[i + 1];
    d += `Q${r1(x)} ${r1(y)} ${r1((x + nx) / 2)} ${r1((y + ny) / 2)}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return d + `L${r1(lx)} ${r1(ly)}`;
}
function shape(tool, [x0, y0], [x1, y1]) {
  if (tool === "line") return `M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}`;
  if (tool === "arrow") {
    const a = Math.atan2(y1 - y0, x1 - x0), L = 18;
    const p = (s) => `${r1(x1 - L * Math.cos(a + s))} ${r1(y1 - L * Math.sin(a + s))}`;
    return `M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}M${p(0.5)}L${r1(x1)} ${r1(y1)}L${p(-0.5)}`;
  }
  if (tool === "rect") return `M${r1(x0)} ${r1(y0)}H${r1(x1)}V${r1(y1)}H${r1(x0)}Z`;
  const rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return `M${r1(cx - rx)} ${r1(cy)}A${r1(rx)} ${r1(ry)} 0 1 0 ${r1(cx + rx)} ${r1(cy)}A${r1(rx)} ${r1(ry)} 0 1 0 ${r1(cx - rx)} ${r1(cy)}Z`;
}

// abre o editor por cima da tela; done(html) com o desenho novo, done(null) = remover
export function openDrawing(fig, done) {
  const old = fig.querySelector("svg");
  let height = Number(fig.dataset.h) || 320;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${height}`);
  svg.setAttribute("class", "dr-svg");
  if (old) svg.innerHTML = old.innerHTML;
  const st = { tool: "pen", color: "currentColor", size: 6, undo: [], redo: [], changed: false };
  const snap = () => { st.undo.push(svg.innerHTML); if (st.undo.length > 80) st.undo.shift(); st.redo = []; st.changed = true; };

  const pick = (group, val) => group.querySelectorAll("button").forEach((b) => { const on = b.dataset.v === String(val); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  const tools = h("div", { class: "dr-grp", role: "group", "aria-label": "Ferramenta" }, TOOLS.map(([v, em, label]) =>
    h("button", { type: "button", "data-v": v, title: label, "aria-label": label, onclick: () => { st.tool = v; pick(tools, v); } }, em)));
  const colors = h("div", { class: "dr-grp", role: "group", "aria-label": "Cor" }, COLORS.map(([v, label]) =>
    h("button", { type: "button", class: "dr-sw", "data-v": v, title: label, "aria-label": label, style: { "--sw": v === "currentColor" ? "var(--text)" : v },
      onclick: () => { st.color = v; pick(colors, v); if (st.tool === "eraser") { st.tool = "pen"; pick(tools, "pen"); } } })));
  const sizes = h("div", { class: "dr-grp", role: "group", "aria-label": "Espessura" }, SIZES.map(([v, label]) =>
    h("button", { type: "button", "data-v": v, title: label, "aria-label": `Espessura ${label}`, onclick: () => { st.size = v; pick(sizes, v); } },
      h("i", { class: "dr-dot", style: { width: `${Math.min(18, 3 + v * 0.6)}px`, height: `${Math.min(18, 3 + v * 0.6)}px` } }))));
  const heights = h("div", { class: "dr-grp", role: "group", "aria-label": "Tamanho do quadro" }, HEIGHTS.map(([v, label]) =>
    h("button", { type: "button", "data-v": v, title: `Quadro ${label}`, "aria-label": `Quadro tamanho ${label}`, onclick: () => {
      snap(); height = Number(v); svg.setAttribute("viewBox", `0 0 ${W} ${height}`); pick(heights, v);
    } }, label)));
  pick(tools, st.tool); pick(colors, st.color); pick(sizes, st.size); pick(heights, String(height));

  const undo = () => { if (!st.undo.length) return; st.redo.push(svg.innerHTML); svg.innerHTML = st.undo.pop(); st.changed = true; };
  const redo = () => { if (!st.redo.length) return; st.undo.push(svg.innerHTML); svg.innerHTML = st.redo.pop(); st.changed = true; };
  const clearAll = () => { if (!svg.childElementCount) return; snap(); svg.innerHTML = ""; };

  // ---- desenhar
  const toPt = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (height / r.height)]; };
  let cur = null, pts = [], start = null;
  // borracha: confere o caminho inteiro desde o último ponto (mouse rápido pula pixels)
  let lastE = null;
  const eraseAt = (x, y) => {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.tagName === "path" && svg.contains(el)) { if (!st.erased) { snap(); st.erased = true; } el.remove(); }
    }
  };
  const erase = (e) => {
    const from = lastE || { x: e.clientX, y: e.clientY };
    const n = Math.max(1, Math.ceil(Math.hypot(e.clientX - from.x, e.clientY - from.y) / 4));
    for (let i = 1; i <= n; i++) eraseAt(from.x + (e.clientX - from.x) * i / n, from.y + (e.clientY - from.y) * i / n);
    lastE = { x: e.clientX, y: e.clientY };
  };
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    if (st.tool === "eraser") { st.erased = false; lastE = null; erase(e); cur = "erasing"; return; }
    snap();
    start = toPt(e); pts = [start];
    cur = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const marker = st.tool === "marker";
    cur.setAttribute("stroke", st.color);
    cur.setAttribute("stroke-width", String(marker ? st.size * 3 : st.size));
    cur.setAttribute("fill", "none");
    cur.setAttribute("stroke-linecap", marker ? "square" : "round");
    cur.setAttribute("stroke-linejoin", "round");
    if (marker) cur.setAttribute("opacity", "0.35");
    cur.setAttribute("d", smooth(pts));
    svg.append(cur);
  });
  svg.addEventListener("pointermove", (e) => {
    if (!cur) return;
    if (cur === "erasing") { erase(e); return; }
    const p = toPt(e);
    if (["pen", "marker"].includes(st.tool)) {
      const [lx, ly] = pts[pts.length - 1];
      if (Math.hypot(p[0] - lx, p[1] - ly) < 1.5) return;
      pts.push(p);
      cur.setAttribute("d", smooth(pts));
    } else {
      let q = p;
      if (e.shiftKey && (st.tool === "rect" || st.tool === "ellipse")) { // Shift: quadrado/círculo perfeito
        const s = Math.max(Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1]));
        q = [start[0] + Math.sign(p[0] - start[0]) * s, start[1] + Math.sign(p[1] - start[1]) * s];
      }
      cur.setAttribute("d", shape(st.tool, start, q));
    }
  });
  const end = () => { cur = null; pts = []; };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("lostpointercapture", end);

  // ---- janela
  const finish = () => { close(); done(drawingHTML(svg.innerHTML, height)); };
  const cancel = async () => {
    if (st.changed && !(await confirmBox("Descartar o desenho?", "As mudanças deste desenho não serão guardadas.", "Descartar", true))) return;
    close();
  };
  const remove = async () => {
    if (!(await confirmBox("Remover o desenho?", "O desenho sai da página (Ctrl+Z na página não traz de volta).", "Remover", true))) return;
    close(); done(null);
  };
  const wrap = h("div", { class: "dr-wrap", role: "dialog", "aria-modal": "true", "aria-label": "Desenho" },
    h("div", { class: "dr-box" },
      h("div", { class: "dr-bar" }, tools, colors, sizes,
        h("div", { class: "dr-grp" },
          h("button", { type: "button", title: "Desfazer (Ctrl+Z)", "aria-label": "Desfazer", onclick: undo }, "↶"),
          h("button", { type: "button", title: "Refazer (Ctrl+Y)", "aria-label": "Refazer", onclick: redo }, "↷"),
          h("button", { type: "button", title: "Limpar tudo", "aria-label": "Limpar tudo", onclick: clearAll }, icon("trash", 14))),
        heights),
      h("div", { class: "dr-stage" }, svg),
      h("div", { class: "dr-foot" },
        h("small", { class: "muted" }, "Shift deixa o retângulo quadrado e o círculo redondo. A tinta muda de cor com o tema."),
        h("button", { class: "btn ghost danger-t", onclick: remove }, "Remover desenho"),
        h("button", { class: "btn ghost", onclick: cancel }, "Cancelar"),
        h("button", { class: "btn primary", onclick: finish }, "Concluir"))));
  const onKey = (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); e.stopPropagation(); redo(); }
    else if (e.key === "Escape" && document.querySelector("#modal")?.hidden !== false) { e.preventDefault(); e.stopPropagation(); cancel(); }
  };
  function close() { document.removeEventListener("keydown", onKey, true); wrap.remove(); }
  document.addEventListener("keydown", onKey, true);
  document.body.append(wrap);
  tools.querySelector("button.on")?.focus();
}
