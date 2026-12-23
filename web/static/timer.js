// Track · tempo gasto por tarefa: cronômetro (um por vez) e minutos lançados à mão.
// O servidor guarda cada trecho em time_log; a tarefa traz time_spent (segundos fechados)
// e timer_on (início do trecho ligado). Aqui só soma o trecho ligado para mostrar ao vivo.
import { S, api, h, $, toast, icon } from "./core.js";

const since = (iso) => (iso ? Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000) : 0);
export const liveSpent = (t) => (t.time_spent || 0) + since(t.timer_on);

export function fmtDur(sec, clock = false) {
  sec = Math.floor(sec || 0);
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  if (clock) return `${hh ? hh + ":" : ""}${String(mm).padStart(hh ? 2 : 1, "0")}:${String(ss).padStart(2, "0")}`;
  if (sec < 60) return sec ? "menos de 1 min" : "0 min";
  if (!hh) return `${mm} min`;
  return mm ? `${hh}h ${String(mm).padStart(2, "0")}` : `${hh}h`;
}

export async function startTimer(id) {
  try {
    const prev = S.timer;
    await api("POST", `/api/tasks/${id}/timer`);
    if (prev && prev.task_id !== id) toast("⏱️ Cronômetro trocado", `Parei "${prev.title}" e liguei este.`, { ms: 3000 });
  } catch (e) { toast("Não ligou", e.message, { kind: "err" }); }
  await S.actions.refresh(true);
}
export async function stopTimer() {
  await api("POST", "/api/timer/stop");
  await S.actions.refresh(true);
}

// ------------------------------------------------------------ chip no topo (aparece só com cronômetro ligado)
let tick = null;
export function renderTimerChip() {
  let chip = $("#timer-chip");
  const t = S.timer;
  if (!t) { chip?.remove(); clearInterval(tick); tick = null; return; }
  if (!chip) {
    chip = h("div", { id: "timer-chip", class: "timer-chip", role: "group", "aria-label": "Cronômetro ligado" });
    $(".top-tools")?.prepend(chip);
  }
  const clock = h("b", { class: "tc-clock" });
  const upd = () => {
    const task = S.tasks.find((x) => x.id === t.task_id);
    clock.textContent = fmtDur((task?.time_spent || 0) + since(t.started_at), true);
  };
  chip.replaceChildren(
    h("button", { type: "button", class: "tc-open", title: `Abrir "${t.title}"`, onclick: () => S.actions.openTask(t.task_id) },
      h("span", { class: "tc-dot", "aria-hidden": "true" }), clock, h("span", { class: "tc-title" }, t.title)),
    h("button", { type: "button", class: "tc-stop", title: "Parar o cronômetro", "aria-label": "Parar o cronômetro", onclick: stopTimer },
      h("i", { "aria-hidden": "true" })));
  upd();
  clearInterval(tick);
  tick = setInterval(() => { if (!chip.isConnected) { clearInterval(tick); return; } upd(); }, 1000);
}

// ------------------------------------------------------------ bloco "Tempo" da ficha
export function timeBox(t, after) {
  const on = !!t.timer_on;
  const total = h("b", { class: "tb-total" });
  const upd = () => { total.textContent = fmtDur(liveSpent(t), on); };
  upd();
  if (on) {
    const iv = setInterval(() => { if (!total.isConnected) { clearInterval(iv); return; } upd(); }, 1000);
  }
  const add = async (min) => { await api("POST", `/api/tasks/${t.id}/time`, { minutes: min }); await after(); };
  const list = h("div", { class: "tb-list", hidden: true });
  const showList = async () => {
    if (!list.hidden) { list.hidden = true; return; }
    const rows = await api("GET", `/api/tasks/${t.id}/time`);
    list.replaceChildren(...(rows.length ? rows.map((r) => h("div", { class: "tb-row" },
      h("span", {}, r.ended_at ? `${r.started_at.slice(8, 10)}/${r.started_at.slice(5, 7)} ${r.started_at === r.ended_at ? "lançado à mão" : `${r.started_at.slice(11, 16)}–${r.ended_at.slice(11, 16)}`}` : "ligado agora"),
      h("b", {}, r.ended_at ? fmtDur(r.seconds) : "…"),
      r.ended_at ? h("button", { type: "button", class: "icon-btn", title: "Apagar este registro", "aria-label": "Apagar este registro",
        onclick: async () => { await api("DELETE", `/api/time/${r.id}`); await after(); } }, icon("x", 12)) : h("span"))) : [h("small", { class: "muted" }, "Nada registrado ainda.")]));
    list.hidden = false;
  };
  const done = !!t.completed_at;
  return h("div", { class: "tb" + (on ? " on" : "") },
    h("div", { class: "row tight" }, icon("clock", 14), total,
      done ? null : h("button", { type: "button", class: "btn small" + (on ? "" : " primary"),
        onclick: async () => { on ? await stopTimer() : await startTimer(t.id); await after(); } }, on ? "⏸ Parar" : "▶ Iniciar")),
    h("div", { class: "quick" }, [[15, "+15 min"], [30, "+30 min"], [60, "+1 h"]].map(([m, l]) =>
      h("button", { type: "button", class: "opt", title: `Lançar ${l.slice(1)} feitos sem cronômetro`, onclick: () => add(m) }, l)),
      h("button", { type: "button", class: "opt ghost", onclick: showList }, "Registros")),
    list);
}
