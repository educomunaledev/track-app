// Track · sugerir tarefa para alguém da equipe (e editar depois): a mesma ficha de uma tarefa
// normal, mas só vai para a pessoa ao clicar em Enviar (nada é salvo sozinho aqui).
import { S, api, h, $, icon, seg, toast, dateField, timeField, pickerOpen, closePicker, fmtDate, fmtFull, confirmBox } from "./core.js";
import { prop, quickDates } from "./task.js";

export const ANS = { pending: ["⏳", "Aguardando resposta"], later: ["⏰", "Vai ver depois"], accepted: ["✅", "Aceita"], declined: ["✖", "Recusada"] };
// a edição ainda não foi lida pelo Track da pessoa (fechado, ou numa versão antiga)
export const onTheWay = (r) => r.rev > r.ack_rev;

function stateText(r, nick) {
  const base = {
    pending: `${nick} ainda não respondeu e vai ver a versão nova.`,
    later: `${nick} adiou e vai ver a versão nova.`,
    accepted: `Já está no quadro de ${nick}. O que você mudar aqui muda lá, e ${nick} recebe um aviso do que mudou.`,
    declined: `${nick} recusou${r.reason ? ` ("${r.reason}")` : ""}. Se você mudar e enviar, ${nick} responde de novo.`,
  }[r.status];
  if (r.edit_state === "done") return `${nick} já concluiu esta tarefa. Editar agora não muda mais nada no quadro.`;
  if (r.edit_state === "removed") return `${nick} removeu esta tarefa do quadro: a sua última edição não entrou.`;
  return base + (onTheWay(r) ? ` A última edição chega quando o Track de ${nick} abrir.` : "");
}

// p = { id, nick, me } · r = sugestão já enviada (editar) ou null (nova)
/** Chave "Avisar quem faz": a mesma em todo lugar (ficha, calendário das Anotações, arrastar). */
export function tellBox() {
  return h("label", { class: "tell", title: "Ligado: quem faz recebe um aviso do que mudou. Desligado: muda sem avisar. Excluir e designar sempre avisam." },
    h("input", { type: "checkbox", checked: S.settings.tell_edits !== false, onchange: async (e) => {
      const on = e.target.checked;
      S.settings.tell_edits = on;
      document.querySelectorAll(".tell input").forEach((x) => { x.checked = on; });
      try { S.settings = await api("PATCH", "/api/settings", { tell_edits: on }); } catch { /* o api() já avisou */ }
    } }), "🔔 Avisar quem faz");
}

// line = aberta de uma linha das Anotações: {group: quem faz, save(campos), who: trocar quem faz, drop: excluir, one: tirar uma pessoa}
export function suggestSheet(p, r = null, after = null, line = null) {
  const group = line?.group || [];
  const nick = p.me ? "você" : p.nick;
  const v = { title: r?.title || "", notes: r?.notes || "", due_date: r?.due_date || null, due_time: r?.due_time || null,
    priority: r?.priority ?? 1, agenda: r?.agenda || "me", checklist: [...(r?.checklist || [])] };
  const before = JSON.stringify(v);
  const dirty = () => JSON.stringify(v) !== before || !!newItem.value.trim();
  const m = $("#modal");
  const status = h("span", { id: "sheet-status", class: "muted", "aria-live": "polite" });
  const cancel = h("button", { class: "btn ghost", onclick: () => close(cancel.textContent === "Descartar") }, "Cancelar");
  const close = (force) => {
    if (!force && dirty()) { // nada se perde por Esc, X, clique fora ou Cancelar: só o "Descartar" descarta
      status.textContent = `Ainda não foi para ${nick}. Clique em ${r ? "Enviar alterações" : "Enviar"}.`; status.classList.add("rk-err");
      cancel.textContent = "Descartar"; cancel.classList.add("danger");
      return;
    }
    closePicker();
    document.removeEventListener("keydown", onKey);
    m.hidden = true; m.replaceChildren(); m.classList.remove("sheet-wrap");
  };
  const touch = () => { status.textContent = ""; status.classList.remove("rk-err"); cancel.textContent = "Cancelar"; cancel.classList.remove("danger"); };

  const title = h("textarea", { class: "sheet-title", rows: "1", maxlength: "300", "aria-label": "Tarefa", placeholder: "O que precisa ser feito",
    oninput: () => { fit(); v.title = title.value.replace(/\n/g, " "); touch(); },
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } } });
  title.value = v.title;
  const fit = () => { title.style.height = "auto"; title.style.height = title.scrollHeight + "px"; };
  const notes = h("textarea", { class: "notes-in", maxlength: "10000", placeholder: `Orientações, links, contexto… ${p.me ? "Você recebe" : `${nick} recebe`} junto com a tarefa.`, "aria-label": "Anotações", oninput: () => { v.notes = notes.value; touch(); } });
  notes.value = v.notes;

  const list = h("div", { class: "checklist" });
  const newItem = h("input", { type: "text", class: "new-item", maxlength: "300", placeholder: "Adicionar item e Enter", onkeydown: (e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); addItem(); newItem.focus(); } } });
  const addItem = () => { const x = newItem.value.trim(); if (x) { v.checklist.push(x); newItem.value = ""; touch(); drawList(); } };
  function drawList() {
    list.replaceChildren(...v.checklist.map((text, i) => {
      const inp = h("input", { type: "text", value: text, maxlength: "300", "aria-label": `Item ${i + 1}`, oninput: () => { v.checklist[i] = inp.value; touch(); } });
      return h("div", { class: "item" }, h("span", { class: "sg-dot", "aria-hidden": "true" }), inp,
        h("button", { class: "icon-btn", title: "Tirar item", "aria-label": "Tirar item", onclick: () => { v.checklist.splice(i, 1); touch(); drawList(); } }, icon("x", 13)));
    }), newItem);
  }
  drawList();

  const time = timeField({ value: v.due_time, label: "Hora da entrega", onChange: (x) => { v.due_time = x; touch(); } });
  const setDue = (x) => { v.due_date = x; if (!x) { v.due_time = null; time.setValue(null); } touch(); };
  const due = dateField({ value: v.due_date, label: "Prazo", onChange: setDue });

  let sending = false;
  const send = async () => {
    if (sending) return;
    due.commit(); time.commit(); addItem(); // confirma o que está digitado
    if (!v.title.trim()) { status.textContent = "Escreva o que é a tarefa"; title.focus(); return; }
    if (box.querySelector(".bad")) { status.textContent = "Confira a data ou a hora"; return; }
    if (v.due_time && !v.due_date) { status.textContent = "Escolha o dia do prazo"; due.input.focus(); return; }
    if (r && !dirty() && r.status !== "declined") { close(true); return; }
    sending = true; status.textContent = "Enviando…";
    const body = { ...v, checklist: v.checklist.filter((x) => x.trim()) };
    try {
      if (line) await line.save(body);
      else if (r) await api("PATCH", `/api/team/requests/${r.id}`, body);
      else await api("POST", "/api/team/suggest", { to: p.id, ...body });
    } catch { sending = false; status.textContent = "Não enviou"; return; } // o api() já avisou o motivo
    close(true);
    if (line) { after?.(); return; }
    if (r) toast("✎ Edição enviada", r.status === "accepted" ? `A tarefa muda no quadro de ${nick} em segundos, ou quando o Track abrir lá.` : "Chega em segundos, ou quando o Track abrir lá.", { kind: "ok", ms: 4000 });
    else toast("📨 Sugestão enviada", p.me ? "Aparece no seu Quadro em poucos segundos." : `Já aparece no Quadro de ${p.nick}, para aceitar ou recusar. Você é avisado da resposta.`, { kind: "ok", ms: 3500 });
    after?.();
  };

  // excluir: o que acontece depende de onde a sugestão está
  const drop = async () => {
    const who = p.me ? "você" : p.nick, done = r.edit_state === "done" || r.edit_state === "removed";
    const [head, text] = done || r.status === "declined"
      ? ["Tirar da sua lista?", `Nada muda no quadro de ${who}.`]
      : r.status === "accepted"
        ? ["Excluir a tarefa sugerida?", p.me ? "Ela sai do seu quadro e vai para Configurações › Removidas, onde dá para restaurar."
          : `Ela sai do quadro de ${p.nick} e vai para Removidas, onde dá para restaurar. ${p.nick} recebe um aviso (precisa da versão 0.7.15 ou mais nova).`]
        : ["Excluir a sugestão?", p.me ? "Ela some do seu 🔔." : `Ela some do 🔔 de ${p.nick}, que recebe um aviso.`];
    close(true); // a confirmação usa a mesma janela: fecha a ficha e, se desistir, abre de novo
    if (!await confirmBox(head, text, "Excluir", true)) { setTimeout(() => suggestSheet(p, r, after), 30); return; }
    try { await api("DELETE", `/api/team/requests/${r.id}`); } catch { return; } // o api() já avisou
    toast("🗑️ Sugestão excluída", r.title, { ms: 3000 });
    after?.();
  };
  const leave = (fn) => { if (dirty()) { status.textContent = "Envie as alterações antes."; status.classList.add("rk-err"); } else { close(true); setTimeout(fn, 30); } };
  const st = r ? ANS[r.status] : null;
  const side = h("div", { class: "sheet-side" },
    line ? h("div", { class: "sg-who" }, h("small", { class: "muted" }, "Quem faz"),
      group.map((x) => h("div", { class: "sg-one" }, h("b", {}, x.nick), h("small", { class: "muted" }, x.edit_state === "done" ? "🏁 Concluída" : (ANS[x.status] || ANS.pending).join(" ")),
        group.length > 1 ? h("button", { class: "icon-btn", title: `Tirar ${x.nick}`, "aria-label": `Tirar ${x.nick}`, onclick: () => leave(() => line.one(x)) }, icon("x", 13)) : null)),
      h("button", { type: "button", class: "btn small", onclick: () => leave(line.who) }, "👤 Mudar quem faz…"),
      line.note ? h("small", { class: "muted" }, line.note) : null) : null,
    line && !(r.edit_state === "done" && r.done_note) ? null : r ? h("div", { class: "sg-state " + r.status }, h("b", {}, r.edit_state === "done" ? "🏁 Já concluída" : `${st[0]} ${st[1]}`), h("small", {}, stateText(r, nick)),
      r.edit_state === "done" && r.done_note ? h("p", { class: "cm-quote" }, `💬 ${r.done_note}`) : null,
      h("small", { class: "muted" }, `Enviada em ${fmtFull(r.created_at.slice(0, 10))}${r.edited_at ? ` · editada ${fmtDate(r.edited_at.slice(0, 10)).toLowerCase()} às ${r.edited_at.slice(11, 16)}` : ""}`))
      : h("div", { class: "sg-state" }, h("small", {}, `Aparece no Quadro de ${nick} como "aguardando" (no Radar, se o prazo estiver longe). Aceitou, fica; recusou, sai. Depois de enviar, você ainda pode editar por aqui.`)),
    prop("Prioridade", seg([[0, "Baixa"], [1, "Normal"], [2, "Alta", "flag"]], v.priority, (x) => { v.priority = x; touch(); }, "Prioridade")),
    prop("Prazo", h("div", { class: "row tight" }, due, time), quickDates((x) => { due.setValue(x); setDue(x); })),
    prop("Agenda", seg([["me", "Da pessoa", "user"], ["area", "Da área", "users"], ["both", "As duas"]], v.agenda, (x) => { v.agenda = x; touch(); }, "Agenda")));

  const box = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": r ? `Sugestão: ${r.title}` : `Sugerir tarefa para ${nick}` },
    h("header", { class: "sheet-head" }, h("span", { class: "sg-ic", "aria-hidden": "true" }, "📨"), title,
      h("button", { class: "icon-btn", title: "Fechar (Esc)", "aria-label": "Fechar", onclick: () => close() }, icon("x", 18))),
    h("div", { class: "sheet-body" },
      h("div", { class: "sheet-main" }, h("div", { class: "sec-l" }, `Anotações para ${nick}`), notes, h("div", { class: "sec-l" }, "Checklist"), list),
      side),
    h("footer", { class: "sheet-foot" },
      r && !r.share_id ? h("button", { class: "btn ghost danger", title: line ? "Excluir esta demanda" : "Excluir esta sugestão", onclick: line ? () => { close(true); setTimeout(line.drop, 30); } : drop }, icon("trash", 14), "Excluir") : null,
      h("span", { class: "muted sg-to" }, line ? `Para ${nick}` : r ? `Sugerida para ${nick}` : `Sugerir para ${nick}${p.me ? " (teste)" : ""}`),
      h("span", { class: "meta-info" }), status,
      r ? tellBox() : null,
      cancel,
      h("button", { class: "btn primary", title: "Ctrl+Enter", onclick: send }, r ? "Enviar alterações" : "Enviar")));
  const onKey = (e) => {
    if (e.key === "Escape") { if (pickerOpen()) closePicker(); else close(); }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
  };
  m.classList.add("sheet-wrap");
  m.replaceChildren(box);
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) close(); };
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => { fit(); if (!r) title.focus(); });
}
