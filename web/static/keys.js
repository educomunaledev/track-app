// Track · Configurações › Atalhos: lista por lugar, com filtro e busca. Atalho novo entra em KEYS.
// Cada linha: [combinações (teclas separadas por espaço; mais de uma = "ou"), o que faz, explicação curta].
import { S, h, toast, icon } from "./core.js";

const KEYS = [
  ["all", "🌐", "Em qualquer tela", "Valem em todo o Track, menos enquanto você escreve num campo.", [
    [["N", "Ctrl N"], "Nova tarefa", "Leva você direto para o campo de escrever."],
    [["Ctrl K"], "Procurar em tudo", "Tarefas, Anotações, pessoas da equipe, lembretes, recorrentes e modelos. Vale até escrevendo."],
    [["1 a 6", "Ctrl 1 a 6"], "Trocar de aba", "Na ordem em que elas estão no menu."],
    [["Ctrl \\"], "Recolher o menu lateral", "Deixa só os ícones. De novo, volta."],
    [["Ctrl Rodinha"], "Aumentar ou diminuir a tela", "Segure Ctrl e gire a rodinha do mouse. O Track lembra o tamanho escolhido."],
    [["Ctrl 0"], "Tela no tamanho normal", "Volta o zoom para 100%."],
    [["Alt Shift ↑ ↓"], "Mudar a ordem das abas", "Com a aba do menu selecionada. Arrastar também funciona."],
    [[","], "Abrir Configurações", "A tecla da vírgula (ou Ctrl+vírgula)."],
    [["F1", "?"], "Ver esta lista", ""],
    [["Ctrl W"], "Fechar a janela", "O Track continua perto do relógio e os lembretes seguem."],
    [["Esc"], "Fechar ou voltar", "Fecha a janelinha, a ficha ou o menu aberto."],
  ]],
  ["board", "📋", "Quadro", "As teclas de cartão valem no cartão selecionado: use Tab até o contorno aparecer nele.", [
    [["Ctrl Z"], "Desfazer", "Mover, concluir, remover, criar, mudar título ou tamanho, fechar o dia."],
    [["Ctrl Y", "Ctrl Shift Z"], "Refazer", "Volta o que você desfez."],
    [["/", "Ctrl F"], "Filtrar os cartões", "Mostra só os que têm o que você escrever."],
    [["Enter"], "Abrir o cartão", "Abre a ficha da tarefa."],
    [["Espaço"], "Concluir o cartão", "De novo, reabre."],
    [["F2"], "Editar o título", "Sem abrir a ficha. Enter salva, Esc desiste."],
    [["Ctrl D"], "Duplicar o cartão", ""],
    [["Delete"], "Remover o cartão", "Vai para Removidas. Ctrl+Z traz de volta."],
    [["Shift F10", "Botão direito"], "Menu do cartão", "Todas as ações da tarefa."],
    [["Alt Shift ← →"], "Mudar a ordem das colunas", "Com o título da coluna selecionado. Arrastar também funciona."],
  ]],
  ["calendar", "📅", "Calendário", "", [
    [["["], "Esconder ou mostrar a lateral", "Depois de clicar em algo do Calendário."],
    [["Enter"], "Abrir a tarefa", "Com a tarefa selecionada."],
    [["Shift F10", "Botão direito"], "Menu da tarefa", "Abrir, concluir, ver no Quadro ou remover."],
  ]],
  ["ranking", "🏅", "Ranking", "", [
    [["Esc"], "Voltar para o Ranking", "Quando o quadro de um colega está aberto."],
  ]],
  ["recap", "✨", "Retrospectiva", "Com ela aberta.", [
    [["← →"], "Voltar ou avançar a tela", ""],
    [["Espaço"], "Pausar", "De novo, continua."],
    [["M"], "Ligar ou desligar a música", "Ele lembra a sua escolha."],
  ]],
  ["notebook", "📝", "Anotações", "Com o cursor dentro da página.", [
    [["Ctrl S"], "Salvar agora", "É opcional: o Track salva sozinho enquanto você escreve."],
    [["Ctrl B", "I", "U"], "Negrito, itálico, sublinhado", "", "/"],
    [["Ctrl Alt 1", "2", "3"], "Título 1, 2 ou 3", "Ctrl+Alt+0 volta ao texto normal.", "/"],
    [["Ctrl -", "+"], "Letra menor ou maior", "", "/"],
    [["Ctrl Shift C"], "Pincel", "Copia a formatação e aplica no próximo trecho selecionado. Esc desliga."],
    [["Ctrl Shift 8"], "Lista", "Ou escreva - e espaço no começo da linha."],
    [["Ctrl Shift 7"], "Lista numerada", "Ou escreva 1. e espaço."],
    [["Ctrl Shift 9"], "Checklist", "Ou escreva [] e espaço."],
    [["Tab", "Shift Tab"], "Recuar ou voltar o item", "Numa tabela, vai para a célula seguinte ou a anterior.", "/"],
    [["Backspace"], "Tirar o marcador", "No começo do item da lista."],
    [["[ ["], "Link para outra página", "Escreva [[ e o nome da página; Enter escolhe."],
    [["@"], "Mencionar alguém", "Só em página da equipe: a pessoa recebe um aviso."],
    [["Ctrl Alt T"], "Virar tarefa", "Usa a linha ou o trecho selecionado. Se já virou, abre a tarefa."],
    [["Botão direito"], "Menu da tabela", "Em cima de uma célula: linhas, colunas e cor."],
    [["Ctrl F"], "Pesquisar nas páginas", "Procura no texto de todas."],
    [["Ctrl S"], "Salvar agora", "Não precisa: já salva sozinho."],
    [["Ctrl Shift F"], "Só a folha", "Esconde a lista de cadernos e o menu. De novo, volta."],
    [["Ctrl Shift \\"], "Esconder a lista de cadernos", "De novo, volta."],
    [["Alt Shift → ←"], "Virar subpágina ou deixar de ser", "Com a página selecionada na lista."],
    [["Ctrl Enter"], "Novo lembrete", "Escrevendo num post-it."],
    [["Ctrl Z", "Y"], "Desfazer e refazer", "No texto e no desenho.", "/"],
  ]],
  ["quick", "✍️", "Escrever tarefa", "Escreva junto com o título. Exemplo: Enviar relatório #bi !alta @sexta 14h", [
    [["#etiqueta"], "Pôr uma etiqueta", "Cria se ainda não existir."],
    [["!alta", "!media", "!baixa"], "Prioridade", "", "/"],
    [["@hoje", "@amanha", "@sexta"], "Prazo pelo dia", "Vale qualquer dia da semana.", "/"],
    [["@25/12"], "Prazo numa data", "Dia e mês."],
    [["@+3"], "Prazo daqui a 3 dias", "Troque o número."],
    [["14h", "14:30"], "Hora da entrega", "Junto com o prazo."],
  ]],
];

const K = { where: "all-places", q: "" };
const norm = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function combo(text, code) {
  if (code || /^(Botão|1 a 6)/.test(text)) return h("span", { class: "k-combo" }, h("kbd", {}, text));
  return h("span", { class: "k-combo" }, (text.startsWith("Ctrl 1 a") ? ["Ctrl", "1 a 6"] : text.split(" ")).flatMap((x, i, all) =>
    [i && !/^[↑↓←→]$/.test(all[i - 1]) ? h("i", {}, "+") : null, h("kbd", {}, x)]));
}

export function keysPane() {
  const box = h("div", { class: "k-groups" });
  const draw = () => {
    const words = norm(K.q).split(/\s+/).filter(Boolean);
    const hit = (r, g) => { const t = norm([r[0].join(" "), r[0].join(" ").replaceAll(" ", "+"), r[1], r[2], g[2]].join(" ")); return words.every((w) => t.includes(w)); };
    const groups = KEYS.filter((g) => K.where === "all-places" || g[0] === K.where).map((g) => [g, g[4].filter((r) => hit(r, g))]).filter(([, rows]) => rows.length);
    box.replaceChildren(...(groups.length ? groups.map(([[id, em, name, tip], rows]) => h("section", { class: "k-sec" },
      h("h3", {}, h("span", { "aria-hidden": "true" }, em), name),
      tip ? h("p", { class: "muted" }, tip) : null,
      h("div", { class: "set-group keys" }, rows.map(([combos, title, text, sep]) => h("div", { class: "key-row" },
        h("div", { class: "k-keys" }, combos.flatMap((c, i) => [i ? h("small", {}, sep || "ou") : null, combo(c, id === "quick")])),
        h("div", { class: "k-txt" }, h("b", {}, title), text ? h("small", {}, text) : null))))))
      : [h("div", { class: "set-empty" }, "Nenhum atalho com isso", K.where === "all-places" ? "." : " aqui. Tente em Todos.")]));
  };
  const chips = h("div", { class: "k-chips", role: "group", "aria-label": "Onde usar o atalho" });
  const drawChips = () => chips.replaceChildren(...[["all-places", "", "Todos"], ...KEYS].map(([id, em, name]) =>
    h("button", { type: "button", class: "k-chip" + (K.where === id ? " on" : ""), "aria-pressed": String(K.where === id),
      onclick: () => { K.where = id; drawChips(); draw(); chips.querySelector(".on")?.focus(); } }, em ? h("span", { "aria-hidden": "true" }, em) : null, name)));
  const q = h("input", { type: "search", placeholder: "Procurar atalho: desfazer, lista, Ctrl+K…", "aria-label": "Procurar atalho", value: K.q,
    oninput: () => { K.q = q.value; draw(); } });
  K.q = ""; q.value = "";
  drawChips(); draw();
  return [
    h("div", { class: "k-top" }, h("label", { class: "k-q" }, icon("search", 14), q), chips),
    box,
    localStorage.getItem("track.navorder") ? h("button", { class: "btn ghost", style: { alignSelf: "flex-start" },
      onclick: (e) => { S.actions.resetNavOrder(); e.currentTarget.remove(); toast("Abas na ordem original", null, { ms: 1800, kind: "ok" }); } }, "↺ Voltar a ordem original das abas") : null,
  ];
}
