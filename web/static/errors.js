// Track · códigos de erro (TRK-000). A lista vem do programa (errors.py). O aviso com código ganha "Copiar erro" (toast, core.js).
// Aqui: erros da própria tela (TRK-703) e Configurações › Erros.
import { S, api, copyText, errorText, h, toast } from "./core.js";

// erro de programação na tela: avisa uma vez por lugar e anota
const told = new Set();
function screenError(err, file, line) {
  const msg = String(err?.message || err || "");
  if (err?.told || /ResizeObserver|^Script error/i.test(msg) || ["AbortError", "NotAllowedError"].includes(err?.name)) return;
  const at = String(err?.stack || "").match(/([\w-]+\.js)[^\s:]*:(\d+)/);
  const where = `${at ? `${at[1]}:${at[2]}` : `${String(file || "tela").split("/").pop()}:${line || "?"}`} ${err?.name || "Error"} · ${msg.slice(0, 120)}`;
  if (told.has(where)) return;
  told.add(where);
  fetch("/api/errors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ where: `${S.view || "?"} · ${where}` }) }).catch(() => {});
  toast("Algo falhou nesta tela", "Seus dados estão salvos. Se algo parou de responder, feche e abra o Track (TRK-703)", { kind: "bad", where });
}
export function watchErrors() {
  addEventListener("error", (e) => { if (e.filename || e.error) screenError(e.error || { message: e.message }, e.filename, e.lineno); });
  addEventListener("unhandledrejection", (e) => screenError(e.reason));
}

const when = (at) => `${at.slice(8, 10)}/${at.slice(5, 7)} às ${at.slice(11, 16)}`;

export async function errorsPane(redraw) {
  const d = await api("GET", "/api/errors");
  const by = Object.fromEntries(d.codes.map((c) => [c.code, c]));
  const line = (e) => errorText({ code: e.code, title: by[e.code]?.title, where: e.where, at: e.at, n: e.n, version: e.version });
  const mine = d.recent.length ? [
    h("div", { class: "er-list" }, d.recent.slice(0, 8).map((e) => h("div", { class: "er-row" },
      h("code", {}, e.code),
      h("div", {}, h("b", {}, by[e.code]?.title || "Erro"), h("small", {}, `${when(e.at)}${e.n > 1 ? ` · ${e.n} vezes` : ""}`)),
      h("button", { type: "button", class: "btn small", "aria-label": `Copiar o erro ${e.code}`, onclick: () => copyText(line(e), "Erro copiado", "Cole na mensagem para quem cuida do Track.") }, "📋 Copiar")))),
    h("div", { class: "set-actions" },
      h("button", { type: "button", class: "btn", onclick: () => copyText(d.recent.map(line).join("\n\n"), "Erros copiados", "Cole na mensagem para quem cuida do Track.") }, "📋 Copiar todos"),
      h("button", { type: "button", class: "btn ghost", title: "Abre a pasta com o track.log", onclick: () => api("POST", "/api/errors/open").catch(() => {}) }, "📁 Abrir o registro"),
      h("button", { type: "button", class: "btn ghost", onclick: async () => { await api("DELETE", "/api/errors"); redraw(); } }, "Limpar")),
  ] : [h("div", { class: "er-none" }, "✅ Nenhum erro por aqui.")];

  const list = h("div", { class: "er-codes" });
  const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const draw = (q = "") => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    const hit = d.codes.filter((c) => words.every((w) => plain(`${c.code} ${c.area} ${c.title} ${c.why} ${c.fix}`).includes(w)));
    let area = "";
    list.replaceChildren(...(hit.length ? hit.flatMap((c) => {
      const head = c.area !== area ? h("h4", { class: "er-area" }, c.area) : null;
      area = c.area;
      return [head, h("details", { class: "er-code", open: hit.length <= 2 },
        h("summary", {}, h("code", {}, c.code), h("span", {}, c.title)),
        h("p", {}, h("b", {}, "Por quê: "), c.why), h("p", {}, h("b", {}, "O que fazer: "), c.fix))].filter(Boolean);
    }) : [h("div", { class: "er-none" }, "Nenhum código com isso.")]));
  };
  const find = h("input", { type: "search", class: "er-find", placeholder: "Código ou palavra (ex.: 302, VPN)", "aria-label": "Procurar código de erro", oninput: () => draw(find.value) });
  draw();
  return [
    h("div", { class: "set-note" }, "Quando algo dá errado, o aviso mostra um código, como TRK-302. Clique em ", h("b", {}, "Copiar erro"), " e mande para quem cuida do Track. Vai o texto do aviso, a versão, o horário e onde falhou. Suas tarefas e anotações não vão."),
    h("h3", { class: "set-sub" }, "Erros neste computador"), ...mine,
    h("h3", { class: "set-sub" }, "O que significa cada código"), find, list,
  ];
}
