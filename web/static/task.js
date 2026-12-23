// Track · ficha da tarefa: janela no centro (sem menu lateral). Tudo salva sozinho.
import { S, api, h, $, SNOOZE, snoozeText, tagChip, celebrate, confirmBox, toast, iso, addDays, parseISO, todayISO, icon, seg,
  dateField, timeField, fmtFull, xpFor, modal, pickerOpen, closePicker, dayDiff, STATUS, sinceTxt, taskPart, linkBar } from "./core.js";

import { timeBox } from "./timer.js";
import { saveAsTemplate } from "./templates.js";
import { shareBox } from "./share.js";
import { tellBox } from "./suggest.js";
import { filesBox } from "./files.js";
import { commentHint, suggestedBy } from "./comment.js";

let current = null; // id aberto
let saveTimer = null;
let pending = {};
let onKey = null;
let fresh = null; // { id, discard }: tarefa que acabou de nascer (Anotações): dá para descartar
// dia e hora escolhidos para um lembrete ainda não marcado: fica aqui para não sumir quando a
// ficha se redesenha, e é marcado sozinho ao fechar
let rem = null; // { id, date, time, touched, commit, box }

async function flush() {
  clearTimeout(saveTimer);
  if (!current || !Object.keys(pending).length) return;
  const body = pending;
  pending = {};
  const id = current;
  setStatus("Salvando…");
  try {
    await api("PATCH", `/api/tasks/${id}`, body);
    setStatus("Salvo");
  } catch { setStatus("Não salvou"); }
  await S.actions.refresh(true);
}

function setStatus(text) { const s = $("#sheet-status"); if (s) s.textContent = text; }

function save(fields, now = false) {
  Object.assign(pending, fields);
  clearTimeout(saveTimer);
  setStatus("…");
  saveTimer = setTimeout(flush, now ? 0 : 500);
}

async function keepReminder() {
  if (!rem || rem.id !== current) return;
  const r = rem;
  if (r.box?.isConnected) r.commit();
  rem = null;
  if (!r.date) return;
  const at = `${r.date}T${r.time || "09:00"}`;
  if (isPast(at)) { toast("Lembrete não marcado", `${fmtWhen(at)} já passou.`, { kind: "bad", ms: 5000 }); return; }
  try {
    await api("POST", `/api/tasks/${r.id}/reminders`, { remind_at: at });
    toast("🔔 Lembrete marcado", fmtWhen(at), { ms: 2500, kind: "ok" });
  } catch { /* o api() já avisou */ }
}

export async function closeTask() {
  if (!current) return;
  await flush();
  await keepReminder();
  fresh = null;
  current = null;
  closePicker();
  const m = $("#modal");
  m.hidden = true;
  m.replaceChildren();
  m.classList.remove("sheet-wrap");
  if (onKey) document.removeEventListener("keydown", onKey);
  onKey = null;
  await S.actions.refresh();
  document.dispatchEvent(new Event("track:task-closed"));
}
let fromLine = null;

export function isTaskOpen() { return !!current; }

// opts.fresh = acabou de ser criada (cursor no título, botão Descartar); opts.onDiscard = o que desfazer
export async function openTask(id, opts = {}) {
  if (current && current !== id) { await flush(); await keepReminder(); }
  const t = await api("GET", `/api/tasks/${id}`);
  if (current !== id) { fresh = null; rem = null; }
  current = id;
  if (opts.line) fromLine = { id, ...opts.line }; // aberta de uma linha das Anotações
  if (opts.fresh) fresh = { id, discard: opts.onDiscard };
  draw(t);
}

async function reload() {
  if (!current) return;
  draw(await api("GET", `/api/tasks/${current}`), true);
}

// "Nova tarefa" fora do quadro (calendário, bandeja): título + agenda e pronto
export function quickAddDialog(opts = {}) {
  const { title: preset, due_date = null, due_time = null, ...defaults } = opts;
  let agenda = S.agendaFilter === "area" ? "area" : "me";
  const title = h("input", { type: "text", placeholder: "O que precisa fazer?", style: { width: "100%" } });
  if (preset) title.value = preset;
  // prazo já preenchido com o dia clicado no Calendário; dá para mudar ou apagar aqui mesmo
  let due = due_date, at = due_time;
  const day = dateField({ value: due, label: "Prazo", onChange: (v) => { due = v; if (!v) { at = null; hour.setValue(null); } } });
  const hour = timeField({ value: at, label: "Hora do prazo", onChange: (v) => { at = v; } });
  const create = async () => {
    if (!title.value.trim()) { title.focus(); return false; }
    const col = S.columns.find((c) => c.kind === "normal") || S.columns[0];
    const t = await api("POST", "/api/tasks", { quick: title.value.trim(), column_id: col.id, position: "top", agenda, ...defaults,
      ...(due ? { due_date: due, ...(at ? { due_time: at } : {}) } : {}) });
    toast("Tarefa criada", t.due_date ? `${t.title} · ${fmtFull(t.due_date)}` : t.title, { ms: 2200, kind: "ok" });
    await S.actions.refresh();
  };
  title.addEventListener("keydown", async (e) => { if (e.key === "Enter") { e.preventDefault(); if ((await create()) !== false) $("#modal").click(); } });
  modal("Nova tarefa", [title,
    h("div", { class: "row" }, h("span", { class: "muted" }, "Prazo"), day, hour),
    h("div", { class: "row" }, h("span", { class: "muted" }, "Agenda"), seg([["me", "Minha", "user"], ["area", "Área", "users"], ["both", "As duas"]], agenda, (v) => { agenda = v; }))],
  [["Cancelar", null, "ghost"], ["Criar", create, "primary"]]);
}

export function prop(label, ...content) {
  return h("div", { class: "prop" }, h("div", { class: "prop-l" }, label), h("div", { class: "prop-v" }, content));
}

export function quickDates(onPick, withClear = true) {
  const today = parseISO(todayISO());
  const fri = addDays(today, ((5 - today.getDay()) + 7) % 7 || 7);
  const opts = [["Hoje", todayISO()], ["Amanhã", iso(addDays(today, 1))], ["Sexta", iso(fri)], ["+1 semana", iso(addDays(today, 7))]];
  if (withClear) opts.push(["Sem data", null]);
  return h("div", { class: "quick" }, opts.map(([l, v]) => h("button", { type: "button", class: "opt", onclick: () => onPick(v) }, l)));
}

function draw(t, keepScroll = false) {
  const m = $("#modal");
  const prevScroll = keepScroll ? m.querySelector(".sheet-main")?.scrollTop : 0;
  const done = !!t.completed_at;

  // ---------- cabeçalho
  const title = h("textarea", { class: "sheet-title", rows: "1", "aria-label": "Título", maxlength: "300",
    oninput: () => { fit(); save({ title: title.value.replace(/\n/g, " ") }); },
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } } });
  title.value = t.title;
  const fit = () => { title.style.height = "auto"; title.style.height = title.scrollHeight + "px"; };
  const doneBtn = h("button", { class: "big-check" + (done ? " on" : ""), title: done ? "Reabrir" : "Concluir",
    "aria-label": done ? "Reabrir" : "Concluir", onclick: async () => {
      await flush();
      if (done) await api("POST", `/api/tasks/${t.id}/reopen`, {});
      else celebrate((await api("POST", `/api/tasks/${t.id}/complete`)).reward);
      await S.actions.refresh(true); reload();
    } }, icon("check", 18));
  const head = h("header", { class: "sheet-head" }, doneBtn, title,
    h("button", { class: "icon-btn", title: "Fechar (Esc)", "aria-label": "Fechar", onclick: closeTask }, icon("x", 18)));

  // ---------- coluna principal: anotações, checklist, etiquetas
  const notes = h("textarea", { class: "notes-in", placeholder: "Anotações, links, contexto… (salva sozinho)", oninput: () => { save({ notes: notes.value }); links.fill(notes.value); } });
  const links = linkBar();
  notes.value = t.notes;
  links.fill(t.notes);

  // comentário da conclusão: dá para escrever antes de concluir ou depois
  const comment = h("textarea", { class: "notes-in cm-in", rows: "2", maxlength: "2000", "aria-label": "Comentário ao concluir",
    placeholder: "Opcional: como foi, o que ficou pendente, onde está o arquivo…", oninput: () => save({ done_note: comment.value }) });
  comment.value = t.done_note || "";
  // fica ao lado do comentário: avisa antes, para ninguém achar que é o botão de salvar o comentário.
  // Dentro da ficha, porque o confirmBox usa o mesmo #modal e apagaria a ficha
  const finish = h("button", { type: "button", class: "btn small primary", title: "Conclui a tarefa. O comentário já se salva sozinho.", onclick: () => {
    const who = suggestedBy(t);
    cmAsk.replaceChildren(
      h("b", {}, "Concluir esta tarefa?"),
      h("span", {}, `Ela vai para Concluído${who ? ` e ${who} recebe o aviso` : ""}.${comment.value.trim() ? " O comentário já está salvo, mesmo se você deixar a tarefa aberta." : ""}`),
      h("div", { class: "cm-acts" },
        h("button", { type: "button", class: "btn small primary", onclick: () => doneBtn.click() }, icon("check", 13), "Sim, concluir"),
        h("button", { type: "button", class: "btn small ghost", onclick: () => { cmAsk.hidden = true; cmFoot.hidden = false; finish.focus(); } }, "Deixar aberta")));
    cmFoot.hidden = true; cmAsk.hidden = false;
    cmAsk.scrollIntoView({ block: "nearest" });
    cmAsk.querySelector(".ghost").focus();
  } }, icon("check", 13), "Concluir tarefa");
  const cmAsk = h("div", { class: "cm-ask", role: "alert", hidden: true });
  const cmFoot = h("div", { class: "cm-foot" }, h("small", { class: "muted" }, `Salva sozinho. ${commentHint(t)}`), done ? null : finish);

  let items = t.checklist.map((i) => ({ ...i }));
  const list = h("div", { class: "checklist" });
  const clLabel = h("div", { class: "sec-l" });
  const clFill = h("i"), clBar = h("div", { class: "bar cl-bar", "aria-hidden": "true" }, clFill);
  const saveList = () => save({ checklist: items.filter((i) => i.text.trim()) });
  const newItem = h("input", { type: "text", class: "new-item", placeholder: "Adicionar item e Enter",
    onkeydown: (e) => {
      if (e.key === "Enter" && newItem.value.trim()) {
        items.push({ text: newItem.value.trim(), done: false }); newItem.value = ""; saveList(); drawList(); newItem.focus();
      }
    } });
  function drawList() {
    list.replaceChildren(...items.map((it, idx) => {
      const txt = h("input", { type: "text", value: it.text, "aria-label": `Item ${idx + 1}`, oninput: () => { it.text = txt.value; saveList(); } });
      return h("div", { class: "item" + (it.done ? " done" : "") },
        h("input", { type: "checkbox", checked: it.done, "aria-label": "Feito", onchange: (e) => { it.done = e.target.checked; saveList(); drawList(); } }),
        txt,
        h("button", { class: "icon-btn", title: "Tirar item", "aria-label": "Tirar item", onclick: () => { items.splice(idx, 1); saveList(); drawList(); } }, icon("x", 13)));
    }), newItem);
    const n = items.filter((i) => i.done).length;
    const pct = Math.round(taskPart({ checklist: items }) * 100);
    clLabel.textContent = items.length ? `Checklist · ${n} de ${items.length} · ${pct}%` : "Checklist";
    clBar.hidden = !items.length;
    clFill.style.width = `${pct}%`;
  }
  drawList();

  let tags = t.tags.map((g) => g.name);
  const tagBox = h("div", { class: "tags-edit" });
  const tagInput = h("input", { type: "text", placeholder: "etiqueta e Enter", list: "tag-list", "aria-label": "Nova etiqueta",
    onkeydown: (e) => {
      if ((e.key === "Enter" || e.key === ",") && tagInput.value.trim()) {
        e.preventDefault();
        const v = tagInput.value.trim().replace(/^#/, "");
        if (!tags.includes(v)) { tags.push(v); save({ tags: [...tags] }, true); }
        tagInput.value = ""; drawTags(); tagInput.focus();
      } else if (e.key === "Backspace" && !tagInput.value && tags.length) {
        tags.pop(); save({ tags: [...tags] }, true); drawTags(); tagInput.focus();
      }
    } });
  const datalist = h("datalist", { id: "tag-list" }, S.tags.map((g) => h("option", { value: g.name })));
  function drawTags() {
    tagBox.replaceChildren(...tags.map((name) => {
      const g = S.tags.find((x) => x.name.toLowerCase() === name.toLowerCase()) || { name, color: "#8b93a7" };
      return tagChip(g, () => { tags = tags.filter((x) => x !== name); save({ tags: [...tags] }, true); drawTags(); });
    }), tagInput, datalist);
  }
  drawTags();

  const clips = filesBox(t);
  const main = h("div", { class: "sheet-main" },
    h("div", { class: "sec-l" }, "Anotações"), notes, links,
    clLabel, clBar, list,
    h("div", { class: "sec-l" }, "📎 Anexos"), clips,
    h("div", { class: "sec-l" }, done ? "💬 Comentário da conclusão" : "💬 Comentário ao concluir"), comment,
    cmFoot, cmAsk,
    h("div", { class: "sec-l" }, "Etiquetas"), tagBox);

  // ---------- coluna de opções
  const statusSeg = seg(S.columns.map((c) => [c.id, c.name]), t.column_id, async (v) => {
    await flush();
    const res = await api("POST", `/api/tasks/${t.id}/move`, { column_id: v, index: 0 });
    if (res.reward) celebrate(res.reward);
    await S.actions.refresh(true); reload();
  }, "Coluna");

  const dueTime = timeField({ value: t.due_time, label: "Hora da entrega", onChange: (v) => save({ due_time: v }, true) });
  const due = dateField({ value: t.due_date, label: "Prazo", onChange: (v) => { save({ due_date: v, ...(v ? {} : { due_time: null }) }, true); if (!v) dueTime.setValue(null); } });
  const plan = dateField({ value: t.plan_date, label: "Dia para fazer", onChange: (v) => save({ plan_date: v }, true) });

  // status: como está (a coluna diz quando). Concluída não tem status.
  const waitWho = h("input", { type: "text", value: t.waiting_for, placeholder: "De quem? (ex.: aprovação do gestor)",
    "aria-label": "Aguardando quem", oninput: () => save({ waiting_for: waitWho.value }) });
  const waitBox = h("div", { class: "wait-box" },
    seg(Object.entries(STATUS), t.status, async (v) => { if (v !== t.status) { save({ status: v }, true); await flush(); reload(); } }, "Status"),
    t.status === "waiting" ? waitWho : null,
    t.status_since ? h("small", { class: "muted" }, `${STATUS[t.status]} ${sinceTxt(t.status_since)}`) : null);

  // lembretes
  const now = new Date();
  const sugg = [["Em 1 h", new Date(now.getTime() + 3600e3)]];
  const tom9 = addDays(new Date(), 1); tom9.setHours(9, 0, 0, 0); sugg.push(["Amanhã 9h", tom9]);
  if (t.due_date) {
    const dd = parseISO(t.due_date);
    const before = addDays(dd, -1); before.setHours(9, 0, 0, 0);
    if (before > now) sugg.push(["Véspera 9h", before]);
    if (t.due_time) {
      const [hh, mm] = t.due_time.split(":").map(Number);
      const at = new Date(dd); at.setHours(hh, mm, 0, 0);
      const hb = new Date(at.getTime() - 3600e3);
      if (hb > now) sugg.push(["1 h antes", hb]);
    }
  }
  const local = (d) => `${iso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const addRem = async (value) => {
    await flush();
    try { await api("POST", `/api/tasks/${t.id}/reminders`, { remind_at: value }); }
    catch { return; } // o api() já avisou
    rem = null;
    toast("🔔 Lembrete marcado", fmtWhen(value), { ms: 2500, kind: "ok" });
    await S.actions.refresh(true); reload();
  };
  if (!rem || rem.id !== t.id) rem = { id: t.id, date: null, time: "09:00", touched: false };
  const rd = rem;
  const remHint = h("small", { class: "muted", "aria-live": "polite" });
  const hint = () => {
    const at = rd.date ? `${rd.date}T${rd.time || "09:00"}` : null;
    const late = at && isPast(at);
    remHint.hidden = !at;
    remHint.classList.toggle("rk-err", !!late);
    remHint.textContent = !at ? "" : late ? `${fmtWhen(at)} já passou: escolha outra hora.` : `Aperte Marcar para ${fmtWhen(at)} (ao fechar a ficha, marca sozinho).`;
  };
  const remD = dateField({ value: rd.date, label: "Dia do lembrete", placeholder: "dia", onChange: (v) => {
    rd.date = v;
    if (v && !rd.touched) { rd.time = v === todayISO() ? nextHour() : "09:00"; remT.setValue(rd.time); } // 9h de hoje já passou
    hint();
  } });
  const remT = timeField({ value: rd.time, label: "Hora do lembrete", onChange: (v) => { rd.time = v; rd.touched = !!v; hint(); } });
  rd.commit = () => { remD.commit(); remT.commit(); };
  const rems = t.reminders.filter((r) => !r.sent_at);
  const told = t.reminders.filter((r) => r.sent_at).slice(-2);
  const postpone = async (r, m) => {
    await flush();
    const at = await api("POST", `/api/reminders/${r.id}/snooze`, { minutes: m });
    const next = m === "none" ? null : at.reminders.find((x) => !x.sent_at && !t.reminders.some((o) => o.id === x.id));
    toast("Lembrete adiado", next ? `Agora avisa ${fmtWhen(next.remind_at)}.` : snoozeText("none"), { ms: 3500, kind: "ok" });
    await S.actions.refresh(true); reload();
  };
  const laterBtn = (r) => h("button", { type: "button", class: "btn small ghost", "aria-label": `Adiar o lembrete de ${fmtWhen(r.remind_at)}`, onclick: (e) => {
    const row = e.currentTarget.closest(".r");
    if (row.nextElementSibling?.classList.contains("rem-later")) { row.nextElementSibling.remove(); return; }
    row.after(h("div", { class: "quick rem-later", role: "group", "aria-label": "Adiar por" }, SNOOZE.map(([l, m]) =>
      h("button", { type: "button", class: "opt", title: m === "none" ? "Para de avisar até você marcar outra hora" : null, onclick: () => postpone(r, m) }, typeof m === "number" ? `+ ${l}` : l))));
  } }, "Adiar");
  const remBox = h("div", { class: "rem" },
    t.remind_paused && !rems.length ? h("div", { class: "rem-list" }, h("div", { class: "r" }, "🔕", h("span", {}, "Adiado sem hora"),
      h("button", { class: "icon-btn", title: "Tirar esta marca", "aria-label": "Tirar a marca de adiado sem hora", onclick: async () => {
        await api("DELETE", `/api/tasks/${t.id}/snooze`); await S.actions.refresh(true); reload();
      } }, icon("x", 13)))) : null,
    rems.length ? h("div", { class: "rem-list" }, rems.map((r) => h("div", { class: "r" }, icon("bell", 13), h("span", {}, fmtWhen(r.remind_at)), laterBtn(r),
      h("button", { class: "icon-btn", title: "Apagar lembrete", "aria-label": "Apagar lembrete", onclick: async () => {
        await api("DELETE", `/api/reminders/${r.id}`); await S.actions.refresh(true); reload();
      } }, icon("x", 13))))) : null,
    told.map((r) => h("small", { class: "muted" }, `✓ Já avisou ${fmtWhen(r.remind_at)}`)),
    h("div", { class: "quick" }, sugg.map(([l, d]) => h("button", { type: "button", class: "opt", onclick: () => addRem(local(d)) }, l))),
    h("div", { class: "row tight" }, remD, remT, h("button", { type: "button", class: "btn small", onclick: () => {
      rd.commit();
      if (!rd.date) { remD.input.focus(); toast("Escolha o dia do lembrete", null, { ms: 2000 }); return; }
      const at = `${rd.date}T${rd.time || "09:00"}`;
      if (isPast(at)) { hint(); remT.focus(); remT.select(); return; }
      addRem(at);
    } }, "Marcar")), remHint);
  rd.box = remBox;
  hint();

  const side = h("div", { class: "sheet-side" },
    prop("Coluna", statusSeg),
    done ? null : prop("Status", waitBox),
    prop("Agenda", h("div", { class: "ag-pick" }, seg([["me", "Minha", "user"], ["area", "Área", "users"], ["both", "Minha e da área"]], t.also_area ? "both" : t.agenda,
      (v) => save({ agenda: v }, true), "Agenda"),
      h("small", { class: "muted" }, "\"Minha e da área\": fica na sua agenda e aparece também no filtro Da área e para a equipe."))),
    ...[shareBox(t, reload)].filter(Boolean).map((b) => prop("Com a equipe", b)),
    prop("Prioridade", seg([[0, "Baixa"], [1, "Normal"], [2, "Alta", "flag"]], t.priority, (v) => save({ priority: v }, true), "Prioridade")),
    prop("Prazo", h("div", { class: "row tight" }, due, dueTime),
      quickDates((v) => { due.setValue(v); if (!v) dueTime.setValue(null); save({ due_date: v, ...(v ? {} : { due_time: null }) }, true); })),
    prop("Tempo", timeBox(t, async () => { await S.actions.refresh(true); reload(); })),
    prop("Dia para fazer", plan, quickDates((v) => { plan.setValue(v); save({ plan_date: v }, true); })),
    done ? null : prop("Lembrete", remBox),
    prop("Cartão", seg([["auto", "Auto"], ["s", "Pequeno"], ["m", "Médio"], ["l", "Grande"]], t.size || "auto", (v) => save({ size: v }, true), "Tamanho do cartão")),
    h("div", { class: "xp-note" }, icon("trophy", 14),
      done ? `Valeu ${t.xp} XP` : `Ao concluir: cerca de ${xpFor({ ...t, checklist: items })} XP`,
      h("span", { class: "muted" }, done ? "" : " · o Track calcula pela prioridade, prazo e checklist")));

  // ---------- rodapé
  const isNew = fresh?.id === t.id, line = fromLine?.id === t.id && !done ? fromLine : null;
  const foot = h("footer", { class: "sheet-foot" },
    isNew ? h("button", { class: "btn small ghost danger", title: "Apagar esta tarefa e voltar para a página", onclick: async () => {
      const back = fresh?.discard;
      clearTimeout(saveTimer); pending = {}; rem = null;
      await api("DELETE", `/api/tasks/${t.id}`);
      await closeTask(); back?.();
    } }, icon("trash", 14), "Descartar") : null,
    line && S.teamOn ? h("button", { class: "btn small ghost", title: "Passar para outra pessoa ou incluir mais gente", onclick: async () => { await closeTask(); line.who(); } }, "👤 Mudar quem faz") : null,
    h("button", { class: "btn small ghost", onclick: async () => { await flush(); S.actions.makeRecurring(t); } }, icon("repeat", 14), "Repetir"),
    h("button", { class: "btn small ghost", onclick: async () => {
      await flush(); const c = await api("POST", `/api/tasks/${t.id}/duplicate`); await S.actions.refresh(true); openTask(c.id);
    } }, icon("copy", 14), "Duplicar"),
    h("button", { class: "btn small ghost", onclick: async () => { await flush(); saveAsTemplate(t); } }, icon("list", 14), "Salvar como modelo"),
    isNew ? null : h("button", { class: "btn small ghost", onclick: async () => {
      await flush(); await api("POST", `/api/tasks/${t.id}/archive`, { archived: !t.archived });
      toast(t.archived ? "Tarefa restaurada" : "Tarefa arquivada", t.title, { ms: 2500 }); closeTask();
    } }, icon("archive", 14), t.archived ? "Desarquivar" : "Arquivar"),
    isNew ? null : h("button", { class: "btn small ghost danger", onclick: async () => {
      await flush();
      if (line) { await closeTask(); line.drop(); return; }
      if (!(await confirmBox("Excluir tarefa", `Excluir "${t.title}" para sempre?`, "Excluir", true))) { reload(); return; }
      pending = {}; await api("DELETE", `/api/tasks/${t.id}`); current = null; m.hidden = true; m.replaceChildren(); m.classList.remove("sheet-wrap"); await S.actions.refresh(); document.dispatchEvent(new Event("track:task-closed"));
    } }, icon("trash", 14), "Excluir"),
    h("span", { class: "meta-info muted" },
      `Criada em ${fmtStamp(t.created_at)}${t.completed_at ? ` · concluída em ${fmtStamp(t.completed_at)}` : ""}${t.recurrence_id ? " · recorrente" : ""}`),
    h("span", { id: "sheet-status", class: "muted", "aria-live": "polite" }, ""),
    !done && S.shares?.[t.share_id]?.some((p) => p.mine) ? tellBox() : null, // dividida por mim: mudar avisa os outros?
    h("button", { class: "btn primary", onclick: closeTask }, "Pronto"));

  const box = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": `Tarefa: ${t.title}` },
    head, h("div", { class: "sheet-body" }, main, side), foot);
  clips.drop(box);
  m.classList.add("sheet-wrap");
  m.replaceChildren(box);
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) closeTask(); };
  if (onKey) document.removeEventListener("keydown", onKey);
  onKey = (e) => {
    if (e.key !== "Escape") return;
    if (pickerOpen()) { closePicker(); return; }
    if (document.querySelector(".modal-box")) return;
    closeTask();
  };
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => {
    fit();
    if (keepScroll) main.scrollTop = prevScroll || 0;
    else if (isNew || t.title === "Nova tarefa") { title.focus(); title.select(); }
  });
}

function fmtStamp(s) {
  if (!s) return "";
  return `${fmtFull(s)} ${s.slice(11, 16)}`;
}
const nowStamp = () => { const d = new Date(); return `${iso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const isPast = (at) => at <= nowStamp();
function nextHour() { // próxima hora cheia de hoje (depois das 23h, 23:59)
  const x = new Date().getHours() + 1;
  return x > 23 ? "23:59" : `${String(x).padStart(2, "0")}:00`;
}
function fmtWhen(s) {
  const d = s.slice(0, 10);
  const diff = dayDiff(d);
  const day = diff === 0 ? "hoje" : diff === 1 ? "amanhã" : fmtFull(d);
  return `${day} às ${s.slice(11, 16)}`;
}
