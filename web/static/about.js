// Track · janela "Sobre" (clicar no nome Track do menu lateral).
import { S, h, $, modal } from "./core.js";
import { openNews } from "./news.js";

// o que o Track faz, em quatro linhas; parte nova importante entra aqui
const HAS = [
  ["📋", "Organizar:", "quadro, calendário, anotações e lembretes."],
  ["👥", "Trabalhar junto:", "quadro dos colegas, sugestões, demandas e cadernos compartilhados."],
  ["🎫", "Receber chamados:", "os do Microsoft Lists entram sozinhos no quadro de cada um."],
  ["🐶", "Deixar leve:", "XP, missões, ranking e um cachorro para cuidar."],
];

export function openAbout() {
  const logo = $(".brand img")?.getAttribute("src") || "";
  modal("Track", h("div", { class: "about" },
    h("img", { class: "about-logo", src: logo, alt: "" }),
    h("p", {}, "Organiza as suas demandas e as da área: o que é para hoje, o que vem depois e o que depende de outras pessoas."),
    h("ul", { class: "about-list" }, HAS.map(([ic, name, text]) => h("li", {}, h("span", { "aria-hidden": "true" }, ic), h("span", {}, h("b", {}, name), ` ${text}`)))),
    h("p", { class: "about-safe" }, "🔒 Suas tarefas ficam neste computador. A equipe só vê o que você escolher compartilhar."),
    h("p", { class: "about-by" }, "Desenvolvido por ", h("b", {}, "Eduardo Comunale"), h("br"), `Versão ${S.version || ""}`)),
  [["📖 Manual", () => { S.actions.openSettings("manual"); }, "ghost"], ["🎁 Novidades", () => { openNews(); return false; }, "ghost"], ["Fechar", null, "primary"]]);
  $("#modal .modal-box")?.classList.add("about");
}
