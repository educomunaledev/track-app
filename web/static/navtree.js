// Track · árvore do Caderno no menu lateral (Pasta › Caderno › Página › Subpágina), embaixo da aba Caderno.
// Abre/fecha pela setinha ao lado da aba (fica salvo em track.navnb); clicar num caderno ou numa página abre em Anotações (a setinha só recolhe).
import { api, h } from "./core.js";
import { openNotebookPage, openNotebookBook, bookIcon } from "./notebook.js";

const KEY = "track.navnb", CLOSED = "track.navnbclosed";
const T = { open: localStorage.getItem(KEY) === "1", data: null, box: null, btn: null,
  closed: new Set(JSON.parse(localStorage.getItem(CLOSED) || "[]")) };

export function setupNavTree() {
  const nav = document.getElementById("nav");
  const tab = nav.querySelector('button[data-view="notebook"]');
  if (!tab) return;
  T.btn = h("button", { class: "nvt-t", type: "button", "aria-expanded": String(T.open), "aria-controls": "nvt",
    title: "Mostrar cadernos e páginas aqui no menu", "aria-label": "Mostrar cadernos e páginas no menu",
    onclick: (e) => { e.stopPropagation(); toggle(); } }, h("span", { class: "nb-chev" + (T.open ? " open" : ""), "aria-hidden": "true" }, "›"));
  T.box = h("div", { class: "nvt", id: "nvt", role: "tree", "aria-label": "Anotações: pastas, cadernos e páginas", hidden: !T.open });
  place();
  document.addEventListener("track:nb-changed", () => { if (T.open) load(); else T.data = null; });
  document.addEventListener("track:nav-order", place);
  if (T.open) load();
}
// a setinha e a árvore acompanham a aba Caderno quando a ordem das abas muda
function place() {
  const tab = document.querySelector('#nav button[data-view="notebook"]');
  if (!tab) return;
  tab.after(T.btn);
  T.btn.after(T.box);
}
function toggle() {
  T.open = !T.open;
  localStorage.setItem(KEY, T.open ? "1" : "0");
  T.btn.setAttribute("aria-expanded", String(T.open));
  T.btn.firstChild.classList.toggle("open", T.open);
  T.box.hidden = !T.open;
  if (T.open) load();
}
async function load() {
  try {
    const [pages, books, folders] = await Promise.all([api("GET", "/api/notebook"), api("GET", "/api/notebooks"), api("GET", "/api/nb-folders")]);
    T.data = { pages, books, folders };
  } catch { T.data = { pages: [], books: [], folders: [] }; }
  draw();
}
const saveClosed = () => localStorage.setItem(CLOSED, JSON.stringify([...T.closed]));
function node(key, label, ic, depth, kids, onOpen, color) {
  const has = kids.length > 0, open = has && !T.closed.has(key);
  const row = h("div", { class: "nvt-row", style: { "--d": String(depth) } },
    has ? h("button", { class: "nvt-x", "aria-label": open ? "Recolher" : "Abrir", "aria-expanded": String(open),
      onclick: () => { if (open) T.closed.add(key); else T.closed.delete(key); saveClosed(); draw(); } },
    h("span", { class: "nb-chev" + (open ? " open" : ""), "aria-hidden": "true" }, "›")) : h("span", { class: "nvt-x none" }),
    h("button", { class: "nvt-b", role: "treeitem", title: label, onclick: onOpen || (() => { if (open) T.closed.add(key); else T.closed.delete(key); saveClosed(); draw(); }) },
      h("span", { class: "nvt-ic", style: color && typeof ic === "string" ? { "--c": color } : null, "aria-hidden": "true" }, ic), h("span", { class: "nvt-l" }, label)));
  return open ? [row, ...kids.flat()] : [row];
}
function draw() {
  if (!T.box || !T.data) return;
  const { pages, books, folders } = T.data;
  const ids = new Set(pages.map((p) => p.id));
  const par = (p) => (p.parent_id && ids.has(p.parent_id) ? p.parent_id : null);
  const pageNode = (p, d) => node(`p${p.id}`, p.title || "Sem título", p.icon || "📄", d,
    pages.filter((x) => par(x) === p.id).map((x) => pageNode(x, d + 1)), () => openNotebookPage(p.id));
  const bookNode = (b, d) => node(`b${b.id}`, b.name, bookIcon(b, 14), d,
    pages.filter((p) => p.book_id === b.id && !par(p) && !p.inbox).map((p) => pageNode(p, d + 1)),
    () => { if (T.closed.delete(`b${b.id}`)) { saveClosed(); draw(); } openNotebookBook(b.id); }, b.color);
  const out = [];
  const dr = pages.filter((p) => p.inbox);
  if (dr.length) out.push(...node("drafts", "Rascunhos", "📝", 0, dr.map((p) => node(`p${p.id}`, p.title || "Sem título", "📄", 1, [], () => openNotebookPage(p.id))), null));
  const fs = [...folders.filter((f) => f.shared_id), ...folders.filter((f) => !f.shared_id)];
  const loose = books.filter((b) => !folders.some((f) => f.id === b.folder_id));
  fs.forEach((f, i) => {
    if (i && !f.shared_id && fs[i - 1].shared_id) out.push(h("div", { class: "nb-team-sep", role: "separator" }));
    out.push(...node(`f${f.id}`, f.name, "📁", 0, books.filter((b) => b.folder_id === f.id).map((b) => bookNode(b, 1)), null, f.color));
  });
  if (fs.at(-1)?.shared_id && loose.length) out.push(h("div", { class: "nb-team-sep", role: "separator" }));
  loose.forEach((b) => out.push(...bookNode(b, 0)));
  T.box.replaceChildren(...(out.length ? out : [h("div", { class: "nvt-none" }, "Nenhum caderno")]));
}
