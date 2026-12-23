// Track · exportar páginas do Caderno (Word, PowerPoint, Excel, CSV, HTML, Markdown, texto; PDF pelo
// Imprimir). A tela desmonta o HTML da página em blocos simples (títulos, parágrafos com trechos
// formatados, listas, tabelas, imagens) e transforma os desenhos (SVG) em PNG; o servidor monta o
// arquivo (nbexport.py), salva em Downloads e abre.
import { api, h, toast, modal } from "./core.js";

export const FORMATS = [
  ["docx", "📝", "Word", "Títulos, cores, listas, tabelas e desenhos"],
  ["pdf", "📄", "PDF", "Pelo Imprimir do Windows: escolha “Salvar como PDF”"],
  ["pptx", "📽️", "PowerPoint", "Um slide por título; tabelas e desenhos em slide próprio"],
  ["xlsx", "📊", "Excel", "Uma aba por página; tabela vira células (número como número)"],
  ["csv", "🧾", "CSV", "Planilha simples, separada por ponto e vírgula"],
  ["html", "🌐", "Página da web", "Abre no navegador, com imagens e cores"],
  ["md", "Ⓜ️", "Markdown", "Texto com marcação (#, **negrito**, listas)"],
  ["txt", "🔤", "Texto", "Só o texto, sem formatação"],
];

// ------------------------------------------------------------ cores → #rrggbb
const ctx = document.createElement("canvas").getContext("2d");
function hex(v) {
  if (!v || /^(inherit|transparent|initial|currentcolor|none)$/i.test(v.trim())) return null;
  ctx.fillStyle = "#000"; ctx.fillStyle = v;
  const c = ctx.fillStyle; // "#rrggbb" ou "rgba(r, g, b, a)"
  if (c.startsWith("#")) return c;
  const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  if (a === 0) return null;
  // marca-texto semitransparente: mistura com o branco do papel
  return "#" + [m[1], m[2], m[3]].map((x) => Math.round(Number(x) * a + 255 * (1 - a)).toString(16).padStart(2, "0")).join("");
}

// ------------------------------------------------------------ HTML → blocos
const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "PRE", "UL", "OL", "TABLE", "HR", "FIGURE", "IMG"]);

function runsOf(node, fmt = {}, out = []) {
  for (const n of node.childNodes) {
    if (n.nodeType === 3) {
      const text = n.textContent.replace(/\s+/g, " ");
      if (text) out.push({ text, ...fmt });
      continue;
    }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName;
    if (tag === "BR") { out.push({ text: "\n" }); continue; }
    if (tag === "UL" || tag === "OL" || tag === "TABLE" || tag === "FIGURE" || tag === "IMG") continue;
    const f = { ...fmt };
    if (tag === "B" || tag === "STRONG") f.b = true;
    if (tag === "I" || tag === "EM") f.i = true;
    if (tag === "U") f.u = true;
    if (tag === "S" || tag === "STRIKE" || tag === "DEL") f.s = true;
    if (tag === "MARK") f.bg = "#fff3a3";
    const st = n.style;
    if (st) {
      if (hex(st.color)) f.color = hex(st.color);
      if (hex(st.backgroundColor)) f.bg = hex(st.backgroundColor);
      if (/bold|[6-9]00/.test(st.fontWeight)) f.b = true;
      if (st.fontStyle === "italic") f.i = true;
      const dec = `${st.textDecoration} ${st.textDecorationLine}`;
      if (dec.includes("underline")) f.u = true;
      if (dec.includes("line-through")) f.s = true;
    }
    runsOf(n, f, out);
  }
  return out;
}
function tidy(runs) {
  // junta trechos iguais e tira espaços sobrando nas pontas
  const out = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    const same = last && ["b", "i", "u", "s", "color", "bg"].every((k) => last[k] === r[k]) && r.text !== "\n" && last.text !== "\n";
    if (same) last.text += r.text; else out.push({ ...r });
  }
  if (out.length) { out[0].text = out[0].text.replace(/^ +/, ""); out[out.length - 1].text = out[out.length - 1].text.replace(/[ \n]+$/, ""); }
  return out.filter((r) => r.text);
}
function cellText(td) {
  let s = "";
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) s += c.textContent.replace(/\s+/g, " ");
      else if (c.tagName === "BR") s += "\n";
      else if (c.nodeType === 1) {
        const block = ["P", "DIV", "LI"].includes(c.tagName);
        if (block && s && !s.endsWith("\n")) s += "\n";
        walk(c);
      }
    }
  };
  walk(td);
  return s.split("\n").map((x) => x.trim()).join("\n").trim();
}

function list(el, depth, out) {
  const kind = el.classList.contains("nb-check") ? "check" : el.tagName === "OL" ? "ol" : "ul";
  let n = Number(el.getAttribute("start")) || 1;
  for (const li of el.children) {
    if (li.tagName !== "LI") continue;
    out.push({ t: "li", kind, depth, n: n++, done: !!li.dataset.done, runs: tidy(runsOf(li)) });
    for (const sub of li.children) if (sub.tagName === "UL" || sub.tagName === "OL") list(sub, depth + 1, out);
  }
}

function blocksOf(root, out = [], jobs = []) {
  let loose = [];
  const flush = () => { const r = tidy(loose); if (r.length) out.push({ t: "p", runs: r }); loose = []; };
  for (const n of root.childNodes) {
    if (n.nodeType === 3) { loose.push(...runsOf({ childNodes: [n] })); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName;
    if (!BLOCK.has(tag)) { const r = runsOf({ childNodes: [n] }); loose.push(...r); continue; }
    flush();
    const align = ["center", "right", "justify"].includes(n.style?.textAlign) ? n.style.textAlign : undefined;
    if (tag === "P" || tag === "DIV") {
      if ([...n.children].some((c) => BLOCK.has(c.tagName) && c.tagName !== "IMG")) blocksOf(n, out, jobs);
      else {
        out.push({ t: "p", runs: tidy(runsOf(n)), align });
        n.querySelectorAll("img").forEach((img) => imgBlock(img, out, jobs));
      }
    } else if (/^H[1-4]$/.test(tag)) out.push({ t: "h", level: Number(tag[1]), runs: tidy(runsOf(n)), align });
    else if (tag === "BLOCKQUOTE") out.push({ t: "quote", runs: tidy(runsOf(n)) });
    else if (tag === "PRE") out.push({ t: "code", text: n.textContent.replace(/\n$/, "") });
    else if (tag === "HR") out.push({ t: "hr" });
    else if (tag === "UL" || tag === "OL") list(n, 0, out);
    else if (tag === "TABLE") {
      const rows = [...n.rows].map((tr) => [...tr.cells].map((c) => ({ text: cellText(c), head: c.tagName === "TH", bg: hex(c.style.backgroundColor) || undefined })));
      if (rows.length) out.push({ t: "table", rows });
    } else if (tag === "FIGURE" && n.classList.contains("nb-draw")) {
      const svg = n.querySelector("svg");
      if (svg && svg.childNodes.length) {
        const b = { t: "img" };
        out.push(b);
        jobs.push(drawingPng(svg, Number(n.dataset.h) || 320).then((r) => Object.assign(b, r)));
      }
    } else if (tag === "IMG") imgBlock(n, out, jobs);
    else if (tag === "FIGURE") blocksOf(n, out, jobs);
  }
  flush();
  return { out, jobs };
}
function imgBlock(img, out, jobs) {
  const b = { t: "img" };
  out.push(b);
  jobs.push(imagePng(img).then((r) => Object.assign(b, r)));
}

function loadImg(src) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}
async function drawingPng(svg, height) {
  // desenho usa currentColor (acompanha o tema): no arquivo sai escuro sobre branco
  const c = svg.cloneNode(true);
  c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  c.setAttribute("width", "1000"); c.setAttribute("height", String(height));
  c.setAttribute("style", "color:#1f2330");
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(c));
  try {
    const img = await loadImg(src);
    const k = 1.5, cv = document.createElement("canvas");
    cv.width = 1000 * k; cv.height = height * k;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return { src: cv.toDataURL("image/png"), w: 1000, h: height };
  } catch { return { t: "skip" }; }
}
async function imagePng(el) {
  const src = el.getAttribute("src") || "";
  try {
    const img = await loadImg(src);
    let w = img.naturalWidth, ht = img.naturalHeight;
    const want = Number(el.getAttribute("width"));
    if (want && w) { ht = Math.round((ht * want) / w); w = want; }
    if (/^data:image\/(png|jpe?g|gif);/i.test(src)) return { src, w, h: ht };
    const cv = document.createElement("canvas"); // webp etc.: o Office não abre, vira PNG
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    cv.getContext("2d").drawImage(img, 0, 0);
    return { src: cv.toDataURL("image/png"), w, h: ht };
  } catch { return { t: "skip" }; }
}

/** HTML (já limpo) de uma página → lista de blocos para o servidor. */
export async function htmlBlocks(html) {
  const box = document.createElement("div");
  box.innerHTML = html || "";
  const { out, jobs } = blocksOf(box);
  await Promise.all(jobs);
  return out.filter((b) => b.t !== "skip" && !(b.t === "p" && !b.runs.length));
}

// ------------------------------------------------------------ janela
/**
 * opt: { what: "página" | "caderno", name, pages: async () => [{ title, html }], pdf?: () => void }
 */
export function exportDialog(opt) {
  let busy = false;
  const grid = h("div", { class: "nbx-grid" }, FORMATS.filter(([f]) => f !== "pdf" || opt.pdf).map(([fmt, ic, label, hint]) =>
    h("button", { class: "nbx-opt", type: "button", onclick: () => run(fmt) },
      h("span", { class: "nbx-ic", "aria-hidden": "true" }, ic),
      h("span", { class: "nbx-t" }, h("b", {}, label), h("small", {}, hint)))));
  const note = h("p", { class: "muted nbx-note" }, opt.what === "caderno"
    ? "Cada página vira uma seção (no Excel, uma aba). O arquivo vai para a pasta Downloads e abre sozinho."
    : "O arquivo vai para a pasta Downloads e abre sozinho.");
  const close = modal(`Exportar ${opt.what}: ${opt.name || "Sem título"}`, h("div", {}, grid, note), [["Fechar", null, "ghost"]]);

  async function run(fmt) {
    if (busy) return;
    if (fmt === "pdf") { close(); opt.pdf(); return; }
    busy = true;
    grid.classList.add("busy");
    const label = FORMATS.find((x) => x[0] === fmt)[2];
    try {
      const raw = await opt.pages();
      const pages = [];
      for (const p of raw) pages.push({ title: p.title || "Sem título", icon: p.icon, blocks: await htmlBlocks(p.html) });
      const r = await api("POST", "/api/notebook/export", { format: fmt, name: opt.name, pages });
      close();
      toast(`${label} salvo em Downloads`, r.name, { kind: "ok", ms: 7000,
        actions: [["Mostrar na pasta", () => api("POST", "/api/export/reveal")]] });
    } catch (e) {
      toast(`Não exportei para ${label}`, e.message, { kind: "bad" });
    } finally { busy = false; grid.classList.remove("busy"); }
  }
}
