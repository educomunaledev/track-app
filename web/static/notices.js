// Track · caixa do 🔔: os últimos avisos, inclusive os silenciosos (reminders.py, `notice_box`).
// O que aparece na tela e o que fica em silêncio: Configurações › Notificações (pages.js).
import { S, api, h, fmtDate, todayISO } from "./core.js";

const CAN_OPEN = { reminder: "Abrir", due: "Abrir", added: "Abrir", ticket: "Abrir", ticket_done: "Abrir", event: "Calendário", fun: "Ranking", update: "Atualizar", summary: "Ver o dia", evening: "Fechar o dia", recap: "Ver retrospectiva" };
const when = (at) => (at.slice(0, 10) === todayISO() ? at.slice(11, 16) : `${fmtDate(at.slice(0, 10))} ${at.slice(11, 16)}`);

export const unreadNotices = async () => { try { return (await api("GET", "/api/notices/box")).unread; } catch { return 0; } };

/** Lista de avisos para a janela do 🔔. Abrir a janela já marca tudo como visto. */
export async function noticeBox(close) {
  const box = await api("GET", "/api/notices/box");
  if (box.unread) api("POST", "/api/notices/box/read").catch(() => {});
  const root = h("section", { class: "nbx" });
  const draw = (items) => {
    const settings = h("button", { class: "btn small ghost", onclick: () => { close(); S.actions.openSettings("alerts"); } }, "⚙️ Escolher o que aparece");
    root.replaceChildren(
      h("header", {}, h("h4", { class: "rq-h" }, "Avisos"), settings,
        items.length ? h("button", { class: "btn small ghost", onclick: async () => { await api("DELETE", "/api/notices/box"); draw([]); } }, "Limpar") : null),
      ...(items.length ? items.map((n) => {
        const label = ["reminder", "ticket"].includes(n.kind) && !n.task_id ? "" : CAN_OPEN[n.kind];
        return h("div", { class: "nbx-i" + (n.read ? "" : " new") },
          h("div", { class: "rq-txt" }, h("b", {}, n.title), n.body ? h("small", { class: "muted" }, n.body) : null),
          h("small", { class: "muted nbx-at" }, when(n.at)),
          label ? h("button", { class: "btn small ghost", onclick: () => { close(); window.trackNoticeOpen({ kind: n.kind, task_id: n.task_id, month: n.month }); } }, label) : null);
      }) : [h("p", { class: "muted rq-empty" }, "Nenhum aviso guardado.")]));
  };
  draw(box.items);
  return root;
}
