# Track

**Do caos ao feito.** Organizador de tarefas para Windows em que cada entrega vira XP e veste o seu cachorro.

[**Ver o site**](https://educomunaledev.github.io/track-app/) · [**Baixar para Windows**](https://github.com/educomunaledev/track-app/releases/latest/download/Track.zip)

![Quadro do Track](site/src/img/quadro.webp)

- **Quadro** que monta o dia sozinho: o que vence ou foi planejado para hoje já aparece em Hoje.
- **Calendário** com tarefas que se repetem, eventos e feriados nacionais.
- **Anotações** com cadernos, tabelas, desenhos e listas; um trecho vira tarefa.
- **Lembretes** do Windows, mesmo com a janela fechada.
- **Cachorro** com 14 raças e uma fantasia por nível, loja e casinha.
- **Equipe** opcional por uma pasta compartilhada, sem servidor. Cada pessoa escolhe o que mostra.

Sem criar conta. As tarefas ficam no seu computador, em `%LOCALAPPDATA%\Track`, com cópia de segurança diária.

## Instalar

1. Baixe o `Track.zip` e extraia numa pasta fixa, como Documentos.
2. Abra o `Track.exe`. Ele se instala no seu usuário e cria o atalho na área de trabalho.
3. O Windows pode avisar que protegeu o computador, porque o Track não tem assinatura digital: clique em **Mais informações** e em **Executar assim mesmo**. No computador da empresa, siga as regras da TI.

**Atualizar:** baixe o zip novo e coloque, sem extrair, na pasta `versoes`, ao lado da pasta onde você extraiu o primeiro.

## Desenvolver

Python 3.12 ou mais novo, no Windows.

```bash
pip install -e ".[dev]"
python -m pytest -q
python -m track app --sem-janela     # abre no navegador
python scripts/build_exe.py          # dist/Track-X.Y.Z.zip
```

O servidor é FastAPI com SQLite; a tela é HTML, CSS e JavaScript puro, sem bibliotecas. O site fica em `site/`.

## Autor e licença

Criado e desenvolvido por **Eduardo Comunale** ([LinkedIn](https://www.linkedin.com/in/eduardo-comunale-3454b9199/)).
Código sob a licença [MIT](LICENSE). As bibliotecas usadas estão em [LICENCAS-DE-TERCEIROS.md](LICENCAS-DE-TERCEIROS.md).
Os desenhos dos cachorros partiram de imagens feitas com IA.
