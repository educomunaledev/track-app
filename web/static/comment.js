// Track · comentário da conclusão (tasks.done_note): opcional, escrito ao concluir ou depois.
// Se a tarefa foi sugerida por alguém da equipe, o comentário vai junto com o aviso (team.py, check_done).
import { S, api, h, modal, toast, celebrate } from "./core.js";
import { track } from "./undo.js";

/** Quem sugeriu esta tarefa ("" = nasceu aqui). */
export const suggestedBy = (t) => S.suggested?.[t.id] || "";
/** Vai para o chamado na lista (listweb.py): ligado, e concluída depois de ligar. */
const toList = (t) => !!(S.tickets?.[t.id] && S.ticketTab && S.settings.tickets_write && (!t.completed_at || t.completed_at >= (S.settings.tickets_write_since || "9")));
export const commentHint = (t) => (suggestedBy(t) ? `${suggestedBy(t)} sugeriu esta tarefa e recebe o comentário quando você concluir.${toList(t) ? ` Vai também para o chamado no ${S.ticketTab}.` : ""}`
  : toList(t) ? `Vai também para o chamado no ${S.ticketTab}, nos comentários. Quem vê a lista lê.`
    : "Fica guardado com a tarefa, só para você.");
export const commentLabel = (t) => (!t.completed_at ? "Concluir com comentário…" : t.done_note ? "Editar o comentário…" : "Adicionar comentário…");

/** Aberta: conclui com o comentário. Já concluída: só grava o comentário. */
export function commentSheet(t, after = null) {
  const done = !!t.completed_at;
  const inp = h("textarea", { class: "notes-in cm-in", maxlength: "2000", rows: "4", "aria-label": "Comentário", placeholder: "Como foi, o que ficou pendente, onde está o arquivo…" });
  inp.value = t.done_note || "";
  const go = async () => {
    const note = inp.value.trim();
    try {
      if (note !== (t.done_note || "")) await api("PATCH", `/api/tasks/${t.id}`, { done_note: note });
      if (!done) await track("concluir", [t.id], async () => celebrate((await api("POST", `/api/tasks/${t.id}/complete`)).reward));
      else await S.actions.refresh(true);
    } catch { return false; } // o api() já avisou
    if (done) toast(note ? "💬 Comentário salvo" : "Comentário apagado", suggestedBy(t) && note ? `${suggestedBy(t)} recebe em instantes.` : toList(t) ? `Muda também no ${S.ticketTab} em instantes.` : null, { kind: "ok", ms: 2500 });
    after?.();
  };
  const close = modal(done ? "💬 Comentário" : "✅ Concluir com comentário", h("div", { class: "cm-box" }, h("b", {}, t.title), inp, h("small", { class: "muted" }, commentHint(t))),
    [["Cancelar", () => {}, "ghost"], [done ? "Salvar" : "Concluir", go, "primary"]]);
  inp.addEventListener("keydown", async (e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); if ((await go()) !== false) close(); } });
}

/** Depois de concluir uma tarefa sugerida: lembra que dá para mandar um comentário. */
export function offerComment(t) {
  if (!suggestedBy(t) || t.done_note) return;
  toast(`🏁 ${suggestedBy(t)} recebe o aviso`, "Quer mandar um comentário junto?", { ms: 9000, kind: "ok",
    actions: [["💬 Comentar", () => commentSheet({ ...t, completed_at: "x" })]] });
}
