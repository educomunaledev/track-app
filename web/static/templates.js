// Track · modelos de tarefa: tarefas que se repetem com o mesmo checklist (sem data fixa).
// Usar = cria a tarefa já pronta (prazo = hoje + N dias úteis); gerenciar em Configurações › Modelos.
import { S, api, h, toast, modal, seg, confirmBox } from "./core.js";

let pop = null;
const closePop = () => { pop?.remove(); pop = null; document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc, true); };
const outside = (e) => { if (pop && !pop.contains(e.target)) closePop(); };
const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); closePop(); } };

function summary(d) {
  const bits = [];
  if (d.checklist?.length) bits.push(`${d.checklist.length} ${d.checklist.length === 1 ? "item" : "itens"} no checklist`);
  if (d.due_in != null) bits.push(d.due_in ? `prazo em ${d.due_in} ${d.due_in === 1 ? "dia" : "dias"}` : "prazo hoje");
  if (d.priority === 2) bits.push("prioridade alta");
  if (d.agenda === "area") bits.push("da área");
  if (d.today) bits.push("entra em Hoje");
  if (d.radar) bits.push("vai para o Radar");
  return bits.join(" · ") || "sem detalhes";
}

export async function useTemplate(tpl) {
  try {
    const t = await api("POST", `/api/templates/${tpl.id}/use`, {});
    toast(`${tpl.icon} Tarefa criada do modelo`, t.title, { kind: "ok", ms: 2500 });
    await S.actions.refresh();
    S.actions.openTask(t.id);
  } catch (e) { toast("Não deu para usar o modelo", e.message, { kind: "err" }); }
}

// menu ao lado do campo de nova tarefa
export async function templateMenu(anchor) {
  if (pop) { closePop(); return; }
  const list = await api("GET", "/api/templates").catch(() => []);
  pop = h("div", { class: "menu tpl-menu", role: "menu", "aria-label": "Modelos de tarefa" },
    list.length ? list.map((t) => h("button", { type: "button", role: "menuitem", title: summary(t.data),
      onclick: () => { closePop(); useTemplate(t); } }, h("span", { class: "em" }, t.icon), h("span", { class: "tpl-n" }, h("b", {}, t.name), h("small", {}, summary(t.data)))))
      : h("p", { class: "muted tpl-empty" }, "Nenhum modelo ainda. Abra uma tarefa e use \"Salvar como modelo\"."),
    h("hr"),
    h("button", { type: "button", role: "menuitem", onclick: () => { closePop(); editTemplate(null); } }, h("span", { class: "em" }, "➕"), "Novo modelo"),
    h("button", { type: "button", role: "menuitem", onclick: () => { closePop(); S.actions.openSettings("templates"); } }, h("span", { class: "em" }, "⚙️"), "Gerenciar modelos"));
  document.body.append(pop);
  const r = anchor.getBoundingClientRect(), m = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8))}px`;
  pop.style.top = `${r.bottom + 4 + m.height > innerHeight - 8 ? Math.max(8, r.top - m.height - 4) : r.bottom + 4}px`;
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", esc, true); }, 0);
  pop.addEventListener("keydown", (e) => {
    const b = [...pop.querySelectorAll("button")], i = b.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
  });
  pop.querySelector("button")?.focus();
}

export async function saveAsTemplate(task) {
  const name = h("input", { type: "text", value: task.title, maxlength: 80, "aria-label": "Nome do modelo", style: { width: "100%" } });
  modal("📋 Salvar como modelo", [
    h("p", { class: "muted", style: { margin: "0 0 8px" } }, "Guarda título, anotações, checklist (desmarcado), etiquetas, prioridade e agenda. O prazo vira \"N dias depois de criar\"."),
    name,
  ], [["Cancelar", null, "ghost"], ["Salvar", async () => {
    try {
      const t = await api("POST", `/api/tasks/${task.id}/template`, { name: name.value.trim() });
      toast("📋 Modelo salvo", `"${t.name}". Use pelo botão Modelos no Quadro.`, { kind: "ok" });
    } catch (e) { toast("Não salvou", e.message, { kind: "err" }); return false; }
  }, "primary"]]);
  setTimeout(() => name.select(), 40);
}

// janela de edição (novo ou existente)
export function editTemplate(tpl, after) {
  const d = tpl?.data || { title: "", priority: 1, agenda: "me", checklist: [] };
  const f = (label, el, help) => h("label", { class: "tpl-f" }, h("span", {}, label), el, help ? h("small", { class: "muted" }, help) : null);
  const name = h("input", { type: "text", value: tpl?.name || "", maxlength: 80, placeholder: "Ex.: Fechamento do mês" });
  const iconIn = h("input", { type: "text", value: tpl?.icon || "📋", maxlength: 4, class: "tpl-icon", "aria-label": "Ícone" });
  const title = h("input", { type: "text", value: d.title || "", maxlength: 300, placeholder: "Título da tarefa criada" });
  const notes = h("textarea", { rows: 2, placeholder: "Anotações (opcional)" }); notes.value = d.notes || "";
  const check = h("textarea", { rows: 5, placeholder: "Um item por linha" }); check.value = (d.checklist || []).map((i) => i.text).join("\n");
  const tags = h("input", { type: "text", value: (d.tags || []).join(", "), placeholder: "separe por vírgula" });
  const dueIn = h("input", { type: "number", min: 0, max: 365, value: d.due_in ?? "", placeholder: "sem prazo", class: "tpl-num" });
  let prio = d.priority ?? 1, agenda = d.agenda || "me";
  const today = h("input", { type: "checkbox", checked: !!d.today });
  const radar = h("input", { type: "checkbox", checked: !!d.radar });
  modal(tpl ? `${tpl.icon} Editar modelo` : "📋 Novo modelo", [
    h("div", { class: "tpl-form" },
      h("div", { class: "row tight" }, f("Ícone", iconIn), f("Nome do modelo", name)),
      f("Título da tarefa", title),
      f("Checklist", check),
      f("Anotações", notes),
      h("div", { class: "row tight" },
        f("Prazo", h("div", { class: "row tight" }, dueIn, h("span", { class: "muted" }, "dias depois de criar")), "Cai sempre em dia útil."),
        f("Etiquetas", tags)),
      h("div", { class: "row tight tpl-segs" },
        f("Prioridade", seg([[0, "Baixa"], [1, "Normal"], [2, "Alta", "flag"]], prio, (v) => { prio = v; }, "Prioridade")),
        f("Agenda", seg([["me", "Minha", "user"], ["area", "Área", "users"]], agenda, (v) => { agenda = v; }, "Agenda"))),
      h("div", { class: "row tight" },
        h("label", { class: "tpl-ck" }, today, "Já entra em Hoje"),
        h("label", { class: "tpl-ck" }, radar, "Vai para o Radar"))),
  ], [["Cancelar", null, "ghost"], ["Salvar", async () => {
    const body = { name: name.value.trim(), icon: iconIn.value.trim() || "📋", data: {
      title: title.value.trim(), notes: notes.value, priority: prio, agenda,
      checklist: check.value.split("\n").map((x) => x.trim()).filter(Boolean).map((text) => ({ text })),
      tags: tags.value.split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean),
      due_in: dueIn.value === "" ? null : Number(dueIn.value), today: today.checked, radar: radar.checked } };
    if (!body.data.title) { title.focus(); toast("Falta o título da tarefa", null, { kind: "err" }); return false; }
    try {
      await api(tpl ? "PATCH" : "POST", tpl ? `/api/templates/${tpl.id}` : "/api/templates", body);
      toast("📋 Modelo salvo", body.name || body.data.title, { kind: "ok", ms: 2000 });
      after?.();
    } catch (e) { toast("Não salvou", e.message, { kind: "err" }); return false; }
  }, "primary"]]);
  setTimeout(() => (tpl ? title : name).focus(), 40);
}

// Configurações › Modelos
export async function templatesPane(redraw) {
  const list = await api("GET", "/api/templates");
  return [
    h("div", { class: "set-note" }, "📋 Modelos são tarefas prontas para o que se repete sem data certa (pedido de dados, fechamento, onboarding…). Para o que tem data fixa, use Repetir."),
    list.length ? h("div", { class: "set-group" }, list.map((t) => h("div", { class: "set-row" },
      h("div", { class: "set-txt" }, h("b", {}, `${t.icon} ${t.name}`), h("small", {}, `${summary(t.data)}${t.used ? ` · usado ${t.used}x` : ""}`)),
      h("div", { class: "row tight" },
        h("button", { class: "btn small", type: "button", onclick: () => useTemplate(t) }, "Usar"),
        h("button", { class: "btn small ghost", type: "button", onclick: () => editTemplate(t, redraw) }, "Editar"),
        h("button", { class: "btn small ghost danger", type: "button", onclick: async () => {
          if (!(await confirmBox("Remover modelo", `Remover o modelo "${t.name}"? As tarefas já criadas com ele ficam.`, "Remover", true))) return;
          await api("DELETE", `/api/templates/${t.id}`); redraw();
        } }, "Remover")))))
      : h("div", { class: "set-empty" }, "Nenhum modelo. Crie um aqui ou abra uma tarefa e use \"Salvar como modelo\"."),
    h("button", { class: "btn primary", type: "button", style: { marginTop: "10px" }, onclick: () => editTemplate(null, redraw) }, "➕ Novo modelo"),
  ];
}
