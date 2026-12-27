// Liquidações: leitura do que cada bolsa manda, ligações e contas, com as bolsas a fingir
import { certo, perto, fim } from './base.mjs';
import { moedas } from '../js/mercado.js';
import { Liquidacoes, ler, escada, TODAS } from '../js/liquidacoes.js';

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const agora = Math.floor(Date.now() / 1000);
moedas.set('BTC', { moeda: 'BTC', futuros: { s: 'BTCUSDT', e: 1 } }); moedas.set('PEPE', { moeda: 'PEPE', futuros: { s: '1000PEPEUSDT', e: 1000 } }); moedas.set('HYPE', { moeda: 'HYPE' });

// ---------- Ligações a fingir ----------
const abertas = [];
class Falsa {
  constructor(url) { Object.assign(this, { url, readyState: 0, mandadas: [] }); abertas.push(this); setTimeout(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen?.(); } }, 5); }
  send(m) { let d = m; try { d = JSON.parse(m); } catch { /* texto */ } this.mandadas.push(d); Falsa.responder(this, d); }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.({ code: 1000 }), 1); }
  chega(d) { this.onmessage?.({ data: typeof d === 'string' ? d : JSON.stringify(d) }); }
  // Cada bolsa confirma a subscrição à sua maneira
  static responder(ws, d) {
    if (ws.muda) return; // ligação morta sem o saber: aceita o que se manda e não responde
    if (d === 'ping') return ws.chega('pong');
    if (d.op === 'ping') return ws.chega({ op: 'pong' });
    if (d.channel === 'futures.ping') return ws.chega({ channel: 'futures.pong' });
    if (ws.url.includes('bybit') && d.op === 'subscribe') ws.chega({ success: ['allLiquidation.BTCUSDT', 'allLiquidation.1000PEPEUSDT'].includes(d.args[0]), ret_msg: '', req_id: d.req_id, op: 'subscribe' });
    if (ws.url.includes('okx') && d.op === 'subscribe') ws.chega({ event: 'subscribe', arg: { channel: 'liquidation-orders', instType: 'SWAP' } });
    if (ws.url.includes('gateio') && d.event === 'subscribe') ws.chega({ channel: d.channel, event: 'subscribe', payload: d.payload, result: { status: 'success' } });
    if (ws.url.includes('bitget') && d.op === 'subscribe') ws.chega({ event: 'subscribe', arg: d.args[0] });
  }
}
globalThis.WebSocket = Falsa;
const de = (parte) => abertas.filter((w) => w.url.includes(parte) && w.readyState === 1).at(-1);

// ---------- Pedidos a fingir ----------
const pedidos = [];
let semRede = '';
// Gate: em cada período de 5 minutos, 1000 $ de longs e 500 $ de shorts liquidados (o que está a decorrer vem a zeros, como na verdadeira)
const S = { '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };
let soltas = [], daOkx = 150; // liquidações uma a uma que a Gate "guarda", e quantas tem a OKX
globalThis.fetch = async (url) => {
  const u = new URL(url), q = Object.fromEntries(u.searchParams); pedidos.push([u.host, u.pathname.split('/').slice(-2).join('/'), q]);
  const dar = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });
  if (semRede && u.host.includes(semRede)) throw new TypeError('sem rede');
  if (u.host === 'api.gateio.ws') {
    if (u.pathname.includes('/contracts/')) return u.pathname.endsWith('BTC_USDT') ? dar({ name: 'BTC_USDT', quanto_multiplier: '0.0001' }) : dar({ label: 'CONTRACT_NOT_FOUND' }, 400);
    if (u.pathname.endsWith('contract_stats')) {
      const p = S[q.interval], r = [];
      for (let t = Math.ceil(q.from / p) * p; r.length <= q.limit && t <= Date.now() / 1000; t += p) { const cheio = t + p <= Date.now() / 1000; r.push({ time: t, long_liq_usd: cheio ? (1000 * p) / 300 : 0, short_liq_usd: cheio ? (500 * p) / 300 : 0 }); }
      return dar(r);
    }
    if (u.pathname.endsWith('liq_orders')) { certo('Gate: cada pedido de liquidações soltas leva no máximo uma hora', q.to - q.from <= 3600, `${q.to - q.from}`); return dar(soltas.filter((x) => x.time >= q.from && x.time <= q.to)); }
  }
  if (u.host === 'www.okx.com') {
    if (u.pathname.endsWith('instruments')) return q.instId === 'BTC-USDT-SWAP' ? dar({ code: '0', data: [{ instId: 'BTC-USDT-SWAP', ctVal: '0.01', ctMult: '1' }] }) : dar({ code: '51001', data: [], msg: "doesn't exist" });
    if (u.pathname.endsWith('liquidation-orders')) {
      // Uma por minuto para trás; devolve 100 de cada vez, as mais recentes primeiro
      const todas = Array.from({ length: daOkx }, (_, i) => ({ bkLoss: '0', bkPx: '50000', posSide: i % 2 ? 'long' : 'short', side: i % 2 ? 'sell' : 'buy', sz: '2', ts: String((agora - 60 * (i + 1)) * 1000) }));
      return dar({ code: '0', data: [{ instId: 'BTC-USDT-SWAP', instFamily: 'BTC-USDT', details: todas.filter((x) => !q.after || Number(x.ts) < Number(q.after)).slice(0, 100) }] });
    }
  }
  return dar({}, 404);
};

// ---------- Ler cada bolsa (com mensagens verdadeiras, apanhadas a 26/12/2026) ----------
let e = ler.binance({ stream: 'btcusdt@forceOrder', data: { e: 'forceOrder', E: 1798308416662, o: { s: 'BTCUSDT', S: 'SELL', o: 'LIMIT', f: 'IOC', q: '0.001', p: '49400.00', ap: '49589.40', X: 'FILLED', l: '0.001', z: '0.001', T: 1798308415657, ps: 'BTCUSDT', st: 1 } } })[0];
certo('Binance: uma ordem de venda (SELL) é um long liquidado, e vale quantidade × preço médio', e.lado === 'long' && perto(e.valor, 49.5894) && e.t === 1798308415657 && e.simbolo === 'BTCUSDT', JSON.stringify(e));
e = ler.binance({ e: 'forceOrder', E: 1, o: { s: 'ETHUSDT', S: 'BUY', q: '42.218', p: '1586.01', ap: '1579.41', X: 'FILLED', l: '7.990', z: '42.218', T: 1798308133264 } })[0];
certo('Binance: uma ordem de compra (BUY) é um short liquidado; também lê o fluxo sem embrulho', e.lado === 'short' && perto(e.valor, 42.218 * 1579.41));
certo('Binance: outras mensagens não contam', ler.binance({ e: 'markPriceUpdate' }).length === 0 && ler.binance({ result: null, id: 1 }).length === 0);
e = ler.bybit({ topic: 'allLiquidation.ETHUSDT', type: 'snapshot', ts: 1798308143708, data: [{ T: 1798308143690, s: 'ETHUSDT', S: 'Sell', v: '0.90', p: '1585.25' }, { T: 1798308143691, s: 'ETHUSDT', S: 'Buy', v: '2', p: '1500' }] });
certo('Bybit: S é o lado da posição (Sell = short liquidado, Buy = long liquidado)', e.length === 2 && e[0].lado === 'short' && perto(e[0].valor, 0.9 * 1585.25) && e[1].lado === 'long' && e[1].valor === 3000, JSON.stringify(e));
e = ler.okx({ arg: { channel: 'liquidation-orders', instType: 'SWAP' }, data: [{ details: [{ bkLoss: '0', bkPx: '49325.9', ccy: '', posSide: 'short', side: 'buy', sz: '0.64', ts: '1798303948175' }, { bkPx: '49000', posSide: 'net', side: 'sell', sz: '10', ts: '1798303948176' }], instFamily: 'BTC-USDT', instId: 'BTC-USDT-SWAP', instType: 'SWAP' }] }, 0.01);
certo('OKX: contratos × moedas por contrato × preço; posSide manda, e em "net" manda o lado da ordem', e[0].lado === 'short' && perto(e[0].valor, 0.64 * 0.01 * 49325.9) && e[0].simbolo === 'BTC-USDT-SWAP' && e[1].lado === 'long' && perto(e[1].valor, 4900), JSON.stringify(e));
e = ler.gate({ time: 1798308137, channel: 'futures.public_liquidates', event: 'update', result: [{ contract: 'ETH_USDT', price: '1584.36', time: 1798308137184, size: 12 }, { contract: 'ETH_USDT', price: '1500', time: 1798308137185, size: '-124.5' }] }, 0.01);
certo('Gate em direto: tamanho positivo é uma compra (short liquidado), negativo uma venda (long liquidado)', e[0].lado === 'short' && perto(e[0].valor, 12 * 0.01 * 1584.36) && e[0].t === 1798308137184 && e[1].lado === 'long' && perto(e[1].valor, 124.5 * 0.01 * 1500), JSON.stringify(e));
certo('Gate em direto: a confirmação da subscrição não conta', ler.gate({ channel: 'futures.public_liquidates', event: 'subscribe', result: { status: 'success' } }, 1).length === 0);
e = ler.gateRest([{ contract: 'ETH_USDT', left: '0', size: '-12.2', order_size: '12.2', fill_price: '1579.64', order_price: '1584.36', time: 1798308137 }, { contract: 'BTC_USDT', left: '0', size: '319', order_size: '-319', fill_price: '46815.8', order_price: '46683', time: 1798049213 }], 0.01);
certo('Gate por pedido: aqui o sinal é o da posição (negativa = short liquidado); a mesma liquidação dá o mesmo lado pelos dois caminhos', e[0].lado === 'short' && perto(e[0].valor, 12.2 * 0.01 * 1584.36) && e[0].t === 1798308137000 && e[1].lado === 'long', JSON.stringify(e));
e = ler.bitget({ data: [{ symbol: 'BTCUSDT', side: 'buy', price: '89000', amount: '37.722858', ts: '1736371332162' }], arg: { instType: 'usdt-futures', topic: 'liquidation' }, action: 'update', ts: 1736371332162 })[0];
certo('Bitget: buy é um long liquidado e o valor já vem em dólares', e.lado === 'long' && perto(e.valor, 37.722858) && e.t === 1736371332162);
certo('degraus da história da Gate', escada(900).join() === '900,300' && escada(86400).join() === '86400,3600,300' && escada(43200).join() === '14400,3600,300' && escada(300).join() === '300' && escada(604800).join() === '86400,3600,300' && escada(60).length === 0, escada(43200).join());

// ---------- Ligações ----------
let avisos = 0;
let liq = new Liquidacoes('BTC', { mudou: () => avisos++ });
liq.seguir(); await dormir(60);
certo('"todas" são a Binance, a Bybit, a OKX e a Gate, e ficam as quatro ligadas', TODAS.join() === 'binance,bybit,okx,gate' && liq.fontes().join() === TODAS.join(), JSON.stringify(liq.estado));
certo('Binance: as liquidações desta moeda e o preço de referência (para saber que a ligação está viva), no endereço novo (/market)', de('binance').url === 'wss://fstream.binance.com/market/stream?streams=btcusdt@forceOrder/btcusdt@markPrice', de('binance').url);
de('binance').chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } });
certo('Binance: o preço de referência não conta como liquidação', liq.eventos.length === 0);
certo('Bybit: um pedido por nome possível, e basta um existir', de('bybit').mandadas.length === 5 && de('bybit').mandadas[0].args[0] === 'allLiquidation.BTCUSDT' && de('bybit').mandadas.every((m) => m.args.length === 1 && m.req_id));
certo('OKX: subscreve as liquidações dos perpétuos', JSON.stringify(de('okx').mandadas[0]) === '{"op":"subscribe","args":[{"channel":"liquidation-orders","instType":"SWAP"}]}');
certo('Gate: subscreve o canal público só com o contrato desta moeda', de('gateio').mandadas[0].channel === 'futures.public_liquidates' && de('gateio').mandadas[0].payload.join() === 'BTC_USDT');

const t0 = Math.floor(agora / 900) * 900; // vela de 15 minutos a decorrer
const velas = Array.from({ length: 8 }, (_, i) => ({ t: t0 - (7 - i) * 900 }));
const ms = (t0 + 30) * 1000;
de('binance').chega({ stream: 'btcusdt@forceOrder', data: { e: 'forceOrder', o: { s: 'BTCUSDT', S: 'SELL', q: '2', ap: '50000', z: '2', T: ms } } });
de('bybit').chega({ topic: 'allLiquidation.BTCUSDT', type: 'snapshot', data: [{ T: ms + 1, s: 'BTCUSDT', S: 'Sell', v: '1', p: '50000' }] });
de('okx').chega({ arg: { channel: 'liquidation-orders', instType: 'SWAP' }, data: [{ instId: 'BTC-USDT-SWAP', details: [{ bkPx: '50000', posSide: 'long', side: 'sell', sz: '100', ts: String(ms + 2) }] }, { instId: 'ETH-USDT-SWAP', details: [{ bkPx: '1500', posSide: 'long', side: 'sell', sz: '99999', ts: String(ms + 2) }] }] });
de('gateio').chega({ channel: 'futures.public_liquidates', event: 'update', result: [{ contract: 'BTC_USDT', price: '50000', time: ms + 3, size: 4000 }] });
let r = liq.porVela(velas, 900);
certo('soma por vela: longs 100 000 $ (Binance) + 50 000 $ (OKX); shorts 50 000 $ (Bybit) + 20 000 $ (Gate)', perto(r.at(-1).longs, 150000) && perto(r.at(-1).shorts, 70000) && r.slice(0, -1).every((x) => x.longs === 0 && x.shorts === 0), JSON.stringify(r.at(-1)));
certo('a OKX manda as de todas as moedas: só entram as desta', liq.eventos.filter((x) => x.bolsa === 'okx').length === 1);
certo('lista das últimas, da mais recente para a mais antiga', liq.ultimas(2).map((x) => x.bolsa).join() === 'gate,okx');
de('okx').chega({ arg: { channel: 'liquidation-orders', instType: 'SWAP' }, data: [{ instId: 'BTC-USDT-SWAP', details: [{ bkPx: '50000', posSide: 'long', side: 'sell', sz: '100', ts: String(ms + 2) }] }] });
de('binance').chega({ stream: 'btcusdt@forceOrder', data: { e: 'forceOrder', o: { s: 'BTCUSDT', S: 'SELL', q: '2', ap: '50000', z: '2', T: ms } } });
r = liq.porVela(velas, 900);
certo('a mesma liquidação da OKX a chegar duas vezes conta uma; na Binance duas iguais são duas', perto(r.at(-1).longs, 250000), `${r.at(-1).longs}`);
certo('velas anteriores à abertura ficam marcadas como parciais; e a que está a decorrer também (abriu-se a meio)', r.every((x) => x.parcial));
await dormir(300);
certo('avisa quando há dados novos, sem ser a cada mensagem', avisos >= 1 && avisos <= 4, `${avisos}`);

// ---------- História ----------
pedidos.length = 0;
soltas = [{ contract: 'BTC_USDT', size: '-10000', order_size: '10000', order_price: '50000', time: agora - 100 }, { contract: 'BTC_USDT', size: '2000', order_size: '-2000', order_price: '50000', time: agora - 100 }];
await liq.historia(velas[0].t, 900);
const pg = pedidos.filter(([h]) => h === 'api.gateio.ws'), nomesG = pg.map(([, p, q]) => `${p.split('/').pop()}${q.interval ? ' ' + q.interval : ''}`);
// As somas têm de cobrir tudo de seguida, sem buracos nem períodos repetidos, até ao último período de 5 minutos em que se pode confiar
const seguidas = (l) => { const bs = [...l.blocos.values()].sort((x, y) => x.t - y.t); return bs.length > 0 && bs[0].t === l.gate.de && bs.at(-1).t + bs.at(-1).p === l.gate.corte && l.gate.corte === Math.floor(Date.now() / 300000) * 300 - 300 && bs.every((b, i) => !i || bs[i - 1].t + bs[i - 1].p === b.t); };
// (o pedido de 5 minutos só existe quando as somas de 15 não chegam ao fim: depende da hora a que o teste corre)
certo('Gate: somas de 15 minutos, depois de 5 minutos se faltar um bocado, e o resto uma a uma', nomesG[0] === 'contract_stats 15m' && nomesG.at(-1) === 'liq_orders' && nomesG.slice(1, -1).every((x) => x === 'contract_stats 5m') && nomesG.length <= 3 && seguidas(liq), nomesG.join());
certo('Gate: nunca se usa o período que ainda está a decorrer nem o que acabou de fechar', [...liq.blocos.values()].every((b) => b.t + b.p <= Math.floor(Date.now() / 300000) * 300 - 300));
r = liq.porVela(velas, 900);
certo('velas antigas ganham a história da Gate (3000 $ de longs e 1500 $ de shorts por vela) e a da OKX (15 liquidações de 1000 $, alternadas)', perto(r[2].longs + r[2].shorts, 4500 + 15000) && Math.abs(r[2].longs - 3000 - 7500) === 500, JSON.stringify(r[2]));
certo('as liquidações soltas da Gate depois das somas entram (50 000 $ de shorts e 10 000 $ de longs), e só uma vez', (() => { const g = liq.eventos.filter((x) => x.bolsa === 'gate' && x.t === (agora - 100) * 1000); return g.length === 2 && perto(g.find((x) => x.lado === 'short').valor, 50000) && perto(g.find((x) => x.lado === 'long').valor, 10000); })());
const antes = liq.eventos.length; await liq.historia(velas[0].t, 900);
certo('pedir a história outra vez não duplica nada', liq.eventos.length === antes && perto(liq.porVela(velas, 900)[2].longs, r[2].longs));
certo('OKX: pede as mais recentes e depois as anteriores a essas', (() => { const o = pedidos.filter(([h, p]) => h === 'www.okx.com' && p.endsWith('liquidation-orders')); return !o[0][2].after && Number(o[1][2].after) === (agora - 6000) * 1000 + 1 && o[0][2].instFamily === 'BTC-USDT' && o[0][2].state === 'filled'; })());
certo('as velas que a Gate e a OKX cobrem continuam parciais: a Binance e a Bybit não têm história', liq.porVela(velas, 900)[3].parcial === true && liq.desdeQuando('gate') <= velas[0].t * 1000 + 900000 && liq.desdeQuando('binance') > velas.at(-1).t * 1000);
// Um evento da Gate anterior ao corte das somas não conta outra vez
const corte = liq.gate.corte;
liq.juntar([{ t: (corte - 400) * 1000, bolsa: 'gate', simbolo: 'BTC_USDT', lado: 'long', preco: 1, valor: 777777 }]);
certo('o que a Gate já deu somado não se conta outra vez quando chega solto', liq.porVela(velas, 900).every((x) => x.longs < 700000));
// Mudar o tempo das velas refaz as somas
pedidos.length = 0; await liq.historia(agora - 3 * 86400, 14400);
const i4 = pedidos.filter(([, p]) => p.endsWith('contract_stats')).map(([, , q]) => q.interval);
certo('mudar para velas de 4 horas refaz as somas com períodos de 4 horas e, para o que falta, de 1 hora e de 5 minutos', i4[0] === '4h' && i4.every((x, k) => ['4h', '1h', '5m'].indexOf(x) > ['4h', '1h', '5m'].indexOf(i4[k - 1])) /* na primeira hora de cada período de 4 não há horas inteiras */ && [...liq.blocos.values()].every((b) => [14400, 3600, 300].includes(b.p)) && seguidas(liq), i4.join());
const v4 = Array.from({ length: 12 }, (_, i) => ({ t: Math.floor(agora / 14400) * 14400 - (11 - i) * 14400 }));
r = liq.porVela(v4, 14400);
certo('uma vela de 4 horas fechada soma 48 períodos de 5 minutos da Gate', (() => { const g = [...liq.blocos.values()].filter((b) => b.t >= v4[5].t && b.t < v4[5].t + 14400).reduce((s, b) => s + b.longs, 0); return perto(g, 48000); })());
pedidos.length = 0; await liq.historia(agora - 6 * 86400, 14400);
certo('pedir mais para trás vai buscar só o que falta, e continua tudo seguido', pedidos.filter(([, p]) => p.endsWith('contract_stats')).length === 1 && pedidos.filter(([, p]) => p.endsWith('contract_stats'))[0][2].interval === '4h' && seguidas(liq) && liq.gate.de <= agora - 6 * 86400 + 14400);

// ---------- Ligação que cai ----------
const b1 = de('binance'), g1 = de('gateio'), viva = Date.now();
b1.chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } }); // a última coisa que a Binance mandou
await dormir(250);
const caiu = Date.now();
b1.close(); g1.close(); await dormir(30);
certo('quando cai, fica "a ligar"', liq.estado.binance === 'a ligar' && liq.estado.gate === 'a ligar');
soltas = [{ contract: 'BTC_USDT', size: '-600', order_size: '600', order_price: '50000', time: Math.floor(Date.now() / 1000) + 1 }];
await dormir(2200);
certo('volta a ligar sozinha e subscreve outra vez', liq.estado.binance === 'ligada' && liq.estado.gate === 'ligada' && de('binance') !== b1 && de('gateio').mandadas[0]?.event === 'subscribe');
certo('Binance: fica um buraco desde a última coisa que chegou (e não desde que se deu pela queda) até voltar a ligar', liq.buracos.length === 1 && liq.buracos[0].bolsa === 'binance' && liq.buracos[0].de >= viva - 5 && liq.buracos[0].de <= viva + 60 && liq.buracos[0].de < caiu - 150 && liq.buracos[0].ate > caiu, JSON.stringify([viva, caiu, liq.buracos]));
await dormir(200);
certo('Gate: o que se perdeu vai-se buscar por pedido', pedidos.some(([, p]) => p.endsWith('liq_orders')) && liq.buracos.every((x) => x.bolsa !== 'gate'));
// ---------- Acordar (o telemóvel adormeceu, a rede voltou) ----------
const vivas = ['binance', 'bybit', 'okx', 'gateio'].map(de), buracosAntes = liq.buracos.length;
await dormir(5100); // mais de 5 segundos sem chegar nada
de('binance').chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } }); // a Binance continua a falar
de('okx').muda = true; // a da OKX morreu sem dar por isso
const tOkx = Date.now();
liq.acordar(); await dormir(100);
certo('acordar: pergunta às que estão caladas (a da Binance acabou de falar, não é preciso)', de('bybit').mandadas.at(-1)?.op === 'ping' && de('gateio').mandadas.at(-1)?.channel === 'futures.ping' && vivas[2].mandadas.at(-1) === 'ping');
certo('acordar: nenhuma ligação viva é deitada abaixo', liq.fontes().join() === TODAS.join() && de('binance') === vivas[0] && de('bybit') === vivas[1] && de('gateio') === vivas[3] && liq.buracos.length === buracosAntes, JSON.stringify(liq.estado));
await dormir(5100);
certo('acordar: a que não respondeu em 5 segundos é dada como morta', vivas[2].readyState === 3 && liq.estado.okx !== 'não tem');
await dormir(1300);
certo('acordar: e abre-se outra no lugar dela, sem mexer nas restantes', liq.estado.okx === 'ligada' && de('okx') !== vivas[2] && de('binance') === vivas[0] && de('bybit') === vivas[1] && de('gateio') === vivas[3], JSON.stringify(liq.estado));
certo('acordar: o que a OKX perdeu vai-se buscar por pedido (não fica buraco)', liq.buracos.every((x) => x.bolsa !== 'okx') && tOkx > 0);
// Uma ligação à espera de nova tentativa tenta logo
const by = de('bybit'); by.close(); await dormir(30);
certo('caiu a da Bybit: fica "a ligar"', liq.estado.bybit === 'a ligar');
liq.acordar(); await dormir(60);
certo('acordar: uma ligação que estava à espera para tentar outra vez tenta logo', liq.estado.bybit === 'ligada' && de('bybit') !== by, JSON.stringify(liq.estado));

// ---------- Sessões longas: as liquidações antigas saem da lista mas continuam somadas ----------
const vela1 = liq.porVela(velas, 900)[1], somaAntes = liq.porVela(velas, 900).reduce((s, y) => s + y.longs + y.shorts, 0);
const t9 = (velas[1].t + 10) * 1000; // na segunda vela
liq.juntar(Array.from({ length: 41000 }, (_, i) => ({ t: t9 + i, bolsa: i % 2 ? 'bybit' : 'binance', simbolo: 'BTCUSDT', lado: i % 4 < 2 ? 'long' : 'short', preco: 50000, valor: 10 })));
certo('a lista não cresce sem limite', liq.eventos.length <= 40000 && liq.minutos.size >= 1, `${liq.eventos.length}`);
r = liq.porVela(velas, 900);
certo('e as que saíram da lista continuam nas contas da vela delas (205 000 $ de cada lado)', perto(r.reduce((s, y) => s + y.longs + y.shorts, 0), somaAntes + 410000) && perto(r[1].longs - vela1.longs, 205000) && perto(r[1].shorts - vela1.shorts, 205000), `${r.reduce((s, y) => s + y.longs + y.shorts, 0) - somaAntes}`);
// Uma liquidação solta da Gate que já está nas somas não volta a contar depois de arrumada
const semGate = liq.porVela(velas, 900).reduce((s, y) => s + y.longs, 0);
liq.arrumar([{ t: (liq.gate.corte - 400) * 1000, bolsa: 'gate', simbolo: 'BTC_USDT', lado: 'long', preco: 1, valor: 555555 }]);
certo('arrumada ao minuto, uma liquidação da Gate que já está nas somas continua a não contar', perto(liq.porVela(velas, 900).reduce((s, y) => s + y.longs, 0), semGate));

liq.parar(); await dormir(30);
certo('parar fecha todas as ligações', abertas.every((w) => w.readyState === 3));

// ---------- Só a Binance, moedas com outro nome, moedas que não existem ----------
liq = new Liquidacoes('PEPE', { so: 'binance' }); liq.seguir(); await dormir(40);
certo('só a Binance: uma ligação, com o nome que a moeda lá tem (1000PEPE)', liq.bolsas.join() === 'binance' && de('binance').url.endsWith('streams=1000pepeusdt@forceOrder/1000pepeusdt@markPrice') && abertas.filter((w) => w.readyState === 1).length === 1);
de('binance').chega({ stream: '1000pepeusdt@forceOrder', data: { e: 'forceOrder', o: { s: '1000PEPEUSDT', S: 'BUY', q: '1000000', ap: '0.004', z: '1000000', T: ms } } });
certo('1000PEPE: o valor em dólares sai certo sem mais contas', perto(liq.porVela(velas, 900).at(-1).shorts, 4000));
liq.parar();
liq = new Liquidacoes('HYPE'); liq.seguir(); await dormir(80);
certo('moeda que não existe em nenhuma: "não tem" nas quatro, sem ligações abertas', TODAS.every((b) => liq.estado[b] === 'não tem') && abertas.every((w) => w.readyState === 3 || w.readyState === 0), JSON.stringify(liq.estado));
await liq.historia(velas[0].t, 900);
certo('e sem história nem velas parciais', liq.porVela(velas, 900).every((x) => !x.parcial && x.longs === 0));
liq.parar();
// Sem a lista de futuros da Binance (há redes onde ela recusa os pedidos): pergunta-se pelos nomes possíveis
const guardadas = [...moedas]; moedas.clear(); moedas.set('PEPE', { moeda: 'PEPE' }); moedas.set('XPTO', { moeda: 'XPTO' });
liq = new Liquidacoes('PEPE', { so: 'binance' }); liq.seguir(); await dormir(40);
const fluxos = de('binance').url.split('streams=')[1].split('/');
certo('sem a lista: pede as liquidações e o preço de referência de cada nome possível, e o do BTC para comparar', fluxos.includes('pepeusdt@forceOrder') && fluxos.includes('1000pepeusdt@forceOrder') && fluxos.includes('1000pepeusdt@markPrice') && fluxos.includes('btcusdt@markPrice') && !fluxos.includes('btcusdt@forceOrder'), fluxos.join());
certo('sem a lista: enquanto a Binance não disser nada sobre a moeda, fica "a ligar"', liq.estado.binance === 'a ligar');
de('binance').chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } });
de('binance').chega({ stream: '1000pepeusdt@markPrice', data: { e: 'markPriceUpdate', s: '1000PEPEUSDT', p: '0.004' } });
certo('sem a lista: chega o preço de um dos nomes, a moeda existe e fica ligada', liq.estado.binance === 'ligada');
de('binance').chega({ stream: '1000pepeusdt@forceOrder', data: { e: 'forceOrder', o: { s: '1000PEPEUSDT', S: 'SELL', q: '500000', ap: '0.004', z: '500000', T: ms } } });
for (let i = 0; i < 4; i++) de('binance').chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } });
certo('sem a lista: as liquidações entram pelo nome que existe, e o preço do BTC não a dá como inexistente', perto(liq.porVela(velas, 900).at(-1).longs, 2000) && liq.estado.binance === 'ligada');
liq.parar();
liq = new Liquidacoes('XPTO', { so: 'binance' }); liq.seguir(); await dormir(40);
const xp = de('binance');
for (let i = 0; i < 2; i++) xp.chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } });
certo('sem a lista: dois preços do BTC ainda não chegam para decidir', liq.estado.binance === 'a ligar');
xp.chega({ stream: 'btcusdt@markPrice', data: { e: 'markPriceUpdate', s: 'BTCUSDT', p: '50000' } }); await dormir(20);
certo('sem a lista: a Binance responde pelo BTC e nunca pela moeda: "não tem", e a ligação fecha-se', liq.estado.binance === 'não tem' && xp.readyState === 3);
liq.parar(); moedas.clear(); for (const [k, v] of guardadas) moedas.set(k, v);
moedas.set('NOVA', { moeda: 'NOVA', futuros: { s: 'NOVAUSDT', e: 1 } });
semRede = 'okx'; liq = new Liquidacoes('NOVA', { bolsas: ['okx', 'bitget'] }); liq.seguir(); await dormir(60);
certo('sem rede para saber o contrato da OKX: fica "a ligar" (tenta mais tarde) e a Bitget liga', liq.estado.okx === 'a ligar' && liq.estado.bitget === 'ligada' && de('bitget').mandadas[0].args[0].symbol === 'NOVAUSDT');
liq.parar(); semRede = '';

// ---------- Um período que já passou: o gráfico de um trade fechado ----------
{
  const antigo = new Liquidacoes('BTC'), dHoje = new Liquidacoes('BTC'); await antigo.historia(agora - 5 * 86400, 900, agora - 4 * 86400); await dHoje.historia(agora - 7200, 900, agora - 3600);
  certo('de um trade antigo só a Gate guarda alguma coisa; do de hoje, também a OKX', antigo.bolsas.join() === 'gate' && dHoje.bolsas.join() === 'okx,gate', [antigo.bolsas, dHoje.bolsas].join(' / '));
  // A OKX: num dia agitado, 5 páginas não chegavam para lá de umas horas, e um trade da manhã ficava sem as dela
  const paginas = () => pedidos.filter(([, p]) => p.endsWith('liquidation-orders')).map(([, , q]) => q.after && agora - (Number(q.after) - 1) / 1000), okx = () => new Liquidacoes('BTC', { bolsas: ['okx'] });
  daOkx = 1300; let k = okx(); pedidos.length = 0; await k.historia(agora - 15 * 3600, 900);
  certo('OKX: vai buscar tantas quantas for preciso até ao princípio das velas', paginas().join() === ',6000,11940,17880,23820,29760,35700,41640,47580,53520' && k.okxDesde === (agora - 59460) * 1000 && k.eventos.length === 991, `${paginas()} ${k.eventos.length}`);
  pedidos.length = 0; await k.historia(agora - 15 * 3600, 900); certo('  e da segunda vez só vê o que houve entretanto', paginas().join() === '' && paginas().length === 1 && k.eventos.length === 991, `${paginas()}`);
  pedidos.length = 0; await k.historia(agora - 18 * 3600, 900); certo('  para trás, continua de onde ia', paginas().join() === ',59460' && k.eventos.length === 1090, `${paginas()} ${k.eventos.length}`);
  k = okx(); pedidos.length = 0; await k.historia(agora - 9 * 3600, 900, agora - 7 * 3600); certo('  num trade fechado, começa no fim dele', paginas().join() === '25200,31140' && k.okxDesde <= (agora - 9 * 3600) * 1000, `${paginas()}`);
  daOkx = 3; k = okx(); await k.historia(agora - 15 * 3600, 900); certo('  com poucas liquidações, sabe-se na mesma que é o dia todo', Date.now() - k.okxDesde > 23 * 3600e3 && !k.porVela([{ t: agora - 14 * 3600 }], 900)[0].parcial, k.okxDesde); daOkx = 150;
  const ini = Math.floor((agora - 40 * 86400) / 900) * 900, vs = Array.from({ length: 60 }, (_, i) => ({ t: ini + i * 900 })), ate = ini + 60 * 900, quantas = abertas.length;
  soltas = [{ contract: 'BTC_USDT', size: '100', order_size: '-100', order_price: '50000', time: ate - 30 }, { contract: 'BTC_USDT', size: '100', order_size: '-100', order_price: '50000', time: ate + 30 }];
  const x = new Liquidacoes('BTC', { bolsas: ['gate'] }); pedidos.length = 0; await x.historia(ini, 900, ate);
  const v = x.porVela(vs, 900), ps = pedidos.filter((p) => p[1].endsWith('contract_stats')).map((p) => p[2]);
  certo('  pede só esse tempo, e não abre ligações em direto', ps.length === 1 && Number(ps[0].from) === ini && Number(ps[0].limit) === 60 && abertas.length === quantas, JSON.stringify(ps));
  certo('  as velas vêm cheias, e nenhuma por completar', v.every((k) => k.longs >= 3000 && k.shorts === 1500 && !k.parcial), JSON.stringify(v.slice(-2)));
  certo('  do último minuto contam as que caíram nele, e não as de depois', perto(v.at(-1).longs, 3000 + 100 * 0.0001 * 50000), v.at(-1).longs);
  const um = Array.from({ length: 125 }, (_, i) => ({ t: ini + i * 60 })), y = new Liquidacoes('BTC', { bolsas: ['gate'] }); soltas = [{ contract: 'BTC_USDT', size: '-200', order_size: '200', order_price: '50000', time: ini + 65 }];
  pedidos.length = 0; await y.historia(ini, 60, ini + 125 * 60); const w = y.porVela(um, 60);
  certo('  velas de 1 minuto: uma a uma, em três pedidos', pedidos.filter((p) => p[1].endsWith('liq_orders')).length === 3 && perto(w[1].shorts, 1000) && w.filter((k) => k.shorts + k.longs).length === 1 && !w[60].parcial, JSON.stringify(w[1]));
  const z = new Liquidacoes('BTC', { bolsas: ['gate'] }); await z.historia(agora - 250 * 86400, 900, agora - 249 * 86400); certo('  para lá dos 180 dias não há nada, e sabe-se que já se procurou', z.lida && !z.falhou && z.desdeQuando('gate') === null);
  const n = new Liquidacoes('NOVA', { bolsas: ['gate'] }); await n.historia(ini, 900, ate); certo('  uma moeda que a Gate não tem', n.estado.gate === 'não tem');
}

// ---------- O que ficou gravado de outras vezes (a base de dados do browser prova-se em testes/ecra/liquidacoes.py) ----------
{
  const { unir, semBuracos } = await import('../js/liq-gravadas.js');
  certo('juntar bocados de tempo que se tocam', JSON.stringify(unir([[50, 60], [0, 10], [10, 20], [15, 30], [70, 70]])) === '[[0,30],[50,60]]');
  certo('tirar os buracos', JSON.stringify(semBuracos([0, 100], [[20, 30], [90, 120], [-5, 5]])) === '[[5,20],[30,90]]', JSON.stringify(semBuracos([0, 100], [[20, 30], [90, 120], [-5, 5]])));
  const m = Math.floor(agora / 60) * 60, x = new Liquidacoes('BTC', { bolsas: ['binance'] }), vs = Array.from({ length: 30 }, (_, i) => ({ t: m - (29 - i) * 60 }));
  // Ontem viu-se dos 20 aos 10 minutos atrás; agora começou-se a ouvir há 5 minutos e meio
  x.gravadas = { de: 0, minutos: [{ t: m - 15 * 60, bolsa: 'binance', longs: 700, shorts: 0 }, { t: m - 2 * 60, bolsa: 'binance', longs: 99, shorts: 0 }], bocados: { binance: [[(m - 20 * 60) * 1000, (m - 10 * 60) * 1000]] } };
  x.vivo.binance = (m - 330) * 1000; x.juntar([{ t: (m - 120) * 1000 + 5, bolsa: 'binance', simbolo: 'BTCUSDT', lado: 'long', preco: 1, valor: 40 }]);
  const v = x.porVela(vs, 60), em = (min) => v.find((k) => k.t === m - min * 60);
  certo('conta o que ficou gravado, com o tempo em que se esteve a ouvir', em(15).longs === 700 && !em(15).parcial && !em(20).parcial && !em(11).parcial, JSON.stringify(em(15)));
  certo('  o que já se tem em direto não conta duas vezes', em(2).longs === 40, em(2).longs); certo('  e o que ficou por ouvir continua marcado', em(21).parcial && em(9).parcial && em(6).parcial && !em(5).parcial, JSON.stringify([21, 9, 6, 5].map((k) => em(k).parcial)));
}
await dormir(50);
fim();
setTimeout(() => process.exit(process.exitCode || 0), 100);
