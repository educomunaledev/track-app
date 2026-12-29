"""Banco do Track (SQLite em %LOCALAPPDATA%\\Track\\track.db).

Uma conexão só, protegida por trava: o servidor e o agendador de lembretes usam a mesma.
Migrações: cada item de MIGRATIONS roda uma vez, na ordem; `PRAGMA user_version` guarda até
onde foi. Nunca altere uma migração já publicada: acrescente outra no fim.
"""

from __future__ import annotations

import json
import shutil
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path

from . import paths

MIGRATIONS: list[str] = [
    # 1 · versão 0.1.0
    """
    CREATE TABLE columns (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#7c8cff',
        icon TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'normal',   -- normal | today | waiting | radar | done
        archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE tasks (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        column_id INTEGER NOT NULL REFERENCES columns(id),
        position REAL NOT NULL DEFAULT 0,
        priority INTEGER NOT NULL DEFAULT 1,   -- 0 baixa, 1 média, 2 alta
        effort TEXT NOT NULL DEFAULT 'M',      -- P, M, G
        due_date TEXT,                         -- AAAA-MM-DD
        due_time TEXT,                         -- HH:MM
        plan_date TEXT,                        -- dia em que pretende fazer (calendário)
        waiting_for TEXT NOT NULL DEFAULT '',
        waiting_since TEXT,
        checklist TEXT NOT NULL DEFAULT '[]',  -- [{"text":..., "done":bool}]
        recurrence_id INTEGER REFERENCES recurrences(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX tasks_column ON tasks(column_id, position);
    CREATE INDEX tasks_due ON tasks(due_date);
    CREATE TABLE tags (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL DEFAULT '#8b93a7'
    );
    CREATE TABLE task_tags (
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, tag_id)
    );
    CREATE TABLE recurrences (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        column_id INTEGER REFERENCES columns(id),
        priority INTEGER NOT NULL DEFAULT 1,
        effort TEXT NOT NULL DEFAULT 'M',
        tags TEXT NOT NULL DEFAULT '[]',
        checklist TEXT NOT NULL DEFAULT '[]',
        due_time TEXT,
        rule TEXT NOT NULL,                    -- ver recurrence.py
        start_date TEXT NOT NULL,
        lead_days INTEGER NOT NULL DEFAULT 0,  -- cria a tarefa N dias antes da data
        last_date TEXT,                        -- última data já criada
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    );
    CREATE TABLE reminders (
        id INTEGER PRIMARY KEY,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        remind_at TEXT NOT NULL,               -- AAAA-MM-DDTHH:MM
        sent_at TEXT
    );
    CREATE TABLE sent_notices (
        key TEXT PRIMARY KEY,                  -- evita avisar duas vezes a mesma coisa
        sent_at TEXT NOT NULL
    );
    CREATE TABLE xp_log (
        id INTEGER PRIMARY KEY,
        task_id INTEGER,
        xp INTEGER NOT NULL,
        reason TEXT NOT NULL,
        at TEXT NOT NULL
    );
    CREATE TABLE achievements (
        code TEXT PRIMARY KEY,
        unlocked_at TEXT NOT NULL
    );
    CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """,
    # 2 (0.3.0): agenda (minhas / da área), tamanho do cartão; o quadro vira 3 colunas
    # (Pendente, Radar, Concluído; ver Database._three_columns)
    """
    ALTER TABLE tasks ADD COLUMN agenda TEXT NOT NULL DEFAULT 'me';   -- me | area
    ALTER TABLE tasks ADD COLUMN size TEXT NOT NULL DEFAULT 'm';      -- s | m | l
    ALTER TABLE recurrences ADD COLUMN agenda TEXT NOT NULL DEFAULT 'me'
    """,
    # 3 (0.3.4): "Removidas" (lixeira). Antes, remover só arquivava; arquivada sem estar
    # concluída só podia ter vindo de remoção/arquivo manual.
    """
    ALTER TABLE tasks ADD COLUMN removed_at TEXT;
    UPDATE tasks SET removed_at = COALESCE(updated_at, created_at)
        WHERE archived = 1 AND completed_at IS NULL
    """,
    # 4 (0.4.0): ossinhos (moeda da loja), desafios que voltam, armário do mascote e
    # eventos contados pelas conquistas (Hoje zerado, Fechar o dia, exportar)
    """
    CREATE TABLE coin_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,          -- tarefa | reaberta | conquista | desafio | compra | boas-vindas
        task_id INTEGER,
        ref TEXT,
        at TEXT NOT NULL
    );
    CREATE TABLE challenges (
        code TEXT NOT NULL,
        period TEXT NOT NULL,          -- 2026-W50 | 2026-12
        done_at TEXT NOT NULL,
        PRIMARY KEY (code, period)
    );
    CREATE TABLE pet_items (
        item TEXT PRIMARY KEY,
        bought_at TEXT NOT NULL
    );
    CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,            -- today_zero | eod | export
        day TEXT NOT NULL,
        at TEXT NOT NULL
    );
    CREATE INDEX idx_events_kind ON events(kind, day)
    """,
    # 5 (0.5.0): Caderno (páginas livres: texto formatado, tabelas, desenhos)
    """
    CREATE TABLE notebook (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '📄',
        paper TEXT NOT NULL DEFAULT 'plain',   -- plain | lines | grid
        content TEXT NOT NULL DEFAULT '',      -- HTML do editor (limpo pela tela ao abrir/colar)
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        removed_at TEXT
    )
    """,
    # 6 (0.5.0): modelos de tarefa e tempo gasto (cronômetro por tarefa)
    """
    CREATE TABLE templates (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '📋',
        data TEXT NOT NULL DEFAULT '{}',       -- campos da tarefa + due_in (dias até o prazo)
        position REAL NOT NULL DEFAULT 0,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    INSERT INTO templates (name, icon, data, position, created_at) VALUES
      ('Fechamento do mês', '📅', '{"title": "Fechamento do mês", "priority": 2, "due_in": 3, "checklist": [{"text": "Atualizar as bases"}, {"text": "Conferir os números com o mês anterior"}, {"text": "Atualizar o relatório"}, {"text": "Enviar para a área"}]}', 1, datetime('now', 'localtime')),
      ('Pedido de dados', '📨', '{"title": "Pedido de dados: ", "priority": 1, "agenda": "area", "due_in": 2, "checklist": [{"text": "Entender o que precisa e para quando"}, {"text": "Montar a consulta"}, {"text": "Conferir o resultado"}, {"text": "Responder quem pediu"}]}', 2, datetime('now', 'localtime'));
    CREATE TABLE time_log (
        id INTEGER PRIMARY KEY,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        started_at TEXT NOT NULL,
        ended_at TEXT,                         -- vazio = cronômetro ligado
        seconds INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX time_log_task ON time_log(task_id);
    """,
    # 7 (0.5.0): vários cadernos, cada um com suas páginas
    """
    CREATE TABLE notebooks (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '📒',
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    INSERT INTO notebooks (id, name, icon, position, created_at)
        VALUES (1, 'Meu caderno', '📒', 1, datetime('now', 'localtime'));
    ALTER TABLE notebook ADD COLUMN book_id INTEGER REFERENCES notebooks(id);
    UPDATE notebook SET book_id = 1;
    """,
    # 8 (0.6.0): tamanho automático do cartão (médio era o padrão; vira automático)
    """
    UPDATE tasks SET size = 'auto' WHERE size = 'm';
    """,
    # 9 (0.6.0): Caderno com pastas, cor do caderno e subpáginas; 📌 da ordem por data no Quadro
    """
    CREATE TABLE nb_folders (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '',
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    ALTER TABLE notebooks ADD COLUMN folder_id INTEGER;     -- vazio = fora de pasta
    ALTER TABLE notebooks ADD COLUMN color TEXT NOT NULL DEFAULT '';
    ALTER TABLE notebook ADD COLUMN parent_id INTEGER;      -- subpágina de outra página do mesmo caderno
    ALTER TABLE tasks ADD COLUMN pin_date TEXT;             -- 📌: data usada na ordem "Por data" (furou a fila)
    """,
    # 10 (0.6.2): eventos do Calendário (compromisso, aniversário...) e rascunhos das Anotações
    """
    CREATE TABLE cal_events (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'event',     -- appt | event | bday | date
        date TEXT NOT NULL,                     -- primeiro dia (a repetição conta dele)
        time TEXT,                              -- vazio = dia todo
        end_time TEXT,
        agenda TEXT NOT NULL DEFAULT 'me',      -- me | area | world (Datas comemorativas)
        repeat TEXT NOT NULL DEFAULT '',        -- '' | weekly | monthly | yearly
        remind INTEGER,                         -- minutos antes (vazio = sem lembrete)
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    ALTER TABLE notebook ADD COLUMN inbox INTEGER NOT NULL DEFAULT 0;  -- 1 = rascunho, fora dos cadernos
    """,
    # 11: demanda minha que também é da área (aparece no filtro "Da área" e para a equipe)
    """
    ALTER TABLE tasks ADD COLUMN also_area INTEGER NOT NULL DEFAULT 0;
    """,
    # 12: pedidos da equipe (sugerir tarefa): o que chegou (in) e o que eu mandei (out)
    """
    CREATE TABLE team_requests (
        id TEXT NOT NULL,
        dir TEXT NOT NULL,                      -- in | out (mandar para si mesmo tem os dois)
        peer_id TEXT NOT NULL,                  -- quem mandou (in) ou para quem (out)
        peer_nick TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        due_date TEXT,
        priority INTEGER NOT NULL DEFAULT 1,   -- 0 baixa, 1 média, 2 alta
        created_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', -- pending | later | accepted | declined
        answered_at TEXT,
        reason TEXT NOT NULL DEFAULT '',
        snooze_until TEXT,
        task_id INTEGER,
        PRIMARY KEY (id, dir)
    );
    """,
    # 13: status da tarefa ('' = a fazer, doing, finishing). "Aguardando" continua em waiting_since.
    """
    ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT '';
    ALTER TABLE tasks ADD COLUMN status_since TEXT;
    """,
    # 14: sugestão para o colega com todos os campos e que pode ser editada depois de enviada.
    # rev = versão do pedido; ack_rev = última que o Track do colega confirmou (só em dir = out);
    # edit_state = o que aconteceu com a edição: applied | done (já concluída) | removed
    """
    ALTER TABLE team_requests ADD COLUMN due_time TEXT;
    ALTER TABLE team_requests ADD COLUMN agenda TEXT NOT NULL DEFAULT 'me';
    ALTER TABLE team_requests ADD COLUMN checklist TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE team_requests ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE team_requests ADD COLUMN ack_rev INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE team_requests ADD COLUMN edited_at TEXT;
    ALTER TABLE team_requests ADD COLUMN edit_state TEXT NOT NULL DEFAULT '';
    """,
    # 15: lembrete adiado "sem hora": não avisa mais, mas o cartão mostra 🔕 até marcar outra hora
    """
    ALTER TABLE tasks ADD COLUMN remind_paused TEXT;
    -- demanda compartilhada com a equipe: o mesmo share_id na tarefa de cada pessoa
    ALTER TABLE tasks ADD COLUMN share_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE team_requests ADD COLUMN share_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE team_requests ADD COLUMN share_people TEXT NOT NULL DEFAULT '[]';  -- [{id, nick}]
    """,
    # 16: comentário ao concluir (opcional). Em team_requests: o que já foi mandado para quem sugeriu
    # (dir = in) ou o que chegou de quem fez (dir = out)
    """
    ALTER TABLE tasks ADD COLUMN done_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE team_requests ADD COLUMN done_note TEXT NOT NULL DEFAULT '';
    """,
    # 17: lembretes (post-its) das Anotações e versões anteriores das páginas (desfazer um apagão)
    """
    CREATE TABLE stickies (
        id INTEGER PRIMARY KEY,
        text TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT 'yellow',   -- yellow | pink | blue | green | orange | purple
        date TEXT,                              -- opcional: "até quando" (AAAA-MM-DD)
        done INTEGER NOT NULL DEFAULT 0,
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        removed_at TEXT
    );
    CREATE TABLE nb_versions (
        id INTEGER PRIMARY KEY,
        page_id INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        saved_at TEXT NOT NULL                  -- quando a página estava assim
    );
    CREATE INDEX nb_versions_page ON nb_versions (page_id, saved_at);
    """,
    # 18: lembrete (post-it) dentro de um caderno; recorrente no Quadro antes do dia (nasce no Radar e
    # vai sozinha para Pendente lead_days antes; as espaçadas que estavam em 0 passam para 2)
    """
    ALTER TABLE stickies ADD COLUMN book_id INTEGER;             -- NULL = geral
    ALTER TABLE tasks ADD COLUMN rec_auto INTEGER NOT NULL DEFAULT 0;  -- 1 = ainda anda sozinha
    UPDATE recurrences SET lead_days = 2 WHERE lead_days = 0
        AND rule NOT LIKE '%"freq": "daily"%' AND rule NOT LIKE '%"freq": "weekdays"%';
    """,
    # 19: chamados trazidos da lista (tickets.py); title/notes/priority = como vieram da última vez
    """
    CREATE TABLE tickets (
        id INTEGER PRIMARY KEY,                 -- número do chamado na lista
        task_id INTEGER,
        title TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        priority INTEGER NOT NULL DEFAULT 0,
        owner TEXT NOT NULL DEFAULT '',         -- nome escolhido em Configurações quando chegou
        state TEXT NOT NULL DEFAULT 'open'      -- open | closed | moved
    );
    """,
    # 20 (0.8.3): anotações da equipe (nbshare.py). shared_id = id na pasta da equipe; NULL = só minha
    """
    ALTER TABLE nb_folders ADD COLUMN shared_id TEXT;
    ALTER TABLE notebooks ADD COLUMN shared_id TEXT;
    ALTER TABLE notebooks ADD COLUMN shared_sum TEXT NOT NULL DEFAULT '';
    ALTER TABLE notebook ADD COLUMN shared_id TEXT;
    ALTER TABLE notebook ADD COLUMN shared_book TEXT;                    -- caderno da equipe onde ela está na pasta
    ALTER TABLE notebook ADD COLUMN shared_rev INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE notebook ADD COLUMN shared_by TEXT NOT NULL DEFAULT '';  -- quem gravou por último (apelido)
    ALTER TABLE notebook ADD COLUMN shared_at TEXT;
    ALTER TABLE notebook ADD COLUMN shared_sum TEXT NOT NULL DEFAULT '';
    ALTER TABLE stickies ADD COLUMN folder_id INTEGER;                   -- lembrete da pasta (ou book_id = do caderno)
    ALTER TABLE stickies ADD COLUMN shared_id TEXT;
    ALTER TABLE stickies ADD COLUMN shared_in TEXT;                      -- caderno/pasta da equipe onde está na pasta
    ALTER TABLE stickies ADD COLUMN shared_rev INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE stickies ADD COLUMN shared_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE stickies ADD COLUMN shared_sum TEXT NOT NULL DEFAULT '';
    """,
    # 21 (0.8.12): concluir no Track encerra o chamado na lista (listweb.py)
    """
    ALTER TABLE tickets ADD COLUMN sent TEXT NOT NULL DEFAULT '';      -- closed = encerrado na lista por aqui
    ALTER TABLE tickets ADD COLUMN sent_ts REAL NOT NULL DEFAULT 0;    -- quando mexi na lista (epoch)
    ALTER TABLE tickets ADD COLUMN was TEXT NOT NULL DEFAULT '';       -- Status de antes, para reabrir
    ALTER TABLE tickets ADD COLUMN push TEXT NOT NULL DEFAULT '';      -- ask = a pessoa pediu pelo botão
    """,
    # 22 (0.8.12): quando o colega concluiu o que eu sugeri (janela Demandas da equipe)
    """
    ALTER TABLE team_requests ADD COLUMN done_at TEXT;
    """,
    # 23 (0.8.15): anexos da tarefa (files.py) e recorrente semanal feita antes da semana dela
    """
    ALTER TABLE tasks ADD COLUMN rec_day TEXT;                         -- o dia que ela tinha antes de contar para esta semana
    ALTER TABLE tasks ADD COLUMN files TEXT NOT NULL DEFAULT '[]';     -- [{id, kind: file | link, name, size, path}]
    ALTER TABLE team_requests ADD COLUMN files TEXT NOT NULL DEFAULT '[]';  -- in = o que já contei; out = o que recebi
    """,
    # 24 (0.8.18): o comentário da conclusão também vai para o chamado na lista (listweb.py).
    # O que já estava concluído conta como levado: comentário antigo nunca aparece na lista sozinho
    """
    ALTER TABLE tickets ADD COLUMN note TEXT NOT NULL DEFAULT '';      -- o comentário que a lista já tem
    ALTER TABLE tickets ADD COLUMN note_id TEXT NOT NULL DEFAULT '';   -- número dele lá, para trocar se eu editar
    UPDATE tickets SET note = COALESCE((SELECT done_note FROM tasks t WHERE t.id = tickets.task_id AND t.completed_at IS NOT NULL), '');
    """,
    # 25 (0.8.21): anotações da equipe se juntam (nb_base = as últimas versões que já estiveram na pasta, para
    # saber o que cada um mudou) e caderno ou página pode ir só para algumas pessoas (share_to; vazio = todos)
    """
    CREATE TABLE nb_base (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sid TEXT NOT NULL,                       -- shared_id da página
        sig TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT '', paper TEXT NOT NULL DEFAULT 'plain',
        content TEXT NOT NULL DEFAULT '', removed INTEGER NOT NULL DEFAULT 0,
        parent TEXT NOT NULL DEFAULT '',
        chain TEXT NOT NULL DEFAULT '[]'         -- assinaturas das versões anteriores dela
    );
    CREATE INDEX nb_base_sid ON nb_base (sid, id);
    ALTER TABLE notebooks ADD COLUMN share_to TEXT NOT NULL DEFAULT '';     -- [{id, nick}] | '' = todos da equipe
    ALTER TABLE notebooks ADD COLUMN share_owner TEXT NOT NULL DEFAULT '';  -- team_id de quem escolheu as pessoas
    ALTER TABLE notebook ADD COLUMN own_share TEXT;                         -- página compartilhada sozinha: a pasta dela
    ALTER TABLE notebook ADD COLUMN share_to TEXT NOT NULL DEFAULT '';
    ALTER TABLE notebook ADD COLUMN share_owner TEXT NOT NULL DEFAULT '';
    """,
    # 26: lembrete da equipe marcado para uma pessoa
    """
    ALTER TABLE stickies ADD COLUMN person TEXT NOT NULL DEFAULT '';       -- team_id
    ALTER TABLE stickies ADD COLUMN person_nick TEXT NOT NULL DEFAULT '';
    """,
]

# (nome, cor, ícone, tipo): Pendente usa o tipo "normal"
DEFAULT_COLUMNS = [
    ("Pendente", "#7c8cff", "", "normal"),
    ("Radar", "#45aaf2", "", "radar"),
    ("Concluído", "#26de81", "", "done"),
]

DEFAULT_SETTINGS = {
    "summary_time": "09:00",  # resumo do dia
    "summary_enabled": True,
    "evening_enabled": True,  # resumo do fim do dia (feitas x ficaram, jogar para amanhã)
    "evening_time": "18:00",
    "due_lead_minutes": 30,  # aviso antes do horário de entrega
    "due_day_before": True,  # aviso na véspera (no horário do resumo)
    "game_reset_at": "",  # ranking/nível zerados em (Configurações › Equipe); antes disso não conta
    "team_reset_id": "",  # último "zerar" da equipe que este Track já aplicou
    "autostart_show": False,  # aberto pelo Windows: mostra a janela (False = fica na bandeja)
    "autostart_last": "",  # última vez que o Windows abriu o Track (para a pessoa conferir)
    "news_seen": "",  # última versão cujas novidades a pessoa já viu
    "onboard": False,  # True só em banco recém-criado (_seed): abre "Crie o seu cachorro"
    "steps": "",  # Primeiros passos (steps.py): "card" só em banco recém-criado (_seed); "list" = tirou do Quadro
    "steps_lead": None,  # acompanha outras pessoas? (só muda o que os Primeiros passos sugerem)
    "steps_ok": [],  # passos conferidos ou dispensados; "p:<id>" = pessoa que o dono dispensou
    "waiting_nudge_days": 3,  # cobrar "aguardando" parado há N dias
    "sound": True,
    "confetti": True,
    "theme": "dark",
    "weekend_streak": False,  # fim de semana conta para a sequência?
    "notifications": True,  # False = nada no canto da tela: os avisos esperam a janela abrir
    "notify_off": False,  # nenhum aviso na tela: tudo só na caixa do 🔔
    # tipos que podem aparecer; desligado = silencioso, só na caixa (reminders.KINDS)
    "notify_tasks": True,
    "notify_team": True,
    "notify_fun": True,
    "notify_update": True,
    "notify_game": True,  # conquistas, missões e baú (só a tela usa)
    "asked_radar": False,  # demandas aceitas antes da 0.8.22 já passaram a andar pela data
    "rec_linked": False,  # cartões soltos pelo "Repetir" antigo já foram ligados à recorrência
    "team_clean_id": "",  # pedido de limpeza das repetidas que este Track já atendeu
    "tell_edits": True,  # mudar uma demanda designada avisa quem faz
    "team_auto": False,  # demanda de colega entra no quadro sem perguntar
    "tickets_enabled": False,  # chamados da lista no Quadro (tickets.py)
    "tickets_path": "",
    "tickets_name": "",  # o nome da pessoa na coluna Responsável
    "tickets_named_id": "",  # último nome definido pelo admin que já apliquei
    "tickets_refresh": False,  # este computador atualiza a planilha para todos
    "tickets_write": False,  # concluir no Track encerra na lista, com a conta da pessoa (listweb.py)
    "tickets_write_since": "",  # quando ligou: o que foi concluído antes não vai sozinho
    "tickets_linked": "",  # a lista em que esta pessoa já entrou (caminho dela); "-" = ainda não entrou
    "tickets_since": 0,  # quando ligou (epoch): com dois ligados, vale o mais novo
    "tickets_uid": "",  # este Track, no arquivo dos chamados
    "tickets_dir_id": "",  # última pasta indicada pelo admin que já apliquei
    "tickets_auto_path": "",  # pasta que entrou sozinha (a escolhida à mão nunca é trocada)
    "notify_tickets": None,  # avisos dos chamados; None = segue `notify_team`
    "notice_box": [],  # caixa do 🔔: últimos avisos [{n, at, title, body, kind, task_id, read}]
    "notices_later": [],  # avisos sem tarefa (evento) adiados: [{at, title, body, kind}]
    "archive_done_after_days": 14,
    # vários cachorros (0.7.11): as chaves pet_* são sempre do cachorro escolhido (pet_dog); os outros
    # ficam aqui, na ordem: [{id, name, look, outfit, breed, color, extra, gender, temper}]
    "pets": [],
    "coins_back": [],  # cópias "antes-de-zerar" de onde os ossinhos já foram devolvidos
    "pet_dog": "1",
    "pet_name": "",  # nome do mascote (casinha)
    "pet_look": 0,  # visual de qual nível ele usa (0 = o nível atual; -1 = sem roupa)
    "pet_outfit": {},  # lugar -> item comprado ou "none"
    "pet_anim": True,  # mascote animado
    "lite_mode": False,
    "ui_zoom": 1.0,  # zoom da janela (Ctrl + rodinha); 1 = normal
    "gpu_off": False,  # desenhar sem a placa de vídeo (vale ao abrir o Track de novo)
    "gpu_lost": [],  # quando o desenho pela placa de vídeo caiu (últimas 10)
    "pets_dressed": False,  # roupas antigas já foram para os outros cachorros (store._dress_pack)
    "xmas_gift": 0,
    "nb_notes_out": [],  # anotações da equipe: avisos "Notificar" que mandei (nbshare.py)
    "nb_notes_seen": [],  # e os dos colegas que já avisei
    "nb_templates": [],  # modelos de página feitos pela pessoa (0.8.4)
    "nb_editing": {},  # página da equipe que estou editando {page, at}
    "nb_share_left": [],  # o que dividiram comigo e eu removi (0.8.21): não volta
    "nb_from_others": None,  # caderno "Compartilhadas comigo"
    "nb_share_gone": [],  # cadernos da equipe apagados aqui (somem para todos)  # ano do último presente de Natal (store.xmas_gift)  # modo leve (0.8.3): sem animação, desenho simples, sem música nem confete
    "pet_breed": "vira",  # raça (pet.BREEDS)
    "pet_house": {},
    "pet_gender": "",  # m | f | "" (não disse): textos (ele/ela) e cílios no desenho
    "pet_temper": "surprise",  # com visitas (Ranking): nice | wild | surprise
    "pet_extra": {},  # cores extras do cachorro (pet.clean_extra): marcas, orelhas, olhos  # casinha (pet.clean_house): modelo, telhado, parede, placa
    "pet_coats": {},  # cores que o cachorro usou em cada raça (pet.clean_coats)
    "pet_color": "",  # cor (pet.COLORS); "" = a cor típica da raça
    "recap_popup": True,  # mostrar a retrospectiva sozinha no último dia útil do mês
    "back_popup": True,  # o cachorro dá as boas-vindas no ano novo e na volta de dias sem abrir
    "back_last": "",  # último dia (AAAA-MM-DD) com a janela à vista da pessoa; só neste computador
    "back_year": 0,  # último ano em que o "Feliz ano novo" apareceu
    "recap_seen": "",  # último mês mostrado (AAAA-MM)
    "missions_day": {},  # {"day": AAAA-MM-DD, "codes": [...]} missões sorteadas do dia
    "chest_last": {},  # prêmio do último baú aberto
    "outlook_enabled": False,  # ler reuniões do Outlook clássico (só leitura)
    "history_enabled": True,  # salvar o Excel de cada semana fechada (history.py)
    "history_dir": "",  # "" = Documentos\\Track - histórico
    "history_last_week": "",  # domingo da última semana já salva (AAAA-MM-DD)
    "history_last_run": "",
    "history_error": "",
    "team_dir": "",  # pasta da equipe (team.py); "" = fora da equipe
    "team_nick": "",  # apelido que a equipe vê
    "team_id": "",  # id do meu arquivo na pasta (gerado ao entrar)
    "team_named_id": "",  # última troca de apelido feita pelo admin que já apliquei
    "team_removed_id": "",  # última remoção pelo admin que já apliquei
    "team_play": True,  # reações e travessuras no pódio (desligado: não recebe nem manda)
    "team_strip": False,  # a equipe no topo do Quadro, para abrir o de cada um com um clique
    "team_jokes": True,  # o meu cachorro faz piada comigo para quem visita e no Parque
    "team_fun": [],  # o que eu mandei nos últimos 7 dias (vai no meu arquivo da equipe)
    "team_unsent": [],  # respostas a pedidos que a rede não deixou gravar: tenta de novo
    "team_files_out": [],  # pedidos com anexo que ainda falta copiar para a pasta (files.py)
    "team_done_since": "",  # conclusões de tarefa sugerida contam para quem sugeriu a partir daqui
    "team_share_seen": [],  # conclusões de demanda compartilhada que já me avisaram
    "team_admin_told": False,  # já avisou que virei admin
    "team_share_notes": [],  # demandas compartilhadas (share_id) em que as minhas anotações vão junto
    "team_marks_off": [],  # marcas de travessura que eu já tirei
    "team_fun_seen": [],  # ids que já me avisaram
    "team_share": "area",  # o que a equipe vê do meu quadro: rank (nada) | area | all (#privado nunca)
}


def now_iso() -> str:
    return datetime.now().replace(microsecond=0).isoformat(timespec="minutes")


def today_iso() -> str:
    return date.today().isoformat()


class Database:
    def __init__(self, file: Path | None = None) -> None:
        self.file = file or paths.db_file()
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(self.file, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.execute("PRAGMA journal_mode = WAL")
        self.migrate()

    # ------------------------------------------------------------ básico
    def migrate(self) -> None:
        with self.lock:
            current = self.conn.execute("PRAGMA user_version").fetchone()[0]
            for n, script in enumerate(MIGRATIONS[current:], start=current + 1):
                self.conn.executescript("BEGIN;" + script + f"; PRAGMA user_version = {n}; COMMIT;")
            if current == 0:
                self._seed()
            elif current < 2:
                self._three_columns()
            if 0 < current < 4:
                self._welcome_coins()

    def _welcome_coins(self) -> None:
        """Quem já usava o Track começa com os ossinhos do que já concluiu e conquistou."""
        from . import gamification as gm

        per_task = self.all(
            "SELECT task_id, SUM(xp) AS xp FROM xp_log WHERE task_id IS NOT NULL "
            "GROUP BY task_id HAVING SUM(xp) > 0"
        )
        total = sum(gm.task_coins(r["xp"]) for r in per_task)
        total += sum(gm.ach_coins(r["code"]) for r in self.all("SELECT code FROM achievements"))
        if total:
            with self.tx() as c:
                c.execute(
                    "INSERT INTO coin_log (amount, reason, at) VALUES (?, 'boas-vindas', ?)",
                    (total, now_iso()),
                )

    def _seed(self) -> None:
        with self.tx() as c:
            for pos, (name, color, icon, kind) in enumerate(DEFAULT_COLUMNS):
                c.execute(
                    "INSERT INTO columns (name, color, icon, position, kind) VALUES (?,?,?,?,?)",
                    (name, color, icon, pos, kind),
                )
            # primeiro acesso de verdade: banco novo. Atualização nunca passa por aqui.
            c.execute("INSERT INTO settings (key, value) VALUES ('onboard', 'true')")
            c.execute("INSERT INTO settings (key, value) VALUES ('steps', '\"card\"')")

    def _three_columns(self) -> None:
        """0.3.0: o quadro passa a ter só Pendente, Radar e Concluído.

        Hoje, A fazer, Aguardando e colunas criadas pela pessoa viram Pendente (na ordem em que
        estavam). O que estava em Hoje sem data ganha "planejado para hoje"; o que estava em
        Aguardando continua marcado como aguardando.
        """
        today = today_iso()
        with self.tx() as c:
            cols = [
                dict(r) for r in c.execute("SELECT * FROM columns ORDER BY archived, position, id")
            ]
            if not cols:
                return

            def first(*kinds):
                return next((col for k in kinds for col in cols if col["kind"] == k), None)

            keep = {}
            for kind, fallback in (("normal", ("normal", "today", "waiting")), ("radar", ("radar",)),
                                   ("done", ("done",))):  # fmt: skip
                col = first(*fallback)
                if col is None:
                    cur = c.execute(
                        "INSERT INTO columns (name, color, icon, position, kind) VALUES ('', '', '', 0, ?)",
                        (kind,),
                    )
                    col = {"id": cur.lastrowid, "kind": kind}
                keep[kind] = col["id"]
            c.execute(
                "UPDATE tasks SET plan_date = ? WHERE plan_date IS NULL AND due_date IS NULL "
                "AND completed_at IS NULL AND column_id IN (SELECT id FROM columns WHERE kind = 'today')",
                (today,),
            )
            c.execute(
                "UPDATE tasks SET waiting_since = ? WHERE waiting_since IS NULL "
                "AND column_id IN (SELECT id FROM columns WHERE kind = 'waiting')",
                (today,),
            )
            target = {}
            for col in cols:
                kind = col["kind"] if col["kind"] in ("radar", "done") else "normal"
                target[col["id"]] = keep[kind]
            # posições: na ordem das colunas antigas
            order = {kid: [] for kid in keep.values()}
            for col in cols:
                for t in c.execute(
                    "SELECT id FROM tasks WHERE column_id = ? ORDER BY position, id", (col["id"],)
                ).fetchall():
                    order[target[col["id"]]].append(t[0])
            for kid, ids in order.items():
                for pos, tid in enumerate(ids):
                    c.execute(
                        "UPDATE tasks SET column_id = ?, position = ? WHERE id = ?", (kid, pos, tid)
                    )
            for col in cols:
                if col["id"] not in keep.values():
                    c.execute(
                        "UPDATE recurrences SET column_id = ? WHERE column_id = ?",
                        (target[col["id"]], col["id"]),
                    )
                    c.execute("DELETE FROM columns WHERE id = ?", (col["id"],))
            for pos, (name, color, icon, kind) in enumerate(DEFAULT_COLUMNS):
                c.execute(
                    "UPDATE columns SET name = ?, color = ?, icon = ?, position = ?, archived = 0 "
                    "WHERE id = ?",
                    (name, color, icon, pos, keep[kind]),
                )

    @contextmanager
    def tx(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            self.conn.execute("BEGIN")
            try:
                yield self.conn
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
            self.conn.execute("COMMIT")

    def all(self, sql: str, args: tuple = ()) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def one(self, sql: str, args: tuple = ()) -> dict | None:
        with self.lock:
            row = self.conn.execute(sql, args).fetchone()
            return dict(row) if row else None

    def scalar(self, sql: str, args: tuple = ()):
        with self.lock:
            row = self.conn.execute(sql, args).fetchone()
            return row[0] if row else None

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    # ------------------------------------------------------------ configurações
    def settings(self) -> dict:
        out = dict(DEFAULT_SETTINGS)
        for r in self.all("SELECT key, value FROM settings"):
            try:
                out[r["key"]] = json.loads(r["value"])
            except ValueError:
                pass
        return out

    def set_settings(self, values: dict) -> dict:
        with self.tx() as c:
            for k, v in values.items():
                if k not in DEFAULT_SETTINGS:
                    continue
                c.execute(
                    "INSERT INTO settings (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (k, json.dumps(v)),
                )
        return self.settings()

    # ------------------------------------------------------------ cópias de segurança
    def _copy_to(self, target: Path) -> None:
        tmp = target.with_suffix(".tmp")
        with self.lock:
            dst = sqlite3.connect(tmp)
            try:
                self.conn.backup(dst)
            finally:
                dst.close()
        shutil.move(tmp, target)

    def backup_named(self, name: str) -> Path:
        """Cópia extra que a limpeza diária (track-*.db) não apaga."""
        folder = self.file.parent / "backups"
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f"{name}.db"
        self._copy_to(target)
        return target

    def backup(self, keep: int = 7) -> Path | None:
        """Cópia do dia em backups\\track-AAAA-MM-DD.db (uma por dia; guarda as últimas `keep`)."""
        folder = self.file.parent / "backups"
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f"track-{today_iso()}.db"
        if target.exists():
            return None
        self._copy_to(target)
        olds = sorted(folder.glob("track-*.db"))
        for f in olds[:-keep]:
            f.unlink(missing_ok=True)
        return target
