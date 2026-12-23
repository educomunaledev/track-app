// Track · compartilhar uma demanda com colegas (team.py: share_task). Cada um fica com a própria
// tarefa e só entra no quadro depois do aceite; aqui se escolhe quem participa e, se quiser, quem
// faz cada item do checklist. A situação de cada um vem em S.shares (sem esperar a rede).
import { S, api, h, modal, toast, confirmBox, seg, STATUS } from "./core.js";

const ST = { pending: ["⏳", "Aguardando resposta"], later: ["⏰", "Vai ver depois"], accepted: ["✅", "Aceitou"], declined: ["✖", "Recusou"],
  done: ["🏁", "Concluiu"], removed: ["🗑️", "Tirou do quadro"], unknown: ["👤", "Participa"],
  todo: ["○", STATUS.todo], doing: ["▶", STATUS.doing], waiting: ["⏸", STATUS.waiting], finishing: ["◕", STATUS.finishing] };
const stText = (p) => {
  const [ic, txt] = ST[p.state] || ST.unknown;
  return `${ic} ${txt}${p.check && p.state !== "done" ? ` · ☑ ${p.check[0]}/${p.check[1]}` : ""}${p.reason ? ` ("${p.reason}")` : ""}`;
};
export const groupOf = (t) => (t.share_id && S.shares?.[t.share_id]) || null;
export const canShare = (t) => {
  const g = groupOf(t);
  return S.teamOn && !t.completed_at && (!t.share_id || !g || g.some((p) => p.mine));
};
const inIt = (g) => g.filter((p) => p.state !== "declined");

// etiqueta do cartão: quantos já concluíram
export function sharePill(t) {
  const g = groupOf(t);
  if (!g) return null;
  const on = inIt(g), done = on.filter((p) => p.state === "done").length;
  return h("span", { class: "pill share" + (done === on.length ? " ok" : ""),
    title: "Demanda compartilhada\n" + g.map((p) => `${p.me ? "Você" : p.nick}: ${stText(p)}`).join("\n") }, `👥 ${done}/${on.length}`);
}

// bloco da ficha da tarefa
export function shareBox(t, after) {
  const g = groupOf(t);
  if (!g && !canShare(t)) return null;
  return h("div", { class: "sh-box" },
    g ? h("ul", { class: "sh-list" }, g.map((p) => h("li", { class: "st-" + p.state },
      h("b", {}, p.me ? "Você" : p.nick), h("small", {}, stText(p)),
      p.mine && ["pending", "later", "declined"].includes(p.state) ? h("button", { class: "icon-btn", title: p.state === "declined" ? "Tirar da lista" : "Cancelar o convite",
        "aria-label": `${p.state === "declined" ? "Tirar da lista" : "Cancelar o convite de"} ${p.nick}`, onclick: async () => {
          if (p.state !== "declined" && !(await confirmBox("Cancelar o convite?", `${p.nick} deixa de ver o pedido desta demanda.`, "Cancelar o convite"))) { after?.(); return; }
          try { await api("DELETE", `/api/tasks/${t.id}/share/${p.id}`); } catch { /* o api() já avisou */ }
          await S.actions.refresh(true); after?.();
        } }, "✕") : null))) : null,
    // o que eu escrever nas Anotações vai para quem participa, mesmo depois de enviado
    g?.some((p) => p.mine) && !t.completed_at ? h("label", { class: "sh-notes", title: "As anotações que a pessoa escrever na tarefa dela continuam só dela" },
      h("input", { type: "checkbox", checked: !!g.find((p) => p.me)?.notes, onchange: async (e) => {
        const on = e.target.checked;
        try { await api("POST", `/api/tasks/${t.id}/share/notes`, { on }); } catch { e.target.checked = !on; return; }
        toast(on ? "📝 Anotações vão junto" : "Anotações só suas", on ? "Quem participa recebe o que está escrito e o que você mudar." : "O que já foi enviado continua com as pessoas.", { ms: 4000, kind: "ok" });
        await S.actions.refresh(true);
      } }), " Mandar minhas anotações para quem participa") : null,
    canShare(t) ? h("button", { class: "btn small", onclick: () => shareSheet(t, after) }, g ? "＋ Incluir mais gente" : "👥 Compartilhar ou dividir…") : null,
    g && !canShare(t) && !t.completed_at ? h("small", { class: "muted" }, "Quem compartilhou cuida do título, do prazo e de quem participa.") : null);
}

export async function shareSheet(t, after = null) {
  let people;
  try { people = await api("GET", "/api/team/people"); } catch { return; }
  const inside = new Set((groupOf(t) || []).filter((p) => p.state !== "declined").map((p) => p.id));
  people = people.filter((p) => !inside.has(p.id));
  if (!people.length) {
    modal("👥 Compartilhar demanda", h("p", { style: { margin: 0 } }, inside.size ? "Todos da equipe já estão nesta demanda." : "Ainda não há colegas na sua equipe. Convide pelo Ranking."), [["Fechar", () => { after?.(); }, "primary"]], after);
    return;
  }
  const items = t.checklist.filter((i) => !i.done && i.text.trim()).map((i) => i.text);
  const picked = new Set(), owner = {}; // texto do item → id ("" = eu)
  let mode = "all";
  const notes = h("input", { type: "checkbox", checked: groupOf(t)?.some((p) => p.mine) ? !!groupOf(t).find((p) => p.me)?.notes : true });
  const parts = h("div", { class: "sh-parts" });
  const names = Object.fromEntries(people.map((p) => [p.id, p.nick]));
  function drawParts() {
    if (!items.length) {
      parts.replaceChildren(h("small", { class: "muted" }, "Cada um recebe a demanda inteira. Para dividir em partes, crie antes um checklist na tarefa: aí você escolhe quem faz cada item."));
      return;
    }
    parts.replaceChildren(
      seg([["all", "Todos fazem tudo"], ["split", "Dividir o checklist"]], mode, (v) => { mode = v; drawParts(); }, "Como dividir"),
      mode === "all" ? h("small", { class: "muted" }, "Cada um recebe a demanda com o checklist inteiro.")
        : h("div", { class: "sh-split" }, !picked.size ? h("small", { class: "muted" }, "Escolha acima quem participa.") : items.map((x) => {
          if (owner[x] && !picked.has(owner[x])) owner[x] = "";
          return h("label", {}, h("span", {}, x),
            h("select", { "aria-label": `Quem faz: ${x}`, onchange: (e) => { owner[x] = e.target.value; } },
              [["", "Eu"], ...[...picked].map((id) => [id, names[id]])].map(([v, n]) => h("option", { value: v, selected: (owner[x] || "") === v }, n))));
        })));
  }
  drawParts();
  const body = h("div", { class: "sh" },
    h("p", { class: "muted" }, "A demanda já aparece no Quadro de cada pessoa, para ela aceitar ou recusar."),
    h("div", { class: "sh-people", role: "group", "aria-label": "Quem participa" }, people.map((p) => {
      const b = h("button", { type: "button", class: "rk-pchip", "aria-pressed": "false", onclick: () => {
        const on = !picked.has(p.id);
        if (on) picked.add(p.id); else picked.delete(p.id);
        b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); drawParts();
      } }, p.nick);
      return b;
    })),
    parts,
    h("label", { class: "sh-notes" }, notes, " Mandar as anotações da tarefa, e o que eu escrever nelas depois"));
  modal(`👥 Compartilhar "${t.title.length > 50 ? t.title.slice(0, 50) + "…" : t.title}"`, body, [
    ["Cancelar", () => { after?.(); }, "ghost"],
    ["Enviar pedidos", async () => {
      if (!picked.size) { toast("Escolha pelo menos uma pessoa", null, { ms: 2500 }); return false; }
      // "eu" = um id que não é de ninguém convidado: o item não vai para os outros
      const split = mode === "split" ? Object.fromEntries(items.map((x) => [x, owner[x] || "me"])) : {};
      try { await api("POST", `/api/tasks/${t.id}/share`, { to: [...picked], split, notes: notes.checked }); } catch { return false; }
      toast("📨 Pedidos enviados", "Você é avisado quando cada um responder e quando concluir.", { kind: "ok", ms: 4000 });
      await S.actions.refresh(true);
      after?.();
    }, "primary"]], after);
}
