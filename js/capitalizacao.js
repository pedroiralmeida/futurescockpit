// Market cap: quanto valem, ao todo, as moedas em circulação. Nenhuma bolsa o diz. Vem do CoinGecko ou, enquanto ele não responder, do CoinPaprika
// (que não conhece algumas moedas e noutras anda atrasado). Guarda-se só quantas moedas estão em circulação, que é o que muda devagar: o market cap é
// isso vezes o preço de agora.
//
// A mesma sigla pode ser moedas diferentes: a certa é a que tem também o mesmo preço. Se houver mais do que uma assim, a maior.
import { pedir } from './util.js';

const PAGINA = 250, MAX_PAGINAS = 5;
export const FONTES_CAP = { coingecko: 'CoinGecko', coinpaprika: 'CoinPaprika' };

// Cada lista vem como [[sigla, preço, market cap]]. minimo: abaixo de que market cap já não interessa.
async function doCoinGecko(minimo) {
  const v = [];
  for (let p = 1; p <= MAX_PAGINAS; p++) { // da maior para a mais pequena
    const r = await pedir(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${PAGINA}&page=${p}`, { espera: 20000 });
    v.push(...r.map((x) => [x.symbol, x.current_price, x.market_cap, x.id]));
    if (r.length < PAGINA || !(r.at(-1).market_cap >= minimo)) break;
  }
  return v;
}
async function doCoinPaprika(minimo) {
  const r = await pedir('https://api.coinpaprika.com/v1/tickers', { espera: 30000 });
  return r.map((x) => [x.symbol, x.quotes.USD.price, x.quotes.USD.market_cap]).filter((x) => x[2] >= minimo);
}

// Liga as moedas da app a uma dessas listas (o quarto elemento é o nome por que o CoinGecko a conhece). moedas: [{ moeda, px }]. Devolve { moeda: quantas estão em circulação }.
export function casar(moedas, lista) {
  const de = new Map(), r = {};
  for (const [sigla, px, cap, id = ''] of lista) {
    if (!(px > 0 && cap > 0)) continue;
    const s = String(sigla).toUpperCase();
    if (!de.has(s)) de.set(s, []);
    de.get(s).push({ s, px, cap, nome: id.split('-')[0].toUpperCase() });
  }
  const todas = [...de.values()].flat(), perto = (x, px, folga) => Math.abs(Math.log(x.px / px)) < folga;
  for (const { moeda, px } of moedas) {
    if (!(px > 0)) continue;
    // Numa moeda a mexer muito, um preço de há uns minutos pode estar longe. Duas moedas com a mesma sigla costumam ter preços sem nada a ver.
    let v = (de.get(moeda) || []).filter((x) => perto(x, px, 0.3));
    // Há bolsas que acrescentam letras à sigla (RAYSOL, BEAMX) para não a repetir. Aí, o preço tem de ser quase igual.
    if (!v.length && moeda.length > 3) v = todas.filter((x) => x.s.length > 2 && (moeda.startsWith(x.s) || x.s.startsWith(moeda)) && perto(x, px, 0.02));
    // E as que no CoinGecko têm outra sigla: a PHAROS é lá a PROS (pharos-network), e a CROSS a ONE (cross-2)
    if (!v.length) v = todas.filter((x) => x.nome === moeda && perto(x, px, 0.02));
    if (v.length) { const x = v.reduce((a, b) => (b.cap > a.cap ? b : a)); r[moeda] = x.cap / x.px; }
  }
  return r;
}

// Vai buscar e liga. Devolve { de, c }: de onde veio e as moedas em circulação de cada uma. semReserva: não recorrer ao CoinPaprika (já há dados guardados).
export async function emCirculacao(moedas, minimo, semReserva = false) {
  let l, de = 'coingecko';
  try { l = await doCoinGecko(minimo); } catch (e) { if (semReserva) throw e; l = await doCoinPaprika(minimo); de = 'coinpaprika'; }
  return { de, c: casar(moedas(), l) }; // com os preços de agora, que são os que se comparam
}
