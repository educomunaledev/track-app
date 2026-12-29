// Track · início: carrega o estado, troca de abas, atalhos e avisos.
import { S, api, h, $, toast, renderLevel, celebrate, todayISO, pickerOpen, modal, SNOOZE, snoozeText, gameTells } from "./core.js";
import { unreadNotices } from "./notices.js";
import { setLite } from "./mascot.js";
import { renderTickets, resetTickets } from "./tickets.js";
import { renderBoard, focusComposer, endOfDay } from "./board.js";
import { openTask, quickAddDialog, closeTask, isTaskOpen } from "./task.js";
import { renderCalendar, resetCalendar } from "./calendar.js";
import { editRecurrence } from "./recurring.js";
import { renderProgress, openSettings, settingsOpen } from "./pages.js";
import { setupFrame, frameTheme } from "./frame.js";
import { openPetHouse } from "./pethouse.js";
import { openRecap, recapTime } from "./recap.js";
import { renderNotebook, createAta, resetNotebook, toggleNbSide, toggleNbFocus, openNotebookBook, openStickiesView } from "./notebook.js";
import { reviewClean } from "./cleanup.js";
import { setupSide, toggleSide } from "./sidebar.js";
import { renderTimerChip } from "./timer.js";
import { openSearch } from "./search.js";
import { openAbout } from "./about.js";
import { undo, redo } from "./undo.js";
import { setupNavTree } from "./navtree.js";
import { setupTour } from "./tour.js";
import { openWelcome, welcomeOpen } from "./welcome.js";
import { backAtStart, backTime } from "./back.js";
import { watchErrors } from "./errors.js";
import { newsAfterUpdate, newsSeen } from "./news.js";
import { openDemands, updateDemands } from "./demands.js";
import { closePeek, openPeek, peeking } from "./teamstrip.js";
import { isDown, lost } from "./offline.js";
import { renderRanking, openNotices, updateBell, resetRanking } from "./ranking.js";

const VIEWS = {
  board: renderBoard,
  calendar: renderCalendar,
  progress: renderProgress,
  ranking: renderRanking,
  notebook: renderNotebook,
  tickets: renderTickets,  // só aparece com Configurações › Chamados ligado
};
const TITLES = { board: "📋 Quadro", calendar: "📅 Calendário", progress: "🏆 Progresso", ranking: "🏅 Ranking", notebook: "📝 Anotações", tickets: "🎫 Chamados" };
const shown = (v) => v !== "tickets" || !!S.ticketTab;
const DEFAULT_ORDER = Object.keys(VIEWS);
let searchTimer;
let ORDER = DEFAULT_ORDER;
let tabName = "";

// Ordem das abas do menu: arrastar (ou Alt+Shift+↑/↓). Guardada em track.navorder; teclas 1-6 seguem a ordem.
function navOrder() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem("track.navorder") || "[]"); } catch { /* volta ao padrão */ }
  const out = saved.filter((v, i) => VIEWS[v] && saved.indexOf(v) === i);
  // aba nova (ex.: Ranking) entra logo depois da que vem antes dela no padrão
  DEFAULT_ORDER.forEach((v, i) => {
    if (out.includes(v)) return;
    const prev = DEFAULT_ORDER.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, v);
  });
  return out;
}
function applyNavOrder(order = navOrder()) {
  ORDER = order;
  const nav = $("#nav");
  let i = 0;
  order.forEach((v) => {
    const b = nav.querySelector(`button[data-view="${v}"]`);
    if (!b) return;
    nav.append(b);
    b.hidden = !shown(v);
    if (b.hidden) return;
    i += 1;
    b.querySelector("kbd").textContent = String(i);
    b.title = `${TITLES[v].replace(/^\S+\s/, "")} (${i}) · arraste para mudar a ordem`;
  });
  document.dispatchEvent(new CustomEvent("track:nav-order"));
}
function saveNavOrder(order) {
  const same = order.join() === DEFAULT_ORDER.join();
  if (same) localStorage.removeItem("track.navorder"); else localStorage.setItem("track.navorder", JSON.stringify(order));
  applyNavOrder(order);
}
function resetNavOrder() { saveNavOrder(DEFAULT_ORDER); }
function wireNavDrag() {
  const nav = $("#nav");
  let dragging = null;
  nav.querySelectorAll("button[data-view]").forEach((b) => {
    b.draggable = true;
    b.addEventListener("dragstart", (e) => { dragging = b; b.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/navtab", b.dataset.view); });
    b.addEventListener("dragend", () => { dragging = null; nav.querySelectorAll("button[data-view]").forEach((x) => x.classList.remove("drag", "over-top", "over-bot")); });
    b.addEventListener("dragover", (e) => {
      if (!dragging || dragging === b) return;
      e.preventDefault();
      const r = b.getBoundingClientRect(), top = e.clientY < r.top + r.height / 2;
      b.classList.toggle("over-top", top); b.classList.toggle("over-bot", !top);
    });
    b.addEventListener("dragleave", () => b.classList.remove("over-top", "over-bot"));
    b.addEventListener("drop", (e) => {
      if (!dragging || dragging === b) return;
      e.preventDefault();
      const top = b.classList.contains("over-top");
      b.classList.remove("over-top", "over-bot");
      const order = ORDER.filter((v) => v !== dragging.dataset.view);
      order.splice(order.indexOf(b.dataset.view) + (top ? 0 : 1), 0, dragging.dataset.view);
      saveNavOrder(order);
    });
    b.addEventListener("keydown", (e) => {
      if (!(e.altKey && e.shiftKey) || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const order = [...ORDER], i = order.indexOf(b.dataset.view), j = i + (e.key === "ArrowUp" ? -1 : 1);
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      saveNavOrder(order);
      b.focus();
    });
  });
}

async function load() {
  const st = await api("GET", "/api/state");
  Object.assign(S, { columns: st.columns, tasks: st.tasks, tags: st.tags, settings: st.settings,
    progress: st.progress, today: st.today, version: st.version, timer: st.timer, shares: st.shares, suggested: st.suggested, asks: st.asks, tickets: st.tickets, ticketTab: st.ticket_tab, teamOn: st.team_on, steps: st.steps });
  setLite(st.settings.lite_mode || watchGpu.lost);
  if (st.ticket_tab !== tabName) {
    tabName = st.ticket_tab;
    TITLES.tickets = `🎫 ${tabName || "Chamados"}`;
    $("#nav .tab-t").textContent = tabName || "Chamados";
    applyNavOrder(ORDER);
  }
  if (!tabName && S.view === "tickets") S.view = "board";
  const up = $("#upd-btn");  // versão nova já encontrada: botão no topo até atualizar
  up.hidden = !st.update;
  if (st.update) { up.textContent = `⬆️ Atualizar para ${st.update}`; up.title = "Saiu uma versão nova do Track. Clique para atualizar; suas tarefas continuam iguais."; }
  // versão da tela = a do endereço dos arquivos (/v/0.4.5/main.js). Se for outra que a do programa,
  // a página veio de cópia velha: recarrega uma vez.
  S.uiVersion = (import.meta.url.match(/\/v\/([^/]+)\//) || [])[1] || "dev";
  if (S.uiVersion !== "dev" && S.uiVersion !== st.version && !sessionStorage.getItem("track.reloaded")) {
    sessionStorage.setItem("track.reloaded", "1");
    location.reload();
  }
  document.documentElement.dataset.theme = st.settings.theme || "dark";
  frameTheme(document.documentElement.dataset.theme);
  renderLevel();
  renderTimerChip();
  updateDemands();
}

let rendering = 0;
async function render() {
  const fn = VIEWS[S.view];
  // a tela que sai grava o que falta (Caderno)
  if (S.onLeave && S.view !== "notebook") { const leave = S.onLeave; S.onLeave = null; await leave(); }
  document.querySelectorAll("#nav button[data-view]").forEach((b) => {
    b.classList.toggle("on", b.dataset.view === S.view);
    if (b.dataset.view === S.view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  document.body.dataset.view = S.view;
  $("#page-title").textContent = TITLES[S.view];
  const my = ++rendering;
  const root = $("#view");
  try {
    await fn(root);
  } catch (e) {
    if (my === rendering) root.replaceChildren(h("div", { class: "empty" }, "Não deu para carregar esta tela.", h("br"), String(e.message || e)));
  }
}

// quiet = só recarrega os dados (ficha aberta); o quadro sempre redesenha
async function refresh(quiet = false) {
  await load();
  if (!quiet || S.view === "board") await render();
}

// Sair de uma tela (ou clicar de novo na aba aberta) devolve a tela ao começo: sem pessoa aberta, sem
// filtro, no dia de hoje. Preferências (ordem, larguras, período, agenda) continuam.
const RESET = {
  board: () => { closePeek(); S.whenFilter = "all"; S.tagFilter = null; clearSearch(); },
  calendar: () => { resetCalendar(); clearSearch(); },
  ranking: resetRanking,
  notebook: resetNotebook,
  tickets: () => { resetTickets(); clearSearch(); },
};
function clearSearch() { clearTimeout(searchTimer); S.search = ""; $("#search").value = ""; }

// fromTab = clicou no menu (ou tecla 1-5)
function go(view, fromTab = false) {
  if (view === "settings") { openSettings(); return; }
  if (!VIEWS[view]) return;
  if (S.view !== view || fromTab === true) RESET[S.view]?.();
  if (view === "board") closePeek(); // quem pede o Quadro quer o seu
  S.view = view;
  localStorage.setItem("track.view", view);
  $("#view").scrollTop = 0;
  render();
}

async function newTask() {
  if (isTaskOpen()) await closeTask();
  if (peeking()) { closePeek(); await render(); }
  if (S.view !== "board") { S.view = "board"; localStorage.setItem("track.view", "board"); await render(); }
  focusComposer();
}

S.actions = {
  refresh, render, go, openPeek, openTask, openDemands, quickAdd: (defaults) => quickAddDialog(defaults), newTask, openSettings,
  makeRecurring: async (t) => {
    await closeTask();
    // já se repete: edita a repetição, em vez de criar outra por cima
    const r = t.recurrence_id && (await api("GET", "/api/recurrences").catch(() => [])).find((x) => x.id === t.recurrence_id);
    editRecurrence(r || null, r ? null : t);
  },
  openPet: (tab) => openPetHouse(tab),
  resetNavOrder: () => resetNavOrder(),
  newAta: (m) => createAta(m),
};

// ------------------------------------------------------------ eventos
document.querySelectorAll("#nav button[data-view]").forEach((b) => b.addEventListener("click", () => go(b.dataset.view, true)));
applyNavOrder();
wireNavDrag();
setupNavTree();
setupSide();
setupTour();
$("#gear").addEventListener("click", () => openSettings());
$("#upd-btn").addEventListener("click", () => updateNow());
$("#brand-btn")?.addEventListener("click", () => openAbout());
// atalho do tema (como no BAI): troca na hora e grava; se não salvar, volta
function syncThemeBtn() {
  const b = $("#theme-btn"), dark = document.documentElement.dataset.theme !== "light";
  if (!b) return;
  b.title = dark ? "Mudar para o tema claro" : "Mudar para o tema escuro";
  b.setAttribute("aria-label", b.title);
}
// 🔔 avisos e 📨 demandas da equipe: os números vêm do banco local, a pasta é lida em segundo plano
let bellUnread = null;
async function pollBell() {
  const [r, unread] = await Promise.all([api("GET", "/api/team/requests").catch(() => ({})), unreadNotices()]);
  updateBell(unread);
  // chegou ou saiu demanda sem passar por aviso na tela: o Quadro mostra assim mesmo
  if (r.count !== undefined && r.count !== (S.asks || []).filter((x) => x.status === "pending").length) refresh(true);
  // aviso silencioso chegou (ex.: demanda que entrou direto): a tela mostra sem precisar de aviso
  if (bellUnread !== null && unread > bellUnread) refresh(true);
  bellUnread = unread;
}
$("#bell-btn")?.addEventListener("click", () => openNotices());
$("#dem-btn")?.addEventListener("click", () => openDemands());
pollBell();
setInterval(pollBell, 15000);

$("#theme-btn")?.addEventListener("click", async () => {
  const before = document.documentElement.dataset.theme || "dark";
  const next = before === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  frameTheme(next);
  syncThemeBtn();
  try {
    S.settings = await api("PATCH", "/api/settings", { theme: next });
  } catch (e) {
    document.documentElement.dataset.theme = before;
    frameTheme(before);
    syncThemeBtn();
    toast("Não deu para trocar o tema", e.message, { kind: "err" });
  }
});
new MutationObserver(syncThemeBtn).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
$("#search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    S.search = e.target.value.trim();
    if (S.view !== "board" && S.view !== "calendar" && S.view !== "tickets") S.view = "board";
    render();
  }, 150);
});

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented) return; // o Caderno, a ficha e os menus tratam as teclas deles primeiro
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase();
  if (welcomeOpen()) { if (ctrl && ["s", "w", "n", "f", "k"].includes(k)) e.preventDefault(); return; }
  if (ctrl && !e.shiftKey && k === "k") { e.preventDefault(); openSearch(); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
  const blocked = !$("#modal").hidden || settingsOpen() || pickerOpen();
  // atalhos com Ctrl que valem em qualquer tela (a janela do Windows faria outra coisa com eles)
  if (ctrl) {
    if (k === "s") { e.preventDefault(); if (S.saveNote?.()) return; if (!typing) toast("O Track salva sozinho", "Tudo o que você muda já fica gravado.", { ms: 2000 }); return; }
    if (k === "w") { e.preventDefault(); window.pywebview?.api?.frame_close?.(); return; } // fecha para a bandeja
    // Ctrl+\ = menu lateral só com ícones; nas Anotações, Ctrl+Shift+\ = lista de cadernos e Ctrl+Shift+F = só a folha
    if (e.code === "Backslash" || e.code === "IntlBackslash") {
      if (blocked) return;
      e.preventDefault();
      if (e.shiftKey) { if (S.view === "notebook") toggleNbSide(); } else toggleSide();
      return;
    }
    if (e.shiftKey && k === "f" && S.view === "notebook" && !blocked) { e.preventDefault(); toggleNbFocus(); return; }
    if (typing || blocked) return; // Ctrl+Z/Y dentro de um campo = desfazer o texto (do navegador)
    if (k === "z" && !e.shiftKey) { if (S.view === "board" && !peeking()) { e.preventDefault(); undo(); } return; }
    if ((k === "y" && !e.shiftKey) || (k === "z" && e.shiftKey)) { if (S.view === "board" && !peeking()) { e.preventDefault(); redo(); } return; }
    if (e.shiftKey) return;
    if (k === "n") { e.preventDefault(); newTask(); }
    else if (k === "f") {
      e.preventDefault();
      const nbq = S.view === "notebook" && document.querySelector(".nb-search input");
      if (S.view === "board") $("#search").focus(); else if (nbq) { nbq.focus(); nbq.select(); } else openSearch();
    }
    else if (k === ",") { e.preventDefault(); openSettings(); }
    else if (/^[1-6]$/.test(k)) { e.preventDefault(); go(ORDER.filter(shown)[Number(k) - 1], true); }
    return;
  }
  if (e.key === "F1" && !blocked) { e.preventDefault(); openSettings("keys"); return; }
  if (typing || e.altKey || blocked) return;
  if (e.key === "n" || e.key === "N") { e.preventDefault(); newTask(); }
  else if (e.key === "/") { e.preventDefault(); $("#search").focus(); }
  else if (e.key === "?") { e.preventDefault(); openSettings("keys"); }
  else if (/^[1-6]$/.test(e.key)) go(ORDER.filter(shown)[Number(e.key) - 1], true);
  else if (e.key === ",") openSettings();
});

// chamados pela janela (bandeja → Abrir / Nova tarefa)
window.trackFocus = () => { refresh(true); pollNotices(); setTimeout(backTime, 400); setTimeout(recapTime, 1500); };
document.addEventListener("pointerup", () => setTimeout(backTime, 300)); // janela aberta de um dia para o outro: conta quando a pessoa mexe
window.trackNewTask = () => newTask();

// ------------------------------------------------------------ placa de vídeo
// No PC da empresa o desenho pela placa de vídeo caía: a janela ficava só com o fundo por alguns segundos.
// Um contexto WebGL de 1 px percebe a queda; o Track anota e, da próxima abertura, desenha sem ela.
function watchGpu() {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  if (!c.getContext("webgl")) return; // já sem placa de vídeo
  c.addEventListener("webglcontextlost", async (e) => {
    e.preventDefault();
    let r;
    try { r = await api("POST", "/api/gpu-lost"); } catch { return; }
    watchGpu.lost = true;
    setLite(true); // até reabrir, o mais leve possível: outra queda pisca a tela de novo
    if (r.turned_off) toast("🖥️ A tela piscou por causa da placa de vídeo", "Ao reabrir, o Track desenha sem ela e fica estável. Até lá, as animações ficam paradas.",
      { sticky: true, actions: r.reopen ? [["Reabrir agora", () => { api("POST", "/api/reopen").catch(() => {}); }, true], ["Depois", () => {}]] : [] });
  });
  watchGpu.keep = c;
}

// ------------------------------------------------------------ avisos do agendador
let lastNotice = Number(sessionStorage.getItem("track.notice") || 0);
async function pollNotices() {
  let items = [];
  try {
    items = await (await fetch(`/api/notices?since=${lastNotice}`, { signal: AbortSignal.timeout(15000) })).json();
  } catch { S.lost?.("avisos"); return; }
  if (!Array.isArray(items) || !items.length) return;
  lastNotice = items[items.length - 1].id;
  sessionStorage.setItem("track.notice", String(lastNotice));
  // muitos de uma vez (abriu agora): mostra só os últimos 3; os outros estão no 🔔
  for (const n of items.slice(-3)) showNotice(n);
  refresh(true);
}

// respondido aqui: o cartão do canto da tela some; respondido lá: o aviso daqui some
const notices = new Map(); // id → fechar o aviso na tela
const act = (n, action) => { notices.delete(n.id); return api("POST", `/api/notices/${n.id}/act`, { action }); };
window.trackNoticeDone = (id) => { notices.get(id)?.(); notices.delete(id); refresh(true); };
window.trackNoticeOpen = (n) => {
  notices.get(n.id)?.(); notices.delete(n.id);
  if (n.task_id) openTask(n.task_id);
  else if (n.kind === "event") go("calendar");
  else if (n.kind === "team") openDemands();
  else if (n.kind === "fun") go("ranking");
  else if (n.kind === "update") updateNow();
  else if (n.kind === "evening") endOfDay();
  else if (n.kind === "recap") openRecap(n.month);
  else { goToday(); }
};
// sai da tela aberta primeiro (zera os filtros) e só então filtra o dia
function goToday() { if (S.view !== "board") go("board"); S.whenFilter = "today"; render(); }

function showNotice(n) {
  // a própria retrospectiva abre sozinha; o aviso continua no 🔔
  if (n.kind === "recap") { act(n, "close"); recapTime(); return; }
  const actions = [];
  const later = ["Adiar", () => SNOOZE.filter(([, m]) => n.kind !== "event" || typeof m === "number").map(([label, m]) =>
    [label, async () => { await act(n, `snooze:${m}`); toast("Adiado", snoozeText(m), { ms: 3500 }); refresh(true); }])];
  if (n.kind === "ticket") {
    if (n.task_id) actions.push(["Abrir", () => { act(n, "close"); openTask(n.task_id); }, true]);
    actions.push(["Ok", () => { act(n, "close"); }]);
  } else if (n.task_id) {
    actions.push(["Concluir", async () => { const r = await act(n, "done"); if (r.reward) celebrate(r.reward); refresh(); }, true]);
    actions.push(later);
    actions.push(["Abrir", () => { act(n, "close"); openTask(n.task_id); }]);
  } else if (n.task_ids || n.kind === "event") {
    actions.push(["Ok", () => act(n, "close"), true]);
    actions.push(later);
  } else if (n.kind === "summary") {
    actions.push(["Ver o dia", goToday, true]);
  } else if (n.kind === "evening") {
    actions.push(["Jogar o que ficou para amanhã", () => endOfDay(true), true]);
    actions.push(["Ver o dia", goToday]);
  } else if (n.kind === "team" && n.book) { // pasta ou caderno que a equipe compartilhou
    actions.push(["Abrir", () => { act(n, "close"); openNotebookBook(n.book); }, true]);
  } else if (n.kind === "team" && n.goto) {
    actions.push(n.goto === "clean" ? ["Ver a lista", () => { act(n, "close"); reviewClean(); }, true] : ["Ver o lembrete", () => { act(n, "close"); openStickiesView(); }, true]);
  } else if (n.kind === "team") {
    actions.push(["Ver demandas", () => { act(n, "close"); openDemands(); }, true]);
    pollBell();
  } else if (n.kind === "fun") {
    actions.push(["Ver no Ranking", () => go("ranking"), true]);
  } else if (n.kind === "update") {
    actions.push(["Atualizar agora", () => { act(n, "close"); updateNow(); }, true]);
    actions.push(["Depois", () => { act(n, "close"); }]);
  }
  if (["summary", "evening", "fun"].includes(n.kind)) actions.forEach((a) => { const fn = a[1]; a[1] = () => { act(n, "close"); fn(); }; });
  notices.set(n.id, toast(n.title, n.body, { actions, kind: n.kind === "test" ? "ok" : "", sticky: ["reminder", "due", "update", "event", "team", "ticket", "ticket_done"].includes(n.kind), onDismiss: () => act(n, "close") }));
}


// Atualizar (aviso "Atualizar agora" e Configurações): janela com o andamento; nunca fica no escuro.
let updBox = null;
export async function updateNow() {
  if (updBox?.isConnected) return;
  const msg = h("p", { class: "upd-msg" }, "Procurando a versão nova…");
  const bar = h("i", { style: { width: "4%" } });
  const meter = h("div", { class: "bar upd-bar" }, bar);
  const foot = h("div", { class: "upd-foot" });
  updBox = h("div", { class: "upd" }, msg, meter, foot);
  const close = modal("⬆️ Atualizar o Track", updBox, []);
  const done = (buttons) => foot.replaceChildren(...buttons.map(([label, fn, cls]) => h("button", { class: "btn " + (cls || ""), onclick: fn }, label)));
  const show = (j) => {
    if (j.state === "working") {
      const pct = Math.round((j.pct || 0) * 100);
      msg.textContent = `Instalando a versão ${j.version}: ${j.phase} (${pct}%)…`;
      bar.style.width = Math.max(4, pct) + "%";
      foot.replaceChildren(h("small", { class: "muted" }, "Pode levar alguns segundos se o .zip está na pasta da rede. O Track fecha e abre sozinho no fim."));
      return false;
    }
    if (j.state === "done") {
      msg.textContent = `Pronto! Abrindo a versão ${j.version}…`; bar.style.width = "100%"; foot.replaceChildren();
      return true;
    }
    meter.hidden = true;
    if (j.state === "none") {
      msg.replaceChildren(h("b", {}, `Você já está na versão mais nova que achei (${j.current}).`), h("br"),
        h("small", { class: "muted" }, `Procurei em: ${j.looked.join(" e ")}. `, j.seen.length ? `Encontrei: ${j.seen.join(", ")}.` : "Nenhum Track-X.Y.Z.zip."));
      done([["Abrir as versões no GitHub", () => api("POST", "/api/update/releases").catch(() => {}), "ghost"], ["Fechar", close, "primary"]]);
    } else {
      msg.replaceChildren(h("b", {}, "Não deu para atualizar: "), j.error || "erro desconhecido");
      done([["Fechar", close, "ghost"], ["Tentar de novo", () => { close(); updBox = null; setTimeout(updateNow, 50); }, "primary"]]);
    }
    return true;
  };
  let j;
  try { j = await api("POST", "/api/update/start"); } catch (e) { j = { state: "error", error: e.message }; }
  if (show(j)) return;
  const poll = setInterval(async () => {
    if (!updBox?.isConnected) { clearInterval(poll); return; }
    let s;
    try { s = await api("GET", "/api/update/job"); } catch { return; }  // o programa já fechou para trocar de versão
    if (show(s)) clearInterval(poll);
  }, 500);
}

// baú pronto: um aviso por semana
async function gameNews() {
  if (!gameTells()) return; // desligado em Configurações › Notificações
  const m = await api("GET", "/api/missions").catch(() => null);
  if (m?.chest?.ready && localStorage.getItem("track.chest.told") !== m.chest.week) {
    localStorage.setItem("track.chest.told", m.chest.week);
    toast("🎁 Baú da semana pronto!", `Você entregou em ${m.chest.days} dias úteis na semana passada.`,
      { kind: "gold", actions: [["Abrir no Progresso", () => go("progress"), true]] });
  }
}

// ------------------------------------------------------------ início
setupFrame();
watchErrors();
(async () => {
  try {
    await load();
  } catch {
    document.getElementById("boot")?.remove();
    $("#view").replaceChildren(h("div", { class: "empty" }, "Não consegui ler os dados do Track. Feche pela bandeja (Sair) e abra de novo.", h("br"), h("b", {}, "Código do erro: TRK-111")));
    return;
  }
  const saved = localStorage.getItem("track.view");
  S.view = VIEWS[saved] && shown(saved) ? saved : "board";
  await render();
  const boot = document.getElementById("boot");
  if (boot) { boot.style.transition = "opacity .25s"; boot.style.opacity = "0"; setTimeout(() => boot.remove(), 260); }
  if (S.settings.onboard) {  // banco recém-criado: só no primeiro acesso, nunca numa atualização
    await openWelcome();
    newsSeen();  // acabou de instalar: nada é "novidade"
  } else {
    backAtStart(() => { if (S.uiVersion === S.version && $("#modal").hidden) newsAfterUpdate(); });
    if (!S.tasks.length && S.view === "board") {
      toast("Bem-vindo ao Track", "Escreva no campo do topo e aperte Enter. Os botões embaixo dele escolhem prazo, agenda e prioridade.", { ms: 12000 });
    }
  }
  S.lost = lost; S.isDown = isDown;
  pollNotices();
  watchGpu();
  setInterval(pollNotices, 2000); // só pergunta ao próprio Track (sem rede): aviso aparece na hora
  setTimeout(gameNews, 2500);
  setTimeout(recapTime, 5000);
  setInterval(recapTime, 15 * 60e3); // aberto o dia todo: confere de novo
  // virou o dia com o programa aberto: recarrega (recorrências novas, "hoje" muda)
  setInterval(() => { if (todayISO() !== S.today) { refresh(true); setTimeout(() => refresh(true), 45000); } }, 60000); // de novo depois que as recorrentes andaram
})();
