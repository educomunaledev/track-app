// Track · página dos chamados da lista (tickets.py): todos, de todo mundo, só leitura.
// O nome da aba é o da pasta da planilha (S.ticketTab). No Quadro ficam só os que estão no meu nome.
import { S, api, h, toast, seg, icon, STATUS, fmtDate } from "./core.js";

const P = { data: null, who: "all", done: false, open: null, timer: 0, asking: "" };
export const ticketOf = (t) => S.tickets?.[t.id] || null;
// no cartão o número já está na marca: tira o "#21 · " do começo do título
export const ticketTitle = (t) => t.title.replace(/^#\d+ · /, "");
export const openInList = (id) => api("POST", `/api/tickets/${id}/open`).catch((e) => toast("Não deu para abrir", e.message));
export function resetTickets() { Object.assign(P, { who: "all", done: false, open: null }); }

const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Atualizar agora. Se quem atualiza é outro computador, pede a ele e espera a resposta (até uns 90 s). */
export async function syncTickets(tell = () => {}) {
  if (P.asking) return;
  P.asking = "Atualizando…"; tell(P.asking);
  try {
    const { at: was, failed_at: bad } = await api("GET", "/api/tickets");
    let t = await api("POST", "/api/tickets/sync", { ask: true });
    const who = t.asked, until = Date.now() + 90000;
    if (who) { P.asking = `Pedindo a ${who}…`; tell(P.asking); }
    while (who && t.at === was && (t.failed_at || 0) <= bad && Date.now() < until) {
      await new Promise((ok) => setTimeout(ok, 4000));
      t = await api("POST", "/api/tickets/sync", {});
    }
    if (t.at !== was) toast("🎫 Chamados atualizados", null, { ms: 1800, kind: "ok" });
    else if (t.error) toast("Não atualizou", t.error, { kind: "bad", ms: 9000 });
    else if (who) toast(`${who} não respondeu`, "O Track pode estar fechado lá. Para não depender dele, entre você na lista: Configurações › Chamados.", { kind: "bad", ms: 9000 });
  } catch { /* o api() já avisou */ } finally { P.asking = ""; }
  await S.actions.refresh(true);
}

// a orientação do "?": abre no clique; Esc, clicar fora ou de novo no "?" fecha
function helpPop(btn, text) {
  const old = document.querySelector(".tkp-pop");
  if (old) { old.shut(); return; }
  const r = btn.getBoundingClientRect();
  const pop = h("div", { class: "day-pop tkp-pop", role: "note" }, text);
  const out = (e) => { if (!pop.contains(e.target) && !e.target.closest?.(".tkp-help")) pop.shut(); };
  const esc = (e) => { // outra tecla também fecha: pode ser um atalho que troca de tela
    if (e.key === "Escape") { e.stopPropagation(); pop.shut(); document.querySelector(".tkp-help")?.focus(); }
    else if (!["Enter", " ", "Tab", "Shift"].includes(e.key)) pop.shut();
  };
  pop.shut = () => { pop.remove(); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); removeEventListener("resize", pop.shut); };
  document.body.append(pop);
  pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth))}px`;
  pop.style.top = `${r.bottom + 6}px`;
  document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", esc, true); addEventListener("resize", pop.shut);
}

export async function renderTickets(root) {
  P.data = await api("GET", "/api/tickets/list");
  if (S.view !== "tickets") return;
  draw(root);
  clearInterval(P.timer);
  P.timer = setInterval(async () => { // chegou atualização: só redesenha se mudou
    if (S.view !== "tickets") { clearInterval(P.timer); return; }
    const d = await api("GET", "/api/tickets/list").catch(() => null);
    if (d && S.view === "tickets" && JSON.stringify(d) !== JSON.stringify(P.data)) { P.data = d; draw(root); }
  }, 15000);
}

function draw(root) {
  const d = P.data, q = plain(S.search);
  const rows = P.done ? d.done : d.tickets;
  const hit = (t) => (P.who === "all" || (P.who === "me" ? t.mine : !t.owner))
    && (!q || plain([`#${t.id}`, t.title, t.asker, t.owner, t.project, t.category, t.text].join(" ")).includes(q));
  const list = rows.filter(hit);
  const redraw = () => draw(root);
  const mins = d.at ? Math.round((Date.now() - new Date(d.at)) / 60000) : 0;
  const ago = mins < 120 ? `${mins} min` : mins < 2880 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} dias`;
  const when = d.at ? `${d.at.slice(8, 10)}/${d.at.slice(5, 7)} às ${d.at.slice(11, 16)}` : "";
  const sync = h("button", { type: "button", class: "btn small ghost", title: "Atualizar agora", "aria-label": "Atualizar os chamados", disabled: !!P.asking, onclick: async () => {
    await syncTickets(() => { if (S.view === "tickets") draw(root); });
    if (S.view === "tickets") { P.data = await api("GET", "/api/tickets/list").catch(() => P.data); draw(root); }
  } }, icon("repeat", 13));
  // orientação ao passar o mouse ou clicar (texto do Edu)
  const HELP = [
    "🔄 Sozinho: o Track lê a lista a cada 2 minutos, pela conta de quem está conectado, e todos recebem.",
    "👆 Botão Atualizar: se você está conectado, lê a lista na hora. Se não está, pede a quem está lendo e espera a resposta.",
    "🛟 Excel de reserva: se ninguém conectado estiver com o Track aberto, entra o computador do Excel, se houver um ligado. Não apague a planilha da pasta.",
    "⚠️ Ficou parado? Clique em Atualizar. Se não resolver, abra Configurações › Chamados e clique em Entrar na lista.",
  ].join("\n\n");
  const help = h("button", { type: "button", class: "tkp-help", title: HELP, "aria-label": "Ajuda sobre a atualização dos chamados", onclick: (e) => helpPop(e.currentTarget, HELP) }, "?");
  root.replaceChildren(h("div", { class: "tkp" },
    h("div", { class: "toolbar" },
      seg([["open", `Abertos ${d.tickets.length}`], ["done", `Concluídos ${d.done.length}`]], P.done ? "done" : "open", (v) => { P.done = v === "done"; P.open = null; redraw(); }, "Situação"),
      seg([["all", "Todos"], ["me", "Meus"], ["none", "Sem responsável"]], P.who, (v) => { P.who = v; redraw(); }, "De quem"),
      h("span", { class: "tkp-at" + (d.late && !P.asking ? " warn" : ""), role: "status", title: d.by ? `Por ${d.by}` : null },
        P.asking || (!when ? "" : d.late ? `⚠️ Parado há ${ago} (${when})` : `Atualizado em ${when}`), sync, help)),
    d.error ? h("div", { class: "tkp-err" }, "⚠️ ", d.error) : null,
    list.length ? h("div", { class: "tkp-list", role: "list" },
      h("div", { class: "tkp-r head", "aria-hidden": "true" }, h("span", {}, "Nº"), h("span", {}, "Chamado"), h("span", {}, "Solicitante"), h("span", {}, "Responsável"), h("span", {}, "Prioridade")),
      list.map((t) => item(t, redraw)))
      : h("div", { class: "empty" }, !d.at ? "Ainda não há chamados na pasta. Confira em Configurações › Chamados."
        : rows.length ? "Nenhum chamado com esse filtro." : P.done ? "Nenhum chamado concluído." : "Nenhum chamado aberto. 🎉")));
}

// como está no meu Quadro. `t.sent` = já encerrei na lista e a leitura ainda não mostrou
function inBoard(t) {
  const k = t.task_id && S.tasks.find((x) => x.id === t.task_id);
  if (!k) return null;
  if (k.completed_at) return P.done ? null : h("small", { class: "tkp-k" }, t.sent ? "✅ Encerrado na lista" : P.data.write.state === "busy" ? "⏳ Encerrando na lista…" : "✅ Concluído no seu Quadro, falta encerrar na lista");
  const d = k.plan_date || k.due_date;
  return h("small", { class: "tkp-k" }, [STATUS[k.status || "todo"], d && fmtDate(d)].filter(Boolean).join(" · "));
}

const canClose = (t) => P.data.write.can && P.data.write.on && !t.sent && !P.done && !!S.tasks.find((x) => x.id === t.task_id)?.completed_at;

function item(t, redraw) {
  const open = P.open === t.id;
  const high = /^(alta|cr[ií]tic|urgent|high)/i.test(t.priority || "");
  return h("div", { class: "tkp-i" + (t.mine ? " mine" : "") + (open ? " open" : ""), role: "listitem" },
    h("button", { type: "button", class: "tkp-r", "aria-expanded": String(open), onclick: () => { P.open = open ? null : t.id; redraw(); } },
      h("span", { class: "tk-n" }, String(t.id)),
      h("span", { class: "tkp-t" }, h("b", {}, t.title || "Sem título"), h("small", {}, [t.project, t.category].filter(Boolean).join(" · ")), inBoard(t)),
      h("span", {}, t.asker || "–"),
      h("span", { class: t.owner ? "" : "muted" }, t.mine ? "Você" : t.owner || "Ninguém"),
      h("span", { class: high ? "tkp-hi" : "" }, t.priority || "–")),
    open ? h("div", { class: "tkp-x" },
      h("p", {}, t.text || (P.done ? "A descrição dos concluídos fica só na lista." : "Sem descrição.")),
      t.actions ? h("p", { class: "muted" }, `Ações realizadas: ${t.actions}`) : null,
      h("div", { class: "set-actions" },
        t.task_id ? h("button", { type: "button", class: "btn small primary", onclick: () => S.actions.openTask(t.task_id) }, "Abrir a tarefa") : null,
        canClose(t) ? h("button", { type: "button", class: "btn small", onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { P.data.write = await api("POST", `/api/tickets/${t.id}/close`); toast("🎫 Encerrando na lista", "Leva alguns segundos.", { ms: 2200 }); } catch { redraw(); }
        } }, "Encerrar na lista") : null,
        P.data.link ? h("button", { type: "button", class: "btn small", onclick: () => openInList(t.id) }, "Abrir no List") : null)) : null);
}
