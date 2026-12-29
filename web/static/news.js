// Track · "O que mudou": cartão com as novidades, uma vez depois de cada atualização.
// VERSÃO NOVA: acrescente um bloco no COMEÇO da lista (um teste confere se a versão atual está aqui).
// Escreva para quem usa, sem termos técnicos; no máximo uns 6 itens por versão.
import { S, api, h, modal } from "./core.js";

export const NEWS = [
  ["0.8.24", [
    ["🐶", "Boas-vindas do cachorro", "No ano novo, e quando você volta depois de 7 dias ou mais, ele vem te receber. Para desligar: Configurações › Notificações."],
  ]],
  ["0.8.23", [
    ["↔️", "Dias do tamanho que você quiser", "No calendário do mês das Anotações, arraste a linha entre os dias para mudar a largura, ou a de baixo para mudar a altura. No botão direito também: Aumentar, Diminuir e Tamanho padrão."],
    ["🖥️", "Mais espaço para escrever", "Página com calendário do mês agora aproveita a largura da tela."],
  ]],
  ["0.8.22", [
    ["📅", "Calendário das Anotações vivo", "Clique na linha designada para abrir e editar, arraste para mudar o dia e use o botão direito para trocar a pessoa ou excluir. Do lado de cada uma aparece quem faz."],
    ["🔔", "Avisar ou não", "\"Avisar quem faz\" escolhe se a pessoa recebe um aviso do que você mudou. Só quem designou e os administradores da equipe mudam."],
    ["📡", "Radar, Pendente e Hoje", "O que é designado espera no Radar, vai para Pendente 2 dias úteis antes do prazo e aparece em Hoje no dia."],
    ["🎨", "Legenda mais fácil", "Clique em Entrega, Reunião ou outra cor e escreva nos dias, ou clique nas linhas. Enter começa uma linha sem cor."],
    ["✅", "Designar o mês", "O antigo \"Enviar para o Calendário\" agora explica o que acontece e mostra um resumo por pessoa antes de criar."],
    ["👤", "Mais organização", "Lembrete da equipe pode ser marcado para uma pessoa. Em Configurações › Equipe, \"Limpar demandas repetidas\" mostra o que sobrou de um calendário antigo."],
  ]],
  ["0.8.21", [
    ["🤝", "Escrever juntos, ao vivo", "Com a mesma página aberta, o que cada um escreve aparece para o outro em 1 a 2 segundos, com o cursor e o nome da pessoa. Até na mesma linha, os textos se juntam."],
    ["💾", "Botão Salvar", "Opcional, porque o Track continua salvando sozinho. Clique ou use Ctrl+S para salvar na hora. A página mostra quando foi salva e quem mudou por último."],
    ["✅", "Designar pelo calendário", "Nas Anotações, selecione o texto de um dia e clique em \"Virar tarefa ou designar\". Escolha você, um colega ou vários: cada um recebe o aviso."],
    ["📨", "Só no quadro de quem faz", "O que você designa para outra pessoa não entra no seu Quadro, a não ser que você se escolha também. Em página da equipe, o Track pergunta para quem é."],
    ["👤", "Compartilhar com quem você quiser", "No ⋯ de um caderno ou de uma página: Compartilhar. Escolha as pessoas ou a equipe toda. Elas também precisam desta versão."],
  ]],
  ["0.8.20", [
    ["🐾", "Patas de verdade", "Sentado, deitado, dormindo, se coçando e de barriga para cima, o cachorro ganhou patas inteiras, com dedos, na cor certa de cada raça."],
  ]],
  ["0.8.19", [
    ["🐶", "Cachorro mais natural", "Sentado, deitado, se coçando e de barriga para cima foram redesenhados em todas as raças."],
    ["👕", "Roupas que vestem de verdade", "As roupas dos níveis e da loja acompanham cada posição: a capa cai com o corpo e a camisa tem mangas e barra."],
    ["🎾", "Objeto no lugar certo", "O que o cachorro carrega vai junto quando ele senta, deita ou vira de lado."],
    ["🎃", "Parque muda com a época", "O Parque da equipe se enfeita sozinho no Natal, Carnaval, Páscoa, festa junina e Halloween, e depois volta ao normal."],
  ]],
  ["0.8.18", [
    ["🚦", "Farol no quadro do colega", "Ao abrir o quadro de alguém, \"🚦 Status\" separa as demandas em A fazer, Em andamento, Aguardando e Finalizando."],
    ["📡", "Radar no farol", "Tudo o que está no Radar aparece em \"A fazer\" no 🚦 Status, inclusive as recorrentes. Você muda o status quando quiser."],
    ["💬", "Comentário no chamado", "Com \"Concluir no Track também encerra na lista\" ligado, o comentário da conclusão vai também para os comentários do chamado, no seu nome."],
    ["📅", "Criar pelo Calendário", "Clique em qualquer espaço vazio do dia. O prazo já vem preenchido, e dá para mudar na hora."],
    ["📝", "Virar tarefa no calendário das Anotações", "O dia em que você escreveu já vira o prazo."],
  ]],
  ["0.8.17", [
    ["👥", "Equipe no topo mais limpa", "Os botões ao lado de \"Quadro\" mostram só o nome e quantas demandas a pessoa tem em aberto."],
  ]],
  ["0.8.16", [
    ["👥", "Equipe no topo do Quadro", "Para quem lidera: ligue em Configurações › Equipe e abra o quadro de cada pessoa com um clique, ao lado do título. Só aparece o que ela compartilha. O Ctrl+K também acha pessoas."],
    ["🏁", "Semana passada no Ranking", "Embaixo do Ranking: quem venceu, os outros destaques, o vencedor do mês e os recordes. Reaja com surpresa, parabéns ou marmelada."],
    ["🔴", "Bolinha no ícone", "O ícone perto do relógio ganha uma bolinha vermelha enquanto houver demanda de colega sem a sua resposta."],
    ["🖥️", "Abrir com o Windows", "O Track já abria, mas escondido perto do relógio. Agora dá para mostrar a janela: Configurações › Lembretes."],
    ["🎫", "Chamado que muda de responsável", "Sai do Quadro de quem era e fica só com quem assumiu. Se também foi passado pelo Track, fica um cartão só. Os antigos se acertam sozinhos."],
    ["🐾", "Travessuras para todos", "Agora dá para aprontar com qualquer um do pódio, mesmo estando na frente. São 6 por dia."],
    ["🥣", "Hora de comer", "Na casinha, clique no pote e o cachorro vai comer. No de dois potes, clique na água e ele bebe."],
    ["🐶", "Se o Track sair do ar", "Uma janela avisa, deixa reabrir e copiar o erro. Se ele voltar, ela some sozinha."],
  ]],
  ["0.8.15", [
    ["🎫", "Chamados sem Excel", "O Track lê a lista direto, pela conta de quem está conectado. Se esse computador parar, outro conectado assume. Conecte em Configurações › Chamados › Entrar na lista."],
    ["📎", "Anexos na tarefa", "Na ficha, anexe um arquivo ou cole o caminho da pasta. Se um colega sugeriu a demanda, ele recebe tudo quando você concluir e abre com um clique."],
    ["🔁", "Recorrente da semana", "Concluir a desta semana não marca mais a da semana que vem como feita."],
    ["⬆️", "Atualiza sozinho", "Versão nova na pasta entra ao abrir o Track ou quando ele está parado na bandeja. Dá para desligar em Atualizações."],
    ["🧩", "Dependências", "Em Configurações, abaixo do Manual: do que cada parte do Track precisa e o que acontece se faltar."],
  ]],
  ["0.8.14", [
    ["🎫", "Encerrar chamado na lista", "O Track espera o login terminar antes de falar com a lista e tenta de novo se a página trocar. Se falhar, o Copiar erro leva o motivo."],
  ]],
  ["0.8.13", [
    ["🔗", "Endereço da lista de chamados", "Se o Track não souber qual é a lista, cole o link em Configurações › Chamados. Uma pessoa faz e vale para a área toda."],
  ]],
  ["0.8.12", [
    ["📨", "Demandas da equipe", "Botão novo ao lado do 🔔: o que você recebeu e o que sugeriu, com envio, prazo, resposta e conclusão. Demanda parada há mais de um dia gera um lembrete."],
    ["📋", "Sugestão já no Quadro", "O que um colega sugere aparece tracejado no seu Quadro. Aceitou, fica; recusou, sai."],
    ["🔁", "Repetir", "O próprio cartão passa a se repetir e anda sozinho do Radar até Hoje."],
    ["🎫", "Encerrar o chamado pelo Track", "Opcional, em Configurações › Chamados: concluir a tarefa encerra o chamado na lista, com a sua conta."],
    ["🐾", "Mais visitas", "Leve um ou todos os seus cachorros. A casinha recebe até 12, e o aviso chega em segundos."],
    ["❄️", "Guerra de neve", "No Natal, todos podem jogar bola de neve em qualquer um do pódio. No Parque, clique num cachorro ou use a barra de brinquedos."],
    ["👕", "Roupas e tela", "Roupa comprada antes agora veste todos os cachorros, e as travessuras ficaram mais leves para a tela não piscar."],
  ]],
  ["0.8.11", [
    ["🔍", "Veja o zoom", "Ao mudar o zoom com Ctrl + rodinha, a porcentagem aparece no alto da tela, com − e + e o botão para voltar a 100%."],
  ]],
  ["0.8.10", [
    ["🔍", "Zoom funcionando", "Segure Ctrl e gire a rodinha do mouse para aumentar ou diminuir a tela (na 0.8.9 não funcionava). Ctrl+0 volta ao normal."],
  ]],
  ["0.8.9", [
    ["🔍", "Zoom", "Segure Ctrl e gire a rodinha do mouse para aumentar ou diminuir a tela. O Track lembra o tamanho; Ctrl+0 volta ao normal."],
    ["📓", "Anotações da equipe sem perder nada", "Se uma página sua estava diferente da que está na pasta da área, vale a da pasta e a sua fica em ⋯ › Versões anteriores, com aviso."],
  ]],
  ["0.8.8", [
    ["🖥️", "Tela que ficava vazia", "Se a placa de vídeo do computador falhar e a tela piscar, o Track avisa e, da próxima vez que abrir, desenha sem ela. Também em Configurações › Aparência."],
  ]],
  ["0.8.7", [
    ["⚡", "Avisos na hora", "Quando alguém da equipe muda, conclui ou manda uma demanda, o aviso chega em segundos."],
    ["✖", "Fechar todos", "Com dois ou mais avisos na tela, \"× Fechar todos\" fecha tudo sem sair de onde você está."],
  ]],
  ["0.8.6", [
    ["🔄", "Anotações da equipe sempre iguais", "Todos os Tracks ficam com a mesma versão de cada página da pasta da área. A faixa da página mostra ✓ Igual à pasta; clique para sincronizar na hora."],
    ["📅", "Planejar o mês para a equipe", "No calendário, escolha quem faz cada linha (ou escreva @nome). Quem recebe é avisado e aceita no 🔔. Só vai para o seu Quadro se você marcar."],
  ]],
  ["0.8.5", [
    ["📅", "Calendário de qualquer mês", "Nova página › Calendário de um mês… e escolha o mês. Vem com feriados, folgas e pontos facultativos (Carnaval, Cinzas)."],
    ["👤", "Calendário para a equipe", "Em Enviar para o Calendário, escolha ao lado de cada linha quem faz: o colega recebe como sugestão. Dias que já passaram vêm desmarcados."],
    ["⋯", "Criar pelo caderno", "O ⋯ do caderno cria página, ata, calendário, lista, desenho ou lembrete direto nele."],
    ["📣", "Anotações da equipe mais certas", "Notificar chega mais rápido, e uma página com problema não impede mais as outras de chegar."],
    ["✖", "Fechar avisos", "Todo aviso tem um × no canto."],
    ["🐶", "Roupa para todos", "Comprou uma roupa, todos os seus cachorros já vestem."],
  ]],
  ["0.8.4", [
    ["🔗", "Link para outra página", "Nas Anotações, escreva [[ e o nome da página. Ou ⋯ da página › Copiar link e cole onde quiser."],
    ["🏷️", "Marcas", "Marque um parágrafo como ⭐ Importante, ❓ Pergunta, 📌 Lembrar ou 💡 Ideia (🏷️ na barra). Marcas, na lista, junta todas."],
    ["⭐", "Favoritas e recentes", "⋯ da página › Favoritar deixa ela no topo da lista. 🕘, ao lado de Nova página, mostra as últimas abertas."],
    ["▸", "Recolher por título", "Clique na setinha à esquerda de um título para esconder o texto embaixo dele."],
    ["📣", "@pessoa e seus modelos", "Numa página da equipe, @ avisa só quem você escolher. ⋯ da página › Salvar como modelo cria o seu modelo."],
    ["📁", "Pastas mais claras", "Clicar na pasta mostra os cadernos dela, e Nova página diz onde vai criar. Caderno posto numa pasta da equipe também vai para a equipe."],
  ]],
  ["0.8.3", [
    ["👥", "Anotações da equipe", "No ⋯ de uma pasta ou caderno: Compartilhar com a equipe. Antes, mostra tudo o que vai. Cada um recebe um aviso com o que chegou; a página mostra quem mexeu por último e 🔔 Notificar avisa a equipe."],
    ["📌", "Lembretes da equipe", "Cada lembrete pode morar numa pasta ou num caderno. No mural, escolha Todos, Meus ou Da equipe."],
    ["⚡", "Mais leve", "O Track gasta menos parado ou em segundo plano. Para o computador mais folgado ainda, ligue Configurações › Aparência › Modo leve."],
    ["🎄", "Natal", "Presente de 300 ossinhos para a loja, roupas e árvore de Natal novas, e neve com boneco de neve no Parque."],
    ["☕", "Escritório e Parque", "Cada cachorro começa perto da mesa ou da casinha do dono, sem ficar atrás da mesa. O balão acompanha quem anda."],
    ["🏆", "Pódio", "Quem tem mais de um cachorro mostra o nome de todos."],
  ]],
  ["0.8.2", [
    ["🎵", "Retrospectiva com música", "Uma para o mês, outra para o ano, e mais telas: a folhinha dos seus dias, o horário forte, a sua jornada. 🔊 ou M desliga; quando abre sozinha, começa muda."],
    ["📅", "Quando a retrospectiva aparece", "No alto do Progresso, dos 2 últimos dias do mês aos 2 primeiros do seguinte. Fora disso, Ctrl+K e escreva retrospectiva."],
    ["☕", "Tomar um café?", "É o novo nome do Ponto de encontro. Abre no Escritório; o Parque fica a um clique, na chave em cima."],
    ["🎨", "Cada raça com a sua cor", "Trocou de raça, ele vem com a cor típica dela. Voltou para a anterior, voltam as cores que você escolheu."],
    ["🐶", "Posição do cachorro", "Agora é o botão Pose, ao lado do Carinho."],
  ]],
  ["0.8.1", [
    ["✨", "Retrospectiva em destaque", "Agora fica no alto do Progresso. No último dia útil do mês ela avisa, abre na primeira vez que você abrir o Track e continua no 🔔."],
    ["🐶", "Posição do cachorro", "Na casinha, a lista do botão ⋯ abre embaixo da cena e não tampa mais o cachorro."],
  ]],
  ["0.8.0", [
    ["🐶", "Cachorros redesenhados e vivos", "Cada raça com o próprio formato. Andam, sentam, deitam, se coçam e mostram o que sentem. Chegaram Pitbull, Rottweiler e Spitz."],
    ["🐾", "Todos os seus cachorros juntos", "Na mesma cena, na casinha, no pódio e na visita. Na loja há coleiras com o nome deles."],
    ["🌳", "Parque e Escritório da equipe", "Cada um com a própria casinha ou mesa. Clique num cachorro para brincar, chamar o dono ou visitar. É o botão Tomar um café?, no Ranking e no Progresso."],
    ["✨", "Retrospectiva do mês e do ano", "Em cartões, um por vez, com os números da equipe. Aparece sozinha no último dia útil do mês, e dá para desligar em Configurações › Notificações."],
    ["🔥", "Desconto na loja", "3 entregas no dia dão 10%, 5 dão 20% e 8 dão 30%, até meia-noite."],
    ["💬", "Piadas do cachorro", "Na visita, no Parque e no Escritório, ele conta umas piadas sobre você. São sorteadas e dá para desligar em Configurações › Equipe."],
  ]],
  ["0.7.22", [
    ["🎫", "Chamados ligam sozinhos", "Quando o admin define o seu nome na lista, o Track já traz os seus chamados. O que você escolheu à mão não muda, e dá para desligar em Configurações."],
    ["🔄", "Atualizar os chamados de verdade", "O botão agora pede a atualização ao computador que cuida da planilha. Se ele falhar ou não responder, a página mostra o motivo e há quanto tempo está parado."],
    ["⏱️", "Atualização automática mais firme", "Se a planilha falhar uma vez, o Track tenta de novo em 2 minutos, e não em 10."],
    ["🖥️", "Um computador só atualiza", "Se outro já atualiza os chamados, o Track avisa antes de ligar no seu. Passando para o seu, o outro para sozinho."],
    ["⚙️", "Configurações dos chamados", "Agora têm uma categoria própria, e o cartão no Quadro mostra o número do chamado separado por um traço."],
  ]],
  ["0.7.21", [
    ["🎫", "Chamado excluído sai do Quadro", "Se o chamado for excluído na lista, a tarefa sai do seu Quadro sozinha, com aviso. Ela fica em Configurações › Removidas."],
  ]],
  ["0.7.20", [
    ["🔗", "Links clicáveis", "Nas Anotações, o endereço que você escrever ou colar vira link: clique para abrir no navegador. Na ficha da tarefa e nos Lembretes, o link aparece embaixo do texto."],
    ["🎫", "Aviso falso nos chamados", "O Track dizia que os chamados tinham parado de atualizar quando o servidor estava em outro fuso horário."],
    ["👑", "Nome da equipe nos chamados", "Cada nome agora tem um botão Salvar, e a tela mostra se ficou gravado."],
  ]],
  ["0.7.19", [
    ["🎫", "Chamados no Quadro", "Em Configurações › Chamados: o que estiver no seu nome na lista do Microsoft Lists vira tarefa sozinho, com cor própria."],
    ["📋", "Página com todos os chamados", "Aba nova no menu: abertos e concluídos, de todo mundo. No Quadro, um filtro mostra tudo, só os chamados ou sem eles."],
  ]],
  ["0.7.18", [
    ["🔕", "Menos avisos, se você quiser", "Em Configurações › Notificações: avisar na hora, só ao abrir o Track ou nunca, e escolher quais tipos aparecem."],
    ["🔔", "Caixa de notificações", "O 🔔 do topo agora guarda os últimos avisos, inclusive os silenciosos."],
    ["📥", "Demanda direto no Quadro", "Opcional: o que um colega mandar entra no seu Quadro sem perguntar, com um aviso silencioso."],
  ]],
  ["0.7.17", [
    ["📖", "Manual rápido", "A diferença entre Pendente e Radar, prazo e dia para fazer, status… Em Configurações › Manual, ou pelo ? do topo."],
    ["🔁", "Recorrente aparece antes no Quadro", "A próxima entrega já fica no Radar, vai sozinha para Pendente 2 dias antes e aparece em Hoje no dia. Os dias dão para mudar em cada recorrente."],
    ["📌", "Lembrete dentro do caderno", "Clique no 📒 do post-it para guardar no caderno do projeto. Ele aparece no caderno e continua no mural geral."],
    ["🎨", "Pintar o fundo das tabelas", "Nas Anotações, \"🎨 Cor\" em cima da tabela: célula, linha, coluna ou tudo. A cor vai também no Exportar."],
    ["📝", "Menu de Anotações inteiro", "A lista no menu lateral usa todo o espaço livre; a barra de rolagem só aparece quando não couber mesmo."],
    ["☑️", "Checklist conta no % do dia", "Marcar um item já enche o anel do dia, sem esperar concluir a tarefa. O cartão e a ficha mostram o % dela."],
    ["⌨️", "Atalhos por lugar", "Configurações › Atalhos agora separa por tela, com busca e explicação de cada um."],
    ["📨", "Orientações chegam junto", "Ao compartilhar uma demanda, o que você escrever nas Anotações vai para quem participa, mesmo depois de enviar. Em demandas antigas, marque a opção na ficha, em Com a equipe."],
    ["🎈", "Travessuras que ficam", "Cada uma tem a sua cena e deixa marca por horas: balão amarrado, buraco no degrau, cachorro pingando… Quem levou pode se livrar com um clique."],
    ["🛟", "Código de erro", "Se algo falhar, o aviso mostra um código (TRK-…) e o botão Copiar erro, para mandar a quem cuida do Track. A lista fica em Configurações › Erros."],
    ["🏆", "Empate no pódio", "Quem empata em 1º, 2º ou 3º lugar aparece no pódio, com \"empate\" no degrau."],
  ]],
  ["0.7.16", [
    ["📌", "Lembretes nas Anotações", "Um mural de post-its coloridos para não esquecer das coisas, com data e \"virar tarefa\". Fica no topo da lista de cadernos."],
    ["🖼️", "Centralizar imagem", "Clique na imagem colada: esquerda, centro, direita e tamanho de 25% a 100%."],
    ["🖌️", "Pincel de formatação", "Como no Word: copie o formato de um trecho e aplique em outro (Ctrl+Shift+C). Dois cliques deixam ligado."],
    ["↔️", "Menu lateral do seu jeito", "Arraste a borda do menu para mudar a largura, ou recolha para ficar só com os ícones (Ctrl+\\)."],
    ["📄", "Só a folha", "Nas Anotações, esconda a lista de cadernos e o menu para escrever com a tela toda (Ctrl+Shift+F)."],
    ["🕘", "Versões anteriores da página", "Apagou sem querer? No ⋯ da página, volte para como ela estava antes."],
    ["📨", "Sua sugestão no quadro do colega", "Ao abrir alguém no Ranking, o que você sugeriu e a pessoa aceitou ou concluiu aparece marcado com \"📨 sua\"."],
    ["✅", "Concluído do dia", "No seu Quadro e no do colega, o Concluído mostra o de hoje; a chavinha ao lado do título mostra 7 dias (e, no seu, tudo)."],
    ["🚦", "Farol no Quadro", "Na barra do Quadro, \"🚦 Status\": arraste o cartão para A fazer, Em andamento, Aguardando ou Finalizando. Tarefa nova já nasce \"A fazer\". A equipe vê igual no Ranking."],
    ["📅", "2 semanas no calendário do colega", "No Ranking, ao abrir alguém › Calendário: \"2 semanas\" mostra 14 dias de uma vez."],
    ["🎉", "Aconteceu na equipe", "Embaixo do pódio: nível novo, conquista, missões e sequência de cada um, com 👏 para aplaudir. No quadro do colega dá para aplaudir a tarefa concluída."],
    ["☕", "Mais reações e travessuras", "🎉 💪 🙏 ☕ no ☺+ do pódio; mangueira, meia, buraco e balão na patinha. Levou uma? Dá para revidar."],
    ["🐾", "Visita do cachorro", "Leve o seu cachorro para a casinha de um colega: ele fica lá 1 hora."],
    ["🏖️", "Cenários que você já tem na Loja", "Escolhendo Cenários, Roupas ou Brinquedos, o que já é seu aparece embaixo, para usar ou tirar."],
  ]],
  ["0.7.15", [
    ["🗑️", "Excluir sugestão enviada", "Na ficha da sugestão (Ranking ou sino). Sem resposta, some do sino da pessoa; aceita e aberta, sai do quadro dela e vai para Removidas."],
    ["📅", "Calendário por dia e por 2 semanas", "Além de semana e mês. No dia, os títulos aparecem inteiros."],
    ["📨", "Tarefa sugerida marcada no cartão", "O que alguém te sugeriu e você aceitou mostra 📨 e o nome de quem sugeriu."],
    ["🏠", "Uma casinha para cada cachorro", "Quem tem mais de um cachorro vê casinhas menores ao lado da principal."],
    ["🥣", "Potes de ração e água", "Novo item na Loja, em Casinha: dois potinhos simples."],
  ]],
  ["0.7.14", [
    ["🏁", "Aviso de tarefa sugerida concluída", "Quando alguém conclui uma tarefa que você sugeriu, o Track avisa. Vale quando as duas pessoas estão nesta versão."],
    ["💬", "Concluir com comentário", "Na ficha ou no botão direito do cartão. É opcional; se alguém sugeriu a tarefa, a pessoa recebe o comentário."],
  ]],
  ["0.7.13", [
    ["⚡", "Ranking e Configurações mais rápidos", "As telas abrem na hora, mesmo com a pasta da rede lenta. O que demora mostra que está carregando."],
    ["📓", "Clicar no caderno abre o caderno", "No menu lateral ou em Anotações: aparecem as páginas dele, e \"Nova página\" cria ali dentro. A setinha só recolhe."],
  ]],
  ["0.7.12", [
    ["🔄", "Atualizar o Ranking", "O botão no topo do Ranking busca os dados da equipe na hora."],
    ["🎁", "Cartão de novidades", "Este aqui: aparece uma vez depois de cada atualização. Para rever, clique em \"Track\" no menu."],
    ["⬆️", "Aviso de versão nova", "O Track avisa quando sai uma versão e mostra um botão no topo até você atualizar."],
  ]],
  ["0.7.11", [
    ["🔔", "Lembrete que não some", "Com o Track na bandeja, o aviso fica no canto da tela até você responder. Dá para adiar 5 min, 10 min, 1 hora, amanhã ou sem hora."],
    ["👥", "Compartilhar uma demanda", "Na ficha da tarefa, convide colegas ou divida o checklist entre vocês, e veja quem já concluiu."],
    ["📅", "Sugestão com prazo", "Ao aceitar, a tarefa entra no Quadro e no Calendário."],
    ["🐶", "Até 4 cachorros", "Na Casinha, de graça. No Ranking, clique no cachorro de alguém para ver as conquistas da pessoa."],
    ["🦴", "Recuperar ossinhos", "Se a equipe zerou o ranking, clique no saldo da Casinha para recuperar o que você tinha."],
  ]],
  ["0.7.10", [
    ["📨", "Editar o que você sugeriu", "Abra a pessoa no Ranking para ver se ela aceitou e mudar a tarefa."],
    ["📝", "Anotação vira tarefa", "A ficha completa já abre, e o ✎ no texto leva de volta a ela."],
  ]],
];

const num = (v) => String(v || "").split(".").map(Number);
export const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const seen = () => api("PATCH", "/api/settings", { news_seen: S.version }).then((s) => { S.settings = s; }).catch(() => {});

/** Depois de atualizar: mostra uma vez. Quem acabou de instalar (primeiro acesso) não vê. */
export function newsAfterUpdate() {
  const last = S.settings.news_seen || "";
  if (last && !newer(S.version, last)) return;
  if (!NEWS.some(([v]) => v === S.version)) { seen(); return; }
  openNews(last);
}
export const newsSeen = seen;

// last = última versão que a pessoa viu; null = abriu para rever
export function openNews(last = null) {
  // abertas: tudo o que saiu depois da última vista; sem saber qual era, as duas mais novas
  const fresh = last ? NEWS.filter(([v]) => newer(v, last)) : NEWS.slice(0, last === null ? 1 : 2);
  const list = (items) => h("ul", { class: "nw-list" }, items.map(([em, title, text]) =>
    h("li", {}, h("span", { class: "em", "aria-hidden": "true" }, em), h("div", {}, h("b", {}, title), h("small", {}, text)))));
  const old = NEWS.filter((x) => !fresh.includes(x));
  const done = last === null ? null : () => { seen(); };
  modal(last === null ? "🎁 O que há de novo" : `🎉 Track atualizado para a ${S.version}`, h("div", { class: "nw" },
    fresh.map(([v, items], i) => h("section", {}, fresh.length > 1 ? h("h3", {}, i ? `Da versão ${v}` : `Novo na ${v}`) : null, list(items))),
    old.length ? h("details", {}, h("summary", {}, "Versões anteriores"), old.map(([v, items]) => h("section", {}, h("h3", {}, v), list(items)))) : null),
  [["Entendi", done, "primary"]], done);
}
