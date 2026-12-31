---
name: pull
description: >-
  Traz para esta pasta o que há de novo no GitHub, sem perder o que está por gravar, e resolve os conflitos. Não grava, não envia e não publica.
  Usar quando o dono pede para atualizar a pasta, fazer pull ou ver o que se mudou noutro dispositivo, e antes de começar a mexer no código.
---

# /pull

```bash
.claude/skills/pull/puxar.sh          # traz
.claude/skills/pull/puxar.sh --ver    # só mostra o que viria (--dry-run)
```

Só mexe nesta pasta. Commits, push e publicação são do `/commit`.

| Sai com | Quer dizer | O que se faz |
| --- | --- | --- |
| 0 | Está em dia | Diz o que chegou, em palavras simples, e a versão da app. Se o `CLAUDE.md` mudou, lê-o outra vez antes de mexer em alguma coisa |
| 1 | Há um conflito | Ver aqui em baixo |
| 2 | Não deu, e ficou tudo como estava | Mostra o que ele escreveu. Sem rede, para. Se há aqui um ficheiro novo com o nome de um que vem de lá, vê os dois, junta-os ou muda o nome ao de cá, e repete |

## Conflitos

Os dois lados são mudanças que alguém quis. Nunca se escolhe um às cegas (`--ours`, `--theirs`, `git checkout -- .`): vê-se o que cada um quis fazer
(`git log -p -3 -- <ficheiro>`) e juntam-se. Se não podem ficar os dois, pergunta-se ao dono, com as duas versões explicadas em palavras simples.

- **Um commit por enviar choca com o que chegou.** Resolve os ficheiros e corre `puxar.sh --continuar`. O que estava por gravar volta sozinho no fim. Para
  desistir e ficar como antes: `git rebase --abort`. Não uses `git rebase --continue`, que assina os commits com o email da máquina.
- **O que está por gravar choca com o que chegou.** Resolve os ficheiros e corre `git reset -q`. A cópia de antes fica em `git stash list`, com o nome
  `autostash`: compara com ela (`git stash show -p`), e só depois `git stash drop`.
- **O número da versão** (`js/main.js` e `sw.js`): fica o a seguir ao que chegou. No `README.md` ficam as linhas dos dois.

Depois de um conflito, correm-se `node testes/ficheiros.mjs` e as provas do que se juntou.
