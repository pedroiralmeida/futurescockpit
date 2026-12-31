# Só com o funding: uma ideia posta de lado

O dono tirou-a a 31 de dezembro de 2026: o bot existe para apanhar pumps, e isto é outra coisa. **Não está na app nem no servidor, e não é para voltar sem ele pedir.** Fica aqui o que se
aprendeu, para não se repetir o trabalho. O código, com os testes, está no commit `db3b28d`: `git show db3b28d:servidor/pares.py` e `servidor/testes/teste_pares.py`.

## A ideia

O funding é a taxa que, de tempos a tempos, quem está do lado com mais gente paga a quem está do outro. Compra-se a mesma coisa num lado e vende-se no outro: o que o preço tira a uma perna
dá-o à outra, e fica o funding.

## As regras que tinha

- **Ações.** Comprar a ação em token na Kraken, à vista, que não paga funding, e vender lá o futuro dela, em que quem está comprado paga. Abria com o funding dos últimos catorze dias acima de
  5 % por ano, e fechava quando ele acabava ou se o preço duplicasse. 19 % do dinheiro em cada uma. Só as dez que a Kraken aceita como garantia: AAPL, CRCL, GLD, GOOGL, HOOD, MSTR, NVDA, QQQ, SPY e TSLA.
- **Moedas.** Comprar o futuro de uma moeda grande numa corretora e vendê-lo noutra que pagasse mais (Kraken, Bitstamp, Hyperliquid). Abria com uma diferença de 0,4 % em sete dias, e fechava
  quando ela acabava, aos 90 dias, ou se o preço subisse 50 %. 9 % do dinheiro em cada perna, só nos lugares que as ações deixassem.
- Cinco pares ao mesmo tempo, sem alavancagem, vistos às 00:05, 08:05 e 16:05 UTC, depois de todas cobrarem.

## O que rendeu no passado

O código a repetir o que as corretoras cobraram, com comissões e derrapagem:

| Meses | Por ano |
| --- | --- |
| Março a junho de 2026, com os futuros de ações ainda parados | 11 % |
| Julho a dezembro de 2026 | 21 % |
| Os últimos dois meses | 14 % |
| Só com moedas, desde outubro de 2025 | 7 % |

A maior queda foi de 0,6 %. Cabiam uns 10 mil dólares em cada par. Nos mesmos doze meses o bot dos pumps deu muito mais, e com muito mais risco: são coisas diferentes.

## O que se aprendeu

- **O funding não prevê os pumps.** Visto em seis corretoras, à mão e com um modelo que aprende: não acrescenta nada ao preço e ao volume.
- **Ficar comprado só para receber funding negativo não dá.** O preço cai o que se recebe, ou mais. No próprio minuto da cobrança cai logo isso.
- **Com alavancagem, uma queda que volta atrás parte o par.** A 10 de outubro de 2025 a XRP caiu para metade e voltou numa hora: a 2x, a perna comprada era liquidada em baixo e a vendida ficava sozinha.
- **Kraken, futuros de ações** (`PF_NVDAXUSD`…). Desde julho de 2026 quem está comprado paga sempre, 10 a 30 % por ano. Os tokens (`NVDAxUSD`, em `api.kraken.com`, com `asset_class=tokenized_asset`)
  negoceiam-se a toda a hora, sem comissão em dólares. O preço de referência do futuro segue o token, mesmo com a bolsa fechada. Quando uma ação se divide, ela para o futuro umas horas e acerta-o.
- **Os juros dela.** Se os dólares da conta não cobrirem o que os futuros vendidos estão a perder, cobra 0,0025 % por hora sobre o que falta (até 100 mil dólares), e 0,5 % para trocar o token por dólares.
- Em mercados com pouca gente as velas de negócios enganam: um negócio a um mau preço parece uma diferença entre corretoras que dava para apanhar.

## O que faltava para ser a sério

As ordens dos tokens no servidor; saber com que permissão se traz um token de volta da carteira dos futuros, porque as chaves daqui não podem levantar; e ver se a conta dele, no Espaço Económico
Europeu, tem os dois mercados. Seriam duas ordens ao mesmo tempo, com confirmação de cada par.
