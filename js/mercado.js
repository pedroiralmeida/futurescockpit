// Preços e velas para analisar as moedas. Vêm diretamente das bolsas para o browser, sem passar por nenhum servidor.
//
// A fonte principal são os futuros da Binance: é onde se negoceia mais e é a única que diz, em cada vela, quanto foi
// comprado a mercado, que é o que o CVD precisa. Se a moeda não existir lá, usa-se a Binance à vista e, por fim, a
// Hyperliquid (que não dá esse dado, por isso aí não há CVD).
import { pedir, dormir, emissor } from './util.js';
import { agora } from './hora.js';

export const TEMPOS = [
  { id: '1m', nome: '1m', s: 60 }, { id: '5m', nome: '5m', s: 300 }, { id: '15m', nome: '15m', s: 900 },
  { id: '30m', nome: '30m', s: 1800 }, { id: '1h', nome: '1h', s: 3600 }, { id: '4h', nome: '4h', s: 14400 },
  { id: '12h', nome: '12h', s: 43200 }, { id: '1d', nome: '1D', s: 86400 }, { id: '1w', nome: '1S', s: 604800 },
];
export const tempo = (id) => TEMPOS.find((t) => t.id === id) || TEMPOS[2];

const FAPI = 'https://fapi.binance.com';
const SPOT = 'https://data-api.binance.vision';
const HL = 'https://api.hyperliquid.xyz/info';
const hl = (corpo) => pedir(HL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });

export const NOMES_FONTE = { futuros: 'Binance futuros', vista: 'Binance à vista', hyperliquid: 'Hyperliquid' };

// ---------- Símbolos ----------
// 1000PEPEUSDT são 1000 moedas PEPE: guarda-se o multiplicador e mostra-se tudo por 1 moeda.
export function limparBase(base) {
  const m = base.match(/^(1000000|100000|10000|1000|1M)(?=[A-Z])/);
  if (!m) return { moeda: base, e: 1 };
  return { moeda: base.slice(m[1].length), e: m[1] === '1M' ? 1e6 : Number(m[1]) };
}

// Diz que símbolos da Binance são mesmo cripto (também lá há ações e matérias-primas). Muda pouco: guarda-se um dia.
async function simbolosFuturos() {
  const CHAVE = 'futurescockpit.binance.v1';
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE));
    if (g && Date.now() - g.t < 86400e3) return g.s;
  } catch { /* vai-se buscar outra vez */ }
  const { symbols } = await pedir(`${FAPI}/fapi/v1/exchangeInfo`, { espera: 20000 });
  const s = {};
  for (const x of symbols) {
    if (x.quoteAsset !== 'USDT' || x.contractType !== 'PERPETUAL' || x.status !== 'TRADING' || x.underlyingType !== 'COIN') continue;
    const passo = x.filters.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize;
    s[x.symbol] = [x.baseAsset, Number(passo) || 0];
  }
  try { localStorage.setItem(CHAVE, JSON.stringify({ t: Date.now(), s })); } catch { /* sem espaço: não faz mal */ }
  return s;
}

// ---------- Lista de moedas ----------
// moedas: Map de nome -> { moeda, px, var24, vol, futuros?, vista?, hyperliquid? }; cada fonte é { s, e, passo }
export const moedas = new Map();
export const mudouLista = emissor();
let haLista = false; // já se leu alguma das listas (uma moeda sozinha, de garantirMoeda, não é a lista)
// De que bolsa vem a moeda com que se fechou a app, { moeda, futuros | vista | hyperliquid }: ao abrir, o gráfico dela não espera pela lista toda.
// Vale até as listas chegarem todas: com metade delas, uma moeda parecia existir só na bolsa que respondeu primeiro.
let lembrada = null;
export const lembrar = (x) => { lembrada = x?.moeda ? x : null; };
export const dadosDe = (moeda) => (lembrada?.moeda === moeda ? lembrada : moedas.get(moeda));
let futurosBloqueados = false; // há países onde a Binance recusa os pedidos aos futuros

const VELHA = 300000; // sem vir na lista há mais do que isto, uma moeda já não está nessa bolsa
function juntar(moeda, fonte, dados, px, var24, vol) {
  const m = moedas.get(moeda) || { moeda };
  m[fonte] = { ...dados, t: Date.now() };
  const ordem = ['futuros', 'vista', 'hyperliquid'];
  if (!m.de || ordem.indexOf(fonte) <= ordem.indexOf(m.de) || Date.now() - m.t > VELHA) Object.assign(m, { px, var24, vol, de: fonte, t: Date.now() }); // com a preferida calada, vale a que respondeu
  moedas.set(moeda, m);
}
// O preço de uma moeda na lista, se ainda for de agora. Com uma bolsa em baixo, o dela fica parado.
export const precoDaLista = (moeda, idade = 120000) => { const m = moedas.get(moeda); return m?.px > 0 && Date.now() - m.t < idade ? m.px : undefined; };

async function listaFuturos() {
  const [simb, precos] = await Promise.all([simbolosFuturos(), pedir(`${FAPI}/fapi/v1/ticker/24hr`)]);
  for (const t of precos) {
    const x = simb[t.symbol];
    if (!x) continue;
    const { moeda, e } = limparBase(x[0]);
    juntar(moeda, 'futuros', { s: t.symbol, e, passo: x[1] / e }, Number(t.lastPrice) / e, Number(t.priceChangePercent) / 100, Number(t.quoteVolume));
  }
}
async function listaVista() {
  const precos = await pedir(`${SPOT}/api/v3/ticker/24hr?type=MINI`, { espera: 20000 });
  for (const t of precos) {
    if (!t.symbol.endsWith('USDT') || !(Number(t.quoteVolume) > 0) || t.closeTime < agora() - 864e5) continue; // os que já saíram de lá continuam na lista, com o preço parado
    const { moeda, e } = limparBase(t.symbol.slice(0, -4));
    juntar(moeda, 'vista', { s: t.symbol, e }, Number(t.lastPrice) / e, Number(t.lastPrice) / Number(t.openPrice) - 1, Number(t.quoteVolume));
  }
}
async function listaHyperliquid() {
  const [{ universe }, ctx] = await hl({ type: 'metaAndAssetCtxs' });
  universe.forEach((u, i) => {
    if (u.isDelisted) return;
    const k = /^k[A-Z0-9]{2,}$/.test(u.name);
    const e = k ? 1000 : 1, px = Number(ctx[i].markPx) / e, antes = Number(ctx[i].prevDayPx) / e;
    juntar(k ? u.name.slice(1) : u.name, 'hyperliquid', { s: u.name, e }, px, antes ? px / antes - 1 : 0, Number(ctx[i].dayNtlVlm));
  });
}

export async function atualizarLista() {
  const erros = [];
  const tentar = (f) => f().then(() => { haLista = true; }, (e) => { erros.push(e); return e; });
  const r = await Promise.all([futurosBloqueados ? null : tentar(listaFuturos), tentar(listaHyperliquid)]);
  if (futurosBloqueados || (r[0] instanceof Error)) {
    if (r[0]?.status === 451 || r[0]?.status === 403) futurosBloqueados = true;
    await tentar(listaVista);
  }
  if (!haLista) throw erros[0] || new Error('Sem lista de moedas');
  if (!erros.length || futurosBloqueados) lembrada = null; // agora já se sabe: a moeda pode ter saído dessa bolsa
  // Responderam todas, e uma bolsa já não trouxe esta moeda: deixou de a ter, e o preço de lá ficava parado. Se outra a trouxe, o preço já é o dela (ver juntar) e a moeda fica
  if (!erros.length) for (const [k, m] of moedas) for (const f of ['futuros', 'hyperliquid']) if (Date.now() - m[f]?.t > VELHA) { delete m[f]; if (m.de === f) moedas.delete(k); }
  mudouLista.emitir();
}

// Moeda que só existe na Binance à vista: a lista completa é pesada, por isso só se pergunta por essa
export async function garantirMoeda(moeda) {
  if (dadosDe(moeda)) return dadosDe(moeda);
  try {
    const t = await pedir(`${SPOT}/api/v3/ticker/24hr?symbol=${encodeURIComponent(moeda)}USDT`);
    if (!(Number(t.quoteVolume) > 0) || t.closeTime < agora() - 864e5) moedas.set(moeda, { moeda, semGrafico: true }); // já saiu de lá, e o preço está parado (ver listaVista)
    else juntar(moeda, 'vista', { s: t.symbol, e: 1 }, Number(t.lastPrice), Number(t.priceChangePercent) / 100, Number(t.quoteVolume));
  } catch (e) { if (e.status) moedas.set(moeda, { moeda, semGrafico: true }); } // sem resposta nenhuma, volta-se a perguntar da próxima vez
  return moedas.get(moeda);
}

export function fonteDe(moeda) {
  const m = dadosDe(moeda);
  if (!m) return null;
  for (const f of ['futuros', 'vista', 'hyperliquid']) if (m[f]) return { fonte: f, ...m[f] };
  return null;
}

// O funding que já se pagou na Binance ou, se ela não tiver a moeda ou não responder, na Gate: [{ t, taxa }], do mais antigo para o mais recente
export async function fundingDeFora(moeda, de, ate) {
  await garantirMoeda(moeda);
  const f = dadosDe(moeda)?.futuros;
  if (f && !futurosBloqueados) try { return (await pedir(`${FAPI}/fapi/v1/fundingRate?symbol=${f.s}&startTime=${Math.floor(de)}&endTime=${Math.ceil(ate)}&limit=1000`)).map((x) => ({ t: x.fundingTime, taxa: Number(x.fundingRate) })); } catch { /* vai-se à Gate */ }
  const j = await pedir(`https://api.gateio.ws/api/v4/futures/usdt/funding_rate?contract=${encodeURIComponent(moeda)}_USDT&from=${Math.floor(de / 1000)}&to=${Math.ceil(ate / 1000)}&limit=1000`);
  return j.map((x) => ({ t: x.t * 1000, taxa: Number(x.r) })).sort((a, b) => a.t - b.t);
}

// ---------- Velas ----------
const deBinance = (k, e) => ({ t: k[0] / 1000, o: k[1] / e, h: k[2] / e, l: k[3] / e, c: k[4] / e, v: k[5] * e, vc: k[9] * e });
const daHl = (k, e) => ({ t: k.t / 1000, o: k.o / e, h: k.h / e, l: k.l / e, c: k.c / e, v: k.v * e, vc: null });

// Velas da mais antiga para a mais nova. desde e ate em segundos; sem eles, vêm as mais recentes.
export async function velas(moeda, tf, { limite = 1000, desde, ate } = {}) {
  const f = fonteDe(moeda);
  if (!f) throw new Error(`Não há gráfico para ${moeda}`);
  if (f.fonte === 'hyperliquid') {
    const s = tempo(tf).s, fim = ate ?? Math.floor(agora() / 1000);
    const r = await hl({ type: 'candleSnapshot', req: { coin: f.s, interval: tf, startTime: (desde ?? fim - s * limite) * 1000, endTime: fim * 1000 } });
    return r.map((k) => daHl(k, f.e));
  }
  const futuros = f.fonte === 'futuros';
  const max = futuros ? 1500 : 1000;
  let q = `symbol=${f.s}&interval=${tf}&limit=${Math.min(limite, max)}`;
  if (desde) q += `&startTime=${desde * 1000}`;
  if (ate) q += `&endTime=${ate * 1000}`;
  const r = await pedir(`${futuros ? FAPI + '/fapi/v1' : SPOT + '/api/v3'}/klines?${q}`);
  return r.map((k) => deBinance(k, f.e));
}

// Velas entre dois instantes no tempo mais fino que não passe de 'max' velas. É do que o perfil de volume precisa: quanto mais finas
// forem, mais certo é o preço a que cada volume aconteceu.
// min: segundos da vela mais pequena que serve. A Hyperliquid só guarda as últimas 5000 de cada tamanho: lá, contam-se até agora.
export async function velasFinas(moeda, desde, { ate = Math.floor(agora() / 1000), max = 4500, min = 0 } = {}) {
  const f = fonteDe(moeda), hl = f?.fonte === 'hyperliquid', quantas = (s) => ((hl ? agora() / 1000 : ate) - desde) / s;
  const { id, s } = TEMPOS.find((x) => x.s >= min && quantas(x.s) < (hl ? 4900 : max)) || TEMPOS.at(-1);
  const lote = f?.fonte === 'futuros' ? 1500 : f?.fonte === 'vista' ? 1000 : 4900, partes = [];
  for (let a = Math.floor(desde / s) * s; a <= ate; a += lote * s) partes.push(velas(moeda, id, { desde: a, ate: Math.min(ate, a + lote * s - 1), limite: lote }));
  return { tf: id, velas: (await Promise.all(partes)).flat() };
}

// ---------- Em direto ----------
// Segue a vela em formação. cb(vela, fechou). Devolve a função que para. Se a ligação cair, volta a ligar sozinha; se
// não houver maneira de ligar, pergunta de 5 em 5 segundos.
export function seguirVelas(moeda, tf, cb, estado = () => {}) {
  const f = fonteDe(moeda);
  if (!f) return () => {};
  let ws, parado = false, falhas = 0, vigia, sondagem;
  let ultimo = Date.now();

  const endereco = f.fonte === 'futuros' ? `wss://fstream.binance.com/market/ws/${f.s.toLowerCase()}@kline_${tf}`
    : f.fonte === 'vista' ? `wss://data-stream.binance.vision/ws/${f.s.toLowerCase()}@kline_${tf}` : 'wss://api.hyperliquid.xyz/ws';

  const perguntar = async () => {
    try {
      const v = await velas(moeda, tf, { limite: 2 });
      if (parado) return;
      if (v.length > 1) cb(v[0], true);
      if (v.length) cb(v.at(-1), false);
      ultimo = Date.now();
      estado('ligado');
    } catch { estado('parado'); }
  };

  function ligar() {
    if (parado) return;
    let abriu = false;
    try { ws = new WebSocket(endereco); } catch { return falhou(); }
    ws.onopen = () => {
      abriu = true;
      if (f.fonte === 'hyperliquid') ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'candle', coin: f.s, interval: tf } }));
    };
    ws.onmessage = (m) => {
      if (parado) return;
      const j = JSON.parse(m.data);
      ultimo = Date.now(); falhas = 0;
      if (sondagem) { clearInterval(sondagem); sondagem = null; }
      if (f.fonte === 'hyperliquid') {
        if (j.channel !== 'candle' || j.data.s !== f.s) return;
        estado('ligado');
        return cb(daHl(j.data, f.e), false);
      }
      if (j.e !== 'kline') return;
      const k = j.k;
      estado('ligado');
      cb({ t: k.t / 1000, o: k.o / f.e, h: k.h / f.e, l: k.l / f.e, c: k.c / f.e, v: k.v * f.e, vc: k.V * f.e }, k.x);
    };
    ws.onclose = () => falhou(abriu);
    ws.onerror = () => { try { ws.close(); } catch { /* já estava fechada */ } };
  }
  async function falhou() {
    if (parado) return;
    falhas++;
    estado('a ligar');
    if (falhas >= 3 && !sondagem) sondagem = setInterval(perguntar, 5000);
    await dormir(Math.min(15000, 800 * 2 ** Math.min(falhas, 5)));
    ligar();
  }
  ligar();

  // Uma ligação pode morrer sem avisar (telemóvel que adormeceu). Moedas paradas também não mandam nada durante um
  // bocado, por isso antes de desconfiar da ligação pergunta-se pela vela.
  vigia = setInterval(() => {
    if (document.hidden || Date.now() - ultimo < 20000) return;
    perguntar();
    if (Date.now() - ultimo > 90000 && ws?.readyState === 1) ws.close();
  }, 10000);

  return () => {
    parado = true;
    clearInterval(vigia); clearInterval(sondagem);
    try { ws?.close(); } catch { /* nada a fazer */ }
  };
}
