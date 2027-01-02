// As corretoras onde a app sabe negociar: comissões, limites, e os livros de ordens públicos de cada uma.
// O livro de ordens é a lista de quem quer comprar e vender, com preço e quantidade. É com ele que se calcula quanto
// custa mesmo uma ordem.
import { pedir, emissor, dormir } from './util.js';

// taxas: maker = ordem limite que fica à espera; taker = ordem a mercado. Valores do escalão de entrada, em fração.
// real: o servidor já sabe negociar lá com dinheiro verdadeiro. As outras só servem, por agora, na conta simulada.
export const CORRETORAS = {
  kraken: { nome: 'Kraken', ue: true, real: true, taxas: { maker: 0.0002, taker: 0.0005 }, regulador: 'CySEC, Chipre' },
  bitstamp: { nome: 'Bitstamp', ue: true, real: true, taxas: { maker: -0.00005, taker: 0.00015 }, regulador: 'ATVP, Eslovénia' },
  hyperliquid: { nome: 'Hyperliquid', ue: false, real: true, taxas: { maker: 0.00015, taker: 0.00045 } },
  lighter: { nome: 'Lighter', ue: false, taxas: { maker: 0, taker: 0 } },
  okx: { nome: 'OKX Europa', ue: true, taxas: { maker: 0.0002, taker: 0.0005 }, regulador: 'MFSA, Malta' },
  aster: { nome: 'Aster', ue: false, taxas: { maker: 0, taker: 0.0004 } }, // é a que tem mais moedas; 17 delas pagam 0,1 % (ver taxasDe)
};
export const IDS = Object.keys(CORRETORAS);
export const nomeCorretora = (id) => CORRETORAS[id]?.nome || id;

let mercados = { corretoras: {} };
export let mercadosDe = '';
export async function carregarMercados() {
  mercados = await (await fetch('./dados/mercados.json')).json();
  mercadosDe = mercados.feito;
}
export const usarMercados = (m) => { mercados = m; }; // para os testes
export const mercadoEm = (id, moeda) => mercados.corretoras[id]?.[moeda] || null;
// As comissões de uma moeda numa corretora: há mercados que pagam mais do que o normal (tk, em mercados.json)
export function taxasDe(id, moeda) { const t = CORRETORAS[id]?.taxas || SEM_TAXA, tk = mercadoEm(id, moeda)?.tk; return tk ? { ...t, taker: tk } : t; }
const SEM_TAXA = { maker: 0.0002, taker: 0.0005 }; // uma corretora que esta versão da app ainda não conhece (a posição veio de um dispositivo mais atualizado)
export const moedasEm = (id) => Object.keys(mercados.corretoras[id] || {}).length;
export const corretorasDe = (moeda) => IDS.filter((id) => mercadoEm(id, moeda));
export const moedasNegociaveis = () => new Set(IDS.flatMap((id) => Object.keys(mercados.corretoras[id] || {})));

// ---------- Livros e preço mark ----------
// Um livro é { compras: [[preço, quantidade]…], vendas: […] }, do melhor preço para o pior, tudo por 1 moeda.
const n = Number;
const porUnidade = (niveis, e) => niveis.map(([p, q]) => [p / e, q * e]);

// A Bitstamp guarda cada resposta durante um segundo e, quando a repete, esquece-se da autorização de que o browser
// precisa para a ler. Um número diferente em cada pedido obriga-a a responder de novo.
const bitstamp = (rota, mais = '') => pedir(`https://www.bitstamp.net/api/v2/${rota}/?_=${Date.now()}${Math.floor(Math.random() * 1e4)}${mais}`);

const ASTER = 'https://fapi.asterdex.com/fapi/v3'; // a v1 saiu da documentação dela a 2 de novembro de 2026. As respostas são iguais

const LIVRO = {
  async bitstamp(m) {
    const j = await bitstamp(`order_book/${m.s}`);
    return { compras: j.bids.map((x) => [n(x[0]), n(x[1])]), vendas: j.asks.map((x) => [n(x[0]), n(x[1])]) };
  },
  async hyperliquid(m) {
    const corpo = (extra) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'l2Book', coin: m.s, ...extra }) });
    const ler = (j) => j.levels.map((lado) => lado.map((x) => [n(x.px), n(x.sz)]));
    // Só vêm 20 níveis de cada lado. Junta-se uma versão mais larga (preços arredondados a 4 algarismos) para as ordens
    // maiores: os níveis largos só contam para lá do fim dos exatos.
    const [fino, largo] = (await Promise.all([pedir('https://api.hyperliquid.xyz/info', corpo()), pedir('https://api.hyperliquid.xyz/info', corpo({ nSigFigs: 4 }))])).map(ler);
    const juntar = (a, b, pior) => (a.length ? [...a, ...b.filter((x) => pior(x[0], a.at(-1)[0]))] : b);
    return { compras: juntar(fino[0], largo[0], (x, y) => x < y), vendas: juntar(fino[1], largo[1], (x, y) => x > y) };
  },
  async lighter(m) {
    const j = await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/orderBookOrders?market_id=${m.id}&limit=100`);
    const ler = (v) => v.map((x) => [n(x.price), n(x.remaining_base_amount)]);
    return { compras: ler(j.bids), vendas: ler(j.asks) };
  },
  async okx(m) {
    const { data } = await pedir(`https://www.okx.com/api/v5/market/books?instId=${m.s}&sz=400`);
    const ler = (v) => v.map((x) => [n(x[0]), n(x[1]) * (m.ct || 1)]);
    return { compras: ler(data[0].bids), vendas: ler(data[0].asks) };
  },
  async aster(m) {
    const j = await pedir(`${ASTER}/depth?symbol=${m.s}&limit=100`), ler = (v) => v.map((x) => [n(x[0]), n(x[1])]);
    return { compras: ler(j.bids), vendas: ler(j.asks) };
  },
};

// Preço mark: o preço de referência que a corretora usa para as liquidações. É por ele que os stops devem disparar,
// porque o do último negócio às vezes dá saltos que não existem em mais lado nenhum.
// Uma moeda que falhe não pode deixar as outras da mesma corretora sem preço: fica só ela de fora. Se falharem todas, falha o pedido.
async function cada(ms, ler) {
  const r = await Promise.allSettled(ms.map(async ([moeda, m]) => [moeda, await ler(m, moeda)])), bons = r.filter((x) => x.status === 'fulfilled');
  if (!bons.length && r.length) throw r[0].reason;
  return Object.fromEntries(bons.map((x) => x.value));
}
const MARCA = {
  bitstamp: (ms) => cada(ms, async (m) => n((await bitstamp(`ticker/${m.s}`)).mark_price)),
  async hyperliquid(ms) {
    const [{ universe }, ctx] = await pedir('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}' });
    const px = Object.fromEntries(universe.map((u, i) => [u.name, n(ctx[i].markPx)]));
    return Object.fromEntries(ms.map(([moeda, m]) => [moeda, px[m.s]]));
  },
  lighter: (ms) => cada(ms, async (m) => {
    const d = (await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails?market_id=${m.id}`)).order_book_details[0];
    return n(d.mark_price || d.last_trade_price);
  }),
  okx: (ms) => cada(ms, async (m) => n((await pedir(`https://www.okx.com/api/v5/public/mark-price?instType=FUTURES&instId=${m.s}`)).data[0].markPx)),
  aster: (ms) => cada(ms, async (m, moeda) => { const j = await pedir(`${ASTER}/premiumIndex?symbol=${m.s}`); verFunding('aster', moeda, n(j.lastFundingRate), j.nextFundingTime); return n(j.markPrice); }),
};

// As velas da própria corretora, para se ver o que aconteceu a uma posição enquanto não se esteve a olhar para o preço: o de outra bolsa
// pode ter tocado num sítio a que o desta não chegou. A Kraken não as dá a páginas web. lote: quantas vêm em cada pedido; guarda: quantas é que
// ela tem de cada tamanho, a contar de agora (na Hyperliquid, as de um minuto só chegam a três dias e meio).
const TF = { 60: '1m', 300: '5m', 900: '15m', 3600: '1h', 14400: '4h' };
const VELAS = {
  bitstamp: { lote: 1000, ler: async (m, s, a, b) => (await bitstamp(`ohlc/${m.s}`, `&step=${s}&limit=1000&start=${a}&end=${b}`)).data.ohlc.map((k) => [n(k.timestamp), k.open, k.high, k.low, k.close]) },
  hyperliquid: { lote: 5000, guarda: 5000, ler: async (m, s, a, b) => (await pedir('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin: m.s, interval: TF[s], startTime: a * 1000, endTime: b * 1000 } }) })).map((k) => [k.t / 1000, k.o, k.h, k.l, k.c]) },
  aster: { lote: 1500, ler: async (m, s, a, b) => (await pedir(`${ASTER}/markPriceKlines?symbol=${m.s}&interval=${TF[s]}&limit=1500&startTime=${a * 1000}&endTime=${b * 1000}`)).map((k) => [k[0] / 1000, k[1], k[2], k[3], k[4]]) },
  okx: { lote: 100, ler: async (m, s, a, b) => (await pedir(`https://www.okx.com/api/v5/market/history-mark-price-candles?instId=${m.s}&bar=${TF[s].replace('h', 'H')}&limit=100&before=${a * 1000 - 1}&after=${b * 1000 + 1}`)).data.map((k) => [k[0] / 1000, k[1], k[2], k[3], k[4]]) },
  lighter: { lote: 500, ler: async (m, s, a, b) => (await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/candles?market_id=${m.id}&resolution=${TF[s]}&start_timestamp=${a * 1000}&end_timestamp=${b * 1000}&count_back=500`)).c.map((k) => [k.t / 1000, k.o, k.h, k.l, k.c]) },
};
// Quantas velas a corretora dá de cada vez, ou 0 se não as der. velasDe devolve-as entre dois instantes (em segundos), por 1 moeda.
export const loteDeVelas = (id, moeda) => (mercadoEm(id, moeda) && VELAS[id]?.lote) || 0;
export const guardaDeVelas = (id) => VELAS[id]?.guarda || Infinity;
export async function velasDe(id, moeda, s, desde, ate) {
  const m = mercadoEm(id, moeda), { lote, ler } = VELAS[id], e = m.e || 1, pedidos = [];
  for (let a = Math.floor(desde / s) * s; a <= ate; a += lote * s) pedidos.push(ler(m, s, a, Math.floor(Math.min(ate, a + lote * s - 1))));
  const v = new Map((await Promise.all(pedidos)).flat().map(([t, o, h, l, c]) => [t, { t, o: n(o) / e, h: n(h) / e, l: n(l) / e, c: n(c) / e }]));
  return [...v.values()].filter((x) => x.t >= Math.floor(desde / s) * s && x.t <= ate).sort((x, y) => x.t - y.t);
}

// O funding: de tempos a tempos, quem está do lado com mais gente paga uma taxa a quem está do outro. Estas são as que cada corretora já cobrou,
// [instante em ms, taxa], positivas quando são os longs a pagar. max: quantas vêm em cada pedido; cada: de quantas em quantas horas são (na OKX
// depende da moeda: de oito em oito até de hora a hora).
const HORA = 3600000;
const COBRADO = {
  bitstamp: { cada: 8, max: 100, ler: async (m, a, b) => (await bitstamp(`funding_rate_history/${m.s}`, `&limit=100&since_timestamp=${Math.floor(a / 1000)}&until_timestamp=${Math.ceil(b / 1000)}`)).funding_rate_history.map((x) => [n(x.timestamp) * 1000, n(x.funding_rate)]) },
  hyperliquid: { cada: 1, max: 500, ler: async (m, a, b) => ((await pedir('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'fundingHistory', coin: m.s, startTime: a, endTime: b }) })) || []).map((x) => [x.time, n(x.fundingRate)]) },
  okx: { cada: 8, max: Infinity, async ler(m, a, b) {
    // Cem de cada vez, das mais novas para as mais velhas, e uma página a seguir à outra: todas ao mesmo tempo, ao fim de muitos dias fora, ela recusava-as
    const v = [];
    for (let ate = b + 1, d = null; !d || d.length === 100; ate = n(d.at(-1)?.fundingTime)) {
      if (d) await dormir(250);
      d = (await pedir(`https://www.okx.com/api/v5/public/funding-rate-history?instId=${m.s}&limit=100&before=${a - 1}&after=${ate}`)).data; v.push(...d);
    }
    return v.map((x) => [n(x.fundingTime), n(x.realizedRate || x.fundingRate)]);
  } },
  lighter: { cada: 1, max: 500, ler: async (m, a, b) => (await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/fundings?market_id=${m.id}&resolution=1h&start_timestamp=${a}&end_timestamp=${b}&count_back=500`)).fundings.map((x) => [x.timestamp * 1000, (x.direction === 'short' ? -1 : 1) * n(x.rate) / 100]) },
};
// Na Aster depende da moeda (oito, quatro, duas ou uma) e às vezes muda: vê-se pelas horas dos pagamentos que se viram passar depois de 'de'
export const horasDoFunding = (id, vistas = new Map(), de = 0) => COBRADO[id]?.cada || (id !== 'aster' ? 1 : Math.min(8, ...[...vistas.keys()].filter((t) => t > de).map((t) => [8, 4, 2].find((h) => (t / HORA) % h === 0) || 1)));
// As desta corretora entre dois instantes, ou null se ela não as der a páginas web (a Kraken e a Aster): dessas, só se sabem as que se viram passar
export async function fundingCobrado(id, moeda, de, ate) {
  const m = mercadoEm(id, moeda), c = COBRADO[id];
  if (!m || !c) return null;
  const pedidos = [], passo = c.max * c.cada * HORA;
  for (let a = de; a < ate; a += passo) pedidos.push(c.ler(m, a, Math.min(ate, a + passo)));
  const v = new Map((await Promise.all(pedidos)).flat().filter(([t, x]) => Number.isFinite(x) && t > de && t <= ate + 60000).map(([t, x]) => [Math.round(t / 60000) * 60000, x])); // umas trazem uns milésimos a mais na hora
  return [...v].map(([t, taxa]) => ({ t, taxa })).sort((a, b) => a.t - b.t);
}
// O que se vai vendo passar na Kraken e na Aster: 'kraken|SOL' -> Map(instante em que se paga -> a última taxa que se viu para ele)
const passou = new Map();
export const fundingVisto = (id, moeda) => passou.get(`${id}|${moeda}`) || new Map();
export function verFunding(id, moeda, taxa, quando) {
  if (!Number.isFinite(taxa) || !(quando > 0)) return;
  const k = `${id}|${moeda}`, v = passou.get(k) || new Map();
  v.set(Math.round(quando / 60000) * 60000, taxa); passou.set(k, v);
}

// A Kraken não responde a pedidos normais vindos de uma página web, só a uma ligação em direto. Tem duas: a nova, e a antiga, que fecha a 1 de
// março de 2027 e fica de reserva até lá. Se uma falhar duas vezes seguidas, experimenta-se a outra.
//
// Uma ligação pode morrer sem avisar (o telemóvel adormeceu, mudou de rede): fica aberta e não chega mais nada. Elas dão sinal de vida de
// tempos a tempos: sem nada durante 'calada' ms, o que se sabe já não serve; durante 'morta' ms, deita-se fora e liga-se outra vez.
// sinal: o que se manda quando há silêncio, para ela responder se ainda lá estiver.
// A Kraken recusa mais de uns trinta pedidos seguidos ("Rate limit exceeded", sem dizer de que moeda, visto a 2/1/2027), e essas moedas ficavam sem preço: pedem-se todas num só.
const REPETE = 15000; // ligada, e há este tempo sem o preço de uma moeda: pede-se outra vez. As duas corretoras mandam o de cada uma de segundo a segundo
const FUNDO = 500; // quantos preços de cada lado se pedem à nova. Ela só diz o que muda nesses: os que ficam de fora têm de se deitar fora
const DA_KRAKEN = [{
  url: 'wss://uws.kraken.com/v2/public', calada: 8000, morta: 14000,
  pedidos: (liga, canal, ss) => [{ method: liga ? 'subscribe' : 'unsubscribe', params: { channel: canal, asset_class: 'derivatives', symbol: ss, ...(canal === 'book' ? { depth: FUNDO } : {}) } }],
  ler(j, k) {
    if (Array.isArray(j.data)) for (const d of j.data) {
      if (j.channel === 'ticker') k.preco(d.symbol, d.mark, d.relative_funding_rate, Date.parse(d.next_funding_rate_time));
      if (j.channel === 'book') { const [c, v] = [d.bids, d.asks].map((x) => (x || []).map((y) => [y.price, y.qty])); if (j.type === 'snapshot') k.livroNovo(d.symbol, c, v); else k.mudarLivro(d.symbol, c, v, FUNDO); }
    }
  },
}, {
  url: 'wss://futures.kraken.com/ws/v1', calada: 14000, morta: 25000, ola: '{"event":"subscribe","feed":"heartbeat"}',
  pedidos: (liga, canal, ss) => [{ event: liga ? 'subscribe' : 'unsubscribe', feed: canal, product_ids: ss }],
  ler(j, k) {
    if (j.feed === 'ticker') k.preco(j.product_id, j.markPrice, j.relative_funding_rate, j.next_funding_rate_time);
    if (j.feed === 'book_snapshot') k.livroNovo(j.product_id, j.bids.map((x) => [x.price, x.qty]), j.asks.map((x) => [x.price, x.qty]));
    if (j.feed === 'book' && j.price !== undefined) { const x = [[j.price, j.qty]]; k.mudarLivro(j.product_id, j.side === 'buy' ? x : [], j.side === 'buy' ? [] : x); }
  },
}];
// A Hyperliquid responde a pedidos normais, mas o preço mark só vem com o de todas as moedas: 73 kB de cada vez, de quatro em quatro segundos, eram 65 MB por hora e um quarto dos pedidos
// que ela deixa fazer. Em direto vem o da moeda, uma vez por segundo, mesmo que não mude.
const DA_HYPERLIQUID = [{
  url: 'wss://api.hyperliquid.xyz/ws', calada: 8000, morta: 25000, sinal: '{"method":"ping"}',
  pedidos: (liga, _, ss) => ss.map((s) => ({ method: liga ? 'subscribe' : 'unsubscribe', subscription: { type: 'activeAssetCtx', coin: s } })),
  ler(j, k) { if (j.channel === 'activeAssetCtx') k.preco(j.data.coin, n(j.data.ctx?.markPx)); },
}];
// Um lado do livro está sempre por ordem, do melhor preço para o pior. s: 1 nas vendas, -1 nas compras. Uma quantidade zero tira o preço.
function porNivel(v, preco, qtd, s) {
  let a = 0, b = v.length;
  while (a < b) { const m = (a + b) >> 1; if (s * (v[m][0] - preco) < 0) a = m + 1; else b = m; }
  const ha = v[a]?.[0] === preco;
  if (!(qtd > 0)) { if (ha) v.splice(a, 1); } else if (ha) v[a] = [preco, qtd]; else v.splice(a, 0, [preco, qtd]);
}
const emDireto = (ligacoes) => ({
  ws: null, qual: 0, livros: new Map(), marcas: new Map(), funding: new Map(), querem: new Map(), pedidas: new Map(), mudou: emissor(), falhas: 0, ouvida: 0, vigia: null, espera: null,
  viva() { return this.ws?.readyState === 1 && Date.now() - this.ouvida < ligacoes[this.qual].calada; },
  // O preço desta moeda é mesmo de agora? A ligação pode estar viva e calada só quanto a ela
  fresco(s) { return Date.now() - (this.marcas.get(s)?.t || 0) < ligacoes[this.qual].calada; },
  pedirCanal(canal, s) {
    const k = `${canal}|${s}`;
    this.querem.set(k, (this.querem.get(k) || 0) + 1);
    if (this.querem.get(k) === 1) this.enviar(true, canal, [s]);
    let largado = false;
    return () => {
      if (largado) return;
      largado = true;
      const q = this.querem.get(k) - 1;
      if (q > 0) return this.querem.set(k, q);
      this.querem.delete(k); this.enviar(false, canal, [s]);
      if (canal === 'book') this.livros.delete(s); else this.marcas.delete(s);
      if (!this.querem.size) this.largarLigacao();
    };
  },
  enviar(liga, canal, ss) {
    if (this.ws?.readyState === 1) for (const x of ligacoes[this.qual].pedidos(liga, canal, ss)) this.ws.send(JSON.stringify(x));
    else if (!this.ws && liga) this.ligar();
    if (liga) for (const s of ss) this.pedidas.set(`${canal}|${s}`, Date.now());
  },
  // O que se segue de um canal, ou só as moedas que passam no teste
  queridas(canal, serve = () => true) { return [...this.querem.keys()].filter((k) => k.startsWith(`${canal}|`)).map((k) => k.slice(canal.length + 1)).filter(serve); },
  // A ligação está viva, mas não traz o preço de uma das moedas
  repetir() {
    const ss = this.queridas('ticker', (s) => Date.now() - Math.max(this.marcas.get(s)?.t || 0, this.pedidas.get(`ticker|${s}`) || 0) > REPETE);
    if (ss.length) { this.enviar(false, 'ticker', ss); this.enviar(true, 'ticker', ss); }
  },
  largarLigacao() {
    clearTimeout(this.espera); clearInterval(this.vigia); this.vigia = null;
    const w = this.ws; this.ws = null; this.livros.clear(); this.marcas.clear();
    if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(); } catch { /* já fechou */ } }
  },
  ligar() {
    this.largarLigacao();
    const l = ligacoes[this.qual], ws = (this.ws = new WebSocket(l.url));
    this.ouvida = Date.now();
    this.vigia = setInterval(() => { const ha = Date.now() - this.ouvida; if (ha > l.morta) return this.caiu(); if (ws.readyState !== 1) return; if (l.sinal && ha > 5000) ws.send(l.sinal); this.repetir(); }, 3000);
    ws.onopen = () => {
      if (l.ola) ws.send(l.ola);
      for (const canal of ['ticker', 'book']) { const ss = this.queridas(canal); if (ss.length) this.enviar(true, canal, ss); }
    };
    ws.onmessage = (m) => { this.ouvida = Date.now(); let j; try { j = JSON.parse(m.data); } catch { return; } l.ler(j, this); };
    ws.onclose = () => { if (this.ws === ws) this.caiu(); };
    ws.onerror = () => { try { ws.close(); } catch { /* já fechou */ } };
  },
  caiu() {
    this.largarLigacao(); this.falhas++;
    if (this.falhas % 2 === 0) this.qual = (this.qual + 1) % ligacoes.length;
    if (this.querem.size) this.espera = setTimeout(() => { if (!this.ws && this.querem.size) this.ligar(); }, Math.min(15000, 700 * 2 ** this.falhas));
  },
  // A app voltou a estar à vista, ou a rede voltou: não se espera pelo relógio
  acordar() { if (this.querem.size && (!this.ws || Date.now() - this.ouvida > ligacoes[this.qual].calada)) { this.falhas = 0; this.ligar(); } },
  // Um preço ou um livro que já vinham a caminho quando se largou a moeda não se guardam: da próxima vez que ela se seguisse, pareciam os de agora
  preco(s, px, taxa, quando) {
    if (!(px > 0) || !this.querem.has(`ticker|${s}`)) return;
    this.falhas = 0;
    this.marcas.set(s, { px, t: Date.now() }); this.funding.set(s, [taxa, quando]);
    this.mudou.emitir(s);
  },
  livroNovo(s, compras, vendas) { if (!this.querem.has(`book|${s}`)) return; this.falhas = 0; this.livros.set(s, { compras: compras.sort((a, b) => b[0] - a[0]), vendas: vendas.sort((a, b) => a[0] - b[0]) }); },
  mudarLivro(s, compras, vendas, fundo = Infinity) {
    const l = this.livros.get(s);
    if (!l) return;
    for (const [p, q] of compras) porNivel(l.compras, p, q, -1);
    for (const [p, q] of vendas) porNivel(l.vendas, p, q, 1);
    for (const v of [l.compras, l.vendas]) if (v.length > fundo) v.length = fundo;
  },
  // O livro só serve enquanto a ligação estiver viva: parado, era o de há minutos, e uma ordem executava-se a um preço que já não existe
  livro(s) {
    const l = this.viva() && this.livros.get(s);
    if (!l || !l.compras.length || !l.vendas.length) return null;
    // Compras acima das vendas: perdeu-se alguma mensagem pelo caminho. Pede-se um novo.
    if (l.compras[0][0] >= l.vendas[0][0]) { this.livros.delete(s); this.enviar(false, 'book', [s]); this.enviar(true, 'book', [s]); return null; }
    return l;
  },
});
const kraken = emDireto(DA_KRAKEN), hyperliquid = emDireto(DA_HYPERLIQUID);
export const acordarCorretoras = () => { kraken.acordar(); hyperliquid.acordar(); };

function arrumar(livro, m) {
  const e = m.e || 1;
  const compras = livro.compras.filter((x) => x[1] > 0), vendas = livro.vendas.filter((x) => x[1] > 0);
  compras.sort((a, b) => b[0] - a[0]); vendas.sort((a, b) => a[0] - b[0]);
  return { compras: porUnidade(compras, e), vendas: porUnidade(vendas, e), t: Date.now() };
}

// Para uma ordem que está quase a ser dada. O livro da Kraken vem em direto: segue-se enquanto a janela da ordem está aberta (devolve quem o larga). Às
// outras pergunta-se quando o dedo toca no botão: ao levantar-se, a resposta já vem a caminho. Passado um segundo já não serve, e pergunta-se outra vez.
export function prepararLivro(idc, moeda) { const m = idc === 'kraken' && mercadoEm(idc, moeda); return m ? kraken.pedirCanal('book', m.s) : () => {}; }
const adiantados = new Map();
export function adiantarLivro(idc, moeda) {
  if (idc === 'kraken' || !mercadoEm(idc, moeda)) return;
  const livro = livroAgora(idc, moeda); livro.catch(() => { /* diz-se a quem o vier buscar */ });
  adiantados.set(`${idc}|${moeda}`, { t: performance.now(), livro });
}

// Livro de uma moeda numa corretora, neste instante
export async function livroAgora(idc, moeda) {
  const m = mercadoEm(idc, moeda), k = `${idc}|${moeda}`, x = adiantados.get(k);
  if (!m) throw new Error(`${moeda} não existe na ${nomeCorretora(idc)}`);
  adiantados.delete(k);
  if (x && performance.now() - x.t < 1000) return x.livro;
  if (idc !== 'kraken') {
    // Uma falha passageira não pode impedir de fechar uma posição: tenta três vezes
    for (let i = 0; ; i++) {
      try { return arrumar(await LIVRO[idc](m), m); } catch (e) {
        console.warn('livro', idc, e.message);
        if (i === 2) throw new Error(`A ${nomeCorretora(idc)} não respondeu. Tenta outra vez daqui a uns segundos.`);
        await dormir(600 * (i + 1));
      }
    }
  }
  const largar = kraken.pedirCanal('book', m.s);
  kraken.acordar();
  try {
    for (let i = 0; i < 120; i++) {
      const l = kraken.livro(m.s);
      if (l) return arrumar(l, m);
      await dormir(i < 50 ? 20 : 100);
    }
    throw new Error('A Kraken não respondeu. Tenta outra vez daqui a uns segundos.');
  } finally { setTimeout(largar, 1500); }
}

// Segue o livro enquanto o bilhete de ordem está aberto. cb(livro ou null, erro)
export function seguirLivro(idc, moeda, cb) {
  const m = mercadoEm(idc, moeda);
  if (!m) return () => {};
  let parado = false, relogio;
  if (idc === 'kraken') {
    const largar = kraken.pedirCanal('book', m.s), inicio = Date.now();
    let teve = false;
    const volta = () => {
      const l = !document.hidden && kraken.livro(m.s), ha = Date.now() - inicio;
      if (l) { teve = true; cb(arrumar(l, m)); } else if (!document.hidden && ha > 8000) cb(null, new Error('sem resposta'));
      if (!parado) relogio = setTimeout(volta, teve || ha > 3000 ? 700 : 40); // o primeiro mostra-se mal chega
    };
    relogio = setTimeout(volta, 0);
    return () => { parado = true; clearTimeout(relogio); largar(); };
  }
  // A Lighter só deixa fazer 60 pedidos por minuto
  const intervalo = idc === 'lighter' ? 4000 : 2500;
  const volta = async () => {
    if (parado) return;
    if (!document.hidden) {
      try { const l = arrumar(await LIVRO[idc](m), m); if (!parado) cb(l); } catch (e) { if (!parado) cb(null, e); }
    }
    if (!parado) relogio = setTimeout(volta, intervalo);
  };
  volta();
  return () => { parado = true; clearTimeout(relogio); };
}

// Segue o preço mark das moedas com posição aberta. pares: [[corretora, moeda]…]; cb(corretora, moeda, preço)
export function seguirMarcas(pares, cb) {
  let parado = false;
  const largar = [], relogios = [];
  const porCorretora = Map.groupBy ? Map.groupBy(pares, (x) => x[0]) : pares.reduce((a, x) => a.set(x[0], [...(a.get(x[0]) || []), x]), new Map());
  for (const [idc, lista] of porCorretora) {
    const ms = [...new Set(lista.map((x) => x[1]))].map((moeda) => [moeda, mercadoEm(idc, moeda)]).filter((x) => x[1]);
    if (!ms.length) continue;
    const direto = { kraken, hyperliquid }[idc];
    if (direto) {
      const porS = new Map(ms.map(([moeda, m]) => [m.s, [moeda, m]]));
      for (const [, m] of ms) largar.push(direto.pedirCanal('ticker', m.s));
      const dizer = (s) => { const x = porS.get(s), p = direto.marcas.get(s); if (!x || !p || parado) return; verFunding(idc, x[0], ...(direto.funding.get(s) || [])); cb(idc, x[0], p.px / (x[1].e || 1)); };
      largar.push(direto.mudou.ouvir(dizer));
      for (const s of porS.keys()) dizer(s);
      if (idc === 'kraken') continue; // às outras também se pode perguntar: é o que se faz enquanto a ligação não traz nada
    }
    // Numa janela escondida pergunta-se menos vezes, mas não se deixa de perguntar: num computador, a app minimizada continua a vigiar
    const volta = async () => {
      if (parado) return;
      if (!direto || ms.some(([, m]) => !direto.fresco(m.s))) try {
        const px = await MARCA[idc](ms);
        if (!parado) for (const [moeda, m] of ms) if (px[moeda] > 0 && !direto?.fresco(m.s)) cb(idc, moeda, px[moeda] / (m.e || 1));
      } catch (e) { console.warn('preço mark', idc, e.message); }
      if (!parado) relogios[idc] = setTimeout(volta, document.hidden ? 15000 : idc === 'lighter' ? 6000 : 4000);
    };
    volta();
  }
  return () => { parado = true; for (const f of largar) f(); for (const t of Object.values(relogios)) clearTimeout(t); };
}

export async function marcaAgora(idc, moeda) {
  const m = mercadoEm(idc, moeda);
  if (idc !== 'kraken') return n((await MARCA[idc]([[moeda, m]]))[moeda]) / (m.e || 1);
  return new Promise((ok, falha) => {
    const t = setTimeout(() => { parar(); falha(new Error('A Kraken não respondeu')); }, 8000);
    const parar = seguirMarcas([[idc, moeda]], (_, __, p) => { clearTimeout(t); setTimeout(() => parar(), 0); ok(p); });
  });
}
