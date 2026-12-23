// Track · "Conheça a tela" (botão ? no topo, ao lado das Configurações), no mesmo jeito do BAI:
// números e um contorno em cima das partes da tela aberta e um cartão no canto explicando cada número.
// Só abre quando clica (não aparece sozinho). Esc, ✕ ou "Entendi" fecham; trocar de aba fecha.
import { S, h, icon } from "./core.js";
import { openSettings } from "./pages.js";

const COMMON = [
  { sel: "#nav", title: "Abas", text: "Quadro, Calendário, Progresso, Ranking e Anotações (teclas 1 a 6; a aba dos chamados só aparece se ligada em Configurações › Chamados). Arraste para mudar a ordem. Arraste a borda do menu para mudar a largura, ou recolha para ficar só com os ícones (Ctrl+\\)." },
  { sel: ".player", title: "Seu nível", text: "XP, ossinhos 🦴 e dias seguidos. Clique no cachorro para abrir a casinha (guarda-roupa, loja, brincar)." },
  { sel: "#search", title: "Buscar", text: "Filtra os cartões do Quadro. Ctrl+K procura em tudo (tarefas, Anotações, pessoas da equipe, lembretes, recorrentes e modelos)." },
  { sel: "#upd-btn", title: "Versão nova", text: "Só aparece quando há uma versão mais nova. Clique para atualizar agora; sem clicar, ela entra quando o Track ficar parado na bandeja ou abrir de novo (dá para desligar em Atualizações). Suas tarefas continuam iguais." },
  { sel: "#dem-btn", title: "Demandas da equipe", text: "O que você recebeu e o que sugeriu, com data de envio, prazo, resposta e conclusão. O número mostra quantas esperam a sua resposta; com o Track na bandeja, o ícone ganha uma bolinha vermelha." },
  { sel: "#bell-btn", title: "Notificações", text: "Os últimos avisos, inclusive os silenciosos." },
  { sel: "#theme-btn", title: "Tema", text: "Troca entre claro e escuro." },
  { sel: "#gear", title: "Configurações", text: "Manual, dependências, erros, avisos, lembretes, Outlook, chamados, equipe, exportar, backup, removidas, atualizações e atalhos." },
];
const HELP = {
  tickets: {
    title: "Chamados",
    what: "Todos os chamados da lista do Microsoft Lists, de todo mundo. Só leitura. Os que estão no seu nome aparecem também no Quadro.",
    items: [
      { sel: '.tkp [aria-label="Situação"]', title: "Abertos ou concluídos", text: "Os concluídos aparecem sem a descrição." },
      { sel: '.tkp [aria-label="De quem"]', title: "De quem", text: "Todos, só os seus ou os que ainda não têm responsável. A busca do topo procura aqui também." },
      { sel: ".tkp-at", title: "Última atualização", text: "Quando a lista foi lida (sozinho, a cada 2 minutos). O botão lê agora, ou pede a quem está conectado. Se parou, aparece há quanto tempo e o motivo. O ? ao lado explica o que fazer." },
      { sel: ".tkp-i", title: "Chamado", text: "Clique para ler a descrição, abrir a sua tarefa ou o chamado na lista. A faixa colorida marca os seus." },
    ],
  },
  board: {
    title: "Quadro",
    what: "Suas tarefas em colunas. Hoje mostra o que tem plano ou prazo até hoje; Pendente é o resto; Radar é o que fica de olho; Concluído dá XP e mostra o de hoje (a chavinha ao lado do título mostra 7 dias ou tudo).",
    items: [
      { sel: ".team-strip:not([hidden])", title: "Equipe", text: "Um clique mostra o quadro da pessoa, só leitura. \"Meu\" ou Esc volta para o seu; +N mostra quem não coube. Liga e desliga em Configurações › Equipe." },
      { sel: ".day-card", title: "Seu dia", text: "Quanto de hoje já foi feito (o anel enche). Item de checklist marcado também conta. Clique para ver só o que é para hoje." },
      { sel: ".composer", title: "Nova tarefa", text: "Escreva e aperte Enter. Dá para pôr prazo, agenda, prioridade ou mandar para o Radar. Atalhos: #etiqueta !alta @sexta 14h." },
      { sel: '.toolbar .seg[aria-label="Quando"]', title: "Filtro de data", text: "Mostra só atrasadas, de hoje, da semana etc." },
      { sel: '.toolbar .seg[aria-label="Agenda"]', title: "Agenda", text: "Minhas demandas ou as da área." },
      { sel: '.toolbar .seg[aria-label="Ordem dos cartões"]', title: "Ordem", text: "Por data (a mais perto em cima) ou Minha ordem. Na ordem por data, arrastar um cartão fura a fila (📌); clicar no 📌 volta." },
      { sel: ".tk-f", title: "Chamados", text: "Mostra tudo, só os chamados ou o Quadro sem eles." },
      { sel: ".eod-btn", title: "Fechar o dia", text: "Mostra o que foi feito e joga o que ficou para o próximo dia útil." },
      { sel: ".toolbar [aria-label='Ver o Quadro por']", title: "Colunas ou farol", text: "🚦 Status mostra as abertas por status (A fazer, Em andamento, Aguardando, Finalizando). Arraste o cartão para mudar; a equipe vê o mesmo em Ranking › Status." },
      { sel: ".board .col-head", title: "Colunas", text: "Arraste pelo título para mudar a ordem; + adiciona ali; o botão ao lado minimiza. A divisória entre colunas muda a largura." },
      { sel: ".board .card .pill.st", title: "Status", text: "Um clique muda: A fazer, Em andamento, Aguardando (de quem?) ou Finalizando. A coluna diz quando; o status diz como está. A equipe vê em Ranking › Status." },
      { sel: ".board .card.ask", title: "Demanda de um colega", text: "Tracejada = ainda sem a sua resposta. Aceitar confirma no Quadro; Recusar tira." },
      { sel: ".board .card:not(.ask)", title: "Cartão", text: "Clique para abrir a ficha (checklist, anexos, prazo, lembrete). Arraste entre colunas; o canto muda o tamanho; botão direito abre o menu. Ctrl+Z desfaz." },
    ],
  },
  calendar: {
    title: "Calendário",
    what: "Prazos e dias para fazer de cada tarefa, recorrências previstas, feriados e reuniões do Outlook (se ligado).",
    items: [
      { sel: ".cal-bar", title: "Navegar", text: "Anterior/próximo, Hoje e a visão: Dia, Semana, 2 semanas ou Mês." },
      { sel: ".cal-new-ev", title: "Novo evento", text: "Compromisso, evento, aniversário ou data especial. Escolha a agenda (aniversário vai em Datas comemorativas), se repete e um lembrete. Não vai para o Quadro." },
      { sel: ".cal-grid", title: "Dias", text: "Clique numa tarefa para abrir; arraste para outro dia para mudar a data, ou no mesmo dia para mudar a ordem. Clique no vazio do dia (ou no +) para criar. Tracejado = recorrência ainda não criada." },
      { sel: ".layers", title: "Agendas", text: "Liga e desliga o que aparece: minhas, da área, recorrentes, feriados." },
      { sel: ".unsched-wrap, .cal-side", title: "Lateral", text: "Tarefas sem data (arraste para um dia) e as recorrentes. Tecla [ esconde." },
      { sel: ".cal-foot", title: "Rodapé", text: "Dias úteis do mês e quantos faltam, e a legenda dos feriados e folgas." },
    ],
  },
  progress: {
    title: "Progresso",
    what: "Seu nível, conquistas, desafios e o histórico do que você concluiu. XP vem sozinho ao concluir tarefas.",
    items: [
      { sel: ".box.hero", title: "Nível e mascote", text: "Nível atual, XP para o próximo e os próximos visuais do mascote." },
      { sel: ".box.rc-hero", title: "Retrospectiva", text: "O resumo do mês. Aparece aqui na virada do mês; em outros dias, Ctrl+K e \"retrospectiva\"." },
      { sel: ".box.ms-box", title: "Missões do dia", text: "Três por dia, pagas em ossinhos. Fazer as três dá um bônus." },
      { sel: ".box.chest-box", title: "Baú semanal", text: "Abre para quem entregou algo em 4 dias úteis da semana, de domingo a sábado." },
      { sel: ".box.ch-box", title: "Desafios", text: "Voltam a cada semana e a cada mês, e pagam ossinhos." },
      { sel: ".box.stats", title: "Números", text: "Concluídas, no prazo e tempo gasto." },
      { sel: ".box.streak-box", title: "Sequência", text: "Dias seguidos concluindo algo (fim de semana não quebra)." },
      { sel: ".heat", title: "Mapa", text: "Cada quadradinho é um dia; mais escuro = mais tarefas concluídas." },
    ],
  },
  ranking: {
    title: "Ranking",
    what: "Mini competição com quem também usa o Track: cada um grava o seu arquivo na pasta da equipe e atualiza a cada poucos segundos. Entrar e sair: Configurações › Equipe.",
    items: [
      { sel: ".rk-refresh", title: "Atualizar", text: "Busca agora os dados de todos. Sem clicar, o Ranking já se atualiza a cada poucos segundos." },
      { sel: ".rk-park", title: "Tomar um café?", text: "Os cachorros da equipe juntos, no Escritório ou no Parque. Clique num deles para brincar, chamar o dono ou visitar; embaixo ficam os brinquedos. Quem fechou o Track aparece dormindo." },
      { sel: ".rk-head-r .seg", title: "Ranking ou Status", text: "Status mostra as demandas abertas de todos (só o que cada um compartilha) em A fazer, Em andamento, Aguardando e Finalizando, com quem está e há quantos dias." },
      { sel: ".rk-pick", title: "Uma pessoa só", text: "Clique num nome para ver só as demandas dela; clique de novo para voltar a todos." },
      { sel: ".rk-bar .seg", title: "Período e contagem", text: "Dia, semana (domingo a sábado), mês ou ano; e contar por XP, ossinhos ou tarefas." },
      { sel: ".rk-nav", title: "Voltar no tempo", text: "Veja quem ganhou a semana ou o mês passado." },
      { sel: ".rk-warn", title: "Sem conexão", text: "Só aparece quando a pasta da equipe fica fora por mais de 25 segundos. Testar conexão mostra em que passo está o problema." },
      { sel: ".rk-podium", title: "Pódio", text: "Os três primeiros lugares, com o mascote de cada um. Quem empata aparece junto, com a palavra empate no degrau." },
      { sel: ".rk-list", title: "Classificação", text: "XP, tarefas concluídas, sequência 🔥 e se subiu ▲ ou caiu ▼. Bolinha verde = está com o Track aberto. Clique numa pessoa (você também) para ver o Quadro e o Calendário da semana dela." },
      { sel: ".pf-bars", title: "Reagir e aprontar", text: "☺+ escolhe uma reação para quem está no pódio (5 por dia). Na patinha, o seu cachorro apronta com qualquer um do pódio (6 por dia). Todos veem a cena." },
      { sel: ".pf-feed", title: "Aconteceu na equipe", text: "Nível novo, conquista, missões, baú e sequência de cada um, junto com as últimas brincadeiras. 👏 aplaude; ↩ revidar devolve uma travessura. O que ela deixou (balão, buraco…) some sozinho em algumas horas, ou na hora com o botão ao lado." },
      { sel: ".lw", title: "Semana passada", text: "Quem venceu, quem mais concluiu, quem mais cresceu e o maior dia; na primeira semana do mês, o vencedor do mês; e os recordes, quando acontecem. Reaja com 😱 surpresa, 🥳 parabéns ou 🍯 marmelada: uma por destaque; clicar de novo tira." },
      { sel: ".rk-sent", title: "O que você sugeriu", text: "Suas sugestões para essa pessoa e se ela aceitou, recusou ou ainda não respondeu. Clique em uma para mudar o texto, o prazo, a prioridade ou o checklist." },
      { sel: ".rk-phead .seg", title: "Quadro, Status, Calendário ou Cachorro", text: "🚦 Status é o farol da pessoa. Quadro, Status e Calendário são só leitura. Em Cachorro e conquistas, clique no cartão do cachorro para ver de perto e brincar com ele; Esc volta para o Ranking." },
      { sel: ".rk-board, .rk-week", title: "Como a equipe vê", text: "Só título, coluna, status, datas, prioridade e agenda. O que aparece depende do que a pessoa escolheu em Configurações › Equipe." },
      { sel: ".rk-rules", title: "Regras", text: "XP das tarefas, até 300 por dia; tarefa criada e concluída em menos de 2 min não conta." },
      { sel: ".rk-join", title: "Entrar na equipe", text: "Escolha a pasta da área (a mesma para todos) e um apelido." },
    ],
  },
  notebook: {
    title: "Anotações",
    what: "Páginas livres para anotar, com listas, tabelas, calendário do mês e desenho. Organize em Pasta › Caderno › Página › Subpágina. Salva sozinho.",
    items: [
      { sel: ".nb-new", title: "Nova página", text: "Escolha um modelo: em branco, ata, lista, calendário do mês…" },
      { sel: ".nb-stk", title: "Lembretes", text: "Mural de post-its para não esquecer das coisas: cor, data \"até quando\", feito, caderno do projeto (📒) e Virar tarefa." },
      { sel: ".nb-hide-side", title: "Esconder a lista", text: "Mais espaço para a folha. A abinha na esquerda traz de volta (Ctrl+Shift+\\)." },
      { sel: ".nb-search", title: "Pesquisar", text: "Procura no texto de todas as páginas (Ctrl+F) e destaca na página." },
      { sel: ".nb-list", title: "Pastas, cadernos e páginas", text: "Clique no caderno ou na página para abrir (a setinha só recolhe). \"Nova página\" cria no caderno aberto; ⋯ ou botão direito para renomear, cor, mover, exportar. Solte uma página na metade direita de outra para virar subpágina." },
      { sel: ".nb-draft-btn", title: "Rascunho", text: "Folha em branco para anotar rápido, fora de pasta e caderno. Depois: Salvar em um caderno ou Apagar." },
      { sel: ".nb-side-foot .btn:not(.nb-draft-btn)", title: "Novo caderno ou pasta", text: "A pasta agrupa cadernos (arraste um caderno para ela). Cor do caderno: ⋯ › Cor." },
      { sel: ".nb-split", title: "Largura", text: "Arraste para alargar a lista; dois cliques volta." },
      { sel: ".nb-title", title: "Título", text: "Em cima dele, o caminho (pasta › caderno › página de cima)." },
      { sel: ".nb-save", title: "Salvar", text: "Opcional: o Track salva sozinho enquanto você escreve. Aqui (ou Ctrl+S) salva na hora; ao lado, o horário do último salvamento." },
      { sel: ".nb-tools", title: "Formatação", text: "Títulos, tamanho da letra, negrito, cores, pincel (copiar formatação), listas, checklist, tabela, calendário, desenho e Virar tarefa. Clique numa imagem para centralizar ou mudar o tamanho." },
      { sel: ".nb-focus", title: "Só a folha", text: "Esconde a lista de cadernos e recolhe o menu do Track (Ctrl+Shift+F). Clique de novo para voltar." },
      { sel: ".nb-sheet", title: "Página", text: "Escreva aqui. \"- \" vira lista, \"[] \" checklist, \"# \" título. Numa tabela aparecem os botões de linha, coluna e 🎨 Cor (pintar o fundo)." },
    ],
  },
};

const T = { open: false, items: [], card: null };

export function setupTour() {
  const gear = document.getElementById("gear");
  if (!gear || document.getElementById("help-btn")) return;
  const btn = h("button", { id: "help-btn", class: "gear help-btn", type: "button", title: "Conheça esta tela", "aria-label": "Conheça esta tela",
    onclick: () => (T.open ? closeTour() : openTour()) }, "?");
  gear.before(btn);
  T.card = h("aside", { class: "tour-card", role: "dialog", "aria-label": "Conheça a tela", hidden: true });
  document.body.append(T.card);
  addEventListener("resize", () => T.open && paint());
  document.addEventListener("scroll", () => T.open && paint(), true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && T.open) { e.stopPropagation(); closeTour(); } }, true);
  document.querySelectorAll("#nav button[data-view]").forEach((b) => b.addEventListener("click", () => closeTour()));
}

const visible = (el) => !!el && el.getClientRects().length > 0 && el.offsetParent !== null;
function pick(list) {
  return list.map((it) => ({ ...it, el: [...document.querySelectorAll(it.sel)].find(visible) })).filter((it) => it.el);
}

export function openTour() {
  const help = HELP[S.view];
  if (!help) return;
  T.items = [...pick(help.items), ...pick(COMMON)];
  T.open = true;
  document.getElementById("help-btn")?.classList.add("on");
  T.card.replaceChildren(
    h("div", { class: "tour-h" }, h("b", {}, `Conheça: ${help.title}`),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Fechar", onclick: closeTour }, icon("x", 14))),
    h("div", { class: "tour-body", tabindex: "-1" }, h("p", { class: "tour-what" }, help.what),
    h("ol", { class: "tour-list" }, T.items.map((it, i) => h("li", {},
      h("button", { type: "button", onclick: () => flash(i), onmouseenter: () => hover(i, true), onmouseleave: () => hover(i, false) },
        h("span", { class: "tour-n" }, String(i + 1)), h("span", {}, h("b", {}, `${it.title}: `), it.text)))))),
    h("div", { class: "tour-foot" },
      h("span", { class: "muted" }, "Clique num item para ver onde fica. F1 mostra os atalhos."),
      h("div", { class: "row tight" },
        h("button", { type: "button", class: "btn small", onclick: () => { closeTour(); openSettings("manual"); } }, "📖 Manual"),
        h("button", { type: "button", class: "btn small primary tour-ok", onclick: closeTour }, "Entendi"))));
  T.card.hidden = false;
  paint();
  T.card.querySelector(".tour-ok")?.focus({ preventScroll: true });
}
export function closeTour() {
  if (!T.open) return;
  T.open = false;
  T.card.hidden = true;
  document.getElementById("help-btn")?.classList.remove("on");
  paint();
  document.getElementById("help-btn")?.focus();
}
function paint() {
  document.querySelectorAll(".tour-ring, .tour-num").forEach((m) => m.remove());
  if (!T.open) return;
  T.items.forEach((it, i) => {
    if (!it.el.isConnected) return;
    const r = it.el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
    const ring = h("span", { class: "tour-ring", "data-i": i, style: { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` } });
    const n = h("span", { class: "tour-num", "data-i": i, title: it.title, style: { left: `${Math.max(4, r.left - 10)}px`, top: `${Math.max(4, r.top - 11)}px` } }, String(i + 1));
    document.body.append(ring, n);
  });
}
function hover(i, on) { document.querySelectorAll(`.tour-ring[data-i="${i}"], .tour-num[data-i="${i}"]`).forEach((x) => x.classList.toggle("hot", on)); }
function flash(i) {
  const el = T.items[i]?.el;
  if (!el) return;
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  setTimeout(() => { paint(); hover(i, true); setTimeout(() => hover(i, false), 900); }, 120);
}
