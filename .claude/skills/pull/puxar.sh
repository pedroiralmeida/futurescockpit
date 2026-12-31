#!/usr/bin/env bash
# Traz o que há de novo no GitHub sem perder o que está por gravar. Usam-no o /pull e o /commit.
#
#   puxar.sh              traz
#   puxar.sh --ver        só diz o que viria
#   puxar.sh --continuar  depois de resolver um conflito com um commit por enviar
#
# Sai com: 0 em dia · 1 há um conflito para resolver · 2 não deu, e ficou tudo como estava
#
# Quem guarda o que está por gravar é o próprio git (--autostash), e não um stash feito à mão: assim volta sozinho quando o rebase acaba ou
# se desiste dele, mesmo que a máquina vá abaixo a meio. As provas estão em testes/skills.test.mjs.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 2
# O rebase volta a assinar os commits que ainda não seguiram, e o repositório é público: nunca com o email de quem está na máquina
export GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com GIT_EDITOR=true

por_resolver() { git -c core.quotePath=false diff --name-only --diff-filter=U; }
a_meio() { [ -d "$(git rev-parse --git-path rebase-merge)" ]; }
guardados() { git stash list | wc -l; }
da_app() { git show "$1:js/main.js" 2>/dev/null | sed -n "s/^const VERSAO = '\(.*\)';.*/\1/p"; }
do_servidor() { sed -n 's/^VERSAO = "\(.*\)".*/\1/p' "$1" 2>/dev/null; }
conflito() { echo "CONFLITO: $1"; por_resolver | sed 's/^/  /'; exit 1; }
CHOCA="um commit teu choca com o que chegou. Resolve os ficheiros e corre 'puxar.sh --continuar'; o que está por gravar volta sozinho no fim. Para desistir: 'git rebase --abort'."

if [ "${1:-}" = --continuar ]; then
  a_meio || { echo "Não há nada a meio."; exit 2; }
  ramo=$(sed 's#^refs/heads/##' "$(git rev-parse --git-path rebase-merge/head-name)") antes=$(cat "$(git rev-parse --git-path rebase-merge/orig-head)")
  while IFS= read -r f; do
    [ -e "$f" ] && grep -qE '^(<{7}|>{7})( |$)' "$f" && conflito "ainda há marcas de conflito em $f."
    git add -A -- "$f"
  done < <(por_resolver)
  rebase=(git rebase --continue)
else
  a_meio && conflito "ficou um a meio: $CHOCA"
  [ -z "$(por_resolver)" ] || conflito "há ficheiros por resolver de outra vez."
  ! git stash list | grep -q ': autostash$' || echo "AVISO: ficou uma cópia de outra vez em 'git stash list' (autostash). Vê se falta alguma coisa, e só depois a apaga."
  ramo=$(git branch --show-current)
  [ -n "$ramo" ] || { echo "Não estás em nenhum ramo. Muda primeiro para o main."; exit 2; }
  git fetch --quiet origin || { echo "O GitHub não respondeu. Não se mexeu em nada."; exit 2; }
  git rev-parse --quiet --verify "origin/$ramo" >/dev/null || { echo "O ramo $ramo ainda não existe no GitHub. Nada para trazer."; exit 0; }
  atras=$(git rev-list --count "HEAD..origin/$ramo")
  echo "ramo $ramo: $atras para trazer, $(git rev-list --count "origin/$ramo..HEAD") por enviar, $(git status --porcelain | wc -l) ficheiros por gravar"
  [ "$atras" -gt 0 ] || { echo "Já está em dia."; exit 0; }
  git log --oneline "HEAD..origin/$ramo" | sed 's/^/  /'
  if [ "${1:-}" = --ver ]; then git diff --stat "HEAD...origin/$ramo"; exit 0; fi
  antes=$(git rev-parse HEAD)
  rebase=(git rebase --autostash "origin/$ramo")
fi

base=$(git merge-base "$antes" "origin/$ramo") stashes=$(guardados)
if ! saida=$("${rebase[@]}" 2>&1); then
  a_meio && conflito "$CHOCA"
  echo "$saida"; echo "Não deu para trazer. Ficou tudo como estava."; exit 2
fi
# O git dá isto por bem feito mesmo quando o que estava por gravar não coube em cima do que chegou: vê-se por ter ficado no stash
[ "$(guardados)" -eq "$stashes" ] || conflito "o que está por gravar choca com o que chegou. Resolve os ficheiros e 'git reset -q'. A cópia de antes está em 'git stash list' (autostash): só se apaga ('git stash drop') depois de se ver que não falta nada."

echo "Trazido: $(git rev-list --count "$base..origin/$ramo") commits."
[ "$(da_app "$antes")" = "$(da_app HEAD)" ] || echo "App: $(da_app "$antes") -> $(da_app HEAD)"
mudou() { ! git diff --quiet "$base" "origin/$ramo" -- "$@"; }
mudou CLAUDE.md && echo "O CLAUDE.md mudou: lê-o outra vez."
mudou servidor/requirements.txt && echo "As bibliotecas do servidor mudaram: volta a instalar o servidor/requirements.txt no venv."
instalado=$(do_servidor /opt/futurescockpit/servidor/servidor.py) codigo=$(do_servidor servidor/servidor.py)
[ -z "$instalado" ] || [ "$instalado" = "$codigo" ] || echo "O servidor desta máquina está na $instalado e o código na $codigo: /deploy atualiza-o."
exit 0
