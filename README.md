# Futures Cockpit

App para analisar moedas e gerir posições em futuros de cripto, no telemóvel e no computador. Abre em
<https://pedroiralmeida.github.io/futurescockpit/> e instala-se como uma app.

## Instalar

- **Android (Chrome):** abre o link e toca em **Instalar**, na barra de cima. Também dá pelo menu ⋮, em **Instalar app** ou
  **Adicionar ao ecrã principal** e depois **Instalar**. "Criar atalho" só põe um link.
- **iPhone (Safari):** Partilhar e depois **Adicionar ao ecrã principal**.
- **PC (Chrome ou Edge):** ícone de instalar, à direita na barra do endereço. Para a app ficar à parte do teu Chrome e das
  extensões dele: no Windows, já instalada, **Conta → Janela só da app → Separar**.

## O que faz

- **Abas** sempre à vista: em cima no PC, em baixo no telemóvel. No telemóvel, Moedas tem as Hot coins e Em alta, e Posições tem também os Resultados.
- **Gráfico** em direto. Em cima, como nas corretoras: a moeda, o preço em grande (verde se subiu nas últimas 24 horas, vermelho se
  desceu), a variação de 24 horas e o funding da Binance e da MEXC, com o tempo que falta para o próximo pagamento.
- **Três ferramentas para desenhar** no gráfico. Tocar num desenho mostra uma barra com as opções dele e um caixote do lixo para o apagar.
  - **Retração de Fibonacci**, com os níveis e as cores à escolha. Cada ponto fica sempre na ponta da
    wick mais perto do rato (ou do dedo), tanto a desenhar como a arrastar.
  - **VWAP ancorado**, High ou Low, como no TradingView: é a conta do `ta.vwap(high)` e do `ta.vwap(low)`. É só uma linha, sem bandas:
    laranja-escura na High, verde-escura na Low.
  - **Perfil de volume ancorado**, com POC, VAH e VAL (cada linha liga-se e desliga-se nos ajustes do perfil), feito com as velas
    mais finas que couberem desde a âncora.
- **Abrir posições** a mercado ou com ordem limite, com tamanho por valor, por margem ou pelo risco até ao stop.
- **Corretora mais barata, escolhida em cada ordem.** Compara o custo real de abrir e fechar aquele valor em cada corretora: comissões
  mais derrapagem no livro de ordens. Se a mais barata não tiver saldo, vai para a seguinte que tenha; se nenhuma chegar à alavancagem
  pedida, usa o máximo da que escolher e diz-o. Se a moeda só existir numa corretora que não estás a usar, o bilhete propõe a troca. As
  regras estão em `js/rota.js`.
- **Gerir posições**, como nas corretoras. No cartão de cada posição o stop e o alvo estão sempre à vista, e um toque abre a
  janela para os mudar. Podem ser vários, cada um a fechar uma parte da posição. O botão Fechar fecha a mercado ou põe uma ordem a
  limite, para 25, 50, 75 ou 100 % da posição. No gráfico, os stops e os alvos têm uma etiqueta que se arrasta. Uma régua mostra a
  distância à liquidação.
- **Aba Indicadores**: só os indicadores que escolheres, o gráfico se quiseres, e a troca de moeda ali mesmo. Cada indicador tem
  uma roda dentada ao lado do nome, que abre os ajustes dele.
  - RSI (14 de origem): o de Wilder, igual ao `talib.RSI` e ao `ta.rsi` do TradingView. Pode fazer-se com o fecho ou com outro
    preço da vela.
  - Divergências do RSI, desenhadas por cima dele: uma linha entre dois pivots do RSI e a etiqueta Bull ou Bear no pivot novo. É o
    sistema do bot de 15 minutos, com os valores do "RSI Divergence Indicator" do TradingView: 5 velas de cada lado do pivot, 5 a
    60 velas entre os dois, bullish e bearish ligadas, escondidas desligadas. As regras estão no princípio de `js/divergencias.js`.
  - CVD: soma `2 × volume comprador − volume` de cada vela.
  - Open interest, em velas: verde quando entram contratos nessa vela, vermelha quando saem. Binance + Bybit + Gate, ou só a Binance,
    em moedas ou em dólares. Cada contrato conta uma vez. Recuando no gráfico, vai até ao fim de 2021 (na BTC, a setembro de 2020):
    para trás dos 30 dias da API, a Binance publica um ficheiro por dia. A Gate só guarda 180 dias; antes disso soma-se o peso que ela
    tinha, e a legenda marca o valor com ≈.
  - Liquidações, em barras por vela e em dólares: shorts liquidados a verde, para cima; longs liquidados a vermelho, para baixo.
    Binance + Bybit + OKX + Gate, ou só a Binance. Os limites estão mais abaixo.
- **Aba Hot coins**: as 50 moedas que estão a negociar mais acima do normal delas. Compara o volume das últimas 24 horas com
  o de um dia normal dessa moeda (o dia do meio dos últimos 30) e diz quantas vezes é. Têm lugar primeiro as que passam de 3
  vezes e negoceiam o bastante para se entrar e sair; os lugares que sobram são das seguintes mais acima do normal. Ao lado, a última hora face ao que é habitual a essa hora do dia, para se ver se ainda está a
  acontecer. Tocar numa moeda abre-a no gráfico. Não é sinal de compra nem de venda.
- **Aba Em alta**: as 50 moedas que mais subiram nos últimos 5 dias, entre as que têm um market cap acima de 50 milhões de dólares. A subida é
  o preço de agora face ao de há 120 horas, e ao lado está o desenho desses 5 dias. O market cap é o número de moedas em circulação, que vem
  do CoinGecko, vezes o preço de agora. "Mexe por dia" é quanto o preço anda, em média, do mínimo ao máximo de cada dia (os últimos 14 completos): a
  branco está a metade da lista que mexe mais, que é onde há mais vezes subidas grandes, e também quedas grandes. Tocar numa moeda abre-a no
  gráfico. Não é sinal de compra.
- **Só as que posso comprar**, um filtro nessas duas abas: ficam só as moedas que se negoceiam nas corretoras onde há dinheiro livre, e a lista
  volta a encher-se até 50.
- **Ecrã inteiro** no gráfico e nos indicadores. Sai-se pelo mesmo botão, com Esc ou com o voltar do telemóvel.
- **Botão de voltar do telemóvel**: desfaz o último passo dentro da app (o ecrã ou a moeda anterior, a janela ou o bilhete que
  estiver aberto) e só sai da app quando já não houver nada para trás.
- **Aba Bot**: um bot que compra sozinho moedas pequenas que acabaram de explodir e têm o perfil das que costumam dar pumps, com dinheiro a fingir e os
  livros de ordens verdadeiros da Aster. Corre no teu servidor, com a app fechada. Mostra o valor da conta dele, a lista de cada dia, as apostas abertas e
  fechadas, e a lista de vigia. Pode pedir-te confirmação antes de cada compra e mandar avisos para o telemóvel. Ao mesmo tempo, e com o mesmo dinheiro,
  vende a descoberto as moedas que vão ter um grande desbloqueio e as que a Binance anuncia que vai retirar. As regras estão mais abaixo.
- **Aba Saldos**: o que há em cada corretora e em cada wallet (saldo, livre, em margem, em aberto e comissões), a escolha das três
  corretoras em uso, e transferências de USDC e USDT de uma conta para outra, com a comissão e o tempo de cada uma. Na conta simulada fazem-se
  logo. Na real, a app mostra os passos, com o endereço e o valor prontos a copiar: não tem maneira de levantar dinheiro.
- **Aba Resultados**: evolução do PnL por dia ou por trade, e o gráfico de cada trade passado com a entrada e a saída marcadas, e por
  baixo o RSI, o open interest e as liquidações dessa altura.
- **Conta simulada**, que é a de origem: preços e livros de ordens verdadeiros, dinheiro a fingir.
- **Conta real**, opcional, através de um servidor teu que guarda as chaves: ver [servidor/LEIA-ME.md](servidor/LEIA-ME.md).

Não há nada para compilar: são ficheiros HTML, CSS e JavaScript servidos tal como estão.

## O bot

Corre no servidor (`servidor/bot.py`), e não precisa de conta em corretora nenhuma: a conta é a fingir. Compra e vende nos livros de ordens que a Aster
tem nesse instante, com os mínimos, as comissões e o funding dela, e as vendas só contam quando o preço passa mesmo por elas.

Faz três coisas ao mesmo tempo, com o mesmo dinheiro: compra **pumps**, que é para isso que existe, e vende a descoberto **antes dos grandes desbloqueios** e **as moedas que a Binance
retira**. Estas duas usam o dinheiro que os pumps deixam livre, e cada uma pode desligar-se à parte.

- **O que se ganhou em juntá-las.** O código, tal como está aqui, repetiu os quinze meses de outubro de 2025 a dezembro de 2026 com as três na mesma conta. Só com os pumps, a conta passava a 3,5
  vezes o que era; com as três, a 4,7. A maior queda passou de 12 % para 13 %. Usava em média 42 % do dinheiro, 90 % no pior dia, e nunca faltou para um pump. Foi com esses meses que as
  regras se escolheram: não dizem o que vai render.
- **O que têm em comum.** Os tamanhos saem do total da conta. Uma moeda que uma delas tenha comprada ou vendida, as outras não lhe tocam. Desligar o bot desliga as três, e recomeçar limpa-as todas.

**Os pumps** (`servidor/bot.py` e `servidor/estrategia.py`).

- **Que moedas.** As que não têm mercado à vista na Binance, estão no Binance Alpha, mexem sem seguir a Bitcoin e têm os futuros mais caros do que o
  índice. Valem entre 3 e 200 milhões de dólares e têm futuros há mais de um mês.
- **Quando compra.** Todos os dias às 08:00 UTC, as que explodiram desde a véspera: uma vela de uma hora a subir 10 % ou mais, com 30 vezes o volume
  habitual, e sem outra nos cinco dias antes. Põe 2 % da conta em cada uma, ou 1 % se ela já deu muitos pumps. Sem alavancagem.
- **Quando vende.** Metade no primeiro nível de Fibonacci a partir de +200 % e metade no primeiro a partir de +500 %, meio por cento antes de cada um. Os
  níveis medem-se na subida que levou à compra, e vão muito para lá de 8. Também se pode escolher +200 % e +500 % certos. Às 08:00 UTC vende as que
  estiverem abaixo de −50 % e as que já tiverem 60 dias.
- **O travão.** Se a conta cair 25 % desde o máximo, não abre mais nada, nem pumps nem o resto. Se passar um mês sem nenhuma destas moedas dobrar em três dias, deixa só de comprar pumps.
  "Voltar a comprar" tira-o. O dos pumps só se volta a armar depois de ter havido outra vez algum.
- **Como foi provado.** O código do bot, tal como está aqui, repetiu dia a dia os preços de outubro de 2025 a dezembro de 2026. Foi com esses meses que a
  regra se escolheu, por isso o que rendeu neles não diz o que vai render: é para isso que serve a conta a fingir.
- **E conferido.** Em janeiro de 2027, um programa à parte foi buscar os dados outra vez, fez as listas de cada dia com as funções do bot, e refez por si as compras, as saídas e as contas,
  com os preços da Aster. Deu o mesmo: 3,4 a 3,5 vezes, com uma maior queda de 15 a 17 %. Seis em cada dez apostas perdem, em geral perto de metade do que lá se pôs, e o ganho vem de uma em
  cada quatro, a que chega ao primeiro alvo. De fevereiro a setembro de 2025, meses que não tinham servido para escolher nada, houve só 27 apostas: +31 % em média, mas sem as três melhores
  perdia-se. É pouco para dar por certo. E desde 10 de novembro de 2026 a conta não faz um máximo novo.

**Antes dos grandes desbloqueios** (`servidor/desbloqueios.py`). Muitas moedas têm datas marcadas em que saem de uma vez as da equipa,
dos investidores ou dos prémios, e na semana antes o preço costuma cair mais do que o das outras.

- **O que faz.** Sete dias antes vende a moeda a descoberto e compra o mesmo valor de Bitcoin, na mesma corretora: o que o mercado todo sobe ou desce fica quase anulado, e conta o que a
  moeda cair a mais. No dia, às 00:00 UTC, fecha as duas. Só entra se forem para o mercado pelo menos 10 % das moedas que já tinham saído. As que vão para a fundação não contam.
- **Onde e quanto.** Na Aster, na Hyperliquid ou na Kraken, pela ordem em que a encontrar. Põe 5 % da conta em cada lado, sem alavancagem, e fecha logo se a moeda subir 50 %.
- **As datas.** Vêm dos calendários da DefiLlama, e o servidor vai vê-las todas as semanas, porque mudam muito. A aba mostra as próximas, e de quando é o calendário. As percentagens não são
  iguais às de outras páginas: cada uma conta as moedas à sua maneira. A lista que vem com o servidor, para os primeiros dias, está em `dados/desbloqueios.json`.
- **Como foi provado.** O código, tal como está aqui, repetiu 118 desbloqueios de 58 moedas, de novembro de 2022 a dezembro de 2026, com os preços e o funding da Binance: 6 % por caso já com
  custos, ganho em sete de cada dez, e positivo em todos os anos. As mesmas moedas noutros dias quase não davam nada. Nas três corretoras havia 67 casos em 2025 e 2026, que deram os mesmos
  6 %. Com 5 % em cada um, a conta subia uns 9 % por ano, com quedas até 5 %. Medir o tamanho dos desbloqueios de outras maneiras dava 4 a 6 % por caso.
- **E conferido.** Em janeiro de 2027, outro programa deu o mesmo: 5,9 % em 117 casos. Mas moedas parecidas, nos mesmos dias, também caíram 1,7 %: o que é do desbloqueio anda pelos
  4 %. E os calendários mudam muito: só com as datas que se conheciam sete dias antes, ficavam 39 casos, com 5,2 %. Por isso o servidor refaz a lista todas as semanas.
- **O que pode correr mal.** Uma em cada vinte e cinco sobe mais de 50 % antes do dia, e aí perde-se metade do que lá se pôs, ou mais, se o preço der um salto. E as datas são as que a DefiLlama tem
  hoje: uma equipa pode mudá-las. Em muitas destas moedas a Aster tem pouca gente: serve para valores pequenos.

**Moedas que a Binance retira** (`servidor/retiradas.py`).

- **O que faz.** Quando a Binance anuncia que vai deixar de ter uma moeda, nos futuros ou à vista, o preço cai logo e costuma continuar a cair durante horas. O bot lê a
  página de anúncios dela, espera dez minutos, vende a moeda a descoberto e compra-a de volta seis horas depois. Não conta os da margem, dos empréstimos, dos pares à
  vista de uma moeda que fica, nem dos futuros de ações.
- **Onde e quanto.** Na Aster, na Hyperliquid ou na Kraken, pela ordem em que a encontrar, com os livros de ordens delas. Põe 5 % da conta em cada uma, sem
  alavancagem, e dez ao mesmo tempo no máximo. Compra logo de volta se o preço subir 50 %.
- **Porque é que espera.** Nos primeiros minutos há moedas que disparam antes de cair: em 2025 três subiram mais de 50 %. Com dez minutos o ganho fica quase o mesmo, e o
  preço sobe muito menos contra quem vendeu. Ao fim de uma hora já só sobra metade.
- **Como foi provado.** O código, tal como está aqui, repetiu os anúncios de outubro de 2024 a dezembro de 2026, com os preços de cada minuto da Aster e da Kraken: 63 moedas em 35
  dias, 8 % por moeda já com custos, ganho em duas de cada três, e a pior perdeu 11 %. As mesmas moedas noutros dias não davam nada. A conta subiu 30 % nesses dois anos, porque são
  poucos dias por ano. A ideia saiu destes mesmos meses.
- **E conferido.** Em janeiro de 2027, outro programa deu 8,0 % em 122 moedas, com os preços da Binance. Com os livros de ordens que havia na Kraken a essas horas, é menos: 14 das 63 não
  davam para vender, e nas outras 49 ficam 6,7 %, ou 4,3 % sem o último anúncio, o de 15 de dezembro de 2026.
- **O que pode correr mal.** Nos anúncios mais antigos, de 2022 a setembro de 2024 (39 moedas), a mesma regra não ganhou nem perdeu. É uma coisa dos últimos dois anos, e pode acabar
  como começou: é para ver se continua que serve a conta a fingir.
- **O que convém saber.** Nessas horas há pouca gente a comprar: serve para valores pequenos.

Com dinheiro verdadeiro não anda sozinho, nem com a opção desligada: a lista de cada dia espera sempre que alguém a confirme (`pede`, em
`servidor/bot.py`), e as vendas a descoberto não se fazem (`anda`). E ainda não há ligação a uma conta verdadeira da Aster.

Uma ideia que já cá esteve e saiu, ganhar só com o funding, está em [notas/so-com-o-funding.md](notas/so-com-o-funding.md).

## A mesma conta em todo o lado

As posições, as ordens, os saldos, as favoritas, as preferências e os desenhos podem ser os mesmos no telemóvel, na app do PC e em
qualquer browser. Ficam num ficheiro (`futurescockpit.json`) de um repositório **privado** teu do GitHub, num ramo só dele.

- Se nesse browser já ligaste a Forja a um repositório privado, a app usa a mesma ligação sozinha.
- Nos outros: num dispositivo já ligado, **Conta → Ligar outro dispositivo**. No telemóvel, abre a app e, em Bot ou em Conta, carrega em **Ler o código**: lê-o com a câmara,
  dentro da app. Noutro PC, copia a ligação e abre-a no browser. Essa ligação leva a chave do repositório e a senha do servidor: não a mandes a ninguém.
- Se ainda não ligaste nenhum: **Conta → Ligar este dispositivo → Liga com um token do GitHub**.

**O bot** não vai para esse ficheiro: está no teu servidor, e cada dispositivo tem de lá chegar. O PC consegue pela janela do `ssh`; os outros precisam do Tailscale, uma rede
privada só entre os teus aparelhos.

1. No VPS, na pasta do projeto: `sudo bash servidor/instalar.sh --telemovel`. Aparece uma ligação para entrares com a tua conta.
2. No telemóvel, instala a app Tailscale e entra com a mesma conta.
3. No PC, **Conta → Ligar outro dispositivo**, e lê o código com a app do telemóvel. Vai lá a conta e o bot.

Com o Tailscale também no PC, a janela do `ssh` deixa de ser precisa: em Conta, "Sem a janela do ssh", carrega em **Usar**.

O que muda num dispositivo chega aos outros em cerca de dez segundos. Antes de executar uma ordem, um stop ou um alvo, a app confirma se
outro dispositivo não mudou nada entretanto, e a mesma ordem vista por dois dispositivos só conta uma vez.

## Quando alguma coisa corre mal

Uma posição aberta não pode depender de tudo estar a funcionar. O que a app faz em cada caso, e a prova que o confirma:

| O que falha | O que acontece | Prova |
| --- | --- | --- |
| Uma corretora manda um preço sem sentido | Um zero ou um texto não contam. Um salto de mais de 8 % só conta quando o preço seguinte o repetir e outra bolsa disser o mesmo. Se ela disser que não, até 30 % conta se durar mais de dez segundos, e acima disso não conta. Nas velas dela é o mesmo | `vigia`, `dispositivos` |
| Os preços deixam de chegar | A posição diz de há quanto tempo é o preço. Ao fim de 45 segundos veem-se as velas de um minuto dessa corretora (ou as da Binance, se ela não as der), e os stops e os alvos contam na mesma. Na Kraken há duas ligações: se uma falhar, usa-se a outra | `vigia`, `kraken` |
| A app esteve fechada, ou o telemóvel no bolso | Ao voltar, veem-se as velas desse tempo, a começar no segundo em que se deixou de olhar. Se a mesma vela tocou no stop e no alvo, conta o stop. Numa ausência de dias as velas são mais largas, menos as do princípio, que são as de um minuto da Binance se a corretora já não as tiver | `vigia` |
| As velas do que não se viu não vêm | À segunda vez usa-se o preço de agora, e diz-se que é por estimativa. Quando elas vierem, refaz-se esse bocado, mesmo que a posição já tenha fechado: vale o que aconteceu primeiro | `dispositivos` |
| Dois dispositivos ou dois separadores mexem ao mesmo tempo | Juntam-se os acontecimentos dos dois, e cada um conta uma vez | `avarias` |
| Muda-se um stop num dispositivo, e é o outro que está a ver o preço | Vale o último que se pôs, mesmo que tenha sido sem rede. O tempo em que só olhou quem ainda não o sabia vê-se outra vez pelas velas | `dispositivos` |
| O browser não consegue guardar | Diz logo, numa linha no topo, e volta a tentar até conseguir. Há sempre uma segunda cópia, e uma por dia durante uma semana | `avarias`, `abertura` |
| A app não abre, ou uma versão nova tem um erro | Volta sozinha à última versão que abriu. Se nem assim, mostra as posições que há e o que fazer | `abertura`, `atualizar` |
| O relógio do dispositivo está errado | A hora certa pergunta-se às bolsas | `vigia` |
| Um engano ao abrir (um zero a mais, um preço que já não é o de agora) | A ordem não segue, e diz-se porquê | `vigia`, `avarias` |
| Um número mal escrito (`61,,24`) num stop, num alvo ou no preço de uma ordem | Diz que não o percebe e não deixa seguir. Escrever `50.000` ou `50 000` é o mesmo: fica a leitura mais chegada ao preço de agora | `calculos`, `bilhete`, `posicoes` |

Na conta real, o servidor trata do que a app não pode: ver [servidor/LEIA-ME.md](servidor/LEIA-ME.md#quando-alguma-coisa-corre-mal).

## O que mudou na versão 1.16

- **O bot faz três coisas ao mesmo tempo, com o mesmo dinheiro.** As vendas antes dos grandes desbloqueios e as das moedas que a Binance retira passam a ser do bot: andam quando ele está ligado,
  usam o dinheiro que os pumps deixam livre, e contam na mesma conta. As posições dos três aparecem numa lista só, e as fechadas também. Cada uma pode desligar-se à parte, e qualquer posição pode
  fechar-se na app.
- **Só com o funding saiu**, da app e do servidor. Ficou uma nota com o que se aprendeu, em [notas/so-com-o-funding.md](notas/so-com-o-funding.md).
- **O bot no telemóvel com um código só.** "Ligar outro dispositivo" passa a levar também a ligação ao servidor, e o telemóvel lê o código dentro da app. Antes, com a câmara dele, a ligação
  abria no browser que o telemóvel tivesse escolhido, e a conta podia ficar no sítio errado.
- **Servidor 2.2**: as três coisas na mesma conta. O instalador trata do Tailscale com `--telemovel`. Na aba está o que correr para o atualizar.
- **Botões maiores no telemóvel** (1.16.1): os do bilhete, das percentagens, dos Resultados, das Hot coins e dos indicadores tinham partes onde o dedo não acertava. Têm todos 40 px.
- **Conta real** (1.16.1; ainda ninguém a usou): o total no topo somava duas vezes o que as posições abertas estavam a ganhar. E uma rede que não respondesse mostrava a wallet a zero; agora
  fica o que lá havia, e diz que não respondeu.
- **Servidor 2.3**, com o que uma revisão a fundo encontrou. Para o ter, atualiza o servidor:
  - Com dinheiro verdadeiro (ainda ninguém o usou): se, no lugar da resposta da Kraken ou da Bitstamp a uma ordem, viesse uma página de erro, a app dizia que tinha falhado mesmo que a ordem
    tivesse entrado. Carregar outra vez abria a posição a dobrar, e ao fechar ficavam lá o stop e o alvo. Agora vai ver à corretora o que ficou.
  - Também com dinheiro verdadeiro: um reforço sem stop no bilhete fica com o da posição. Se o preço chegasse a esse stop enquanto o servidor punha o novo, só fechava a parte antiga, e o
    reforço ficava aberto sem stop. E o que ainda se estava a tentar pôr numa posição que já fechou não passa para a que se abre a seguir.
  - O bot: se o preço passasse um alvo sem a venda estar posta, e a venda a mercado falhasse, essa metade ficava à espera do alvo seguinte, ou sem venda nenhuma.
  - O bot: cortar às 8 horas já não espera pela lista da Binance. Se ela não viesse, não se cortava nada.
  - O bot: "Voltar a comprar" não servia de nada quando o travão era o de não haver pumps. Voltava a travar na lista seguinte, antes de comprar.
  - O bot: as contas de cada posição ficam certas também quando o funding aparece uns segundos depois da hora, quando a máquina esteve semanas em baixo, e quando a Aster tira da lista uma moeda
    das que se vendem aos mil.
- **Conta simulada** (1.16.2), também da revisão:
  - O funding da Aster contava-se de oito em oito horas, e a maior parte das moedas dela paga de quatro em quatro: contava-se metade, ou menos. Agora segue o que cada uma paga. Na OKX, numa
    ausência de muitos dias, faltavam pagamentos.
  - Uma ordem limite para lá do stop da posição que já tens não fica protegida por ele: quando o preço lá chegar, essa já saiu. O bilhete dizia que sim; agora diz que vai sem stop.
  - Um reforço que ponha a liquidação antes dos teus stops parciais já não segue, como já acontecia com o stop da posição toda.
  - Um alvo ou um stop parcial que execute com a janela "Stop e alvo" aberta já não volta a pôr-se quando guardas.
  - Quem saiu no stop com a app fechada há mais de três dias não pagava o funding desse tempo, e às vezes pagava-se o de depois de sair.
  - Um stop em direto, com o livro de ordens quase vazio, podia perder mais do que a margem.
  - O aviso de um fecho conta com as duas comissões, a percentagem da margem não salta quando se fecha uma parte, e as comissões de uma posição liquidada são só as que se pagaram.
- **Posições vigiadas em dois dispositivos** (1.16.3), também da revisão:
  - Se as velas do que não se viu falhassem ao abrir a app, usava-se o preço de agora e ficava assim: um alvo a que o preço tinha chegado podia passar a stop. Agora refaz-se quando elas vierem.
  - Um stop mudado no telemóvel sem rede perdia-se se o PC executasse a seguir outra coisa nessa posição. E um que o PC ainda não conhecesse não contava no tempo em que só ele esteve a olhar.
  - Com a app do PC minimizada, um stop que se tinha afastado no telemóvel podia fechar a posição, se o PC falhasse uns preços e fosse vê-los às velas.
  - Na Aster, as velas chegam um a três minutos atrasadas: um stop tocado mesmo antes de se abrir a app nunca se via.
  - Na Kraken, fechar e reabrir a mesma moeda podia usar por um instante o preço antigo, e fazer saltar o stop.
  - Acertar o relógio do PC com a app aberta deixava uma hora por vigiar em todos os dispositivos.
  - Se o que está guardado no browser se perdesse, e a segunda cópia demorasse a responder, a app podia escrever por cima dela.
- **Números das bolsas** (1.16.4), a última parte da revisão:
  - As liquidações da Gate apareciam às vezes a zero, ou a meio, nas velas de 1 hora, 4 horas e 1 dia: as somas grandes dela falham. Na Bitcoin, a 9 de dezembro, mostrava-se zero e foram
    25 milhões de dólares. Nas velas de 1 minuto, numa hora agitada, faltavam quase todas.
  - As liquidações que a app vai guardando enquanto está aberta contavam-se a mais, cerca de metade mais. As que já estavam guardadas ficam como estão.
  - Uma bolsa que não respondesse ao abrir o open interest ficava de fora sem aviso, e a soma aparecia a menos. Agora volta-se a tentar, e a legenda diz quem falta.
  - Há ações com a sigla de uma moeda (PURR, CAT, BB, ON): já não entram no open interest nem nas liquidações.
  - "Não tem", no funding da MEXC, era falso em 13 moedas que lá têm outro nome, entre elas a TRUMP, a PUMP e a FIL. Em alta ganha a CROSS e a PHAROS, pela mesma razão.
  - Uma moeda que já tenha saído da Binance (PROS, FUN, MOVR) deixa de aparecer com o último preço, que estava parado.
  - O VWAP com a âncora muito para trás saía até 1 % ao lado do do TradingView. Fica igual.
  - A lista das moedas de cada corretora foi refeita: a Kraken deixou de ter sete. Uma posição aberta numa moeda que saia da lista continua vigiada, e fecha-se na mesma.
- **Uma quarta revisão** (1.16.10), ao que a terceira mudou. Também são casos raros:
  - Mexer numa posição logo ao abrir a app, antes de ela ver o que o preço fez entretanto, podia fechá-la num stop que outro dispositivo já tinha afastado, ou num preço a que só se chegou depois.
  - Numa moeda em que a Kraken ande sempre longe do preço da Binance, um stop tocado com a app fechada podia ficar por ver, se o último a olhar tivesse sido outro dispositivo.
  - Na OKX, enquanto uma posição não tivesse pago funding nenhum, perguntar por ele dava erro.
- **Uma terceira revisão** (1.16.8). São casos raros, que precisam todos de uma falha curta na altura errada:
  - Com a Kraken calada, ou ao abrir a app, uma moeda em que o preço dela ande afastado do da Binance podia sair no stop sem lá ter chegado.
  - Com mais de trinta moedas abertas na Kraken, algumas ficavam sem preço: ela recusa muitos pedidos seguidos.
  - Reforçar uma posição e guardar logo o telemóvel: se o stop fosse tocado nesse mesmo minuto, o reforço ficava aberto.
  - Mudar um stop de manhã, antes de a app ver o que o preço fez de noite, apagava o que lhe tinha acontecido.
  - Uma posição fechada em dois dispositivos podia voltar a abrir por uns segundos ao juntarem-se. E com a app aberta em duas janelas, podia ficar a gravar no GitHub sem parar.
  - Na OKX, o funding de uma ausência de mais de um mês podia nunca se contar.
- **Menos dados** (1.16.7). Com uma posição na Hyperliquid, a app gastava uns 65 MB por hora só para saber o preço dela, porque a corretora o manda junto com o de todas as moedas. Passa a
  vir em direto, uma vez por segundo, e gasta cerca de 1 MB. Se a ligação falhar, a app volta a perguntar como antes.
- **A Aster e a MEXC mudaram a maneira de se lhes pedir dados** (1.16.7). A app e o bot já usam as novas: as antigas ainda respondem, mas podem parar em qualquer dia.
- **Uma segunda revisão, às próprias correções** (1.16.6). Encontrou erros que elas tinham trazido, e alguns que tinham ficado a meio:
  - Um stop subido num dispositivo ainda com a versão antiga podia disparar no outro, já com a nova, por causa do preço de há minutos.
  - Reforçar uma posição fazia contar para a posição nova os preços de antes do reforço: podia sair, ou ser liquidada, por um preço a que ainda não tinha o que se comprou depois.
  - Na Aster, uma moeda com o preço mais de 1 % ao lado do da Binance podia sair no stop só por se abrir a app.
  - O que a app faz sem saber o que o preço andou antes refaz-se sempre quando as velas chegam: não se refazia se já houvesse outra posição, ou uma ordem, na mesma moeda.
  - A lista das moedas ficava quase vazia durante um minuto se a Binance deixasse de responder com a app aberta.
  - Na conta real, mudar o endereço de uma wallet mostrava o saldo do antigo enquanto a rede não respondesse.
  - A percentagem da margem, numa posição reforçada depois de fechar uma parte, conta com tudo o que lá se pôs.
  - A aba Bot diz quando há um servidor mais novo do que o teu.
- **Servidor 2.7** (com a 1.16.9). Para o ter, atualiza o servidor:
  - Com dinheiro verdadeiro, da terceira revisão: na Bitstamp, a segunda de duas ordens limite podia ficar sem stop; um alvo recusado pela corretora fazia tirar o stop que lá estava; um stop
    recusado uma vez podia perder-se se outra ordem executasse entretanto; e na Hyperliquid uma moeda presa atrasava os stops das outras.
- **Servidor 2.6.**
  - Com dinheiro verdadeiro, o que a segunda revisão encontrou: uma ordem limite sem stop podia apagar o stop de outra, ou o que tivesses posto no site da corretora; uma posição nova podia
    ficar com o stop da que tinha acabado de fechar; e um servidor que fosse abaixo a mudar um stop podia, ao voltar, fechar uma posição que já era outra.
  - A Bitstamp não aceita ligações de alguns servidores alugados. Agora diz-se isso, em vez de "erro 403".
  - O bot: se a lista do dia não vier, e a Aster também falhar nesse instante, cortar as que caíram para metade tenta-se outra vez.
- **Servidor 2.5.**
  - O bot vai ver os calendários dos desbloqueios uma vez por semana. Antes, a lista era a que tinha vindo com o servidor, e em oito meses dois terços deles mudam de data ou de tamanho. A aba diz
    de quando é o calendário.
  - Com dinheiro verdadeiro: se o servidor fosse abaixo a meio de mudar um stop, podiam ficar o novo e o antigo. Agora, ao voltar, acaba a mudança.
- **Servidor 2.4.**
  - O bot: nas vendas, comprar de volta se a moeda subir 50 % passa a olhar para o que já há quem ofereça por ela. Olhava para o que custava comprá-la, e com o livro de ordens vazio por uns
    minutos isso dispara sem ela ter subido: teria acontecido à DENT e à TRU, na Kraken, a 17 de abril de 2026.
  - Com dinheiro verdadeiro (ainda ninguém o usou): na Hyperliquid, o stop ficava com o tamanho que a posição tinha quando se pôs, e o que ela crescesse depois não tinha stop. Na Kraken e na
    Bitstamp acontecia o mesmo com uma ordem limite sem stop, posta antes de haver posição.
  - Também: trocar o stop por stops parciais tirava primeiro o que lá estava, e se um dos novos não entrasse ficava sem nenhum. Trocar a chave de uma corretora fazia esquecer o stop das ordens
    limite. Uma corretora que não respondesse atrasava os stops das outras. E o servidor pedia tanta coisa à Hyperliquid que ela acabava por recusar também os fechos.

## O que mudou na versão 1.15

- **Antes dos grandes desbloqueios**, na aba Bot: na semana antes de sair de uma vez um grande monte de moedas novas, o bot vende essa moeda a descoberto e compra o mesmo valor de Bitcoin.
  Com dinheiro a fingir, à parte do resto, e desligado até o ligares. A aba mostra também as próximas datas.
- **O que se sabe das moedas que a Binance retira.** A aba diz agora que a regra resultou nos anúncios dos últimos dois anos, e nos de antes não: provou-se depois com os de 2022 a 2024.
- **Servidor 2.1**: os desbloqueios, e a lista das datas. Na aba está o que correr para o atualizar.

## O que mudou na versão 1.14

- **Moedas que a Binance retira**, na aba Bot: quando a Binance anuncia que vai retirar uma moeda, o bot espera dez minutos, vende-a a descoberto e compra-a de volta seis horas
  depois. Com dinheiro a fingir, à parte do resto, e desligado até o ligares. Com os avisos ligados, o telemóvel diz logo que moedas são.
- **Servidor 1.9**: os anúncios da Binance e estas vendas. Na aba está o que correr para o atualizar.

## O que mudou na versão 1.13

- **Só com o funding, também com ações.** Compra a ação em token na Kraken e vende lá o futuro dela, em que quem está comprado paga funding. Nos meses que há para
  provar rende duas a quatro vezes mais do que os pares de moedas, que ficam para os lugares que sobrarem. Continua a fingir, e desligado até o ligares.
- **Os juros da Kraken** (1.13.1). Quando as ações sobem e os dólares da conta não cobrem a perda dos futuros, a Kraken cobra juros sobre o que falta. Os pares
  com ações passam a contar com isso, e com os 0,5 % que ela leva para trocar o token por dólares quando um fecha a perder.
- **Servidor 1.8**: os pares com ações, as dez que a Kraken aceita como garantia (uma é a GLD, o fundo do ouro). Na aba está o que correr para o atualizar.

## O que mudou na versão 1.12

- **Só com o funding**, na aba Bot: pares da mesma moeda, comprada numa corretora e vendida noutra, para ficar com a diferença do funding. Com dinheiro a fingir, à
  parte do das apostas, e desligado até o ligares. Precisa do servidor na versão 1.6: na aba está o que correr para o atualizar.
- **Os pares sem alavancagem** (1.12.1). Na primeira versão cada perna ia a 2x, e uma queda brusca que voltasse atrás liquidava uma delas. Agora vão a 1x: rendem
  metade, e aguentam essas quedas. Se o preço subir 50 %, o par fecha em dez minutos, sem esperar pelas próximas cobranças. E desligar e voltar a ligar já não conta
  funding de antes de o par abrir.
- **Servidor 1.7**: os pares de funding.

## O que mudou na versão 1.11

- **As abas no telemóvel** (1.11.5). Às vezes, ao abrir a app, a barra de baixo não aparecia: o Chrome contava com a barra de endereço dele, que a app
  instalada não tem, e a página ficava mais alta do que o ecrã. Agora está sempre à vista. E eram oito abas, coladas umas às outras: passam a seis. Hot
  coins e Em alta estão em Moedas, e os Resultados nas Posições; escolhe-se na linha de cima.
- **Aba Bot**, nova: um bot com dinheiro a fingir, que trabalha com a app fechada. Precisa do servidor na versão 1.5: na aba está o que correr para o
  instalar ou atualizar.
- **Servidor 1.5**: o bot, e os avisos no telemóvel. Pede os dados da lista devagar (1.11.1), para não tirar a vez a outros programas na mesma máquina.
- Uma pergunta aberta a partir de outra janela fechava-se sozinha.
- **Janela só da app** (1.11.4), no Windows. A janela de uma app instalada é do Chrome onde se instalou, e as extensões dele podem ler o que lá está. Em Conta,
  "Separar" dá um comando que abre uma janela com dados só dela, sem extensões. Desde a 1.11.6, a app propõe instalar-se nessa janela: afixada sem estar
  instalada, na barra de tarefas ficava o Chrome em vez dela.
- **O Permitir do Chrome não respondia** (1.11.3). A app punha o preço no título da janela, e o Chrome ignora os cliques nos pedidos dele enquanto o título
  muda: numa moeda rápida, nunca aceitava. Agora o preço só aparece no título com a app fora da vista.
- **Ligar ao servidor** (1.11.2): da primeira vez, o Chrome pergunta se a app pode falar com este aparelho ou com a tua rede. A app desistia ao fim de 20
  segundos, com a pergunta ainda no ecrã, e carregar em Permitir depois disso não fazia nada. Agora espera pela resposta e, se for o Chrome a bloquear, diz
  onde se permite. Sem resposta do servidor, lembra a janela do SSH ou o Tailscale.

## O que mudou na versão 1.10

- **Ligar outro dispositivo** (1.10.4): se a app estivesse aberta e a ligação se fizesse noutra janela do mesmo browser (ao ler o código com a câmara do
  telemóvel, por exemplo), a app apagava-a a seguir. Agora passam as duas a usá-la. O mesmo com a ligação ao servidor.
- **Servidor 1.4**, para a conta real (ainda ninguém o usou com dinheiro). Milhares de operações ao acaso contra corretoras a fingir que falham mostraram:
  - Com uma ordem limite à espera, abrir a mercado ficava com o stop dessa ordem, que ainda nem tinha executado, em vez do que se pediu.
  - Uma posição nova podia ficar com o alvo de outra que já tinha saído no stop.
  - Se uma ordem a mercado não chegasse a entrar e, a seguir, uma ordem limite executasse, a posição ficava com o stop da que não entrou.
  - Um stop que a corretora ainda não tinha aceitado perdia-se se, entretanto, se reforçasse a posição, se fechasse uma parte ou se pusesse outra ordem.
- **Quedas e subidas bruscas** (1.10.3), na conta simulada. O que conta é sempre a ordem por que o preço encontra as coisas, em direto e pelas velas:
  - Um salto por cima de um reforço (uma ordem limite à espera) e do stop ao mesmo tempo podia deixar aberta uma posição nova, sem stop.
  - Os stops e os alvos parciais de uma ordem que entrou com a app fechada não contavam para o resto da ausência.
  - Um reforço com mais alavancagem pode trazer a liquidação para antes do stop: contava como se tivesse saído no stop.
- **Reforçar uma posição** (1.10.3): o bilhete diz a liquidação da posição toda, já com o reforço, e não a da ordem sozinha. Sem um stop novo, vale o que
  a posição já tem. Se a liquidação ficasse antes do stop, a ordem não segue.
- **Fechar uma posição** (1.10.3) demora menos de metade do tempo: o livro de ordens já vem a caminho quando se carrega no botão. No bilhete, os custos das
  corretoras também aparecem mais cedo. Fechar num salto do preço, já para lá da liquidação, perde a margem e mais nada.
- **Dois dispositivos ou dois separadores ao mesmo tempo** (1.10.3):
  - A mesma ordem limite podia contar em duas posições, se num deles a posição antiga já estivesse fechada e o outro ainda não soubesse.
  - Dois separadores a gravar no mesmo instante: a mudança do primeiro perdia-se, se a app se fechasse logo a seguir.
  - Depois de o GitHub falhar, volta-se a tentar no máximo um minuto depois. Eram cinco.
- **Atualizar a app** (1.10.3): se uma versão não abrir e a correção chegar enquanto ela ainda está a falhar, fica-se com a correção. Dantes, a culpa caía em
  cima da nova, e o dispositivo ficava na antiga até sair outra. O botão Atualizar, em Conta, dá sempre outra oportunidade à versão mais nova.
- **Hot coins e Em alta** (1.10.3) enchem em metade do tempo.
- **Recuar muito no gráfico** (1.10.3) já não o deixa lento: com 25 000 velas, cada preço novo custa dez vezes menos, e ao voltar ao presente a memória liberta-se.
- **Janelas mais estreitas** (1.10.3): o bilhete e a régua cabem sem cortar nada.
- **Uma noite de provas** (1.10.2): a app aberta horas seguidas, milhares de toques ao acaso com bolsas a falhar, e as contas do dinheiro repetidas em
  sessões inventadas.
  - **Mais rápida.** O primeiro preço aparece em menos de metade do tempo depois de se abrir a app; o gráfico já não espera pela lista das moedas
    todas. Voltar a uma moeda ou a um tempo de há pouco é logo. Com milhares de trades passados, a app não abranda. Parada, trabalha menos, e
    gasta menos bateria.
  - **Muitos dias sem abrir a app, com uma posição na Hyperliquid:** ela só guarda as últimas 5000 velas de cada tamanho, e as primeiras horas da
    ausência ficavam por ver. Um stop tocado aí não contava.
  - **Stop, alvo ou ordem fora do que se vê no gráfico:** a escala abre espaço para as linhas que estão perto, para se poderem agarrar.
  - **Trocar de moeda com a rede lenta:** as velas da moeda anterior ficavam à vista por baixo do nome da nova. Agora apagam-se até chegarem as dela.
  - **Resultados** mostra todos os trades passados, e não só os últimos 500.
  - **Sincronizar** com muitos trades passados gasta dez vezes menos dados.
- **Em alta: quanto cada moeda mexe por dia** (1.10.1), em média, nos últimos 14 dias. A branco, a metade da lista que mexe mais.
- **Aba Em alta**, nova: o top 50 das moedas que mais subiram em 5 dias, com market cap acima de 50 milhões de dólares.
- **Hot coins: só as que posso comprar.** Um filtro que deixa só as moedas das corretoras onde há dinheiro livre, e faz com elas um novo top 50.
  Também está na aba Em alta.

## O que mudou na versão 1.9

- **Provas com tudo a falhar.** Preços errados, corretoras em baixo, a app fechada, dados estragados, dois dispositivos ao mesmo tempo, ordens
  cortadas a meio. O que falhava ficou corrigido, e está no quadro de cima.
- **Uma linha de alarme no topo**, só quando há alguma coisa que pode custar dinheiro.
- **O ganho com preço parado** aparece apagado, com o tempo que esse preço tem.
- **Ordens limite do lado de lá do preço.** Até 1 %, executam logo, ao preço do mercado (antes, na conta simulada, contava o preço que se tinha
  escrito). Mais do que isso é quase sempre engano: não segue.
- **Stops mal escritos.** Um engano a escrever o stop contava como não querer stop, e numa posição já aberta tirava o que lá estava. Agora a app
  diz que não percebe.
- **Servidor 1.3.** Não se perde o stop de uma posição que abriu, mesmo que a corretora não responda ou o servidor vá abaixo a meio, e a mesma
  ordem nunca vai duas vezes. Quem já o tiver instalado deve atualizá-lo.
- **Funding na conta simulada.** O que cada posição paga ou recebe passa a contar no ganho e no saldo, e vê-se no cartão dela e em Resultados. É o
  que a corretora cobrou mesmo; na Kraken e na Aster, que não o dizem a páginas web, nas horas em que a app esteve fechada usa-se o da
  Binance, e o valor aparece com ≈.
- **Ligação nova da Kraken.** A que a app usava fecha a 1 de março de 2027, e com ela iam-se os preços das posições. Passou para a nova, e a
  antiga fica de reserva até lá.
- **Bilhete na conta real, no PC:** ao abrir a app já nessa conta, os preços das corretoras não chegavam até se mudar de moeda.

## O que mudou na versão 1.8

- **Aba Saldos**, nova, com transferências de USDC e USDT entre corretoras e wallets. Vão sempre pela rede Arbitrum One, que todas as
  corretoras da app têm. Um endereço com uma letra trocada é recusado. As corretoras em uso e os saldos simulados passaram de Conta para aqui;
  no telemóvel, Conta passou para o ícone no canto de cima.
- **Aster**, sexta corretora, com 423 moedas (a SKYAI é uma delas). Não é regulada na UE e, por agora, só serve na conta simulada, tal como
  a Lighter e a OKX.
- **Escolha da corretora.** Uma que não chegue à alavancagem pedida já não é posta de lado: serve com o máximo dela, se as outras não
  tiverem saldo. Quando nenhuma serve, o motivo de cada uma aparece por cima do botão, e se só faltar dinheiro há um botão que abre a
  transferência já preenchida.
- **Stops parciais na conta real** (1.8.2). O servidor já os sabe pôr na Kraken, na Bitstamp e na Hyperliquid. Precisa da versão 1.2
  dele.
- **Eixos** do open interest, do CVD e das liquidações (1.8.2): levam as casas que o passo entre as marcas pedir. Antes, numa moeda em que o
  open interest mexesse pouco, liam-se todas iguais.
- **Liquidações que ficam** (1.8.2). As que a app vê em direto passam a ficar guardadas no dispositivo: o painel não volta ao zero quando se
  reabre a app, e o gráfico de um trade passado tem também as da Binance e da Bybit, do tempo em que a app esteve aberta. Com uma posição
  aberta, ouvem-se as dessa moeda mesmo que o gráfico esteja noutra. E as da OKX vão-se buscar até ao dia inteiro que ela guarda: antes, num
  dia agitado, ficavam-se pelas últimas horas.
- **Correções** (1.8.1): tocar fora do bilhete, no telemóvel, já só o fecha (antes carregava também no que estava por baixo). E a cópia
  entre dispositivos confirma sempre que o repositório é privado, e não só da primeira vez.
- **Resultados:** o gráfico de um trade passado mostra o RSI, o open interest e as liquidações, em vez do CVD. O open interest vai até onde
  vai na aba Indicadores. Das liquidações passadas, a Gate guarda 180 dias e a OKX cerca de um: a Binance e a Bybit só as dão em direto.

## O que mudou na versão 1.7

- **Open interest para trás dos 30 dias** (1.7.2). Recua-se no gráfico e ele vai buscar o que falta, só para o que está à vista. O que já
  aparecia dos últimos 30 dias ficou como estava.
- **Janela sem os botões do Chrome** (1.7.2). O zoom, as extensões e os três pontos ao lado do minimizar são do Chrome e uma página não
  os pode esconder. Em Conta, na app instalada no Windows, "Tirar" dá o texto para criar um atalho que abre a app sem eles.
- **Stops e alvos parciais** (1.7.1). Em cada stop e em cada alvo escolhe-se que parte da posição fecha: 25, 50, 75, 100 % ou outra. Pode
  haver vários de cada, no bilhete e nas posições abertas, e todos se arrastam no gráfico. Se fechares uma parte da posição, os que
  sobram encolhem na mesma proporção. As ordens de fecho a limite passaram a ser o mesmo que um alvo parcial. As percentagens de preço
  já feitas saíram das janelas: o preço escreve-se, escolhe-se no gráfico ou arrasta-se.
- **Hot coins com 50 moedas** (1.7.1).
- **A mesma conta em todo o lado.** A app liga-se sozinha pela Forja, há um código para ligar outros dispositivos e o painel das posições
  avisa quando a conta só existe naquele browser. Antes, a cópia tinha de se ligar à mão em cada um e demorava até um minuto.
- **Atualiza-se sozinha, mesmo aberta.** Procura versões novas quando voltas à app e de dez em dez minutos. Se estiveres a meio de
  alguma coisa, mostra um aviso com o botão. Em **Conta** há sempre o botão **Atualizar**.
- **O nome passou a "Futures Cockpit".**

## O que mudou na versão 1.6

- **Seta de voltar atrás** (1.6.5), no topo. Desfaz o último passo: mudar de aba ou de moeda, abrir uma janela, maximizar um painel. É o
  mesmo que o botão de voltar do telemóvel já fazia, para a app instalada no computador, onde não há nenhum.
- **Arrastar as linhas do bilhete** (1.6.5). Ao preparar uma ordem, o stop, o alvo e o preço da ordem limite arrastam-se no gráfico,
  pela linha ou pela etiqueta, e o campo do bilhete muda ao mesmo tempo. Com o rato, também se agarram pela linha o stop, o alvo e
  as ordens de fecho das posições abertas; com o dedo, nessas só pela etiqueta, para não as mudar sem querer. Os botões com valores
  já feitos para o stop e para o alvo saíram do bilhete.
- **Hot coins com 30 moedas** (1.6.3). Antes só apareciam as que passavam de 3 vezes o normal com bastante volume, e eram poucas.
  Agora a lista completa-se com as seguintes, que podem ter menos volume (a partir de 5 M$ nos futuros da Binance e de 1 M$ nas
  outras fontes) ou estar só um pouco acima do normal.
- **Maximizar um painel** (1.6.2). Na aba Indicadores, cada painel tem um botão no canto de cima, à direita, que o põe a ocupar o
  gráfico todo. O mesmo botão, o Esc ou o voltar do telemóvel trazem os outros de volta, com as alturas que tinham. Nos
  indicadores, o duplo clique faz o mesmo. Junto com o botão de ecrã inteiro, o indicador fica com o ecrã todo.
- **Fibonacci sempre numa wick** (1.6.1). As pontas da retração ficam na ponta da wick mais perto do rato, a desenhar e a arrastar.
  Conta a de qualquer vela à vista, e manda só a distância: antes, a app só aceitava topos e fundos de várias velas, dava vantagem
  aos maiores e, longe de todos, deixava o ponto num preço solto. Deixou de haver íman para desligar na Fibonacci; continua no
  VWAP e no perfil. Na janela dos níveis, eles aparecem do mais pequeno para o maior.
- **Ordens a limite para fechar uma posição.** No cartão da posição, Fechar abre uma janela com "A mercado" e "A limite". A
  limite escolhe-se quanto (25, 50, 75 ou 100 %) e o preço: escrito, por atalho (a 0,5, 1, 2 ou 5 % do preço atual) ou tocando
  no gráfico. A ordem fica à espera no cartão, com um × para a cancelar, e no separador Ordens. As regras:
  - O preço tem de ficar do lado a que o mercado ainda não chegou: acima do atual num long, abaixo num short. Do outro lado a
    ordem fechava logo, e para isso há o "A mercado".
  - Juntas, as ordens de fecho de uma posição não podem passar do tamanho dela.
  - Executa ao preço da ordem e paga a comissão maker (a de quem deixa a ordem no livro). Não prende margem.
  - Se a posição fechar por outra via (stop, alvo, liquidação ou à mão), as ordens de fecho dela são canceladas.
  - Se o preço saltar por cima de uma ordem de fecho e do alvo ao mesmo tempo, contam pela ordem em que o preço lá chega.
- **Stop e alvo à vista e a um toque.** No cartão, cada um mostra o preço que tem (ou "sem stop", "sem alvo"). Tocar abre a
  janela com atalhos: stop na entrada, ou a 1, 2 ou 5 % do preço atual; alvo a 1, 2, 5 ou 10 %; e "Tirar". Por baixo de cada
  campo diz quanto se ganha ou perde ali.
- **Arrastar no gráfico** (aba Gráfico; no PC, Negociar). O stop, o alvo e cada ordem de fecho da moeda que se está a ver têm
  uma etiqueta junto à margem esquerda das velas, com o preço e o resultado estimado. Arrasta-se a etiqueta e a linha vai
  atrás; ao largar fica guardado, e o aviso traz um "Anular". O × da etiqueta tira o stop ou o alvo, ou cancela a ordem.
  Enquanto faltar o stop ou o alvo, a linha da entrada tem uma pega de onde se puxa para o criar. Um preço que não serve fica
  cinzento e, ao largar, nada muda. Uma linha fora dos preços que o gráfico mostra não tem etiqueta: muda-se no cartão. A aba
  Indicadores não tem etiquetas, para ficar só com os indicadores e as velas.
- **Conta real.** As ordens de fecho a limite precisam do servidor na versão 1.1 (a app avisa se o teu for mais antigo). Vão
  para a corretora marcadas como "só reduz": fecham o que houver e nunca abrem uma posição ao contrário. Mudar o preço de uma
  ordem são dois passos, cancelar e pôr outra; se o segundo falhar, a app diz que a posição ficou sem essa ordem. O que ficou
  por confirmar com contas verdadeiras está em [servidor/LEIA-ME.md](servidor/LEIA-ME.md).
- **Dispositivos por atualizar.** Uma versão antiga da app não vê as ordens de fecho da conta simulada (estão guardadas de
  maneira a não as confundir com ordens de entrada). Convém ter a mesma versão em todos os dispositivos.

## O que mudou na versão 1.5

- **Liquidações**, indicador novo na aba Indicadores (botão "Liq"). O que convém saber:
  - Só contam as bolsas que publicam as liquidações sem pedir chave: Binance, Bybit, OKX e Gate. Não é o mercado inteiro.
  - A Binance e a Bybit só as dão em direto. Contam desde que se abre a moeda com o indicador ligado, mesmo noutra aba da app.
  - Para trás há o que a Gate guarda (somas por período, até 180 dias) e o que a OKX guarda (cerca de um dia). Essas barras ficam
    mais apagadas, e a legenda diz de que bolsas é o número: "só OKX + Gate", ou "OKX + Gate; Binance + Bybit em parte" na vela
    em que se abriu a app.
  - A Binance só publica a maior liquidação de cada segundo em cada moeda: numa cascata, o total fica abaixo do real.
  - Se uma ligação cair, o tempo em baixo fica marcado: na Gate e na OKX vai-se buscar o que faltou; na Binance e na Bybit essa
    vela fica como incompleta.
- **Divergências no RSI**, pelo sistema do bot de 15 minutos, e o **RSI por cima do CVD**.
- **RSI configurável**: período, preço de que se faz, linhas de cima e de baixo, e os valores das divergências (velas de cada lado
  do pivot, distância mínima e máxima entre pivots, e que tipos se desenham).
- **Roda dentada em cada indicador** (1.5.2): fica ao lado do nome, na legenda do painel, e abre só os ajustes desse indicador.
  Substitui o botão único que havia na barra.
- **Barra dos desenhos mais discreta** (1.5.2): enquanto se desenha, em vez do bloco azul há uma barra escura de uma linha, com
  o que falta fazer e três ícones (íman, ajustes, cancelar).
- **Perfil de volume** (1.5.2): escolhe-se se mostra o POC, o VAH e o VAL.
- **Botão de voltar do telemóvel.** Antes saía da app quando se estava no gráfico. Agora cada ecrã e cada moeda por onde se passa
  fica no histórico, e voltar desfaz o último passo. Abrir uma moeda a partir das Hot coins ou das posições e voltar leva de novo
  à lista.
- **Janelas compridas** (a de Ajustar): os botões Cancelar e Guardar ficam sempre à vista em baixo.

## O que mudou na versão 1.4

- **Visual novo.** Tema escuro de corretora: painéis quase pretos, letra branca e cinzenta. Só há uma cor de destaque, o azul. O verde
  e o vermelho ficam para subir e descer, ganho e perda, long e short. Fora disso, só os desenhos têm cores próprias: os níveis da
  Fibonacci e as duas linhas do VWAP. A letra passou a ser a Inter.
- **Aba Hot coins**, nova: as moedas com volume fora do normal. As contas estão explicadas no princípio de `js/quentes.js`.
- **Topo do gráfico como nas corretoras**: moeda, preço em grande com a cor do dia, variação de 24 horas, volume de 24 horas (no
  PC) e funding.
- **Open interest em velas**, em vez de uma linha. Cada vela abre onde a anterior fechou. O máximo e o mínimo saem de pontos mais
  finos do que a vela. As bolsas não dão pontos abaixo de 5 minutos: nas velas de 1 e de 5 minutos, os pavios só se fazem com o que
  a app lê em direto.
- **VWAP ancorado com High ou Low**, só com a linha. Deixou de ter bandas. Os que já tinhas desenhado passam a High, ou a Low se a
  âncora estava presa a um fundo.
- **Caixote do lixo** na barra do desenho escolhido, para o apagar.
- **O símbolo da TradingView saiu de cima do gráfico.** O crédito que a licença da biblioteca pede está no fundo do ecrã Conta.
- **Correção:** a aba Indicadores repintava o gráfico cerca de 30 vezes por segundo sem haver nada novo. Já não o faz.
- **Arranque:** o `index.html` pede os módulos todos de uma vez (`modulepreload`), em vez de o browser os ir descobrindo uns dentro
  dos outros. O código da aba Hot coins só se carrega quando ela se abre.
- **Posições no PC** em linhas, com os botões todos à vista, e os botões do telemóvel com pelo menos 40 px de altura.

## Onde está cada coisa

| Ficheiro | Para quê |
| --- | --- |
| `js/mercado.js` | Velas e lista de moedas: Binance futuros; se não houver, Binance à vista; depois Hyperliquid |
| `js/indicadores.js` | RSI e CVD |
| `js/divergencias.js` | Pivots e divergências do RSI, pelas regras do bot de 15 minutos |
| `js/oi.js`, `js/oi-antigo.js` | Open interest de cada bolsa, e as velas que se fazem com ele; o que tem mais de 30 dias |
| `js/liquidacoes.js`, `js/liq-gravadas.js` | Liquidações de cada bolsa, em direto e o que elas guardam, somadas por vela; as que ficam no dispositivo |
| `js/funding.js`, `js/funding-pago.js` | Funding da Binance e da MEXC, para o topo do gráfico; o que as posições simuladas pagaram |
| `js/quentes.js`, `js/ecra-quentes.js` | Hot coins: as contas e o que se pede às bolsas; o ecrã |
| `js/alta.js`, `js/ecra-alta.js` | Em alta: as contas e o que se pede às bolsas; o ecrã |
| `js/ecra-bot.js` | Aba Bot: mostra o que o bot do servidor anda a fazer, e manda-lhe o que se mudar |
| `js/capitalizacao.js` | O market cap de cada moeda: do CoinGecko ou, se ele não responder, do CoinPaprika |
| `js/ecra-lista.js`, `js/fila.js` | O que essas duas abas têm de igual: a lista e o filtro das que se podem comprar; os pedidos às bolsas em fila |
| `js/calculos.js` | Contas da Fibonacci, do VWAP e do perfil de volume, e o acerto à ponta da wick |
| `js/desenhos.js`, `js/ecra-desenhos.js` | Desenhar no gráfico: o que se pinta e os toques; os botões e as janelas |
| `js/pegas.js` | As etiquetas de arrastar os stops e os alvos no gráfico |
| `js/saidas.js` | As linhas "preço + parte da posição" dos stops e dos alvos, no bilhete e na janela da posição |
| `js/corretoras.js` | Comissões, livros de ordens e preço mark de cada corretora |
| `js/rota.js`, `js/usar.js` | Escolha da corretora em cada ordem; passar a usar outra por causa de uma moeda |
| `js/envios.js`, `js/wallets.js`, `js/cadeia.js` | Transferências: o que cada corretora aceita e cobra; as wallets; ler saldos das redes e conferir endereços |
| `js/conta.js`, `js/registos.js` | Conta simulada; juntar o que dois dispositivos fizeram à mesma posição |
| `js/vigia.js` | Vigiar as posições simuladas: preços em que não se pode confiar, e o que aconteceu enquanto não se esteve a olhar |
| `js/relogio.js`, `js/hora.js` | A hora certa, mesmo com o relógio do dispositivo errado |
| `js/contas.js`, `js/servidor.js` | Conta em uso (simulada ou real) e ligação ao servidor |
| `js/analise.js` | Contas sobre os trades fechados: PnL acumulado, percentagem com ganho, maior queda |
| `js/grafico.js`, `js/regua.js`, `js/ecra-*.js` | O que se vê |
| `css/app.css`, `fonts/` | O visual: as cores do tema (no princípio do ficheiro), a disposição de cada ecrã e a letra |
| `js/instalar.js`, `manifest.webmanifest`, `imagens/` | Instalar a app: o botão, os atalhos do ícone, as imagens da janela de instalação, e a janela separada do Chrome |
| `js/loja.js`, `js/copia.js` | O que fica guardado (preferências, desenhos, simulação), e a segunda cópia |
| `js/sincronizar.js`, `js/qr.js`, `js/ler-codigo.js` | A cópia entre dispositivos, o código para os ligar, e a câmara que o lê |
| `js/arranque.js` | Corre antes de tudo o resto: o que se vê se a app não abrir |
| `js/atualizar.js`, `sw.js` | Procurar e instalar versões novas; guardar a app no dispositivo, e voltar à versão anterior se a nova não abrir |
| `dados/mercados.json` | Que moedas há em cada corretora. Refaz-se com `node ferramentas/mercados.mjs` |
| `servidor/` | O servidor das ordens verdadeiras e do bot (Python) |
| `.claude/skills/` | O que o Claude Code sabe fazer aqui: `/commit` grava e publica, `/pull` traz o que há de novo, `/deploy` atualiza o servidor, `/visual-check` fotografa os ecrãs, `/audit-code` procura erros e `/grill-me` põe um plano à prova |
| `notas/` | Ideias que se provaram e se puseram de lado, com o que se aprendeu |

## Mudar alguma coisa

1. Muda os ficheiros. As regras da casa estão no [CLAUDE.md](CLAUDE.md), que o Claude Code lê sozinho. Com ele, o `/commit` faz os passos a seguir.
2. Sobe `VERSAO` no `sw.js`, e em `js/main.js`. Sem isso, os dispositivos ficam com a versão antiga. Se mudares a letra, um ícone ou
   a biblioteca do gráfico, sobe também `FIXOS`, no `sw.js`.
3. Corre os testes. Os das contas demoram uns minutos (o dos indicadores precisa de TA-Lib e os do servidor de aiohttp; sem eles, passam à
   frente):

   ```
   testes/correr.sh
   ```

   E as provas no ecrã, que abrem a app num Chrome a sério com os preços verdadeiros e mexem nela no PC e no telemóvel (precisam de
   `pip install playwright`). Cada uma corre sozinha, com `python3 testes/ecra/saldos.py`, ou todas com `testes/correr.sh ecra`. Com um
   endereço à frente, correm contra a app publicada.

4. Publica nos dois ramos, que são iguais. O site sai do `gh-pages`:

   ```
   git push origin main main:gh-pages
   ```

Este repositório é público: não pode ter chaves, senhas nem dados pessoais.

## Bibliotecas

[Lightweight Charts](https://github.com/tradingview/lightweight-charts), da TradingView (Apache 2.0), e a letra
[Inter](https://github.com/rsms/inter) (SIL OFL). As licenças estão ao lado dos ficheiros.

A licença da Lightweight Charts pede que a app mostre este aviso, com um link para <https://www.tradingview.com/>. Está no fundo do
ecrã Conta, e por isso o símbolo da TradingView já não aparece em cima do gráfico:

> TradingView Lightweight Charts™. Copyright © 2025 TradingView, Inc.
