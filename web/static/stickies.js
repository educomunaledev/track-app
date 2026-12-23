// Track · Lembretes (post-its) das Anotações: notas curtas e coloridas, fora das páginas e dos
// cadernos, para o que não pode ser esquecido. Salvam sozinhas; feitos vão para o fim.
import { S, api, h, icon, toast, dateField, fmtFull, todayISO, linkBar } from "./core.js";

export const STICKY_COLORS = [["yellow", "Amarelo"], ["pink", "Rosa"], ["blue", "Azul"], ["green", "Verde"], ["orange", "Laranja"], ["purple", "Lilás"]];
const L = { list: [], root: null, onChange: null, book: 0, filter: "", books: () => [], folders: () => [], icon: null, folderIcon: null, timers: new Map(),
  showDone: localStorage.getItem("track.stdone") === "1", scope: localStorage.getItem("track.stscope") || "all" };

export async function loadStickies() {
  try { L.list = await api("GET", "/api/stickies"); } catch { /* o api() já avisou */ }
  return L.list;
}
/** Quantos abertos (de um caderno, se vier o id). */
export const stickyCount = (book) => L.list.filter((s) => !s.done && (!book || s.book_id === book)).length;

/** Mural de lembretes dentro da área das Anotações. onChange = a contagem mudou (lateral); books = lista dos
 *  cadernos; book = só os deste caderno (parte da tela do caderno aberto). */
export async function renderStickies(root, { onChange, books, folders = () => [], icon: ic, folderIcon, book = 0 }) {
  await flushStickies();
  Object.assign(L, { root, onChange, books, folders, icon: ic, folderIcon, book });
  await loadStickies();
  if (L.root !== root) return;
  if (!book && !L.list.some((s) => keyOf(s) === L.filter || (L.filter.startsWith("f") && inFolder(s, L.filter)))) L.filter = "";
  draw();
  if (!book) watchTeam(root);
  if (!L.list.length && !book) addSticky();
}
const bookOf = (s) => L.books().find((b) => b.id === s.book_id);
const folderOf = (s) => L.folders().find((f) => f.id === s.folder_id);
// cada lembrete mora num caderno OU numa pasta (0.8.3); "0" = solto
const keyOf = (s) => (s.folder_id ? `f${s.folder_id}` : String(s.book_id || 0));
const inFolder = (s, fk) => keyOf(s) === fk || `f${bookOf(s)?.folder_id || ""}` === fk; // pasta = os dela e os dos cadernos dela
// da equipe = o caderno ou a pasta é compartilhado
const isTeam = (s) => !!(bookOf(s)?.shared_id || folderOf(s)?.shared_id);
const forMe = (s) => !!s.person && s.person === S.settings.team_id;
const inScope = (s) => L.scope === "all" || (L.scope === "me" ? forMe(s) : (L.scope === "team") === isTeam(s));
const shown = (s) => (L.book ? s.book_id === L.book
  : inScope(s) && (!L.filter || (L.filter.startsWith("f") ? inFolder(s, L.filter) : keyOf(s) === L.filter)));

// mural geral: Todos | Meus | Da equipe e, embaixo, de qual pasta ou caderno
function bookFilter() {
  const anyTeam = L.list.some(isTeam) || L.books().some((b) => b.shared_id) || L.folders().some((f) => f.shared_id);
  const keys = new Set(L.list.filter(inScope).map(keyOf));
  const folders = L.folders().filter((f) => keys.has(`f${f.id}`) || L.books().some((b) => b.folder_id === f.id && keys.has(String(b.id))));
  const books = L.books().filter((b) => keys.has(String(b.id)));
  const chip = (v, ...label) => h("button", { class: "st-f" + (L.filter === v ? " on" : ""), "aria-pressed": String(L.filter === v),
    onclick: async () => { await flushStickies(); L.filter = v; draw(); } }, ...label);
  const scope = anyTeam ? h("div", { class: "st-scope", role: "group", "aria-label": "De quem" },
    [["all", "Todos"], ["mine", "Meus"], ["team", "👥 Da equipe"], ["me", "👤 Marcados para mim"]].map(([v, t]) => h("button", { class: "st-f" + (L.scope === v ? " on" : ""),
      "aria-pressed": String(L.scope === v), onclick: async () => { await flushStickies(); L.scope = v; localStorage.setItem("track.stscope", v); L.filter = ""; draw(); } }, t))) : null;
  const places = folders.length || books.length ? h("div", { class: "st-filter", role: "group", "aria-label": "Mostrar lembretes de" },
    chip("", "Todos"), keys.has("0") ? chip("0", "Sem caderno") : null,
    folders.map((f) => chip(`f${f.id}`, L.folderIcon(f), f.name, f.shared_id ? " 👥" : "")),
    books.map((b) => chip(String(b.id), L.icon(b, 14), b.name, b.shared_id ? " 👥" : ""))) : null;
  return scope || places ? h("div", { class: "st-filters" }, scope, places) : null;
}
// onde mora: pasta ou caderno; clique troca
function bookChip(s) {
  const b = bookOf(s), f = !b && folderOf(s), name = b?.name || f?.name;
  const team = isTeam(s);
  return h("button", { class: "st-date st-book" + (name ? " has" : ""), title: name ? `${b ? "Caderno" : "Pasta"}: ${name}${team ? " (da equipe)" : ""} · clique para mudar` : "Guardar numa pasta ou caderno",
    "aria-label": name ? `${b ? "Caderno" : "Pasta"}: ${name}` : "Guardar numa pasta ou caderno", onclick: (e) => pop(e.currentTarget, (close) => {
      const set = async (v) => { close(); await flushStickies(); await patch(s.id, v); draw(); changed(); };
      const mark = (x) => (x.shared_id ? h("span", { class: "nb-team-mk", title: "Da equipe" }, "👥") : null);
      return h("div", { class: "nb-pop-menu st-books" },
        L.folders().length ? h("small", { class: "muted" }, "Pasta") : null,
        L.folders().map((x) => h("button", { class: x.id === s.folder_id ? "on" : "", onclick: () => set({ folder_id: x.id }) }, L.folderIcon(x), x.name, mark(x))),
        h("small", { class: "muted" }, "Caderno"),
        L.books().map((x) => h("button", { class: x.id === s.book_id ? "on" : "", onclick: () => set({ book_id: x.id }) }, L.icon(x, 15), x.name, mark(x))),
        name ? h("button", { onclick: () => set({ book_id: null, folder_id: null }) }, "↩ Deixar solto") : null);
    }) }, b ? L.icon(b, 14) : f ? L.folderIcon(f) : "📒", name && !L.book ? h("span", { class: "st-bn" }, name) : null,
  team ? h("span", { class: "nb-team-mk", "aria-hidden": "true" }, "👥") : null);
}
// de quem é: só em lembrete da equipe (os outros só eu vejo). A pessoa recebe um aviso.
function personChip(s) {
  if (!isTeam(s) || !S.teamOn) return null;
  const on = !!s.person, mine = forMe(s);
  return h("button", { class: "st-date st-who" + (on ? " has" : "") + (mine ? " me" : ""), title: on ? `Para ${s.person_nick} · clique para mudar` : "Marcar uma pessoa",
    "aria-label": on ? `Para ${s.person_nick}` : "Marcar uma pessoa", onclick: async (e) => {
      const at = e.currentTarget;
      let people;
      try { people = await api("GET", "/api/team/people"); } catch { return; }
      const set = (id, nick) => async () => { openPop?.(); await flushStickies(); await patch(s.id, { person: id, person_nick: nick }); draw(); };
      pop(at, () => h("div", { class: "nb-pop-menu st-books" }, h("small", { class: "muted" }, "Para quem é"),
        [{ id: S.settings.team_id, nick: S.settings.team_nick, me: true }, ...people].map((p) => h("button", { class: p.id === s.person ? "on" : "", onclick: set(p.id, p.nick) }, "👤 ", p.nick, p.me ? " (você)" : "")),
        on ? h("button", { onclick: set("", "") }, "↩ Tirar a pessoa") : null));
    } }, "👤", on ? h("span", { class: "st-bn" }, mine ? "você" : s.person_nick) : null);
}
// lembrete da equipe que chega com o mural aberto aparece sozinho (não mexe enquanto escreve)
function watchTeam(root) {
  clearInterval(L.poll);
  L.poll = setInterval(async () => {
    if (!root.isConnected || L.root !== root) return clearInterval(L.poll);
    if (document.hidden || L.timers.size || document.activeElement?.closest?.(".st-note") || !(L.books().some((b) => b.shared_id) || L.folders().some((f) => f.shared_id))) return;
    let list;
    try { list = await fetch("/api/stickies").then((r) => r.ok ? r.json() : null); } catch { return; }
    if (!list || JSON.stringify(list) === JSON.stringify(L.list)) return;
    L.list = list; draw(); changed();
  }, 10000);
}

/** Grava o que está sendo digitado (sair da tela, trocar de página). */
export async function flushStickies() {
  const pend = [...L.timers.entries()];
  L.timers.clear();
  await Promise.all(pend.map(([id, t]) => { clearTimeout(t.timer); return patch(id, { text: t.text }); }));
}

async function patch(id, values) {
  const s = L.list.find((x) => x.id === id);
  if (s) Object.assign(s, values);
  try { await api("PATCH", `/api/stickies/${id}`, values); } catch { /* o api() já avisou */ }
}

function changed() { L.onChange?.(stickyCount()); }

function draw() {
  if (!L.root?.isConnected) return;
  const keepFocus = document.activeElement?.closest?.(".st-note")?.dataset.id;
  const open = L.list.filter((s) => !s.done && shown(s)), done = L.list.filter((s) => s.done && shown(s));
  if (L.book && !open.length && !done.length) {  // caderno sem lembrete: só o convite, numa linha
    L.root.replaceChildren(h("button", { class: "btn ghost st-first", onclick: () => addSticky() }, "📌 Novo lembrete neste caderno"));
    return;
  }
  L.root.replaceChildren(h("div", { class: "st-wall" + (L.book ? " in-book" : "") },
    L.book ? h("h3", {}, "📌 Lembretes") : h("header", { class: "st-head" },
      h("div", { class: "st-h-ic", "aria-hidden": "true" }, "📌"),
      h("div", { class: "st-h-t" }, h("h2", {}, "Lembretes"),
        h("small", { class: "muted" }, "Notas rápidas, fora das páginas. Salvam sozinhas · arraste pelo topo para mudar a ordem")),
      h("button", { class: "btn primary", onclick: () => addSticky() }, icon("plus", 14), "Novo lembrete")),
    L.book ? null : bookFilter(),
    h("div", { class: "st-grid", role: "list", "aria-label": "Lembretes" },
      open.map(note),
      h("button", { class: "st-add", title: "Novo lembrete", "aria-label": "Novo lembrete", onclick: () => addSticky() }, icon("plus", 22))),
    done.length ? h("button", { class: "st-done-t", "aria-expanded": String(L.showDone),
      onclick: () => { L.showDone = !L.showDone; localStorage.setItem("track.stdone", L.showDone ? "1" : "0"); draw(); } },
    h("span", { class: "nb-chev" + (L.showDone ? " open" : ""), "aria-hidden": "true" }, "›"), `Feitos (${done.length})`) : null,
    done.length && L.showDone ? h("div", { class: "st-grid st-done", role: "list", "aria-label": "Lembretes feitos" }, done.map(note)) : null));
  if (keepFocus) L.root.querySelector(`.st-note[data-id="${keepFocus}"] textarea`)?.focus({ preventScroll: true });
}

const grow = (ta) => { ta.style.height = "auto"; ta.style.height = `${Math.max(96, ta.scrollHeight)}px`; };

function dateChip(s) {
  const t = todayISO();
  const late = s.date && !s.done && s.date < t, today = s.date === t;
  const label = !s.date ? "" : today ? "hoje" : `até ${fmtFull(s.date).slice(0, 5)}`;
  return h("button", { class: "st-date" + (s.date ? " has" : "") + (late ? " late" : "") + (today && !s.done ? " today" : ""),
    title: s.date ? `Até ${fmtFull(s.date)}${late ? " (passou)" : ""} · clique para mudar` : "Pôr uma data (até quando)",
    "aria-label": s.date ? `Data: ${fmtFull(s.date)}` : "Pôr uma data",
    onclick: (e) => pop(e.currentTarget, (close) => {
      const f = dateField({ value: s.date, label: "Até quando", onChange: async (v) => { close(); await patch(s.id, { date: v }); draw(); } });
      setTimeout(() => f.input.focus(), 20);
      return h("div", { class: "st-pop-date" }, h("small", { class: "muted" }, "Até quando?"), f,
        s.date ? h("button", { class: "btn small ghost", onclick: async () => { close(); await patch(s.id, { date: null }); draw(); } }, "Tirar a data") : null);
    }) }, icon("calendar", 13), label);
}

function note(s) {
  const ta = h("textarea", { class: "st-text", placeholder: "Escreva o lembrete…", "aria-label": "Texto do lembrete", maxlength: "4000", spellcheck: "true" });
  ta.value = s.text;
  const links = linkBar();
  links.fill(s.text);
  ta.addEventListener("input", () => {
    grow(ta);
    links.fill(ta.value);
    const t = L.timers.get(s.id) || {};
    clearTimeout(t.timer);
    t.text = ta.value;
    t.timer = setTimeout(() => { L.timers.delete(s.id); patch(s.id, { text: ta.value }); }, 500);
    L.timers.set(s.id, t);
  });
  ta.addEventListener("blur", () => { const t = L.timers.get(s.id); if (t) { clearTimeout(t.timer); L.timers.delete(s.id); patch(s.id, { text: t.text }); } });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); ta.blur(); }
    if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); addSticky(); }
  });
  const el = h("article", { class: "st-note" + (s.done ? " done" : ""), "data-id": String(s.id), "data-c": s.color, role: "listitem" },
    h("div", { class: "st-top", title: "Arraste para mudar a ordem" },
      h("button", { class: "st-check" + (s.done ? " on" : ""), title: s.done ? "Voltar para os lembretes" : "Feito",
        "aria-label": s.done ? "Desmarcar feito" : "Marcar como feito", "aria-pressed": String(!!s.done),
        onclick: () => toggleDone(s) }, s.done ? icon("check", 13) : null),
      dateChip(s), bookChip(s), personChip(s),
      h("span", { class: "st-sp" }),
      isTeam(s) && s.shared_by && !s.person ? h("small", { class: "st-by muted", title: `Última alteração: ${s.shared_by}` }, s.shared_by) : null,
      h("button", { class: "st-ic", title: "Cor", "aria-label": "Mudar a cor", onclick: (e) => pop(e.currentTarget, (close) =>
        h("div", { class: "st-colors" }, STICKY_COLORS.map(([c, name]) => h("button", { class: "st-sw" + (c === s.color ? " on" : ""), "data-c": c,
          title: name, "aria-label": name, onclick: async () => { close(); localStorage.setItem("track.stcolor", c); await patch(s.id, { color: c }); draw(); } })))) },
      h("span", { class: "st-dot", "aria-hidden": "true" })),
      h("button", { class: "st-ic", title: "Mais (virar tarefa, remover)", "aria-label": "Mais ações do lembrete", onclick: (e) => pop(e.currentTarget, (close) =>
        h("div", { class: "nb-pop-menu" },
          h("button", { onclick: () => { close(); toTask(s); } }, icon("check", 14), "Virar tarefa"),
          h("button", { onclick: () => { close(); toggleDone(s); } }, icon("check", 14), s.done ? "Voltar para os lembretes" : "Marcar como feito"),
          h("button", { class: "danger", onclick: () => { close(); removeSticky(s); } }, icon("trash", 14), "Remover"))) }, icon("dots", 14))),
    ta, links);
  // arrastar só pelo topo (no texto o mouse seleciona)
  const top = el.firstChild;
  top.addEventListener("pointerdown", (e) => { if (!e.target.closest("button")) el.draggable = true; });
  el.addEventListener("dragstart", (e) => { L.drag = s.id; el.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ""); });
  el.addEventListener("dragend", () => { el.draggable = false; L.drag = null; el.classList.remove("drag"); L.root.querySelectorAll(".over-l, .over-r").forEach((x) => x.classList.remove("over-l", "over-r")); });
  el.addEventListener("dragover", (e) => {
    if (!L.drag || L.drag === s.id) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
    el.classList.toggle("over-l", left); el.classList.toggle("over-r", !left);
  });
  el.addEventListener("dragleave", () => el.classList.remove("over-l", "over-r"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    const left = el.classList.contains("over-l");
    el.classList.remove("over-l", "over-r");
    moveSticky(L.drag, s.id, left);
  });
  setTimeout(() => grow(ta), 0);
  return el;
}

async function moveSticky(id, targetId, before) {
  const moving = L.list.find((x) => x.id === id), target = L.list.find((x) => x.id === targetId);
  if (!moving || !target || moving.done !== target.done) return;
  const group = L.list.filter((x) => x.done === target.done && x.id !== id);
  const i = group.indexOf(target) + (before ? 0 : 1);
  const prev = group[i - 1], next = group[i];
  const pos = prev && next ? (prev.position + next.position) / 2 : prev ? prev.position + 1 : next ? next.position - 1 : 0;
  moving.position = pos;
  L.list.sort((a, b) => a.done - b.done || a.position - b.position || a.id - b.id);
  draw();
  await patch(id, { position: pos });
}

export async function addSticky() {
  let s;
  try { s = await api("POST", "/api/stickies", { text: "", color: localStorage.getItem("track.stcolor") || "yellow",
    book_id: L.book || (L.filter.startsWith("f") ? null : Number(L.filter) || null),
    folder_id: !L.book && L.filter.startsWith("f") ? Number(L.filter.slice(1)) : null }); } catch { return; }
  L.list.unshift(s);
  draw(); changed();
  L.root.querySelector(`.st-note[data-id="${s.id}"] textarea`)?.focus();
}

async function toggleDone(s) {
  await flushStickies();
  await patch(s.id, { done: !s.done });
  L.list.sort((a, b) => a.done - b.done || a.position - b.position || a.id - b.id);
  draw(); changed();
}

async function removeSticky(s) {
  await flushStickies();
  try { await api("POST", `/api/stickies/${s.id}/remove`); } catch { return; }
  L.list = L.list.filter((x) => x.id !== s.id);
  draw(); changed();
  toast("Lembrete removido", null, { ms: 6000, actions: [["Desfazer", async () => {
    await api("POST", `/api/stickies/${s.id}/restore`);
    await loadStickies(); draw(); changed();
  }, true]] });
}

async function toTask(s) {
  await flushStickies();
  const lines = (s.text || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) { toast("Escreva o lembrete antes", null, { ms: 2200 }); return; }
  const col = S.columns.find((c) => c.kind === "normal") || S.columns[0];
  let t;
  try {
    t = await api("POST", "/api/tasks", { title: lines[0].slice(0, 200), notes: [lines[0].slice(200), ...lines.slice(1)].filter(Boolean).join("\n"),
      column_id: col.id, position: "top", due_date: s.date || null, agenda: S.agendaFilter === "area" ? "area" : "me" });
  } catch { return; }
  await patch(s.id, { done: true });
  L.list.sort((a, b) => a.done - b.done || a.position - b.position || a.id - b.id);
  draw(); changed();
  await S.actions.refresh(true);
  S.actions.openTask(t.id, { fresh: true });
  toast("Virou tarefa", "O lembrete foi para Feitos.", { ms: 3000, kind: "ok" });
}

// janelinha presa ao botão (cor, data, menu)
let openPop = null;
function pop(anchor, build) {
  openPop?.();
  const box = h("div", { class: "nb-pop", role: "dialog" });
  const close = () => { box.remove(); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); if (openPop === close) openPop = null; };
  box.append(build(close));
  document.body.append(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${r.bottom + 6 + box.offsetHeight > innerHeight ? Math.max(8, r.top - box.offsetHeight - 6) : r.bottom + 6}px`;
  // o calendário do campo de data abre fora da caixa: clique nele não fecha
  const out = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target) && !e.target.closest?.(".picker")) close(); };
  const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); anchor.focus(); } };
  document.addEventListener("pointerdown", out, true);
  document.addEventListener("keydown", esc, true);
  openPop = close;
  box.querySelector("button")?.focus({ preventScroll: true });
}
