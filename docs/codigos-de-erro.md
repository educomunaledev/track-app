# Códigos de erro do Track

Quando algo falha, o aviso mostra um código (ex.: TRK-302) e o botão **Copiar erro**. A pessoa cola a mensagem para você, assim:

```
⚠️ Erro no Track: TRK-601
Não deu certo: Não deu para gravar o arquivo exportado. Feche o arquivo e exporte de novo (TRK-601)
Versão 0.7.17 · tela progress · 17/12/2026 14:32
Detalhe: office.py:210 write_xlsx · PermissionError 13 · POST /api/export
```

**Como usar:** procure o código abaixo. Se a solução não resolver, mande a mensagem inteira para o Claude: o `Detalhe` aponta o arquivo e a linha.

- O detalhe nunca leva título de tarefa, anotação ou nome de colega. O texto do aviso pode trazer um caminho de pasta ou nome de arquivo.
- A pessoa também acha os últimos erros em **Configurações › Erros**, mesmo depois que o aviso some.
- Aviso de preenchimento ("escreva um nome") não tem código: não é falha.
- O primeiro número diz o assunto: 1 abrir, 2 dados, 3 equipe, 4 atualização, 5 Outlook, 6 exportar, 7 tela, 8 chamados, 9 programa.
- Código que já saiu numa versão não muda de sentido. A lista mora em `src/track/errors.py`.

## Abrir o Track

*Onde olhar no código:* `packaging/abertura/Abertura.cs` (101 a 107 e 119), `desktop.py` (108, 109), `web/index.html` (110), `main.js` (111). Registro: `logs/abertura.log`.

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-101** | Faltam arquivos do Track | O Track.exe foi aberto de dentro do .zip ou copiado sozinho, sem a pasta. | Clique no .zip com o botão direito, escolha Extrair Tudo e abra o Track.exe de dentro da pasta Track. |
| **TRK-102** | O antivírus bloqueou o Track | O antivírus recusou um ou mais arquivos do programa. | Peça para a TI liberar a pasta %LOCALAPPDATA%\Track. Depois, tente de novo. |
| **TRK-103** | Uma regra do computador bloqueou o Track | A empresa só deixa abrir programas autorizados. | Só a TI consegue liberar. |
| **TRK-104** | Disco cheio ao instalar | Não há espaço para copiar a versão nova. | Libere uns 200 MB e abra de novo. |
| **TRK-105** | A rede caiu durante a instalação | O Track estava copiando os arquivos da pasta da rede. | Confira a rede ou a VPN e tente de novo. |
| **TRK-106** | O Windows negou acesso aos arquivos do Track | Quase sempre é o antivírus ainda examinando a versão nova. | Espere um minuto e tente de novo. |
| **TRK-107** | O Track fechou antes de abrir | O programa parou logo no começo. | Tente de novo. Se repetir, mande o registro (botão Ver registro). |
| **TRK-108** | O programa não respondeu ao abrir | A parte interna do Track não iniciou a tempo: computador muito ocupado ou antivírus. | Feche, espere um minuto e abra de novo. |
| **TRK-109** | A janela do Track não abriu | O WebView2 (componente do Windows que mostra a tela) falta ou está com problema. | Reinicie o computador. Se repetir, peça para a TI instalar ou reparar o WebView2 Runtime. |
| **TRK-110** | A tela está demorando para carregar | Computador lento ou arquivo da tela que não carregou. | Feche pela bandeja (Sair) e abra de novo. |
| **TRK-111** | A tela abriu, mas não conseguiu ler os dados | O programa respondeu com erro logo no começo. | Feche pela bandeja (Sair) e abra de novo. |
| **TRK-119** | Erro ao abrir sem causa conhecida | Não se encaixa nos outros casos. | Tente de novo. Se repetir, mande o registro (botão Ver registro). |

## Seus dados

*Onde olhar no código:* `db.py`, `store.py`; 206 em `store.import_`, 207 em `reminders.py`. Cópias em `backups/`.

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-201** | Os dados estão ocupados | Outro programa (cópia de segurança, antivírus, OneDrive) está usando o arquivo do Track. | Espere alguns segundos e repita. O que já estava salvo continua salvo. |
| **TRK-202** | Disco cheio: não deu para salvar | O computador está sem espaço. | Libere espaço e repita a última ação, que não foi salva. |
| **TRK-203** | Sem permissão para salvar os dados | A pasta %LOCALAPPDATA%\Track está protegida ou só para leitura. | Reinicie o computador. Se repetir, peça para a TI liberar a pasta. |
| **TRK-204** | O arquivo de dados está danificado | Costuma acontecer quando o computador desliga no meio de uma gravação. | Não apague nada e mande este código. Há uma cópia por dia, dos últimos 7, em %LOCALAPPDATA%\Track\backups. |
| **TRK-205** | Não deu para abrir os dados | O arquivo do Track não abriu. | Reinicie o computador e tente de novo. Não apague a pasta do Track. |
| **TRK-206** | O arquivo não é um backup do Track | O arquivo escolhido é outro ou veio incompleto. | Escolha o Track-backup (.json) feito em Configurações › Backup. |
| **TRK-207** | A cópia de segurança do dia falhou | Pouco espaço ou arquivo em uso. | O Track tenta de novo amanhã. Se repetir, faça um backup em Configurações › Backup. |
| **TRK-209** | Erro ao ler ou salvar os dados | Falha no arquivo de dados que não se encaixa nos outros casos. | Repita a ação. Se voltar a acontecer, mande o código. |

## Pasta da equipe

*Onde olhar no código:* `team.py` (`_why`, `_failed`, `check_folder`); 310 é exceção na volta `_round`.

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-301** | Pasta da equipe não encontrada | Fora da rede da empresa, VPN desligada, ou a pasta mudou de lugar. | Ligue a VPN e confira o caminho em Configurações › Equipe. Volta sozinho quando a pasta abrir. |
| **TRK-302** | Sem permissão na pasta da equipe | O seu usuário não pode gravar nessa pasta, ou outro programa está com o arquivo aberto. | Use Testar conexão em Configurações › Equipe. Se falhar em Gravar, peça acesso de gravação à TI. |
| **TRK-303** | A rede da pasta da equipe caiu | A conexão com o servidor foi interrompida. | Confira a rede ou a VPN. Volta sozinho. |
| **TRK-304** | A pasta da equipe está cheia | O servidor está sem espaço ou você chegou ao limite da sua cota. | Avise quem cuida da pasta. |
| **TRK-309** | Erro na pasta da equipe | Falha que não se encaixa nos outros casos. | Use Testar conexão em Configurações › Equipe e mande o resultado com o código. |
| **TRK-310** | A atualização do Ranking falhou por dentro | Erro do programa ao juntar os dados da equipe. | O Track tenta de novo em segundos. Se o Ranking parar, mande o código. |
| **TRK-311** | Uma página da equipe não entrou | Erro do programa ao trazer uma página, um lembrete ou um caderno da pasta da equipe. | As outras continuam chegando e o Track tenta esta de novo. Se a página não aparecer, mande o código. |

## Atualização

*Onde olhar no código:* `updater.py` (`friendly`, `install`, `start_update`).

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-401** | O Windows negou acesso à versão nova | Geralmente o antivírus ainda está examinando os arquivos. | Espere um minuto e clique em Atualizar de novo. |
| **TRK-402** | Não achei o arquivo da versão nova | O .zip saiu da pasta ou a rede está fora. | Confira a rede ou a VPN. O .zip precisa estar na pasta versoes ou em Downloads. |
| **TRK-403** | O arquivo da versão nova está incompleto | O .zip ainda estava sendo copiado ou baixou pela metade. | Copie ou baixe o .zip de novo e tente outra vez. |
| **TRK-404** | O .zip não é do Track | O arquivo tem o nome certo, mas o conteúdo é outro. | Baixe de novo o Track-X.Y.Z.zip original. |
| **TRK-405** | Disco cheio ao atualizar | Não há espaço para a versão nova. | Libere uns 200 MB e tente de novo. |
| **TRK-406** | A rede caiu durante a atualização | O arquivo da versão nova estava sendo copiado. | Confira a rede ou a VPN e tente de novo. A versão atual continua funcionando. |
| **TRK-409** | A atualização falhou | Falha que não se encaixa nos outros casos. | A versão atual continua funcionando. Tente de novo e, se repetir, mande o código. |

## Outlook

*Onde olhar no código:* `outlook.py` (`read_com`).

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-501** | Leitura do Outlook indisponível | Falta no programa a parte que conversa com o Outlook. | Instale a versão mais nova do Track. |
| **TRK-502** | O Outlook não respondeu | O Outlook clássico está fechado, ou é o Novo Outlook, que não permite a leitura. | Abra o Outlook clássico e clique em Ler agora. |
| **TRK-503** | Não deu para ler o Outlook | O Outlook abriu, mas recusou a leitura. | Feche e abra o Outlook. Se repetir, use Copiar diagnóstico em Configurações › Outlook. |

## Exportar e histórico

*Onde olhar no código:* `api.py` (`/api/export`), `office.py`, `nbexport.py`; 604 e 605 em `history.py`.

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-601** | Não deu para gravar o arquivo exportado | Um arquivo com o mesmo nome está aberto no Excel ou no Word, ou a pasta é protegida. | Feche o arquivo e exporte de novo. |
| **TRK-602** | Pasta de exportação não encontrada | A pasta Downloads foi movida ou está na rede. | Confira se a pasta Downloads abre no Explorador. |
| **TRK-603** | Disco cheio ao exportar | O computador está sem espaço. | Libere espaço e exporte de novo. |
| **TRK-604** | Histórico semanal: arquivo aberto | A planilha do histórico está aberta no Excel. | Feche o Excel e clique em Salvar agora, em Configurações › Exportar. |
| **TRK-605** | Histórico semanal: pasta inacessível | A pasta escolhida mudou, está na rede ou no OneDrive desconectado. | Confira a pasta em Configurações › Exportar. |
| **TRK-609** | A exportação falhou | Falha que não se encaixa nos outros casos. | Tente outro formato e mande o código. |

## Tela

*Onde olhar no código:* `core.js` (`api`), `errors.js` (703), `api.py` (702 em `guard`, 704 em `bad_request`).

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-701** | A tela perdeu o contato com o programa | O Track foi fechado ou parou. | Clique em Reabrir o Track. Se não resolver, feche pela bandeja (Sair), abra de novo e fale com o responsável pelo Track da sua área. |
| **TRK-702** | Esta janela é de uma abertura anterior | O Track reiniciou e a tela antiga ficou aberta. | Feche esta janela e abra o Track de novo. |
| **TRK-703** | Algo falhou nesta tela | Erro do programa ao desenhar ou reagir a um clique. | Seus dados estão salvos. Se algo parou de responder, feche e abra o Track. |
| **TRK-704** | A tela pediu algo que o programa não entendeu | Geralmente a tela ficou de uma versão e o programa de outra. | Feche pela bandeja (Sair) e abra de novo. |

## Chamados

*Onde olhar no código:* `tickets.py` (801 a 804 em `read_excel`, a reserva; 811 e 812 em `_read_direct`) e `listweb.py` (807 a 810).

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-801** | Não achei a planilha dos chamados | A pasta está sem um arquivo .xlsx, o nome mudou ou a rede caiu. | Só afeta o Excel de reserva. Confira a pasta em Configurações › Chamados. O arquivo .iqy não serve: abra e salve como .xlsx. |
| **TRK-802** | O Excel não conseguiu atualizar os chamados | O Excel não abriu, ou perdeu o acesso à lista. | Só afeta o Excel de reserva. No computador que atualiza, abra a planilha, clique em Dados › Atualizar Tudo, entre com a sua conta e salve. |
| **TRK-803** | O Excel parou no meio da atualização | Quase sempre é um pedido de login ou um aviso numa janela escondida. | Só afeta o Excel de reserva. No computador que atualiza, abra a planilha, responda ao que aparecer, salve e feche. |
| **TRK-804** | A planilha não é a dos chamados | Falta a tabela ligada à lista ou uma das colunas ID, Título, Responsável e Status. | Só afeta o Excel de reserva. Exporte a lista de novo pela visão com todos os itens e salve como .xlsx na pasta. |
| **TRK-805** | Não deu para gravar os chamados na pasta | Sem permissão para gravar na pasta, ou a rede caiu. | Confira se você consegue criar um arquivo nessa pasta. |
| **TRK-806** | Os chamados falharam | Erro do programa ao trazer os chamados. | O Track tenta de novo sozinho. Se repetir, mande o código. |
| **TRK-807** | A lista de chamados pediu login | A entrada na lista venceu ou ainda não foi feita neste computador. | Em Configurações › Chamados, clique em Entrar na lista. |
| **TRK-808** | Sua conta não pode mudar a lista de chamados | Você consegue ver a lista, mas não editar os itens. | Peça ao dono da lista a permissão de editar, ou encerre pelo botão Abrir no List. |
| **TRK-809** | A lista de chamados não aceitou a mudança | A rede caiu, a lista mudou de lugar ou não tem mais a coluna Status. | O Track tenta de novo sozinho. Se repetir, encerre pelo botão Abrir no List e mande o código. |
| **TRK-810** | O endereço colado parece ser de outra lista | O chamado de mesmo número tem outro título nessa lista, ou não existe lá. Nada foi mudado. | Abra a lista de chamados no navegador, copie o endereço de novo e cole em Configurações › Chamados. |
| **TRK-811** | A sua conta não vê todos os chamados da lista | A lista mostra a você só uma parte dos itens. O Track não usou essa leitura, para não tirar chamados dos colegas. | Deixe conectado alguém que vê a lista inteira. Os seus chamados continuam chegando pela pasta. |
| **TRK-812** | Não deu para ler a lista de chamados | A rede caiu, a lista mudou de lugar ou uma coluna mudou de nome. | O Track tenta de novo sozinho. Se repetir, clique em Entrar na lista, em Configurações › Chamados, e mande o código. |
| **TRK-813** | A lista de chamados não aceitou o comentário | Os comentários podem estar desligados nessa lista, ou a sua conta não pode comentar. O Status não é afetado. | O comentário continua guardado no Track. Se precisar dele na lista, escreva pelo botão Abrir no List e mande o código. |

## Programa

*Onde olhar no código:* O `Detalhe` diz o arquivo e a linha; 902 em `reminders.py`.

| Código | O que aconteceu | Por quê | O que fazer |
|---|---|---|---|
| **TRK-901** | Erro inesperado | Uma situação que o programa não previu. | Repita a ação. Se voltar a acontecer, mande o código com o detalhe. |
| **TRK-902** | Os lembretes falharam | Erro do programa ao conferir os avisos. | O Track tenta de novo em 30 segundos. Se faltar aviso, feche e abra. |
| **TRK-903** | Faltou memória | O computador está com programas demais abertos. | Feche alguns programas e tente de novo. |
