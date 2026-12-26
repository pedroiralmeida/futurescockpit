// Open interest: contas e pedidos, com as três bolsas a fingir
import { certo, perto, fim } from './base.mjs';
import { OpenInterest } from '../js/oi.js';
import { contagem } from '../js/funding.js';
import { moedas } from '../js/mercado.js';

const agora = Math.floor(Date.now() / 1000), pedidos = [];
let falha = '';
moedas.set('BTC', { moeda: 'BTC', futuros: { s: 'BTCUSDT', e: 1 } }); moedas.set('PEPE', { moeda: 'PEPE', futuros: { s: '1000PEPEUSDT', e: 1000 } }); moedas.set('HYPE', { moeda: 'HYPE' });
const S = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '5min': 300, '15min': 900 };
// Binance: 1000 + horas do instante; Bybit conta os dois lados (2 × 500); Gate também (2 × 200)
const bin = (t) => 1000 + (t / 3600) % 24;
globalThis.fetch = async (url) => {
  const u = new URL(url), q = Object.fromEntries(u.searchParams); pedidos.push([u.host, u.pathname, q]);
  const dar = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });
  if (falha && u.host.includes(falha)) return dar({}, 451);
  if (u.host === 'fapi.binance.com') {
    if (u.pathname.endsWith('/openInterest')) return dar({ openInterest: '1111' });
    const p = S[q.period], r = []; for (let t = Math.ceil(q.startTime / 1000 / p) * p; t <= q.endTime / 1000; t += p) r.push({ timestamp: t * 1000, sumOpenInterest: String(bin(t)) });
    certo('Binance: no máximo 500 pontos por pedido e nunca mais de 30 dias', r.length <= 500 && q.startTime / 1000 >= agora - 30 * 86400, `${r.length}`);
    return dar(r);
  }
  if (u.host === 'api.bybit.com') {
    if (!['BTCUSDT', '1000PEPEUSDT'].includes(q.symbol)) return dar({ retCode: 10001, result: {} });
    if (u.pathname.endsWith('tickers')) return dar({ retCode: 0, result: { list: [{ openInterest: '1000', singleOpenInterest: '500' }] } });
    const p = S[q.intervalTime], r = []; for (let t = Math.ceil(q.startTime / 1000 / p) * p; t <= q.endTime / 1000; t += p) r.unshift({ timestamp: String(t * 1000), openInterest: '1000' });
    certo('Bybit: no máximo 200 pontos por pedido', r.length <= 200);
    return dar({ retCode: 0, result: { list: r } });
  }
  if (q.contract === 'HYPE_USDT') return dar({ label: 'CONTRACT_NOT_FOUND' }, 400);
  if (u.pathname.endsWith('tickers')) return dar([{ total_size: '4000000', quanto_multiplier: '0.0001' }]);
  const p = S[q.interval], r = []; for (let t = Math.ceil(q.from / p) * p; r.length < q.limit && t <= agora; t += p) r.push({ time: t, open_interest_usd: 400 * 50000, mark_price: 50000 });
  return dar(r);
};
const velas = (s, n) => { const u = Math.floor(agora / s) * s; return Array.from({ length: n }, (_, i) => ({ t: u - (n - 1 - i) * s })); };
const abrir = async (moeda, tf, s, n, so = false) => { const v = velas(s, n), oi = new OpenInterest(moeda, tf, so); await oi.carregar(v[0].t, v.at(-1).t + s); return { v, oi, r: oi.velas(v, s).map((k) => k && k.c), k: oi.velas(v, s) }; };

let x = await abrir('BTC', '15m', 900, 700);
certo('soma as três bolsas, cada contrato uma vez', x.oi.fontes.join() === 'binance,bybit,gate' && perto(x.r[500], bin(x.v[500].t + 900) + 500 + 200), `${x.r[500]}`);
certo('o valor é o do fecho da vela', perto(x.r[300] - 700, bin(x.v[301].t)));
certo('a vela em formação, sem leitura de agora, fica com o último ponto', x.r.at(-1) !== undefined);
await x.oi.atualizar(); x.r = x.oi.velas(x.v, 900).map((k) => k && k.c);
certo('a vela em formação fica com o valor deste momento', x.r.at(-1) === 1111 + 500 + 200, x.r.at(-1));
const quantos = pedidos.length; await x.oi.carregar(x.v[0].t, x.v.at(-1).t + 900);
certo('cada vela abre onde a anterior fechou', x.k.slice(301, 600).every((k, i) => k.o === x.k[300 + i].c));
certo('o máximo e o mínimo apanham os pontos de 5 minutos dentro da vela', (() => { const t = x.v[500].t, ps = [300, 600, 900].map((d) => bin(t + d) + 700), k = x.k[500]; return perto(k.h, Math.max(k.o, ...ps)) && perto(k.l, Math.min(k.o, ...ps)) && k.h >= Math.max(k.o, k.c) && k.l <= Math.min(k.o, k.c); })());
certo('não volta a pedir o que já tem', pedidos.length - quantos <= 3 && pedidos.slice(quantos).every(([, , q]) => !q.startTime || q.endTime - q.startTime <= 300e3 * 2));

x = await abrir('BTC', '1h', 3600, 1000);
certo('antes dos 30 dias não há valor', x.r[0] === null && x.r[100] === null && x.r[400] > 0);
x = await abrir('BTC', '1m', 60, 1000, true);
certo('só a Binance, em velas de 1 minuto: pontos de 5 em 5', x.oi.fontes.join() === 'binance' && perto(x.r[500], bin(Math.floor((x.v[500].t + 60) / 300) * 300)));
x = await abrir('PEPE', '15m', 900, 50);
certo('1000PEPE são 1000 moedas', perto(x.r[20], bin(x.v[20].t + 900) * 1000 + 500 * 1000 + 200), `${x.r[20]}`);
x = await abrir('HYPE', '15m', 900, 50);
certo('moeda que não existe em lado nenhum', x.oi.fontes.length === 0 && x.oi.falhas.length === 0 && x.r.every((y) => y === null));
falha = 'binance'; x = await abrir('BTC', '15m', 900, 50);
certo('uma bolsa em baixo: soma as outras e diz qual falhou', x.oi.fontes.join() === 'bybit,gate' && x.oi.falhas.join() === 'binance' && x.r[20] === 700);
x = await abrir('BTC', '15m', 900, 50, true);
certo('só a Binance, e em baixo: sem valores e com a falha', x.oi.fontes.length === 0 && x.oi.falhas.join() === 'binance');
certo('contagem até ao funding', contagem(8073e3) === '02:14:33' && contagem(-5) === '00:00:00' && contagem(36e6) === '10:00:00');
fim();
