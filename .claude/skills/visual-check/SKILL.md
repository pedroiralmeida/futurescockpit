---
name: visual-check
description: >-
  Abre a app num Chrome a sério, no PC e no telemóvel, fotografa os ecrãs e mede se cumprem as regras do visual (cabem na largura, botões com 40 px, sem
  erros na consola). Usar por iniciativa própria sempre que se mexa no css/, no index.html ou num js/ que desenhe alguma coisa, antes de dizer que está feito.
---

# /visual-check

Não se diz que uma mudança de visual está bem sem a ter visto.

```bash
F="venv/bin/python .claude/skills/visual-check/fotografar.py"
$F posicoes --posicoes                        # um ecrã, no PC e no telemóvel, com posições a fingir
$F tel bot saldos                             # dois ecrãs, só no telemóvel
$F indicadores --moeda SOL --tf 4h --largura 360
$F tel grafico --tocar '#g-abrir .long' --js "document.querySelector('#ordem').scrollHeight"
$F https://pedroiralmeida.github.io/futurescockpit/    # tudo, no que está publicado
```

Os ecrãs são `grafico indicadores quentes alta posicoes resultados bot saldos conta`. Sem nenhum, vão todos (uns dois minutos). Falta o `venv`? O comando está no
passo 5 do `/commit`.

1. Fotografa antes de mexer, com `FOTOS=/tmp/antes` à frente, e outra vez depois.
2. **Abre as fotografias com o Read**, as do PC e as do telemóvel. Os `ok` só dizem que cabe: não veem um texto cortado, duas coisas uma por cima da outra, nem uma cor errada.
3. Compara com as "Regras do visual", no `CLAUDE.md`: azul só no que se carrega e nas linhas dos indicadores, verde e vermelho só para ganho e perda, nada de botões que
   não servem para nada.
4. Experimenta o que se mexe, e não só como aparece ao abrir: `--tocar` abre janelas e muda de separador, e pode repetir-se.

Um `FALHOU` num ecrã em que não mexeste já lá estava: diz-se ao dono, e não se corrige sem ele pedir. Isto não substitui as provas de `testes/ecra/`, que confirmam que as
coisas funcionam. O que falhou aqui e se corrigiu merece lá uma prova.
