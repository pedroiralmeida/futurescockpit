# Futures Cockpit

App para analisar moedas e gerir posições em futuros de cripto, no telemóvel e no PC. É uma página que se instala (PWA): HTML, CSS e
JavaScript servidos tal como estão, sem nada para compilar. O `README.md` diz o que a app faz, o que mudou em cada versão e para que
serve cada ficheiro: lê-o antes de mexer.

- No ar: <https://pedroiralmeida.github.io/futurescockpit/>, a partir do ramo `gh-pages`. O `main` é igual.
- `servidor/` é outra coisa: um programa em Python que o dono corre na máquina dele, para as ordens verdadeiras. A app funciona sem ele.

## Como se trabalha aqui

- Tudo em português de Portugal, com frases simples: textos da app, comentários, commits e respostas. Os nomes no código também.
- Um pedido leva-se até ao fim sem parar para pedir autorização: mudar o código, testar, subir a versão, publicar e confirmar no site.
- **Este repositório é público.** Nunca pôr aqui chaves, senhas, tokens, nem posições, saldos ou outros dados de quem usa a app. Os commits são todos de
  `Claude <noreply@anthropic.com>`: com a identidade da máquina, o email do dono ficava à vista.
- Comentários só para o que não se vê no código: porque é assim, o que já falhou, o que uma bolsa faz de estranho.
- Antes de mexer, `/pull`: pode haver outra sessão a publicar.

## Publicar uma versão

O `/commit` faz isto tudo, pela ordem certa:

1. `const VERSAO` em `js/main.js` e em `sw.js` (o mesmo número, senão a versão não se instala). Sem isto, os dispositivos ficam com a antiga. Se o
   servidor mudou, também a dele: `VERSAO` em `servidor/servidor.py` e `ATUAL` em `js/servidor.js`, que é por onde a app diz ao dono que há um mais novo.
2. Um ficheiro novo entra na lista `CODIGO` do `sw.js`. Se for preciso logo no arranque, entra também num `<link rel="modulepreload">` do
   `index.html`; se só se usa às vezes, carrega-se com `import()` (como `ecra-saldos.js` e `oi-antigo.js`). `node testes/ficheiros.mjs` confere.
3. No `README.md`: uma linha em "O que mudou na versão…" e, se for o caso, em "O que faz" e na tabela dos ficheiros.
4. `testes/correr.sh`, e as provas no ecrã do que se mudou.
5. `git push origin main main:gh-pages`. O site demora um ou dois minutos: confirmar que `js/main.js` já traz a versão nova.

## Skills

Estão em `.claude/skills/`, e são públicas como o resto.

- `/commit` grava e publica; `/pull` traz o que outro dispositivo publicou; `/deploy` atualiza o servidor instalado nesta máquina.
- `/visual-check` fotografa e mede os ecrãs, no PC e no telemóvel. É para usar em cada mudança de visual, sem ser preciso pedir.
- `/audit-code` procura erros no código que já cá está; `/grill-me` põe um plano à prova, com perguntas.
- Os programas delas provam-se com `node testes/skills.test.mjs`. O `puxar.sh` usa o `--autostash` do git de propósito: feito à mão, com um stash e uma junção dos ficheiros a seguir, desfazia
  em silêncio um commit que ainda não tinha seguido.

## Testar

- `testes/correr.sh` corre as contas (uns minutos). `testes/correr.sh ecra` corre também as provas no ecrã, no PC e no telemóvel.
- `MOTOR=webkit python3 testes/ecra/posicoes.py tel` corre uma prova no motor do Safari, o do iPhone. A app foi lá vista a 2 de janeiro de 2027, e estava tudo bem.
- As provas no ecrã precisam de `pip install playwright` e `playwright install chromium`. As contas só precisam do Node, menos a dos indicadores
  (TA-Lib) e a do servidor (aiohttp): sem eles, passam à frente.
- Cada prova corre sozinha: `python3 testes/ecra/saldos.py`, `… tel` só no telemóvel, `… https://…` contra o que está publicado. As
  fotografias ficam em `/tmp/futurescockpit`: numa mudança de visual, olhar para elas.
- `testes/ecra/base.py` tem a janela (`Ecra`) e as ajudas. `estado=` e `local=` põem a app a abrir com posições, ordens ou preferências.
- A Binance (futuros) e a Bybit recusam pedidos de alguns países, entre eles os de muitos servidores. `testes/ecra/bolsas.py` responde por
  elas com os preços verdadeiros. Um erro de rede dessas duas numa prova não é um erro da app.
- `testes/ecra/praca.py` é uma praça a fingir, com todas as bolsas: a prova escolhe os preços e o que falha (`fora`, `lixo`, `calados`,
  `congelada`, `picos`, `atraso`). É com ela que `abertura.py` e `vigia.py` provam o que acontece às posições quando alguma coisa corre mal.
- `testes/vigia.test.mjs` compara centenas de sessões com avarias ao acaso com uma em que nunca se deixou de olhar: têm de acabar iguais.
  `SEMENTE=5 VOLTAS=500 node testes/vigia.test.mjs` corre outras.
- `testes/ausencia.test.mjs` faz o mesmo com ausências de dias e meses, com os limites de velas de cada corretora (`SEMENTE=5 CASOS=500`).
- `testes/saltos.test.mjs` tem um simulador à parte que anda pelo caminho do preço: a app tem de acabar no mesmo sítio, em direto e pelas velas.
- `testes/palco.mjs` é o palco das provas com mais do que um dispositivo: os módulos verdadeiros da app em cada um, um relógio virtual (um mês passa num instante), uma praça e um GitHub a
  fingir. `testes/dispositivos.test.mjs` usa-o para o que se muda num enquanto é o outro que está a ver o preço, sem rede, com o relógio errado ou com as velas a falhar.
- `testes/casos.test.mjs` e `testes/ecra/casos.py` têm os casos em que as coisas não acontecem pela ordem do costume: uma ordem que só chega depois de a posição sair, um alvo que executa
  com a janela aberta, um stop que só se descobre dias depois. Nasceram da revisão de janeiro de 2027.
- `testes/ecra/real.py` prova a conta real de ponta a ponta: a app, o servidor de `servidor/` e corretoras a fingir. Precisa do que está em
  `servidor/requirements.txt`; sem isso, passa à frente.
- `servidor/testes/teste_acaso.py` faz sessões ao acaso contra corretoras a fingir que falham: no fim, cada posição tem de ter o stop que se pediu, para o
  tamanho todo. `SO=38 python3 servidor/testes/teste_acaso.py kraken 1` repete uma delas, passo a passo.
- `servidor/testes/teste_limites.py` é mais largo, só com ordens limite: corre-se antes e depois de mexer em `proteger_o_que_entrou` ou em `quem_executou`, e compara-se. Falham entre quatro e
  oito sessões em setecentas, e sabe-se porquê (está no princípio dele); por isso não corre com as outras.
- `servidor/testes/teste_revisao.py` tem os casos que duas revisões encontraram no servidor: uma corretora que recusa um stop uns segundos, duas ordens de seguida, o dono a mexer no site dela.
- `servidor/testes/teste_bot.py` prova o bot contra uma Aster a fingir com um relógio que anda depressa: as regras, os níveis, e meses inventados em que as
  respostas se perdem e a máquina vai abaixo a meio de gravar. `SO=12 …` repete uma sessão e mostra o que ele fez. `testes/ecra/bot.py` prova a aba.
- `servidor/testes/teste_desbloqueios.py` prova as vendas antes dos desbloqueios: os dias de abrir e de fechar, os dois lados, e meses ao acaso em que o funding tem de ser o que se cobrou.
- `servidor/testes/teste_retiradas.py` prova as vendas das moedas que a Binance retira: que anúncios contam, a espera, e semanas ao acaso em que cada moeda só se pode vender uma vez.
- `testes/ecra/telemovel.py` prova que um telemóvel fica igual ao PC com um código só (a conta e o bot), com o servidor a sério, um GitHub a fingir (`testes/ecra/github.py`) e uma câmara a fingir.
- O Chrome pergunta à pessoa antes de deixar a app falar com o servidor (`autorizacao`, em `js/servidor.js`), mas nunca a uma app servida em localhost: só
  se vê no endereço publicado. `testes/ecra/autorizacao.py` finge esse endereço e as respostas dele.
- Um pedido novo do dono merece uma prova que o confirme, para não se perder numa mudança a seguir.

## Regras do visual

- Tema escuro de corretora, com poucas cores: **azul** é o que se carrega e as linhas dos indicadores; **verde e vermelho** só para ganho e
  perda, long e short, alvo e stop. O resto é branco e cinzentos. As cores são variáveis, no princípio do `css/app.css`.
- Nada de botões que não servem para nada, nem valores sugeridos de stop e de alvo. Janelas pequenas e limpas.
- Aba Gráfico (no PC, Negociar): só velas e as três ferramentas de desenho. Os indicadores vivem na aba Indicadores.
- As abas estão sempre à vista. No telemóvel a barra de baixo tem seis, que é o máximo sem ficarem coladas: uma aba nova entra dentro de uma das que já
  lá estão, com a escolha na linha de cima (Moedas tem as Hot coins e Em alta; Posições tem os Resultados). `testes/ecra/abas.py` confere a folga.
- Alturas do ecrã em `%` ou `svh`, nunca em `vh`, `lvh` ou `dvh`: ao abrir a app instalada, o Chrome do Android conta às vezes com a barra de endereço
  que ela não tem, e a barra das abas ficava por baixo do ecrã.
- Telemóvel abaixo dos 1080 px de largura. Botões com pelo menos 40 px, medidos onde o dedo acerta (`testes/ecra/dedo.py`). O botão de voltar desfaz sempre o último passo: o que se abre por
  cima tem de entrar em `aberto()` e em `repor()`, no `js/main.js`.
- O que se escreve a cada preço que chega passa por `por`, `porClasse`, `porAtributo` e `porFilhos` (`js/util.js`), que só mexem na página quando
  muda alguma coisa. Nada de ler medidas da página (`clientWidth`, `getBoundingClientRect`) nesse caminho.
- Com a app à vista, o título da janela não muda com o preço: o Chrome ignora os cliques nos pedidos dele (Permitir, guardar a senha) enquanto a barra mexe.
- `:hover` só dentro de `@media (hover: hover)`: num ecrã tátil o último botão tocado ficava aceso.

## Regras do dinheiro

- A corretora de cada ordem é a mais barata que serve, no máximo três em uso (`js/rota.js`). As comissões vêm sempre de `taxasDe(corretora,
  moeda)`, porque há moedas que pagam mais.
- A conta simulada (`js/conta.js`) usa os livros de ordens verdadeiros e conta as comissões, a derrapagem e o funding. Um resultado mostrado traz
  já tudo descontado.
- `estado` é o que se sincroniza entre dispositivos, `local` é só deste (`js/loja.js`). Nada se apaga de `estado`: marca-se (`anulada`,
  `apagado`, `apagada`) com um `upd` novo, senão a sincronização trazia-o de volta. Cada tipo novo de registo entra em `vazio`, `completar`,
  `juntar` e `recomecarSimulacao`, e as versões antigas da app têm de continuar a ler o ficheiro.
- As ligações ao GitHub e ao servidor (`local.sync` e `local.servidor`) são do browser, e não de cada janela dele: mudam-se com `porLigacao()`
  (`js/loja.js`). Escritas à mão, a app instalada e um separador do Chrome apagam-nas uma à outra.
- Um preço só entra pela vigia (`chegou`, em `js/vigia.js`): é lá que se decide se se pode confiar nele. Um buraco sem preços vê-se pelas velas
  antes de se ligar ao preço de agora, e nada disto pode depender de as outras moedas ou corretoras estarem bem.
- `posto` é a hora a que se pôs o stop e o alvo de uma posição (ou o preço de uma ordem); o `upd` anda também quando a app executa alguma coisa sozinha. É pelo `posto` que se sabe, ao juntar,
  quais são os últimos, e a partir de quando é que as velas contam para eles. `com` diz quais eram: uma versão antiga da app muda o stop e deixa ficar a hora antiga, e aí vale o `upd`. Por
  isso lê-se sempre com `desdeQuando` (`js/registos.js`), e escreve-se com `porHora` (`js/conta.js`).
- Onde a corretora não dá velas (a Kraken, e o fim das da Aster), usam-se as da Binance encostadas ao preço dela (`encostadas`, em `js/vigia.js`). A diferença entre as duas não é sempre a
  mesma: mede-se também no princípio do buraco (`local.precos`), e acima de 1 % só conta um toque que lá chegue com as duas.
- As velas de antes de um reforço contam para a posição que lá estava, com menos moedas e outra liquidação, e não para a de agora (`recuperar`, em `js/conta.js`).
- "Até quando se viu" (`vistos`) só vale para o que quem esteve a ver já sabia: um stop que esse dispositivo ainda não conhecia fica por ver desde que foi posto (`vistosPor`, em `js/loja.js`).
- O que se executa com um buraco por ver é provisório. Fica em `local.porRefazer` como estava antes, e refaz-se quando as velas vierem (`refazerBuraco`, em `js/conta.js`). O que se muda à mão
  nessa altura também lá fica (`aoMexer`). Mas "como estava antes" é o que este dispositivo sabia: ao juntar, acerta-se pelo que outro já tinha mudado (`acertarRetratos`, em `js/loja.js`).
- Mexer num registo de `estado.sim` é sempre pôr outro no lugar dele, com `porRegisto()` (`js/loja.js`): as contas ficam feitas de um preço para o
  outro, e só se refazem quando se passa por ali.
- Num salto do preço, faz-se uma coisa de cada vez, da mais perto para a mais longe (`contra` e `aFavor`, em `js/conta.js`). O direto e as velas passam
  pelo mesmo sítio, e pode haver duas posições iguais, se dois dispositivos abriram a mesma moeda ao mesmo tempo.
- Cada coisa que acontece a uma posição é um acontecimento em `eventos`, com nome próprio (`o` ou `k`). Juntar dois dispositivos é juntar os
  acontecimentos (`js/registos.js`), nunca escolher uma das versões inteiras. Uma ordem de entrada conta numa posição só, mesmo que dois dispositivos a
  tenham posto em posições diferentes (`umaVezSo`).
- As horas que se guardam são `agora()`, de `js/hora.js`, e não `Date.now()`: o relógio do dispositivo pode estar errado.
- No servidor, uma ordem limite sem stop nunca tira um stop: nem o de outra que executou com ela, nem o que o dono pôs no site da corretora. Só sai o que se sabe que é de uma posição que já
  fechou (`sobras` e `tinha`, em `servidor/servidor.py`).
- No servidor, uma resposta que não veio não é um não: vai-se ver o que ficou. Um erro 5xx, ou uma página no lugar dos dados, é o mesmo (`ler`, em `servidor/corretoras.py`).
  O que está a meio fica escrito no ficheiro antes de a ordem seguir.
  O que falta pôr está em `espera`, e é de cada ordem: antes de tocar numa posição, põe-se em dia o que lá estiver (`em_dia`, em `servidor/servidor.py`).
- Nem a app nem o servidor têm maneira de levantar ou transferir dinheiro, e as chaves pedem-se sem essa permissão. A app nunca pede a chave
  de uma wallet. Mudar isto é uma decisão do dono, não um pormenor.
- O bot (`servidor/bot.py`) fala com a corretora só pelos nomes que as outras também têm (`corretoras.py`), para a conta a fingir (`AsterAFingir`, em
  `servidor/aster.py`) e uma verdadeira serem iguais para ele. Por agora só há a de fingir. Numa verdadeira, a lista de cada dia espera por quem a confirme
  (`pede`): mudar isso também é uma decisão do dono.
- As regras da estratégia (`servidor/estrategia.py`) são as que foram testadas em meses passados. Mudar um número ali é mudar a estratégia: só com um teste
  novo que o justifique.
- O bot faz três coisas ao mesmo tempo e na mesma conta: os pumps, os desbloqueios e as retiradas. O dinheiro é um só (`saldo`, em `servidor/aster.py`), a mesma moeda nunca tem duas posições
  (`ocupada`, em `servidor/bot.py`), e uma queda de 25 % pára as três (`anda`). Os pumps são a razão de ele existir: o resto usa o dinheiro que eles deixam livre.
- Ganhar só com o funding saiu a 31 de dezembro de 2026, porque o dono não a quer no bot. Não é para voltar, nem desligada, sem ele pedir. O que se aprendeu está em `notas/so-com-o-funding.md`.
- As vendas antes dos grandes desbloqueios (`servidor/desbloqueios.py`) são só a fingir. A Bitcoin do outro lado não se tira: sem ela a regra perdia nos anos em que
  tudo subia. Com dinheiro verdadeiro seriam duas ordens ao mesmo tempo, e é uma decisão do dono, com confirmação de cada uma: as datas sabem-se com tempo, dá para perguntar.
- As moedas que a Binance retira (`servidor/retiradas.py`) também são só a fingir. A regra foi provada tal como está: dez minutos de espera e seis horas vendida.
  Vender logo dá quase o mesmo em média, mas apanha as que disparam primeiro (a LEVER subiu 87 % em dois minutos). Só resulta desde o fim de 2024: nos anúncios de 2022 a setembro de 2024
  não deu nada. Antes de pensar em dinheiro verdadeiro, ver se continuou.
- Ao provar com velas uma coisa que acontece a uma hora certa, o preço é o do minuto a seguir: o princípio do minuto em que saiu a notícia ainda é de antes dela, e dá um ganho que não existe.
- Provar uma regra com o passado é olhar para os mínimos e máximos de cada hora, e não só para os preços às horas em que ela decide: foi assim que uma liquidação
  escapou à primeira. E em mercados com pouca gente, as velas de negócios enganam: um negócio feito a um mau preço parece uma diferença entre corretoras que dava
  para apanhar. Aí provam-se as contas com o preço de referência (`charts/v1/mark` e `spot`, na Kraken) ou com os livros em direto.
- Os calendários dos desbloqueios mudam muito: de 87 com grandes desbloqueios, 59 mudaram de data ou de tamanho em oito meses. O servidor refaz a lista todas as semanas
  (`servidor/calendario.py`): são nove megabytes, porque o índice diz que ficheiros interessam. `dados/desbloqueios.json` é a dos primeiros dias, e refaz-se a cada versão nova com
  `python3 ferramentas/desbloqueios.py`.
- Uma regra que saiu de uns meses prova-se com outros, anteriores, que nunca se viram: a das moedas retiradas não aguentou, a dos desbloqueios sim.
- `dados/mercados.json` refaz-se com `node ferramentas/mercados.mjs`. A mesma sigla pode ser moedas diferentes em sítios diferentes: a
  ferramenta compara os preços e deita fora as que não batem certo.

## O que já se aprendeu sobre as bolsas

- Funding já cobrado: a Bitstamp, a Hyperliquid, a OKX e a Lighter dão-no a páginas web; a Kraken e a Aster não (só a taxa de agora, em direto).
- O funding de uma hora só aparece nas corretoras 1 a 6 segundos depois dela (medido na Aster, na Hyperliquid e na Kraken a 2/1/2027). Conta-se sempre a partir do último que se cobrou, e nunca
  a partir da última vez que se perguntou: um que ainda lá não estivesse perdia-se.
- Cada moeda da Aster paga o funding com o seu intervalo (oito, quatro ou uma hora, e às vezes muda). `fundingInfo` di-lo e responde a páginas web; o que já cobrou (`fundingRate`), não. Na
  OKX também há moedas de quatro em quatro horas.
- A Hyperliquid responde às vezes `null` a uma pergunta certa sobre o funding já cobrado: é para repetir, não quer dizer que não houve nada.
- Hyperliquid: o preço mark só se pergunta com o das moedas todas (73 kB, sem compressão). Por isso segue-se em direto (`activeAssetCtx`), que o manda uma vez por segundo mesmo que não mude;
  se se calar, pergunta-se (`emDireto`, em `js/corretoras.js`).
- Aster: a v1 saiu da documentação a 2 de novembro de 2026. Usa-se a v3, que responde igual. A MEXC disse que o JSON em direto dos futuros acabava a 1 de dezembro de 2026: pede-se em Protobuf
  (`daMexc`, em `js/funding.js`), e ainda se lê o JSON se for isso que vier.
- Bitstamp: nas regras de um mercado, `trading` pode dizer "Enabled" com o mercado parado. É `matching` que diz se alguma coisa executa; parado, ela recusa os stops.
- Hyperliquid: um stop da posição posto com um tamanho fica sempre com esse; com tamanho 0 é a posição toda. E só deixa gastar 1200 por minuto, a contar tudo, também as ordens: ler a lista
  das ordens, ou o modo da conta, gasta 20 de cada vez, e ler a posição 2.
- A Bitstamp responde 403 a tudo o que vem de alguns servidores alugados, também às perguntas sem chave, e a de teste (sandbox) não. Daí não dá para lhe mandar ordens verdadeiras, e as
  provas que a usem têm de ser com uma a fingir. A OKX responde às vezes 429 com uma página: o browser só vê um erro de rede.
- Bitstamp: 500.016 e outros códigos 500.x, mesmo com o estado 400, querem dizer que não se sabe se a ordem entrou. Ao cancelar, pode responder `{"error": "…"}` com o estado 200.
- Num livro com pouca gente, o que custa comprar não é o preço da moeda: quem vende sai às vezes todo por uns minutos. Para saber se ela subiu, vê-se o que já oferecem (`subiu`, em
  `servidor/precos.py`).
- Anúncios da Binance (`servidor/retiradas.py`): a página dela dá-os sem chave, com o milissegundo em que saíram. Nos futuros, o título diz muitas vezes só "Multiple", e os nomes estão no
  texto. Os títulos têm escritas diferentes (margem, empréstimos, COIN-M, TradFi), e só dois tipos mexem o preço: o fim de uma moeda à vista, e o fim de um contrato em dólares.
  Não mexem: tirar um par, mudar a alavancagem ou a garantia, e abrir uma moeda à vista ou nos futuros (aí o preço salta logo, e depois não há nada). Os avisos da Coinbase (`status.exchange.coinbase.com`)
  parecem ter o mesmo efeito, mais fraco, com poucos casos. A Bithumb dá os últimos vinte (`api.bithumb.com/v1/notices`).
- O funding não prevê os pumps (visto a 31/12/2026 em seis corretoras, à mão e com um modelo que aprende): não acrescenta nada ao preço e ao volume. Ficar comprado só
  para receber funding negativo também não dá: o preço cai o que se recebe, ou mais. Nas moedas da família, a Aster é a corretora mais cara para estar comprado.
- Kraken: o browser só consegue falar com ela por ligação em direto (WebSocket). Há duas, a nova (`uws.kraken.com/v2`) e a
  antiga, que fecha a 1 de março de 2027: a app usa a nova, e a antiga só se a nova falhar (`DA_KRAKEN`, em `js/corretoras.js`). Depois dessa
  data, tirar a antiga. Bitstamp: precisa de um número diferente em cada pedido.
- As velas do preço mark da Aster chegam um a três minutos atrasadas: o fim do buraco vê-se pelas da Binance (`velasDaPosicao`, em `js/vigia.js`).
- Kraken: mais de uns trinta pedidos seguidos na ligação em direto, e ela recusa os que sobram sem dizer de que moeda são. Pedem-se todas num pedido só, e a que não vier pede-se outra vez
  (`repetir`, em `js/corretoras.js`). Uma que já lá não exista recebe um erro só dela, e as outras do mesmo
  pedido vêm na mesma (visto a 2/1/2027).
- Kraken: um preço que já vinha a caminho ainda chega depois de se largar a moeda. Não se guarda, senão era dado como o de agora da próxima vez que ela se seguisse.
- Velas: a Hyperliquid só guarda as últimas 5000 de cada tamanho (as de um minuto chegam a três dias e meio) e a OKX dá cem de cada vez. Quem
  procurar o que aconteceu há muito tempo tem de escolher um tamanho que ainda lá chegue (`tamanho`, em `js/vigia.js`).
- Open interest: a API da Binance só dá 30 dias; o que está para trás vem de um ficheiro por dia (`js/oi-antigo.js`), e em alguns a hora vem
  cinco minutos atrasada. A Bybit e a Gate contam os dois lados de cada contrato.
- As somas que a Gate dá por hora, por 4 horas e por dia (`contract_stats`) vêm às vezes a zero ou a meio: só se usam as de 15 e de 5 minutos. E uma a uma vêm mil no máximo, as mais recentes.
- Há ações com a sigla de uma moeda. Cada bolsa diz quais são: `contract_type: stocks` na Gate, `symbolType: stock` na Bybit, `instCategory: 3` na OKX.
- Liquidações: a OKX em direto não as manda todas (está na documentação dela). A Binance e a Bybit só as dão em direto; a Gate guarda 180 dias e a OKX cerca de um. O que se vê em direto fica no
  dispositivo (`js/liq-gravadas.js`), com o tempo em que se esteve a ouvir, para não se confundir "não houve" com "não se sabe".
- Market cap: nenhuma bolsa o diz. O CoinGecko responde a páginas web sem chave, mas poucas vezes por minuto, e quando recusa o browser só vê um
  erro de rede: guarda-se 12 horas, e há o CoinPaprika de reserva. As siglas repetem-se, por isso liga-se pela sigla e pelo preço (`casar`, em
  `js/capitalizacao.js`).
- Os símbolos trazem às vezes um multiplicador (`1000PEPE`, `kPEPE`). Dentro da app, os preços e as quantidades são sempre por 1 moeda.

## Por fazer

- Servidor: a Aster, a Lighter e a OKX, que por agora só servem na conta simulada (`real: true` em `js/corretoras.js` diz quais já servem). E
  ainda não foi usado com uma conta verdadeira: o que falta confirmar está no fim do `servidor/LEIA-ME.md`.
