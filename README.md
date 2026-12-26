# FuturesCockpit

App para analisar moedas e gerir posições em futuros de cripto, no telemóvel e no computador. Abre em
<https://pedroiralmeida.github.io/futurescockpit/> e instala-se como uma app (Adicionar ao ecrã principal).

## O que faz

- **Gráfico** em direto, com RSI (14 de origem) e CVD. O RSI é o de Wilder, igual ao `talib.RSI` e ao `ta.rsi` do TradingView. O CVD
  soma `2 × volume comprador − volume` de cada vela.
- **Abrir posições** a mercado ou com ordem limite, com tamanho por valor, por margem ou pelo risco até ao stop.
- **Corretora mais barata, escolhida em cada ordem.** Compara o custo real de abrir e fechar aquele valor em cada corretora: comissões
  mais derrapagem no livro de ordens. As exceções estão em `js/rota.js`.
- **Gerir posições**: stop, alvo, fechar em partes, stop na entrada, e uma régua que mostra a distância à liquidação.
- **Aba Indicadores**: só os indicadores que escolheres, o gráfico se quiseres, e a troca de moeda ali mesmo.
- **Aba Resultados**: evolução do PnL por dia ou por trade, e o gráfico de cada trade passado com a entrada e a saída marcadas.
- **Conta simulada**, que é a de origem: preços e livros de ordens verdadeiros, dinheiro a fingir.
- **Conta real**, opcional, através de um servidor teu que guarda as chaves: ver [servidor/LEIA-ME.md](servidor/LEIA-ME.md).

Não há nada para compilar: são ficheiros HTML, CSS e JavaScript servidos tal como estão.

## Onde está cada coisa

| Ficheiro | Para quê |
| --- | --- |
| `js/mercado.js` | Velas e lista de moedas: Binance futuros; se não houver, Binance à vista; depois Hyperliquid |
| `js/indicadores.js` | RSI e CVD |
| `js/corretoras.js` | Comissões, livros de ordens e preço mark de cada corretora |
| `js/rota.js` | Escolha da corretora |
| `js/conta.js` | Conta simulada |
| `js/contas.js`, `js/servidor.js` | Conta em uso (simulada ou real) e ligação ao servidor |
| `js/analise.js` | Contas sobre os trades fechados: PnL acumulado, percentagem com ganho, maior queda |
| `js/grafico.js`, `js/regua.js`, `js/ecra-*.js` | O que se vê |
| `js/loja.js`, `js/sincronizar.js` | O que fica guardado, e a cópia entre dispositivos |
| `dados/mercados.json` | Que moedas há em cada corretora. Refaz-se com `node ferramentas/mercados.mjs` |
| `servidor/` | O servidor das ordens verdadeiras (Python) |

## Mudar alguma coisa

1. Muda os ficheiros.
2. Sobe `VERSAO` no `sw.js`, e em `js/main.js`. Sem isso, os dispositivos ficam com a versão antiga.
3. Corre os testes:

   ```
   node testes/ficheiros.mjs
   node testes/conta.test.mjs
   node testes/analise.test.mjs
   python3 testes/indicadores.py        # precisa de TA-Lib
   python3 servidor/testes/teste_servidor.py
   ```

Este repositório é público: não pode ter chaves, senhas nem dados pessoais.

## Bibliotecas

[Lightweight Charts](https://github.com/tradingview/lightweight-charts), da TradingView (Apache 2.0), e a letra
[B612](https://github.com/polarsys/b612), da Airbus (SIL OFL). As licenças estão ao lado dos ficheiros.
