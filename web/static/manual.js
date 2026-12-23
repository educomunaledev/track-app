// Track · Manual rápido (Configurações › Manual, e botão no cartão do "?"): o básico em linguagem simples.
// Curto de propósito; o completo é docs/guia-do-track.md. Regra que muda precisa mudar aqui também.
import { h } from "./core.js";

// [ícone, título, introdução, [[termo, explicação], …]]
const MANUAL = [
  ["📋", "Hoje, Pendente, Radar e Concluído", "As colunas do Quadro dizem quando você vai cuidar da tarefa.", [
    ["☀️ Hoje", "O que tem prazo ou plano até hoje, incluindo o atrasado. Enche sozinha, quando a data chega."],
    ["📌 Pendente", "O que você já sabe que precisa fazer, mas não é para hoje."],
    ["📡 Radar", "Ideias e coisas para ficar de olho, sem compromisso ainda. Se tiver data, vai para Hoje quando ela chegar."],
    ["✅ Concluído", "Arrastar para cá conclui e dá XP. Tirar daqui desfaz."],
    ["% do dia", "Cada tarefa de hoje vale uma parte igual. Se ela tem checklist, cada item marcado já conta: 2 de 4 itens é meia tarefa."],
    ["Arrastar muda o prazo?", "Não. Arrastar para Hoje só marca que você pretende fazer hoje. O prazo só muda na ficha da tarefa."],
  ]],
  ["📅", "Prazo e dia para fazer", "São duas datas diferentes.", [
    ["Prazo", "Quando precisa estar pronto."],
    ["Dia para fazer", "Quando você pretende trabalhar nisso. Exemplo: prazo na sexta, mas você vai fazer na quarta."],
    ["🌙 Fechar o dia", "Joga o que sobrou para o próximo dia útil. O prazo continua o mesmo."],
  ]],
  ["🚦", "Status", "A coluna diz quando; o status diz como está. Clique na etiqueta do cartão para mudar.", [
    ["A fazer", "Ainda não começou. Toda tarefa nova nasce assim."],
    ["Em andamento", "Você está trabalhando nela."],
    ["Aguardando", "Depende de outra pessoa. Dá para dizer de quem."],
    ["Finalizando", "Falta pouco: revisar, enviar, confirmar."],
    ["Farol", "No topo do Quadro, \"🚦 Status\" separa as tarefas por status. É só arrastar o cartão."],
  ]],
  ["🔁", "Tarefas que se repetem", "Crie no Calendário, em Nova recorrente, ou abra a tarefa e clique em Repetir. Exemplo: relatório toda terça.", [
    ["Caminho dela", "A próxima aparece no Radar, vai sozinha para Pendente 2 dias antes e fica em Hoje no dia. Quando você conclui, a seguinte aparece."],
    ["Mudar os dias", "Na própria recorrente, em \"Vai para Pendente\"."],
    ["Todo dia", "As diárias só aparecem no dia, para não encher o Quadro."],
    ["Fiz antes do dia", "Na semanal, concluir antes conta para esta semana. A da semana que vem continua em aberto."],
    ["Tracejado no Calendário", "É uma repetição futura, que ainda não está no Quadro."],
  ]],
  ["🗓️", "Calendário", "As mesmas tarefas, vistas por dia.", [
    ["Arrastar", "Para outro dia, muda a data. No mesmo dia, muda só a ordem."],
    ["Evento", "Compromisso, aniversário ou data especial. Fica só no Calendário: não vai para o Quadro nem dá XP."],
    ["Dias úteis", "O rodapé mostra quantos tem o mês e quantos faltam. Feriado estadual ou municipal não entra."],
  ]],
  ["🔔", "Os dois lembretes", "Um avisa na hora, o outro é só para deixar à vista.", [
    ["⏰ Lembrete da tarefa", "Na ficha da tarefa, escolha dia e hora. O Track avisa na tela, mesmo com a janela fechada (ele fica perto do relógio). Se você usar Sair ou desligar o PC, ele só avisa quando abrir de novo."],
    ["📌 Post-it das Anotações", "Nota curta e colorida para não esquecer. Não avisa na hora. Dá para guardar numa pasta ou caderno, ou virar tarefa."],
  ]],
  ["🔕", "Menos avisos", "Tudo em Configurações › Notificações, só para quem quiser.", [
    ["Escolher o que aparece", "Desligue um tipo e ele fica em silêncio, guardado no 🔔 do topo."],
    ["Na hora, ao abrir ou nunca", "Vale para todos os avisos. Em Nunca, nem os lembretes aparecem."],
    ["Demanda direto no Quadro", "O que um colega mandar entra sem perguntar."],
  ]],
  ["📝", "Anotações", "Pasta › Caderno › Página. Tudo salva sozinho.", [
    ["Rascunho", "Folha rápida, fora dos cadernos. Depois você guarda ou apaga."],
    ["Virar tarefa", "Selecione um trecho e aperte Ctrl+Alt+T. No calendário do mês, o dia já vira o prazo."],
    ["Calendário do mês", "Clique na linha com ✓ para editar, arraste para mudar o dia, botão direito para trocar a pessoa ou excluir. Arraste as bordas dos dias para mudar o tamanho. \"Designar o mês\" cria tudo de uma vez, com resumo antes."],
    ["Apagou sem querer?", "No ⋯ da página, abra Versões anteriores."],
    ["Da equipe", "No ⋯ de um caderno ou página: Compartilhar, com algumas pessoas ou com a equipe toda. Quem participa escreve junto, ao vivo, e vê o cursor dos outros, e 🔔 Notificar avisa que mudou. No calendário, selecione o texto de um dia para virar tarefa sua ou de um colega."],
  ]],
  ["👥", "Minha, da área e equipe", "Quem vê o quê.", [
    ["Minha", "Só você vê, a não ser que escolha mostrar tudo à equipe."],
    ["Da área", "Demanda da área. Aparece para a equipe, se você participa dela. Os chamados também aparecem."],
    ["O que a equipe vê", "Você escolhe em Configurações › Equipe. Anotações só vão se você compartilhar a pasta ou o caderno. As notas de uma tarefa só vão para quem você sugere ou compartilha ela."],
    ["Acompanhar as demandas", "O botão ao lado do 🔔 mostra o que você recebeu e o que sugeriu, com datas e situação. Sem resposta há mais de um dia, o Track lembra."],
    ["📎 Anexos", "Na ficha da tarefa: anexe um arquivo ou cole o caminho da pasta. Se um colega sugeriu, ele recebe junto quando você concluir."],
    ["Ver o quadro de alguém", "Ctrl+K e o nome da pessoa. Para ter a equipe sempre no topo do Quadro: Configurações › Equipe. Você só vê o que ela compartilha."],
    ["Bolinha vermelha", "No botão 📨 e no ícone perto do relógio: há demanda esperando a sua resposta. Some quando você responde."],
    ["Compartilhar ou dividir", "Na ficha, em Com a equipe. Cada um tem a própria tarefa e ganha o próprio XP."],
    ["Semana passada", "Embaixo do Ranking: quem venceu, os outros destaques e os recordes; do dia 1 ao 7, o vencedor do mês. Reaja com surpresa, parabéns ou marmelada."],
    ["Sugerir tarefa", "No Ranking, abra a pessoa e sugira. Aparece no Quadro dela tracejada: se aceitar, fica; se recusar, sai."],
  ]],
  ["🎫", "Chamados", "Opcional. Ligue em Configurações › Chamados.", [
    ["Como chegam", "O que está no seu nome na lista vira tarefa no Quadro, sozinho. A aba dos chamados mostra os de todo mundo."],
    ["Botão Atualizar", "Se você está conectado à lista, lê na hora. Se não está, pede a quem está lendo e espera a resposta."],
    ["Concluí no Track", "O chamado só encerra na lista se você ligar essa opção. Ligada, o comentário da conclusão vai junto, e quem vê a lista lê. Sem ela, encerre pelo botão Abrir no List."],
    ["Concluíram na lista", "O Track pergunta se conclui aqui também. Ele nunca conclui sozinho."],
    ["Parou de atualizar?", "Clique em Atualizar. Se não resolver, clique em Entrar na lista, em Configurações › Chamados."],
  ]],
  ["🏆", "XP e ossinhos", "Concluir tarefas rende os dois.", [
    ["XP", "Sobe de nível. Nunca é gasto."],
    ["Missões, desafios e baú", "Ficam no Progresso e pagam ossinhos. São 3 missões por dia; o baú da semana abre com entrega em 4 dias úteis."],
    ["✨ Retrospectiva", "Resumo do mês, no alto do Progresso na virada do mês. Em outros dias: Ctrl+K e \"retrospectiva\"."],
    ["🦴 Ossinhos", "Moeda da loja: roupas, cenários e brinquedos do cachorro. Clique nele para abrir a casinha; lá, o botão Pose, ao lado do Carinho, escolhe a posição dele, e clicar no pote faz ele comer ou beber. Com 3, 5 ou 8 entregas no dia, a loja dá 10%, 20% ou 30% de desconto."],
    ["☕ Tomar um café?", "Os cachorros da equipe juntos, no Escritório ou no Parque. Clique num deles para brincar, chamar o dono ou visitar; a barrinha embaixo tem os brinquedos. Abra pelo Ranking ou pelo Progresso; não vale pontos."],
  ]],
  ["🛟", "Se algo der errado", "", [
    ["Apareceu um código (TRK-…)", "Clique em Copiar erro no aviso e mande para quem cuida do Track. A lista com a solução de cada um fica em Configurações › Erros."],
    ["Desfazer", "Ctrl+Z no Quadro."],
    ["Removi uma tarefa", "Configurações › Removidas."],
    ["O Track saiu do ar", "Aparece uma janela com o cachorro. Clique em Reabrir o Track; se repetir, copie o erro e fale com o responsável pelo Track da sua área."],
    ["A tela pisca ou fica lenta", "Em Configurações › Aparência: Desenhar sem a placa de vídeo, ou Modo leve."],
    ["Não abriu com o Windows?", "Ele abre escondido, perto do relógio. Para ver a janela: Configurações › Lembretes › Mostrar a janela ao ligar o PC."],
    ["Não acho algo", "Ctrl+K procura em tarefas, anotações, lembretes, recorrentes e modelos."],
    ["Para que serve isto na tela?", "O botão ? no topo explica cada parte da tela aberta."],
  ]],
];

// Configurações › Dependências: o que cada parte usa de fora do Track. Mudou uma dependência, mude aqui e no guia.
const NEEDS = [
  ["💻", "O Track sozinho", "Quadro, Calendário, Progresso e Anotações funcionam sem rede, sem servidor e sem login.", [
    ["Precisa de", "Windows com o WebView2, a peça da Microsoft que desenha a janela. Quase todo Windows 10 e 11 já tem."],
    ["Se faltar", "A janela não abre e aparece um aviso. Quem instala o WebView2 é a TI."],
    ["Seus dados", "Ficam neste computador, com cópia de segurança todo dia (menos os arquivos anexados). As bibliotecas do programa já vêm dentro do zip."],
  ]],
  ["🔔", "Lembretes e avisos", "Cartão no canto da tela, na hora marcada.", [
    ["Precisa de", "O Track aberto, nem que seja na bandeja, perto do relógio. Ligue Abrir junto com o Windows, em Configurações › Lembretes."],
    ["Se faltar", "O aviso sai quando você abrir o Track."],
  ]],
  ["👥", "Equipe", "Ranking, sugestões, visitas e anotações da equipe.", [
    ["Precisa de", "A pasta da área, na rede. Cada Track grava a sua parte nela e lê a dos outros. Não há servidor."],
    ["Se faltar", "Você vê a última leitura. Quando a rede volta, tudo se acerta sozinho."],
    ["O colega", "Recebe quando o Track dele estiver aberto. Novidade de uma versão só funciona para quem já atualizou."],
  ]],
  ["📎", "Anexos", "Arquivo ou caminho da pasta, na ficha da tarefa.", [
    ["Onde fica", "O arquivo é copiado para este computador (até 300 MB cada). O caminho da pasta não copia nada: abre de onde está."],
    ["Demanda de um colega", "Ao concluir, os anexos vão para quem sugeriu pela pasta da equipe e saem dela assim que chegam. Os dois precisam da versão 0.8.15."],
    ["Cópia de segurança", "Os arquivos não entram no backup nem na cópia diária. O importante, guarde também na rede."],
    ["Se a rede cair", "O aviso e o arquivo vão quando ela voltar."],
  ]],
  ["🎫", "Receber chamados", "A lista vira tarefas no Quadro de cada responsável.", [
    ["Precisa de", "Pelo menos uma pessoa conectada à lista, com o Track aberto, e a pasta dos chamados na rede. O Excel e o servidor são só reserva."],
    ["Como funciona", "A cada 2 minutos, um dos Tracks conectados lê a lista e grava o resultado na pasta. Os outros só leem a pasta."],
    ["Mudou de responsável", "Sai do Quadro de quem era e entra no de quem assumiu. Quem era recebe um aviso, e a tarefa fica em Removidas. Se um colega também passou pelo Track, fica um cartão só."],
    ["Se esse computador parar", "Outro conectado assume sozinho em uns 5 minutos. Por isso é bom ter 2 ou 3 pessoas conectadas."],
    ["Como conectar", "Configurações › Chamados › Entrar na lista, uma vez em cada computador. O Track não vê nem guarda a senha."],
    ["Se ninguém estiver conectado", "Entra o Excel de reserva, se houver um ligado. Sem ele, nada novo chega; os chamados que já estão no Quadro continuam lá."],
    ["Excel de reserva", "Opcional, em Nomes e reserva, em um computador só. Ele precisa ficar ligado, com o Track aberto, o Excel e a planilha .xlsx na pasta. Enquanto usar a reserva, não apague a planilha."],
  ]],
  ["✅", "Encerrar chamados pelo Track", "Opcional. Concluir a tarefa muda o Status na lista.", [
    ["Precisa de", "Estar conectado à lista, a opção ligada e permissão de editar a lista. Cada pessoa conecta no próprio computador, porque a mudança fica no nome de quem fez."],
    ["Se faltar", "Encerre direto na lista. O resto continua igual."],
    ["Pediu login de novo?", "A Microsoft vence o acesso de tempos em tempos. Clique em Entrar na lista."],
  ]],
  ["📅", "Reuniões do Outlook", "Opcional. Mostra as reuniões no Calendário.", [
    ["Precisa de", "O Outlook clássico instalado e aberto. O Novo Outlook não serve."],
    ["Se faltar", "As reuniões param de atualizar. As tarefas não mudam."],
  ]],
  ["📤", "Exportar", "Tarefas, anotações e o histórico da semana.", [
    ["Precisa de", "Nada para gerar: o Track cria os arquivos sozinho. Para abrir, o Word, o Excel ou o PowerPoint."],
    ["Onde salva", "Na pasta Downloads. O histórico da semana vai para Documentos, ou para a pasta que você escolher em Exportar."],
  ]],
  ["⬆️", "Versão nova", "Cada computador atualiza a partir da rede.", [
    ["Precisa de", "Alguém colocar o zip da versão na pasta versoes. O Track instala ao abrir ou quando está parado na bandeja; com a janela aberta, mostra o botão. Dá para desligar em Atualizações."],
    ["Se faltar", "Você continua na versão atual, com tudo funcionando."],
  ]],
];

export const needsParts = () => manualParts(NEEDS, "O que cada parte do Track usa de fora dele, e o que acontece se faltar.");

export function manualParts(list = MANUAL, top = "O básico do Track em poucas palavras. Clique num assunto para abrir.") {
  return [
    h("p", { class: "muted mn-top" }, top),
    h("div", { class: "mn" }, list.map(([ic, title, intro, rows], i) =>
      h("details", { class: "mn-sec", open: i === 0 },
        h("summary", {}, h("span", { class: "em", "aria-hidden": "true" }, ic), h("b", {}, title), h("span", { class: "nb-chev", "aria-hidden": "true" }, "›")),
        intro ? h("p", {}, intro) : null,
        h("dl", {}, rows.flatMap(([t, d]) => [h("dt", {}, t), h("dd", {}, d)]))))),
  ];
}
