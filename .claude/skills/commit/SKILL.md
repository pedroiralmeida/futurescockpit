---
name: commit
description: >-
  Grava e publica o que está feito neste projeto. Traz o que houver de novo no GitHub, sobe a versão, confere que não vão chaves nem dados
  pessoais (o repositório é público), corre as provas, faz commits em português, envia para o main e o gh-pages e confirma no site.
  Usar quando o dono pede para gravar, fazer commit, enviar ou publicar.
---

# /commit

Faz de seguida o que está em "Publicar uma versão", no `CLAUDE.md`, sem parar para pedir autorização. Os passos com **trava** não se saltam por
razão nenhuma. Com `--dry-run`, faz os passos 1 a 4, diz o que se ia gravar e em que commits, e para.

## Entra tudo o que está alterado

Todos os ficheiros por gravar no passo 1 fazem parte deste pedido, também os que não foste tu a mudar: a pasta como está é a intenção do dono. Não
se esconde nada num stash, não se grava só uma parte sem o dizer, e não se desiste por haver ficheiros que não se conhecem. Só numa dúvida a sério
sobre um ficheiro se pergunta (`AskUserQuestion`: Incluir, Deixar de fora, Cancelar). O que ficar de fora diz-se no fim.

## 1. Fotografia

```bash
P=.git/commit-em-curso; mkdir -p $P; git rev-parse HEAD > $P/antes; : > $P/mensagem    # o que lá estiver de outra vez fica por baixo
{ git -c core.quotePath=false diff --name-only HEAD; git -c core.quotePath=false ls-files --others --exclude-standard; } | sort -u | tee $P/esperados
git diff HEAD
```

Lê as mudanças todas, e os ficheiros novos. Sem nada por gravar nem commits por enviar, acaba aqui. Fora do `main`, grava e envia só esse ramo, sem
o publicar, e di-lo.

## 2. Trazer o que há de novo

```bash
.claude/skills/pull/puxar.sh && git rev-parse HEAD > .git/commit-em-curso/antes
```

Vem antes das provas, para elas já correrem com o que os outros dispositivos publicaram. Se sair com 1 há um conflito: ver "Conflitos", no `/pull`.

## 3. Versão

**A app mudou** (`js/`, `css/`, `index.html`, `dados/mercados.json`…): sobe a versão nos dois sítios. O segundo número para uma coisa nova, o terceiro
para uma correção.

```bash
V=1.17.0; sed -i "s/^const VERSAO = '[^']*'/const VERSAO = '$V'/" js/main.js; sed -i "s/^const VERSAO = '[^']*'/const VERSAO = 'futurescockpit-v$V'/" sw.js
```

No `README.md`, em "O que mudou na versão…", uma linha por cada coisa que quem usa a app vai notar: o que muda para essa pessoa, e não como foi feito.

**O servidor mudou**: sobe `VERSAO` em `servidor/servidor.py`, junta ao comentário por cima o que esta trouxe, e acerta o número no `servidor/LEIA-ME.md` e em
`ATUAL`, no `js/servidor.js`. É por ele que a app diz ao dono que há um servidor mais novo.

## 4. Conferir (trava)

```bash
node .claude/skills/commit/conferir.mjs
```

Um `BLOQUEIO` resolve-se, e nunca se contorna. Um valor inventado para uma prova constrói-se na própria prova (`'0x' + 'ab'.repeat(32)`). Uma chave
verdadeira que já esteja num commit por enviar obriga a refazê-lo sem ela: apagá-la noutro a seguir não chega, porque vão os dois.
Cada `AVISO` vê-se um a um: um dado verdadeiro de alguém sai, um inventado fica.

## 5. Provas (trava)

```bash
testes/correr.sh                               # mudou só a app: um minuto
PATH="$PWD/venv/bin:$PATH" testes/correr.sh    # mudou o servidor: uns dez minutos, corre-a em segundo plano
```

- Sem o `aiohttp`, as provas do servidor e do bot passam à frente **sem dizer nada**. Se o servidor mudou, as linhas `servidor/…` têm de aparecer. Falta o `venv`?
  `python3 -m venv venv && venv/bin/pip install --require-hashes -r servidor/requirements.txt && venv/bin/pip install playwright && venv/bin/playwright install chromium`
- As provas no ecrã do que se mudou, uma a uma (`venv/bin/python testes/ecra/posicoes.py`). Numa mudança de visual, também o `/visual-check`.
- Só mudaram textos ou skills: chegam `node testes/ficheiros.mjs` e `node testes/skills.test.mjs`.

Uma prova que falha resolve-se pela causa. Não se grava com provas a falhar, nem se muda uma prova só para ela passar.

## 6. Commits

Uma mudança é um commit, com o código, as provas e as linhas do README que são dela. Uma versão da app costuma ser um commit só. Uma correção não se
mistura com uma coisa nova, e uma nota solta fica à parte.

A primeira linha é como as que lá estão (`git log --oneline -20`): `1.17.0: o que passa a acontecer`, ou a parte do projeto quando a app não muda de versão
(`Servidor: …`, `Provas no ecrã: …`, `README: …`, `Notas: …`, `Skills: …`). Minúscula a seguir aos dois pontos, sem ponto final. Por baixo, se for preciso, o
porquê, em frases simples. No fim, as linhas de assinatura que as instruções da sessão mandarem.

A mensagem escreve-se primeiro em `.git/commit-em-curso/mensagem`, para nada do que lá está ser lido como um comando:

```bash
git reset -q                           # o que já estivesse preparado ia à boleia no primeiro commit
git add -- <ficheiros deste commit>    # nunca -A nem .
git diff --cached --name-only          # têm de ser esses, e só esses
git -c user.name=Claude -c user.email=noreply@anthropic.com commit -q -F .git/commit-em-curso/mensagem
```

Todos os commits daqui têm esta identidade. Com a da máquina, o email do dono ficava à vista de toda a gente.

## 7. Não se perdeu nada (trava)

```bash
P=.git/commit-em-curso
comm -23 $P/esperados <({ git -c core.quotePath=false diff --name-only "$(cat $P/antes)"; git -c core.quotePath=false ls-files --others --exclude-standard; } | sort -u)
node .claude/skills/commit/conferir.mjs
```

O `comm` não pode escrever nada: cada ficheiro do passo 1 está num commit ou continua por gravar. A única desculpa é a mesma mudança já ter chegado do GitHub no
passo 2. O `conferir.mjs` corre outra vez porque agora vê também os commits, e o email que levam.

## 8. Publicar

```bash
git push --atomic origin main main:gh-pages && node .claude/skills/commit/publicado.mjs
```

O `publicado.mjs` espera que o site dê a versão desta pasta, o que demora um ou dois minutos. Nunca `--force`. Se o push for recusado, outra sessão publicou
entretanto: volta ao passo 2, vê se o número da versão continua a ser o a seguir ao que está no ar, corre outra vez as provas e envia.

## 9. No fim

```bash
git status --short; git stash list
```

Diz em poucas linhas a versão que ficou no ar, os commits, as provas que correram (e as que passaram à frente) e o que ficou de fora. Se o servidor
instalado ficou para trás do código, diz que falta o `/deploy`.
