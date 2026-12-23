// Track · limpeza das demandas repetidas (0.8.22): sobra de um calendário antigo da equipe. Cada pessoa vê
// a lista do PRÓPRIO Quadro e confirma; o que sai vai para Removidas. A conta é do servidor (`lines.py`).
import { S, api, h, toast, modal, confirmBox } from "./core.js";

const dm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

export async function reviewClean() {
  let list;
  try { list = await api("GET", "/api/team/clean"); } catch { return; }
  if (!list.length) { toast("🧹 Nada repetido no seu Quadro", null, { kind: "ok", ms: 3000 }); return; }
  const picked = new Set(list.filter((x) => x.sure).map((x) => x.key));
  const count = h("small", { class: "muted", "aria-live": "polite" });
  const say = () => { count.textContent = picked.size ? `${picked.size} marcada${picked.size > 1 ? "s" : ""} para sair` : "Nenhuma marcada"; };
  const row = (x) => h("label", { class: "pl-row" },
    h("input", { type: "checkbox", checked: picked.has(x.key), onchange: (e) => { if (e.target.checked) picked.add(x.key); else picked.delete(x.key); say(); } }),
    h("span", { class: "pl-d" }, dm(x.day)),
    h("span", { class: "pl-t" }, x.title, h("small", { class: "cl-why" }, `${x.why}${x.from ? ` · de ${x.from}` : " · criada por você"}`)));
  const part = (title, l) => (l.length ? [h("b", { class: "cl-h" }, title), h("div", { class: "pl-list" }, l.map(row))] : null);
  say();
  modal("🧹 Demandas repetidas no seu Quadro", h("div", { class: "pl cl" },
    h("p", { class: "muted pl-help" }, "Desmarque o que quiser manter. O que sair vai para Configurações › Removidas, onde dá para restaurar."),
    part("Repetidas", list.filter((x) => x.sure)),
    part("Confira antes: só saem se você marcar", list.filter((x) => !x.sure)), count), [
    ["Agora não", null, "ghost"],
    ["Tirar as marcadas", async () => {
      if (!picked.size) { toast("Nada marcado", null, { ms: 1800 }); return false; }
      let r;
      try { r = await api("POST", "/api/team/clean", { keys: [...picked] }); } catch { return false; }
      await S.actions.refresh(true);
      const n = r.tasks.length + r.asks;
      toast(`🧹 ${n} ${n === 1 ? "demanda saiu" : "demandas saíram"} do Quadro`, "Estão em Configurações › Removidas.", { kind: "ok", ms: 9000,
        actions: r.tasks.length ? [["Desfazer", async () => { for (const id of r.tasks) await api("POST", `/api/tasks/${id}/restore`); await S.actions.refresh(true); }, true]] : [] });
    }, "primary"]]);
}

/** Administrador: cada Track da equipe procura no próprio Quadro e mostra a lista para a pessoa. */
export async function askClean() {
  if (!await confirmBox("🧹 Pedir a limpeza para a equipe?", "Cada pessoa recebe um aviso com a lista das demandas repetidas do próprio Quadro e confirma o que sai. Ninguém perde nada sem ver.", "Pedir limpeza")) return;
  let r;
  try { r = await api("POST", "/api/team/clean/ask"); } catch { return; }
  toast("🧹 Pedido enviado para a equipe", "Quem tem demanda repetida recebe um aviso. Precisa da versão 0.8.22.", { kind: "ok", ms: 5000 });
  if (r.mine.length) reviewClean();
}
