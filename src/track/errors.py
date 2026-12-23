"""Códigos de erro (TRK-000): o mesmo número na tela, no registro e em docs/codigos-de-erro.md.

Quem usa copia o código e manda; com ele e o `where` (arquivo:linha) dá para achar o problema.
Só entra aqui o que é falha. Aviso de preenchimento ("escreva um nome") não tem código.
Número publicado não muda de sentido nem é reaproveitado.
"""

from __future__ import annotations

import errno
import json
import logging
import re
import sqlite3
import sys
import threading
import traceback
from datetime import datetime

from . import __version__, paths

log = logging.getLogger("track")

AREAS = {1: "Abrir o Track", 2: "Seus dados", 3: "Pasta da equipe", 4: "Atualização", 5: "Outlook",
         6: "Exportar e histórico", 7: "Tela", 8: "Chamados", 9: "Programa"}  # fmt: skip

# código: (o que aconteceu, por que costuma acontecer, o que fazer)
CODES: dict[str, tuple[str, str, str]] = {
    "TRK-101": (
        "Faltam arquivos do Track",
        "O Track.exe foi aberto de dentro do .zip ou copiado sozinho, sem a pasta.",
        "Clique no .zip com o botão direito, escolha Extrair Tudo e abra o Track.exe de dentro da pasta Track.",
    ),
    "TRK-102": (
        "O antivírus bloqueou o Track",
        "O antivírus recusou um ou mais arquivos do programa.",
        "Peça para a TI liberar a pasta %LOCALAPPDATA%\\Track. Depois, tente de novo.",
    ),
    "TRK-103": (
        "Uma regra do computador bloqueou o Track",
        "A empresa só deixa abrir programas autorizados.",
        "Só a TI consegue liberar.",
    ),
    "TRK-104": (
        "Disco cheio ao instalar",
        "Não há espaço para copiar a versão nova.",
        "Libere uns 200 MB e abra de novo.",
    ),
    "TRK-105": (
        "A rede caiu durante a instalação",
        "O Track estava copiando os arquivos da pasta da rede.",
        "Confira a rede ou a VPN e tente de novo.",
    ),
    "TRK-106": (
        "O Windows negou acesso aos arquivos do Track",
        "Quase sempre é o antivírus ainda examinando a versão nova.",
        "Espere um minuto e tente de novo.",
    ),
    "TRK-107": (
        "O Track fechou antes de abrir",
        "O programa parou logo no começo.",
        "Tente de novo. Se repetir, mande o registro (botão Ver registro).",
    ),
    "TRK-108": (
        "O programa não respondeu ao abrir",
        "A parte interna do Track não iniciou a tempo: computador muito ocupado ou antivírus.",
        "Feche, espere um minuto e abra de novo.",
    ),
    "TRK-109": (
        "A janela do Track não abriu",
        "O WebView2 (componente do Windows que mostra a tela) falta ou está com problema.",
        "Reinicie o computador. Se repetir, peça para a TI instalar ou reparar o WebView2 Runtime.",
    ),
    "TRK-110": (
        "A tela está demorando para carregar",
        "Computador lento ou arquivo da tela que não carregou.",
        "Feche pela bandeja (Sair) e abra de novo.",
    ),
    "TRK-111": (
        "A tela abriu, mas não conseguiu ler os dados",
        "O programa respondeu com erro logo no começo.",
        "Feche pela bandeja (Sair) e abra de novo.",
    ),
    "TRK-119": (
        "Erro ao abrir sem causa conhecida",
        "Não se encaixa nos outros casos.",
        "Tente de novo. Se repetir, mande o registro (botão Ver registro).",
    ),
    "TRK-201": (
        "Os dados estão ocupados",
        "Outro programa (cópia de segurança, antivírus, OneDrive) está usando o arquivo do Track.",
        "Espere alguns segundos e repita. O que já estava salvo continua salvo.",
    ),
    "TRK-202": (
        "Disco cheio: não deu para salvar",
        "O computador está sem espaço.",
        "Libere espaço e repita a última ação, que não foi salva.",
    ),
    "TRK-203": (
        "Sem permissão para salvar os dados",
        "A pasta %LOCALAPPDATA%\\Track está protegida ou só para leitura.",
        "Reinicie o computador. Se repetir, peça para a TI liberar a pasta.",
    ),
    "TRK-204": (
        "O arquivo de dados está danificado",
        "Costuma acontecer quando o computador desliga no meio de uma gravação.",
        "Não apague nada e mande este código. Há uma cópia por dia, dos últimos 7, em %LOCALAPPDATA%\\Track\\backups.",
    ),
    "TRK-205": (
        "Não deu para abrir os dados",
        "O arquivo do Track não abriu.",
        "Reinicie o computador e tente de novo. Não apague a pasta do Track.",
    ),
    "TRK-206": (
        "O arquivo não é um backup do Track",
        "O arquivo escolhido é outro ou veio incompleto.",
        "Escolha o Track-backup (.json) feito em Configurações › Backup.",
    ),
    "TRK-207": (
        "A cópia de segurança do dia falhou",
        "Pouco espaço ou arquivo em uso.",
        "O Track tenta de novo amanhã. Se repetir, faça um backup em Configurações › Backup.",
    ),
    "TRK-209": (
        "Erro ao ler ou salvar os dados",
        "Falha no arquivo de dados que não se encaixa nos outros casos.",
        "Repita a ação. Se voltar a acontecer, mande o código.",
    ),
    "TRK-301": (
        "Pasta da equipe não encontrada",
        "Fora da rede da empresa, VPN desligada, ou a pasta mudou de lugar.",
        "Ligue a VPN e confira o caminho em Configurações › Equipe. Volta sozinho quando a pasta abrir.",
    ),
    "TRK-302": (
        "Sem permissão na pasta da equipe",
        "O seu usuário não pode gravar nessa pasta, ou outro programa está com o arquivo aberto.",
        "Use Testar conexão em Configurações › Equipe. Se falhar em Gravar, peça acesso de gravação à TI.",
    ),
    "TRK-303": (
        "A rede da pasta da equipe caiu",
        "A conexão com o servidor foi interrompida.",
        "Confira a rede ou a VPN. Volta sozinho.",
    ),
    "TRK-304": (
        "A pasta da equipe está cheia",
        "O servidor está sem espaço ou você chegou ao limite da sua cota.",
        "Avise quem cuida da pasta.",
    ),
    "TRK-309": (
        "Erro na pasta da equipe",
        "Falha que não se encaixa nos outros casos.",
        "Use Testar conexão em Configurações › Equipe e mande o resultado com o código.",
    ),
    "TRK-310": (
        "A atualização do Ranking falhou por dentro",
        "Erro do programa ao juntar os dados da equipe.",
        "O Track tenta de novo em segundos. Se o Ranking parar, mande o código.",
    ),
    "TRK-311": (
        "Uma página da equipe não entrou",
        "Erro do programa ao trazer uma página, um lembrete ou um caderno da pasta da equipe.",
        "As outras continuam chegando e o Track tenta esta de novo. Se a página não aparecer, mande o código.",
    ),
    "TRK-401": (
        "O Windows negou acesso à versão nova",
        "Geralmente o antivírus ainda está examinando os arquivos.",
        "Espere um minuto e clique em Atualizar de novo.",
    ),
    "TRK-402": (
        "Não achei o arquivo da versão nova",
        "O .zip saiu da pasta ou a rede está fora.",
        "Confira a rede ou a VPN. O .zip precisa estar na pasta versoes ou em Downloads.",
    ),
    "TRK-403": (
        "O arquivo da versão nova está incompleto",
        "O .zip ainda estava sendo copiado ou baixou pela metade.",
        "Copie ou baixe o .zip de novo e tente outra vez.",
    ),
    "TRK-404": (
        "O .zip não é do Track",
        "O arquivo tem o nome certo, mas o conteúdo é outro.",
        "Baixe de novo o Track-X.Y.Z.zip original.",
    ),
    "TRK-405": (
        "Disco cheio ao atualizar",
        "Não há espaço para a versão nova.",
        "Libere uns 200 MB e tente de novo.",
    ),
    "TRK-406": (
        "A rede caiu durante a atualização",
        "O arquivo da versão nova estava sendo copiado.",
        "Confira a rede ou a VPN e tente de novo. A versão atual continua funcionando.",
    ),
    "TRK-409": (
        "A atualização falhou",
        "Falha que não se encaixa nos outros casos.",
        "A versão atual continua funcionando. Tente de novo e, se repetir, mande o código.",
    ),
    "TRK-501": (
        "Leitura do Outlook indisponível",
        "Falta no programa a parte que conversa com o Outlook.",
        "Instale a versão mais nova do Track.",
    ),
    "TRK-502": (
        "O Outlook não respondeu",
        "O Outlook clássico está fechado, ou é o Novo Outlook, que não permite a leitura.",
        "Abra o Outlook clássico e clique em Ler agora.",
    ),
    "TRK-503": (
        "Não deu para ler o Outlook",
        "O Outlook abriu, mas recusou a leitura.",
        "Feche e abra o Outlook. Se repetir, use Copiar diagnóstico em Configurações › Outlook.",
    ),
    "TRK-601": (
        "Não deu para gravar o arquivo exportado",
        "Um arquivo com o mesmo nome está aberto no Excel ou no Word, ou a pasta é protegida.",
        "Feche o arquivo e exporte de novo.",
    ),
    "TRK-602": (
        "Pasta de exportação não encontrada",
        "A pasta Downloads foi movida ou está na rede.",
        "Confira se a pasta Downloads abre no Explorador.",
    ),
    "TRK-603": (
        "Disco cheio ao exportar",
        "O computador está sem espaço.",
        "Libere espaço e exporte de novo.",
    ),
    "TRK-604": (
        "Histórico semanal: arquivo aberto",
        "A planilha do histórico está aberta no Excel.",
        "Feche o Excel e clique em Salvar agora, em Configurações › Exportar.",
    ),
    "TRK-605": (
        "Histórico semanal: pasta inacessível",
        "A pasta escolhida mudou, está na rede ou no OneDrive desconectado.",
        "Confira a pasta em Configurações › Exportar.",
    ),
    "TRK-609": (
        "A exportação falhou",
        "Falha que não se encaixa nos outros casos.",
        "Tente outro formato e mande o código.",
    ),
    "TRK-701": (
        "A tela perdeu o contato com o programa",
        "O Track foi fechado ou parou.",
        "Clique em Reabrir o Track. Se não resolver, feche pela bandeja (Sair), abra de novo e fale com o responsável pelo Track da sua área.",
    ),
    "TRK-702": (
        "Esta janela é de uma abertura anterior",
        "O Track reiniciou e a tela antiga ficou aberta.",
        "Feche esta janela e abra o Track de novo.",
    ),
    "TRK-703": (
        "Algo falhou nesta tela",
        "Erro do programa ao desenhar ou reagir a um clique.",
        "Seus dados estão salvos. Se algo parou de responder, feche e abra o Track.",
    ),
    "TRK-704": (
        "A tela pediu algo que o programa não entendeu",
        "Geralmente a tela ficou de uma versão e o programa de outra.",
        "Feche pela bandeja (Sair) e abra de novo.",
    ),
    "TRK-801": (
        "Não achei a planilha dos chamados",
        "A pasta está sem um arquivo .xlsx, o nome mudou ou a rede caiu.",
        "Só afeta o Excel de reserva. Confira a pasta em Configurações › Chamados. O arquivo .iqy não serve: abra e salve como .xlsx.",
    ),
    "TRK-802": (
        "O Excel não conseguiu atualizar os chamados",
        "O Excel não abriu, ou perdeu o acesso à lista.",
        "Só afeta o Excel de reserva. No computador que atualiza, abra a planilha, clique em Dados › Atualizar Tudo, entre com a sua conta e salve.",
    ),
    "TRK-803": (
        "O Excel parou no meio da atualização",
        "Quase sempre é um pedido de login ou um aviso numa janela escondida.",
        "Só afeta o Excel de reserva. No computador que atualiza, abra a planilha, responda ao que aparecer, salve e feche.",
    ),
    "TRK-804": (
        "A planilha não é a dos chamados",
        "Falta a tabela ligada à lista ou uma das colunas ID, Título, Responsável e Status.",
        "Só afeta o Excel de reserva. Exporte a lista de novo pela visão com todos os itens e salve como .xlsx na pasta.",
    ),
    "TRK-805": (
        "Não deu para gravar os chamados na pasta",
        "Sem permissão para gravar na pasta, ou a rede caiu.",
        "Confira se você consegue criar um arquivo nessa pasta.",
    ),
    "TRK-806": (
        "Os chamados falharam",
        "Erro do programa ao trazer os chamados.",
        "O Track tenta de novo sozinho. Se repetir, mande o código.",
    ),
    "TRK-807": (
        "A lista de chamados pediu login",
        "A entrada na lista venceu ou ainda não foi feita neste computador.",
        "Em Configurações › Chamados, clique em Entrar na lista.",
    ),
    "TRK-808": (
        "Sua conta não pode mudar a lista de chamados",
        "Você consegue ver a lista, mas não editar os itens.",
        "Peça ao dono da lista a permissão de editar, ou encerre pelo botão Abrir no List.",
    ),
    "TRK-809": (
        "A lista de chamados não aceitou a mudança",
        "A rede caiu, a lista mudou de lugar ou não tem mais a coluna Status.",
        "O Track tenta de novo sozinho. Se repetir, encerre pelo botão Abrir no List e mande o código.",
    ),
    "TRK-810": (
        "O endereço colado parece ser de outra lista",
        "O chamado de mesmo número tem outro título nessa lista, ou não existe lá. Nada foi mudado.",
        "Abra a lista de chamados no navegador, copie o endereço de novo e cole em Configurações › Chamados.",
    ),
    "TRK-811": (
        "A sua conta não vê todos os chamados da lista",
        "A lista mostra a você só uma parte dos itens. O Track não usou essa leitura, para não tirar chamados dos colegas.",
        "Deixe conectado alguém que vê a lista inteira. Os seus chamados continuam chegando pela pasta.",
    ),
    "TRK-812": (
        "Não deu para ler a lista de chamados",
        "A rede caiu, a lista mudou de lugar ou uma coluna mudou de nome.",
        "O Track tenta de novo sozinho. Se repetir, clique em Entrar na lista, em Configurações › Chamados, e mande o código.",
    ),
    "TRK-813": (
        "A lista de chamados não aceitou o comentário",
        "Os comentários podem estar desligados nessa lista, ou a sua conta não pode comentar. O Status não é afetado.",
        "O comentário continua guardado no Track. Se precisar dele na lista, escreva pelo botão Abrir no List e mande o código.",
    ),
    "TRK-901": (
        "Erro inesperado",
        "Uma situação que o programa não previu.",
        "Repita a ação. Se voltar a acontecer, mande o código com o detalhe.",
    ),
    "TRK-902": (
        "Os lembretes falharam",
        "Erro do programa ao conferir os avisos.",
        "O Track tenta de novo em 30 segundos. Se faltar aviso, feche e abra.",
    ),
    "TRK-903": (
        "Faltou memória",
        "O computador está com programas demais abertos.",
        "Feche alguns programas e tente de novo.",
    ),
}

NET = {53, 54, 59, 64, 67, 121, 1203, 1225, 1231, 1232, 1236}  # erros de rede do Windows
# por área: sem permissão, não achou, rede, disco cheio, outro
_OS = {
    "open": ("TRK-106", "TRK-101", "TRK-105", "TRK-104", "TRK-119"),
    "data": ("TRK-203", "TRK-205", "TRK-205", "TRK-202", "TRK-209"),
    "team": ("TRK-302", "TRK-301", "TRK-303", "TRK-304", "TRK-309"),
    "update": ("TRK-401", "TRK-402", "TRK-406", "TRK-405", "TRK-409"),
    "export": ("TRK-601", "TRK-602", "TRK-602", "TRK-603", "TRK-609"),
    "": ("TRK-901", "TRK-901", "TRK-901", "TRK-202", "TRK-901"),
}


def classify(exc: BaseException, area: str = "") -> str:
    """O código de uma exceção. `area` = onde aconteceu (chaves de `_OS`)."""
    if isinstance(exc, MemoryError):
        return "TRK-903"
    if isinstance(exc, sqlite3.Error):
        t = str(exc).lower()
        for words, code in (
            (("locked", "busy"), "TRK-201"),
            (("full",), "TRK-202"),
            (("readonly", "read-only"), "TRK-203"),
            (("malformed", "not a database", "corrupt"), "TRK-204"),
            (("unable to open",), "TRK-205"),
        ):
            if any(w in t for w in words):
                return code
        return "TRK-209"
    denied, missing, net, full, other = _OS[area]
    if isinstance(exc, OSError):
        if exc.errno == errno.ENOSPC or getattr(exc, "winerror", None) in (39, 112):
            return full
        if getattr(exc, "winerror", None) in NET:
            return net
        if isinstance(exc, PermissionError):
            return denied
        if isinstance(exc, FileNotFoundError):
            return missing
    return other


def tag(code: str, text: str = "") -> str:
    """Texto para a pessoa, com o código no fim. A tela acha o código aí e oferece Copiar erro."""
    assert code in CODES, code
    return f"{(text or CODES[code][0]).rstrip('. ')} ({code})"


def where(exc: BaseException | None) -> str:
    """Arquivo:linha do Track onde quebrou e o tipo do erro. Sem a mensagem: ela pode ter dados da pessoa."""
    if exc is None:
        return ""
    mine = [
        f
        for f in traceback.extract_tb(exc.__traceback__)
        if re.search(r"(^|[\\/])track[\\/][^\\/]+$", f.filename)
    ]
    at = (
        f"{mine[-1].filename.replace(chr(92), '/').rsplit('/', 1)[-1]}:{mine[-1].lineno} {mine[-1].name} · "
        if mine
        else ""
    )
    num = getattr(exc, "winerror", None) or getattr(exc, "errno", None)
    return f"{at}{type(exc).__name__}{f' {num}' if num else ''}"


# ------------------------------------------------------------ últimos erros deste computador
KEEP = 40
_lock = threading.Lock()


def _file():
    return paths.log_dir() / "erros.json"


def recent() -> list[dict]:
    """Do mais novo ao mais velho."""
    try:
        data = json.loads(_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [e for e in data if isinstance(e, dict) and e.get("code") in CODES] if isinstance(data, list) else []  # fmt: skip


def record(code: str, detail: str = "", exc: BaseException | None = None) -> dict:
    """Anota o erro (o mesmo no mesmo lugar e dia só soma). Nunca levanta."""
    now = datetime.now().replace(microsecond=0)
    ev = {"code": code, "where": (detail or where(exc))[:240], "at": now.isoformat(), "n": 1, "version": __version__}  # fmt: skip
    try:
        with _lock:
            rows = recent()
            old = next((e for e in rows if e["code"] == code and e.get("where") == ev["where"]
                        and str(e.get("at"))[:10] == ev["at"][:10]), None)  # fmt: skip
            if old:
                rows.remove(old)
                ev["n"] = int(old.get("n") or 1) + 1
            f = _file()
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(json.dumps([ev, *rows][:KEEP], ensure_ascii=False, indent=1), "utf-8")
    except Exception:  # disco cheio, sem permissão: o erro de verdade já está na tela
        log.warning("não deu para anotar o erro %s", code, exc_info=sys.exc_info())
    log.warning("%s %s", code, ev["where"])
    return ev


def clear() -> None:
    with _lock:
        _file().unlink(missing_ok=True)


def listing() -> list[dict]:
    return [{"code": c, "area": AREAS[int(c[4])], "title": t, "why": w, "fix": f}
            for c, (t, w, f) in CODES.items()]  # fmt: skip
