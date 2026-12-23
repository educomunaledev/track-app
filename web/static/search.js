// Track · busca global (Ctrl+K): tarefas (abertas e concluídas), páginas das Anotações, recorrentes,
// modelos e atalhos de ações. Setas escolhem, Enter abre, Esc fecha. Sem acento e sem maiúscula.
import { S, api, h, fmtDate, icon } from "./core.js";
import { openNotebookPage, openStickiesView } from "./notebook.js";
import { editRecurrence } from "./recurring.js";
import { useTemplate } from "./templates.js";
import { openRecap } from "./recap.js";
import { pup } from "./ranking.js";
import { teamPeople } from "./teamstrip.js";

let wrap = null;
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// a tecla da aba é a posição dela no menu, que a pessoa pode mudar
const tabKey = (v) => { const i = [...document.querySelectorAll("#nav button[data-view]")].filter((b) => !b.hidden).findIndex((b) => b.dataset.view === v); return i < 0 ? "" : String(i + 1); };

const ACTIONS = [
  ["➕", "Nova tarefa", "N", () => S.actions.newTask()],
  ["📋", "Gerenciar modelos de tarefa", "", () => S.actions.openSettings("templates")],
  ["📌", "Ir para o Quadro", () => tabKey("board"), () => S.actions.go("board")],
  ["📅", "Ir para o Calendário", () => tabKey("calendar"), () => S.actions.go("calendar")],
  ["🏆", "Ir para o Progresso", () => tabKey("progress"), () => S.actions.go("progress")],
  ["🏅", "Ir para o Ranking da equipe", () => tabKey("ranking"), () => S.actions.go("ranking")],
  ["📝", "Ir para as Anotações", () => tabKey("notebook"), () => S.actions.go("notebook")],
  ["📌", "Lembretes (post-its das Anotações)", "", () => openStickiesView()],
  ["⚙️", "Configurações", ",", () => S.actions.openSettings()],
  ["🧩", "Dependências (rede, login, Excel, Outlook)", "", () => S.actions.openSettings("needs")],
  ["📖", "Manual rápido (Pendente, Radar, prazo, status…)", "", () => S.actions.openSettings("manual")],
  ["🛟", "Erros (o que significa cada código TRK)", "", () => S.actions.openSettings("errors")],
  ["🔔", "Notificações (o que pode aparecer)", "", () => S.actions.openSettings("alerts")],
  ["⬆️", "Atualizações do Track", "", () => S.actions.openSettings("update")],
  ["📤", "Exportar para Excel ou Word", "", () => S.actions.openSettings("export")],
  ["💾", "Backup e trocar de computador", "", () => S.actions.openSettings("backup")],
  ["👥", "Equipe (pasta, apelido)", "", () => S.actions.openSettings("team")],
  ["🏠", "Casinha do mascote", "", () => S.actions.openPet()],
  ["✨", "Retrospectiva do mês", "", () => openRecap()],
  ["✨", "Retrospectiva do ano", "", () => openRecap("", { year: new Date().getFullYear() })],
  ["🗑️", "Removidas (lixeira)", "", () => S.actions.openSettings("trash")],
];

export function openSearch() {
  if (wrap) { wrap.querySelector("input")?.select(); return; }
  let items = [], sel = 0, seq = 0, timer = null, team = [];
  teamPeople().then((l) => { team = l.filter((p) => !p.me); });
  const input = h("input", { type: "search", class: "ck-in", placeholder: "Procurar tarefas, Anotações, pessoas da equipe, recorrentes, modelos…",
    "aria-label": "Procurar em tudo", autocomplete: "off", role: "combobox", "aria-expanded": "true", "aria-controls": "ck-list" });
  const list = h("div", { class: "ck-list", id: "ck-list", role: "listbox" });
  const foot = h("div", { class: "ck-foot muted" }, h("span", {}, h("kbd", {}, "↑"), h("kbd", {}, "↓"), " escolher"),
    h("span", {}, h("kbd", {}, "Enter"), " abrir"), h("span", {}, h("kbd", {}, "Esc"), " fechar"));
  const close = () => { wrap?.remove(); wrap = null; document.removeEventListener("keydown", key, true); };

  function draw(groups) {
    items = [];
    const out = [];
    for (const [label, rows] of groups) {
      if (!rows.length) continue;
      out.push(h("div", { class: "ck-g", role: "presentation" }, label));
      for (const r of rows) {
        const i = items.length;
        items.push(r);
        out.push(h("div", { class: "ck-it" + (i === sel ? " on" : ""), role: "option", id: `ck-${i}`, "aria-selected": String(i === sel),
          onpointermove: () => { if (sel !== i) { sel = i; mark(); } }, onclick: () => go(r) },
          h("span", { class: "ck-ic", "aria-hidden": "true" }, r.icon),
          h("span", { class: "ck-tx" }, h("b", {}, r.title), r.sub ? h("small", {}, r.sub) : null),
          r.hint ? h("span", { class: "ck-hint" }, r.hint) : null));
      }
    }
    if (!items.length) out.push(h("div", { class: "ck-empty" }, input.value.trim() ? "Nada encontrado. Tente outra palavra." : "Escreva para procurar."));
    list.replaceChildren(...out);
    mark();
  }
  function mark() {
    list.querySelectorAll(".ck-it").forEach((el, i) => { el.classList.toggle("on", i === sel); el.setAttribute("aria-selected", String(i === sel)); });
    const on = list.querySelector(".ck-it.on");
    on?.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", on ? on.id : "");
  }
  function go(r) { close(); r.run(); }

  const actionRows = (q) => ACTIONS.filter(([, t]) => !q || norm(t).includes(q))
    .map(([ic, t, k, run]) => ({ icon: ic, title: t, hint: typeof k === "function" ? k() : k, run }));
  const taskSub = (t) => {
    if (t.completed_at) return `concluída ${fmtDate(t.completed_at.slice(0, 10)).toLowerCase()}`;
    const bits = [t.kind === "radar" ? "Radar" : "Pendente"];
    if (t.due_date) bits.push(`prazo ${fmtDate(t.due_date).toLowerCase()}`);
    return bits.join(" · ");
  };

  async function search() {
    const q = input.value.trim();
    const my = ++seq;
    if (!q) { sel = 0; draw([["Ações", actionRows("")]]); return; }
    let r;
    try { r = await api("GET", `/api/search?q=${encodeURIComponent(q)}`); } catch { return; }
    if (my !== seq || !wrap) return;
    sel = 0;
    const who = team.filter((p) => norm(p.nick).split(/\s+/).some((w) => w.startsWith(norm(q))) || norm(p.nick).startsWith(norm(q)));
    draw([
      ["Equipe", who.map((p) => ({ icon: pup(p, 24), title: p.nick, sub: p.share === "rank" ? "compartilha só o ranking" : `ver o quadro · ${p.count} em aberto`, run: () => S.actions.openPeek(p.id) }))],
      ["Tarefas", r.tasks.map((t) => ({ icon: t.completed_at ? "✅" : "📝", title: t.title, sub: taskSub(t), run: () => S.actions.openTask(t.id) }))],
      ["Anotações", r.pages.map((p) => ({ icon: p.icon || "📄", title: p.title || "Sem título", sub: p.snippet, run: () => openNotebookPage(p.id) }))],
      ["Lembretes", (r.stickies || []).map((x) => ({ icon: x.done ? "✅" : "📌", title: x.text.split("\n")[0].slice(0, 120) || "(vazio)",
        sub: (x.done ? "lembrete feito" : x.date ? `lembrete até ${fmtDate(x.date).toLowerCase()}` : "lembrete") + (x.book ? ` · ${x.book}` : ""), run: () => openStickiesView() }))],
      ["Recorrentes", r.recurrences.map((x) => ({ icon: "🔁", title: x.title, sub: x.agenda === "area" ? "da área" : "minha", run: async () => {
        const all = await api("GET", "/api/recurrences");
        const full = all.find((y) => y.id === x.id);
        S.actions.go("calendar");
        if (full) editRecurrence(full, null, () => S.actions.refresh());
      } }))],
      ["Modelos", r.templates.map((x) => ({ icon: x.icon, title: x.name, sub: "criar tarefa com este modelo", run: () => useTemplate(x) }))],
      ["Ações", actionRows(norm(q))],
    ]);
  }

  function key(e) {
    if (!wrap) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!items.length) return;
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      mark();
    } else if (e.key === "Enter" && items[sel]) { e.preventDefault(); go(items[sel]); }
  }
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 120); });

  const box = h("div", { class: "ck", role: "dialog", "aria-modal": "true", "aria-label": "Procurar em tudo" },
    h("div", { class: "ck-head" }, icon("search", 18), input), list, foot);
  wrap = h("div", { class: "ck-wrap", onpointerdown: (e) => { if (e.target === wrap) close(); } }, box);
  document.body.append(wrap);
  document.addEventListener("keydown", key, true);
  search();
  input.focus();
}
