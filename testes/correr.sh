#!/usr/bin/env bash
# Corre os testes todos e diz os que falharam.
#
#   testes/correr.sh                  só os das contas (uns dez minutos: o do servidor com avarias tem de esperar por elas)
#   testes/correr.sh ecra             também as provas no ecrã (uns 40 minutos)
#   testes/correr.sh ecra https://…   as provas no ecrã contra a app publicada
cd "$(dirname "$0")/.." || exit 1
# As provas fazem pastas temporárias, e nem todas as tiram: ficam dentro de uma só, que sai no fim
TMPDIR=$(mktemp -d) || exit 1
export TMPDIR
trap 'rm -rf "${TMPDIR:?}"' EXIT
maus=()
correr() { local nome=$1; shift; printf '%-28s' "$nome"; local t; t=$("$@" 2>/dev/null); local r=$?; echo "$t" | tail -1; if [ $r -ne 0 ]; then maus+=("$nome"); echo "$t" | grep -E 'FALHOU|falhou|Error' | head -8; fi; }
correr ficheiros node testes/ficheiros.mjs
for f in testes/*.test.mjs; do correr "$(basename "$f" .test.mjs)" node "$f"; done
python3 -c 'import talib' 2>/dev/null && correr indicadores.py python3 testes/indicadores.py
python3 -c 'import aiohttp' 2>/dev/null && correr servidor python3 servidor/testes/teste_servidor.py
# As três corretoras ao mesmo tempo: uma a seguir à outra, são treze minutos
avarias() { local i r=0 quem=(); for i in kraken bitstamp hyperliquid; do python3 servidor/testes/teste_avarias.py $i > "$TMPDIR/avarias-$i" & quem+=($!); done; for i in "${quem[@]}"; do wait "$i" || r=1; done; cat "$TMPDIR"/avarias-*; awk '/ de .* certos$/ { a += $1; b += $3 } END { print a " de " b " certos" }' "$TMPDIR"/avarias-*; return $r; }
python3 -c 'import aiohttp' 2>/dev/null && correr servidor/avarias avarias
python3 -c 'import aiohttp' 2>/dev/null && correr servidor/acaso python3 servidor/testes/teste_acaso.py todas 1 8
python3 -c 'import aiohttp' 2>/dev/null && correr servidor/bot python3 servidor/testes/teste_bot.py
python3 -c 'import aiohttp' 2>/dev/null && correr servidor/retiradas python3 servidor/testes/teste_retiradas.py
python3 -c 'import aiohttp' 2>/dev/null && correr servidor/desbloqueios python3 servidor/testes/teste_desbloqueios.py
if [ "$1" = ecra ]; then for f in testes/ecra/*.py; do n=$(basename "$f" .py); case $n in base|bolsas|github|praca) ;; *) correr "ecra/$n" python3 "$f" "${@:2}" ;; esac; done; fi
if [ ${#maus[@]} -gt 0 ]; then echo "FALHARAM: ${maus[*]}"; exit 1; fi
echo "Tudo certo."
