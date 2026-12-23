// Track · Calendário (mês e semana) com agendas que ligam e desligam, como em um calendário de
// e-mail: minhas demandas, da área, recorrentes minhas e recorrentes da área.
// Arrastar uma tarefa para um dia define o prazo (ou o dia para fazer).
import { S, api, h, iso, parseISO, addDays, MONTHS, todayISO, toast, icon, seg, fmtFull, modal, splitDrag, confirmBox, celebrate, dateField, timeField } from "./core.js";
import { card } from "./board.js";
import { recurrenceList, editRecurrence } from "./recurring.js";
import { openDemands } from "./demands.js";
import { commentLabel, commentSheet, offerComment } from "./comment.js";

export const LAYERS = [
  ["me", "Minhas demandas", "user"],
  ["area", "Demandas da área", "users"],
  ["rec_me", "Recorrentes minhas", "repeat"],
  ["rec_area", "Recorrentes da área", "repeat"],
];
const C = {
  mode: localStorage.getItem("track.calmode") || "month", anchor: new Date(), dropField: "due_date",
  side: localStorage.getItem("track.calside") || "unsched",
  hol: new Set(JSON.parse(localStorage.getItem("track.calhol") || '["national","world"]')),
  ol: localStorage.getItem("track.calol") !== "0",
  sideHidden: localStorage.getItem("track.calsidehide") === "1",
  sideW: Number(localStorage.getItem("track.calsidew")) || 0, // 0 = padrão (CSS)
  on: new Set(JSON.parse(localStorage.getItem("track.layers") || '["me","area","rec_me","rec_area"]')),
};
/** Abre o Calendário no mês de uma data (usado pelo Caderno depois de enviar o planejamento). */
export function calendarGoTo(day) { if (day) { C.anchor = parseISO(day); C.mode = "month"; } }
export function resetCalendar() { C.anchor = new Date(); }
const DOW_HEAD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"]; // semana começa no domingo
// feriados: "national" liga feriados e pontos facultativos; "world" as datas comemorativas
const HOL_LAYERS = [["national", "Feriados nacionais", "🏖️"], ["world", "Datas comemorativas", "🌎"]];
const HOL_KIND = { national: "feriado nacional", off: "folga (não é dia útil)", optional: "ponto facultativo", world: "data comemorativa" };
const holLayer = (k) => (k === "world" ? "world" : "national");

const layerOf = (x) => `${x.recurrence_id ? "rec_" : ""}${x.agenda === "area" ? "area" : "me"}`;
function weekStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - x.getDay()); return x; }

// dia, semana, 2 semanas (a partir do domingo da semana escolhida) ou mês
const SPAN = { day: 1, week: 7, weeks2: 14 };
const isSpan = () => C.mode in SPAN;
function range() {
  if (C.mode === "day") { const d = new Date(C.anchor); d.setHours(0, 0, 0, 0); return [d, d]; }
  if (isSpan()) {
    const s = weekStart(C.anchor);
    return [s, addDays(s, SPAN[C.mode] - 1)];
  }
  const first = new Date(C.anchor.getFullYear(), C.anchor.getMonth(), 1);
  const last = new Date(C.anchor.getFullYear(), C.anchor.getMonth() + 1, 0);
  return [weekStart(first), addDays(weekStart(last), 6)];
}

export async function renderCalendar(root) {
  const [s, e] = range();
  const ym = `${C.anchor.getFullYear()}-${String(C.anchor.getMonth() + 1).padStart(2, "0")}`;
  const data = await api("GET", `/api/calendar?start=${iso(s)}&end=${iso(e)}&month=${ym}`);
  const holByDay = {};
  for (const x of data.holidays || []) {
    if (C.hol.has(holLayer(x.kind))) (holByDay[x.date] = holByDay[x.date] || []).push(x);
  }
  const counts = Object.fromEntries(LAYERS.map(([k]) => [k, 0]));
  const byDay = {};
  const push = (day, item) => { (byDay[day] = byDay[day] || []).push(item); };
  const pass = (t) => !S.search || t.title.toLowerCase().includes(S.search.toLowerCase());
  for (const t of data.tasks) {
    const L = layerOf(t);
    counts[L]++;
    if (!C.on.has(L) || !pass(t)) continue;
    if (t.due_date) push(t.due_date, { t, field: "due_date", L });
    if (t.plan_date && t.plan_date !== t.due_date) push(t.plan_date, { t, field: "plan_date", L });
    if (!t.due_date && !t.plan_date && t.completed_at) push(t.completed_at.slice(0, 10), { t, field: null, L });
  }
  const ol = data.outlook || null; // null = leitura do Outlook desligada
  // leitura do Outlook em andamento: redesenha quando ela terminar (uma vez)
  if (ol && data.outlook_status?.busy && !C.olWait) {
    C.olWait = true;
    const again = () => { if (C.resizing) return setTimeout(again, 500); C.olWait = false; if (root.isConnected && S.view === "calendar") redraw(); };
    setTimeout(again, 4000);
  }
  if (ol && C.ol) for (const m of ol) if (pass(m)) push(m.date, { m, L: "outlook" });
  // eventos (compromisso, aniversário…): ficam na agenda escolhida; "world" = Datas comemorativas
  for (const ev of data.events || []) {
    const L = ev.agenda === "world" ? "hol-world" : ev.agenda;
    if (L !== "hol-world") counts[L] = (counts[L] || 0) + 1;
    const on = L === "hol-world" ? C.hol.has("world") : C.on.has(L);
    if (on && pass(ev)) push(ev.day, { e: ev, L });
  }
  for (const p of data.projected) {
    const L = `rec_${p.agenda === "area" ? "area" : "me"}`;
    counts[L]++;
    if (C.on.has(L) && pass(p)) push(p.date, { p, L });
  }

  // sugestões da equipe com prazo, ainda sem a sua resposta (tracejadas, como no Quadro, até eu aceitar)
  for (const q of data.requests || []) {
    const L = q.agenda === "area" ? "area" : "me";
    if (C.on.has(L) && pass(q)) push(q.due_date, { q, L });
  }

  const redraw = () => renderCalendar(root);
  const title = C.mode === "day" ? s.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : isSpan() ? `${s.getDate()} ${MONTHS[s.getMonth()].slice(0, 3)} – ${e.getDate()} ${MONTHS[e.getMonth()].slice(0, 3)} ${e.getFullYear()}`
    : `${MONTHS[C.anchor.getMonth()]} ${C.anchor.getFullYear()}`;
  const move = (n) => {
    if (isSpan()) C.anchor = addDays(C.anchor, SPAN[C.mode] * n);
    else C.anchor = new Date(C.anchor.getFullYear(), C.anchor.getMonth() + n, 1);
    redraw();
  };
  const toggleSide = () => {
    C.sideHidden = !C.sideHidden;
    localStorage.setItem("track.calsidehide", C.sideHidden ? "1" : "0");
    redraw();
  };
  const bar = h("div", { class: "cal-bar" },
    h("button", { class: "icon-btn" + (C.sideHidden ? "" : " on"), onclick: toggleSide, "aria-pressed": String(!C.sideHidden),
      title: C.sideHidden ? "Mostrar a lateral (agendas e sem data) · [" : "Ocultar a lateral · [",
      "aria-label": C.sideHidden ? "Mostrar a lateral" : "Ocultar a lateral" }, icon("panel")),
    h("button", { class: "icon-btn", onclick: () => move(-1), "aria-label": "Anterior", title: "Anterior" }, icon("left")),
    h("button", { class: "btn small", onclick: () => { C.anchor = new Date(); redraw(); } }, "Hoje"),
    h("button", { class: "btn small ghost cal-new-ev", title: "Novo evento, compromisso ou aniversário (não vai para o Quadro)",
      onclick: () => editEvent(null, C.mode === "day" ? iso(s) : isSpan() || C.anchor.getMonth() === new Date().getMonth() ? todayISO() : iso(new Date(C.anchor.getFullYear(), C.anchor.getMonth(), 1))) },
    icon("plus", 13), "Evento"),
    h("button", { class: "icon-btn", onclick: () => move(1), "aria-label": "Próximo", title: "Próximo" }, icon("right")),
    h("h2", { class: C.mode === "day" ? "one-day" : null }, C.mode === "day" ? title[0].toUpperCase() + title.slice(1) : title),
    seg([["day", "Dia"], ["week", "Semana"], ["weeks2", "2 semanas"], ["month", "Mês"]], C.mode, (v) => { C.mode = v; localStorage.setItem("track.calmode", v); redraw(); }, "Visualização"),
    h("div", { class: "legend" },
      h("span", {}, h("i", { class: "lg due" }), "prazo"), h("span", {}, h("i", { class: "lg plan" }), "dia para fazer"),
      h("span", {}, h("i", { class: "lg proj" }), "recorrente prevista"),
      ol && C.ol ? h("span", {}, h("i", { class: "lg ol" }), "reunião do Outlook") : null));

  const grid = h("div", { class: "cal-grid" + (isSpan() ? " week" : "") + (C.mode === "day" ? " one" : "") + (C.mode === "weeks2" ? " two" : "") });
  (C.mode === "day" ? [DOW_HEAD[s.getDay()]] : DOW_HEAD).forEach((d) => grid.append(h("div", { class: "cal-dow" }, d)));
  const today = todayISO();
  const weeks = Math.round((e - s) / 864e5 + 1) / 7;
  // mês: todas entram e fitDays() esconde as que não cabem no quadradinho (vira "+N mais")
  const max = C.mode === "day" ? Infinity : isSpan() ? 40 : Infinity;
  void weeks;
  for (let d = new Date(s); d <= e; d = addDays(d, 1)) {
    const key = iso(d);
    const mine = dayOrder(key);
    const rank = (x) => { const i = x.t ? mine.indexOf(x.t.id) : -1; return i < 0 ? 1e6 : i; };
    const items = (byDay[key] || []).sort((a, b) => {
      const tm = (x) => (x.m ? (x.m.time || "00") : x.e ? (x.e.time || "00") : x.q ? (x.q.due_time || "99") : (x.t ? x.t.due_time : x.p.due_time) || "99");
      const ta = tm(a), tb = tm(b);
      return ta.localeCompare(tb) || rank(a) - rank(b);  // mesma hora (ou sem hora): a ordem que você arrastou
    });
    const hols = holByDay[key] || [];
    const top = hols.find((x) => x.kind === "national") || hols.find((x) => x.kind === "off") || hols.find((x) => x.kind === "optional") || hols[0];
    const cell = h("div", { class: "day" + (d.getMonth() !== C.anchor.getMonth() && C.mode === "month" ? " other" : "") +
      (key === today ? " now" : "") + (d.getDay() % 6 === 0 ? " weekend" : "") + (top ? ` hol-${top.kind}` : ""), "data-day": key },
      h("div", { class: "head" }, h("span", { class: "num" }, d.getDate()),
        top ? h("span", { class: `hol ${top.kind}`, title: hols.map((x) => `${x.name} (${HOL_KIND[x.kind]})`).join(" · ") },
          hols.length > 1 ? `${top.name} +${hols.length - 1}` : top.name) : null,
        h("button", { class: "icon-btn add", title: `Nova tarefa ou evento em ${fmtFull(key)}`, "aria-label": `Nova tarefa ou evento em ${fmtFull(key)}`,
          onclick: (ev) => { ev.stopPropagation(); addMenu(ev.currentTarget, ev.currentTarget, key); } }, icon("plus", 13))));
    // clicar no vazio do dia = o mesmo do "+". Clique que só fechou um menu ou a lista do dia não conta
    let busy = false;
    cell.addEventListener("pointerdown", () => { busy = !!(evMenuEl || document.querySelector(".day-pop")); }, true);
    cell.addEventListener("click", (ev) => {
      if (busy || ev.target.closest("button, a, input, .ev")) return;
      addMenu({ x: ev.clientX, y: ev.clientY }, cell.querySelector(".add"), key);
    });
    items.slice(0, max).forEach((it) => cell.append(chip(it)));
    if (C.mode === "month" && items.length) {
      const more = h("button", { class: "more", hidden: true, "aria-haspopup": "dialog",
        onclick: (ev) => { ev.stopPropagation(); dayPop(cell, key, items, more); } }, "");
      cell.append(more);
    } else if (items.length > max) {
      cell.append(h("button", { class: "more", onclick: () => { C.mode = "day"; C.anchor = parseISO(key); redraw(); } },
        `+${items.length - max} mais`));
    }
    cell.addEventListener("dragover", (ev) => { if (ev.dataTransfer.types.includes("text/task")) { ev.preventDefault(); cell.classList.add("over"); } });
    cell.addEventListener("dragleave", () => cell.classList.remove("over"));
    cell.addEventListener("drop", async (ev) => {
      ev.preventDefault(); cell.classList.remove("over");
      const id = Number(ev.dataTransfer.getData("text/task"));
      const field = ev.dataTransfer.getData("text/field") || C.dropField;
      if (!id) return;
      // já está neste dia: só muda a ordem dentro do dia (a data não muda)
      if (items.some((it) => it.t?.id === id && it.field === field)) {
        const chips = [...cell.querySelectorAll(".ev[data-id]")].filter((c) => !c.hidden && c.offsetParent);
        const ids = items.filter((it) => it.t).map((it) => it.t.id).filter((x) => x !== id);
        const over = chips.find((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
        const at = over ? ids.indexOf(Number(over.dataset.id)) : ids.length;
        ids.splice(at < 0 ? ids.length : at, 0, id);
        setDayOrder(key, ids);
        redraw();
        return;
      }
      await api("PATCH", `/api/tasks/${id}`, { [field]: key });
      toast(field === "due_date" ? "Prazo marcado" : "Dia para fazer marcado", fmtFull(key), { ms: 2000 });
      await S.actions.refresh(true);
      redraw();
    });
    grid.append(cell);
  }

  // lateral: agendas + sem data / recorrentes
  const layers = h("div", { class: "layers", role: "group", "aria-label": "Agendas" },
    h("div", { class: "sec-l" }, "Agendas"),
    LAYERS.map(([k, label, ic]) => h("label", { class: "layer", "data-layer": k },
      h("input", { type: "checkbox", checked: C.on.has(k), onchange: (ev) => {
        if (ev.target.checked) C.on.add(k); else C.on.delete(k);
        localStorage.setItem("track.layers", JSON.stringify([...C.on]));
        redraw();
      } }),
      h("span", { class: "sw" }), icon(ic, 13), h("span", { class: "ln" }, label), h("span", { class: "n" }, counts[k]))),
    HOL_LAYERS.map(([k, label, em]) => h("label", { class: "layer", "data-layer": `hol-${k}` },
      h("input", { type: "checkbox", checked: C.hol.has(k), onchange: (ev) => {
        if (ev.target.checked) C.hol.add(k); else C.hol.delete(k);
        localStorage.setItem("track.calhol", JSON.stringify([...C.hol]));
        redraw();
      } }),
      h("span", { class: "sw" }), h("span", { class: "em", "aria-hidden": "true" }, em), h("span", { class: "ln" }, label))),
    ol ? h("label", { class: "layer", "data-layer": "outlook", title: olTitle(data.outlook_status) },
      h("input", { type: "checkbox", checked: C.ol, onchange: (ev) => {
        C.ol = ev.target.checked; localStorage.setItem("track.calol", C.ol ? "1" : "0"); redraw();
      } }),
      h("span", { class: "sw" }), h("span", { class: "em", "aria-hidden": "true" }, "📅"), h("span", { class: "ln" }, "Reuniões do Outlook"),
      olBadge(data.outlook_status, ol.length)) : null);

  let sideBody;
  if (C.side === "rec") {
    sideBody = await recurrenceList(redraw);
  } else {
    const un = data.unscheduled.filter((t) => pass(t) && C.on.has(layerOf(t)));
    sideBody = h("div", { class: "unsched-wrap" },
      h("small", { class: "muted" }, "Arraste para um dia. Ao soltar, define:"),
      seg([["due_date", "Prazo"], ["plan_date", "Dia para fazer"]], C.dropField, (v) => { C.dropField = v; }, "Ao soltar define"),
      h("div", { class: "unsched" }, un.length ? un.map((t) => card(t, { size: "s", resizable: false }))
        : h("div", { class: "col-empty" }, "Tudo com data")));
  }
  const side = h("aside", { class: "cal-side" }, layers,
    seg([["unsched", "Sem data"], ["rec", "Recorrentes"]], C.side, (v) => { C.side = v; localStorage.setItem("track.calside", v); redraw(); }, "Lateral"),
    sideBody);

  const main = h("div", { class: "cal-main" }, bar, grid, monthFoot(data.month));
  const cal = C.sideHidden ? h("div", { class: "cal no-side" }, main) : h("div", { class: "cal" }, side, sideSplit(), main);
  if (C.sideW) cal.style.setProperty("--cal-side", `${C.sideW}px`);
  cal.addEventListener("keydown", (e) => {
    if (e.key === "[" && !e.target.closest("input, textarea, [contenteditable]")) { e.preventDefault(); toggleSide(); }
  });
  closeDayPop();
  root.replaceChildren(cal);
  if (C.mode === "month") {
    requestAnimationFrame(() => fitDays(grid));
    C.fitObs?.disconnect();
    C.fitObs = new ResizeObserver(() => fitDays(grid));
    C.fitObs.observe(grid);
  }
}

// mostra no dia só as tarefas que cabem inteiras; o resto vira "+N mais" (abre a lista do dia)
function fitDays(grid) {
  if (!grid.isConnected) return;
  grid.querySelectorAll(".day").forEach((cell) => {
    const more = cell.querySelector(":scope > .more");
    if (!more) return;
    const evs = [...cell.querySelectorAll(":scope > .ev")];
    evs.forEach((x) => { x.hidden = false; });
    more.hidden = true;
    const over = () => cell.scrollHeight > cell.clientHeight + 1;
    if (!over()) return;
    more.hidden = false;
    let shown = evs.length;
    do {
      evs[--shown].hidden = true;
      more.textContent = `+${evs.length - shown} mais`;
      more.title = `Ver as ${evs.length} do dia`;
    } while (shown > 0 && over());
  });
}

// lista do dia por cima do quadradinho, com os títulos inteiros
function closeDayPop() {
  const pop = document.querySelector(".day-pop");
  if (!pop) return;
  pop._off?.();
  pop.remove();
}
function dayPop(cell, key, items, opener) {
  closeDayPop();
  const close = (back) => { closeDayPop(); if (back && opener.isConnected) opener.focus(); };
  const pop = h("div", { class: "day-pop", role: "dialog", "aria-label": `Tarefas de ${fmtFull(key)}` },
    h("div", { class: "day-pop-h" }, h("b", {}, fmtFull(key)), h("span", { class: "muted" }, `${items.length}`),
      h("button", { class: "icon-btn", "aria-label": "Fechar", title: "Fechar (Esc)", onclick: () => close(true) }, icon("x", 13))),
    h("div", { class: "day-pop-list" }, items.map(chip)));
  // abrir uma tarefa ou começar a arrastar fecha a lista (a ficha/o dia de destino ficam livres)
  pop.addEventListener("click", (e) => { if (e.target.closest(".ev:not(.proj)")) setTimeout(() => close(false), 0); });
  pop.addEventListener("dragstart", () => setTimeout(() => close(false), 0));
  const r = cell.getBoundingClientRect();
  const w = Math.min(Math.max(r.width + 48, 280), innerWidth - 16);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left - 24, innerWidth - w - 8))}px`;
  const top = Math.max(8, Math.min(r.top - 6, innerHeight - 240));
  pop.style.top = `${top}px`;
  pop.style.maxHeight = `${innerHeight - top - 12}px`;
  // dentro do Calendário: trocar de aba (teclas 1-3) leva a lista junto
  (cell.closest(".cal") || document.body).append(pop);
  const gone = () => { if (pop.isConnected) return false; pop._off(); return true; };
  const onKey = (e) => { if (gone()) return; if (e.key === "Escape") { e.stopPropagation(); close(true); } };
  const onDown = (e) => { if (!gone() && !pop.contains(e.target)) close(false); };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onDown, true);
  addEventListener("resize", closeDayPop);
  pop._off = () => {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onDown, true);
    removeEventListener("resize", closeDayPop);
  };
  pop.querySelector(".ev")?.focus();
}

// divisória entre a lateral e o calendário: arrastar muda a largura; dois cliques volta ao padrão
const SIDE_MIN = 180, SIDE_MAX = 480, SIDE_DEF = 250;
function sideSplit() {
  const cur = () => C.sideW || SIDE_DEF;
  const apply = (w, save) => {
    C.sideW = Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, w)));
    sp.closest(".cal")?.style.setProperty("--cal-side", `${C.sideW}px`);
    sp.setAttribute("aria-valuenow", String(C.sideW));
    if (save) localStorage.setItem("track.calsidew", String(C.sideW));
  };
  const sp = h("div", { class: "cal-split", role: "separator", "aria-orientation": "vertical", tabindex: "0",
    "aria-label": "Largura da lateral (setas mudam; dois cliques volta ao padrão)", title: "Arraste para mudar a largura · dois cliques volta ao padrão",
    "aria-valuemin": String(SIDE_MIN), "aria-valuemax": String(SIDE_MAX), "aria-valuenow": String(cur()),
    ondblclick: () => { C.sideW = 0; localStorage.removeItem("track.calsidew"); sp.closest(".cal")?.style.removeProperty("--cal-side"); sp.setAttribute("aria-valuenow", String(SIDE_DEF)); },
    onkeydown: (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); apply(cur() + (e.key === "ArrowRight" ? 20 : -20), true); }
    } });
  sp.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const w0 = cur();
    C.resizing = true;
    splitDrag(sp, e, (dx) => apply(w0 + dx, false), () => { C.resizing = false; apply(cur(), true); });
  });
  return sp;
}

// rodapé: dias úteis do mês e a legenda das datas
function monthFoot(m) {
  if (!m) return null;
  const mi = Number(m.month.slice(5)) - 1;
  const list = (m.holidays || []).filter((x) => C.hol.has(holLayer(x.kind)));
  const opt = m.business - m.without_optional;
  return h("div", { class: "cal-foot" },
    h("div", { class: "cf-days" },
      h("b", {}, `Dias úteis em ${MONTHS[mi]}: ${m.business}`),
      m.remaining != null ? h("span", { title: "Dias úteis de hoje até o fim do mês" }, ` · faltam ${m.remaining}`) : null,
      opt ? h("span", { class: "muted" }, ` · ${m.without_optional} se folgar no${opt > 1 ? "s" : ""} ponto${opt > 1 ? "s" : ""} facultativo${opt > 1 ? "s" : ""}`) : null),
    list.length ? h("div", { class: "cf-list" }, list.map((x) => h("span", { class: `cf-it ${x.kind}`, title: HOL_KIND[x.kind] },
      h("i", {}), `${Number(x.date.slice(8))}/${x.date.slice(5, 7)} ${x.name}`))) : null);
}

function olTitle(s) {
  if (!s) return "";
  if (s.status === "ok") return `Lido do Outlook às ${(s.synced_at || "").slice(11, 16)}`;
  return s.message || "Ainda não leu o Outlook";
}
function olBadge(s, n) {
  if (s && s.status !== "ok" && s.status !== "never") {
    return h("button", { type: "button", class: "n ol-warn", title: olTitle(s), "aria-label": `Outlook: ${olTitle(s)}`,
      onclick: (e) => { e.preventDefault(); S.actions.openSettings?.("outlook"); } }, "⚠️");
  }
  return h("span", { class: "n" }, n);
}

// reunião do Outlook: só leitura; clicar mostra os detalhes e deixa criar uma tarefa a partir dela
function meeting(m) {
  const when = m.all_day ? "Dia inteiro" : `${m.time} – ${m.end_time}`;
  const open = () => modal(m.title, [
    h("p", { class: "ol-when" }, `📅 ${fmtFull(m.date)} · ${when}`),
    m.location ? h("p", { class: "muted" }, `📍 ${m.location}`) : null,
    h("p", { class: "muted", style: { fontSize: "12px" } },
      `${m.recurring ? "🔁 Reunião recorrente. " : ""}${m.tentative ? "Marcada como provisória. " : ""}Do Outlook (só leitura): para mudar, use o Outlook.`),
  ], [["Fechar", null, "ghost"],
    ["📝 Criar ata", () => { setTimeout(() => S.actions.newAta(m), 60); }],
    ["Criar tarefa desta reunião", () => { setTimeout(() => S.actions.quickAdd({ title: m.title, due_date: m.date, due_time: m.time || undefined }), 60); }, "primary"]]);
  return h("div", { class: "ev ol" + (m.tentative ? " tent" : ""), "data-layer": "outlook", tabindex: "0", role: "button",
    title: `${m.title} · ${when}${m.location ? " · " + m.location : ""} (Outlook)`,
    onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); } },
  h("span", { class: "tx" }, m.all_day ? null : h("b", {}, m.time), m.all_day ? "" : " ", m.title)); // hora no texto: o título usa a largura toda
}

// ------------------------------------------------------------ eventos (compromisso, aniversário…)
const EV_KINDS = [["appt", "Compromisso", "🗓️"], ["event", "Evento", "🎉"], ["bday", "Aniversário", "🎂"], ["date", "Data especial", "⭐"]];
const EV_EMOJI = Object.fromEntries(EV_KINDS.map(([k, , e]) => [k, e]));
const EV_AGENDAS = [["me", "Minha agenda"], ["area", "Da área"], ["world", "Datas comemorativas"]];
const EV_REPEAT = [["", "Não repete"], ["weekly", "Toda semana"], ["monthly", "Todo mês"], ["yearly", "Todo ano"]];
const EV_REMIND = [["", "Sem lembrete"], ["0", "Na hora"], ["15", "15 min antes"], ["30", "30 min antes"], ["60", "1 hora antes"],
  ["120", "2 horas antes"], ["1440", "1 dia antes"], ["2880", "2 dias antes"], ["10080", "1 semana antes"]];
const evWhen = (e) => (e.time ? `${e.time}${e.end_time ? `–${e.end_time}` : ""}` : "dia todo");
function eventChip(e, L) {
  const open = () => editEvent(e);
  const rep = EV_REPEAT.find(([k]) => k === (e.repeat || ""))?.[1];
  return h("div", { class: `ev evt kind-${e.kind}`, "data-layer": L, tabindex: "0", role: "button",
    title: `${e.title} · ${evWhen(e)}${e.repeat ? ` · ${rep.toLowerCase()}` : ""}${e.remind != null ? " · com lembrete" : ""} (evento)`,
    onclick: open, onkeydown: (ev) => { if (ev.key === "Enter") open(); },
    oncontextmenu: (ev) => { ev.preventDefault(); ev.stopPropagation(); evMenu({ x: ev.clientX, y: ev.clientY }, ev.currentTarget, e.title, [
      { ic: "edit", label: "Editar", fn: open },
      "-",
      { ic: "trash", label: "Excluir o evento", danger: true, fn: () => removeEvent(e) },
    ]); } },
  h("span", { class: "em", "aria-hidden": "true" }, EV_EMOJI[e.kind] || "🎉"),
  h("span", { class: "tx" }, e.time ? h("b", {}, e.time) : null, e.time ? " " : "", e.title),
  e.remind != null ? h("span", { class: "evt-bell", "aria-label": "com lembrete" }, icon("bell", 10)) : null);
}
async function removeEvent(e) {
  const many = !!e.repeat;
  if (!(await confirmBox(`Excluir “${e.title}”?`, many ? "Ele se repete: some de todos os dias." : "Não dá para desfazer.", "Excluir", true))) return false;
  await api("DELETE", `/api/events/${e.id}`);
  toast("Evento excluído", e.title, { ms: 2500 });
  await redrawAll();
  return true;
}
/** Criar (ev = null) ou editar um evento. `day` = data inicial ao criar. */
export function editEvent(ev, day) {
  const v = ev ? { ...ev, date: ev.date } : { title: "", kind: "appt", date: day || todayISO(), time: null, end_time: null,
    agenda: "me", repeat: "", remind: null, notes: "" };
  const name = h("input", { type: "text", maxlength: "200", value: v.title, placeholder: "Ex.: Dentista, Aniversário da Ana, Reunião de pais",
    "aria-label": "Nome do evento", oninput: (x) => { v.title = x.target.value; } });
  const dateIn = dateField({ value: v.date, label: "Data", onChange: (d) => { v.date = d; } });
  const t1 = timeField({ value: v.time, label: "Começa", onChange: (t) => { v.time = t; } });
  const t2 = timeField({ value: v.end_time, label: "Termina", onChange: (t) => { v.end_time = t; } });
  const sel = (opts, cur, set, label) => h("select", { "aria-label": label, onchange: (x) => set(x.target.value) },
    opts.map(([k, l]) => h("option", { value: k, selected: String(cur ?? "") === k }, l)));
  let agendaSeg, repeatSel;
  const drawAgenda = () => seg(EV_AGENDAS, v.agenda, (a) => { v.agenda = a; }, "Agenda");
  const kind = seg(EV_KINDS.map(([k, l, e]) => [k, `${e} ${l}`]), v.kind, (k) => {
    v.kind = k;
    if (!ev && (k === "bday" || k === "date")) {  // aniversário: Datas comemorativas, todo ano
      v.agenda = "world"; v.repeat = "yearly";
      agendaSeg.replaceWith(agendaSeg = drawAgenda()); repeatSel.value = "yearly";
    }
  }, "Tipo");
  agendaSeg = drawAgenda();
  repeatSel = sel(EV_REPEAT, v.repeat, (r) => { v.repeat = r; }, "Repetir");
  const remindSel = sel(EV_REMIND, v.remind, (r) => { v.remind = r === "" ? null : Number(r); }, "Lembrete");
  const notes = h("textarea", { rows: "2", maxlength: "2000", placeholder: "Local, presente, observação…", "aria-label": "Observação",
    oninput: (x) => { v.notes = x.target.value; } }, v.notes || "");
  const f = (label, ...kids) => h("label", { class: "field" }, h("span", {}, label), ...kids);
  const body = h("div", { class: "evt-form" },
    f("Nome", name),
    h("div", { class: "field" }, h("span", {}, "Tipo"), kind),
    h("div", { class: "evt-row" }, f("Data", dateIn), f("Começa", t1), f("Termina", t2)),
    h("small", { class: "muted" }, "Sem horário = dia todo. O lembrete de dia todo conta a partir das 9h."),
    h("div", { class: "field" }, h("span", {}, "Agenda"), agendaSeg),
    h("div", { class: "evt-row" }, f("Repetir", repeatSel), f("Lembrete", remindSel)),
    f("Observação", notes));
  const save = async () => {
    // campos de data/hora gravam ao sair: força antes de salvar
    for (const x of [dateIn, t1, t2]) x.dispatchEvent(new Event("blur"));
    if (!v.title.trim()) { name.focus(); toast("Escreva o nome do evento", null, { ms: 2000 }); return false; }
    if (!v.date) { toast("Escolha a data", null, { ms: 2000 }); return false; }
    const payload = { title: v.title, kind: v.kind, date: v.date, time: v.time || null, end_time: v.time ? v.end_time || null : null,
      agenda: v.agenda, repeat: v.repeat, remind: v.remind, notes: v.notes };
    try {
      if (ev) await api("PATCH", `/api/events/${ev.id}`, payload);
      else await api("POST", "/api/events", payload);
    } catch (e) { toast("Não salvou", e.message, { kind: "bad" }); return false; }
    toast(ev ? "Evento atualizado" : "Evento criado", `${EV_EMOJI[v.kind]} ${v.title} · ${fmtFull(v.date)}`, { ms: 2200, kind: "ok" });
    if (!C.on.has(v.agenda) && v.agenda !== "world") { C.on.add(v.agenda); localStorage.setItem("track.layers", JSON.stringify([...C.on])); }
    if (v.agenda === "world" && !C.hol.has("world")) { C.hol.add("world"); localStorage.setItem("track.calhol", JSON.stringify([...C.hol])); }
    await redrawAll();
  };
  modal(ev ? "Editar evento" : "Novo evento", body, [
    ev ? ["Excluir", () => removeEvent(ev), "ghost danger"] : null,
    ["Cancelar", null, "ghost"],
    [ev ? "Salvar" : "Criar evento", save, "primary"],
  ].filter(Boolean));
  setTimeout(() => name.focus(), 40);
}

// ------------------------------------------------------------ menu do item (clique no tracejado, botão direito na tarefa)
let evMenuEl = null;
function closeEvMenu(back) {
  if (!evMenuEl) return;
  const { el, opener, off } = evMenuEl;
  evMenuEl = null; off(); el.remove();
  if (back && opener?.isConnected) opener.focus();
}
const addMenu = (at, opener, key) => evMenu(at, opener, fmtFull(key), [
  { ic: "check", label: "Tarefa (vai para o Quadro)", fn: () => S.actions.quickAdd({ due_date: key }) },
  { ic: "calendar", label: "Evento, compromisso ou aniversário", fn: () => editEvent(null, key) },
]);
function evMenu(anchor, opener, head, items) {
  closeEvMenu();
  const el = h("div", { class: "menu ev-menu", role: "menu" },
    head ? h("div", { class: "ev-menu-h" }, head) : null,
    items.filter(Boolean).map((it) => it === "-" ? h("hr") : h("button", { type: "button", role: "menuitem", class: it.danger ? "danger" : null,
      onclick: async (e) => { e.stopPropagation(); closeEvMenu(); try { await it.fn(); } catch (err) { toast("Não deu certo", err.message, { kind: "bad" }); } } },
    icon(it.ic, 14), it.label)));
  document.body.append(el);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const m = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.width - 8))}px`;
  el.style.top = `${r.bottom + 4 + m.height > innerHeight - 8 ? Math.max(8, r.top - m.height - 4) : r.bottom + 4}px`;
  const btns = () => [...el.querySelectorAll("button")];
  const onKey = (e) => {
    const b = btns(), i = b.indexOf(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeEvMenu(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
  };
  const onDown = (e) => { if (!el.contains(e.target)) closeEvMenu(); };
  el.addEventListener("keydown", onKey);
  setTimeout(() => document.addEventListener("pointerdown", onDown, true));
  addEventListener("resize", () => closeEvMenu(), { once: true });
  evMenuEl = { el, opener, off: () => document.removeEventListener("pointerdown", onDown, true) };
  btns()[0]?.focus();
}
export function calMenuOpen() { return !!evMenuEl; }

const findRec = async (id) => (await api("GET", "/api/recurrences")).find((r) => r.id === id);
const redrawAll = () => S.actions.refresh();

async function stopRepeating(r) {
  const ok = await confirmBox("Parar de repetir", `"${r.title}" não vai mais se repetir. As tarefas que já estão no Quadro continuam lá.`, "Parar de repetir", true);
  if (!ok) return;
  await api("DELETE", `/api/recurrences/${r.id}`);
  toast("🔁 Não repete mais", r.title, { kind: "ok", ms: 3000 });
  await redrawAll();
}

// Item tracejado = repetição que ainda não virou tarefa (não está no Quadro).
async function projMenu(el, p) {
  const r = await findRec(p.recurrence_id);
  if (!r) { toast("Essa repetição não existe mais", null, { ms: 2500 }); return redrawAll(); }
  const lead = r.lead_days ? `${r.lead_days} dia${r.lead_days > 1 ? "s" : ""} antes do dia` : "no dia";
  evMenu(el, el, [h("b", {}, `🔁 ${r.title}`), h("small", {}, `${r.rule_text}. Ainda não está no Quadro: entra ${lead}.`)], [
    { ic: "plus", label: "Criar no Quadro agora", fn: async () => {
      const out = await api("POST", `/api/recurrences/${r.id}/skip`, { date: p.date, create: true });
      toast("Criada no Quadro", `${r.title} · prazo ${fmtFull(p.date)}`, { kind: "ok", ms: 3500,
        actions: out.task ? [["Abrir", () => S.actions.openTask(out.task.id)]] : [] });
      await redrawAll();
    } },
    { ic: "x", label: "Excluir só este dia", fn: async () => {
      await api("POST", `/api/recurrences/${r.id}/skip`, { date: p.date });
      toast("Dia excluído", `${r.title} não aparece em ${fmtFull(p.date)}. Os outros dias continuam.`, { ms: 3500 });
      await redrawAll();
    } },
    { ic: "edit", label: "Editar a repetição", fn: () => editRecurrence(r, null, redrawAll) },
    "-",
    { ic: "trash", label: "Parar de repetir (excluir a repetição)", danger: true, fn: () => stopRepeating(r) },
  ]);
}

// Tarefa de verdade: é a mesma do Quadro (concluir/remover aqui muda lá também).
function taskMenu(anchor, el, t) {
  const done = !!t.completed_at;
  evMenu(anchor, el, null, [
    { ic: "open", label: "Abrir ficha", fn: () => S.actions.openTask(t.id) },
    { ic: "check", label: done ? "Reabrir" : "Concluir", fn: async () => {
      if (done) await api("POST", `/api/tasks/${t.id}/reopen`, {});
      else { celebrate((await api("POST", `/api/tasks/${t.id}/complete`)).reward); offerComment(t); }
      await redrawAll();
    } },
    { ic: "check", label: commentLabel(t), fn: () => commentSheet(t, redrawAll) },
    { ic: "right", label: "Ver no Quadro", fn: () => showOnBoard(t.id) },
    t.recurrence_id ? { ic: "repeat", label: "Editar a repetição", fn: async () => {
      const r = await findRec(t.recurrence_id);
      if (r) editRecurrence(r, null, redrawAll); else toast("Essa tarefa não se repete mais", null, { ms: 2500 });
    } } : null,
    "-",
    { ic: "trash", label: "Remover (sai do Quadro também)", danger: true, fn: async () => {
      await api("POST", `/api/tasks/${t.id}/remove`);
      toast("🗑️ Tarefa removida", `${t.title} · fica em Configurações › Removidas`, { ms: 7000, actions: [["Desfazer", async () => {
        await api("POST", `/api/tasks/${t.id}/restore`); await redrawAll();
      }, true]] });
      await redrawAll();
    } },
  ]);
}

async function showOnBoard(id) {
  await S.actions.go("board");
  setTimeout(() => {
    const c = document.querySelector(`.board .card[data-id="${id}"]`);
    if (!c) { toast("O cartão está escondido por um filtro do Quadro", "Escolha \"Tudo\" e \"Todas\" para ver.", { ms: 4000 }); return; }
    c.scrollIntoView({ block: "center", inline: "nearest" });
    c.focus();
    c.classList.add("flash");
    setTimeout(() => c.classList.remove("flash"), 1600);
  }, 150);
}

// ordem dentro do dia (arrastar no mesmo dia): neste PC, por dia; só vale entre itens da mesma hora (ou sem hora)
function dayOrders() { try { return JSON.parse(localStorage.getItem("track.calorder") || "{}"); } catch { return {}; } }
function dayOrder(day) { return dayOrders()[day] || []; }
function setDayOrder(day, ids) {
  const all = dayOrders();
  all[day] = ids;
  const old = iso(addDays(new Date(), -60));  // não acumula para sempre
  for (const k of Object.keys(all)) if (k < old) delete all[k];
  localStorage.setItem("track.calorder", JSON.stringify(all));
}

function chip(it) {
  if (it.m) return meeting(it.m);
  if (it.e) return eventChip(it.e, it.L);
  if (it.q) {
    const open = (e) => { e.stopPropagation(); openDemands("received"); };
    return h("div", { class: "ev proj", "data-layer": it.L, tabindex: "0", role: "button",
      title: `${it.q.title} (pedido de ${it.q.peer_nick}, esperando a sua resposta) · clique para aceitar ou recusar`, onclick: open,
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(e); } } },
      h("span", { class: "tx" }, `🔔 ${it.q.due_time ? it.q.due_time + " " : ""}${it.q.title}`));
  }
  if (it.p) {
    const open = (e) => { e.stopPropagation(); projMenu(e.currentTarget, it.p); };
    return h("div", { class: "ev proj", "data-layer": it.L, tabindex: "0", role: "button",
      title: `${it.p.title} (repetição, ainda não está no Quadro) · clique para criar agora, excluir este dia ou parar de repetir`,
      onclick: open, oncontextmenu: (e) => { e.preventDefault(); open(e); },
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(e); } } },
      icon("repeat", 11), h("span", { class: "tx" }, `${it.p.due_time ? it.p.due_time + " " : ""}${it.p.title}`));
  }
  const t = it.t;
  const late = !t.completed_at && it.field === "due_date" && t.due_date < todayISO();
  const el = h("div", {
    class: `ev${it.field === "plan_date" ? " plan" : ""}${t.completed_at ? " done" : ""}${late ? " late" : ""}${t.priority === 2 ? " hi" : ""}${S.tickets?.[t.id] ? " tk" : ""}`,
    "data-layer": it.L, "data-id": t.id, draggable: it.field ? "true" : null, tabindex: "0", role: "button",
    title: `${t.title}${it.field === "plan_date" ? " (dia para fazer)" : ""}${late ? " (atrasada)" : ""}`,
    onclick: () => S.actions.openTask(t.id),
    onkeydown: (e) => {
      if (e.key === "Enter") S.actions.openTask(t.id);
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); taskMenu(el, el, t); }
    },
    oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); taskMenu({ x: e.clientX, y: e.clientY }, el, t); },
  }, t.completed_at ? icon("check", 11) : null,
  t.tags?.length ? h("i", { class: "tagdot", style: { background: t.tags[0].color }, title: `#${t.tags[0].name}` }) : null,
  h("span", { class: "tx" }, `${it.field === "due_date" && t.due_time ? t.due_time + " " : ""}${S.tickets?.[t.id] ? t.title.replace(/^#(\d+) · /, "🎫 $1 · ") : t.title}`));
  el.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/task", String(t.id));
    e.dataTransfer.setData("text/field", it.field);
  });
  return el;
}
