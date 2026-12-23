// Track · Caderno: páginas livres com texto formatado, listas, checklist, tabelas, calendário do
// mês e desenhos. Editor próprio (contenteditable + execCommand), sem bibliotecas externas.
// O conteúdo é HTML guardado no banco; ao abrir e ao colar passa por clean() (só tags/estilos
// seguros, sem scripts nem endereços externos).
import { S, api, h, dateField, icon, toast, confirmBox, MONTHS, DOW, todayISO, fmtFull, seg, gameToasts, modal, findLinks, openLink } from "./core.js";
import { openDrawing, drawingHTML } from "./drawing.js";
import { exportDialog } from "./nbexport.js";
import { calendarGoTo } from "./calendar.js";
import { renderStickies, loadStickies, stickyCount, flushStickies, addSticky } from "./stickies.js";
import { sideMini, setSideMini } from "./sidebar.js";
import { tellBox } from "./suggest.js";
import { LINE, lines, oneEach, okAttr, stripMarks, unmark } from "./nblines.js";
import { daySizes, resizeDay, resized } from "./nbcalsize.js";

const N = { pages: [], books: [], page: null, book: 0,  // book = caderno clicado (ou o da página aberta)
  ed: null, root: null, shell: null, list: null, range: null,
  timer: null, titleTimer: null, dirty: false, q: "", copied: "",
  closed: new Set(JSON.parse(localStorage.getItem("track.nbclosed") || "[]")) };

// ------------------------------------------------------------ limpeza do HTML
const KEEP = new Set(["P", "DIV", "BR", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "MARK",
  "H1", "H2", "H3", "H4", "BLOCKQUOTE", "PRE", "CODE", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY",
  "TR", "TD", "TH", "HR", "A", "IMG", "FIGURE", "SUB", "SUP", "SVG", "PATH", "G"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "TITLE", "HEAD",
  "NOSCRIPT", "TEMPLATE", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "VIDEO", "AUDIO", "CANVAS"]);
const ATTRS = {
  "*": ["style", "class", "colspan", "rowspan", "data-task", "data-owner", "data-to", "data-req", "data-due", "data-tag"],
  LI: ["data-done"], TABLE: ["data-month"], TD: ["data-date"], A: ["href", "data-page", "data-sid"], SPAN: ["data-person"],
  H1: ["data-fold"], H2: ["data-fold"], H3: ["data-fold"], IMG: ["src", "alt", "width"], FIGURE: ["data-h", "contenteditable"],
  SVG: ["viewbox", "xmlns", "preserveaspectratio"],
  PATH: ["d", "stroke", "stroke-width", "fill", "stroke-linecap", "stroke-linejoin", "opacity"],
};
const STYLE_OK = ["color", "background-color", "text-align", "font-weight", "font-style", "text-decoration",
  "text-decoration-line", "margin-left", "padding-left", "width", "vertical-align"];

export function clean(html, keepColors = true) {
  const doc = new DOMParser().parseFromString(`<body>${html || ""}</body>`, "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const comments = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((c) => c.remove());
  walk(doc.body, keepColors);
  return doc.body.innerHTML;
}
function walk(node, keepColors) {
  for (const el of [...node.children]) {
    const tag = el.tagName.toUpperCase();
    if (DROP.has(tag)) { el.remove(); continue; }
    if (!KEEP.has(tag)) { walk(el, keepColors); el.replaceWith(...el.childNodes); continue; }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (!(ATTRS["*"].includes(n) || (ATTRS[tag] || []).includes(n))) { el.removeAttribute(a.name); continue; }
      // trecho que virou tarefa: só um número, e não vale em texto vindo de fora
      if (n === "data-task" && (!keepColors || !/^\d+$/.test(a.value))) { el.removeAttribute(a.name); continue; }
      if (n === "href" && !/^(https?:|mailto:)/i.test(a.value.trim())) el.removeAttribute(a.name);
      if (n === "data-to" && (!keepColors || a.value.length > 120)) el.removeAttribute(a.name);
      if ((n === "data-req" || n === "data-due") && (!keepColors || !okAttr(n, a.value))) el.removeAttribute(a.name);
      if (n === "data-tag" && !TAGS.some((t) => t[0] === a.value)) el.removeAttribute(a.name);
      if (n === "data-fold" && a.value !== "1") el.removeAttribute(a.name);
      if (n === "data-page" && !/^\d+$/.test(a.value)) el.removeAttribute(a.name);
      if ((n === "data-sid" || n === "data-person" || n === "data-owner") && !/^[\w-]{1,40}$/.test(a.value)) el.removeAttribute(a.name);
      if (n === "src" && !/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(a.value.trim())) el.remove();
    }
    if (!el.isConnected) continue;
    if (el.hasAttribute("style")) {
      const keep = [];
      for (const p of STYLE_OK) {
        if (!keepColors && (p === "color" || p === "background-color")) continue;
        const v = el.style.getPropertyValue(p);
        if (v && !/url\(|expression|javascript/i.test(v)) keep.push(`${p}: ${v}`);
      }
      if (tag === "TR" && keepColors && /^\d+(\.\d+)?px$/.test(el.style.height) && el.closest(".nb-cal")) keep.push(`height: ${el.style.height}`); // altura da semana no calendário
      if (keep.length) el.setAttribute("style", keep.join("; ")); else el.removeAttribute("style");
    }
    if (el.hasAttribute("class")) {
      const c = (el.getAttribute("class") || "").split(/\s+/).filter((x) => x.startsWith("nb-") && (keepColors || x !== "nb-sent"));
      if (c.length) el.setAttribute("class", c.join(" ")); else el.removeAttribute("class");
    }
    walk(el, keepColors);
  }
}
const plain = (html) => (new DOMParser().parseFromString(`<body>${html || ""}</body>`, "text/html").body.textContent || "")
  .replace(/\s+/g, " ").trim();

// ------------------------------------------------------------ modelos de página
// planejar o mês: cada cor da legenda vira etiqueta ao enviar para o Calendário
const PLAN = [["Entrega", "#e5484d"], ["Reunião", "#3e63dd"], ["A fazer", "#30a46c"], ["Lembrete", "#e6b800"]];
const rgba = (hex, a = 0.3) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;
const legendHTML = () => `<p class="nb-legend"><b>Legenda:</b> ${PLAN.map(([l, c]) => `<span style="background-color: ${rgba(c)}">${l}</span>`).join(" · ")}</p>`;
function monthTable(y, m, hols = []) {
  const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate();
  const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
  const holBy = Object.fromEntries(hols.map((x) => [Number(x.date.slice(8, 10)), x.name]));
  let html = `${legendHTML()}<table class="nb-table nb-cal" data-month="${ym}"><thead><tr><th colspan="7">${MONTHS[m][0].toUpperCase() + MONTHS[m].slice(1)} ${y}</th></tr><tr>`;
  html += DOW.map((d) => `<th>${d}</th>`).join("") + "</tr></thead><tbody>";
  let day = 1 - first.getDay(); // semana começa no domingo
  while (day <= days) {
    html += "<tr>";
    for (let i = 0; i < 7; i++, day++) {
      if (day < 1 || day > days) { html += '<td class="nb-off"><br></td>'; continue; }
      const we = i === 0 || i === 6 ? " nb-we" : "";
      const hol = holBy[day] ? ` <span class="nb-hol">${holBy[day]}</span>` : "";
      html += `<td class="nb-day${we}" data-date="${ym}-${String(day).padStart(2, "0")}"><div class="nb-dn"><b>${day}</b>${hol}</div><div><br></div></td>`;
    }
    html += "</tr>";
  }
  return html + "</tbody></table><p><br></p>";
}
async function monthHTML(y, m) {
  const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
  const last = new Date(y, m + 1, 0).getDate();
  let hols = [];
  try {
    const d = await api("GET", `/api/calendar?start=${ym}-01&end=${ym}-${last}&month=${ym}`);
    hols = (d.holidays || []).filter((x) => ["national", "off", "optional"].includes(x.kind));  // feriado, folga e ponto facultativo
  } catch { /* sem feriados: o calendário sai igual */ }
  return monthTable(y, m, hols);
}
// ata de reunião (modelo e "Criar ata" da reunião do Outlook no Calendário)
const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function ataHTML(m = {}) {
  const day = m.date || todayISO();
  const when = m.all_day ? "dia inteiro" : m.time ? `${m.time}${m.end_time ? ` às ${m.end_time}` : ""}` : "";
  const row = "<tr><td><br></td><td><br></td><td><br></td></tr>";
  return `<h1>ATA DE REUNIÃO</h1>` +
    `<p><b>Reunião:</b> ${esc(m.title) || "<br>"}</p>` +
    `<p><b>Data:</b> ${fmtFull(day)}${when ? ` · ${esc(when)}` : ""}</p>` +
    (m.location ? `<p><b>Local:</b> ${esc(m.location)}</p>` : "") +
    `<p><b>Participantes:</b> </p>` +
    `<h2>Pauta</h2><ul class="nb-check"><li><br></li></ul>` +
    `<h2>Discussão</h2><p><br></p>` +
    `<h2>Decisões</h2><ul><li><br></li></ul>` +
    `<h2>Próximos passos</h2><table class="nb-table"><thead><tr><th>Ação</th><th>Responsável</th><th>Prazo</th></tr></thead><tbody>${row}${row}${row}</tbody></table><p><br></p>`;
}
const ataTitle = (m) => `ATA - ${m.title || "Reunião"} - ${fmtFull(m.date || todayISO())}`.slice(0, 120);
/** Abre o Caderno com a ata da reunião (cria se ainda não existe uma com o mesmo título). */
export async function createAta(m) {
  if (S.view !== "notebook") S.actions.go("notebook");
  for (let i = 0; i < 100 && !(N.ready && N.shell?.isConnected); i++) await new Promise((r) => setTimeout(r, 50));
  const title = ataTitle(m);
  const old = N.pages.find((p) => p.title === title);
  if (old) { await openPage(old.id); toast("Essa ata já existe", "Abri a que você começou antes.", { ms: 3000 }); return; }
  await createFrom(async () => [title, ataHTML(m)], "📝", curBook());
  toast("Ata criada", "Com o nome, a data e o horário da reunião.", { ms: 2500, kind: "ok" });
}
const TEMPLATES = [
  ["📄", "Página em branco", async () => ["", "<p><br></p>"]],
  ["📝", "Ata de reunião", async () => [`ATA - ${fmtFull(todayISO())}`, ataHTML()]],
  ["📅", "Calendário de um mês…", async () => {
    const ym = await askMonth();
    if (!ym) return null;
    return [`${MONTHS[ym.m][0].toUpperCase() + MONTHS[ym.m].slice(1)} ${ym.y}`, await monthHTML(ym.y, ym.m)];
  }],
  ["✅", "Lista de coisas", async () => ["Lista", '<h1>Lista</h1><ul class="nb-check"><li><br></li></ul>']],
  ["🎨", "Folha de desenho", async () => ["Desenho", drawingHTML(null, 420) + "<p><br></p>"]],
];
// qual mês o calendário novo mostra (com os feriados dele): grade de 12 meses, já no próximo
function askMonth() {
  return new Promise((resolve) => {
    const now = new Date();
    let y = now.getFullYear(), done = false, close = null;
    const end = (v) => { if (!done) { done = true; resolve(v); } };
    const yl = h("b", {}), grid = h("div", { class: "nb-mgrid" });
    const draw = () => {
      yl.textContent = String(y);
      grid.replaceChildren(...MONTHS.map((name, m) => h("button", {
        class: "nb-mbtn" + (y === now.getFullYear() && m === now.getMonth() ? " cur" : ""),
        title: y === now.getFullYear() && m === now.getMonth() ? "Este mês" : "",
        onclick: () => { close?.(); end({ y, m }); } }, name)));
    };
    draw();
    close = modal("📅 Calendário de qual mês?", h("div", { class: "nb-mpick" },
      h("div", { class: "ph" },
        h("button", { class: "icon-btn", "aria-label": "Ano anterior", onclick: () => { y--; draw(); } }, icon("left", 14)), yl,
        h("button", { class: "icon-btn", "aria-label": "Próximo ano", onclick: () => { y++; draw(); } }, icon("right", 14))),
      grid,
      h("small", { class: "muted" }, "Vem com os feriados e as folgas do mês escolhido.")),
    [["Cancelar", () => end(null), "ghost"]], () => end(null));
    // já no próximo mês (o mais pedido); dezembro → janeiro do ano que vem
    setTimeout(() => {
      if (now.getMonth() === 11) { y++; draw(); grid.children[0]?.focus(); } else grid.children[now.getMonth() + 1]?.focus();
    }, 40);
  });
}

// modelos feitos pela pessoa (⋯ da página › Salvar como modelo); ficam no banco (configuração nb_templates)
async function loadTpls() { N.tpls = await api("GET", "/api/nb-templates").catch(() => []); }
const allTemplates = () => [...TEMPLATES, ...(N.tpls || []).map((t) => [t.icon || "📄", t.name, async () => [t.name, t.content]])];
const ICONS = ["📄", "📝", "🗒️", "📌", "📅", "✅", "💡", "📊", "📈", "🧠", "🎯", "⭐", "🔥", "🧩", "📚", "🗂️", "💬", "🎨", "🐶", "☕", "🚀", "🔒", "❤️", "🏁"];
const BOOK_ICONS = ["📒", "📓", "📔", "📕", "📗", "📘", "📙", "🗂️", "💼", "🏠", "🎓", "💡", "📊", "🧪", "🎯", "⭐", "❤️", "🐶"];
const PAPERS = [["plain", "Liso"], ["lines", "Pautado"], ["grid", "Quadriculado"]];
const TEXT_COLORS = [["", "Padrão"], ["#e5484d", "Vermelho"], ["#f76b15", "Laranja"], ["#c99a06", "Amarelo"], ["#30a46c", "Verde"],
  ["#0f9fb5", "Azul-piscina"], ["#3e63dd", "Azul"], ["#8e4ec6", "Roxo"], ["#d6409f", "Rosa"], ["#8b8d98", "Cinza"]];
const MARKS = [["", "Sem destaque"], ["rgba(255, 214, 10, .45)", "Amarelo"], ["rgba(48, 164, 108, .35)", "Verde"],
  ["rgba(62, 99, 221, .32)", "Azul"], ["rgba(214, 64, 159, .32)", "Rosa"], ["rgba(247, 107, 21, .35)", "Laranja"]];

// ------------------------------------------------------------ tela
/** Volta ao começo: pesquisa limpa e nenhuma página aberta (ou a principal). O texto é gravado antes. */
export function resetNotebook() { N.q = ""; N.results = null; N.root = null; N.book = 0; }
export async function renderNotebook(root) {
  // a tela é refeita por refresh(): se o caderno já está aberto, só atualiza a lista (não perde o cursor)
  if (N.root === root && N.shell?.isConnected) { await loadList(); return; }
  await flush(); // clicou de novo na aba: grava a página antes de refazer a tela
  N.root = root;
  N.ready = false;
  S.onLeave = () => { leavePage(); return flush(); };
  clearInterval(N.listPoll);
  N.listPoll = setInterval(teamList, 10000);
  N.list = h("div", { class: "nb-list", role: "tree", "aria-label": "Pastas, cadernos e páginas" });
  await loadList();
  // pesquisa no TEXTO de todas as páginas (como no OneNote); Enter abre a primeira, Esc limpa
  const search = N.searchIn = h("input", { type: "search", placeholder: "Pesquisar nas páginas", "aria-label": "Pesquisar em todas as páginas",
    value: N.q, oninput: (e) => { N.q = e.target.value.trim(); clearTimeout(N.qTimer); N.qTimer = setTimeout(runSearch, 180); },
    onkeydown: (e) => {
      if (e.key === "Escape" && N.q) { e.preventDefault(); e.stopPropagation(); e.target.value = ""; N.q = ""; N.results = null; drawList(); clearFind(); }
      if (e.key === "Enter") { e.preventDefault(); N.list.querySelector(".nb-hit")?.click(); }
      if (e.key === "ArrowDown") { e.preventDefault(); N.list.querySelector(".nb-hit, .nb-item-b")?.focus(); }
    } });
  await Promise.all([loadStickies(), loadTpls()]);
  const side = h("aside", { class: "nb-side" },
    h("div", { class: "nb-side-top" },
      N.newBtn = h("button", { class: "btn primary nb-new", onclick: (e) => newHere(e.currentTarget) }),
      h("button", { class: "icon-btn nb-recent-btn", title: "Páginas abertas por último", "aria-label": "Páginas recentes",
        onclick: (e) => recentPop(e.currentTarget) }, h("span", { "aria-hidden": "true" }, "🕘")),
      h("button", { class: "icon-btn nb-hide-side", title: "Esconder esta lista (Ctrl+Shift+\\)", "aria-label": "Esconder a lista de cadernos",
        onclick: () => setNbSide(false) }, icon("panel", 16))),
    h("label", { class: "search nb-search", title: "Procura no texto de todas as páginas (Ctrl+F)" }, icon("search", 14), search), N.list,
    h("div", { class: "nb-side-foot" },
      h("button", { class: "btn ghost", title: "Novo caderno", onclick: () => newBook() }, icon("plus", 14), "Caderno"),
      h("button", { class: "btn ghost", title: "Nova pasta (agrupa cadernos)", onclick: () => newFolder() }, icon("plus", 14), "Pasta"),
      h("button", { class: "btn ghost nb-draft-btn", title: "Rascunho: folha em branco fora de pasta e caderno. Depois salve num caderno ou apague.",
        onclick: () => newDraft() }, h("span", { "aria-hidden": "true" }, "📝"), "Rascunho")));
  N.main = h("section", { class: "nb-main" });
  const showSide = h("button", { class: "nb-show-side", title: "Mostrar a lista de cadernos (Ctrl+Shift+\\)", "aria-label": "Mostrar a lista de cadernos",
    onclick: () => setNbSide(true) }, icon("panel", 15));
  N.shell = h("div", { class: "nb" }, side, sideSplitter(), N.main, showSide);
  applySideW();
  applyNbSide();
  applyFont();
  root.replaceChildren(N.shell);
  drawList();
  // abre vazio (escolha na lateral), a não ser que peçam uma página (busca, menu) ou haja página principal
  const want = N.openNext || Number(localStorage.getItem("track.nbhome"));
  const book = bookOf(N.openNextBook);
  N.openNext = N.openNextBook = 0;
  const first = !book && N.pages.find((p) => p.id === want);
  if (N.openStickies) { N.openStickies = false; await openStickies(); }
  else if (first) await openPage(first.id); else if (book) await openBook(book.id); else drawEmpty();
  N.ready = true;
  if (N.wantDraft) { N.wantDraft = false; await newDraft(); }
}

// lista de cadernos escondida (track.nbsidehide) e "só a folha" (esconde também o menu do Track)
const nbSideHidden = () => localStorage.getItem("track.nbsidehide") === "1";
function applyNbSide() {
  N.shell?.classList.toggle("side-hide", nbSideHidden());
  syncFocusBtn();
}
function setNbSide(show) {
  if (show) localStorage.removeItem("track.nbsidehide"); else localStorage.setItem("track.nbsidehide", "1");
  applyNbSide();
  if (show) N.shell?.querySelector(".nb-new")?.focus({ preventScroll: true });
}
export function toggleNbSide() { if (N.shell?.isConnected) setNbSide(nbSideHidden()); }
const focused = () => nbSideHidden() && sideMini();
export function toggleNbFocus() {
  if (!N.shell?.isConnected) return;
  const on = !focused();
  setSideMini(on);
  setNbSide(!on);
  if (on) N.ed?.focus({ preventScroll: true });
}
function syncFocusBtn() {
  const b = N.focusBtn;
  if (!b?.isConnected) return;
  const on = focused();
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  b.replaceChildren(icon(on ? "shrink" : "expand", 15));
  b.title = on ? "Mostrar os menus de novo (Ctrl+Shift+F)" : "Só a folha: esconde o menu e a lista de cadernos (Ctrl+Shift+F)";
}
document.addEventListener("track:side", syncFocusBtn);

function fontCtl() {
  N.fsLbl = h("span", { class: "nb-fs-n", "aria-live": "polite", title: "Tamanho da letra das páginas" }, String(fontSize()));
  return h("div", { class: "nb-fs", role: "group", "aria-label": "Tamanho da letra" },
    h("button", { type: "button", title: "Diminuir a letra (Ctrl+-)", "aria-label": "Diminuir a letra", onmousedown: (e) => e.preventDefault(), onclick: () => bumpFont(-1) }, "A−"),
    N.fsLbl,
    h("button", { type: "button", title: "Aumentar a letra (Ctrl++)", "aria-label": "Aumentar a letra", onmousedown: (e) => e.preventDefault(), onclick: () => bumpFont(1) }, "A+"));
}

// largura da lista lateral: arrastar a divisória (dois cliques volta ao padrão)
const SIDEW_KEY = "track.nbsidew";
function applySideW() {
  const w = Number(localStorage.getItem(SIDEW_KEY));
  if (w) N.shell.style.setProperty("--nb-side", `${w}px`); else N.shell.style.removeProperty("--nb-side");
}
function sideSplitter() {
  const sp = h("div", { class: "nb-split", role: "separator", "aria-orientation": "vertical", tabindex: "0",
    "aria-label": "Largura da lista de cadernos", title: "Arraste para mudar a largura · dois cliques volta ao padrão" });
  const side = () => N.shell.querySelector(".nb-side");
  const set = (w) => { localStorage.setItem(SIDEW_KEY, String(Math.max(180, Math.min(520, Math.round(w))))); applySideW(); };
  sp.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const start = side().getBoundingClientRect().width, x0 = e.clientX;
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("on");
    const mv = (ev) => set(start + ev.clientX - x0);
    const up = () => { sp.removeEventListener("pointermove", mv); sp.removeEventListener("pointerup", up); sp.classList.remove("on"); };
    sp.addEventListener("pointermove", mv);
    sp.addEventListener("pointerup", up);
  });
  sp.addEventListener("dblclick", () => { localStorage.removeItem(SIDEW_KEY); applySideW(); });
  sp.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    set(side().getBoundingClientRect().width + (e.key === "ArrowLeft" ? -20 : 20));
  });
  return sp;
}

// tamanho da letra das páginas (vale para todas; guardado neste PC)
const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 22, 24];
const fontSize = () => Number(localStorage.getItem("track.nbfont")) || 15;
function applyFont() {
  N.shell?.style.setProperty("--nb-fs", `${fontSize()}px`);
  if (N.fsLbl) N.fsLbl.textContent = String(fontSize());
}
function bumpFont(d) {
  const i = FONT_SIZES.indexOf(fontSize());
  const n = FONT_SIZES[Math.max(0, Math.min(FONT_SIZES.length - 1, (i < 0 ? 3 : i) + d))];
  if (n === 15) localStorage.removeItem("track.nbfont"); else localStorage.setItem("track.nbfont", String(n));
  applyFont();
}

async function loadList() {
  [N.pages, N.books, N.folders] = await Promise.all([api("GET", "/api/notebook"), api("GET", "/api/notebooks"), api("GET", "/api/nb-folders")]);
  N.folders = teamFirst(N.folders);
  if (N.list) drawList();
  if (N.ready && N.view === "folder" && N.main?.isConnected) drawFolder();  // pasta aberta: os cadernos dela acompanham
  else if (N.ready && N.book && !N.page && !N.view && N.main?.isConnected) drawEmpty();  // caderno aberto: a lista dele acompanha
  document.dispatchEvent(new CustomEvent("track:nb-changed"));
}
// o que chega da equipe aparece na lista sem refazer a tela (só olha se há caderno da equipe ou para descobrir um novo)
const sigOf = (books, pages) => JSON.stringify([books.map((b) => [b.id, b.name, b.pages, b.shared_id, b.folder_id, b.icon, b.color, b.share_to]),
  pages?.filter((p) => p.own_share || books.find((b) => b.id === p.book_id)?.shared_id).map((p) => [p.id, p.title, p.parent_id, p.position, p.icon, p.own_share])]);
async function teamList() {
  if (S.view !== "notebook" || document.hidden || !N.list?.isConnected) return;
  const books = await fetch("/api/notebooks").then((r) => r.ok ? r.json() : null).catch(() => null);
  if (!books) return;
  const team = books.some((b) => b.shared_id) || N.pages.some((p) => p.own_share);
  const pages = team ? await fetch("/api/notebook").then((r) => r.ok ? r.json() : null).catch(() => null) : null;
  if (team && !pages) return;
  if (sigOf(books, pages) !== sigOf(N.books, team ? N.pages : null)) await loadList();
}
const bookOf = (id) => N.books.find((b) => b.id === id);
const pagesOf = (bid) => N.pages.filter((p) => p.book_id === bid && !p.inbox);
const drafts = () => N.pages.filter((p) => p.inbox);
function curBook() {
  return bookOf(N.book)?.id || bookOf(Number(localStorage.getItem("track.nbbook")))?.id || N.books[0]?.id || null;
}
function saveClosed() { localStorage.setItem("track.nbclosed", JSON.stringify([...N.closed])); }
// recolhidos: caderno = id (número), pasta = "f<id>", página com subpáginas = "p<id>"
const keyF = (id) => `f${id}`, keyP = (id) => `p${id}`;
const isOpen = (k) => !N.closed.has(k);
function toggleNode(k) { if (N.closed.has(k)) N.closed.delete(k); else N.closed.add(k); saveClosed(); drawList(); }
// pai que vale: existe na lista (removido = a subpágina aparece solta)
const parentOf = (p) => (p.parent_id && N.pages.some((x) => x.id === p.parent_id) ? p.parent_id : null);
const kidsOf = (pid) => N.pages.filter((p) => parentOf(p) === pid);
const siblings = (p) => (p.inbox ? drafts() : N.pages.filter((x) => x.book_id === p.book_id && !x.inbox && parentOf(x) === parentOf(p)));
function depthOf(p) {
  let d = 1, cur = p;
  while (cur && parentOf(cur) && d < 10) { cur = N.pages.find((x) => x.id === cur.parent_id); d++; }
  return d;
}
const heightOf = (p) => 1 + Math.max(0, ...kidsOf(p.id).map(heightOf));

function drawList() {
  if (N.q) return drawResults();
  const out = [];
  // lembretes (post-its): sempre no topo, abre o mural
  const nst = stickyCount();
  out.push(h("div", { class: "nb-book nb-stk" + (N.view === "stickies" ? " on" : ""), role: "treeitem" },
    h("button", { class: "nb-book-t", onclick: () => openStickies(), title: "Post-its para lembrar de coisas, fora das páginas",
      "aria-current": N.view === "stickies" ? "page" : null },
    h("span", { class: "nb-chev", "aria-hidden": "true" }),
    h("span", { class: "nb-ic", "aria-hidden": "true" }, "📌"), h("b", {}, "Lembretes"), nst ? h("small", { class: "muted" }, String(nst)) : null)));
  out.push(h("div", { class: "nb-book nb-stk" + (N.view === "marks" ? " on" : ""), role: "treeitem" },
    h("button", { class: "nb-book-t", onclick: () => openMarks(), title: "Tudo o que você marcou com ⭐ ❓ 📌 💡, de todas as páginas",
      "aria-current": N.view === "marks" ? "page" : null },
    h("span", { class: "nb-chev", "aria-hidden": "true" }),
    h("span", { class: "nb-ic", "aria-hidden": "true" }, "🏷️"), h("b", {}, "Marcas"))));
  const favs = favPages();
  if (favs.length) {
    const open = isOpen("favs");
    out.push(h("div", { class: "nb-book nb-stk", role: "treeitem", "aria-expanded": String(open) },
      h("button", { class: "nb-book-t", "aria-expanded": String(open), onclick: () => toggleNode("favs"), title: "Páginas favoritas (⋯ da página › Favoritar)" },
        h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true" }, "›"),
        h("span", { class: "nb-ic", "aria-hidden": "true" }, "⭐"), h("b", {}, "Favoritas"), h("small", { class: "muted" }, String(favs.length)))));
    if (open) out.push(h("div", { class: "nb-favs", role: "group" }, favs.map((p) => h("button", {
      class: "nb-fav" + (N.page?.id === p.id ? " on" : ""), onclick: () => openPage(p.id), title: p.title || "Sem título" },
    h("span", { "aria-hidden": "true" }, p.icon || "📄"), h("span", {}, p.title || "Sem título")))));
  }
  // rascunhos: folhas soltas, em cima de tudo, até irem para um caderno
  const dr = drafts();
  if (dr.length) {
    const open = isOpen("drafts");
    out.push(h("div", { class: "nb-book nb-drafts", role: "treeitem", "aria-expanded": String(open) },
      h("button", { class: "nb-book-t", "aria-expanded": String(open), onclick: () => toggleNode("drafts"), title: "Folhas soltas: salve num caderno ou apague (⋯)" },
        h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true" }, "›"),
        h("span", { class: "nb-ic", "aria-hidden": "true" }, "📝"), h("b", {}, "Rascunhos"), h("small", { class: "muted" }, String(dr.length)))));
    if (open) out.push(h("div", { class: "nb-pages nb-drafts-in", role: "group" }, dr.map((p) => pageRow(p))));
  }
  const loose = N.books.filter((b) => !N.folders.some((f) => f.id === b.folder_id));
  for (const f of N.folders) {
    if (!f.shared_id && N.folders[N.folders.indexOf(f) - 1]?.shared_id) out.push(TEAM_SEP());
    const books = N.books.filter((b) => b.folder_id === f.id);
    const open = isOpen(keyF(f.id));
    out.push(folderRow(f, books.length, open));
    if (open) out.push(h("div", { class: "nb-folder-in", role: "group", style: { "--fc": f.color || "#e3a008" } },
      books.length ? books.flatMap(bookBlock) : h("div", { class: "nb-none muted" }, "Pasta vazia: arraste um caderno para cá")));
  }
  if (N.folders.at(-1)?.shared_id && loose.length) out.push(TEAM_SEP());
  loose.forEach((b) => out.push(...bookBlock(b)));
  N.list.replaceChildren(...(out.length ? out : [h("div", { class: "col-empty" }, "Nenhum caderno ainda")]));
  drawNewBtn();
}
// onde a página nova nasce: a pasta aberta (escolhe o caderno dela) ou o caderno atual. O botão diz qual.
const openFolderOf = () => (N.view === "folder" ? N.folders.find((f) => f.id === N.folder) : null);
function drawNewBtn() {
  if (!N.newBtn) return;
  const f = openFolderOf(), b = !f && bookOf(curBook());
  const name = f ? f.name : b ? b.name : "";
  N.newBtn.title = name ? `Nova página em ${name}` : "Nova página";
  N.newBtn.replaceChildren(icon("plus", 14), h("span", { class: "nb-new-t" }, "Nova página",
    name ? h("small", { class: "nb-new-in" }, `em ${name}`) : null));
}
function newHere(anchor) {
  const f = openFolderOf();
  if (!f) return newPage(anchor, curBook());
  const books = N.books.filter((b) => b.folder_id === f.id);
  if (books.length === 1) return newPage(anchor, books[0].id);
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" },
    h("div", { class: "nb-pop-h muted" }, books.length ? `Em qual caderno de ${f.name}?` : `A pasta ${f.name} ainda não tem caderno`),
    books.map((b) => h("button", { onclick: () => { close(); newPage(anchor, b.id); } }, h("span", { class: "nb-mi", "aria-hidden": "true" }, bookIcon(b, 15)), b.name)),
    books.length ? h("hr") : null,
    h("button", { onclick: () => { close(); newBook(true, f.id); } }, icon("plus", 14), "Novo caderno nesta pasta")));
}

/** Abre a pasta: os cadernos dela à direita; "Nova página" passa a perguntar em qual deles. */
async function openFolder(fid) {
  await flush();
  if (!N.folders.some((f) => f.id === fid)) return;
  N.page = null; N.ed = null; N.view = "folder"; N.folder = fid;
  localStorage.removeItem("track.nbpage");
  N.closed.delete(keyF(fid)); saveClosed();
  drawFolder();
  drawList();
}
function drawFolder() {
  const f = openFolderOf();
  if (!f) return drawEmpty();
  const books = N.books.filter((b) => b.folder_id === f.id);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  N.main.replaceChildren(h("div", { class: "nb-bookview" },
    h("header", {}, h("div", { class: "nb-empty-ic", "aria-hidden": "true", html: FOLDER_SVG(f.color || "#e3a008").replace(/"17"/g, '"44"') }),
      h("div", {}, f.shared_id ? h("small", { class: "muted" }, "👥 Pasta da equipe") : null, h("h2", {}, f.name),
        h("small", { class: "muted" }, books.length ? n(books.length, "caderno", "cadernos") : "Nenhum caderno ainda")),
      h("button", { class: "icon-btn", title: "Opções da pasta", "aria-label": `Opções da pasta ${f.name}`, onclick: (e) => folderMenu(e.currentTarget, f) }, icon("dots", 16))),
    books.length ? h("div", { class: "nb-bps" }, books.map((b) => h("button", { class: "nb-bp", style: { "--d": "0" }, onclick: () => openBook(b.id) },
      h("span", { "aria-hidden": "true" }, bookIcon(b, 18)), h("b", {}, b.name), b.shared_id ? TEAM_MARK(b) : null,
      h("small", { class: "muted" }, n(pagesOf(b.id).length, "página", "páginas"))))) : null,
    h("button", { class: "btn ghost nb-fnew", onclick: () => newBook(true, f.id) }, icon("plus", 14), "Novo caderno nesta pasta")));
}
function bookBlock(b) {
  const open = isOpen(b.id);
  const els = [bookRow(b, pagesOf(b.id).length, open)];
  if (open) {
    const roots = pagesOf(b.id).filter((p) => !parentOf(p)), n = stickyCount(b.id);
    els.push(h("div", { class: "nb-pages", role: "group", style: { "--bc": b.color || "var(--line)" } },
      n ? h("button", { class: "nb-bk-stk", title: `Lembretes do caderno ${b.name}`, onclick: () => openBookStickies(b.id) },
        h("span", { "aria-hidden": "true" }, "📌"), "Lembretes", h("small", { class: "muted" }, String(n))) : null,
      roots.length ? roots.map(pageTree) : h("div", { class: "nb-none muted" }, "Sem páginas")));
  }
  return els;
}
// página + subpáginas (recolhíveis), recuadas para a direita como no OneNote
function pageTree(p) {
  const kids = kidsOf(p.id);
  const open = isOpen(keyP(p.id));
  const row = pageRow(p, kids.length, open);
  if (!kids.length || !open) return row;
  return h("div", { class: "nb-sub-wrap" }, row, h("div", { class: "nb-sub", role: "group" }, kids.map(pageTree)));
}

// ícone do caderno: com cor, vira um caderno desenhado e pintado inteiro na cor (o emoji não muda de cor);
// se o ícone escolhido não é de caderno (💼, 🏠…), o emoji fica sobre um quadradinho cheio da cor
const NOTEBOOK_EMOJI = new Set(["📒", "📓", "📔", "📕", "📗", "📘", "📙"]);
export function bookIcon(b, size = 18) {
  const ic = b.icon || "📒";
  if (!b.color) return h("span", { class: "nb-bk-em", style: { fontSize: `${Math.round(size * 0.85)}px` } }, ic);
  if (!NOTEBOOK_EMOJI.has(ic)) {
    return h("span", { class: "nb-bk-tile", style: { "--bc": b.color, width: `${size + 2}px`, height: `${size + 2}px`, fontSize: `${Math.round(size * 0.68)}px` } }, ic);
  }
  return h("span", { class: "nb-bk-svg", html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">` +
    `<rect x="4" y="2" width="16.5" height="20" rx="2.6" fill="${b.color}"/>` +
    `<rect x="4" y="2" width="3.4" height="20" rx="1.6" fill="rgba(0,0,0,.25)"/>` +
    `<rect x="9.6" y="5.6" width="7.8" height="3.8" rx="1" fill="rgba(255,255,255,.88)"/>` +
    `<rect x="17.2" y="2" width="1.3" height="20" fill="rgba(0,0,0,.2)"/></svg>` });
}

const FOLDER_SVG = (c) => `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M3 6.6A1.6 1.6 0 0 1 4.6 5h4.2l2 2.2h8.6A1.6 1.6 0 0 1 21 8.8v8.6a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 17.4Z" fill="${c}"/><path d="M3 9.5h18" stroke="rgba(0,0,0,.18)" stroke-width="1.2"/></svg>`;
// anotações da equipe (0.8.3, nbshare.py): o caderno é igual aos outros; a linha "equipe" leva e traz pela pasta
// pastas da equipe em cima; uma linha fina as separa das só minhas (Subir/Descer anda dentro do grupo)
const teamFirst = (fs) => [...fs.filter((f) => f.shared_id), ...fs.filter((f) => !f.shared_id)];
const TEAM_SEP = () => h("div", { class: "nb-team-sep", role: "separator" });
const sameGroup = (f) => N.folders.filter((x) => !x.shared_id === !f.shared_id);
const TEAM_MARK = (x) => {
  const to = sharedWith(x);
  return h("span", { class: "nb-team-mk", title: to.length ? `Só com ${names(to.map((p) => p.nick))}` : "Da equipe: todos veem e editam" }, to.length ? "👤" : "👥");
};
const sharedWith = (x) => { try { return JSON.parse(x?.share_to || "[]"); } catch { return []; } };
const names = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`);
// antes de compartilhar: o que vai para a equipe, item por item
async function shareWhat(kind, x) {
  const stk = await loadStickies().catch(() => []);
  const books = kind === "nb-folders" ? N.books.filter((b) => b.folder_id === x.id) : [x];
  const live = (s) => !s.done;
  const nStk = stk.filter((s) => live(s) && (books.some((b) => b.id === s.book_id) || (kind === "nb-folders" && s.folder_id === x.id))).length;
  const nPages = books.reduce((n, b) => n + pagesOf(b.id).length, 0);
  const list = h("ul", { class: "nb-share-list" }, books.map((b) => {
    const ps = pagesOf(b.id).filter((p) => !parentOf(p));
    return h("li", {}, h("span", { class: "nb-mi" }, bookIcon(b, 15)), h("b", {}, b.name),
      h("small", { class: "muted" }, ` · ${pagesOf(b.id).length} ${pagesOf(b.id).length === 1 ? "página" : "páginas"}`),
      ps.length ? h("div", { class: "muted nb-share-pg" }, ps.slice(0, 6).map((p) => p.title || "Sem título").join(" · ") + (ps.length > 6 ? ` · e mais ${ps.length - 6}` : "")) : null);
  }));
  return new Promise((resolve) => {
    let done = false;
    const end = (v) => { if (!done) { done = true; resolve(v); } };
    modal(`👥 Compartilhar ${kind === "nb-folders" ? "a pasta" : "o caderno"} “${x.name}”`, h("div", { class: "nb-share" },
      h("p", { style: { margin: "0 0 8px" } }, `Vai para todos da equipe, que podem ver e editar: ${books.length} ${books.length === 1 ? "caderno" : "cadernos"}, ${nPages} ${nPages === 1 ? "página" : "páginas"}${nStk ? ` e ${nStk} ${nStk === 1 ? "lembrete" : "lembretes"}` : ""}.`),
      books.length ? list : h("p", { class: "muted" }, "A pasta ainda está vazia. O que você puser nela depois também vai."),
      h("p", { class: "muted", style: { margin: "8px 0 0", fontSize: "12.5px" } }, kind === "nb-folders" ? "Caderno que entrar na pasta depois também vai. Para deixar um de fora: ⋯ do caderno › Parar de compartilhar. O resto das suas Anotações continua só seu." : "Cada um recebe um aviso. O resto das suas Anotações continua só seu.")), [
      ["Cancelar", () => end(false), "ghost"], ["Compartilhar", () => end(true), "primary"]]);
    const obs = new MutationObserver(() => { if (document.getElementById("modal").hidden) { obs.disconnect(); end(false); } });
    obs.observe(document.getElementById("modal"), { attributes: true });
  });
}
// caderno ou página: com todos da equipe ou só com quem eu escolher (⋯ › Compartilhar, ou a faixa da página)
const shareHere = () => (N.page.own_share ? shareWith("notebook", N.pages.find((x) => x.id === N.page.id) || N.page) : shareWith("notebooks", bookOf(N.page.book_id)));
async function shareWith(kind, x) {
  const page = kind === "notebook", what = page ? "a página" : "o caderno", name = x.name || x.title || "Sem título";
  if (page && !x.own_share && bookOf(x.book_id)?.shared_id) return shareWith("notebooks", bookOf(x.book_id));
  if (!S.settings.team_id) {
    modal("👥 Compartilhar", h("p", { style: { margin: 0 } }, "Você ainda não está numa equipe. Entre pela aba Ranking ou em Configurações › Equipe."), [["Entendi", null, "primary"]]);
    return;
  }
  let people;
  try { people = await api("GET", "/api/team/people"); } catch { return; }
  const on = !!(page ? x.own_share : x.shared_id), now = sharedWith(x), mine = !x.share_owner || x.share_owner === S.settings.team_id;
  if (on && !mine) {
    modal(`👥 ${name}`, h("p", { style: { margin: 0 } }, `Dividiram ${what} com você${now.length > 1 ? ` e mais ${now.length - 1}` : ""}. Todos que participam veem e editam. Só quem compartilhou muda as pessoas.`), [
      ["Fechar", null, "ghost"], ["Sair", () => { setTimeout(() => (page ? removePage(x) : removeBook(x)), 0); }, "danger"]]);
    return;
  }
  let some = on ? now.length > 0 : true;
  const picked = new Set(now.map((p) => p.id));
  const box = h("div", { class: "nb-share" });
  const n = page ? 0 : pagesOf(x.id).length;
  const draw = () => box.replaceChildren(
    seg([[true, "Só com algumas pessoas"], [false, "Com toda a equipe"]], some, (v) => { some = v; draw(); }, "Com quem"),
    some ? (people.length ? h("div", { class: "sh-people", role: "group", "aria-label": "Pessoas" }, people.map((p) => {
      const b = h("button", { type: "button", class: "rk-pchip" + (picked.has(p.id) ? " on" : ""), "aria-pressed": String(picked.has(p.id)), onclick: () => {
        if (!picked.delete(p.id)) picked.add(p.id);
        b.classList.toggle("on", picked.has(p.id)); b.setAttribute("aria-pressed", String(picked.has(p.id)));
      } }, p.nick);
      return b;
    })) : h("p", { class: "muted" }, "Ainda não há colegas na sua equipe.")) : null,
    h("p", { class: "muted nb-share-tip" }, (page ? "Vai só esta página, sem o resto do caderno e sem as subpáginas." : `${n === 1 ? "Vai 1 página" : `Vão ${n} páginas`}, e as que você criar aqui depois.`)
      + " Quem participa vê e edita junto, e recebe um aviso."),
    some ? h("p", { class: "muted nb-share-tip" }, "A pessoa precisa do Track 0.8.21 ou mais novo. O arquivo fica na pasta da área: não use para senha ou assunto sigiloso.") : null);
  draw();
  const send = async (body) => {
    try { await api("POST", `/api/${kind}/${x.id}/team`, body); } catch { return false; }
    await loadList();
    if (N.page?.id && (page ? N.page.id === x.id : N.page.book_id === x.id)) {
      if (page) { const p = N.pages.find((q) => q.id === x.id); Object.assign(N.page, { own_share: p?.own_share, share_to: p?.share_to, share_owner: p?.share_owner }); }
      drawCrumb(); drawTeamBar();
    }
    return true;
  };
  modal(`👥 Compartilhar ${what} “${name.length > 40 ? name.slice(0, 40) + "…" : name}”`, box, [
    on ? ["Parar de compartilhar", async () => {
      if (await send({ on: false })) toast("Parou de compartilhar", "Continua com você. Para os outros, vai para Removidas.", { ms: 4000 });
    }, "danger"] : null,
    ["Cancelar", null, "ghost"],
    [on ? "Salvar" : "Compartilhar", async () => {
      if (some && !picked.size) { toast("Escolha pelo menos uma pessoa", null, { ms: 2500 }); return false; }
      if (!await send({ on: true, to: some ? [...picked] : null })) return false;
      toast(`👥 “${name}” compartilhad${page ? "a" : "o"}`, `Em alguns segundos aparece nas Anotações de ${some ? names(people.filter((p) => picked.has(p.id)).map((p) => p.nick)) : "todos da equipe"}.`, { kind: "good", ms: 4500 });
    }, "primary"]].filter(Boolean));
}
async function shareTeam(kind, x, on) {
  if (on && !(await shareWhat(kind, x))) return;
  if (!on && !(await confirmBox(`Parar de compartilhar “${x.name}”?`, "Continua com você, mas sai das Anotações dos outros (vai para as Removidas deles).", "Parar"))) return;
  try { await api("POST", `/api/${kind}/${x.id}/team`, { on }); } catch { return; }
  toast(on ? `👥 “${x.name}” agora é da equipe` : "Parou de compartilhar", on ? "Em alguns segundos aparece nas Anotações de todos." : "", { kind: "good" });
  await loadList(); drawCrumb(); if (N.page) drawTeamBar();
}
function folderRow(f, count, open) {
  const on = N.view === "folder" && N.folder === f.id;
  const t = h("button", { class: "nb-book-t", "aria-expanded": String(open), "aria-current": on ? "page" : null, title: `Abrir a pasta ${f.name}`,
    onclick: (e) => { if (on || e.target.closest(".nb-chev")) toggleNode(keyF(f.id)); else openFolder(f.id); }, ondblclick: () => renameFolder(f) },
  h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true", title: open ? "Recolher" : "Mostrar os cadernos" }, "›"),
  h("span", { class: "nb-fic", html: FOLDER_SVG(f.color || "#e3a008") }),
  h("b", {}, f.name), f.shared_id ? TEAM_MARK() : null, h("small", { class: "muted" }, String(count)));
  const dots = h("button", { class: "nb-dots", title: "Opções da pasta", "aria-label": `Opções da pasta ${f.name}`,
    onclick: (e) => { e.stopPropagation(); folderMenu(e.currentTarget, f); } }, icon("dots", 15));
  const row = h("div", { class: "nb-book nb-folder" + (on ? " on" : ""), role: "treeitem", "aria-expanded": String(open), "data-folder": f.id }, t, dots);
  row.addEventListener("contextmenu", (e) => { e.preventDefault(); folderMenu(dots, f); });
  // soltar um caderno na pasta = guardar nela
  row.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/nbbook")) { e.preventDefault(); row.classList.add("over"); } });
  row.addEventListener("dragleave", () => row.classList.remove("over"));
  row.addEventListener("drop", (e) => { e.preventDefault(); row.classList.remove("over"); setBookFolder(Number(e.dataTransfer.getData("text/nbbook")), f.id); });
  return row;
}

// clicar no nome abre o caderno; na setinha (ou de novo no que já está aberto) recolhe/mostra as páginas
function bookRow(b, count, open) {
  const on = !N.page && !N.view && N.book === b.id;
  const toggle = h("button", { class: "nb-book-t", "aria-expanded": String(open), "aria-current": on ? "page" : null, title: `Abrir o caderno ${b.name}`,
    onclick: (e) => { if (on || e.target.closest(".nb-chev")) toggleNode(b.id); else openBook(b.id); }, ondblclick: () => renameBook(b) },
  h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true", title: open ? "Recolher" : "Mostrar as páginas" }, "›"),
  h("span", { class: "nb-ic nb-bic", "aria-hidden": "true" }, bookIcon(b, 18)),
  h("b", {}, b.name), b.shared_id ? TEAM_MARK(b) : null, h("small", { class: "muted" }, String(count)));
  const dots = h("button", { class: "nb-dots", title: "Opções do caderno", "aria-label": `Opções do caderno ${b.name}`,
    onclick: (e) => { e.stopPropagation(); bookMenu(e.currentTarget, b); } }, icon("dots", 15));
  const row = h("div", { class: "nb-book" + (on ? " on" : ""), role: "treeitem", "aria-expanded": String(open), "data-book": b.id, draggable: "true",
    style: { "--bc": b.color || "transparent" } }, toggle, dots);
  row.addEventListener("contextmenu", (e) => { e.preventDefault(); bookMenu(dots, b); });
  row.addEventListener("dragstart", (e) => { if (e.target !== row) return; e.dataTransfer.setData("text/nbbook", String(b.id)); row.classList.add("drag"); });
  row.addEventListener("dragend", () => row.classList.remove("drag"));
  // soltar uma página no nome do caderno = mover para ele (fica em cima); soltar um caderno = vai para a pasta deste
  row.addEventListener("dragover", (e) => {
    const t = e.dataTransfer.types;
    if (t.includes("text/nbpage") || t.includes("text/nbbook")) { e.preventDefault(); row.classList.add("over"); }
  });
  row.addEventListener("dragleave", () => row.classList.remove("over"));
  row.addEventListener("drop", (e) => {
    e.preventDefault(); row.classList.remove("over");
    const page = Number(e.dataTransfer.getData("text/nbpage"));
    if (page) return moveToBook(page, b.id);
    const other = Number(e.dataTransfer.getData("text/nbbook"));
    if (other && other !== b.id) moveBookBefore(other, b);
  });
  return row;
}

function pageRow(p, nkids = 0, open = true) {
  const on = N.page?.id === p.id;
  const dots = h("button", { class: "nb-dots", title: "Opções da página", "aria-label": `Opções da página ${p.title || "sem título"}`,
    onclick: (e) => { e.stopPropagation(); pageMenu(e.currentTarget, p); } }, icon("dots", 15));
  const chev = nkids
    ? h("button", { class: "nb-pchev", title: open ? "Recolher as subpáginas" : "Mostrar as subpáginas", "aria-label": open ? "Recolher as subpáginas" : "Mostrar as subpáginas",
      "aria-expanded": String(open), onclick: (e) => { e.stopPropagation(); toggleNode(keyP(p.id)); } },
    h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true" }, "›"))
    : h("span", { class: "nb-pchev none", "aria-hidden": "true" });
  const el = h("div", { class: "nb-item" + (on ? " on" : ""), role: "treeitem", "aria-level": String(depthOf(p)), draggable: "true", "data-id": p.id },
    chev,
    h("button", { class: "nb-item-b", "aria-current": on ? "page" : null, onclick: () => openPage(p.id),
      onkeydown: (e) => {
        // Alt+Shift+→ vira subpágina da de cima; Alt+Shift+← sai de subpágina
        if (e.altKey && e.shiftKey && e.key === "ArrowRight") { e.preventDefault(); indentPage(p); }
        if (e.altKey && e.shiftKey && e.key === "ArrowLeft") { e.preventDefault(); outdentPage(p); }
      } },
    h("span", { class: "nb-ic", "aria-hidden": "true" }, p.icon || "📄"),
    h("span", { class: "nb-it" }, h("b", {}, p.title || "Sem título", isHome(p.id) ? h("span", { class: "nb-home", title: "Página principal (abre ao entrar)" }, " 🏠") : null, p.own_share ? TEAM_MARK(p) : null), h("small", {}, edited(p.updated_at)))),
    dots);
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); pageMenu(dots, p); });
  el.addEventListener("dragstart", (e) => { e.stopPropagation(); e.dataTransfer.setData("text/nbpage", String(p.id)); el.classList.add("drag"); });
  el.addEventListener("dragend", () => el.classList.remove("drag"));
  // soltar na parte da esquerda = fica antes desta; na da direita = vira subpágina dela
  el.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("text/nbpage")) return;
    e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect();
    const inside = e.clientX > r.left + r.width * 0.55 && depthOf(p) < 3;
    el.classList.toggle("over", !inside);
    el.classList.toggle("over-in", inside);
  });
  el.addEventListener("dragleave", () => el.classList.remove("over", "over-in"));
  el.addEventListener("drop", (e) => {
    e.preventDefault(); e.stopPropagation();
    const into = el.classList.contains("over-in");
    el.classList.remove("over", "over-in");
    const id = Number(e.dataTransfer.getData("text/nbpage"));
    if (into) makeChild(id, p.id); else movePage(id, p.id);
  });
  return el;
}
function edited(ts) {
  if (!ts) return "";
  const d = ts.slice(0, 10);
  return d === todayISO() ? `hoje ${ts.slice(11, 16)}` : fmtFull(d);
}

// ------------------------------------------------------------ pesquisa nas páginas
async function runSearch() {
  const q = N.q;
  if (!q) { N.results = null; drawList(); clearFind(); return; }
  N.results = null;
  drawList();
  let r = [];
  try { r = await api("GET", `/api/notebook/search?q=${encodeURIComponent(q)}`); } catch { /* fica vazio */ }
  if (q !== N.q) return;
  N.results = r;
  drawList();
}
const fold = (c) => { const n = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return n.length === 1 ? n : c.toLowerCase(); };
const qWords = () => N.q.split(/\s+/).map((w) => [...w].map(fold).join("")).filter(Boolean);
// texto com as palavras procuradas em <mark> (sem acento: "reuniao" acha "Reunião")
function marked(text, words) {
  const ch = [...String(text || "")];
  const low = ch.map(fold).join("");
  const hits = [];
  for (const w of words) for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, k + w.length)) hits.push([k, k + w.length]);
  hits.sort((a, b) => a[0] - b[0]);
  const out = [];
  let i = 0;
  for (const [a, b] of hits) {
    if (a < i) continue;
    if (a > i) out.push(ch.slice(i, a).join(""));
    out.push(h("mark", {}, ch.slice(a, b).join("")));
    i = b;
  }
  out.push(ch.slice(i).join(""));
  return out;
}
function drawResults() {
  const r = N.results;
  if (!r) { N.list.replaceChildren(h("div", { class: "nb-none muted" }, "Procurando…")); return; }
  const words = qWords();
  N.list.replaceChildren(
    h("div", { class: "nb-res-h muted" }, r.length ? `${r.length} página${r.length > 1 ? "s" : ""} com “${N.q}”` : `Nada encontrado para “${N.q}”`),
    ...r.map((x) => h("button", { class: "nb-hit" + (N.page?.id === x.id ? " on" : ""), onclick: async () => { await openPage(x.id); findIn(words); } },
      h("span", { class: "nb-hit-t" }, h("span", { "aria-hidden": "true" }, x.icon || "📄"), h("b", {}, marked(x.title || "Sem título", words))),
      h("small", { class: "nb-hit-b muted" }, `${x.book_icon || "📒"} ${x.book}`),
      x.snippet ? h("span", { class: "nb-hit-s" }, marked(x.snippet, words)) : null)));
}
// destaca as ocorrências na página aberta (sem mexer no HTML: CSS Custom Highlight)
function findIn(words) {
  clearFind();
  if (!N.ed || !words.length || !window.Highlight || !CSS.highlights) return;
  const ranges = [];
  const walker = document.createTreeWalker(N.ed, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    let low = "";
    for (let i = 0; i < n.data.length; i++) low += fold(n.data[i]);
    for (const w of words) {
      for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, k + w.length)) {
        const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + w.length); ranges.push(r);
      }
    }
  }
  if (!ranges.length) return;
  CSS.highlights.set("nb-find", new Highlight(...ranges));
  ranges[0].startContainer.parentElement?.scrollIntoView({ block: "center" });
}
function clearFind() { if (window.CSS?.highlights) CSS.highlights.delete("nb-find"); }

// ------------------------------------------------------------ mover páginas e cadernos
async function movePage(id, beforeId) {
  if (!id || id === beforeId) return;
  const target = N.pages.find((p) => p.id === beforeId);
  if (!target) return;
  const list = siblings(target).filter((p) => p.id !== id);
  const i = list.findIndex((p) => p.id === beforeId);
  const prev = list[i - 1]?.position, next = list[i]?.position;
  const pos = prev === undefined ? next - 1 : (prev + next) / 2;
  await patchPage(id, { position: pos, book_id: target.book_id, parent_id: parentOf(target), inbox: target.inbox ? 1 : 0 });
}
async function makeChild(id, parentId) {
  if (!id || id === parentId) return;
  const last = Math.max(0, ...kidsOf(parentId).filter((x) => x.id !== id).map((x) => x.position));
  N.closed.delete(keyP(parentId)); saveClosed();
  await patchPage(id, { parent_id: parentId, position: last + 1 });
}
async function indentPage(p) {
  const list = siblings(p), i = list.findIndex((x) => x.id === p.id);
  if (i <= 0) { toast("Não há página em cima", "Para virar subpágina, precisa de uma página logo acima no mesmo nível.", { ms: 3000 }); return; }
  await makeChild(p.id, list[i - 1].id);
  focusPage(p.id);
}
async function outdentPage(p) {
  const par = N.pages.find((x) => x.id === parentOf(p));
  if (!par) return;
  const list = siblings(par), j = list.findIndex((x) => x.id === par.id);
  const next = list[j + 1]?.position;
  await patchPage(p.id, { parent_id: parentOf(par), position: next === undefined ? par.position + 1 : (par.position + next) / 2 });
  focusPage(p.id);
}
const focusPage = (id) => N.list?.querySelector(`.nb-item[data-id="${id}"] .nb-item-b`)?.focus();
async function moveToBook(id, bid) {
  const p = N.pages.find((x) => x.id === id);
  if (!p) return;
  const top = Math.min(0, ...pagesOf(bid).filter((x) => x.id !== id).map((x) => x.position));
  N.closed.delete(bid); saveClosed();
  await patchPage(id, { book_id: bid, parent_id: null, position: top - 1, inbox: 0 });
  if (p.inbox) toast("Rascunho salvo", `Agora está em ${bookOf(bid)?.name || "um caderno"}.`, { ms: 2400, kind: "ok" });
  else if (p.book_id !== bid) toast("Página movida", `Agora está em ${bookOf(bid)?.name || "outro caderno"}${kidsOf(id).length ? ", com as subpáginas" : ""}.`, { ms: 2400, kind: "ok" });
}
async function shiftPage(p, dir) {
  const list = siblings(p);
  const i = list.findIndex((x) => x.id === p.id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = list[j].position;
  const b2 = list[j + dir]?.position;
  const pos = b2 === undefined ? a + dir : (a + b2) / 2;
  await patchPage(p.id, { position: pos });
}
async function patchPage(id, values) {
  try {
    const r = await api("PATCH", `/api/notebook/${id}`, values);
    if (N.page?.id === id) { N.page.book_id = r.book_id; N.page.parent_id = r.parent_id; N.page.inbox = r.inbox; drawCrumb(); }
  } catch (e) { toast("Não mudou", e.message, { kind: "bad" }); }
  await loadList();
}
async function setBookFolder(bid, fid) {
  if (!bid) return;
  await api("PATCH", `/api/notebooks/${bid}`, { folder_id: fid || null });
  if (fid) { N.closed.delete(keyF(fid)); saveClosed(); }
  await loadList();
}
async function moveBookBefore(bid, target) {
  const list = N.books.filter((x) => x.id !== bid);
  const i = list.findIndex((x) => x.id === target.id);
  const prev = list[i - 1]?.position, next = target.position;
  await api("PATCH", `/api/notebooks/${bid}`, { position: prev === undefined ? next - 1 : (prev + next) / 2, folder_id: target.folder_id || null });
  await loadList();
}

// ------------------------------------------------------------ menus ⋯
function menuBtn(ic, label, fn, cls) {
  return h("button", { class: cls || null, onclick: fn }, typeof ic === "string" && ic.length > 3 ? icon(ic, 14) : h("span", { class: "nb-mi", "aria-hidden": "true" }, ic), label);
}
const NB_COLORS = [["", "Sem cor"], ["#e5484d", "Vermelho"], ["#f76b15", "Laranja"], ["#e6b800", "Amarelo"], ["#30a46c", "Verde"],
  ["#12a594", "Verde-água"], ["#3e63dd", "Azul"], ["#8e4ec6", "Roxo"], ["#d6409f", "Rosa"], ["#8b8d98", "Cinza"]];
function colorGrid(cur, pick) {
  const known = NB_COLORS.some(([c]) => c === (cur || ""));
  // "Outra cor": o seletor de cor do Windows (qualquer cor)
  const custom = h("input", { type: "color", class: "nb-sw-in", value: cur || "#3e63dd", "aria-label": "Outra cor",
    onchange: (e) => pick(e.target.value.toLowerCase()) });
  return h("div", { class: "nb-colors-wrap" },
    h("div", { class: "nb-colors" }, NB_COLORS.map(([c, name]) =>
      h("button", { class: "nb-sw" + (c ? "" : " none") + ((cur || "") === c ? " on" : ""), title: name, "aria-label": name, "aria-pressed": String((cur || "") === c),
        style: { "--sw": c || "transparent" }, onclick: () => pick(c) }))),
    h("label", { class: "nb-sw-more" + (!known ? " on" : ""), title: "Escolher qualquer cor" },
      h("span", { class: "nb-sw", style: { "--sw": !known ? cur : "conic-gradient(#e5484d, #e6b800, #30a46c, #12a594, #3e63dd, #8e4ec6, #d6409f, #e5484d)" } }),
      "Outra cor…", custom));
}
function pageMenu(anchor, p) {
  const list = siblings(p), i = list.findIndex((x) => x.id === p.id);
  const others = N.books.filter((b) => b.id !== p.book_id);
  const depth = depthOf(p);
  popover(anchor, (close) => {
    const box = h("div", { class: "nb-pop-menu" });
    if (p.inbox) {  // rascunho: salvar num caderno ou apagar
      const draftMain = () => box.replaceChildren(...[
        N.page?.id !== p.id ? menuBtn("open", "Abrir", () => { close(); openPage(p.id); }) : null,
        menuBtn("📁", "Salvar em um caderno ›", () => box.replaceChildren(
          menuBtn("left", "Voltar", () => { draftMain(); box.querySelector("button")?.focus(); }), h("hr"),
          ...N.books.map((b) => menuBtn(h("span", { class: "nb-mi" }, bookIcon(b, 15)), b.name, () => { close(); moveToBook(p.id, b.id); })),
          menuBtn("plus", "Novo caderno…", async () => { close(); const b = await newBook(false); if (b) moveToBook(p.id, b.id); }))),
        menuBtn("edit", "Renomear…", () => { close(); renamePage(p); }),
        menuBtn("🕘", "Versões anteriores…", () => { close(); openVersions(p); }),
        h("hr"),
        menuBtn("trash", "Apagar o rascunho", () => { close(); removePage(p); }, "danger")].filter(Boolean));
      draftMain();
      return box;
    }
    const main = () => box.replaceChildren(...[
      N.page?.id !== p.id ? menuBtn("open", "Abrir", () => { close(); openPage(p.id); }) : null,
      depth < 3 ? menuBtn("plus", "Nova subpágina", () => { close(); newPage(anchor, p.book_id, p.id); }) : null,
      menuBtn("edit", "Renomear…", () => { close(); renamePage(p); }),
      menuBtn("🙂", "Trocar o ícone", () => icons()),
      menuBtn("copy", "Duplicar", () => { close(); duplicate(p.id); }),
      menuBtn("⭐", isFav(p.id) ? "Tirar das favoritas" : "Favoritar", () => { close(); toggleFav(p.id); }),
      menuBtn("🔗", "Copiar link da página", () => { close(); copyPageLink(p); }),
      menuBtn("👥", p.own_share ? "Compartilhada com…" : "Compartilhar…", () => { close(); shareWith("notebook", p); }),
      menuBtn("📋", "Salvar como modelo…", () => { close(); saveTemplate(p); }),
      menuBtn("🕘", "Versões anteriores…", () => { close(); openVersions(p); }),
      isHome(p.id)
        ? menuBtn("🏠", "Deixar de ser a página principal", () => { close(); setHome(null); })
        : menuBtn("🏠", "Tornar página principal (abre ao entrar)", () => { close(); setHome(p); }),
      h("hr"),
      i > 0 && depth + heightOf(p) - 1 < 3 ? menuBtn("→", "Virar subpágina da de cima (Alt+Shift+→)", () => { close(); indentPage(p); }) : null,
      parentOf(p) ? menuBtn("←", "Deixar de ser subpágina (Alt+Shift+←)", () => { close(); outdentPage(p); }) : null,
      i > 0 ? menuBtn("↑", "Subir", () => { close(); shiftPage(p, -1); }) : null,
      i >= 0 && i < list.length - 1 ? menuBtn("↓", "Descer", () => { close(); shiftPage(p, 1); }) : null,
      menuBtn("📁", "Mover para outro caderno ›", () => moveTo()),
      h("hr"),
      menuBtn("download", "Exportar (Word, Excel, PowerPoint…)", () => { close(); exportPage(p); }),
      menuBtn("🖨️", "Imprimir ou salvar PDF", async () => { close(); if (N.page?.id !== p.id) await openPage(p.id); printPage(); }),
      h("hr"),
      menuBtn("trash", "Remover página", () => { close(); removePage(p); }, "danger")].filter(Boolean));
    const icons = () => box.replaceChildren(h("div", { class: "nb-emojis" }, ICONS.map((ic) =>
      h("button", { onclick: () => { close(); setPageIcon(p, ic); } }, ic))));
    const moveTo = () => box.replaceChildren(
      menuBtn("left", "Voltar", () => { main(); box.querySelector("button")?.focus(); }),
      h("hr"),
      ...others.map((b) => menuBtn(h("span", { class: "nb-mi" }, bookIcon(b, 15)), b.name, () => { close(); moveToBook(p.id, b.id); })),
      menuBtn("plus", "Novo caderno…", async () => { close(); const b = await newBook(false); if (b) moveToBook(p.id, b.id); }));
    main();
    return box;
  });
}
function bookMenu(anchor, b) {
  const i = N.books.findIndex((x) => x.id === b.id);
  popover(anchor, (close) => {
    const box = h("div", { class: "nb-pop-menu" });
    const back = () => menuBtn("left", "Voltar", () => { main(); box.querySelector("button")?.focus(); });
    const main = () => box.replaceChildren(...[
      h("div", { class: "nb-pop-h muted" }, "Criar neste caderno"),
      ...allTemplates().map(([ic, label, make]) => menuBtn(ic, label, () => { close(); createFrom(make, ic, b.id); })),
      menuBtn("📌", "Lembrete", () => { close(); openBookStickies(b.id, true); }),
      h("hr"),
      menuBtn("edit", "Renomear…", () => { close(); renameBook(b); }),
      menuBtn("🙂", "Trocar o ícone", () => box.replaceChildren(back(), h("hr"), h("div", { class: "nb-emojis" }, BOOK_ICONS.map((ic) =>
        h("button", { onclick: async () => { close(); await api("PATCH", `/api/notebooks/${b.id}`, { icon: ic }); await loadList(); drawCrumb(); } }, ic))))),
      menuBtn("🎨", "Cor do caderno ›", () => box.replaceChildren(back(), h("hr"), colorGrid(b.color, async (c) => {
        close(); await api("PATCH", `/api/notebooks/${b.id}`, { color: c }); await loadList(); drawCrumb();
      }))),
      menuBtn("📁", "Mover para pasta ›", () => box.replaceChildren(back(), h("hr"),
        ...N.folders.filter((f) => f.id !== b.folder_id).map((f) => menuBtn(h("span", { class: "nb-fic", html: FOLDER_SVG(f.color || "#e3a008") }), f.name, () => { close(); setBookFolder(b.id, f.id); })),
        b.folder_id ? menuBtn("↩", "Tirar da pasta", () => { close(); setBookFolder(b.id, null); }) : null,
        menuBtn("plus", "Nova pasta…", async () => { close(); const f = await newFolder(); if (f) setBookFolder(b.id, f.id); }))),
      i > 0 ? menuBtn("↑", "Subir", () => { close(); shiftBook(b, -1); }) : null,
      i < N.books.length - 1 ? menuBtn("↓", "Descer", () => { close(); shiftBook(b, 1); }) : null,
      h("hr"),
      menuBtn("👥", b.shared_id ? "Compartilhado com…" : "Compartilhar…", () => { close(); shareWith("notebooks", b); }),
      menuBtn("download", "Exportar o caderno…", () => { close(); exportBook(b); }),
      h("hr"),
      menuBtn("trash", "Remover caderno", () => { close(); removeBook(b); }, "danger")].filter(Boolean));
    main();
    return box;
  });
}
function folderMenu(anchor, f) {
  const g = sameGroup(f), i = g.findIndex((x) => x.id === f.id);
  popover(anchor, (close) => {
    const box = h("div", { class: "nb-pop-menu" });
    const main = () => box.replaceChildren(...[
      menuBtn("plus", "Novo caderno nesta pasta", () => { close(); newBook(true, f.id); }),
      menuBtn("edit", "Renomear…", () => { close(); renameFolder(f); }),
      menuBtn("🎨", "Cor da pasta ›", () => box.replaceChildren(menuBtn("left", "Voltar", () => { main(); box.querySelector("button")?.focus(); }), h("hr"),
        colorGrid(f.color, async (c) => { close(); await api("PATCH", `/api/nb-folders/${f.id}`, { color: c }); await loadList(); }))),
      i > 0 ? menuBtn("↑", "Subir", () => { close(); shiftFolder(f, -1); }) : null,
      i < g.length - 1 ? menuBtn("↓", "Descer", () => { close(); shiftFolder(f, 1); }) : null,
      h("hr"),
      f.shared_id ? menuBtn("👥", "Parar de compartilhar a pasta", () => { close(); shareTeam("nb-folders", f, false); })
        : menuBtn("👥", "Compartilhar a pasta com a equipe", () => { close(); shareTeam("nb-folders", f, true); }),
      menuBtn("trash", "Apagar a pasta (os cadernos ficam)", () => { close(); removeFolder(f); }, "danger")].filter(Boolean));
    main();
    return box;
  });
}
async function newFolder() {
  const name = await askName("Nova pasta", "", "Nome da pasta (ex.: Trabalho, Pessoal, Cursos)", "Criar");
  if (name === null) return null;
  const f = await api("POST", "/api/nb-folders", { name: name || "Nova pasta" });
  await loadList();
  toast(`Pasta “${f.name}” criada`, "Arraste cadernos para ela ou use ⋯ › Mover para pasta.", { ms: 3200, kind: "ok" });
  return f;
}
async function renameFolder(f) {
  const v = await askName("Renomear pasta", f.name, "Nome da pasta");
  if (!v) return;
  await api("PATCH", `/api/nb-folders/${f.id}`, { name: v });
  await loadList();
}
async function shiftFolder(f, dir) {
  const g = sameGroup(f), i = g.findIndex((x) => x.id === f.id), j = i + dir;
  if (j < 0 || j >= g.length) return;
  const a = g[j].position, b2 = g[j + dir]?.position;
  await api("PATCH", `/api/nb-folders/${f.id}`, { position: b2 === undefined ? a + dir : (a + b2) / 2 });
  await loadList();
}
async function removeFolder(f) {
  const n = N.books.filter((b) => b.folder_id === f.id).length;
  if (n && !(await confirmBox(`Apagar a pasta “${f.name}”?`, `Só a pasta some: ${n === 1 ? "o caderno dela fica" : `os ${n} cadernos dela ficam`} na lista, fora de pasta. Nenhuma página é removida.`, "Apagar a pasta"))) return;
  await api("DELETE", `/api/nb-folders/${f.id}`);
  N.closed.delete(keyF(f.id)); saveClosed();
  await loadList();
  toast("Pasta apagada", n ? "Os cadernos continuam na lista." : null, { ms: 2600 });
}

// ------------------------------------------------------------ nomes
function askName(title, value, label, okLabel = "Salvar") {
  return new Promise((resolve) => {
    let done = false;
    const input = h("input", { type: "text", value: value || "", maxlength: "120", "aria-label": label, class: "nb-name-in",
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } } });
    const close = modal(title, h("label", { class: "field" }, h("span", {}, label), input), [
      ["Cancelar", () => finish(false), "ghost"], [okLabel, () => finish(true), "primary"]]);
    setTimeout(() => input.select(), 40);
    function finish(ok) {
      if (done) return;
      done = true;
      resolve(ok ? input.value.trim() : null);
      close();
    }
    const obs = new MutationObserver(() => { if (document.getElementById("modal").hidden) { obs.disconnect(); if (!done) { done = true; resolve(null); } } });
    obs.observe(document.getElementById("modal"), { attributes: true });
  });
}
async function renamePage(p) {
  const v = await askName("Renomear página", p.title, "Nome da página");
  if (v === null) return;
  if (N.page?.id === p.id) {
    N.page.title = v;
    if (N.titleIn) N.titleIn.value = v;
    clearTimeout(N.titleTimer); N.titleTimer = null;
  }
  await patchPage(p.id, { title: v });
}
async function setPageIcon(p, ic) {
  if (N.page?.id === p.id) { N.page.icon = ic; if (N.iconBtn) N.iconBtn.textContent = ic; }
  await patchPage(p.id, { icon: ic });
}
async function newBook(openFirst = true, folderId = null) {
  const name = await askName("Novo caderno", "", "Nome do caderno (ex.: Reuniões, Estudos, Projeto X)", "Criar");
  if (name === null) return null;
  const b = await api("POST", "/api/notebooks", { name: name || "Novo caderno", folder_id: folderId });
  if (folderId) { N.closed.delete(keyF(folderId)); saveClosed(); }
  localStorage.setItem("track.nbbook", String(b.id));
  if (openFirst) { await createFrom(TEMPLATES[0][2], "📄", b.id); toast(`Caderno “${b.name}” criado`, "Já com uma página em branco.", { ms: 2600, kind: "ok" }); }
  else await loadList();
  return b;
}
async function renameBook(b) {
  const v = await askName("Renomear caderno", b.name, "Nome do caderno");
  if (!v) return;
  await api("PATCH", `/api/notebooks/${b.id}`, { name: v });
  await loadList();
  drawCrumb();
}
async function shiftBook(b, dir) {
  const i = N.books.findIndex((x) => x.id === b.id), j = i + dir;
  if (j < 0 || j >= N.books.length) return;
  const a = N.books[j].position, b2 = N.books[j + dir]?.position;
  await api("PATCH", `/api/notebooks/${b.id}`, { position: b2 === undefined ? a + dir : (a + b2) / 2 });
  await loadList();
}
async function removeBook(b) {
  const n = pagesOf(b.id).length;
  const text = n
    ? `O caderno some e ${n === 1 ? "a página dele vai" : `as ${n} páginas dele vão`} para Configurações › Removidas (dá para restaurar de lá; volta no primeiro caderno).`
    : "O caderno está vazio.";
  const ns = stickyCount(b.id) ? " Os lembretes dele não somem: voltam para o mural geral." : "";
  if (!(await confirmBox(`Remover o caderno “${b.name}”?`, text + ns, "Remover caderno", true))) return;
  if (N.page?.book_id === b.id) await flush();
  await api("DELETE", `/api/notebooks/${b.id}`);
  N.closed.delete(b.id); saveClosed();
  const here = N.page ? N.page.book_id === b.id : !N.book || N.book === b.id;
  if (N.book === b.id) N.book = 0;
  await loadStickies();
  await loadList();
  if (here) {
    const next = N.pages[0];
    if (next) await openPage(next.id); else drawEmpty();
  }
  toast("Caderno removido", n ? "As páginas estão em Configurações › Removidas." : null, { ms: 4000 });
}

// ------------------------------------------------------------ exportar
async function pageHTML(id) {
  if (N.page?.id === id && N.ed) return N.ed.innerHTML;
  const p = await api("GET", `/api/notebook/${id}`);
  return clean(p.content);
}
async function exportPage(p) {
  await flush();
  exportDialog({ what: "página", name: p.title || "Sem título",
    pages: async () => [{ title: p.title, icon: p.icon, html: await pageHTML(p.id) }],
    pdf: async () => { if (N.page?.id !== p.id) await openPage(p.id); printPage(); } });
}
async function exportBook(b) {
  await flush();
  const list = pagesOf(b.id);
  if (!list.length) { toast("Caderno vazio", "Não há páginas para exportar.", { ms: 2500 }); return; }
  exportDialog({ what: "caderno", name: b.name,
    pages: async () => { const out = []; for (const p of list) out.push({ title: p.title, icon: p.icon, html: await pageHTML(p.id) }); return out; } });
}

// página principal: abre sozinha ao entrar em Anotações (sem ela, a tela abre vazia)
const isHome = (id) => Number(localStorage.getItem("track.nbhome")) === id;
function setHome(p) {
  if (p) localStorage.setItem("track.nbhome", String(p.id)); else localStorage.removeItem("track.nbhome");
  drawList();
  toast(p ? `🏠 "${p.title || "Sem título"}" é a página principal` : "Sem página principal", p ? "Abre sozinha ao entrar em Anotações." : "Anotações vai abrir vazia.", { kind: "ok", ms: 2500 });
}

/** Abre o caderno: as páginas dele à direita; "Nova página" passa a criar nele. */
async function openBook(id) {
  await flush();
  if (!bookOf(id)) return;
  N.book = id;
  localStorage.setItem("track.nbbook", String(id));
  N.closed.delete(id); saveClosed();
  drawEmpty();
  drawList();
}
function bookPages(b) {
  const row = (p, d) => [h("button", { class: "nb-bp", style: { "--d": String(d) }, onclick: () => openPage(p.id) },
    h("span", { "aria-hidden": "true" }, p.icon || "📄"), h("b", {}, p.title || "Sem título"), h("small", { class: "muted" }, edited(p.updated_at))),
  ...kidsOf(p.id).flatMap((x) => row(x, d + 1))];
  return pagesOf(b.id).filter((p) => !parentOf(p)).flatMap((p) => row(p, 0));
}

// nada aberto: o caderno clicado (com as páginas dele) ou o convite para escolher
function drawEmpty() {
  N.page = null; N.ed = null; N.view = "";
  const b = bookOf(curBook());
  if (b && N.book === b.id) {
    const rows = bookPages(b), f = N.folders.find((x) => x.id === b.folder_id);
    const wall = h("div", { class: "nb-bookst" });
    N.main.replaceChildren(h("div", { class: "nb-bookview" },
      h("header", {}, h("div", { class: "nb-empty-ic", "aria-hidden": "true" }, bookIcon(b, 40)),
        h("div", {}, f ? h("small", { class: "muted" }, f.name) : null, h("h2", {}, b.name),
          h("small", { class: "muted" }, rows.length ? `${rows.length} ${rows.length === 1 ? "página" : "páginas"}` : "Nenhuma página ainda")),
        h("button", { class: "icon-btn", title: "Opções do caderno", "aria-label": `Opções do caderno ${b.name}`, onclick: (e) => bookMenu(e.currentTarget, b) }, icon("dots", 16))),
      rows.length ? h("div", { class: "nb-bps" }, rows) : null,
      wall,
      h("h3", {}, "Nova página neste caderno"),
      h("div", { class: "nb-tpls" }, allTemplates().map(([ic, label, make]) =>
        h("button", { class: "nb-tpl", onclick: () => createFrom(make, ic, b.id) }, h("span", { "aria-hidden": "true" }, ic), label)))));
    N.wall = renderStickies(wall, { ...stickyOpts(), book: b.id });
    return;
  }
  N.main.replaceChildren(h("div", { class: "nb-empty" },
    h("div", { class: "nb-empty-ic", "aria-hidden": "true" }, b ? bookIcon(b, 44) : "📓"),
    h("h2", {}, b ? b.name : "Seu caderno"),
    h("p", { class: "muted" }, N.pages.length
      ? "Escolha uma página na lateral ou comece uma nova. Para abrir sempre a mesma ao entrar: menu ⋯ da página › Tornar página principal."
      : "Uma folha para o que quiser: anotações, listas, tabelas, calendário e desenhos. Salva sozinho."),
    h("div", { class: "nb-tpls" }, allTemplates().map(([ic, label, make]) =>
      h("button", { class: "nb-tpl", onclick: () => createFrom(make, ic, curBook()) }, h("span", { "aria-hidden": "true" }, ic), label)))));
}

// mural de lembretes (post-its) no lugar da página
async function openStickies() {
  await flush();
  N.page = null; N.ed = null; N.view = "stickies";
  localStorage.removeItem("track.nbpage");
  drawList();
  await renderStickies(N.main, stickyOpts());
}
const stickyOpts = () => ({ onChange: () => drawList(), books: () => N.books, folders: () => N.folders || [], icon: bookIcon,
  folderIcon: (f) => h("span", { class: "nb-fic", html: FOLDER_SVG(f.color || "#e3a008") }) });
/** Caderno aberto, com os lembretes dele à vista (novo = já cria um). */
async function openBookStickies(bid, fresh) {
  if (N.page || N.view || N.book !== bid) await openBook(bid);
  await N.wall;
  N.main.querySelector(".nb-bookst")?.scrollIntoView({ block: "nearest" });
  if (fresh) addSticky();
}
/** Abre as Anotações já no mural de lembretes (busca global, atalhos). */
export function openStickiesView() {
  if (N.shell?.isConnected) { openStickies(); return; }
  N.openStickies = true;
  S.actions.go("notebook");
}

// versões anteriores da página: lista à esquerda, como estava à direita; restaurar guarda a de agora
async function openVersions(p) {
  await flush();
  let list;
  try { list = await api("GET", `/api/notebook/${p.id}/versions`); } catch { return; }
  if (!list.length) {
    modal("Versões anteriores", h("p", { class: "muted", style: { margin: 0 } },
      "Ainda não há versões guardadas desta página. O Track guarda como a página estava quando você volta a escrever depois de uma pausa, " +
      "a cada 10 minutos escrevendo e sempre que muita coisa é apagada de uma vez."), [["Fechar", null, "primary"]]);
    return;
  }
  let pick = null;
  const prev = h("div", { class: "nbv-prev nb-ed", "aria-label": "Como a página estava" });
  const kb = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
  const rows = list.map((v) => h("button", { class: "nbv-row", onclick: async (e) => {
    rows.forEach((r) => r.classList.remove("on"));
    e.currentTarget.classList.add("on");
    pick = v.id;
    prev.innerHTML = "";
    prev.append(h("span", { class: "muted" }, "Abrindo…"));
    try { prev.innerHTML = clean((await api("GET", `/api/nb-versions/${v.id}`)).content) || "<p class=\"muted\">(vazia)</p>"; } catch { prev.textContent = ""; }
  } }, h("b", {}, `${fmtFull(v.saved_at.slice(0, 10))} ${v.saved_at.slice(11, 16)}`),
  h("small", { class: "muted" }, `${v.title || "Sem título"} · ${kb(v.size)}`), h("span", { class: "nbv-pv muted" }, v.preview || "(sem texto)")));
  modal(`Versões anteriores · ${p.title || "Sem título"}`, h("div", { class: "nbv" },
    h("p", { class: "muted nbv-tip" }, "Escolha uma versão para ver como estava. Restaurar não perde nada: a página de agora também vira uma versão."),
    h("div", { class: "nbv-grid" }, h("div", { class: "nbv-list" }, rows), prev)), [
    ["Fechar", null, "ghost"],
    ["Restaurar esta versão", async () => {
      if (!pick) { toast("Escolha uma versão na lista", null, { ms: 2000 }); return false; }
      try { await api("POST", `/api/nb-versions/${pick}/restore`); } catch { return false; }
      await loadList();
      await openPage(p.id);
      toast("Página restaurada", "A versão de antes ficou guardada em Versões anteriores.", { ms: 4000, kind: "ok" });
    }, "primary"]]);
  document.querySelector("#modal .modal-box")?.classList.add("nbv-box");
  rows[0]?.click();
}

async function createFrom(make, icon_, bookId, parentId = null, inbox = false) {
  await flush();
  const made = await make();
  if (!made) return;  // desistiu (ex.: não escolheu o mês)
  const [title, content] = made;
  let p;
  try { p = await api("POST", "/api/notebook", { title, content, icon: icon_, book_id: bookId || curBook(), parent_id: parentId, inbox }); } catch (e) {
    toast("Não criei a página", e.message, { kind: "bad" }); return;
  }
  if (parentId) N.closed.delete(keyP(parentId));
  if (inbox) { N.closed.delete("drafts"); saveClosed(); }
  else if (p.book_id) { N.closed.delete(p.book_id); saveClosed(); localStorage.setItem("track.nbbook", String(p.book_id)); }
  await loadList();
  await openPage(p.id, !inbox);
  if (inbox) setTimeout(() => N.ed?.focus(), 30);  // rascunho: já começa escrevendo no texto
}
/** Rascunho: folha em branco solta (fora de pasta e caderno); depois salva num caderno ou apaga. */
export async function newDraft() {
  if (!N.shell?.isConnected) { N.wantDraft = true; S.actions.go("notebook"); return; }
  const now = new Date();
  const title = `Rascunho ${fmtFull(todayISO())} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  await createFrom(async () => [title, "<p><br></p>"], "📝", null, null, true);
}

function newPage(anchor, bookId, parentId = null) {
  const par = parentId && N.pages.find((x) => x.id === parentId);
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" },
    par ? h("div", { class: "nb-pop-h muted" }, `Subpágina de ${par.title || "Sem título"}`)
      : N.books.length > 1 ? h("div", { class: "nb-pop-h muted" }, `Em ${bookOf(bookId)?.name || "caderno"}`) : null,
    TEMPLATES.map(([ic, label, make]) => h("button", { onclick: () => { close(); createFrom(make, ic, bookId, parentId); } },
      h("span", { "aria-hidden": "true" }, ic), label)),
    N.tpls?.length ? [h("hr"), h("div", { class: "nb-pop-h muted" }, "Seus modelos"), ...N.tpls.map((t) => h("div", { class: "nb-tpl-row" },
      h("button", { onclick: () => { close(); createFrom(async () => [t.name, t.content], t.icon || "📄", bookId, parentId); } },
        h("span", { "aria-hidden": "true" }, t.icon || "📄"), t.name),
      h("button", { class: "nb-tpl-x", title: "Apagar este modelo", "aria-label": `Apagar o modelo ${t.name}`, onclick: async () => {
        close();
        if (!(await confirmBox(`Apagar o modelo “${t.name}”?`, "As páginas já criadas com ele continuam.", "Apagar"))) return;
        await api("DELETE", `/api/nb-templates/${t.id}`).catch(() => {}); await loadTpls();
      } }, "×")))] : null));
}

async function openPage(id, focusTitle = false) {
  await flush();
  let page;
  try { page = await api("GET", `/api/notebook/${id}`); } catch (e) {
    toast("Não abri a página", e.message, { kind: "bad" });
    return;
  }
  N.page = page; N.view = "page";
  if (!page.inbox && page.book_id) { N.book = page.book_id; localStorage.setItem("track.nbbook", String(page.book_id)); }
  localStorage.setItem("track.nbpage", String(id));
  pushRecent(id);
  drawList();
  drawPage(focusTitle);
}

// ------------------------------------------------------------ página
function drawPage(focusTitle) {
  const p = N.page;
  N.img = null; N.painter = null; N.pen = null;
  const title = N.titleIn = h("input", { class: "nb-title", type: "text", value: p.title, placeholder: "Sem título", maxlength: "120",
    "aria-label": "Título da página", oninput: (e) => saveTitle(e.target.value),
    onkeydown: (e) => { if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); N.ed.focus(); } } });
  const iconBtn = N.iconBtn = h("button", { class: "nb-icon-btn", title: "Trocar o ícone", "aria-label": "Trocar o ícone da página",
    onclick: (e) => popover(e.currentTarget, (close) => h("div", { class: "nb-emojis" }, ICONS.map((ic) =>
      h("button", { onclick: () => { close(); setMeta({ icon: ic }); iconBtn.textContent = ic; } }, ic)))) }, p.icon || "📄");
  N.status = h("span", { class: "nb-status muted" });
  N.saveBtn = h("button", { type: "button", class: "btn small ghost nb-save", title: "Salvar agora (Ctrl+S). O Track também salva sozinho enquanto você escreve.", onclick: () => saveClick() }, "💾 Salvar");
  const paper = seg(PAPERS, p.paper, (v) => { setMeta({ paper: v }); sheet.dataset.paper = v; }, "Folha");
  const more = h("button", { class: "icon-btn", title: "Mais (renomear, mover, exportar…)", "aria-label": "Mais ações da página",
    onclick: (e) => pageMenu(e.currentTarget, N.pages.find((x) => x.id === p.id) || p) }, icon("dots", 16));
  N.crumb = h("div", { class: "nb-crumb" });
  N.focusBtn = h("button", { class: "icon-btn nb-focus", onclick: () => toggleNbFocus() });

  N.ed = h("div", { class: "nb-ed", contenteditable: "true", spellcheck: "true", role: "textbox", "aria-multiline": "true",
    "aria-label": `Conteúdo de ${p.title || "página sem título"}` });
  N.ed.innerHTML = clean(p.content) || "<p><br></p>";
  linkAll(false);
  applyFolds(); fixPageLinks();
  const sheet = h("div", { class: "nb-sheet", "data-paper": p.paper }, N.ed, N.live = h("div", { class: "nb-live", "aria-hidden": "true" }));
  N.tools = toolbar();
  N.team = h("div", { class: "nb-team", hidden: true, role: "status" });
  N.main.replaceChildren(
    h("div", { class: "nb-head" }, iconBtn, h("div", { class: "nb-tt" }, N.crumb, title), N.status, N.saveBtn, paper, N.focusBtn, more),
    N.team,
    N.tools,
    h("div", { class: "nb-scroll" }, sheet));
  showSaved();
  drawCrumb();
  drawTeamBar();
  syncFocusBtn();
  wireEditor();
  N.lines.sync(700);
  if (focusTitle && !p.title) title.focus();
}
function drawCrumb() {
  if (!N.crumb) return;
  const b = bookOf(N.page?.book_id);
  if (N.page?.inbox) {
    N.crumb.hidden = false;
    const p = N.pages.find((x) => x.id === N.page.id) || N.page;
    N.crumb.replaceChildren(h("span", { class: "nb-draft-tag" }, "📝 Rascunho"),
      h("button", { class: "nb-crumb-p nb-draft-save", title: "Escolher o caderno onde guardar", onclick: (e) => pageMenu(e.currentTarget, p) }, "Salvar em um caderno…"),
      h("button", { class: "nb-crumb-p", title: "Apagar este rascunho (fica em Removidas)", onclick: () => removePage(p) }, "Apagar"));
    return;
  }
  N.crumb.hidden = !b;
  if (!b) return;
  // Pasta › Caderno › página de cima › … (clicar abre a página de cima)
  const f = N.folders?.find((x) => x.id === b.folder_id);
  const ups = [];
  for (let cur = N.pages.find((x) => x.id === N.page?.id); cur && parentOf(cur) && ups.length < 5;) {
    cur = N.pages.find((x) => x.id === cur.parent_id);
    if (cur) ups.unshift(cur);
  }
  const sep = () => h("span", { class: "nb-crumb-sep", "aria-hidden": "true" }, "›");
  N.crumb.replaceChildren(
    ...(f ? [h("span", {}, f.name), sep()] : []),
    h("button", { class: "nb-crumb-b" + (b.color ? " colored" : ""), style: { "--bc": b.color || "transparent" }, title: "Opções do caderno",
      onclick: (e) => bookMenu(e.currentTarget, b) }, h("span", { class: "nb-crumb-ic", "aria-hidden": "true" }, bookIcon(b, 14)), b.name),
    ...ups.flatMap((p) => [sep(), h("button", { class: "nb-crumb-p", onclick: () => openPage(p.id) }, p.title || "Sem título")]));
}

// faixa da página da equipe: quem mexeu por último, quem está nela e Notificar. Olha a cada 1 s (só o
// servidor daqui; a rede é com a linha "ao vivo"); chegou versão nova e não estou escrevendo = troca o texto na hora
function drawTeamBar() {
  clearInterval(N.teamPoll);
  N.teamLook = null; paintPeers([]);
  if (!N.team) return;
  const shared = teamPage();
  N.teamWith = null;
  N.team.hidden = !shared;
  if (!shared) return;
  const pid = N.page.id;
  const paint = (i) => {
    if (N.page?.id !== pid || !N.team) return;
    N.team.replaceChildren(...[
      h("button", { class: "nb-team-who", title: "Ver ou mudar com quem está compartilhada", onclick: () => shareHere() }, i.with?.length ? `👥 Com ${names(i.with)}` : "👥 Da equipe"),
      i.by ? h("span", { class: "nb-by", title: "Quem mudou esta página por último, e quando" }, "Última alteração: ", h("b", {}, i.by === S.settings.team_nick ? "você" : i.by), i.at ? `, ${savedAt(i.at)}` : "") : h("span", { class: "muted" }, "· Todos veem e editam"),
      ...(i.here || []).map((x) => h("button", { class: "nb-peer", style: { "--pc": peerColor(x.id) }, title: `${x.nick} está nesta página. Clique para ir até lá.`, onclick: () => goPeer(x.id) }, x.nick)),
      i.editing?.some((n) => !i.here?.some((x) => x.nick === n)) ? h("span", { class: "nb-team-ed" }, `✏️ ${i.editing.filter((n) => !i.here?.some((x) => x.nick === n)).join(", ")} mexeu agora há pouco`) : null,
      syncChip(i, pid),
      h("button", { class: "btn small ghost", title: "Avisar a equipe que esta página mudou", onclick: () => notifyTeam(pid) }, "🔔 Notificar")].filter(Boolean));
  };
  let last = "", asking = false;
  const look = async () => {
    if (N.page?.id !== pid) return clearInterval(N.teamPoll);
    if (S.view !== "notebook" || document.hidden || asking) return;
    let i;
    asking = true;
    const spot = document.hasFocus() ? mySpot() : N.spot; // sem o foco, fico onde estava
    N.spot = spot;
    try { i = await fetch(`/api/notebook/${pid}/team${spot ? "?spot=" + encodeURIComponent(JSON.stringify(spot)) : ""}`).then((r) => r.ok ? r.json() : null); } catch { return; } finally { asking = false; }
    if (!i?.shared || N.page?.id !== pid) return;
    // só redesenha a faixa se algo dela mudou (a cada segundo tiraria o foco do botão)
    const key = JSON.stringify([i.by, i.at, i.with, i.editing, i.sent, N.dirty, i.sync?.late, i.sync?.error, (i.here || []).map((x) => x.id)]);
    if (key !== last) { last = key; paint(i); }
    N.teamWith = i.with?.length ? i.with : null;
    // o texto gravado não é o que está na tela: chegou algo da equipe (a minha gravação não conta como novidade)
    const busy = () => N.page?.id !== pid || N.dirty || N.saving || N.titleTimer || held();
    if ((i.csig !== N.page.csig || i.sum !== N.page.shared_sum) && !busy()) {
      const p = await api("GET", `/api/notebook/${pid}`).catch(() => null);
      if (!p || busy()) return; // comecei a escrever enquanto buscava: fica para a próxima
      const was = N.page.content;
      N.page.shared_rev = p.shared_rev;
      N.page.shared_sum = i.sum;
      N.page.csig = p.csig;
      N.page.updated_at = p.updated_at;
      if (!N.dirty) showSaved();
      if (p.content !== was) { N.page.content = p.content; swapIn(p.content); }
      if (p.title !== N.page.title && document.activeElement !== N.titleIn) { N.page.title = p.title; N.titleIn.value = p.title; }
    }
    paintPeers(i.here || []);
  };
  paint({ by: N.page.shared_by, at: N.page.shared_at });
  N.teamLook = look;
  look();
  N.teamPoll = setInterval(look, 1000);
}
// ---- escrever juntos: o cursor de cada pessoa. Vai só a posição (dia, linha, letra), nunca o texto
const PEER = ["#e8590c", "#0ca678", "#d6336c", "#1c7ed6", "#9c36b5", "#c08a00", "#0b8793"];
const hashOf = (s) => { let n = 7; for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 999983; return n; };
const peerColor = (id) => PEER[hashOf(String(id)) % PEER.length];
const LINES = "p, div, li, h1, h2, h3, h4, blockquote, pre, td, th";
/** Linhas de texto da página, na ordem (só a de dentro: a célula com linhas dentro não conta). */
const linesOf = (root) => [...root.querySelectorAll(LINES)].filter((x) => !x.querySelector(LINES));
function mySpot() {
  const s = getSelection();
  if (!s.rangeCount || !N.ed?.contains(s.focusNode)) return null;
  const el = s.focusNode.nodeType === 1 ? s.focusNode : s.focusNode.parentElement;
  const line = el.closest(LINES), day = el.closest("td[data-date]");
  if (!line || !N.ed.contains(line)) return null;
  const all = linesOf(day || N.ed), r = document.createRange();
  r.selectNodeContents(line);
  try { r.setEnd(s.focusNode, s.focusOffset); } catch { return null; }
  return { i: Math.max(0, all.indexOf(line)), h: hashOf(line.textContent), o: r.toString().length, ...(day ? { d: day.dataset.date } : {}) };
}
/** A linha onde a pessoa está: a de mesmo texto mais perto; se o texto ainda não chegou, a de mesmo número. */
function spotRect(x) {
  const day = x.d && N.ed.querySelector(`td[data-date="${CSS.escape(x.d)}"]`);
  if (x.d && !day) return null;
  const all = linesOf(day || N.ed);
  let k = -1;
  all.forEach((e, i) => { if ((k < 0 || Math.abs(i - x.i) < Math.abs(k - x.i)) && hashOf(e.textContent) === x.h) k = i; });
  const line = all[k < 0 ? Math.min(x.i || 0, all.length - 1) : k] || day;
  if (!line) return null;
  let left = x.o || 0, at = null;
  const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { at = n; if (left <= n.length) break; left -= n.length; }
  let c = null;
  if (at) { const r = document.createRange(); r.setStart(at, Math.min(left, at.length)); r.collapse(true); c = r.getClientRects()[0]; }
  if (!c) { const b = line.getBoundingClientRect(), st = getComputedStyle(line); c = { left: b.left + parseFloat(st.paddingLeft), top: b.top + parseFloat(st.paddingTop), height: Math.min(20, b.height) }; }
  return { c, cell: line.closest("td, th") };
}
function paintPeers(list) {
  N.peers = list;
  if (!N.live?.isConnected) return;
  const seen = new Set();
  if (list.length) {
    const o = N.live.getBoundingClientRect();
    for (const x of list) {
      const r = x.spot && spotRect(x.spot);
      if (!r) continue;
      seen.add(x.id);
      let el = [...N.live.children].find((e) => e.dataset.p === x.id);
      if (!el) N.live.append(el = h("div", { class: "nb-cur", "data-p": x.id, style: { "--pc": peerColor(x.id) } }, h("i"), h("b", {}, x.nick), h("u")));
      const [bar, , box] = el.children, left = r.c.left - o.left, top = r.c.top - o.top;
      el.style.transform = `translate(${left}px, ${top}px)`;
      bar.style.height = `${r.c.height}px`;
      const b = r.cell?.getBoundingClientRect();
      box.hidden = !b;
      if (b) Object.assign(box.style, { left: `${b.left - r.c.left}px`, top: `${b.top - r.c.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    }
  }
  for (const e of [...N.live.children]) if (!seen.has(e.dataset.p)) e.remove();
}
function goPeer(id) {
  const x = N.peers?.find((p) => p.id === id), r = x?.spot && spotRect(x.spot), sc = N.main.querySelector(".nb-scroll");
  if (r && sc) sc.scrollBy({ top: r.c.top - sc.getBoundingClientRect().top - sc.clientHeight / 2, behavior: "smooth" });
}
addEventListener("resize", () => { if (N.peers?.length) paintPeers(N.peers); });
// o meu cursor andou: conta logo, sem esperar a próxima olhada (só se tem alguém junto)
document.addEventListener("selectionchange", () => { if (N.teamLook && N.peers?.length && !N.spotT) N.spotT = setTimeout(() => { N.spotT = null; N.teamLook?.(); }, 300); });
// igual à pasta? (cada Track lê e grava sozinho; aqui só mostra e deixa forçar)
function syncChip(i, pid) {
  if (!i.sync) return null;
  const s = i.sync, ago = s.ago == null ? "" : s.ago < 60 ? `há ${s.ago} s` : `há ${Math.round(s.ago / 60)} min`;
  const [txt, cls, tip] = s.late ? ["⚠ Sem falar com a pasta", "bad", `A pasta da área não respondeu${ago ? ` (última vez ${ago})` : ""}. ${s.error || "Confira a rede ou a VPN."}`]
    : !i.sent || N.dirty ? ["⏳ Enviando…", "", "Suas mudanças vão para a pasta da área em segundos."]
    : ["✓ Igual à pasta", "ok", `Conferido ${ago || "agora"}. Todos que abrirem veem esta versão.`];
  return h("button", { type: "button", class: `nb-sync ${cls}`, title: `${tip}\nClique para sincronizar agora.`,
    onclick: async (e) => {
      const b = e.currentTarget;
      b.textContent = "↻ Sincronizando…"; b.disabled = true;
      await save();
      try { await api("POST", "/api/notebook/sync"); } catch { /* o api() já avisou */ }
      N.teamLook?.();
    } }, txt);
}
async function notifyTeam(pid) {
  await save();
  const msg = await askName("🔔 Notificar a equipe", "", "Recado (opcional): o que mudou?", "Notificar");
  if (msg === null) return;
  try { await api("POST", `/api/notebook/${pid}/notify`, { msg }); } catch { return; }
  toast("🔔 Equipe avisada", "Cada um recebe o aviso em alguns segundos.", { kind: "good" });
}

function setMeta(values) {
  Object.assign(N.page, values);
  const item = N.pages.find((x) => x.id === N.page.id);
  if (item) Object.assign(item, values);
  drawList();
  api("PATCH", `/api/notebook/${N.page.id}`, values).catch((e) => toast("Não salvou", e.message, { kind: "bad" }));
}
function saveTitle(v) {
  N.page.title = v;
  const item = N.pages.find((x) => x.id === N.page.id);
  if (item) item.title = v;
  const b = N.list.querySelector(`[data-id="${N.page.id}"] b`);
  if (b) b.textContent = v || "Sem título";
  clearTimeout(N.titleTimer);
  const pid = N.page.id;
  N.titleTimer = setTimeout(() => { N.titleTimer = null; api("PATCH", `/api/notebook/${pid}`, { title: v }).catch(() => {}); }, 500);
}

const savedAt = (ts) => ts ? `${ts.slice(0, 10) === todayISO() ? "hoje" : fmtFull(ts)} às ${ts.slice(11, 16)}` : "";
/** Quando foi salvo. Na página da equipe, a faixa diz também por quem. */
function showSaved(now) {
  if (!N.status || !N.page) return;
  N.status.classList.remove("bad");
  N.status.classList.toggle("ok", !!now);
  N.status.textContent = now || (N.page.updated_at ? `✓ Salvo ${savedAt(N.page.updated_at)}` : "");
}
/** Botão Salvar e Ctrl+S: grava já e, na página da equipe, espera chegar à pasta para dizer. */
async function saveClick() {
  const p = N.page, b = N.saveBtn;
  if (!p || !b || b.disabled) return;
  b.disabled = true;
  try {
    clearTimeout(N.titleTimer);
    if (N.titleTimer) { N.titleTimer = null; await api("PATCH", `/api/notebook/${p.id}`, { title: p.title }); }
    await save();
    if (N.dirty) return; // não gravou: o aviso já apareceu
    p.updated_at ||= new Date().toISOString();
    let say = `✓ Salvo agora, às ${fmtClock()}`;
    if (N.teamLook) {
      N.status.textContent = "Enviando para a equipe…";
      let i = null;
      for (let n = 0; n < 20 && N.page === p && !i?.sent && !i?.sync?.late; n++) {
        i = await fetch(`/api/notebook/${p.id}/team`).then((r) => r.ok ? r.json() : null).catch(() => null);
        if (!i?.sent) await new Promise((r) => setTimeout(r, 250));
      }
      say = i?.sent ? `✓ Salvo para a equipe, às ${fmtClock()}` : "✓ Salvo aqui. Vai para a equipe quando a pasta responder";
    }
    if (N.page !== p) return;
    showSaved(say);
    clearTimeout(N.savedT);
    N.savedT = setTimeout(() => { if (N.page === p && !N.dirty) showSaved(); }, 5000);
  } catch (e) { toast("A página não foi salva", e.message, { kind: "bad" }); } finally { b.disabled = false; }
}
const fmtClock = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":"); };
S.saveNote = () => { if (S.view !== "notebook" || N.view !== "page" || !N.page) return false; saveClick(); return true; };

function changed() {
  if (!N.page) return;
  N.dirty = true;
  N.status.textContent = "Salvando…";
  N.status.classList.remove("bad", "ok");
  clearTimeout(N.timer);
  if (N.peers?.length) paintPeers(N.peers); // a linha andou: os cursores acompanham
  // da equipe: grava também no meio da escrita, para os outros verem (página pesada, com menos frequência)
  const live = !!N.teamLook, big = (N.page.content || "").length > 300000;
  N.since ||= Date.now();
  N.timer = setTimeout(() => (N.composing ? changed() : save()), live ? Math.max(0, Math.min(big ? 700 : 350, N.since + (big ? 5000 : 1000) - Date.now())) : 700);
}
async function save() {
  clearTimeout(N.timer);
  while (N.saving) await N.saving; // uma gravação por vez
  if (!N.dirty || !N.page || !N.ed) return;
  N.saving = saveNow();
  try { await N.saving; } finally { N.saving = null; }
}
// `was` diz qual texto eu tinha aberto: se nesse meio-tempo chegou algo da equipe, o servidor junta os dois
async function saveNow() {
  N.dirty = false; N.since = 0;
  const p = N.page, pid = p.id, content = N.ed.innerHTML;
  try {
    const body = { content, was: p.csig || "" };
    let r = await api("PATCH", `/api/notebook/${pid}`, body);
    if (r.stale) r = await api("PATCH", `/api/notebook/${pid}`, { ...body, base: p.content });
    if (r.reward) gameToasts(r.reward);
    const item = N.pages.find((x) => x.id === pid);
    if (item) { item.updated_at = r.updated_at; item.head = content.slice(0, 4000); }
    if (r.merged && N.page === p && !N.dirty && !held()) { p.content = r.content; p.csig = r.csig; swapIn(r.content); }
    else { p.content = content; p.csig = r.merged ? "" : r.csig; } // sem trocar agora: a próxima volta junta de novo
    p.updated_at = r.updated_at;
    if (N.page?.id === pid && !N.dirty) showSaved();
    const small = N.list?.querySelector(`[data-id="${pid}"] small`);
    if (small) small.textContent = edited(r.updated_at);
  } catch (e) {
    N.dirty = true;
    if (N.page?.id === pid) { N.status.textContent = "Não salvou"; N.status.classList.add("bad"); }
    toast("A página não foi salva", e.message, { kind: "bad" });
  }
}
// escolhendo para quem vai (ou com outra janela aberta): o texto da página não pode ser trocado por baixo
const held = () => !!N.hold || !!N.composing || !document.getElementById("modal").hidden;
/** Põe o texto que chegou mexendo só no que mudou: o cursor e a rolagem ficam onde estavam. */
function swapIn(html) {
  const next = h("div");
  next.innerHTML = clean(html) || "<p><br></p>";
  const s = getSelection(), inside = s.rangeCount && N.ed.contains(s.anchorNode) && N.ed.contains(s.focusNode);
  const at = inside ? { n: s.anchorNode, o: s.anchorOffset } : null, to = inside && !s.isCollapsed ? { n: s.focusNode, o: s.focusOffset } : null;
  const day = at && caretEl()?.closest("td[data-date]")?.dataset.date;
  const sc = N.main.querySelector(".nb-scroll"), top = sc?.scrollTop;
  morph(N.ed, next, [at, to].filter(Boolean));
  const spot = (x) => [x.n, Math.min(x.o, x.n.nodeType === 3 ? x.n.length : x.n.childNodes.length)];
  linkAll(false);
  applyFolds(); fixPageLinks();
  if (at) {
    if (N.ed.contains(at.n)) {
      const [n, o] = spot(at);
      if (to && N.ed.contains(to.n)) { const [m, q] = spot(to); if (s.anchorNode !== n || s.anchorOffset !== o || s.focusNode !== m || s.focusOffset !== q) s.setBaseAndExtent(n, o, m, q); }
      else if (s.anchorNode !== n || s.anchorOffset !== o || !s.isCollapsed) s.collapse(n, o);
    }
    else { const td = day && N.ed.querySelector(`td[data-date="${day}"]`); if (td) { s.selectAllChildren(td); s.collapseToEnd(); } }
  }
  if (sc) sc.scrollTop = top;
  if (N.peers?.length) paintPeers(N.peers);
  N.lines.sync(1500);
}
/** Onde o cursor fica depois que o texto da mesma linha mudou: alguém escreveu antes dele = anda junto. */
function moved(a, b, o) {
  let i = 0, j = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  if (o >= a.length - j) return o + b.length - a.length; // o fim é igual: vale a distância até ele
  if (o <= i) return o;
  // mudou dos dois lados: procura o mesmo pedaço antes do cursor, o mais perto de onde ele estava
  for (let k = Math.min(12, o); k > 1; k--) {
    const bit = a.slice(o - k, o);
    let best = -1;
    for (let x = b.indexOf(bit); x >= 0; x = b.indexOf(bit, x + 1)) if (best < 0 || Math.abs(x + k - o) < Math.abs(best - o)) best = x + k;
    if (best >= 0) return best;
  }
  return Math.min(o, b.length);
}
function morph(cur, next, marks = []) {
  const a = [...cur.childNodes], b = [...next.childNodes];
  let i = 0, ea = a.length, eb = b.length;
  while (i < ea && i < eb && a[i].isEqualNode(b[i])) i++;
  while (ea > i && eb > i && a[ea - 1].isEqualNode(b[eb - 1])) { ea--; eb--; }
  const same = ea - i === eb - i;
  const stay = a[ea] || null; // o primeiro do fim que não muda
  for (let k = i; k < Math.max(ea, eb); k++) {
    const x = k < ea ? a[k] : null, y = k < eb ? b[k] : null;
    if (x && y && same && x.nodeName === y.nodeName && !/^(FIGURE|IMG|svg)$/.test(x.nodeName)) {
      if (x.nodeType !== 1) {
        if (x.data !== y.data) { for (const m of marks) if (m.n === x) m.o = moved(x.data, y.data, m.o); x.data = y.data; }
        continue;
      }
      for (const at of [...x.attributes]) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
      for (const at of y.attributes) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
      morph(x, y, marks);
    } else {
      x?.remove();
      if (y) cur.insertBefore(y, x && same ? a[k + 1] || null : stay);
    }
  }
}
/** Saí da página: o meu cursor some da tela dos outros. */
function leavePage() {
  if (N.teamLook && N.page) fetch(`/api/notebook/${N.page.id}/team?leave=true`, { keepalive: true }).catch(() => {});
}
// sair da página/aba: grava o que falta
async function flush() {
  await flushStickies();
  clearTimeout(N.titleTimer);
  if (N.page && N.titleTimer) await api("PATCH", `/api/notebook/${N.page.id}`, { title: N.page.title }).catch(() => {});
  N.titleTimer = null;
  await save();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) { save(); flushStickies(); } });
// fechar/recarregar a janela: o fetch normal pode morrer no meio; keepalive termina mesmo com a página saindo
addEventListener("pagehide", () => {
  if (!N.dirty || !N.page || !N.ed) return;
  N.dirty = false;
  const content = N.ed.innerHTML, full = JSON.stringify({ content, was: N.page.csig || "", base: N.page.content });
  fetch(`/api/notebook/${N.page.id}`, { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" },
    body: full.length < 60000 ? full : JSON.stringify({ content }) }).catch(() => {}); // keepalive só leva 64 KB
});

async function duplicate(id = N.page?.id) {
  await flush();
  const src = N.page?.id === id ? N.page : await api("GET", `/api/notebook/${id}`);
  const p = await api("POST", "/api/notebook", { title: `${src.title || "Sem título"} (cópia)`, content: stripMarks(src.content),
    icon: src.icon, book_id: src.book_id, paper: src.paper });
  await loadList();
  await openPage(p.id);
  toast("Página duplicada", null, { ms: 1800, kind: "ok" });
}
async function removePage(p = N.page) {
  await flush();
  const wasOpen = N.page?.id === p.id;
  await api("POST", `/api/notebook/${p.id}/remove`);
  await loadList();
  if (wasOpen) {
    const next = pagesOf(p.book_id)[0] || N.pages[0];
    if (next) await openPage(next.id); else drawEmpty();
  }
  toast("Página removida", "Fica em Configurações › Removidas.", { ms: 6000, actions: [["Desfazer", async () => {
    await api("POST", `/api/notebook/${p.id}/restore`);
    await loadList();
    await openPage(p.id);
  }, true]] });
}
function printPage() {
  document.body.classList.add("nb-printing");
  const done = () => { document.body.classList.remove("nb-printing"); removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  setTimeout(() => { window.print(); setTimeout(done, 500); }, 50);
}

// ------------------------------------------------------------ editor
const caretEl = () => {
  const s = getSelection();
  if (!s.rangeCount || !N.ed) return null;
  let n = s.anchorNode;
  if (n?.nodeType === 3) n = n.parentElement;
  return n && N.ed.contains(n) ? n : null;
};
const inside = (sel) => { const x = caretEl()?.closest(sel); return x && N.ed.contains(x) ? x : null; };
function restore() {
  N.ed.focus({ preventScroll: true });
  if (N.range && N.ed.contains(N.range.startContainer)) {
    const s = getSelection(); s.removeAllRanges(); s.addRange(N.range);
  }
}
function run(name, value = null) {
  restore();
  document.execCommand("styleWithCSS", false, name === "foreColor" || name === "hiliteColor");
  document.execCommand(name, false, value);
  changed(); sync();
}
let selWired = false;
addEventListener("resize", () => { if (N.img) placeImg(); });
function wireEditor() {
  const ed = N.ed;
  document.execCommand("defaultParagraphSeparator", false, "p");
  if (!selWired) {
    selWired = true;
    document.addEventListener("selectionchange", () => {
      if (!N.ed?.isConnected) return;
      const s = getSelection();
      if (s.rangeCount && N.ed.contains(s.anchorNode)) { N.range = s.getRangeAt(0).cloneRange(); sync(); }
    });
  }
  // acento (´ + a): enquanto a letra não fecha, não grava nem troca o texto
  N.composing = false;
  ed.addEventListener("compositionstart", () => { N.composing = true; });
  ed.addEventListener("compositionend", () => { N.composing = false; });
  ed.addEventListener("input", (e) => {
    if (!ed.firstChild) ed.innerHTML = "<p><br></p>";
    oneEach(ed, cellDate, e.inputType === "insertParagraph" ? caretEl() : null);
    fixLink();
    const paste = e.inputType === "insertFromPaste";
    if (paste || N.pasting || e.inputType === "insertParagraph" || (e.inputType === "insertText" && /\s$/.test(e.data || ""))) linkAll(true, paste || N.pasting);
    if (e.inputType === "insertText" && (e.data === "[" || e.data === "@")) typedTrigger(e.data);
    if (ed.querySelectorAll(":scope > [data-fold]").length !== N.foldN) applyFolds();
    changed();
  });
  ed.addEventListener("keydown", onKey);
  ed.addEventListener("copy", () => rememberCopy(false));
  ed.addEventListener("cut", () => rememberCopy(true));
  daySizes(ed, { changed, hold: (on) => { N.hold = on; } });
  ed.addEventListener("pointerdown", (e) => N.lines.down(e));
  ed.addEventListener("paste", onPaste);
  ed.addEventListener("drop", onDrop);
  ed.addEventListener("mousedown", (e) => {
    if (!e.button && !e.shiftKey && N.lines.hit(e)) e.preventDefault(); // linha designada: clicar abre, arrastar muda o dia
    const li = e.target.closest?.(".nb-check > li");
    if (li && e.clientX - li.getBoundingClientRect().left < 24) e.preventDefault(); // clicar na caixinha não move o cursor
    if (foldHit(e)) e.preventDefault();
  });
  ed.addEventListener("click", (e) => {
    if (N.lines.wasDrag()) return;
    const inked = N.pen && !e.shiftKey && planLine(e.target);
    if (inked?.closest(".nb-cal td[data-date]") && inked.textContent.trim()) { e.preventDefault(); paintLine(inked, N.pen); return; }
    const demand = !e.shiftKey && N.lines.hit(e);
    if (demand) { e.preventDefault(); N.lines.open(demand); return; }
    if (e.target.tagName === "IMG" && !e.target.closest("figure")) { pickImg(e.target); return; }
    hideImg();
    const hd = foldHit(e);
    if (hd) { toggleFold(hd); return; }
    const pl = e.target.closest?.("a.nb-plink");
    if (pl && getSelection().isCollapsed) { e.preventDefault(); openPageLink(pl); return; }
    const li = e.target.closest?.(".nb-check > li");
    if (li && e.clientX - li.getBoundingClientRect().left < 24) {
      if (li.dataset.done) delete li.dataset.done; else li.dataset.done = "1";
      changed();
      return;
    }
    const linked = e.target.closest?.(LINE);
    if (linked && (e.ctrlKey || onPencil(linked, e))) { e.preventDefault(); N.lines.open(linked); return; }
    const a = e.target.closest?.("a[href]");
    if (a && getSelection().isCollapsed) { e.preventDefault(); openLink(a.href); return; }
    const fig = e.target.closest?.("figure.nb-draw");
    if (fig) editDrawing(fig);
  });
  ed.addEventListener("mousemove", (e) => {
    const linked = e.target.closest?.(LINE), demand = !!linked && !!N.lines.hit(e);
    const on = demand || (!!linked && onPencil(linked, e));
    ed.classList.toggle("on-pencil", on);
    const tip = demand ? "Clique para abrir · arraste para mudar o dia · botão direito para trocar a pessoa ou excluir" : on ? "Abrir a tarefa para editar" : e.target.closest?.("a.nb-plink") ? "Clique para abrir a página"
      : e.target.closest?.("a[href]") ? "Clique para abrir no navegador" : foldHit(e) ? "Recolher ou mostrar o que vem embaixo deste título" : "";
    if (ed.title !== tip) ed.title = tip;
  });
  ed.addEventListener("contextmenu", cellMenu);
  ed.addEventListener("input", penInput);
  ed.addEventListener("input", () => { if (N.tcur) placeTableFloat(); if (N.img) placeImg(); });
  ed.addEventListener("mouseup", () => { if (N.painter) setTimeout(paintSelection, 0); });
  ed.addEventListener("dblclick", (e) => { const fig = e.target.closest?.("figure.nb-draw"); if (fig) editDrawing(fig); });
}
// Endereço escrito ou colado vira link. `live` = escrevendo: espera a palavra acabar e devolve o cursor
// ao mesmo ponto do texto (execCommand("createLink") perdia o cursor com mais de um link na linha).
function linkAll(live, pasted) {
  const ed = N.ed, s = getSelection();
  const on = live && s.isCollapsed && ed.contains(s.anchorNode);
  const nodes = [], w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) if (/https?:|www\./i.test(w.currentNode.data) && !w.currentNode.parentElement.closest("a, figure, svg")) nodes.push(w.currentNode);
  let made = 0;
  for (const n of nodes) {
    let at = on && s.anchorNode === n ? s.anchorOffset : -1, put = null; // cursor neste texto
    for (const x of findLinks(n.data).reverse()) {
      const end = x.i + x.text.length;
      if (at > x.i && at <= end && !pasted) continue; // ainda escrevendo o endereço
      const tail = n.splitText(end), a = h("a", { href: x.url });
      const mid = n.splitText(x.i);
      mid.replaceWith(a);
      a.append(mid);
      if (at > end) put = [tail, at - end];
      else if (at > x.i) put = [a.parentNode, [...a.parentNode.childNodes].indexOf(a) + 1];
      if (at > x.i) at = -1;
      if (!tail.data && put?.[0] !== tail) tail.remove();
      made++;
    }
    if (put) s.collapse(...put); else if (at >= 0) s.collapse(n, at);
    if (!n.data && s.anchorNode !== n) n.remove();
  }
  return made;
}
// mudou o texto de um link que é o próprio endereço: o destino acompanha
function fixLink() {
  const a = inside("a");
  const x = a && findLinks(a.textContent.trim())[0];
  if (x && x.text === a.textContent.trim() && a.href !== new URL(x.url).href) a.href = x.url;
}
function rememberCopy(cut) { N.copied = getSelection().toString(); N.cutFrom = cut ? N.page?.id : null; }

function onKey(e) {
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k.toLowerCase() === "s") { e.preventDefault(); save(); return; }
  if (ctrl && !e.altKey && (k === "-" || k === "=" || k === "+")) { e.preventDefault(); bumpFont(k === "-" ? -1 : 1); return; }
  if (ctrl && e.shiftKey && k === "8") { e.preventDefault(); bullets(); return; }
  if (ctrl && e.shiftKey && k === "7") { e.preventDefault(); numbered(); return; }
  if (ctrl && e.shiftKey && k === "9") { e.preventDefault(); checklist(); return; }
  if (ctrl && e.altKey && /^[0-3]$/.test(k)) { e.preventDefault(); block(k === "0" ? "p" : `h${k}`); return; }
  if (ctrl && e.altKey && k.toLowerCase() === "t") { e.preventDefault(); toTask(); return; }
  if (ctrl && e.shiftKey && !e.altKey && k.toLowerCase() === "c") { e.preventDefault(); togglePainter(false); return; }
  if (k === "Escape" && N.pen) { e.preventDefault(); e.stopPropagation(); setPen(null); return; }
  if (k === "Escape" && N.painter) { e.preventDefault(); e.stopPropagation(); stopPainter(); return; }
  if (k === "Escape" && N.img) { e.preventDefault(); e.stopPropagation(); hideImg(); return; }
  if (k === "Tab") {
    const cell = inside("td, th");
    if (cell) { e.preventDefault(); moveCell(cell, e.shiftKey ? -1 : 1); return; }
    if (inside("li")) { e.preventDefault(); run(e.shiftKey ? "outdent" : "indent"); return; }
  }
  if (k === " " && !ctrl && autoFormat(e)) return;
  if (k === "Backspace" && !ctrl && !e.shiftKey && unbullet(e)) return;
  if (k === "Enter" && !e.shiftKey) {
    const b = blockOf(caretEl());
    if (b && b.tagName === "P" && b.textContent.trim() === "---") {
      e.preventDefault();
      b.textContent = "";
      run("insertHorizontalRule");
      return;
    }
    // novo item de checklist nasce desmarcado
    setTimeout(() => { const li = inside(".nb-check > li"); if (li && li.dataset.done && !li.textContent.trim()) { delete li.dataset.done; changed(); } }, 0);
    setTimeout(dropCopiedMarks, 0);
  }
}

// Backspace no começo de um item tira o marcador (como no Word/Docs): item de sublista sobe um nível;
// item de primeiro nível vira parágrafo normal, e a lista se divide em volta dele
function unbullet(e) {
  const s = getSelection();
  if (!s.isCollapsed || !s.rangeCount) return false;
  const li = inside("li");
  if (!li) return false;
  const r = document.createRange();
  r.setStart(li, 0);
  r.setEnd(s.anchorNode, s.anchorOffset);
  if (r.toString() !== "" || r.cloneContents().querySelector("img, figure, table")) return false;
  e.preventDefault();
  const list = li.parentElement;
  if (list.parentElement?.closest("li") && N.ed.contains(list.parentElement)) { run("outdent"); changed(); return true; }
  const p = document.createElement("p");
  const sub = [];
  while (li.firstChild) {
    const n = li.firstChild;
    if (n.nodeType === 1 && /^(UL|OL)$/.test(n.tagName)) { sub.push(n); n.remove(); } else p.append(n);
  }
  if (!p.textContent && !p.querySelector("br, img")) p.append(document.createElement("br"));
  const after = [];
  for (let n = li.nextElementSibling; n; n = n.nextElementSibling) after.push(n);
  list.after(p);
  let tail = p;
  for (const x of sub) { tail.after(x); tail = x; }
  if (after.length) {
    const rest = list.cloneNode(false);
    rest.append(...after);
    if (list.tagName === "OL") rest.setAttribute("start", String(list.children.length));  // a numeração continua
    tail.after(rest);
  }
  li.remove();
  if (!list.children.length) list.remove();
  caretTo(p, true);
  N.range = getSelection().getRangeAt(0).cloneRange();
  changed();
  return true;
}

function blockOf(n) {
  while (n && n !== N.ed) {
    if (/^(P|DIV|H[1-4]|BLOCKQUOTE|PRE|LI|TD|TH)$/.test(n.tagName)) return n;
    n = n.parentElement;
  }
  return null;
}
// "- " vira lista, "1. " numerada, "[] " checklist, "# " título, "> " citação
function autoFormat(e) {
  const s = getSelection();
  if (!s.isCollapsed || !s.rangeCount) return false;
  const b = blockOf(caretEl());
  if (!b || b.tagName !== "P") return false;
  const r = document.createRange();
  r.setStart(b, 0);
  r.setEnd(s.anchorNode, s.anchorOffset);
  const mark = r.toString();
  const kind = { "-": "ul", "*": "ul", "1.": "ol", "[]": "check", "[ ]": "check", "#": "h1", "##": "h2", "###": "h3", ">": "quote" }[mark];
  if (!kind) return false;
  e.preventDefault();
  r.deleteContents();
  if (!b.textContent && !b.querySelector("br, img")) b.append(document.createElement("br"));
  if (kind === "ul" || kind === "ol" || kind === "check") {
    // monta a lista na mão (o execCommand do Chrome deixava <ul> dentro do <p>)
    const list = document.createElement(kind === "ol" ? "ol" : "ul");
    if (kind === "check") list.className = "nb-check";
    const li = document.createElement("li");
    while (b.firstChild) li.append(b.firstChild);
    list.append(li);
    b.replaceWith(list);
    const prev = list.previousElementSibling;
    if (prev && prev.tagName === list.tagName && prev.className === list.className) { prev.append(li); list.remove(); }
    caretTo(li);
    N.range = getSelection().getRangeAt(0).cloneRange();
    changed(); sync();
    return true;
  }
  const rr = document.createRange(); rr.setStart(b, 0); rr.collapse(true);
  s.removeAllRanges(); s.addRange(rr);
  N.range = rr.cloneRange();
  block(kind === "quote" ? "blockquote" : kind);
  return true;
}

function block(tag) { run("formatBlock", `<${tag}>`); }
function bullets() {
  restore();
  const ul = inside("ul");
  if (ul?.classList.contains("nb-check")) { ul.classList.remove("nb-check"); ul.removeAttribute("class"); changed(); sync(); return; }
  run("insertUnorderedList");
}
function numbered() { run("insertOrderedList"); }
function checklist() {
  restore();
  const ul = inside("ul");
  if (ul?.classList.contains("nb-check")) { run("insertUnorderedList"); return; }
  if (!ul) document.execCommand("insertUnorderedList");
  const u = inside("ul");
  if (u) u.classList.add("nb-check");
  changed(); sync();
}

function rememberPaste(html, text) {
  const own = N.copied && text && text.trim() === N.copied.trim();
  const out = clean(html, own);
  if (N.cutFrom !== N.page?.id) return stripMarks(out);
  N.cutFrom = null; // recortar e colar na mesma página leva a demanda junto (uma vez)
  return stripMarks(out, true); // vindo de fora: tira cores (texto branco de site escuro sumia no tema claro)
}
function onPaste(e) {
  const cd = e.clipboardData;
  if (!cd) return;
  const img = [...cd.files].find((f) => f.type.startsWith("image/"));
  if (img) { e.preventDefault(); insertImage(img); return; }
  if (N.linkClip && cd.getData("text/plain") === N.linkClip.text) { e.preventDefault(); run("insertHTML", N.linkClip.html + "&nbsp;"); return; }
  const html = cd.getData("text/html");
  if (html) {
    e.preventDefault();
    N.pasting = true; // insertHTML não diz que foi colagem
    try { run("insertHTML", rememberPaste(html, cd.getData("text/plain"))); } finally { N.pasting = false; }
  }
}
function onDrop(e) {
  const img = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith("image/"));
  if (!img) return;
  e.preventDefault();
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  if (r) { N.range = r; }
  insertImage(img);
}
function insertImage(file) {
  if (file.size > 15e6) { toast("Imagem grande demais", "Use uma imagem com menos de 15 MB.", { kind: "bad" }); return; }
  const url = URL.createObjectURL(file);
  const im = new Image();
  im.onload = () => {
    const max = 1400, k = Math.min(1, max / Math.max(im.width, im.height));
    const c = document.createElement("canvas");
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    const data = file.type === "image/png" && c.width * c.height < 900000 ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.85);
    URL.revokeObjectURL(url);
    run("insertHTML", `<img src="${data}" alt=""><p><br></p>`);
  };
  im.onerror = () => { URL.revokeObjectURL(url); toast("Não consegui ler a imagem", null, { kind: "bad" }); };
  im.src = url;
}

// ------------------------------------------------------------ tabelas
function tableHTML(rows, cols) {
  const row = "<tr>" + "<td><br></td>".repeat(cols) + "</tr>";
  return `<table class="nb-table"><tbody>${row.repeat(rows)}</tbody></table><p><br></p>`;
}
function insertTable(r, c) {
  run("insertHTML", tableHTML(r, c));
  // o cursor vai para a primeira célula (o Chrome deixa depois da tabela)
  const t = blockOf(caretEl())?.previousElementSibling;
  if (t?.tagName === "TABLE") caretTo(t.rows[0].cells[0]);
}
function moveCell(cell, dir) {
  const cells = [...cell.closest("table").querySelectorAll("td, th")];
  let i = cells.indexOf(cell) + dir;
  if (i >= cells.length) { tableOp("rowBelow"); i = cells.length; }
  const all = [...cell.closest("table").querySelectorAll("td, th")];
  const to = all[Math.max(0, i)];
  if (!to) return;
  const r = document.createRange(); r.selectNodeContents(to); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function tableOp(op) {
  restore();
  const cell = inside("td, th");
  if (!cell) return;
  const tr = cell.parentElement, table = cell.closest("table"), idx = cell.cellIndex;
  const blank = (tag = "td") => { const c = document.createElement(tag); c.append(document.createElement("br")); return c; };
  const rows = [...table.rows];
  if (op === "rowAbove" || op === "rowBelow") {
    const nr = document.createElement("tr");
    for (const c of tr.cells) nr.append(blank(c.tagName === "TH" && tr.parentElement.tagName === "THEAD" ? "td" : c.tagName.toLowerCase()));
    if (tr.parentElement.tagName === "THEAD") { (table.tBodies[0] || table.createTBody()).prepend(nr); }
    else tr.parentNode.insertBefore(nr, op === "rowAbove" ? tr : tr.nextSibling);
  } else if (op === "colLeft" || op === "colRight") {
    for (const r of rows) {
      if (r.cells.length === 1 && r.cells[0].colSpan > 1) { r.cells[0].colSpan += 1; continue; }
      const ref = r.cells[Math.min(idx, r.cells.length - 1)];
      const c = blank(ref?.tagName.toLowerCase() || "td");
      r.insertBefore(c, op === "colLeft" ? ref : ref?.nextSibling || null);
    }
  } else if (op === "delRow") {
    if (rows.length <= 1) return tableOp("delTable");
    const next = tr.nextElementSibling || tr.previousElementSibling;
    tr.remove();
    if (next?.cells[0]) caretTo(next.cells[Math.min(idx, next.cells.length - 1)]);
  } else if (op === "delCol") {
    if (tr.cells.length <= 1) return tableOp("delTable");
    for (const r of rows) {
      if (r.cells.length === 1 && r.cells[0].colSpan > 1) { r.cells[0].colSpan -= 1; continue; }
      r.cells[Math.min(idx, r.cells.length - 1)]?.remove();
    }
  } else if (op === "head") {
    const first = rows[0];
    const toTh = first.cells[0]?.tagName !== "TH";
    for (const c of [...first.cells]) {
      const n = document.createElement(toTh ? "th" : "td");
      n.innerHTML = c.innerHTML; if (c.getAttribute("style")) n.setAttribute("style", c.getAttribute("style")); if (c.colSpan > 1) n.colSpan = c.colSpan;
      c.replaceWith(n);
      if (c === cell) caretTo(n); // o cursor continua na mesma célula
    }
  } else if (op === "delTable") {
    const p = document.createElement("p"); p.append(document.createElement("br"));
    table.replaceWith(p);
    caretTo(p);
  }
  changed(); sync();
}
function caretTo(el) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

// ------------------------------------------------------------ desenho
async function insertDrawing() {
  restore();
  run("insertHTML", drawingHTML(null, 320) + "<p><br></p>");
  const figs = N.ed.querySelectorAll("figure.nb-draw");
  const fig = [...figs].find((f) => !f.querySelector("path")) || figs[figs.length - 1];
  if (fig) editDrawing(fig);
}
function editDrawing(fig) {
  openDrawing(fig, (html) => {
    if (html === null) { fig.remove(); changed(); return; }
    const tmp = document.createElement("div");
    tmp.innerHTML = clean(html);
    const nf = tmp.firstElementChild;
    if (nf) fig.replaceWith(nf);
    changed();
  });
}

// ------------------------------------------------------------ virar tarefa
N.lines = lines({ ed: () => (S.view === "notebook" && N.ed?.isConnected ? N.ed : null), page: () => N.page, team: () => teamPage(), cellDate: (td) => cellDate(td), planLine: (el) => planLine(el),
  changed: () => changed(), save: () => save(), hold: (on) => { N.hold = on; }, held: () => held(), askWho: (o) => askWho(o) });
document.addEventListener("track:task-closed", () => N.lines.sync(300));
// A tarefa nasce e a ficha completa já abre (prazo, prioridade, lembrete...). O trecho da página fica
// ligado a ela (data-task): o ✎ no fim (ou Ctrl+clique, ou "Virar tarefa" de novo) abre para editar.
async function toTask() {
  restore();
  const sel = getSelection();
  const linked = caretEl()?.closest(LINE);
  if (linked && N.ed.contains(linked)) { N.lines.open(linked); return; }
  if (!sel.isCollapsed && N.ed.contains(sel.anchorNode)) { // vários dias selecionados: uma tarefa por linha
    const r = sel.getRangeAt(0).cloneRange();
    if ([...N.ed.querySelectorAll(".nb-cal td[data-date]")].filter((x) => r.intersectsNode(x) && !/^\s*$/.test(textIn(r, x))).length > 1) { sendPlan(r); return; }
  }
  const range = sel.rangeCount && !sel.isCollapsed && N.ed.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  const from = range ? (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) : caretEl();
  let block = blockOf(from);
  let text = sel.toString().trim();
  // dentro do calendário do mês: o prazo é o dia do quadradinho; o número dele não é texto da tarefa
  const td = from?.closest(".nb-cal td"), day = td && !td.classList.contains("nb-off") ? cellDate(td) : null;
  const dn = day && td.querySelector(".nb-dn"), head = dn && (range ? range.intersectsNode(dn) : dn.contains(from)) ? dn : null;
  if (head) {
    const top = head.innerText.trim();
    if (text.startsWith(top)) text = text.slice(top.length).trim();
    const first = planLines(td).find((x) => !x.sent);
    if (first) block = first.el || block;
    if (!text) text = first?.text || "";
    if (!text) { toast("Escreva a tarefa embaixo do número do dia", null, { ms: 2500 }); return; }
  }
  if (!text) text = lineText(block);
  if (!text) { toast("Escreva ou selecione o texto da tarefa", null, { ms: 2500 }); return; }
  const lines = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const rest = [lines[0].slice(200), ...lines.slice(1)].filter(Boolean).join("\n");
  const col = S.columns.find((c) => c.kind === "normal") || S.columns[0];
  let t = null, w = null;
  {
    const hint = from && [...(block || from).querySelectorAll(".nb-at[data-person]")].map((x) => x.dataset.person);
    const has = block && [...block.querySelectorAll("[style]"), block].map((x) => tagFor(x.style.backgroundColor, legendColors())).find(Boolean);
    w = await askWho({ title: lines[0].slice(0, 200), day, hint, kind: PLAN.find(([l]) => l === has)?.[1] || null });
    if (!w || !N.ed || (block && !N.ed.contains(block))) return;
  }
  N.hold = true;
  try {
    if (w.me) {
      t = await api("POST", "/api/tasks", { title: w.title, notes: rest, column_id: col.id, position: "top",
        agenda: S.agendaFilter === "area" ? "area" : "me", ...(w.day ? { due_date: w.day, by_date: true } : {}) });
      if (w.to.length) await api("POST", `/api/tasks/${t.id}/share`, { to: w.to.map((p) => p.id), notes: true });
    } else {
      for (const p of w.to) {
        const r = await api("POST", "/api/team/suggest", { to: p.id, title: w.title, notes: rest, due_date: w.day || null, agenda: "me" });
        w.gone = [...(w.gone || []), p.nick]; w.reqs = [...(w.reqs || []), r.id];
      }
    }
  } catch { // o api() já avisou; o que foi antes do erro fica marcado
    if (!t && !w.gone) return;
  } finally { N.hold = false; }
  const to = w.me ? w.to.map((p) => p.nick) : w.gone || [];
  const line = linkTo(t?.id, head ? null : range, block, to.join(", "), w.reqs);
  if (line && w.kind && day) { const ln = planLine(line); if (ln) paintLine(ln, w.kind); }
  if (line) await N.lines.settle(line, w.day);
  else { changed(); await save(); await S.actions.refresh(true); }
  if (to.length) {
    toast(`📨 Enviada para ${names(to)}`, `${to.length > 1 ? "Cada pessoa recebe" : `${to[0]} recebe`} um aviso e responde no próprio Quadro.${t ? " A tarefa também está no seu, e mostra quem já concluiu." : " No seu Quadro não aparece."}`,
      { kind: "ok", ms: 5500, ...(t ? { actions: [["Abrir a tarefa", () => S.actions.openTask(t.id), true]] } : {}) });
    return;
  }
  S.actions.openTask(t.id, { fresh: true, onDiscard: () => { unlink(t.id); toast("Tarefa descartada", "O texto continua na página.", { ms: 2200 }); } });
}
const textIn = (r, el) => {
  const x = document.createRange(); x.selectNodeContents(el);
  if (r.compareBoundaryPoints(Range.START_TO_START, x) > 0) x.setStart(r.startContainer, r.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, x) < 0) x.setEnd(r.endContainer, r.endOffset);
  return x.toString();
};
/** Para quem é a tarefa? {title, day, me, to: [{id, nick}]} ou null se desistiu. Sem equipe, é minha e pronto. */
async function askWho({ title, day, hint, now, kind = null }) {
  const mine = { title, day, me: true, to: [] };
  let kd = kind;
  if (!S.teamOn || !(teamPage() || day || now)) return mine;
  let people = [];
  try { people = await api("GET", "/api/team/people"); } catch { return null; }
  if (!people.length) return mine;
  const at = people.filter((p) => hint?.includes(p.id));
  const picked = new Set(now ? [...(now.me ? ["me"] : []), ...now.ids] : at.length ? at.map((p) => p.id) : teamPage() ? [] : ["me"]); // página da equipe: escolher é de propósito
  const name = h("input", { type: "text", class: "nb-who-t", value: at.reduce((x, p) => x.split(`@${p.nick}`).join(""), title).replace(/\s+/g, " ").trim() || title, maxlength: "200", "aria-label": "Tarefa" });
  let due = day;
  const field = dateField({ value: day, label: "Prazo", onChange: (v) => { due = v; } });
  const tip = h("p", { class: "muted nb-share-tip", "aria-live": "polite" });
  const say = () => {
    const to = people.filter((p) => picked.has(p.id)).map((p) => p.nick), me = picked.has("me");
    tip.textContent = !to.length ? (me ? "Fica só no seu Quadro." : "Escolha uma ou mais pessoas. Pode ser você.")
      : me ? `Fica no seu Quadro e vai para ${names(to)}. Você acompanha quem já concluiu.`
        : `Vai só para ${names(to)}, com aviso, para aceitar. Não aparece no seu Quadro.`;
  };
  const chip = (id, label) => {
    const b = h("button", { type: "button", class: "rk-pchip" + (picked.has(id) ? " on" : ""), "aria-pressed": String(picked.has(id)), onclick: () => {
      if (!picked.delete(id)) picked.add(id);
      b.classList.toggle("on", picked.has(id)); b.setAttribute("aria-pressed", String(picked.has(id))); say();
    } }, label);
    return b;
  };
  say();
  const kinds = h("div", { class: "nb-kinds", role: "group", "aria-label": "Tipo" }, PLAN.map(([l, c]) => h("button", { type: "button", class: "nb-kind" + (kd === c ? " on" : ""), "aria-pressed": String(kd === c), style: { "--c": c }, onclick: (e) => {
    kd = kd === c ? null : c;
    for (const b of kinds.children) { const on = b === e.currentTarget && !!kd; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  } }, l)));
  return new Promise((resolve) => {
    modal(now ? "👤 Quem faz" : "✅ Virar tarefa", h("div", { class: "nb-who" },
      name, h("div", { class: "nb-who-d" }, h("small", { class: "muted" }, "Prazo"), field),
      day && !now ? kinds : null,
      h("small", { class: "muted" }, "Para quem"),
      h("div", { class: "sh-people", role: "group", "aria-label": "Para quem" }, chip("me", "Eu"), people.map((p) => chip(p.id, p.nick))), tip), [
      ["Cancelar", () => resolve(null), "ghost"],
      [now ? "Salvar" : "Criar", () => {
        field.commit?.();
        if (!name.value.trim()) { name.focus(); return false; }
        if (!picked.size) { toast("Escolha para quem é", null, { ms: 2200 }); return false; }
        resolve({ kind: kd, title: name.value.trim(), day: due, me: picked.has("me"), to: people.filter((p) => picked.has(p.id)) });
      }, "primary"]], () => resolve(null));
  });
}
const SUB = /^(UL|OL|TABLE|P|DIV|H[1-4]|BLOCKQUOTE|PRE|LI|FIGURE)$/;
const ownNodes = (block) => [...(block?.childNodes || [])].filter((n) => !(n.nodeType === 1 && SUB.test(n.tagName)));
const lineText = (block) => ownNodes(block).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim();
function linkTo(id, range, block, to = "", reqs = []) {
  const span = document.createElement("span");
  if (id) span.dataset.task = id;
  if (reqs.length) span.dataset.req = reqs.join(",");
  if ((id || reqs.length) && teamPage()) span.dataset.owner = S.settings.team_id || "";
  if (to) { span.className = "nb-sent"; span.dataset.to = to; }
  if (range && !range.cloneContents().querySelector("p, div, li, ul, ol, table, td, h1, h2, h3, h4, blockquote, pre, figure, [data-task]")) {
    span.append(range.extractContents());
    range.insertNode(span);
    return span;
  }
  const nodes = ownNodes(block).filter((n) => n.nodeName !== "BR"); // várias linhas: liga a primeira
  if (!nodes.length || !N.ed.contains(nodes[0])) return null;
  nodes[0].before(span);
  nodes.forEach((n) => span.append(n));
  return span;
}
function unlink(id) {
  N.ed?.querySelectorAll(`[data-task="${id}"]`).forEach(unmark);
  changed();
}
function onPencil(el, e) { // o ✎ é desenhado pelo CSS logo depois do texto
  const r = document.createRange();
  r.selectNodeContents(el);
  const rects = [...r.getClientRects()].filter((x) => x.width);
  const last = rects[rects.length - 1];
  return !!last && e.clientX >= last.right - 1 && e.clientX <= last.right + 34 + (el.dataset.to || "").length * 7 && e.clientY >= last.top - 3 && e.clientY <= last.bottom + 3;
}
// ------------------------------------------------------------ barra de ferramentas
const TB = {};
function tb(key, label, title, fn, cls = "") {
  const b = h("button", { type: "button", class: "nb-tb " + cls, title, "aria-label": title,
    onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
  if (key) TB[key] = b;
  return b;
}
const grp = (...kids) => h("div", { class: "nb-grp", role: "group" }, kids);
const svg = (d, w = 16) => { const s = h("span", { class: "ic", "aria-hidden": "true" }); s.innerHTML = `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`; return s; };
const P = {
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3", redo: "M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3",
  ul: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01", ol: "M10 6h10M10 12h10M10 18h10M4 5l1-1v5M3.5 14h2l-2 3h2",
  check: "M4 5h5v5H4zM5.5 7.5l1 1 2-2M12 7h8M4 14h5v5H4zM12 16h8", left: "M4 6h16M4 10h10M4 14h16M4 18h10",
  center: "M4 6h16M7 10h10M4 14h16M7 18h10", right: "M4 6h16M10 10h10M4 14h16M10 18h10",
  indent: "M4 6h16M10 10h10M10 14h10M4 18h16M4 9l3 3-3 3", outdent: "M4 6h16M10 10h10M10 14h10M4 18h16M7 9l-3 3 3 3",
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14", cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M16 14h0",
  hr: "M4 12h16", draw: "M4 20c4 0 4-4 8-4s3 3 6 3M14 4l6 6-8 8H6v-6z", clear: "M6 5h12M12 5l-4 14M4 20l16-16",
  task: "M5 12l5 5 9-10M3 4h7", color: "M6 18L12 4l6 14M8.5 12h7", mark: "M9 11l6-6 4 4-6 6zM9 11l-4 8 8-4M4 21h7",
  date: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4",
  brush: "M14 4h6v6l-7 2-1-1zM12 11l-5 5M7 16c-2 0-3 1.5-3 4 2.5 0 4-1 4-3z",
};

// ------------------------------------------------------------ pincel (copiar formatação, como no Word/Excel)
// um clique: copia o formato de onde está o cursor e aplica no próximo trecho selecionado;
// dois cliques: continua ligado até clicar de novo ou Esc. Ctrl+Shift+C liga também.
function painterBtn() {
  const b = tb("painter", svg(P.brush), "Pincel: copiar formatação (Ctrl+Shift+C) · dois cliques para aplicar em vários trechos", () => {
    clearTimeout(N.paintClick);
    N.paintClick = setTimeout(() => togglePainter(false), 220);  // espera para ver se é dois cliques
  });
  b.addEventListener("dblclick", () => { clearTimeout(N.paintClick); togglePainter(true); });
  return b;
}
function grabFormat() {
  restore();
  const el = caretEl();
  if (!el) return null;
  const st = (k) => { try { return document.queryCommandState(k); } catch { return false; } };
  let color = null, back = null;
  for (let n = el; n && n !== N.ed; n = n.parentElement) {
    if (!color) color = n.style?.color || (n.tagName === "FONT" && n.getAttribute("color")) || null;
    if (!back && !/^T[DH]$/.test(n.tagName)) back = (n.style?.backgroundColor && n.style.backgroundColor !== "transparent" ? n.style.backgroundColor : null) ||
      (n.tagName === "MARK" ? getComputedStyle(n).backgroundColor : null);
  }
  return { bold: st("bold"), italic: st("italic"), underline: st("underline"), strikeThrough: st("strikeThrough"), color, back };
}
function togglePainter(keep) {
  if (N.painter && !keep) { stopPainter(); return; }
  const f = grabFormat();
  if (!f) { toast("Ponha o cursor no texto com a formatação que quer copiar", null, { ms: 2600 }); return; }
  N.painter = { f, keep };
  N.ed.classList.add("painting");
  TB.painter?.classList.add("on");
  TB.painter?.setAttribute("aria-pressed", "true");
  toast(keep ? "Pincel ligado" : "Formatação copiada", keep ? "Selecione os trechos. Esc ou clique no pincel para parar." : "Selecione o trecho que vai receber.", { ms: 2200 });
}
function stopPainter() {
  N.painter = null;
  N.ed?.classList.remove("painting");
  TB.painter?.classList.remove("on");
  TB.painter?.setAttribute("aria-pressed", "false");
}
function paintSelection() {
  const p = N.painter, s = getSelection();
  if (!p || !s.rangeCount || !N.ed.contains(s.anchorNode)) return;
  if (s.isCollapsed) {  // só clicou: vale a palavra inteira, como no Word
    s.modify("move", "backward", "word");
    s.modify("extend", "forward", "word");
    if (s.isCollapsed || !s.toString().trim()) return;
  }
  const f = p.f;
  document.execCommand("styleWithCSS", false, false);
  document.execCommand("removeFormat");
  for (const k of ["bold", "italic", "underline", "strikeThrough"]) {
    let on = false;
    try { on = document.queryCommandState(k); } catch { /* sem estado */ }
    if (on !== f[k]) document.execCommand(k);
  }
  document.execCommand("styleWithCSS", false, true);
  if (f.color) document.execCommand("foreColor", false, f.color);
  if (f.back) document.execCommand("hiliteColor", false, f.back);
  N.range = s.getRangeAt(0).cloneRange();
  changed(); sync();
  if (!p.keep) stopPainter();
}

// ------------------------------------------------------------ imagem colada: alinhar e tamanho
// clicar na imagem mostra uma barrinha em cima dela (esquerda, centro, direita, 25-100%).
// Alinhamento = classe nb-img-c/nb-img-r (passa pelo clean()); tamanho = style width.
const IMG_SIZES = [["25%", "25%"], ["50%", "50%"], ["75%", "75%"], ["", "100%"]];
function pickImg(img) {
  N.img = img;
  const r = document.createRange();
  r.selectNode(img);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  N.range = r.cloneRange();
  placeImg();
  sync();
}
function hideImg() {
  if (!N.img) return;
  N.img = null;
  if (N.ifloat) N.ifloat.hidden = true;
  if (N.ibox) N.ibox.hidden = true;
  sync();
}
function imgFloat() {
  if (N.ifloat?.isConnected) return N.ifloat;
  const keep = (ev) => ev.preventDefault();
  const al = (v, d, t) => h("button", { "data-al": v, title: t, "aria-label": t, onmousedown: keep, onclick: () => alignImg(v) }, svg(d, 15));
  N.ifloat = h("div", { class: "nb-tfloat nb-ifloat", contenteditable: "false", role: "toolbar", "aria-label": "Imagem" },
    al("", P.left, "Imagem à esquerda"), al("c", P.center, "Centralizar a imagem"), al("r", P.right, "Imagem à direita"),
    h("span", { class: "nb-ifsep", "aria-hidden": "true" }),
    ...IMG_SIZES.map(([w, l]) => h("button", { "data-w": w, title: `Largura ${l} da folha`, onmousedown: keep, onclick: () => sizeImg(w) }, l)),
    h("span", { class: "nb-ifsep", "aria-hidden": "true" }),
    h("button", { class: "danger", title: "Apagar a imagem", "aria-label": "Apagar a imagem", onmousedown: keep,
      onclick: () => { const im = N.img; hideImg(); im?.remove(); changed(); } }, icon("trash", 13)));
  N.ibox = h("div", { class: "nb-ibox", "aria-hidden": "true" });
  N.ed.parentElement.append(N.ifloat, N.ibox);
  return N.ifloat;
}
function placeImg() {
  const img = N.img;
  if (!img?.isConnected || !N.ed?.contains(img)) { hideImg(); return; }
  const bar = imgFloat();
  const host = N.ed.parentElement.getBoundingClientRect(), r = img.getBoundingClientRect();
  bar.hidden = false; N.ibox.hidden = false;
  const al = img.classList.contains("nb-img-c") ? "c" : img.classList.contains("nb-img-r") ? "r" : "";
  bar.querySelectorAll("[data-al]").forEach((b) => b.classList.toggle("on", b.dataset.al === al));
  bar.querySelectorAll("[data-w]").forEach((b) => b.classList.toggle("on", b.dataset.w === (img.style.width || "")));
  const left = Math.max(0, Math.min(r.left - host.left + (r.width - bar.offsetWidth) / 2, host.width - bar.offsetWidth));
  bar.style.left = `${left}px`;
  bar.style.top = `${Math.max(0, r.top - host.top - bar.offsetHeight - 6)}px`;
  Object.assign(N.ibox.style, { left: `${r.left - host.left}px`, top: `${r.top - host.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}
function alignImg(v) {
  const img = N.img;
  if (!img) return;
  img.classList.remove("nb-img-c", "nb-img-r");
  if (v) img.classList.add(`nb-img-${v}`);
  if (!img.classList.length) img.removeAttribute("class");
  changed();
  requestAnimationFrame(placeImg);
}
function sizeImg(w) {
  const img = N.img;
  if (!img) return;
  img.removeAttribute("width");
  if (w) img.style.width = w; else img.style.removeProperty("width");
  if (!img.getAttribute("style")) img.removeAttribute("style");
  changed();
  requestAnimationFrame(placeImg);
}
function toolbar() {
  const blockSel = h("select", { class: "nb-block", "aria-label": "Estilo do parágrafo", title: "Estilo do parágrafo",
    onchange: (e) => { block(e.target.value); } },
  [["p", "Texto"], ["h1", "Título 1"], ["h2", "Título 2"], ["h3", "Título 3"], ["blockquote", "Citação"], ["pre", "Código"]]
    .map(([v, l]) => h("option", { value: v }, l)));
  TB.block = blockSel;
  const colorPop = (anchor, list, cmd) => popover(anchor, (close) => h("div", { class: "nb-colors" }, list.map(([c, name]) =>
    h("button", { class: "nb-sw" + (c ? "" : " none"), title: name, "aria-label": name, style: { "--sw": c || "transparent" },
      onmousedown: (e) => e.preventDefault(), onclick: () => { close(); run(cmd, c || (cmd === "foreColor" ? "inherit" : "transparent")); if (!c) clearColor(cmd); } }))));
  const tableBar = grp(
    tb(null, "+ linha", "Linha abaixo", () => tableOp("rowBelow")),
    tb(null, "+ coluna", "Coluna à direita", () => tableOp("colRight")),
    tb(null, "− linha", "Apagar a linha", () => tableOp("delRow")),
    tb(null, "− coluna", "Apagar a coluna", () => tableOp("delCol")),
    tb(null, "Cabeçalho", "Primeira linha como cabeçalho", () => tableOp("head")),
    tb(null, svg(P.table, 15), "Mais opções da tabela", (e) => popover(e.currentTarget, (close) => h("div", { class: "nb-pop-menu" },
      [["rowAbove", "Linha acima"], ["rowBelow", "Linha abaixo"], ["colLeft", "Coluna à esquerda"], ["colRight", "Coluna à direita"],
        ["delRow", "Apagar a linha"], ["delCol", "Apagar a coluna"]].map(([op, l]) => h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); tableOp(op); } }, l)),
      h("button", { class: "danger", onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); tableOp("delTable"); } }, icon("trash", 14), "Apagar a tabela")))));
  tableBar.classList.add("nb-tablebar");
  TB.tableBar = tableBar;
  const planBar = grp(
    ...PLAN.map(([l, c]) => tb(`pen${c}`, h("span", { class: "nb-plan-chip", style: { "--c": c } }, l), `${l}: ligado, o que você escrever ou clicar no calendário fica como ${l}`, () => setPen(c))),
    tb(null, "Sem cor", "Tirar a cor da linha", () => { setPen(null); planMark(""); }),
    tb(null, h("span", {}, "✅ Designar o mês…"), "Transformar o que está escrito nos dias em tarefas, para você ou para a equipe. Mostra um resumo antes de enviar", () => sendPlan(), "nb-send"),
    S.teamOn ? tellBox() : null);
  planBar.classList.add("nb-planbar");
  TB.planBar = planBar;
  const bar = h("div", { class: "nb-tools", role: "toolbar", "aria-label": "Formatação" },
    grp(tb(null, svg(P.undo), "Desfazer (Ctrl+Z)", () => run("undo")), tb(null, svg(P.redo), "Refazer (Ctrl+Y)", () => run("redo"))),
    grp(blockSel, fontCtl()),
    grp(tb("bold", h("b", {}, "N"), "Negrito (Ctrl+B)", () => run("bold")),
      tb("italic", h("i", {}, "I"), "Itálico (Ctrl+I)", () => run("italic")),
      tb("underline", h("u", {}, "S"), "Sublinhado (Ctrl+U)", () => run("underline")),
      tb("strikeThrough", h("s", {}, "T"), "Riscado", () => run("strikeThrough")),
      tb(null, svg(P.color), "Cor do texto", (e) => colorPop(e.currentTarget, TEXT_COLORS, "foreColor")),
      tb(null, svg(P.mark), "Marca-texto", (e) => colorPop(e.currentTarget, MARKS, "hiliteColor")),
      painterBtn()),
    grp(tb("insertUnorderedList", svg(P.ul), "Lista com marcadores (Ctrl+Shift+8 ou \"- \")", bullets),
      tb("insertOrderedList", svg(P.ol), "Lista numerada (Ctrl+Shift+7 ou \"1. \")", numbered),
      tb("check", svg(P.check), "Checklist (Ctrl+Shift+9 ou \"[] \")", checklist),
      tb(null, svg(P.outdent), "Diminuir recuo (Shift+Tab)", () => run("outdent")),
      tb(null, svg(P.indent), "Aumentar recuo (Tab)", () => run("indent"))),
    grp(tb("justifyLeft", svg(P.left), "Alinhar à esquerda", () => (N.img ? alignImg("") : run("justifyLeft"))),
      tb("justifyCenter", svg(P.center), "Centralizar (texto ou imagem)", () => (N.img ? alignImg("c") : run("justifyCenter"))),
      tb("justifyRight", svg(P.right), "Alinhar à direita", () => (N.img ? alignImg("r") : run("justifyRight")))),
    grp(tb(null, svg(P.table), "Inserir tabela", (e) => tablePicker(e.currentTarget)),
      tb(null, svg(P.cal), "Inserir calendário do mês", (e) => monthPicker(e.currentTarget)),
      tb(null, svg(P.draw), "Inserir desenho", insertDrawing),
      tb(null, svg(P.date), "Inserir a data de hoje", () => run("insertText", `${fmtFull(todayISO())} `)),
      tb(null, svg(P.hr), "Linha divisória (ou \"---\" e Enter)", () => run("insertHorizontalRule"))),
    grp(tb(null, h("span", {}, "🏷️"), "Marcar o parágrafo: ⭐ Importante, ❓ Pergunta, 📌 Lembrar, 💡 Ideia", (e) => tagPicker(e.currentTarget)),
      tb(null, h("span", {}, "🔗"), "Link para outra página (ou digite [[ )", () => pageLinkPicker(0))),
    grp(tb(null, svg(P.clear), "Limpar formatação", () => { run("removeFormat"); block("p"); })),
    grp(tb(null, h("span", {}, svg(P.task, 15), " Virar tarefa"), "Criar tarefa com o texto selecionado, ou abrir a que já nasceu dele (Ctrl+Alt+T)", toTask, "nb-task")),
    tableBar, planBar);
  return bar;
}
function clearColor(cmd) {
  // "padrão": tira a cor/destaque do trecho
  const s = getSelection();
  if (!s.rangeCount) return;
  const prop = cmd === "foreColor" ? "color" : "background-color";
  N.ed.querySelectorAll("span[style], font").forEach((el) => {
    if (!s.containsNode(el, true)) return;
    el.style?.removeProperty(prop);
    if (el.tagName === "FONT") el.removeAttribute("color");
    if (el.getAttribute("style") === "") el.removeAttribute("style");
  });
  changed();
}
function sync() {
  if (!N.tools?.isConnected) return;
  const imgAl = N.img && (N.img.classList.contains("nb-img-c") ? "justifyCenter" : N.img.classList.contains("nb-img-r") ? "justifyRight" : "justifyLeft");
  for (const k of ["bold", "italic", "underline", "strikeThrough", "insertOrderedList", "justifyLeft", "justifyCenter", "justifyRight"]) {
    let on = false;
    try { on = imgAl && k.startsWith("justify") ? k === imgAl : document.queryCommandState(k); } catch { /* sem estado */ }
    TB[k]?.classList.toggle("on", on);
    TB[k]?.setAttribute("aria-pressed", String(on));
  }
  const ul = inside("ul");
  const check = !!ul?.classList.contains("nb-check");
  TB.insertUnorderedList?.classList.toggle("on", !!ul && !check);
  TB.check?.classList.toggle("on", check);
  const b = blockOf(caretEl());
  const tag = b ? b.tagName.toLowerCase() : "p";
  TB.block.value = ["h1", "h2", "h3", "blockquote", "pre"].includes(tag) ? tag : "p";
  const inCal = !!inside("table.nb-cal");
  TB.tableBar.classList.toggle("show", !!inside("td, th") && !inCal);
  TB.planBar.classList.toggle("show", inCal);
  placeTableFloat();
}

// controles da tabela em cima da própria tabela (antes ficavam só no fim da barra, difíceis de achar)
const T_OPS = [["rowAbove", "↑ Linha", "Linha acima"], ["rowBelow", "↓ Linha", "Linha abaixo"], ["colLeft", "← Coluna", "Coluna à esquerda"],
  ["colRight", "→ Coluna", "Coluna à direita"], ["delRow", "− Linha", "Apagar a linha"], ["delCol", "− Coluna", "Apagar a coluna"],
  ["head", "Cabeçalho", "Primeira linha como cabeçalho (liga/desliga)"]];
function tableFloat() {
  if (N.tfloat?.isConnected) return N.tfloat;
  const keep = (ev) => ev.preventDefault();  // não tira o cursor da célula
  N.tfloat = h("div", { class: "nb-tfloat", contenteditable: "false", role: "toolbar", "aria-label": "Tabela" },
    ...T_OPS.map(([op, l, t]) => h("button", { class: op.startsWith("del") ? "warn" : null, title: t, onmousedown: keep, onclick: () => tableOp(op) }, l)),
    h("button", { title: "Pintar o fundo: célula, linha, coluna ou tabela", onmousedown: keep, onclick: (e) => cellColors(e.currentTarget) }, "🎨 Cor"),
    h("button", { class: "danger", title: "Apagar a tabela inteira", "aria-label": "Apagar a tabela", onmousedown: keep, onclick: () => tableOp("delTable") }, icon("trash", 13)));
  N.tadd = h("button", { class: "nb-tadd", contenteditable: "false", title: "Adicionar linha no fim (ou Tab na última célula)",
    onmousedown: keep, onclick: () => addRowEnd() }, "+ Linha");
  N.ed.parentElement.append(N.tfloat, N.tadd);
  return N.tfloat;
}
function placeTableFloat() {
  const table = inside("table:not(.nb-cal)");
  if (!table) { if (N.tfloat) N.tfloat.hidden = true; if (N.tadd) N.tadd.hidden = true; N.tcur = null; return; }
  const bar = tableFloat();
  N.tcur = table;
  const host = N.ed.parentElement.getBoundingClientRect(), r = table.getBoundingClientRect();
  bar.hidden = false; N.tadd.hidden = false;
  bar.style.left = `${Math.max(0, r.right - host.left - bar.offsetWidth)}px`;  // à direita: o título da seção fica à esquerda
  bar.style.top = `${r.top - host.top - bar.offsetHeight - 4}px`;
  N.tadd.style.left = `${r.left - host.left}px`;
  N.tadd.style.width = `${r.width}px`;
  N.tadd.style.top = `${r.bottom - host.top + 2}px`;
}
function addRowEnd() {
  const t = N.tcur;
  if (!t?.isConnected) return;
  const last = t.rows[t.rows.length - 1];
  if (!last) return;
  caretTo(last.cells[0]);
  N.range = getSelection().getRangeAt(0).cloneRange();
  tableOp("rowBelow");
  const nr = t.rows[t.rows.length - 1];
  if (nr?.cells[0]) { caretTo(nr.cells[0]); N.range = getSelection().getRangeAt(0).cloneRange(); }
  sync();
}
// cor de fundo da tabela (opcional, para decorar): a célula (ou as selecionadas), a linha, a coluna ou tudo.
// Semitransparente, para servir no tema claro e no escuro. O Exportar leva a cor (nbexport.js).
const CELL_COLORS = [["#8b8d98", "Cinza"], ["#e5484d", "Vermelho"], ["#f76b15", "Laranja"], ["#e6b800", "Amarelo"], ["#30a46c", "Verde"],
  ["#0f9fb5", "Azul-piscina"], ["#3e63dd", "Azul"], ["#8e4ec6", "Roxo"], ["#d6409f", "Rosa"]];
let cellWhere = "cell";
function paintTable(color) {
  const cell = inside("td, th"), table = cell?.closest("table");
  if (!table) return;
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null;
  const all = [...table.rows].flatMap((x) => [...x.cells]);
  let picked = r && !r.collapsed ? all.filter((c) => r.intersectsNode(c)) : [];
  if (!picked.includes(cell)) picked = [cell];
  const rows = new Set(picked.map((c) => c.parentElement)), cols = new Set(picked.map((c) => c.cellIndex));
  const target = cellWhere === "table" ? all : cellWhere === "row" ? all.filter((c) => rows.has(c.parentElement))
    : cellWhere === "col" ? all.filter((c) => cols.has(c.cellIndex)) : picked;
  for (const c of target) {
    if (color) c.style.backgroundColor = color; else c.style.removeProperty("background-color");
    if (!c.getAttribute("style")) c.removeAttribute("style");
  }
  changed(); sync();
}
function cellColors(anchor) {
  if (!inside("td, th")) return;
  const range = getSelection().getRangeAt(0).cloneRange();
  const keep = (e) => e.preventDefault();  // não tira o cursor da célula
  const sw = (c, name, a) => h("button", { class: "nb-sw" + (c ? "" : " none"), title: name, "aria-label": name,
    style: { "--sw": c ? rgba(c, a) : "transparent" }, onmousedown: keep,
    onclick: () => { N.range = range.cloneRange(); restore(); paintTable(c ? rgba(c, a) : ""); } });
  popover(anchor, () => {
    const where = seg([["cell", "Célula"], ["row", "Linha"], ["col", "Coluna"], ["table", "Tabela"]], cellWhere, (v) => { cellWhere = v; }, "Onde pintar");
    where.addEventListener("mousedown", keep);
    return h("div", { class: "nb-cellcolors" }, h("small", { class: "muted" }, "Pintar o fundo"), where,
      h("div", { class: "nb-colors" }, sw("", "Sem cor"), CELL_COLORS.map(([c, l]) => sw(c, `${l} claro`, 0.22)),
        h("span"), CELL_COLORS.map(([c, l]) => sw(c, l, 0.55))));
  });
}
// botão direito numa célula = menu da tabela
let selBtn = null;
function selTip() {
  const s = getSelection(), ok = S.view === "notebook" && N.ed?.isConnected && s.rangeCount && !s.isCollapsed && N.ed.contains(s.anchorNode)
    && caretEl()?.closest(".nb-cal td[data-date]") && s.toString().trim() && document.getElementById("modal").hidden;
  if (!ok) { selBtn?.remove(); return; }
  selBtn ||= h("button", { type: "button", class: "nb-selbtn", onmousedown: (e) => e.preventDefault(), onclick: () => { selBtn.remove(); toTask(); } });
  selBtn.textContent = S.teamOn ? "✅ Virar tarefa ou designar" : "✅ Virar tarefa";
  const r = s.getRangeAt(0).getBoundingClientRect(), at = document.elementFromPoint(r.left + 2, r.top + 4);
  if (at !== selBtn && !N.ed.contains(at)) { selBtn.remove(); return; } // o texto escolhido saiu da vista
  document.body.append(selBtn);
  const y = r.top - selBtn.offsetHeight - 6;
  selBtn.style.left = `${Math.max(8, Math.min(r.left, innerWidth - selBtn.offsetWidth - 8))}px`;
  selBtn.style.top = `${y > 60 ? y : r.bottom + 6}px`;
}
document.addEventListener("selectionchange", () => { clearTimeout(N.selT); if (N.ed) N.selT = setTimeout(selTip, 180); });
document.addEventListener("scroll", () => { if (!N.ed) return; selBtn?.remove(); clearTimeout(N.selT); N.selT = setTimeout(selTip, 220); }, true); // some rolando e volta quando para
function calMenu(e, cell) {
  if (!cell.dataset.date && !cellDate(cell)) return;
  e.preventDefault();
  const demand = N.lines.hit(e), item = (ic, text, fn, cls) => (close) => h("button", { class: cls, onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); fn(); } }, ic, text);
  const mine = demand && [item(icon("open", 14), "Abrir e editar", () => N.lines.open(demand)),
    S.teamOn ? item(h("span", { class: "nb-mi" }, "👤"), "Mudar quem faz…", () => N.lines.reassign(demand)) : null,
    item(icon("trash", 14), "Excluir a demanda…", () => N.lines.drop(demand), "danger")].filter(Boolean);
  const s = getSelection();
  if (!cell.contains(s.anchorNode)) caretTo(e.target.closest("li, div, p") || cell);
  N.range = getSelection().getRangeAt(0).cloneRange();
  const anchor = h("span", { style: { position: "fixed", left: `${e.clientX}px`, top: `${e.clientY}px`, width: "1px", height: "1px" } });
  document.body.append(anchor);
  const sizeItem = (close, ic, text, step) => h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); resizeDay(cell, step); changed(); } }, h("span", { class: "nb-mi" }, ic), text);
  const line = planLine(e.target), colors = line?.textContent.trim() ? (close) => h("div", { class: "nb-kinds", role: "group", "aria-label": "Tipo da linha" },
    PLAN.map(([l, c]) => h("button", { class: "nb-kind", style: { "--c": c }, onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); paintLine(line, c); } }, l))) : () => null;
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" }, colors(close), mine ? mine.map((f) => f(close)) :
    h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); toTask(); } }, icon("check", 14), S.teamOn ? "Virar tarefa ou designar…" : "Virar tarefa"),
    h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); sendPlan(); } }, h("span", { class: "nb-mi" }, "📅"), "Designar o mês…"),
    h("hr"), sizeItem(close, "＋", "Aumentar este dia", 1), sizeItem(close, "－", "Diminuir este dia", -1),
    resized(cell.closest("table")) ? sizeItem(close, "↺", "Tamanho padrão dos dias", 0) : null));
  setTimeout(() => anchor.remove(), 0);
}
function cellMenu(e) {
  const cell = e.target.closest?.("td, th");
  if (cell && N.ed.contains(cell) && cell.matches(".nb-cal td")) { calMenu(e, cell); return; }
  if (!cell || !N.ed.contains(cell) || cell.closest("table.nb-cal")) return;
  e.preventDefault();
  const s = getSelection();
  if (!cell.contains(s.anchorNode)) { caretTo(cell); }
  N.range = getSelection().getRangeAt(0).cloneRange();
  const anchor = h("span", { style: { position: "fixed", left: `${e.clientX}px`, top: `${e.clientY}px`, width: "1px", height: "1px" } });
  document.body.append(anchor);
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" },
    T_OPS.map(([op, , t]) => h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); tableOp(op); } }, t)),
    h("button", { onmousedown: (ev) => ev.preventDefault(), onclick: () => {
      close();
      const at = h("span", { style: { position: "fixed", left: `${e.clientX}px`, top: `${e.clientY}px`, width: "1px", height: "1px" } });
      document.body.append(at); restore(); cellColors(at); setTimeout(() => at.remove(), 0);
    } }, "🎨 Pintar o fundo…"),
    h("hr"),
    h("button", { class: "danger", onmousedown: (ev) => ev.preventDefault(), onclick: () => { close(); tableOp("delTable"); } }, icon("trash", 14), "Apagar a tabela")));
  setTimeout(() => anchor.remove(), 0);
}

// ------------------------------------------------------------ planejar o mês → Calendário
function planLine(el) {
  const td = el?.closest("td");
  if (!td) return null;
  const line = el.closest("li, div, p");
  return line && td.contains(line) && line !== td && !line.classList.contains("nb-dn") ? line : null;
}
// legenda ligada (N.pen): escrever num dia ou clicar numa linha já dá a cor, sem selecionar nada
function setPen(hex) {
  N.pen = hex && N.pen !== hex ? hex : null;
  for (const [, c] of PLAN) { TB[`pen${c}`]?.classList.toggle("on", N.pen === c); TB[`pen${c}`]?.setAttribute("aria-pressed", String(N.pen === c)); }
  N.ed?.classList.toggle("nb-pen", !!N.pen);
  if (!N.pen) return;
  const l = PLAN.find(([, c]) => c === N.pen)[0], line = N.range && planLine(N.range.startContainer.nodeType === 1 ? N.range.startContainer : N.range.startContainer.parentElement);
  if (line?.textContent.trim() && !linePainted(line)) paintLine(line, N.pen, true); // já tem cor: só muda se clicar nela
  toast(`🎨 ${l} ligado`, "Escreva nos dias ou clique nas linhas. Esc desliga.", { ms: 3000 });
}
/** Pinta a linha inteira e deixa o cursor onde estava. */
function paintLine(line, hex, keep = false) {
  const s = getSelection(), at = s.rangeCount && line.contains(s.anchorNode) ? document.createRange() : null;
  if (at) { at.selectNodeContents(line); at.setEnd(s.anchorNode, s.anchorOffset); }
  const pos = at ? at.toString().length : line.textContent.length;
  const r = document.createRange(); r.selectNodeContents(line);
  N.pening = true;
  try {
    N.ed.focus({ preventScroll: true });
    s.removeAllRanges(); s.addRange(r); N.range = r.cloneRange();
    planMark(hex);
  } finally { N.pening = false; }
  if (!keep && !at) return;
  const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let left = pos, n = null;
  while (w.nextNode()) { n = w.currentNode; if (left <= n.data.length) break; left -= n.data.length; }
  if (n) { const c = document.createRange(); c.setStart(n, Math.min(left, n.data.length)); c.collapse(true); s.removeAllRanges(); s.addRange(c); N.range = c.cloneRange(); }
}
const linePainted = (line) => [...line.querySelectorAll("[style]"), line].some((x) => rgbOf(x.style.backgroundColor));
// Enter num dia do calendário: a linha de baixo nasce limpa (vinha com a cor e a marca da de cima)
function freshLine(e) {
  if (e.inputType !== "insertParagraph" && e.inputType !== "insertLineBreak") return;
  const line = planLine(caretEl());
  if (!line?.closest(".nb-cal td[data-date]") || line.textContent.trim() || !line.firstElementChild || (line.children.length === 1 && line.firstElementChild.tagName === "BR" && !line.getAttribute("style"))) return;
  line.replaceChildren(document.createElement("br"));
  line.removeAttribute("style"); unmark(line);
  const s = getSelection(), r = document.createRange();
  r.setStart(line, 0); r.collapse(true); s.removeAllRanges(); s.addRange(r); N.range = r.cloneRange();
}
function penInput(e) {
  freshLine(e);
  if (!N.pen || N.pening || N.composing) return;
  const s = getSelection(), line = s.isCollapsed && planLine(caretEl());
  if (line?.closest(".nb-cal td[data-date]") && line.textContent.trim() && !linePainted(line)) paintLine(line, N.pen, true);
}
function planMark(hex) {
  restore();
  const s = getSelection();
  if (s.isCollapsed) {
    const line = planLine(caretEl());
    if (!line) { toast("Coloque o cursor numa linha do dia", null, { ms: 1800 }); return; }
    const r = document.createRange(); r.selectNodeContents(line);
    s.removeAllRanges(); s.addRange(r); N.range = r.cloneRange();
  }
  if (hex) run("hiliteColor", rgba(hex));
  else { run("hiliteColor", "transparent"); clearColor("hiliteColor"); }
}
const rgbOf = (v) => { const m = String(v || "").match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); return m && Number(m[4] ?? 1) > 0 ? [+m[1], +m[2], +m[3]] : null; };
function legendColors() {
  const spans = [...(N.ed.querySelector(".nb-legend")?.querySelectorAll("span[style]") || [])]
    .map((x) => [x.textContent.trim(), rgbOf(x.style.backgroundColor)]).filter(([l, c]) => l && c);
  return spans.length ? spans : PLAN.map(([l, c]) => [l, rgbOf(rgba(c))]);
}
function tagFor(color, legend) {
  const c = rgbOf(color);
  if (!c) return null;
  let best = null, dist = 70;
  for (const [l, rgb] of legend) {
    const d = Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]);
    if (d < dist) { dist = d; best = l; }
  }
  return best;
}
function lineInfo(nodes, el) {
  const box = document.createElement("div");
  nodes.forEach((n) => box.append(n.cloneNode(true)));
  box.querySelectorAll("ul, ol, .nb-hol").forEach((x) => x.remove());
  const text = box.textContent.replace(/\s+/g, " ").trim();
  let color = null;
  for (const n of nodes) {
    if (n.nodeType !== 1) continue;
    for (const e of [n, ...n.querySelectorAll("[style]")]) { if (rgbOf(e.style?.backgroundColor)) { color = e.style.backgroundColor; break; } }
    if (color) break;
  }
  const struck = [...box.querySelectorAll("s, strike, del")].map((x) => x.textContent).join("").replace(/\s+/g, " ").trim();
  const done = !!el?.dataset?.done || (!!struck && struck === text);
  const sent = (el?.classList?.contains("nb-sent")) || nodes.some((n) => n.nodeType === 1 && (n.matches(".nb-sent, [data-task]") || n.querySelector(".nb-sent, [data-task]"))); // enviada ou já virou tarefa
  return { text, color, done, sent, el, nodes };
}
function planLines(td) {
  const out = [];
  let loose = [];
  const flushLoose = () => { if (loose.length) out.push(lineInfo(loose, null)); loose = []; };
  for (const n of [...td.childNodes]) {
    const tag = n.nodeType === 1 ? n.tagName : "";
    if (tag && (n.classList.contains("nb-dn") || n.classList.contains("nb-hol"))) continue;
    if (tag === "B" && /^\d+$/.test(n.textContent.trim()) && !out.length && !loose.length) continue; // calendário antigo: número do dia
    if (tag === "BR") { flushLoose(); continue; }
    if (tag === "UL" || tag === "OL") { flushLoose(); n.querySelectorAll("li").forEach((li) => out.push(lineInfo([li], li))); continue; }
    if (["DIV", "P", "H1", "H2", "H3", "H4", "BLOCKQUOTE"].includes(tag)) { flushLoose(); out.push(lineInfo([n], n)); continue; }
    loose.push(n);
  }
  flushLoose();
  return out.filter((x) => x.text);
}
/** Dia (AAAA-MM-DD) de um quadradinho do calendário do mês, ou null. */
function cellDate(td) {
  if (td.dataset.date) return td.dataset.date;
  const table = td.closest("table");
  let ym = table.dataset.month;
  if (!ym) { // calendário antigo: lê "Dezembro 2026" do título
    const t = (table.querySelector("th")?.textContent || "").trim().toLowerCase();
    const mi = MONTHS.findIndex((x) => t.startsWith(x.toLowerCase()));
    const y = t.match(/(\d{4})/)?.[1];
    if (mi >= 0 && y) ym = `${y}-${String(mi + 1).padStart(2, "0")}`;
  }
  const num = Number((td.querySelector(".nb-dn b") || td.querySelector("b"))?.textContent);
  return ym && num ? `${ym}-${String(num).padStart(2, "0")}` : null;
}
function planItems() {
  const legend = legendColors();
  const items = [];
  for (const table of N.ed.querySelectorAll("table.nb-cal")) {
    for (const td of table.querySelectorAll("td")) {
      if (td.classList.contains("nb-off")) continue;
      const date = cellDate(td);
      if (!date) continue;
      for (const ln of planLines(td)) items.push({ ...ln, date, tag: tagFor(ln.color, legend) });
    }
  }
  return items;
}
function markSent(it, id, owner = "", to = "", req = "") {
  const mark = (el) => {
    el.classList.add("nb-sent");
    if (to) el.dataset.to = to;
    if (id) el.dataset.task = id;
    if (req) el.dataset.req = req;
    if (owner) el.dataset.owner = owner;
    if (N.ed.contains(el) && it.date) el.dataset.due = it.date;
  };
  if (it.el) { mark(it.el); return; }
  const span = document.createElement("span");
  it.nodes[0].before(span);
  mark(span);
  it.nodes.forEach((n) => span.append(n));
}
const tagName = (label) => label.toLowerCase().replace(/\s+/g, "-");
async function sendPlan(range = null) {
  await save();
  const items = planItems().filter((x) => !range || range.intersectsNode(x.el || x.nodes[0]));
  const todo = items.filter((x) => !x.sent);
  if (!items.length) { toast("Nada para designar", "Escreva as tarefas dentro dos dias do calendário (uma por linha).", { ms: 4000 }); return; }
  if (!todo.length) { toast("Tudo já foi enviado", "As linhas com ✓ já viraram tarefa.", { ms: 3500 }); return; }
  let field = "due_date", agenda = "me", useTags = true, alsoMine = false;
  // equipe: cada linha pode ir para uma pessoa (vira sugestão no 🔔 dela); @Fulano na linha já escolhe
  let people = [], me = "";
  try {
    const r = await api("GET", "/api/team/ranking");
    people = (r.people || []).filter((p) => !p.me);
    me = (r.people || []).find((p) => p.me)?.id || "";
  } catch { /* sem equipe: tudo para mim */ }
  const today = todayISO();
  const pick0 = people.length && teamPage(); // página da equipe: ninguém vem escolhido (ia tudo para o quadro de quem enviou)
  const options = (cur) => [["", "Escolher…"], ["me", "Para mim"], ...people.map((p) => [p.id, p.nick])]
    .map(([v, l]) => h("option", { value: v, selected: v === cur }, l));
  const rows = todo.map((it) => {
    const past = it.date < today; // dia que já passou: fica desmarcado (não cria de novo o que já aconteceu)
    const cb = h("input", { type: "checkbox", checked: !it.done && !past });
    it.cb = cb;
    const tagged = (it.el ? [it.el] : it.nodes || []).filter((n) => n.nodeType === 1).flatMap((n) => [n, ...n.querySelectorAll(".nb-at[data-person]")]);
    const at = tagged.filter((x) => x.matches(".nb-at[data-person]")).map((x) => x.dataset.person).find((id) => people.some((p) => p.id === id));
    it.to = at || (pick0 ? "" : "me");
    const color = PLAN.find(([l]) => l === it.tag)?.[1];
    const to = people.length ? h("select", { class: "pl-to", "aria-label": "Para quem", title: "Para quem é esta tarefa",
      onchange: (e) => { it.to = e.target.value; } }, options(it.to)) : null;
    it.sel = to;
    return h("div", { class: "pl-row" + (it.done ? " done" : "") + (past ? " past" : "") },
      h("label", { class: "pl-lbl" }, cb,
        h("span", { class: "pl-d", title: past ? "Esse dia já passou" : "" }, `${it.date.slice(8)}/${it.date.slice(5, 7)}`),
        h("span", { class: "pl-t" }, it.text),
        it.tag ? h("span", { class: "pl-tag", style: color ? { "--c": color } : null }, it.tag) : null),
      to);
  });
  const skipped = items.length - todo.length;
  const pastN = todo.filter((x) => x.date < today).length;
  const body = h("div", { class: "pl" },
    h("div", { class: "pl-how" }, h("b", {}, "O que acontece"),
      h("ul", {}, h("li", {}, "Cada linha marcada vira uma tarefa, com o dia do calendário."),
        people.length ? h("li", {}, "A tarefa entra no Quadro e na aba Calendário de quem você escolher. A pessoa recebe um aviso e aceita.") : h("li", {}, "A tarefa entra no seu Quadro e na sua aba Calendário."),
        h("li", {}, "Fica no Radar até o prazo chegar perto."), h("li", {}, "Antes de enviar, você vê um resumo."))),
    h("p", { class: "muted pl-help" }, `${todo.length} linha${todo.length > 1 ? "s" : ""} para virar tarefa${skipped ? ` (${skipped} já enviada${skipped > 1 ? "s" : ""} antes, com ✓, fica${skipped > 1 ? "m" : ""} de fora)` : ""}. Desmarque o que não quiser.`
      + (pastN ? ` Dias que já passaram vêm desmarcados.` : "")),
    h("div", { class: "pl-opts" },
      people.length ? h("div", {}, h("small", { class: "muted" }, "Todas as linhas para"), h("select", { class: "pl-to pl-all", "aria-label": "Todas as linhas para",
        onchange: (e) => { for (const x of todo) { x.to = e.target.value; x.sel.value = x.to; } } }, options(pick0 ? "" : "me"))) : null,
      h("div", {}, h("small", { class: "muted" }, "A data do dia vira"), seg([["due_date", "Prazo"], ["plan_date", "Dia para fazer"]], field, (v) => { field = v; }, "A data vira")),
      h("div", {}, h("small", { class: "muted" }, "Agenda"), seg([["me", "Minha"], ["area", "Da área"]], agenda, (v) => { agenda = v; }, "Agenda")),
      h("label", { class: "pl-chk" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { useTags = e.target.checked; } }), "Cor da legenda vira etiqueta"),
      people.length ? h("label", { class: "pl-chk", title: "Desligado: o que vai para outra pessoa não aparece no seu Quadro" },
        h("input", { type: "checkbox", onchange: (e) => { alsoMine = e.target.checked; } }), "O que for para outra pessoa também no meu Quadro") : null),
    h("div", { class: "pl-list" }, rows));
  const nickOf = (id) => (id === "me" ? "Você" : people.find((p) => p.id === id)?.nick || "?");
  const list = () => modal("✅ Designar o mês", body, [["Cancelar", null, "ghost"], ["Continuar", () => {
    const pick = todo.filter((x) => x.cb.checked);
    if (!pick.length) { toast("Nada marcado", null, { ms: 1800 }); return false; }
    const none = pick.filter((x) => !x.to).length;
    if (none) { toast("Escolha para quem", `Falta em ${none} ${none > 1 ? "linhas marcadas" : "linha marcada"}. Dá para escolher para todas de uma vez, em cima.`, { ms: 4000 }); return false; }
    setTimeout(() => confirmPlan(pick), 0);
  }, "primary"]]);
  // resumo por pessoa: nada sai antes daqui
  const confirmPlan = (pick) => {
    const by = new Map();
    for (const it of pick) by.set(it.to, [...(by.get(it.to) || []), it]);
    const n = pick.length;
    modal(`Confirmar ${n} tarefa${n > 1 ? "s" : ""}?`, h("div", { class: "pl pl-sum" }, [...by].map(([id, l]) => h("div", { class: "pl-who" },
      h("b", {}, `👤 ${nickOf(id)}`, h("small", { class: "muted" }, ` ${l.length} tarefa${l.length > 1 ? "s" : ""}${id === "me" ? " · direto no seu Quadro" : " · recebe um aviso para aceitar"}`)),
      h("ul", {}, l.map((it) => h("li", {}, h("span", { class: "pl-d" }, `${it.date.slice(8)}/${it.date.slice(5, 7)}`), it.text))))),
      alsoMine && [...by.keys()].some((x) => x !== "me") ? h("p", { class: "muted pl-help" }, "O que vai para outra pessoa também entra como cópia no seu Quadro.") : null), [
      ["Voltar", () => { setTimeout(list, 0); }, "ghost"], [n > 1 ? "Confirmar e criar as tarefas" : "Confirmar e criar a tarefa", () => go(pick), "primary"]]);
  };
  const go = async (pick) => {
    try {
      const before = new Set((await api("GET", "/api/tags")).map((t) => t.name));
      for (const it of pick) {
        if (it.to !== "me") { // de outra pessoa: vai como sugestão (ela aceita ou recusa); a data vira o prazo
          const nick = people.find((p) => p.id === it.to)?.nick || "";
          const title = it.text.split(`@${nick}`).join("").replace(/\s+/g, " ").trim() || it.text;
          const sent = await api("POST", "/api/team/suggest", { to: it.to, title: title.slice(0, 200), due_date: it.date, agenda });
          if (alsoMine) { // cópia minha, para acompanhar
            await api("POST", "/api/tasks", { title: `${title.slice(0, 180)} (${nick})`, [field]: it.date, by_date: field === "due_date", agenda, tags: useTags && it.tag ? [tagName(it.tag)] : [] });
          }
          markSent(it, null, teamPage() ? me : "", nick, sent.id);
          continue;
        }
        const t = await api("POST", "/api/tasks", { title: it.text.slice(0, 200), [field]: it.date, by_date: field === "due_date", agenda, tags: useTags && it.tag ? [tagName(it.tag)] : [] });
        markSent(it, t.id, teamPage() ? me : "", people.length ? S.settings.team_nick : "");
      }
      if (useTags) { // etiqueta nova ganha a cor da legenda
        for (const t of await api("GET", "/api/tags")) {
          const p = PLAN.find(([l]) => tagName(l) === t.name);
          if (p && !before.has(t.name)) await api("PATCH", `/api/tags/${t.id}`, { color: p[1] });
        }
      }
    } catch (e) { // o que foi antes do erro já tem ✓; o resto fica para enviar de novo
      changed();
      await S.actions.refresh(true);
      toast("Parou no meio", `${e.message}. As linhas com ✓ foram; envie de novo para o resto.`, { kind: "bad", ms: 8000 });
      return;
    }
    changed();
    await S.actions.refresh(true);
    const first = pick.map((x) => x.date).sort()[0];
    const sent = pick.filter((x) => x.to !== "me").length, mine = pick.length - sent;
    toast(sent && mine ? `✅ ${pick.length} tarefas criadas` : mine ? `✅ ${mine} tarefa${mine > 1 ? "s" : ""} no seu Quadro` : `📨 ${sent} demanda${sent > 1 ? "s enviadas" : " enviada"}`,
      `As linhas enviadas ganharam ✓ (não vão de novo).${sent && mine ? ` ${mine} no seu Quadro e ${sent} para a equipe aceitar.` : ""} Clique na linha para abrir, ou arraste para mudar o dia.`, { kind: "ok", ms: 6000,
      actions: [["Ver no meu Calendário", () => { calendarGoTo(first); S.actions.go("calendar"); }, true]] });
  };
  list();
}

// ------------------------------------------------------------ janelinhas (cores, tabela, mês, ícones)
let openPop = null;
function popover(anchor, build, onClose) {
  openPop?.close();
  const close = () => {
    if (!pop.isConnected) return;
    onClose?.();
    pop.remove(); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true);
    if (openPop?.pop === pop) openPop = null;
  };
  const pop = h("div", { class: "nb-pop", role: "dialog" });
  pop.append(build(close));
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, ht = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  pop.style.top = `${r.bottom + 6 + ht > innerHeight ? Math.max(8, r.top - ht - 6) : r.bottom + 6}px`;
  const out = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); anchor.focus(); } };
  document.addEventListener("pointerdown", out, true);
  document.addEventListener("keydown", esc, true);
  openPop = { pop, close };
  pop.querySelector("button, input")?.focus({ preventScroll: true });
}
function tablePicker(anchor) {
  popover(anchor, (close) => {
    const R = 8, C = 8;
    const label = h("div", { class: "nb-tp-l muted" }, "Escolha o tamanho");
    const cells = [];
    const grid = h("div", { class: "nb-tp" });
    const mark = (r, c) => { cells.forEach((x) => x.classList.toggle("on", x._r <= r && x._c <= c)); label.textContent = `${r} × ${c}`; };
    for (let r = 1; r <= R; r++) for (let c = 1; c <= C; c++) {
      const b = h("button", { type: "button", "aria-label": `${r} linhas por ${c} colunas`, onmousedown: (e) => e.preventDefault(),
        onmouseenter: () => mark(r, c), onfocus: () => mark(r, c), onclick: () => { close(); insertTable(r, c); } });
      b._r = r; b._c = c; cells.push(b); grid.append(b);
    }
    return h("div", {}, grid, label);
  });
}
function monthPicker(anchor) {
  popover(anchor, (close) => {
    const d = new Date();
    let y = d.getFullYear(), m = d.getMonth();
    const label = h("b", {});
    const show = () => { label.textContent = `${MONTHS[m]} ${y}`; };
    const step = (n) => { m += n; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } show(); };
    show();
    return h("div", { class: "nb-mp" },
      h("div", { class: "ph" }, h("button", { class: "icon-btn", "aria-label": "Mês anterior", onclick: () => step(-1) }, icon("left", 14)), label,
        h("button", { class: "icon-btn", "aria-label": "Próximo mês", onclick: () => step(1) }, icon("right", 14))),
      h("small", { class: "muted" }, "Tabela do mês para anotar em cada dia (com os feriados)."),
      h("button", { class: "btn primary", onmousedown: (e) => e.preventDefault(), onclick: async () => { close(); run("insertHTML", await monthHTML(y, m)); } }, "Inserir calendário"));
  });
}

// ------------------------------------------------------------ do OneNote (0.8.4)
// marcas no parágrafo (data-tag), link para página (a.nb-plink), favoritas/recentes (só neste PC), recolher título (data-fold),
// @pessoa em página da equipe (span.nb-at + aviso só para ela) e modelos feitos pela pessoa
const TAGS = [["star", "⭐", "Importante"], ["ask", "❓", "Pergunta"], ["pin", "📌", "Lembrar"], ["idea", "💡", "Ideia"]];
const tagOf = (k) => TAGS.find((t) => t[0] === k) || TAGS[0];
const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const noFocus = (e) => e.preventDefault();

// lista com filtro no lugar do cursor (setas, Enter, Esc); `back` = letras digitadas antes ("[[" ou "@") que saem ao escolher
function pickAt(items, { placeholder, empty, back = 0, onPick }) {
  const s = getSelection();
  if (s.rangeCount && N.ed.contains(s.anchorNode)) N.range = s.getRangeAt(0).cloneRange();
  let r = N.range?.getBoundingClientRect();
  if (!r || (!r.left && !r.top)) r = (caretEl() || N.ed).getBoundingClientRect();
  const at = h("span", { class: "nb-caret-at", style: { left: `${r.left}px`, top: `${r.top}px`, height: `${r.height || 20}px` } });
  document.body.append(at);
  let picked = false;
  popover(at, (close) => {
    let cur = 0, shown = items;
    const list = h("div", { class: "nb-pick-l", role: "listbox" });
    const go = (x) => {
      picked = true; close(); restore();
      const rg = getSelection().rangeCount && getSelection().getRangeAt(0);
      if (back && rg && rg.startContainer.nodeType === 3 && rg.startOffset >= back) {
        rg.setStart(rg.startContainer, rg.startOffset - back);
        getSelection().removeAllRanges(); getSelection().addRange(rg); N.range = rg.cloneRange();
      }
      onPick(x);
    };
    const draw = () => list.replaceChildren(...(shown.length ? shown.slice(0, 12).map((x, i) => h("button", {
      class: "nb-pick-i" + (i === cur ? " on" : ""), role: "option", onmousedown: noFocus, onclick: () => go(x) },
    h("span", { "aria-hidden": "true" }, x.icon), h("b", {}, x.label), x.sub ? h("small", { class: "muted" }, x.sub) : null))
      : [h("div", { class: "muted nb-pick-none" }, empty)]));
    const q = h("input", { type: "search", placeholder, "aria-label": placeholder,
      oninput: () => { const w = norm(q.value); shown = items.filter((x) => norm(x.label).includes(w)); cur = 0; draw(); },
      onkeydown: (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cur = Math.max(0, Math.min(Math.min(shown.length, 12) - 1, cur + (e.key === "ArrowDown" ? 1 : -1))); draw(); }
        if (e.key === "Enter") { e.preventDefault(); if (shown[cur]) go(shown[cur]); }
      } });
    draw();
    return h("div", { class: "nb-pick" }, q, list);
  }, () => { at.remove(); if (!picked) setTimeout(() => { if (document.activeElement === document.body) restore(); }, 0); });
}
function typedTrigger(ch) {
  const s = getSelection(), n = s.anchorNode;
  if (!s.isCollapsed || n?.nodeType !== 3) return;
  const before = n.data.slice(0, s.anchorOffset).replace(/\u00a0/g, " ");
  if (ch === "[" && before.endsWith("[[")) setTimeout(() => pageLinkPicker(2), 0);
  if (ch === "@" && /(^|\s)@$/.test(before) && teamPage()) setTimeout(mentionPicker, 0);
}

// link para outra página
const linkHTML = (p) => `<a class="nb-plink" data-page="${p.id}"${p.shared_id ? ` data-sid="${esc(p.shared_id)}"` : ""}>${esc(p.title || "Sem título")}</a>`;
function pageLinkPicker(back) {
  const items = N.pages.filter((p) => p.id !== N.page?.id).sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .map((p) => ({ id: p.id, icon: p.icon || "📄", label: p.title || "Sem título", sub: p.inbox ? "Rascunho" : bookOf(p.book_id)?.name || "" }));
  pickAt(items, { placeholder: "Link para qual página?", empty: "Nenhuma página com esse nome", back, onPick: (x) => {
    const p = N.pages.find((y) => y.id === x.id);
    if (p) run("insertHTML", linkHTML(p) + "&nbsp;");
  } });
}
// destino do link: pelo id da equipe (vale em outro PC) ou pelo número daqui (em página da equipe, só se o nome bate)
function linkTarget(a) {
  const sid = a.dataset.sid, id = Number(a.dataset.page), txt = a.textContent.trim();
  if (sid) return N.pages.find((x) => x.shared_id === sid) || null;
  const p = N.pages.find((x) => x.id === id);
  if (p && (!teamPage() || (p.title || "Sem título") === txt)) return p;
  return null;
}
function openPageLink(a) {
  const p = linkTarget(a);
  if (!p) { toast("Página não encontrada", "Ela pode ter sido removida (Configurações › Removidas) ou não estar neste computador.", { kind: "bad" }); return; }
  openPage(p.id);
}
// página renomeada: o link mostra o nome de agora (só na tela; grava quando a página for editada)
function fixPageLinks() {
  N.ed?.querySelectorAll("a.nb-plink").forEach((a) => {
    const p = linkTarget(a);
    a.classList.toggle("nb-plink-gone", !p);
    if (!a.classList.length) a.className = "nb-plink";
    if (p && p.title && a.textContent !== p.title) a.textContent = p.title;
  });
}
async function copyPageLink(p) {
  N.linkClip = { html: linkHTML(p), text: p.title || "Sem título" };
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([N.linkClip.html], { type: "text/html" }),
      "text/plain": new Blob([N.linkClip.text], { type: "text/plain" }) })]);
  } catch { /* a janela pode negar a área de transferência: colar aqui dentro continua valendo (N.linkClip) */ }
  toast("🔗 Link copiado", "Cole (Ctrl+V) em qualquer página. Ou digite [[ e o nome.", { kind: "good" });
}

// marcas
function tagPicker(anchor) {
  const b = blockOf(caretEl()), cur = b?.dataset.tag;
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" },
    TAGS.map(([k, ic, l]) => h("button", { class: cur === k ? "on" : "", onmousedown: noFocus, onclick: () => { close(); setTag(k); } },
      h("span", { "aria-hidden": "true" }, ic), l)),
    cur ? h("button", { onmousedown: noFocus, onclick: () => { close(); setTag(""); } }, "Tirar a marca") : null,
    h("hr"),
    h("button", { onmousedown: noFocus, onclick: () => { close(); openMarks(); } }, h("span", { "aria-hidden": "true" }, "🏷️"), "Ver todas as marcas")));
}
function setTag(k) {
  restore();
  const b = blockOf(caretEl());
  if (!b) return;
  if (k && b.dataset.tag !== k) b.dataset.tag = k; else delete b.dataset.tag;
  changed();
}
async function openMarks() {
  await flush();
  N.page = null; N.ed = null; N.view = "marks";
  localStorage.removeItem("track.nbpage");
  drawList();
  const chips = h("div", { class: "nb-mk-f" }), body = h("div", { class: "nb-bps" });
  N.main.replaceChildren(h("div", { class: "nb-bookview" },
    h("header", {}, h("div", { class: "nb-empty-ic", "aria-hidden": "true" }, "🏷️"),
      h("div", {}, h("h2", {}, "Marcas"), h("small", { class: "muted" }, "O que você marcou nas páginas, de todos os cadernos. Clique para ir até lá."))),
    chips, body));
  let rows;
  try { rows = await api("GET", "/api/notebook/marks"); } catch { body.replaceChildren(h("div", { class: "nb-none muted" }, "Não consegui ler as marcas.")); return; }
  if (N.view !== "marks") return;
  const draw = (f) => {
    localStorage.setItem("track.nbmarkf", f);
    chips.replaceChildren(...[["", "", "Todas"], ...TAGS].map(([k, ic, l]) => h("button", { class: "nb-chip" + (k === f ? " on" : ""), "aria-pressed": String(k === f), onclick: () => draw(k) },
      ic ? `${ic} ${l}` : l, h("small", { class: "muted" }, ` ${rows.filter((r) => !k || r.tag === k).length}`))));
    const list = rows.filter((r) => !f || r.tag === f);
    body.replaceChildren(...(list.length ? list.map((r) => h("button", { class: "nb-bp nb-mk", style: { "--d": "0" }, onclick: () => goMark(r) },
      h("span", { "aria-hidden": "true" }, tagOf(r.tag)[1]),
      h("span", { class: "nb-mk-t" }, h("b", {}, r.text || "(sem texto)"),
        h("small", { class: "muted" }, `${r.icon || "📄"} ${r.title || "Sem título"}${r.book ? " · " + r.book : ""}`))))
      : [h("div", { class: "nb-none muted" }, rows.length ? "Nada com esta marca." : "Nenhuma marca ainda. Na página, ponha o cursor num parágrafo e clique em 🏷️ na barra.")]));
  };
  const want = localStorage.getItem("track.nbmarkf") || "";
  draw(TAGS.some((t) => t[0] === want) ? want : "");
}
async function goMark(r) {
  await openPage(r.page);
  const el = N.ed?.querySelectorAll("[data-tag]")[r.n];
  if (!el) return;
  for (let i = 0; i < 6 && el.closest(".nb-fold-hide"); i++) {  // está recolhido: abre o título de cima
    let hd = el.closest(".nb-fold-hide");
    while (hd && !hd.dataset.fold) hd = hd.previousElementSibling;
    if (!hd) break;
    delete hd.dataset.fold; applyFolds(); changed();
  }
  el.scrollIntoView({ block: "center" });
  el.animate([{ background: "color-mix(in srgb, var(--accent) 28%, transparent)" }, { background: "transparent" }], { duration: 1600 });
  caretTo(el);
}

// favoritas e recentes (só neste computador, como a página principal)
const favIds = () => { try { return JSON.parse(localStorage.getItem("track.nbfav") || "[]"); } catch { return []; } };
const isFav = (id) => favIds().includes(id);
const favPages = () => favIds().map((id) => N.pages.find((p) => p.id === id)).filter(Boolean);
function toggleFav(id) {
  const ids = favIds();
  localStorage.setItem("track.nbfav", JSON.stringify(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  if (!ids.includes(id)) { N.closed.delete("favs"); saveClosed(); }
  drawList();
}
function pushRecent(id) {
  let ids; try { ids = JSON.parse(localStorage.getItem("track.nbrecent") || "[]"); } catch { ids = []; }
  localStorage.setItem("track.nbrecent", JSON.stringify([id, ...ids.filter((x) => x !== id)].slice(0, 12)));
}
function recentPop(anchor) {
  let ids; try { ids = JSON.parse(localStorage.getItem("track.nbrecent") || "[]"); } catch { ids = []; }
  const pages = ids.map((id) => N.pages.find((p) => p.id === id)).filter(Boolean).slice(0, 10);
  popover(anchor, (close) => h("div", { class: "nb-pop-menu" },
    h("div", { class: "nb-pop-h muted" }, "Abertas por último"),
    pages.length ? pages.map((p) => h("button", { onclick: () => { close(); openPage(p.id); } },
      h("span", { "aria-hidden": "true" }, p.icon || "📄"), h("span", { class: "nb-rc-t" }, p.title || "Sem título"),
      h("small", { class: "muted" }, p.inbox ? "Rascunho" : bookOf(p.book_id)?.name || ""))) : h("div", { class: "muted nb-pick-none" }, "Nenhuma ainda")));
}

// Enter copia os atributos do bloco: a linha vazia que nasceu não leva a marca nem o "recolhido"
function dropCopiedMarks() {
  const cur = blockOf(caretEl()), prev = cur?.previousElementSibling;
  if (!cur) return;
  let n = 0;
  for (const k of ["tag", "fold"]) {
    if (!cur.dataset[k] || prev?.dataset[k] !== cur.dataset[k]) continue;
    const empty = (el) => !el.textContent.trim();
    if (empty(cur) || k === "fold") { delete cur.dataset[k]; n++; } else if (empty(prev)) { delete prev.dataset[k]; n++; }
  }
  if (n) { applyFolds(); changed(); }
}
// recolher o que vem embaixo de um título (setinha à esquerda dele)
function foldHit(e) {
  const hd = e.target.closest?.("h1, h2, h3");
  return hd && hd.parentElement === N.ed && e.clientX < hd.getBoundingClientRect().left ? hd : null;
}
function applyFolds() {
  const ed = N.ed;
  if (!ed) return;
  ed.querySelectorAll(":scope > .nb-fold-hide").forEach((x) => { x.classList.remove("nb-fold-hide"); if (!x.classList.length) x.removeAttribute("class"); });
  const folded = ed.querySelectorAll(":scope > [data-fold]");
  N.foldN = folded.length;
  for (const hd of folded) {
    const lv = Number(hd.tagName[1]);
    for (let n = hd.nextElementSibling; n && !(/^H[1-3]$/.test(n.tagName) && Number(n.tagName[1]) <= lv); n = n.nextElementSibling) n.classList.add("nb-fold-hide");
  }
}
function toggleFold(hd) {
  if (hd.dataset.fold) delete hd.dataset.fold; else hd.dataset.fold = "1";
  applyFolds();
  if (caretEl()?.closest(".nb-fold-hide")) caretTo(hd);
  changed();
}

// @pessoa: só em página da equipe; avisa só quem foi mencionado
const teamPage = () => !N.page?.inbox && (N.page?.own_share || bookOf(N.page?.book_id)?.shared_id);
async function mentionPicker() {
  let r;
  try { r = await api("GET", "/api/team/ranking"); } catch { return; }
  const people = (r.people || []).filter((p) => !p.me && (!N.teamWith || N.teamWith.includes(p.nick)));
  if (!people.length || !N.ed) return;
  pickAt(people.map((p) => ({ id: p.id, icon: "👤", label: p.nick })), { placeholder: "Mencionar quem?", empty: "Ninguém com esse nome", back: 1,
    onPick: (x) => mention(x) });
}
async function mention(x) {
  const line = (blockOf(caretEl())?.textContent || "").replace(/\s+/g, " ").trim();
  run("insertHTML", `<span class="nb-at" data-person="${esc(x.id)}">@${esc(x.label)}</span>&nbsp;`);
  const pid = N.page.id;
  await save();
  try {
    await api("POST", `/api/notebook/${pid}/notify`, { to: [x.id], mention: true, msg: line.slice(0, 200) });
    toast(`📣 ${x.label} vai receber um aviso`, "Em alguns segundos, com o botão para abrir.", { kind: "good" });
  } catch { /* o erro já aparece pelo api() */ }
}

// salvar a página como modelo (sem ligação com tarefas nem menções)
async function saveTemplate(p) {
  await flush();
  const name = await askName("📋 Salvar como modelo", p.title || "", "Nome do modelo (aparece em Nova página)", "Salvar");
  if (name === null) return;
  const doc = new DOMParser().parseFromString(`<body>${clean(await pageHTML(p.id))}</body>`, "text/html");
  doc.querySelectorAll(LINE).forEach(unmark);
  doc.querySelectorAll(".nb-at").forEach((x) => x.replaceWith(x.textContent));
  try { await api("POST", "/api/nb-templates", { name: name || p.title || "Meu modelo", icon: p.icon, content: doc.body.innerHTML }); } catch { return; }
  await loadTpls();
  if (!N.page && !N.view && N.main?.isConnected) drawEmpty();
  toast("📋 Modelo salvo", "Aparece em Nova página, em “Seus modelos”.", { kind: "good" });
}

// lista de removidas (Configurações)
export async function removedPages() { return api("GET", "/api/notebook?removed=true"); }
export { confirmBox };

// abrir um caderno de fora (menu lateral)
export async function openNotebookBook(id) {
  if (N.shell?.isConnected) { await openBook(id); return; }
  N.openNextBook = id;
  S.actions.go("notebook");
}
// abrir uma página de fora (busca Ctrl+K)
export async function openNotebookPage(id) {
  if (N.shell?.isConnected) { await openPage(id); return; }
  N.openNext = id;
  S.actions.go("notebook");
}
