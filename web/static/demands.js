// Track · demandas da equipe: botão 📨 do topo (o que eu recebi e o que eu sugeri, com as datas) e os
// cartões tracejados do Quadro (demanda que chegou e ainda não respondi). Dados: team.py, `demands` e `asks`.
import { S, api, h, icon, toast, modal, dueBadge, fmtFull, todayISO, seg, STATUS } from "./core.js";
import { fileChip } from "./files.js";
import { suggestSheet, onTheWay } from "./suggest.js";

const dm = (s) => { const d = fmtFull(s); return !d ? "" : s.slice(0, 4) === todayISO().slice(0, 4) ? d.slice(0, 5) : d; };
const STATE = { ask: ["⏳", "Sem resposta"], later: ["⏰", "Adiada"], open: ["📌", "Aceita"], done: ["🏁", "Concluída"],
  declined: ["✖", "Recusada"], removed: ["🗑️", "Removida"] };
const GROUPS = [["Esperando resposta", ["ask", "later"]], ["Em aberto", ["open"]], ["Concluídas", ["done"]], ["Recusadas e removidas", ["declined", "removed"]]];

export function updateDemands() {
  const b = document.querySelector("#dem-btn");
  if (!b) return;
  const n = (S.asks || []).filter((r) => r.status === "pending").length;
  b.hidden = !S.teamOn && !S.asks?.length;
  const badge = b.querySelector(".bell-n");
  badge.textContent = n > 9 ? "9+" : String(n || "");
  badge.hidden = !n;
  b.title = n ? `Demandas da equipe: ${n} esperando a sua resposta` : "Demandas da equipe: o que você recebeu e sugeriu";
}

// ------------------------------------------------------------ responder (Quadro e janela)
const no = { id: null, text: "" };  // recusando: sobrevive a um redesenho no meio do motivo
async function answer(r, a, reason = "") {
  try { await api("POST", `/api/team/requests/${r.id}/answer`, { answer: a, reason }); } catch { return false; }  // api() já avisou
  no.id = null; no.text = "";
  toast(a === "accepted" ? (r.far ? `✅ Aceita: está no Radar${r.due_date ? " até o prazo chegar perto" : " (sem prazo)"}` : "✅ Aceita: está no Quadro e no Calendário")
    : a === "later" ? "⏰ Lembro você amanhã" : "Recusada: saiu do Quadro", `${r.peer_nick} é avisado.`, { kind: "ok", ms: 2500 });
  await S.actions.refresh();
  return true;
}
function answerBar(r, redo, later) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  if (no.id === r.id) {
    const inp = h("input", { type: "text", class: "rk-in rq-why", maxlength: "300", placeholder: "Motivo (opcional)", "aria-label": "Motivo da recusa",
      onclick: (e) => e.stopPropagation(), oninput: () => { no.text = inp.value; },
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); answer(r, "declined", inp.value).then(redo); }
        if (e.key === "Escape") { no.id = null; redo(); }
      } });
    inp.value = no.text;
    setTimeout(() => inp.isConnected && inp.focus(), 40);
    return h("div", { class: "rq-why-row" }, inp,
      h("button", { type: "button", class: "btn small", onclick: stop(() => answer(r, "declined", inp.value).then(redo)) }, "Recusar"),
      h("button", { type: "button", class: "btn small ghost", onclick: stop(() => { no.id = null; redo(); }) }, "Voltar"));
  }
  return h("div", { class: "ask-acts" },
    h("button", { type: "button", class: "btn small primary", onclick: stop(() => answer(r, "accepted").then(redo)) }, "Aceitar"),
    later && r.status !== "later" ? h("button", { type: "button", class: "btn small", title: "Lembrar amanhã", onclick: stop(() => answer(r, "later").then(redo)) }, "Adiar") : null,
    h("button", { type: "button", class: "btn small ghost", onclick: stop(() => { no.id = r.id; no.text = ""; redo(); }) }, "Recusar"));
}

// ------------------------------------------------------------ no Quadro, antes da resposta
/** O pedido com cara de tarefa, para os filtros e a ordem do Quadro. */
export const askTasks = () => (S.asks || []).map((r) => ({ id: `ask:${r.id}`, ask: r, title: r.title, notes: r.notes || "", waiting_for: "",
  due_date: r.due_date, due_time: r.due_time, plan_date: null, priority: r.priority, position: 0, tags: [], checklist: [],
  agenda: r.agenda === "area" ? "area" : "me", also_area: r.agenda === "both" }));

export function askCard(t) {
  const r = t.ask, open = () => openDemands("received");
  const el = h("div", { class: `card ask prio-${t.priority}`, "data-ask": r.id, tabindex: "0", role: "button",
    "aria-label": `${t.title}, de ${r.peer_nick}, esperando a sua resposta`, title: "Ainda não confirmada: aceite para ficar, recuse para sair",
    onclick: open, onkeydown: (e) => { if (e.key === "Enter" && e.target === el) open(); } },
  h("div", { class: "body" },
    h("div", { class: "t" }, t.priority === 2 ? h("span", { class: "hi", title: "Prioridade alta" }, icon("flag", 12)) : null, t.title),
    h("div", { class: "meta" },
      h("span", { class: "pill sugg" }, r.share_id ? "👥" : "📨", h("span", { class: "sugg-t" }, r.peer_nick)),
      dueBadge(t),
      r.checklist.length ? h("span", { class: "pill" }, icon("check", 12), String(r.checklist.length)) : null,
      h("span", { class: "ask-l" }, r.status === "later" ? "adiada" : "aguardando você")),
    r.notes ? h("div", { class: "notes" }, r.notes.trim()) : null,
    answerBar(r, () => S.actions.render())));
  return el;
}

// ------------------------------------------------------------ janela
const D = { tab: null, closed: new Set(["Recusadas e removidas"]) };
export async function openDemands(tab) {
  let data;
  const body = h("div", { class: "dm" });
  const get = async () => { data = await api("GET", "/api/team/demands"); };
  try { await get(); } catch { return; }
  const waiting = (l) => l.filter((r) => r.state === "ask").length;
  D.tab = tab || (waiting(data.received) ? "received" : D.tab || "received");
  const close = modal("📨 Demandas da equipe", body, [["Fechar", () => {}, "ghost"]]);
  const redo = async () => { if (!body.isConnected) return; await get().catch(() => {}); draw(); };

  const row = (r) => {
    const got = D.tab === "received", who = got ? `de ${r.peer_nick}` : `para ${r.peer_nick}`;
    const [ic, name] = STATE[r.state];
    const label = r.state === "open" && r.doing && r.doing !== "todo" ? STATUS[r.doing] : r.state === "ask" && got ? "Esperando você" : name;
    const act = got ? (r.task_id ? ["Abrir", () => { close(); S.actions.openTask(r.task_id); }] : null)
      : r.share_id ? (r.task_id ? ["Abrir", () => { close(); S.actions.openTask(r.task_id); }] : null)
      : ["Editar", () => { close(); suggestSheet({ id: r.peer_id, nick: r.peer_nick }, r, () => openDemands("sent")); }];
    const cell = (l, v) => h("span", { class: "dm-d" + (v ? "" : " none"), "data-l": l }, v || "–");
    const late = r.due_date && r.due_date < todayISO() && ["ask", "later", "open"].includes(r.state);
    const due = cell("Prazo", r.due_date ? dm(r.due_date) + (r.due_time ? ` ${r.due_time}` : "") : "");
    if (late) { due.classList.add("late"); due.title = "Prazo vencido"; }
    return h("div", { class: `dm-r ${r.state}` },
      h("div", { class: "dm-t" }, h("b", {}, r.priority === 2 ? "🚩 " : "", r.title),
        h("small", { class: "muted" }, [who, r.share_id ? "👥 compartilhada" : "", r.edited_at ? `editada ${dm(r.edited_at)}` : "", !got && onTheWay(r) ? "edição a caminho" : ""].filter(Boolean).join(" · ")),
        got && ["ask", "later"].includes(r.state) && r.notes ? h("p", { class: "rq-notes" }, r.notes) : null,
        got && ["ask", "later"].includes(r.state) && r.checklist.length ? h("p", { class: "rq-notes" }, r.checklist.map((x) => `☐ ${x}`).join("\n")) : null,
        r.state === "declined" && r.reason ? h("small", { class: "muted" }, `Motivo: ${r.reason}`) : null,
        r.state === "done" && r.done_note ? h("small", { class: "muted" }, `💬 ${r.done_note}`) : null,
        r.state === "done" && r.files?.length ? h("div", { class: "fl-chips" }, r.files.map(fileChip)) : null,
        got && ["ask", "later"].includes(r.state) ? answerBar(r, redo, true) : null),
      cell("Enviada", dm(r.created_at)), due,
      cell("Resposta", ["ask"].includes(r.state) ? "" : dm(r.answered_at)),
      cell("Concluída", r.state === "done" ? dm(r.done_at) : ""),
      h("span", { class: "dm-s" }, `${ic} ${label}`),
      act ? h("button", { type: "button", class: "btn small ghost", onclick: act[1] }, act[0]) : h("span"));
  };
  function draw() {
    const list = data[D.tab], got = D.tab === "received";
    const count = (k) => (data[k].length ? ` (${data[k].length})` : "");
    body.replaceChildren(
      seg([["received", `Recebidas${count("received")}`], ["sent", `Sugeridas por você${count("sent")}`]], D.tab, (v) => { D.tab = v; no.id = null; draw(); }, "Quais demandas"),
      list.length ? h("div", { class: "dm-r dm-h", "aria-hidden": "true" }, ["Demanda", "Enviada", "Prazo", "Resposta", "Concluída", "Situação", ""].map((x) => h("span", {}, x))) : "",
      ...GROUPS.map(([name, states]) => {
        const rows = list.filter((r) => states.includes(r.state));
        if (!rows.length) return "";
        const box = h("details", { class: "dm-g", open: !D.closed.has(name), ontoggle: () => { if (box.open) D.closed.delete(name); else D.closed.add(name); } },
          h("summary", {}, name, h("small", { class: "muted" }, String(rows.length))), rows.map(row));
        return box;
      }),
      list.length ? "" : h("p", { class: "muted rq-empty" }, got ? "Ninguém mandou demanda para você ainda." : "Você ainda não sugeriu nenhuma."),
      got ? "" : h("p", { class: "muted rq-tip" }, "Para sugerir: Ranking › clique na pessoa › ＋ Sugerir tarefa."));
  }
  draw();
}
