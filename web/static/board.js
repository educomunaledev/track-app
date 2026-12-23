// Track · Quadro: adicionar rápido no topo + colunas Hoje, Pendente, Radar, Concluído.
// "Hoje" não é coluna do banco: mostra as tarefas de Pendente com prazo ou plano até hoje.
// Cartões: arrastar muda a ordem ou a coluna; o canto do cartão muda o tamanho (P, M, G);
// botões no cartão (editar, menu, remover) e "+" no topo de cada coluna.
import { S, api, h, $, modal, dueBadge, fmtDate, tagChip, celebrate, toast, dayDiff, icon, todayISO, iso, addDays,
  parseISO, dateField, fmtFull, gameToasts, splitDrag, STATUS, statusDot, sinceTxt, taskPart } from "./core.js";
import { petReact } from "./mascot.js";
import { fmtDur, liveSpent, startTimer, stopTimer } from "./timer.js";
import { templateMenu, saveAsTemplate } from "./templates.js";
import { ticketOf, ticketTitle, openInList } from "./tickets.js";
import { track, undo, trackLocal } from "./undo.js";
import { canShare, sharePill, shareSheet } from "./share.js";
import { askTasks, askCard } from "./demands.js";
import { drawPeek, teamStrip } from "./teamstrip.js";
import { stepsCard } from "./steps.js";
import { commentLabel, commentSheet, offerComment, suggestedBy } from "./comment.js";

const SIZES = ["s", "m", "l"];
const COL_HELP = {
  today: "Pendente e Radar com prazo ou plano até hoje. Arraste para cá para fazer hoje",
  normal: "O que você precisa fazer",
  radar: "Ideias e coisas para o futuro",
  done: "Arraste para cá para concluir",
};
const COL_EMOJI = { today: "☀️", normal: "📌", radar: "📡", done: "✅" };
const TODAY_COL = { id: "today", kind: "today", name: "Hoje", color: "#ff9f43" };
// Ordem dos cartões: "date" (padrão: data mais perto em cima, sem data no fim) ou "manual" (arrastar).
let sortMode = localStorage.getItem("track.sort") === "manual" ? "manual" : "date";
// Ver: Colunas (Hoje/Pendente/Radar/Concluído) ou 🚦 Status (farol, como no Ranking); fica lembrado
let boardView = localStorage.getItem("track.bview") === "status" ? "status" : "cols";
// chamados da lista no Quadro: "all" | "only" | "none" (preferência; só existe com os chamados ligados)
const TK_KEY = "track.tkfilter";
const tkFilter = () => (S.ticketTab && localStorage.getItem(TK_KEY)) || "all";
const setTk = (v) => { if (v === "all") localStorage.removeItem(TK_KEY); else localStorage.setItem(TK_KEY, v); };
const byPos = (a, b) => a.position - b.position || a.id - b.id;
// Data que importa: a mais próxima entre o plano e o prazo (com a hora do prazo, se houver).
function dateKey(t) {
  const d = t.due_date ? t.due_date + " " + (t.due_time || "99:99") : null;
  const p = t.plan_date ? t.plan_date + " 99:99" : null;
  return [d, p].filter(Boolean).sort()[0] || null;
}
// 📌 = o cartão "furou a fila": arrastado no modo por data, fica onde foi solto (pin_date = chave de
// ordem do vizinho de cima + "~", ou a do de baixo + " "). A data de verdade não muda; mudar a data tira o 📌.
const orderKey = (t) => t.pin_date || dateKey(t);
function byDate(a, b) {
  if (a.completed_at || b.completed_at) { // Concluído: o mais recente em cima
    return (b.completed_at || "").localeCompare(a.completed_at || "") || byPos(a, b);
  }
  const ka = orderKey(a), kb = orderKey(b);
  if (ka !== kb) return !ka ? 1 : !kb ? -1 : ka.localeCompare(kb);
  return b.priority - a.priority || byPos(a, b);
}
const normalCol = () => S.columns.find((c) => c.kind === "normal") || S.columns[0];

// Vai para a coluna Hoje: plano até hoje, ou prazo até hoje sem ter sido adiada para depois.
function datesForToday(t) {
  const today = todayISO(), p = t.plan_date, d = t.due_date;
  if (p && p > today) return false;
  return !!((p && p <= today) || (d && d <= today));
}
// Pendente e Radar: quando a data chega (criada no Calendário, recorrência, arrastada), sobe para Hoje.
const TODAY_FROM = ["normal", "radar"];
export function isForToday(t) {
  return !t.completed_at && TODAY_FROM.includes(S.columns.find((c) => c.id === t.column_id)?.kind) && datesForToday(t);
}

// ------------------------------------------------------------ filtros
function inWhen(t) {
  const f = S.whenFilter;
  if (f === "all") return true;
  const today = todayISO();
  const d = t.due_date, p = t.plan_date;
  if (f === "late") return !t.completed_at && d && d < today;
  if (f === "today") return datesForToday(t);
  if (f === "week") {
    const end = iso(addDays(parseISO(today), 7));
    return (d && d <= end) || (p && p <= end);
  }
  return true;
}

export function visible(t) {
  if (S.search) {
    const q = S.search.toLowerCase();
    const hay = [t.title, t.notes, t.waiting_for, ...t.tags.map((g) => g.name)].join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (S.tagFilter && !t.tags.some((g) => g.name === S.tagFilter)) return false;
  if (S.agendaFilter === "me" && t.agenda !== "me") return false;
  if (S.agendaFilter === "area" && t.agenda !== "area" && !t.also_area) return false;  // "minha e da área" aparece nos dois
  if (tkFilter() !== "all" && (tkFilter() === "only") !== !!ticketOf(t)) return false;
  if (!t.completed_at && !inWhen(t)) return false;
  return true;
}

// ------------------------------------------------------------ cartão
// tamanho "auto" (padrão): grande quando tem anotação ou checklist (para ler sem abrir), senão pequeno
// chamado fica enxuto (M): a descrição está na ficha e na página dos chamados
export const cardSize = (t) => (!t.size || t.size === "auto"
  ? ticketOf(t) && !t.checklist?.length ? "m" : ((t.notes || "").trim() || t.checklist?.length ? "l" : "s") : t.size);
export function card(t, opts = {}) {
  const done = !!t.completed_at;
  const size = opts.size || cardSize(t);
  const meta = [];
  const tk = ticketOf(t);  // veio da lista de chamados
  if (tk) meta.push(h(tk.link ? "button" : "span", { class: "pill tk", type: tk.link ? "button" : null, draggable: "false",
    title: `Chamado ${tk.id}${tk.link ? ": abrir no List" : ""}`, "aria-label": `Chamado ${tk.id}${tk.link ? ", abrir no List" : ""}`,
    onclick: tk.link ? (e) => { e.stopPropagation(); openInList(tk.id); } : null }, `🎫 ${S.ticketTab || "Chamado"} - ${tk.id}`));
  const st = statusPill(t, opts.actions);
  if (st) meta.push(st);
  const due = dueBadge(t);
  if (due) meta.push(due);
  const pd = t.plan_date ? dayDiff(t.plan_date) : null;
  if (t.plan_date && t.plan_date !== t.due_date && !done && !(opts.actions && pd === 0)) { // na coluna Hoje já se sabe
    meta.push(h("span", { class: "pill" + (pd === 0 ? " today" : ""), title: `Planejado para ${fmtFull(t.plan_date)}` },
      icon("calendar", 12), `fazer ${fmtDate(t.plan_date).toLowerCase()}`));
  }
  const pin = t.pin_date && !done && sortMode === "date" && opts.actions ? (h("button", { type: "button", class: "pill pin", title: "Você mudou este cartão de lugar. Clique para voltar à ordem da data.",
      "aria-label": "Voltar à ordem da data", draggable: "false",
      onclick: (e) => { e.stopPropagation(); track("voltar à ordem da data", [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { pin_date: null })); } }, "📌")) : null;
  if (t.agenda === "area") meta.push(h("span", { class: "pill area", title: "Demanda da área" }, icon("users", 12), "Área"));
  else if (t.also_area) meta.push(h("span", { class: "pill area", title: "Minha e também da área (aparece para a equipe)" }, icon("users", 12), "Minha + área"));
  if (t.files?.length) meta.push(h("span", { class: "pill", title: t.files.map((f) => f.name).join("\n") }, `📎 ${t.files.length}`));
  if (t.checklist.length) {
    const n = t.checklist.filter((i) => i.done).length;
    meta.push(h("span", { class: "pill", title: `Checklist: ${n} de ${t.checklist.length}` }, icon("check", 12),
      `${n}/${t.checklist.length}${done ? "" : ` · ${Math.round(taskPart(t) * 100)}%`}`));
  }
  // sugerida por alguém da equipe (aceita): fica marcada no cartão
  if (suggestedBy(t)) meta.push(h("span", { class: "pill sugg", title: `Sugerida por ${suggestedBy(t)}` }, "📨", h("span", { class: "sugg-t" }, suggestedBy(t))));
  if (done && t.done_note) meta.push(h("span", { class: "pill", title: `Comentário: ${t.done_note}` }, "💬"));
  const shared = sharePill(t);
  if (shared) meta.push(shared);
  if (t.recurrence_id) meta.push(h("span", { class: "pill", title: "Recorrente" }, icon("repeat", 12)));
  if (t.time_spent >= 60 || t.timer_on) {
    meta.push(h("span", { class: "pill time" + (t.timer_on ? " run" : ""), title: t.timer_on ? "Cronômetro ligado" : "Tempo gasto" },
      icon("clock", 12), fmtDur(liveSpent(t))));
  }
  const rem = t.reminders.filter((r) => !r.sent_at).map((r) => r.remind_at).sort()[0];
  if (rem && !done) {
    const day = fmtDate(rem.slice(0, 10)).toLowerCase(), at = rem.slice(11, 16);
    meta.push(h("span", { class: "pill bell", title: `Lembrete: ${fmtFull(rem.slice(0, 10))} às ${at}` }, icon("bell", 12), h("span", { class: "bell-t" }, day === "hoje" ? at : `${day} ${at}`)));
  }
  if (!rem && t.remind_paused && !done) {
    meta.push(h("span", { class: "pill bell off", title: "Lembrete adiado sem hora: abra a tarefa para marcar quando avisar" }, "🔕", h("span", { class: "bell-t" }, "sem hora")));
  }
  if (size !== "s") t.tags.forEach((g) => meta.push(tagChip(g)));

  const extra = [];
  if (size === "l") {
    // sem as linhas vazias das pontas (um Enter a mais virava um buraco entre o título e o checklist)
    const notes = (t.notes || "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
    if (notes) extra.push(h("div", { class: "notes" }, notes));
    if (t.checklist.length) {
      extra.push(h("div", { class: "mini-list" }, t.checklist.slice(0, 5).map((it, i) =>
        h("label", { class: it.done ? "done" : "", onclick: (e) => e.stopPropagation() },
          h("input", { type: "checkbox", checked: it.done, onchange: async (e) => {
            const items = t.checklist.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x));
            await api("PATCH", `/api/tasks/${t.id}`, { checklist: items });
            await S.actions.refresh();
          } }), it.text)),
        t.checklist.length > 5 ? h("small", { class: "muted" }, `+${t.checklist.length - 5} itens`) : null));
    }
  }

  const el = h("div", {
    class: `card size-${size} prio-${t.priority}${done ? " done" : ""}${tk ? " ticket" : ""}`, draggable: opts.draggable === false ? null : "true",
    "data-id": t.id, tabindex: "0", role: "button", "aria-label": `Abrir ${t.title}`,
    onclick: () => S.actions.openTask(t.id),
    onkeydown: (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter") S.actions.openTask(t.id);
      if (e.key === " ") { e.preventDefault(); toggleDone(t); }
      if (!opts.actions) return;
      if (e.key === "F2") { e.preventDefault(); startEdit(el, t); }
      if (e.key === "Delete") { e.preventDefault(); removeTask(t); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { e.preventDefault(); track("duplicar", [t.id], () => api("POST", `/api/tasks/${t.id}/duplicate`)); }
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); cardMenu(el, t); }
    },
  },
    h("button", { class: "check", title: done ? "Reabrir" : "Concluir", "aria-label": done ? "Reabrir" : "Concluir",
      onclick: (e) => { e.stopPropagation(); toggleDone(t); } }, icon("check", 12)),
    h("div", { class: "body" },
      h("div", { class: "t" }, pin, t.priority === 2 ? h("span", { class: "hi", title: "Prioridade alta" }, icon("flag", 12)) : null, tk ? ticketTitle(t) : t.title),
      meta.length ? h("div", { class: "meta" }, meta) : null,
      extra));
  el.addEventListener("dragstart", (e) => {
    if (el.dataset.resizing) { e.preventDefault(); return; }
    e.dataTransfer.setData("text/task", String(t.id));
    e.dataTransfer.effectAllowed = "move";
    setTimeout(() => el.classList.add("dragging"), 0);
  });
  el.addEventListener("dragend", () => el.classList.remove("dragging"));
  if (opts.resizable !== false) el.append(resizer(el, t));
  if (opts.actions) {
    const btn = (ic, label, fn, cls) => h("button", { type: "button", class: cls || null, title: label, "aria-label": label,
      onclick: (e) => { e.stopPropagation(); fn(e.currentTarget); } }, icon(ic, 13));
    el.append(h("div", { class: "card-acts", draggable: "false", onmousedown: (e) => e.stopPropagation() },
      btn("edit", "Editar título (F2)", () => startEdit(el, t)),
      btn("dots", "Mais ações", (b) => cardMenu(b, t)),
      btn("trash", "Remover (Delete)", () => removeTask(t), "del")));
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); cardMenu({ x: e.clientX, y: e.clientY }, t); });
  }
  return el;
}

// ------------------------------------------------------------ ações direto no cartão
let editing = null; // { id, value }: sobrevive a um redesenho no meio da edição

function startEdit(el, t) {
  const tEl = el.querySelector(".body .t");
  if (!tEl) return;
  const input = h("input", { type: "text", class: "card-edit", maxlength: "300", "aria-label": "Título da tarefa" });
  input.value = editing?.id === t.id ? editing.value : t.title;
  editing = { id: t.id, value: input.value };
  el.draggable = false;
  el.classList.add("editing");
  tEl.replaceWith(input);
  let over = false;
  const finish = async (save) => {
    if (over) return;
    over = true;
    editing = null;
    const v = input.value.trim();
    if (save && v && v !== t.title) await track("editar título", [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { title: v }));
    else await S.actions.refresh();
    $(`.board .card[data-id="${t.id}"]`)?.focus();
  };
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("input", () => { if (editing) editing.value = input.value; });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", () => { if (input.isConnected) finish(true); });
  input.focus();
  input.select();
}

async function removeTask(t) {
  await track("remover", [t.id], () => api("POST", `/api/tasks/${t.id}/remove`));
  toast("🗑️ Tarefa removida", `${t.title} · fica em Configurações › Removidas · Ctrl+Z desfaz`, { ms: 7000, actions: [["Desfazer", undo, true]] });
}

async function moveTo(t, col, index = 0) {
  const res = await api("POST", `/api/tasks/${t.id}/move`, { column_id: col.id, index });
  if (res.reward) { celebrate(res.reward); offerComment(t); }
  else if (t.completed_at && col.kind !== "done") toast("Tarefa reaberta", t.title, { ms: 2500 });
  return res;
}

// Fazer hoje = plano para hoje. Tirar de hoje = sem plano; se o prazo já venceu, fica para amanhã.
async function setToday(t, on, quiet) {
  const today = todayISO();
  if (on) {
    if (S.columns.find((c) => c.id === t.column_id)?.kind !== "normal") await moveTo(t, normalCol());
    if (!datesForToday(t)) await api("PATCH", `/api/tasks/${t.id}`, { plan_date: today });
    if (!quiet) toast("☀️ Para hoje", t.title, { ms: 2200, kind: "ok" });
  } else {
    const late = t.due_date && t.due_date <= today;
    const plan = late ? iso(addDays(parseISO(today), 1)) : null;
    await api("PATCH", `/api/tasks/${t.id}`, { plan_date: plan });
    if (late) toast("Fica para amanhã", `${t.title} · o prazo continua ${fmtDate(t.due_date).toLowerCase()}`, { ms: 3500 });
  }
}

// ------------------------------------------------------------ status (etiqueta de um clique)
function statusPill(t, live) {
  if (t.completed_at) return null;  // concluir encerra o status
  const s = t.status || "todo";
  if (s === "todo" && !live) return null;
  const days = t.status_since ? -dayDiff(t.status_since) : 0;
  const stale = s === "waiting" && days >= (S.settings.waiting_nudge_days || 3);
  const text = s === "waiting" && t.waiting_for ? t.waiting_for : STATUS[s];
  const body = [statusDot(s), h("span", { class: "st-t" }, text), days > 0 ? h("span", { class: "st-d" }, `${days}d`) : null];
  const tip = (s === "waiting" && t.waiting_for ? `Aguardando ${t.waiting_for}` : STATUS[s])
    + (s === "todo" ? "" : `, ${sinceTxt(t.status_since)}`) + (stale ? " · hora de cobrar" : "");
  if (!live) return h("span", { class: `pill st ${s}${stale ? " warn" : ""}`, title: tip }, body);
  return h("button", { type: "button", class: `pill st ${s}${stale ? " warn" : ""}`, title: `${tip}. Clique para mudar o status`,
    "aria-label": `Status: ${tip}. Mudar`, "aria-haspopup": "menu", draggable: "false",
    onmousedown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); statusMenu(e.currentTarget, t); } }, body);
}
const pillOf = (id) => $(`.board .card[data-id="${id}"] .pill.st`) || $(`.board .card[data-id="${id}"]`);

function statusMenu(anchor, t) {
  closeMenu();
  const cur = t.status || "todo";
  menuEl = h("div", { class: "menu st-menu", role: "menu", "aria-label": `Status de ${t.title}` },
    Object.entries(STATUS).map(([s, name]) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(s === cur), class: s === cur ? "on" : null,
      onclick: async (e) => {
        e.stopPropagation(); closeMenu();
        if (s !== cur || (s === "todo" && !t.status_set)) await track(`status: ${name.toLowerCase()}`, [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { status: s }));
        if (s === "waiting") waitWhoMenu(S.tasks.find((x) => x.id === t.id) || t); else pillOf(t.id)?.focus();
      } }, statusDot(s), name, s === cur ? icon("check", 13) : null)));
  placeMenu(anchor, t);
}
// depois de marcar "Aguardando": de quem? (opcional; Esc ou clicar fora deixa sem nome)
function waitWhoMenu(t) {
  const inp = h("input", { type: "text", maxlength: "200", value: t.waiting_for || "", placeholder: "Ex.: retorno da TI", "aria-label": "Aguardando quem ou o quê" });
  const save = async () => {
    const v = inp.value.trim();
    closeMenu();
    if (v !== (t.waiting_for || "")) await track("aguardando quem", [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { waiting_for: v, waiting: true }));
    pillOf(t.id)?.focus();
  };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); save(); } });
  menuEl = h("div", { class: "menu st-who", role: "dialog", "aria-label": "Aguardando quem?" },
    h("b", {}, "Aguardando quem ou o quê?"), inp,
    h("div", { class: "st-who-f" }, h("small", {}, "Opcional"), h("button", { type: "button", class: "btn small primary", onclick: save }, "Salvar")));
  placeMenu(pillOf(t.id) || { x: innerWidth / 2, y: innerHeight / 2 }, t);
  inp.focus(); inp.select();
}

let menuEl = null, menuBack = null;
function closeMenu(refocus) {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  document.removeEventListener("pointerdown", outsideMenu, true);
  if (refocus) menuBack?.focus();
}
function outsideMenu(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
export function menuOpen() { return !!menuEl; }

function cardMenu(anchor, t) {
  closeMenu();
  const cur = S.columns.find((c) => c.id === t.column_id);
  const today = isForToday(t);
  // keep = não muda a tarefa (abrir, editar, cronômetro, modelo); o resto vai para o Ctrl+Z
  const item = (ic, label, fn, cls, keep) => h("button", { type: "button", role: "menuitem", class: cls || null,
    onclick: async (e) => {
      e.stopPropagation(); closeMenu();
      if (keep) await fn(); else await track(label.toLowerCase(), [t.id], fn);
    } }, icon(ic, 14), label);
  const moves = [
    today ? item("left", `Tirar de hoje (volta para ${cur?.name || "Pendente"})`, () => setToday(t, false)) : null,
    ...S.columns.filter((c) => c.id !== t.column_id).map((c) =>
      c.kind === "done" ? item("check", "Concluir", () => moveTo(t, c))
        : item(c.kind === "radar" ? "radar" : "right", `Mover para ${c.name}`, async () => {
          await moveTo(t, c);
          if (TODAY_FROM.includes(c.kind) && datesForToday(t)) await setToday(t, false);
        })),
  ];
  menuEl = h("div", { class: "menu", role: "menu", "aria-label": `Ações de ${t.title}` },
    item("open", "Abrir ficha", () => S.actions.openTask(t.id), null, true),
    !t.completed_at ? item("flag", `Status: ${STATUS[t.status || "todo"]}…`, () => statusMenu(pillOf(t.id), t), null, true) : null,
    item("edit", "Editar título", () => { const el = $(`.board .card[data-id="${t.id}"]`); if (el) startEdit(el, t); }, null, true),
    !today && !t.completed_at ? item("sun", "Fazer hoje", () => setToday(t, true)) : null,
    !t.completed_at ? item("clock", t.timer_on ? "Parar cronômetro" : "Iniciar cronômetro", () => (t.timer_on ? stopTimer() : startTimer(t.id)), null, true) : null,
    h("hr"),
    moves,
    item("check", commentLabel(t), () => commentSheet(t), null, true),
    item("copy", "Duplicar", () => api("POST", `/api/tasks/${t.id}/duplicate`)),
    item("list", "Salvar como modelo", () => saveAsTemplate(t), null, true),
    canShare(t) ? item("users", "Compartilhar com colegas…", () => shareSheet(t), null, true) : null,
    h("hr"),
    h("div", { class: "menu-size", role: "group", "aria-label": "Tamanho do cartão" },
      h("span", {}, icon("resize", 14), "Tamanho"),
      [["auto", "A", "Automático (grande se tiver anotação ou checklist)"], ["s", "P", "Pequeno"], ["m", "M", "Médio"], ["l", "G", "Grande"]].map(([v, l, name]) => {
        const on = (t.size || "auto") === v;
        return h("button", { type: "button", role: "menuitemradio", "aria-checked": String(on), class: on ? "on" : null,
          title: `Cartão ${name.toLowerCase()}`, "aria-label": `Cartão ${name.toLowerCase()}`,
          onclick: async (e) => {
            e.stopPropagation(); closeMenu(true);
            if (on) return;
            await track("tamanho do cartão", [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { size: v }));
          } }, l);
      })),
    h("hr"),
    item("trash", "Remover", () => removeTask(t), "danger", true));
  placeMenu(anchor, t);
}

// põe o menu aberto (menuEl) perto do botão ou do mouse, com setas, Esc e clique fora
function placeMenu(anchor, t) {
  document.body.append(menuEl);
  menuBack = anchor instanceof Element ? anchor : $(`.board .card[data-id="${t.id}"]`);
  const r = anchor instanceof Element ? anchor.getBoundingClientRect()
    : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const m = menuEl.getBoundingClientRect();
  const x = anchor instanceof Element ? (menuEl.matches(".st-menu, .st-who, .tk-menu") ? r.left : r.right - m.width) : r.left;
  menuEl.style.left = `${Math.max(8, Math.min(x, innerWidth - m.width - 8))}px`;
  menuEl.style.top = `${r.bottom + 4 + m.height > innerHeight - 8 ? Math.max(8, r.top - m.height - 4) : r.bottom + 4}px`;
  const btns = () => [...menuEl.querySelectorAll("button")];
  menuEl.addEventListener("keydown", (e) => {
    e.stopPropagation();
    const b = btns(), i = b.indexOf(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeMenu(true); }
    if (e.key === "ArrowDown") { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
  });
  btns()[0].focus();
  setTimeout(() => document.addEventListener("pointerdown", outsideMenu, true));
}

// Canto inferior direito: arrastar para baixo/direita aumenta, para cima/esquerda diminui.
function resizer(el, t) {
  const grip = h("span", { class: "grip-size", title: "Arraste para aumentar ou diminuir o cartão (clique alterna)", "aria-hidden": "true" }, icon("resize", 12));
  grip.addEventListener("click", (e) => e.stopPropagation());
  grip.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); e.preventDefault();
    el.draggable = false;
    el.dataset.resizing = "1";
    grip.setPointerCapture(e.pointerId);
    const start = SIZES.indexOf(cardSize(t));
    let now = start, moved = false;
    const sx = e.clientX, sy = e.clientY;
    const move = (ev) => {
      const d = (ev.clientY - sy) + (ev.clientX - sx) * 0.6;
      if (Math.abs(d) > 4) moved = true;
      const next = Math.max(0, Math.min(2, start + Math.round(d / 45)));
      if (next !== now) { el.classList.replace(`size-${SIZES[now]}`, `size-${SIZES[next]}`); now = next; }
    };
    const up = async () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      el.draggable = true;
      delete el.dataset.resizing;
      if (!moved) now = (start + 1) % 3; // clique: alterna P → M → G
      if (now !== start) await track("tamanho do cartão", [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { size: SIZES[now] }));
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  });
  return grip;
}

export async function toggleDone(t) {
  await track(t.completed_at ? "reabrir" : "concluir", [t.id], async () => {
    if (t.completed_at) {
      await api("POST", `/api/tasks/${t.id}/reopen`, {});
      toast("Tarefa reaberta", t.title, { ms: 2500 });
    } else {
      const res = await api("POST", `/api/tasks/${t.id}/complete`);
      celebrate(res.reward);
      offerComment(t);
    }
  });
}

// ------------------------------------------------------------ adicionar rápido
// prazo padrão = Hoje (pedido do Edu); Radar começa sem prazo. Depois de criar, volta ao padrão.
const Q = Object.assign({ when: "today", agenda: "me", high: false, radar: false },
  JSON.parse(localStorage.getItem("track.quick") || "{}"));
const saveQ = () => localStorage.setItem("track.quick", JSON.stringify({ agenda: Q.agenda }));

function whenDate(w) {
  const today = parseISO(todayISO());
  if (w === "today") return todayISO();
  if (w === "tomorrow") return iso(addDays(today, 1));
  if (w === "friday") return iso(addDays(today, ((5 - today.getDay()) + 7) % 7 || 7));
  return w; // data escolhida (AAAA-MM-DD) ou null
}

function composer() {
  const input = h("input", { type: "text", id: "quick-add", class: "qa-input", autocomplete: "off",
    placeholder: "O que precisa fazer?  Escreva e aperte Enter", "aria-label": "Nova tarefa" });
  const opts = h("div", { class: "qa-opts" });
  const hint = h("div", { class: "qa-hint" });
  const pick = dateField({ label: "Outra data", placeholder: "outra data", onChange: (v) => { Q.when = v; draw(); } });

  function chip(on, label, fn, ic, title) {
    return h("button", { type: "button", class: "opt" + (on ? " on" : ""), "aria-pressed": String(!!on), title: title || null,
      onclick: () => { fn(); draw(); input.focus(); } }, ic ? icon(ic, 13) : null, label);
  }
  function draw() {
    const today = parseISO(todayISO());
    const fri = today.getDay() === 5 ? "Sexta que vem" : "Sexta";
    const custom = Q.when && !["today", "tomorrow", "friday"].includes(Q.when);
    if (!custom) pick.setValue(null);
    opts.replaceChildren(
      h("div", { class: "grp" }, h("span", { class: "lbl" }, "Prazo"),
        chip(!Q.when, "Sem prazo", () => { Q.when = null; }),
        chip(Q.when === "today", "Hoje", () => { Q.when = "today"; }),
        chip(Q.when === "tomorrow", "Amanhã", () => { Q.when = "tomorrow"; }),
        chip(Q.when === "friday", fri, () => { Q.when = "friday"; }),
        h("span", { class: "opt-date" + (custom ? " on" : "") }, pick)),
      h("div", { class: "grp" }, h("span", { class: "lbl" }, "Agenda"),
        chip(Q.agenda === "me", "Minha", () => { Q.agenda = "me"; saveQ(); }, "user"),
        chip(Q.agenda === "area", "Área", () => { Q.agenda = "area"; saveQ(); }, "users"),
        chip(Q.agenda === "both", "As duas", () => { Q.agenda = "both"; saveQ(); }, null, "Minha e também da área (aparece para a equipe)")),
      h("div", { class: "grp" },
        chip(Q.high, "Prioridade alta", () => { Q.high = !Q.high; }, "flag"),
        chip(Q.radar, "Radar", () => { Q.radar = !Q.radar; Q.when = Q.radar ? null : "today"; }, "radar", "Vai para a coluna Radar (ideias e futuro), sem prazo")));
    const d = whenDate(Q.when);
    hint.replaceChildren(
      h("span", {}, "Vai para ", h("b", {}, Q.radar ? "Radar" : d && d <= todayISO() ? "Hoje" : "Pendente"),
        d ? [" · prazo ", h("b", {}, fmtDate(d))] : null,
        " · agenda ", h("b", {}, Q.agenda === "area" ? "da área" : Q.agenda === "both" ? "minha e da área" : "minha"),
        Q.high ? [" · ", h("b", {}, "prioridade alta")] : null),
      h("span", { class: "muted" }, "Atalhos no texto: #etiqueta  !alta  @sexta  @25/12  14h"));
  }
  draw();
  input.addEventListener("keydown", async (e) => {
    if (e.key === "Escape") { input.value = ""; input.blur(); return; }
    if (e.key !== "Enter" || !input.value.trim()) return;
    const text = input.value.trim();
    const col = S.columns.find((c) => c.kind === (Q.radar ? "radar" : "normal")) || S.columns[0];
    const body = { quick: text, column_id: col.id, position: "top", agenda: Q.agenda };
    const d = whenDate(Q.when);
    if (d && !/(^|\s)@\S/.test(text)) body.due_date = d;
    if (Q.high && !/(^|\s)!\S/.test(text)) body.priority = 2;
    input.value = "";
    Q.when = Q.radar ? null : "today"; // a próxima volta para o padrão (Hoje)
    draw();
    const t = await track("criar tarefa", [], () => api("POST", "/api/tasks", body));
    toast("Tarefa criada", t.title, { ms: 2200, kind: "ok", actions: [["Detalhar", () => S.actions.openTask(t.id)]] });
    $("#quick-add")?.focus();
  });
  return h("section", { class: "composer", "aria-label": "Adicionar tarefa" },
    h("div", { class: "qa-row" }, icon("plus", 18), input,
      h("button", { type: "button", class: "btn small ghost qa-tpl", title: "Criar a partir de um modelo (tarefa pronta com checklist)",
        "aria-label": "Modelos de tarefa", onclick: (e) => templateMenu(e.currentTarget) }, "📋 Modelos")), opts,
    h("div", { class: "qa-foot" }, hint, h("button", { type: "button", class: "btn small ghost eod-btn", title: "Ver o que fez hoje e jogar o que ficou para o próximo dia útil",
      onclick: () => endOfDay() }, "🌙 Fechar o dia")));
}

export function focusComposer() {
  const i = $("#quick-add");
  if (i) { i.focus(); i.select(); }
}

// ------------------------------------------------------------ cartão do dia (era a aba Hoje)
const GREET = () => {
  const hr = new Date().getHours();
  return hr < 12 ? "☀️ Bom dia" : hr < 18 ? "🌤️ Boa tarde" : "🌙 Boa noite";
};

// logotipo vivo: o anel amarelo do logotipo enche com o % do dia (o mesmo desenho do ícone do programa)
function liveLogo(pct) {
  const C = 2 * Math.PI * 30, dash = (Math.max(0, Math.min(100, pct)) / 100) * C;
  const svg = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <defs><linearGradient id="dl-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c8cff"/><stop offset="1" stop-color="#a55eea"/></linearGradient></defs>
    <rect width="100" height="100" rx="26" fill="url(#dl-g)"/>
    <circle cx="50" cy="50" r="30" fill="none" stroke="#c4bcff" stroke-width="8"/>
    ${dash > 0 ? `<circle class="dl-arc" cx="50" cy="50" r="30" fill="none" stroke="#fecb57" stroke-width="8" stroke-linecap="round"
      stroke-dasharray="${dash.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ""}
    <path d="M37 51L46 60L64 41" stroke="#fff" stroke-width="9.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  return h("span", { class: "day-logo" + (pct === 100 ? " full" : ""), html: svg });
}
function dayCard() {
  const today = todayISO();
  const open = S.tasks.filter((t) => !t.completed_at && datesForToday(t));
  const late = open.filter((t) => t.due_date && t.due_date < today).length;
  const done = S.tasks.filter((t) => t.completed_at && t.completed_at.slice(0, 10) === today).length;
  const total = open.length + done;
  // o checklist marcado conta como parte da tarefa (2 de 4 itens = meia tarefa); 100% só com tudo concluído
  const part = open.reduce((sum, t) => sum + taskPart(t), 0);
  const pct = total ? Math.min(open.length ? 99 : 100, Math.round(((done + part) / total) * 100)) : 0;
  const mood = !total ? "Dia livre. Que tal puxar algo do Radar?"
    : pct === 100 ? "Tudo feito hoje. Mandou bem! 🎉"
    : late ? `${late} atrasada${late > 1 ? "s" : ""}: vale tirar do caminho primeiro.`
    : pct >= 50 ? "Mais da metade já foi. Continua!" : "Um passo de cada vez: comece pela mais importante.";
  const date = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const active = S.whenFilter === "today";
  return h("button", { type: "button", class: "day-card" + (active ? " on" : "") + (late ? " has-late" : ""),
    title: active ? "Mostrar tudo" : "Mostrar só o que é para hoje", "aria-pressed": String(active),
    onclick: () => { S.whenFilter = active ? "all" : "today"; S.actions.render(); } },
    liveLogo(pct),
    h("span", { class: "dc-txt" },
      h("b", {}, `${GREET()}!`), h("span", { class: "dc-date" }, date),
      h("span", { class: "dc-sum" }, total ? `${done} de ${total} para hoje · ${pct}%` : "Nada marcado para hoje"),
      h("span", { class: "dc-mood" }, mood)));
}

// ------------------------------------------------------------ fechar o dia
// Feitas hoje x o que ficou; joga o que ficou para o próximo dia útil (o prazo não muda).
export async function endOfDay(direct = false) {
  const b = await api("GET", "/api/day-balance");
  const go = async () => {
    const ids = S.tasks.filter((t) => !t.completed_at && isForToday(t)).map((t) => t.id);
    const r = await track("fechar o dia", ids, () => api("POST", "/api/tasks/postpone-today"));
    if (r.moved) toast("🌙 Fica para o próximo dia útil", `${r.moved} tarefa${r.moved === 1 ? "" : "s"} para ${fmtFull(r.to)}. Os prazos não mudaram. Seu mascote foi dormir. 💤`, { kind: "ok", ms: 4500 });
    else toast("🌙 Dia encerrado", "Seu mascote foi dormir. Até amanhã! 💤", { kind: "ok", ms: 3500 });
    localStorage.setItem("track.pet.sleep", todayISO()); // dorme até amanhã
    await S.actions.refresh();
    gameToasts(r.reward, 400);
    petReact("tilt");
  };
  if (direct && b.left.length) return go();
  const list = (arr, empty) => arr.length
    ? h("ul", { class: "eod-list" }, arr.slice(0, 12).map((t) => h("li", {}, t.title,
      t.due_date && t.due_date < todayISO() ? h("span", { class: "pill warn" }, `venceu ${fmtDate(t.due_date).toLowerCase()}`) : null)),
      arr.length > 12 ? h("li", { class: "muted" }, `+${arr.length - 12}`) : null)
    : h("p", { class: "muted" }, empty);
  modal("🌙 Fechar o dia", [
    h("p", {}, b.text || "Nada marcado para hoje."),
    h("div", { class: "eod" },
      h("div", {}, h("b", {}, `✅ Feitas hoje (${b.done.length})`), list(b.done, "Nenhuma ainda.")),
      h("div", {}, h("b", {}, `⏳ Ficaram (${b.left.length})`), list(b.left, "Nada ficou. Bom descanso!"))),
  ], b.left.length
    ? [["Fechar", null, "ghost"], [`Jogar ${b.left.length} para o próximo dia útil`, go, "primary"]]
    : [["Agora não", null, "ghost"], ["Encerrar o dia 💤", go, "primary"]]);
}

// ------------------------------------------------------------ barra de filtros
const tkLabels = () => ({ all: "Tudo", only: `Só ${S.ticketTab}`, none: `Sem ${S.ticketTab}` });
function tkMenu(anchor) {
  closeMenu();
  const cur = tkFilter();
  menuEl = h("div", { class: "menu tk-menu", role: "menu", "aria-label": "Chamados no Quadro" },
    Object.entries(tkLabels()).map(([v, label]) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(v === cur), class: v === cur ? "on" : null,
      onclick: (e) => { e.stopPropagation(); closeMenu(); setTk(v); S.actions.render(); } }, label, v === cur ? icon("check", 13) : null)));
  placeMenu(anchor);
}
function toolbar() {
  const today = todayISO();
  const open = S.tasks.filter((t) => !t.completed_at);
  const late = open.filter((t) => t.due_date && t.due_date < today).length;
  const forToday = open.filter(datesForToday).length;
  const segBtn = (key, val, label, count, cls) => h("button", {
    type: "button", class: (S[key] === val ? "on " : "") + (cls || ""), "aria-pressed": String(S[key] === val),
    onclick: () => { S[key] = val; if (key === "agendaFilter") localStorage.setItem("track.agenda", val); S.actions.render(); },
  }, label, count !== undefined ? h("span", { class: "n" }, count) : null);
  const status = boardView === "status";
  const bar = h("div", { class: "toolbar" },
    h("div", { class: "seg", role: "group", "aria-label": "Ver o Quadro por" },
      ...[["cols", "Colunas", "Hoje, Pendente, Radar e Concluído"], ["status", "🚦 Status", "Farol: as abertas por status. Arraste o cartão para mudar o status"]].map(([v, label, tip]) =>
        h("button", { type: "button", class: boardView === v ? "on" : "", "aria-pressed": String(boardView === v), title: tip,
          onclick: () => { boardView = v; if (v === "status") localStorage.setItem("track.bview", v); else localStorage.removeItem("track.bview"); S.actions.render(); } }, label))),
    h("div", { class: "seg", role: "group", "aria-label": "Quando" },
      segBtn("whenFilter", "all", "Tudo"),
      segBtn("whenFilter", "today", "Para hoje", forToday),
      segBtn("whenFilter", "week", "7 dias"),
      segBtn("whenFilter", "late", "Atrasadas", late, late ? "late" : "")),
    h("div", { class: "seg", role: "group", "aria-label": "Agenda" },
      segBtn("agendaFilter", "all", "Todas"),
      segBtn("agendaFilter", "me", "Minhas"),
      segBtn("agendaFilter", "area", "Da área")),
    status ? null : h("div", { class: "seg", role: "group", "aria-label": "Ordem dos cartões" },
      ...[["date", "Por data", "Mais perto em cima, sem data no fim"], ["manual", "Minha ordem", "A ordem que você arrastar"]].map(([v, label, tip]) =>
        h("button", { type: "button", class: sortMode === v ? "on" : "", "aria-pressed": String(sortMode === v), title: tip,
          onclick: () => { sortMode = v; localStorage.setItem("track.sort", v); S.actions.render(); } },
          v === "date" ? icon("calendar", 12) : icon("grip", 12), label))),
    S.ticketTab ? h("button", { type: "button", class: `btn small tk-f${tkFilter() === "all" ? "" : " on"}`, "aria-haspopup": "menu", title: "Mostrar ou esconder os chamados no Quadro",
      onclick: (e) => tkMenu(e.currentTarget) }, `🎫 ${tkLabels()[tkFilter()]} ▾`) : null,
    customOrder() && !status ? h("button", { type: "button", class: "btn small ghost", title: "Voltar as colunas para Hoje, Pendente, Radar, Concluído",
      onclick: resetColOrder }, "↺ Ordem das colunas") : null);
  const used = S.tags.filter((g) => g.uses > 0);
  if (used.length) {
    bar.append(h("div", { class: "tags-filter" }, used.slice(0, 12).map((g) => h("button", {
      type: "button", class: "chip" + (S.tagFilter === g.name ? " on" : ""), style: { color: g.color, background: g.color + "22" },
      onclick: () => { S.tagFilter = S.tagFilter === g.name ? null : g.name; S.actions.render(); },
    }, `#${g.name}`))));
  }
  if (S.tagFilter || S.whenFilter !== "all" || S.agendaFilter !== "all" || S.search || tkFilter() !== "all") {
    bar.append(h("button", { class: "btn small ghost", onclick: () => {
      S.tagFilter = null; S.whenFilter = "all"; S.agendaFilter = "all"; S.search = ""; setTk("all");
      localStorage.setItem("track.agenda", "all"); $("#search").value = ""; S.actions.render();
    } }, icon("x", 12), "Limpar filtros"));
  }
  return bar;
}

// ------------------------------------------------------------ quadro
// Ordem das colunas: arrastar pelo cabeçalho (ou Alt+Shift+setas). Guardada por id em track.colorder.
const ORDER_KEY = "track.colorder";
function savedOrder() { try { const o = JSON.parse(localStorage.getItem(ORDER_KEY)); return Array.isArray(o) ? o.map(String) : []; } catch { return []; } }
function defaultCols() {
  const cols = [...S.columns];
  const i = cols.findIndex((c) => c.kind === "normal");
  if (i >= 0) cols.splice(i, 0, TODAY_COL);
  return cols;
}
function boardCols() {
  const def = defaultCols(), ord = savedOrder();
  const rank = (c) => { const k = ord.indexOf(String(c.id)); return k < 0 ? 1000 + def.indexOf(c) : k; };
  return [...def].sort((a, b) => rank(a) - rank(b));
}
// move a coluna `id` para a posição `to` (índice na ordem atual); as larguras salvas vão junto
function moveCol(id, to) {
  const cols = boardCols(), from = cols.findIndex((c) => String(c.id) === String(id));
  if (from < 0 || to === from || to < 0 || to >= cols.length) return;
  const w = colWidths(cols.length);
  const [c] = cols.splice(from, 1); cols.splice(to, 0, c);
  const [x] = w.splice(from, 1); w.splice(to, 0, x);
  localStorage.setItem(ORDER_KEY, JSON.stringify(cols.map((k) => String(k.id))));
  localStorage.setItem(COLW_KEY, JSON.stringify(w));
  S.actions.render();
  setTimeout(() => $(`.board .col[data-col="${id}"] .col-head`)?.focus());
}
export function resetColOrder() { localStorage.removeItem(ORDER_KEY); localStorage.removeItem(COLW_KEY); S.actions.render(); }
const customOrder = () => { const o = savedOrder(); return o.length > 0 && o.join() !== defaultCols().map((c) => String(c.id)).join(); };

export function renderBoard(root) {
  closeMenu();
  if (drawPeek(root)) return; // quadro de um colega aberto no lugar do meu
  teamStrip();
  let board;
  if (boardView === "status") board = statusBoard();
  else {
    board = h("div", { class: "board" });
    const cols = boardCols();
    cols.forEach((col, i) => {
      if (i) board.append(splitter(board, i - 1));
      board.append(column(col));
    });
    applyWidths(board, colWidths(cols.length), cols.map(isMin));
  }
  const keepFocus = document.activeElement?.id === "quick-add";
  root.replaceChildren(h("div", { class: "board-page" }, stepsCard(), h("div", { class: "board-top" }, dayCard(), composer()), toolbar(), board));
  if (keepFocus) $("#quick-add")?.focus();
  if (adder.col) $(`.col[data-col="${adder.col}"] .col-add input`)?.focus();
  if (editing) {
    const t = S.tasks.find((x) => x.id === editing.id), el = $(`.board .card[data-id="${editing.id}"]`);
    if (t && el) startEdit(el, t); else editing = null;
  }
}

// ------------------------------------------------------------ largura das colunas (arrastar a divisória)
const COLW_KEY = "track.colw";
const MIN_COL = 180;
function defaultWidths(n) { return n === 4 ? [1.5, 1.5, 1, 1] : n === 3 ? [2.2, 1, 1] : Array(n).fill(1); }
function colWidths(n) {
  try {
    const w = JSON.parse(localStorage.getItem(COLW_KEY));
    if (Array.isArray(w) && w.length === n && w.every((x) => x > 0)) return w;
  } catch { /* valor velho ou inválido */ }
  return defaultWidths(n);
}
// Coluna minimizada vira uma faixa fina; as outras dividem o espaço que sobra.
const MIN_KEY = "track.colmin";
const MINI_W = 46;
const minimized = new Set((() => { try { return JSON.parse(localStorage.getItem(MIN_KEY)) || []; } catch { return []; } })());
const isMin = (col) => minimized.has(String(col.id));
function toggleMin(col) {
  const k = String(col.id);
  const before = localStorage.getItem(MIN_KEY);
  if (minimized.has(k)) minimized.delete(k); else { minimized.add(k); if (adder.col === col.id) adder.col = null; }
  localStorage.setItem(MIN_KEY, JSON.stringify([...minimized]));
  trackLocal(minimized.has(k) ? "minimizar coluna" : "abrir coluna", before, localStorage.getItem(MIN_KEY), restoreLocal(MIN_KEY));
  S.actions.render();
  setTimeout(() => $(`.col[data-col="${col.id}"] ${minimized.has(k) ? ".col-mini-btn" : ".col-min"}`)?.focus());
}
function applyWidths(board, w, mins = []) {
  board.style.gridTemplateColumns = w.map((x, i) => (mins[i] ? `${MINI_W}px` : `minmax(${MIN_COL}px, ${x}fr)`)).join(" 12px ");
}
// w em pixels (ao arrastar): as minimizadas guardam a largura de antes, as outras mantêm a proporção.
function saveWidths(w, mins = []) {
  const old = colWidths(w.length);
  const open = w.map((_, i) => i).filter((i) => !mins[i]);
  const sumOld = open.reduce((n, i) => n + old[i], 0), sumPx = open.reduce((n, i) => n + w[i], 0) || 1;
  const out = w.map((x, i) => (mins[i] ? old[i] : (x * sumOld) / sumPx));
  const m = Math.min(...out);
  const before = localStorage.getItem(COLW_KEY);
  localStorage.setItem(COLW_KEY, JSON.stringify(out.map((x) => Math.round((x / m) * 100) / 100)));
  trackLocal("largura das colunas", before, localStorage.getItem(COLW_KEY), restoreLocal(COLW_KEY));
}
// volta um valor do localStorage (null = apaga) e redesenha o Quadro
const restoreLocal = (key) => (v) => {
  if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, v);
  if (key === MIN_KEY) { minimized.clear(); (JSON.parse(v || "[]") || []).forEach((x) => minimized.add(String(x))); }
  S.actions.render();
};
// largura que a coluna precisa para o cartão mais largo caber sem quebrar o título (mín. MIN_COL, máx. 560)
function fitWidth(col) {
  const cards = [...col.querySelectorAll(".cards > .card")];
  if (!cards.length) return MIN_COL;
  const extra = col.getBoundingClientRect().width - cards[0].getBoundingClientRect().width; // margens da coluna
  const box = h("div", { style: { position: "absolute", left: "-9999px", top: "0", visibility: "hidden" } });
  col.append(box); // mesmo lugar = mesmo CSS
  let max = 0;
  for (const c of cards) {
    const k = c.cloneNode(true);
    k.classList.add("measure");
    box.append(k);
    max = Math.max(max, k.getBoundingClientRect().width);
    k.remove();
  }
  box.remove();
  return Math.min(560, Math.ceil(max + extra + 2));
}
function splitter(board, i) {
  const mins = boardCols().map(isMin);
  if (mins[i] || mins[i + 1]) return h("div", { class: "col-split off", "aria-hidden": "true" });
  const sp = h("div", { class: "col-split", role: "separator", "aria-orientation": "vertical", tabindex: "0",
    "aria-label": "Largura das colunas", title: "Arraste para mudar a largura das colunas · dois cliques ajusta a coluna da esquerda ao tamanho dos cartões" });
  const widths = () => [...board.querySelectorAll(":scope > .col")].map((c) => c.getBoundingClientRect().width);
  const nudge = (i0, d, px) => {
    const a = px[i0] + d, b = px[i0 + 1] - d;
    if (a < MIN_COL || b < MIN_COL) return null;
    const w = [...px]; w[i0] = a; w[i0 + 1] = b;
    return w;
  };
  sp.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const px = widths();
    let cur = null;
    splitDrag(sp, e, (dx) => { const w = nudge(i, dx, px); if (w) { cur = w; applyWidths(board, w, mins); } },
      () => { if (cur) saveWidths(cur, mins); });
  });
  // dois cliques = como no Excel: a coluna da esquerda fica do tamanho do cartão mais largo
  // (título numa linha só); a vizinha da direita cede ou ganha o espaço.
  sp.addEventListener("dblclick", () => {
    const px = widths();
    const want = fitWidth(board.querySelectorAll(":scope > .col")[i]);
    const room = px[i] + px[i + 1] - MIN_COL;
    const target = Math.max(MIN_COL, Math.min(want, room));
    const w = nudge(i, target - px[i], px);
    if (w) { applyWidths(board, w, mins); saveWidths(w, mins); }
  });
  sp.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const w = nudge(i, e.key === "ArrowLeft" ? -40 : 40, widths());
    if (w) { applyWidths(board, w, mins); saveWidths(w, mins); }
  });
  return sp;
}

function daySep(day) {
  const dd = dayDiff(day);
  const label = dd === 0 ? "Hoje" : dd === -1 ? "Ontem"
    : parseISO(day).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
  return h("div", { class: "day-sep", role: "separator" }, h("span", {}, label));
}

// "+" no topo da coluna: campo de adicionar só daquela coluna (fica aberto para várias seguidas).
const adder = { col: null, text: "" };

async function addIn(col, text) {
  const target = col.kind === "today" || col.kind === "done" ? normalCol() : col;
  const body = { quick: text, column_id: target.id, position: "top",
    agenda: S.agendaFilter !== "all" ? S.agendaFilter : Q.agenda };
  if (col.kind === "today" && !/(^|\s)@\S/.test(text)) body.plan_date = todayISO();
  await track("criar tarefa", [], async () => {
    const t = await api("POST", "/api/tasks", body);
    if (col.kind === "done") celebrate((await api("POST", `/api/tasks/${t.id}/complete`)).reward);
    return t;
  });
}

function colAdder(col) {
  const input = h("input", { type: "text", autocomplete: "off", maxlength: "300", "aria-label": `Nova tarefa em ${col.name}`,
    placeholder: col.kind === "done" ? "Já fez algo? Registre aqui" : "Nova tarefa e Enter · Esc fecha" });
  const box = h("div", { class: "col-add", hidden: adder.col !== col.id }, input,
    h("button", { type: "button", class: "btn small primary", onmousedown: (e) => e.preventDefault(),
      onclick: () => submit() }, "Adicionar"));
  if (adder.col === col.id) input.value = adder.text;
  const submit = async () => {
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    adder.text = "";
    input.value = "";
    await addIn(col, text);
  };
  input.addEventListener("input", () => { adder.text = input.value; });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); submit(); }
    if (e.key === "Escape") { e.preventDefault(); hideAdder(box); }
  });
  input.addEventListener("blur", () => { setTimeout(() => {
    if (input.isConnected && !input.value.trim() && adder.col === col.id && !box.contains(document.activeElement)) hideAdder(box, true);
  }, 150); });
  return box;
}
function hideAdder(box, quiet) {
  adder.col = null; adder.text = "";
  box.hidden = true;
  box.querySelector("input").value = "";
  if (!quiet) box.closest(".col")?.querySelector(".col-plus")?.focus();
}
function showAdder(col, box) {
  document.querySelectorAll(".col-add").forEach((b) => { if (b !== box) b.hidden = true; });
  adder.col = col.id;
  box.hidden = false;
  box.querySelector("input").focus();
}

// Concluído: Hoje (padrão) | 7 dias | Tudo (o que ainda não foi arquivado); fica lembrado
const DONE_KEY = "track.donespan";
const doneSpan = () => (["week", "all"].includes(localStorage.getItem(DONE_KEY)) ? localStorage.getItem(DONE_KEY) : "today");
function inDoneSpan(t) {
  const span = doneSpan();
  if (span === "all" || !t.completed_at) return true;
  return t.completed_at.slice(0, 10) >= (span === "week" ? iso(addDays(new Date(), -6)) : todayISO());
}
function doneSwitch() {
  const set = (v) => {
    if (v === "today") localStorage.removeItem(DONE_KEY); else localStorage.setItem(DONE_KEY, v);
    S.actions.render();
    setTimeout(() => $(`.done-sw button[data-v="${v}"]`)?.focus());
  };
  return h("span", { class: "rk-dsw done-sw", role: "group", "aria-label": "Período do Concluído", title: "O que aparece no Concluído" },
    [["today", "Hoje"], ["week", "7 dias"], ["all", "Tudo"]].map(([v, l]) => h("button", { type: "button", "data-v": v,
      class: doneSpan() === v ? "on" : "", "aria-pressed": String(doneSpan() === v), onclick: () => set(v) }, l)));
}

// 🚦 Status: as abertas por status (o Radar só entra quando ganha um status, como no Ranking).
// Arrastar o cartão para outra coluna muda o status (Ctrl+Z desfaz); "Aguardando" pergunta de quem.
function statusBoard() {
  const open = S.tasks.filter((t) => !t.completed_at); // o Radar também entra, recorrente ou não (0.8.18)
  const board = h("div", { class: "board st-board" });
  for (const [s, name] of Object.entries(STATUS)) {
    const all = open.filter((t) => (t.status || "todo") === s);
    // parado há mais tempo em cima; em "A fazer", pela data
    all.sort((a, b) => (s === "todo" ? 0 : String(a.status_since || "9").localeCompare(String(b.status_since || "9"))) || byDate(a, b));
    const shown = all.filter(visible);
    // demanda de colega sem a minha resposta: entra em "A fazer"
    const asks = s === "todo" ? askTasks().filter(visible).sort(byDate) : [];
    const list = h("div", { class: "cards", "data-st": s }, asks.map(askCard), shown.map((t) => card(t, { actions: true })));
    if (!shown.length && !asks.length) list.append(h("div", { class: "col-empty" }, all.length ? "Nada com esses filtros" : s === "todo" ? "Nada a fazer" : "Arraste um cartão para cá"));
    list.addEventListener("dragover", (e) => { if (!e.dataTransfer.types.includes("text/task")) return; e.preventDefault(); list.classList.add("over"); });
    list.addEventListener("dragleave", (e) => { if (!list.contains(e.relatedTarget)) list.classList.remove("over"); });
    list.addEventListener("drop", async (e) => {
      list.classList.remove("over");
      const t = S.tasks.find((x) => String(x.id) === e.dataTransfer.getData("text/task"));
      if (!t) return;
      e.preventDefault();
      if ((t.status || "todo") === s) return;
      await track(`status: ${name.toLowerCase()}`, [t.id], () => api("PATCH", `/api/tasks/${t.id}`, { status: s }));
      if (s === "waiting") waitWhoMenu(S.tasks.find((x) => x.id === t.id) || t);
    });
    board.append(h("section", { class: `col st-col st-${s}`, "aria-label": name },
      h("header", { class: "col-head" }, statusDot(s), h("span", { class: "name" }, name),
        h("span", { class: "count" }, shown.length === all.length ? all.length : `${shown.length}/${all.length}`)),
      list));
  }
  return board;
}

function column(col) {
  const realCol = col.kind === "today" ? normalCol() : col;
  const full = S.tasks.filter((t) => t.column_id === realCol.id).sort(byPos); // ordem do banco (Hoje + Pendente juntos)
  const part = col.kind === "today" ? S.tasks.filter(isForToday).sort(byPos)
    : TODAY_FROM.includes(col.kind) ? full.filter((t) => !isForToday(t)) : full;
  // Concluído: sempre pela hora de conclusão (a mais recente em cima), nos dois modos de ordem
  const all = col.kind === "done" || sortMode === "date" ? [...part].sort(byDate) : part;
  const span = col.kind === "done" ? all.filter(inDoneSpan) : all;
  const shown = span.filter(visible);
  const list = h("div", { class: "cards", "data-col": col.id });
  let lastDay = null;
  // demandas da equipe esperando resposta: em cima, na coluna onde vão ficar ao aceitar
  const asks = askTasks().filter((t) => col.kind === (!t.due_date ? "radar" : datesForToday(t) ? "today" : "normal") && visible(t)).sort(byDate);
  list.append(...asks.map(askCard));
  shown.forEach((t) => {
    if (col.kind === "done" && t.completed_at) { // separador por dia: Hoje, Ontem, seg 07/12…
      const day = t.completed_at.slice(0, 10);
      if (day !== lastDay) { list.append(daySep(day)); lastDay = day; }
    }
    list.append(card(t, { actions: true }));
  });
  if (!shown.length && !asks.length) {
    list.append(h("div", { class: "col-empty" },
      span.length ? "Nada com esses filtros" : col.kind === "done" ? (all.length ? (doneSpan() === "today" ? "Nada concluído hoje" : "Nada concluído nos últimos 7 dias") : "Conclua algo para ganhar XP")
        : col.kind === "today" ? "Nada para hoje. Arraste um cartão para cá ou use o +"
        : col.kind === "radar" ? "Ideias e coisas para depois" : "Nada pendente. Use o + ou a caixa acima."));
  }
  const box = colAdder(col);
  const asked = asks.length ? h("span", { class: "count asked", title: `${asks.length} esperando a sua resposta` }, `+${asks.length}`) : null;
  const el = h("section", { class: `col kind-${col.kind}`, style: { "--c": col.color }, "data-col": col.id, "aria-label": col.name },
    h("header", { class: "col-head", title: `${COL_HELP[col.kind] || ""}
Arraste o título para mudar a ordem das colunas (Alt+Shift+setas)`.trim(),
      draggable: "true", tabindex: "0", "aria-label": `Coluna ${col.name}. Alt+Shift+setas muda a ordem`,
      ondragstart: (e) => {
        if (e.target.closest?.("button")) { e.preventDefault(); return; }
        e.dataTransfer.setData("text/col", String(col.id)); e.dataTransfer.effectAllowed = "move";
        setTimeout(() => el.classList.add("col-dragging"));
      },
      ondragend: () => { el.classList.remove("col-dragging"); document.querySelectorAll(".col-drop-l,.col-drop-r").forEach((x) => x.classList.remove("col-drop-l", "col-drop-r")); },
      onkeydown: (e) => {
        if (!e.altKey || !e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault();
        const i = boardCols().findIndex((c) => String(c.id) === String(col.id));
        moveCol(col.id, i + (e.key === "ArrowLeft" ? -1 : 1));
      } },
      h("span", { class: "em", "aria-hidden": "true" }, COL_EMOJI[col.kind] || "📌"),
      h("span", { class: "name" }, col.name),
      h("span", { class: "count" }, shown.length === span.length ? span.length : `${shown.length}/${span.length}`), asked,
      h("button", { type: "button", class: "col-plus", title: `Adicionar em ${col.name}`, "aria-label": `Adicionar em ${col.name}`,
        onclick: () => (box.hidden ? showAdder(col, box) : hideAdder(box)) }, icon("plus", 15)),
      h("button", { type: "button", class: "col-plus col-min", title: `Minimizar ${col.name} (dá mais espaço às outras)`,
        "aria-label": `Minimizar ${col.name}`, onclick: () => toggleMin(col) }, icon("shrink", 14))),
    col.kind === "done" ? h("div", { class: "done-row" }, doneSwitch()) : null,
    box,
    list);
  const count = shown.length === span.length ? String(span.length) : `${shown.length}/${span.length}`;
  const mini = isMin(col) ? h("section", { class: `col mini kind-${col.kind}`, style: { "--c": col.color }, "data-col": col.id,
    "aria-label": `${col.name} (minimizada)`, draggable: "true",
    ondragstart: (e) => { e.dataTransfer.setData("text/col", String(col.id)); e.dataTransfer.effectAllowed = "move"; } },
    h("button", { type: "button", class: "col-mini-btn", title: `Abrir ${col.name} · ${count} tarefa(s). Dá para soltar cartões aqui.`,
      "aria-label": `Abrir ${col.name}, ${count} tarefas`, onclick: () => toggleMin(col) },
      icon("expand", 14), h("span", { class: "em", "aria-hidden": "true" }, COL_EMOJI[col.kind] || "📌"),
      h("span", { class: "count" }, count), h("span", { class: "vname" }, col.name))) : null;

  // arrastar tarefa: ordem dentro da coluna ou troca de coluna
  let mark = null;
  const clear = () => { mark?.classList.remove("drop-before", "drop-after"); mark = null; list.classList.remove("over"); };
  const target = (x, y) => {
    let best = null, bestD = Infinity;
    for (const c of list.querySelectorAll(".card:not(.dragging):not(.ask)")) {
      const r = c.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = Math.hypot((x - cx) / Math.max(1, r.width), (y - cy) / Math.max(1, r.height));
      if (d < bestD) { bestD = d; best = { c, r }; }
    }
    if (!best) return null;
    const { c, r } = best;
    const sameRow = y >= r.top && y <= r.bottom;
    const before = sameRow ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
    return { c, before };
  };
  list.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("text/task")) return;
    e.preventDefault();
    list.classList.add("over");
    const tg = target(e.clientX, e.clientY);
    mark?.classList.remove("drop-before", "drop-after");
    mark = tg?.c || null;
    mark?.classList.add(tg.before ? "drop-before" : "drop-after");
  });
  list.addEventListener("dragleave", (e) => { if (!list.contains(e.relatedTarget)) clear(); });
  const drop = async (e) => {
    const tid = Number(e.dataTransfer.getData("text/task"));
    if (!tid) return;
    e.preventDefault();
    const tg = mini ? null : target(e.clientX, e.clientY);
    clear();
    mini?.classList.remove("over");
    const task = S.tasks.find((t) => t.id === tid);
    if (!task) return;
    if (col.kind === "done" && all.some((t) => t.id === tid)) return; // ordem do Concluído é pela conclusão
    if (sortMode === "date" && all.some((t) => t.id === tid)) {
      // mesma coluna, ordem por data: fura a fila (📌) no lugar solto, sem mudar a data
      if (!tg) return;
      const rest = all.filter((t) => t.id !== tid);
      const at = rest.findIndex((t) => t.id === Number(tg.c.dataset.id)) + (tg.before ? 0 : 1);
      const up = rest[at - 1], down = rest[at];
      const was = all.findIndex((t) => t.id === tid);
      if (up?.id === all[was - 1]?.id && down?.id === all[was + 1]?.id) return; // soltou no mesmo lugar
      const ku = up && orderKey(up), kd = down && orderKey(down);
      let pin;
      if (ku) pin = ku + "~";                       // logo depois do de cima
      else if (kd) pin = kd.slice(0, 10) + " ";     // em cima de tudo: antes do de baixo
      else if (up && !dateKey(task)) pin = null;    // entre cartões sem data: só a posição
      else pin = "9999-12-31";                      // no fim das datas (antes dos sem data)
      const ordered = full.map((t) => t.id).filter((i) => i !== tid);
      const index = up ? ordered.indexOf(up.id) + 1 : down ? ordered.indexOf(down.id) : ordered.length;
      await track("mudar a ordem", [task.id], async () => {
        await api("PATCH", `/api/tasks/${task.id}`, { pin_date: pin });
        await moveTo(task, realCol, Math.max(0, index));
      });
      return;
    }
    // posição contada na coluna do banco inteira (Hoje e Pendente dividem a mesma)
    const ordered = full.map((t) => t.id).filter((i) => i !== tid);
    let index = col.kind === "today" ? 0 : ordered.length;
    if (tg) index = ordered.indexOf(Number(tg.c.dataset.id)) + (tg.before ? 0 : 1);
    await track("mover cartão", [task.id], async () => {
      await moveTo(task, realCol, Math.max(0, index));
      if (col.kind === "today" && !datesForToday(task)) await setToday(task, true, true);
      else if (TODAY_FROM.includes(col.kind) && datesForToday(task)) await setToday(task, false);
    });
  };
  list.addEventListener("drop", drop);
  // soltar uma coluna (arrastada pelo título) antes ou depois desta
  const sec = mini || el;
  const side = (e) => { const r = sec.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 ? "l" : "r"; };
  sec.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("text/col")) return;
    e.preventDefault();
    const sd = side(e);
    sec.classList.toggle("col-drop-l", sd === "l"); sec.classList.toggle("col-drop-r", sd === "r");
  });
  sec.addEventListener("dragleave", (e) => { if (!sec.contains(e.relatedTarget)) sec.classList.remove("col-drop-l", "col-drop-r"); });
  sec.addEventListener("drop", (e) => {
    const id = e.dataTransfer.getData("text/col");
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    sec.classList.remove("col-drop-l", "col-drop-r");
    const cols = boardCols();
    const from = cols.findIndex((c) => String(c.id) === id);
    let to = cols.findIndex((c) => String(c.id) === String(col.id)) + (side(e) === "r" ? 1 : 0);
    if (from < to) to -= 1;
    moveCol(id, to);
  });
  if (mini) {
    mini.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/task")) { e.preventDefault(); mini.classList.add("over"); } });
    mini.addEventListener("dragleave", (e) => { if (!mini.contains(e.relatedTarget)) mini.classList.remove("over"); });
    mini.addEventListener("drop", drop);
    return mini;
  }
  return el;
}
