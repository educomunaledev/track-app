// Track · demandas recorrentes (ficam dentro do Calendário).
import { S, api, h, toast, modal, confirmBox, todayISO, parseISO, DOW, icon, seg, dateField, timeField, fmtFull } from "./core.js";

const FREQ = [
  ["daily", "Todo dia / a cada N dias"], ["weekdays", "Dias úteis (seg a sex)"], ["weekly", "Semanal"],
  ["monthly", "Mensal (dia do mês)"], ["monthly_business", "Mensal (dia útil)"],
  ["monthly_nth", "Mensal (ex.: 1ª segunda)"], ["yearly", "Anual"],
];

// Lista compacta para a lateral do calendário
export async function recurrenceList(onChange) {
  const list = await api("GET", "/api/recurrences");
  const wrap = h("div", { class: "rec-side" },
    h("button", { class: "btn small primary", onclick: () => editRecurrence(null, null, onChange) }, icon("plus", 13), "Nova recorrente"));
  if (!list.length) {
    wrap.append(h("p", { class: "muted small" }, "Nada se repetindo ainda. Ex.: relatório toda segunda, fechamento no último dia útil do mês."));
    return wrap;
  }
  for (const r of list) {
    wrap.append(h("div", { class: "rec-item" + (r.active ? "" : " off"), "data-layer": `rec_${r.agenda || "me"}` },
      h("div", { class: "rec-top" },
        h("button", { class: "rec-title", title: "Editar", onclick: () => editRecurrence(r, null, onChange) }, r.title),
        h("label", { class: "switch", title: r.active ? "Pausar" : "Ativar" },
          h("input", { type: "checkbox", checked: !!r.active, "aria-label": r.active ? `Pausar ${r.title}` : `Ativar ${r.title}`, onchange: async (e) => {
            await api("PATCH", `/api/recurrences/${r.id}`, { active: e.target.checked });
            await S.actions.refresh(true); onChange?.();
          } }))),
      h("small", {}, `${r.rule_text}${r.due_time ? ` às ${r.due_time}` : ""}`),
      h("small", { class: "muted" }, r.active ? (r.next_date ? `Próxima: ${fmtFull(r.next_date)}` : "Sem próximas datas") : "Pausada",
        ` · ${r.agenda === "area" ? "área" : "minha"}`)));
  }
  return wrap;
}

export function editRecurrence(r, fromTask, onChange) {
  const isNew = !r;
  const base = r || {
    title: fromTask?.title || "", notes: fromTask?.notes || "", priority: fromTask?.priority ?? 1,
    agenda: fromTask?.agenda || (S.agendaFilter === "area" ? "area" : "me"),
    due_time: fromTask?.due_time || "", lead_days: null, start_date: fromTask?.due_date || todayISO(),
    tags: fromTask?.tags?.map((g) => g.name) || [], checklist: fromTask?.checklist || [],
    rule: { freq: "weekly", interval: 1, weekdays: [((fromTask?.due_date ? parseISO(fromTask.due_date) : new Date()).getDay() + 6) % 7] },
  };
  const rule = { interval: 1, weekdays: [0], day: 1, nth: 1, weekday: 0, ...base.rule };
  const st = { agenda: base.agenda || "me", priority: base.priority ?? 1, start: base.start_date, time: base.due_time || null };
  const title = h("input", { type: "text", value: base.title, placeholder: "Ex.: Enviar relatório semanal" });
  const freq = h("select", { "aria-label": "Como repete", onchange: () => { rule.freq = freq.value; drawRule(); } },
    FREQ.map(([v, l]) => h("option", { value: v, selected: v === rule.freq }, l)));
  const ruleBox = h("div", { class: "field" });
  const preview = h("div", { class: "preview-dates" });
  const start = dateField({ value: st.start, label: "A partir de", onChange: (v) => { st.start = v || todayISO(); updatePreview(); } });
  const time = timeField({ value: st.time, label: "Horário", onChange: (v) => { st.time = v; } });
  const lead = h("input", { type: "number", min: "0", max: "60", value: "", style: { width: "70px" }, "aria-label": "Dias antes",
    oninput: () => { leadSet = true; } });
  let leadSet = base.lead_days !== null;  // não mexeu: acompanha o tipo de repetição
  if (leadSet) lead.value = String(base.lead_days);
  const leadL = h("label", {}), leadTip = h("small", { class: "muted" });
  // espaçada (mesma conta de store._rec_spaced): a próxima fica no Radar e vai para Pendente perto do dia
  const spaced = () => (rule.freq === "daily" ? rule.interval > 3
    : rule.freq === "weekly" ? rule.interval > 1 || rule.weekdays.length <= 3 : rule.freq !== "weekdays");
  function drawLead() {
    const s = spaced();
    if (!leadSet) lead.value = s ? "2" : "0";
    leadL.textContent = s ? "Vai para Pendente" : "Aparecer no quadro";
    leadTip.textContent = s ? "Antes disso a próxima fica no Radar (até 45 dias antes). No dia, aparece em Hoje." : "Repete quase todo dia: só entra no Quadro na data.";
  }
  const tags = h("input", { type: "text", value: (base.tags || []).join(", "), placeholder: "financeiro, cliente-x" });
  const adjust = h("select", { "aria-label": "Fim de semana", onchange: () => { rule.adjust = adjust.value || undefined; updatePreview(); } },
    h("option", { value: "" }, "mantém a data"), h("option", { value: "before", selected: rule.adjust === "before" }, "antecipa para sexta"),
    h("option", { value: "after", selected: rule.adjust === "after" }, "adia para segunda"));

  function num(key, min, max, label) {
    const i = h("input", { type: "number", min, max, value: String(rule[key]), style: { width: "70px" },
      oninput: () => { rule[key] = Number(i.value); updatePreview(); } });
    return h("div", { class: "row tight" }, label[0], i, label[1] || "");
  }
  function drawRule() {
    const parts = [];
    if (rule.freq === "daily") parts.push(num("interval", 1, 366, ["A cada", "dia(s)"]));
    if (rule.freq === "weekly") {
      parts.push(num("interval", 1, 52, ["A cada", "semana(s), em:"]));
      const pick = h("div", { class: "wd-pick" });
      // i = dia no padrão do Python (0 = segunda); a tela mostra começando no domingo
      const drawPick = () => pick.replaceChildren(...[[6, "D"], [0, "S"], [1, "T"], [2, "Q"], [3, "Q"], [4, "S"], [5, "S"]].map(([i, l]) =>
        h("button", { type: "button", class: rule.weekdays.includes(i) ? "on" : "", title: DOW[(i + 1) % 7], "aria-pressed": String(rule.weekdays.includes(i)),
          onclick: () => {
            rule.weekdays = rule.weekdays.includes(i) ? rule.weekdays.filter((x) => x !== i) : [...rule.weekdays, i].sort();
            drawPick(); updatePreview();
          } }, l)));
      drawPick(); parts.push(pick);
    }
    if (rule.freq === "monthly") {
      parts.push(num("interval", 1, 12, ["A cada", "mês(es)"]));
      parts.push(num("day", 1, 31, ["No dia", "(31 = último dia)"]));
    }
    if (rule.freq === "monthly_business") {
      const sel = h("select", { onchange: () => { rule.nth = Number(sel.value); updatePreview(); } },
        [...Array.from({ length: 10 }, (_, i) => [i + 1, `${i + 1}º dia útil`]), [-1, "Último dia útil"]].map(([v, l]) =>
          h("option", { value: v, selected: v === rule.nth }, l)));
      parts.push(sel);
    }
    if (rule.freq === "monthly_nth") {
      const n = h("select", { onchange: () => { rule.nth = Number(n.value); updatePreview(); } },
        [[1, "1ª"], [2, "2ª"], [3, "3ª"], [4, "4ª"], [-1, "Última"]].map(([v, l]) => h("option", { value: v, selected: v === rule.nth }, l)));
      const w = h("select", { onchange: () => { rule.weekday = Number(w.value); updatePreview(); } },
        ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"].map((l, i) => h("option", { value: i, selected: i === rule.weekday }, l)));
      parts.push(h("div", { class: "row tight" }, n, w, "do mês"));
    }
    if (["monthly", "monthly_nth", "yearly"].includes(rule.freq)) parts.push(h("div", { class: "row tight" }, "Se cair no fim de semana,", adjust));
    if (rule.freq === "yearly") parts.push(h("small", { class: "muted" }, "Repete todo ano no dia e mês do início."));
    ruleBox.replaceChildren(h("label", {}, "Como repete"), freq, ...parts);
    updatePreview();
  }
  let pv;
  function cleanRule() {
    const out = { freq: rule.freq };
    if (["daily", "weekly", "monthly"].includes(rule.freq)) out.interval = rule.interval;
    if (rule.freq === "weekly") out.weekdays = rule.weekdays;
    if (rule.freq === "monthly") out.day = rule.day;
    if (["monthly_business", "monthly_nth"].includes(rule.freq)) out.nth = rule.nth;
    if (rule.freq === "monthly_nth") out.weekday = rule.weekday;
    if (rule.adjust) out.adjust = rule.adjust;
    if (rule.skip?.length) out.skip = rule.skip; // datas excluídas no Calendário continuam excluídas
    return out;
  }
  function updatePreview() {
    drawLead();
    clearTimeout(pv);
    pv = setTimeout(async () => {
      try {
        const res = await fetch("/api/recurrences/preview", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rule: cleanRule(), start_date: st.start }) });
        const d = await res.json();
        if (!res.ok) { preview.replaceChildren(h("span", { style: { color: "var(--bad)" } }, d.detail)); return; }
        preview.replaceChildren(h("b", { style: { width: "100%" } }, d.text), ...d.dates.map((x) =>
          h("span", { class: "chip" }, `${DOW[parseISO(x).getDay()]} ${fmtFull(x).slice(0, 5)}`)));
      } catch { /* ignora */ }
    }, 200);
  }
  drawRule();
  const body = [
    h("div", { class: "field" }, h("label", {}, "Tarefa"), title),
    h("div", { class: "row" },
      h("div", { class: "field" }, h("label", {}, "Agenda"), seg([["me", "Minha", "user"], ["area", "Da área", "users"]], st.agenda, (v) => { st.agenda = v; })),
      h("div", { class: "field" }, h("label", {}, "Prioridade"), seg([[0, "Baixa"], [1, "Normal"], [2, "Alta"]], st.priority, (v) => { st.priority = v; }))),
    ruleBox,
    h("div", { class: "field" }, h("label", {}, "Próximas datas"), preview),
    h("div", { class: "row" },
      h("div", { class: "field" }, h("label", {}, "A partir de"), start),
      h("div", { class: "field" }, h("label", {}, "Horário (opcional)"), time),
      h("div", { class: "field" }, leadL, h("div", { class: "row tight" }, lead, "dia(s) antes"))),
    leadTip,
    h("div", { class: "field" }, h("label", {}, "Etiquetas (separe por vírgula)"), tags),
  ];
  const buttons = [];
  if (!isNew) {
    buttons.push(["Excluir", async () => {
      const ok = await confirmBox("Excluir recorrente", `Excluir "${r.title}"? As tarefas já criadas continuam no quadro.`, "Excluir", true);
      if (ok) { await api("DELETE", `/api/recurrences/${r.id}`); await S.actions.refresh(true); onChange?.(); }
    }, "ghost danger"]);
  }
  buttons.push(["Cancelar", null, "ghost"]);
  buttons.push([isNew ? "Criar" : "Salvar", async () => {
    const payload = {
      title: title.value, rule: cleanRule(), start_date: st.start, due_time: st.time || null,
      lead_days: Number(lead.value || 0), priority: st.priority, agenda: st.agenda,
      tags: tags.value.split(",").map((x) => x.trim()).filter(Boolean),
    };
    if (!payload.title.trim()) { title.focus(); return false; }
    if (isNew) Object.assign(payload, { checklist: base.checklist, notes: base.notes });
    if (fromTask?.id) payload.task_id = fromTask.id; // este cartão vira a primeira vez (não nasce outro)
    try {
      if (isNew) await api("POST", "/api/recurrences", payload);
      else await api("PATCH", `/api/recurrences/${r.id}`, payload);
    } catch { return false; }
    toast("Recorrência salva", fromTask ? "Este cartão já ficou com a próxima data e anda sozinho até o dia." : spaced() ? "A próxima já aparece no Quadro e anda sozinha até o dia." : "As tarefas aparecem no Quadro na data certa.", { kind: "ok" });
    await S.actions.refresh(true);
    onChange?.();
  }, "primary"]);
  modal(isNew ? "Nova demanda recorrente" : "Editar recorrente", body, buttons);
}
