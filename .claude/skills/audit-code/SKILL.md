---
name: audit-code
description: >-
  Caça aos erros no código que já cá está, uma parte de cada vez. Escolhe onde um erro custa mais dinheiro, confirma cada suspeita, prova-a com um teste que
  falha, corrige, e toma nota para poder continuar noutra sessão. Usar quando o dono pede uma auditoria, uma revisão a fundo ou para procurar erros no projeto.
  Para rever só o que se acabou de mudar, é o /code-review.
---

# /audit-code [ciclos] [ficheiro]

Trabalha em ciclos pequenos, uma parte do código por ciclo, para uma sessão que acabe a meio perder no máximo um achado. Sem número de ciclos, continua até deixar de
encontrar coisas. Não para a meio para pedir autorização: o que for decisão do dono fica guardado e diz-se no fim.

As notas ficam em `auditoria/estado.json`, que o git ignora: **um erro por corrigir não se escreve num repositório público**. Lá dentro: `ciclo` (o que está a meio),
`vistos` (ficheiro, parte e commit em que se viu), `padroes` (as formas de erro que já se confirmaram aqui), `enganos` (suspeitas que não eram nada, e porquê) e
`guardados` (à espera do dono).

## 0. Começar

Lê o estado. Com um ciclo a meio, continua no primeiro achado por acabar. Corre o `/pull` e depois `PATH="$PWD/venv/bin:$PATH" testes/correr.sh`, em segundo plano: o que
já falhava antes não é teu.

## 1. Escolher a parte

Peso do dinheiro × (1 + commits desde que se viu) × 1,5 se nunca se viu. Até 300 linhas de cada vez, porque aqui as linhas são compridas.

| Peso | Onde |
| --- | --- |
| 3 | `servidor/servidor.py`, `servidor/corretoras.py`, `servidor/bot.py`, `servidor/aster.py`, `js/conta.js`, `js/vigia.js`, `js/registos.js`, `js/loja.js` |
| 2 | o resto de `servidor/`, `js/sincronizar.js`, `js/servidor.js`, `js/contas.js`, `js/rota.js`, `js/corretoras.js`, `js/saidas.js`, `js/envios.js`, `js/ecra-ordem.js`, `sw.js`, `js/arranque.js` |
| 1 | gráfico, indicadores, listas de moedas e os outros ecrãs |

## 2. Procurar

Lê a parte, quem a chama e o que ela chama. As regras estão no `CLAUDE.md`, e quase todas nasceram de um erro. Por esta ordem:

1. **Uma regra aplicada só em parte dos sítios.** É onde há mais erros. Quando a parte cumpre uma regra (um limite, uma verificação, um arredondamento, um aviso), procura
   com `grep` todos os outros sítios que a deviam cumprir: long e short, app e servidor, em direto e pelas velas, as três corretoras, a posição toda e um bocado dela.
2. **Contas do dinheiro.** Comissões que não vêm de `taxasDe`, funding contado duas vezes ou nenhuma, fechos parciais que somam mais do que a posição, moedas com
   multiplicador (`1000PEPE`, `kPEPE`), arredondar para o lado errado.
3. **O que falha a meio.** Uma resposta que não veio tratada como um não, o mesmo pedido enviado duas vezes, a máquina que vai abaixo entre duas gravações, uma posição que
   fica sem stop.
4. **Dois dispositivos.** Um registo mudado sem `porRegisto()`, sem `upd` novo, ou apagado em vez de marcado. Um tipo novo que falta em `vazio`, `completar`, `juntar` ou
   `recomecarSimulacao`.
5. **Preços e horas.** Um preço que entra sem passar pela vigia, `Date.now()` onde devia ser `agora()`, velas pedidas para lá do que a bolsa guarda, uma lista vazia, uma
   divisão por zero.
6. **Quem pode o quê, no servidor.** Uma rota sem senha, uma ordem que passa ao lado do limite ou do teto, uma chave que vai parar a uma resposta ou ao registo.

## 3. Cada suspeita: confirmar, provar, corrigir

Uma suspeita é só isso, também quando vem de um subagente: muitas caem ao ler o caminho todo.

1. **Confirma**, a ler o caminho de uma ponta à outra. Se há uma guarda que o evita, vai para `enganos`, com o porquê.
2. **Prova**, com o teste mais pequeno que falha hoje por essa razão, ao lado dos que já há (`testes/*.test.mjs`, `servidor/testes/`, `testes/ecra/`). Se não se consegue
   fazer falhar, não se corrige: toma-se nota.
3. **Corrige.** A mesma falha noutros sítios corrige-se logo. O teste novo passa, e os outros continuam a passar.
4. **Ou guarda**, se for uma decisão do dono: um número da estratégia (`servidor/estrategia.py`, `desbloqueios.py`, `retiradas.py`), o que se envia a uma corretora
   verdadeira, as permissões das chaves, ou qualquer coisa que o `CLAUDE.md` diga que é com ele. A correção e o teste ficam em `auditoria/ciclo<N>.patch`, e a pasta volta
   ao que estava.
5. Escreve no `estado.json` antes de passar à seguinte.

## 4. Fechar o ciclo

Aponta a parte em `vistos` e a forma do erro em `padroes`. Uma linha para o dono (`ciclo 3, js/vigia.js: 1 corrigido, 1 guardado, 2 enganos`) e segue para o próximo. Acaba
quando dois ciclos seguidos em partes de peso 3 não derem nada, ou quando se chegar ao número de ciclos pedido.

## 5. No fim

O que se corrigiu publica-se com o `/commit`. Diz ao dono o que podia ter acontecido com cada erro, em palavras simples, e o que ficou guardado à espera dele. Uma lição que
sirva para o futuro vai para o `CLAUDE.md`, já com o erro corrigido.
