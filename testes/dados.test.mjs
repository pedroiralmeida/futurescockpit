// Números das bolsas que enganavam: somas que a Gate dá a zero, liquidações gravadas a dobrar, uma bolsa que não responde, ações com a sigla de uma moeda, moedas com outro nome, preços
// parados e o VWAP com a âncora fora do ecrã. As respostas são como as verdadeiras, vistas na revisão de janeiro de 2027.   node testes/dados.test.mjs
import { certo, perto, fim } from './base.mjs';
globalThis.document = { documentElement: {}, hidden: false, addEventListener() {} }; globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#000' }); const sI = globalThis.setInterval; globalThis.setInterval = (f, t) => { const i = sI(f, t); i.unref?.(); return i; };
// Uma base de dados do browser em memória, só com o que o js/liq-gravadas.js usa dela
const guardados = new Map(), chave = (k) => JSON.stringify(k), pedidoBD = (f) => { const r = {}; queueMicrotask(() => { r.result = f(); r.onsuccess?.(); }); return r; };
const loja = { get: (k) => pedidoBD(() => structuredClone(guardados.get(chave(k)))), put: (v) => pedidoBD(() => guardados.set(chave([v.moeda, v.bolsa, v.dia]), structuredClone(v))), getAllKeys: () => pedidoBD(() => [...guardados.keys()].map((k) => JSON.parse(k))), delete: (k) => pedidoBD(() => guardados.delete(chave(k))),
  getAll: ([a, b]) => pedidoBD(() => [...guardados.values()].filter((v) => v.moeda === a[0] && v.bolsa === a[1] && v.dia >= a[2] && v.dia <= b[2]).map((v) => structuredClone(v))) };
globalThis.IDBKeyRange = { bound: (a, b) => [a, b] }; globalThis.indexedDB = { open: () => { const r = {}; queueMicrotask(() => { r.result = { createObjectStore() {}, transaction: () => ({ objectStore: () => loja }) }; r.onsuccess?.(); }); return r; } };
const real = Date.now; let salto = 0; Date.now = () => real() + salto;
const M = await import('../js/mercado.js'), { Liquidacoes } = await import('../js/liquidacoes.js'), { lerGravadas } = await import('../js/liq-gravadas.js'), { OpenInterest } = await import('../js/oi.js'), { seguirFunding } = await import('../js/funding.js'), { casar } = await import('../js/capitalizacao.js'), { Desenhos } = await import('../js/desenhos.js'), { vwap } = await import('../js/calculos.js');
const S = { '1m': 60, '5m': 300, '5min': 300, '15m': 900, '15min': 900, '30m': 1800, '1h': 3600, '4h': 14400, '12h': 43200, '1d': 86400 }, dar = (d, status = 200) => ({ ok: status < 400, status, json: async () => d }), pontos = (de, ate, p, f) => { const r = []; for (let t = Math.ceil(de / p) * p; t <= Math.min(ate, Date.now() / 1000); t += p) r.push(f(t)); return r; };
const rede = (f) => { globalThis.fetch = async (url) => { const u = new URL(url); return f(u, Object.fromEntries(u.searchParams)); }; }, agora = Math.floor(Date.now() / 1000), somar = (v) => v.reduce((s, x) => s + x.longs + x.shorts, 0);

console.log('Liquidações da Gate');
const dia = Math.floor(agora / 86400) * 86400 - 20 * 86400; // por cada 5 minutos 1000 $, e as somas grandes a zero, como as da BTC de 9 de dezembro de 2026 (foram 25 milhões)
rede((u, q) => (u.pathname.includes('/contracts/') ? dar({ name: 'BTC_USDT', quanto_multiplier: '0.0001' }) : !u.pathname.endsWith('contract_stats') ? dar([]) : dar(pontos(+q.from, Infinity, S[q.interval], (time) => ({ time, long_liq_usd: S[q.interval] > 900 ? 0 : S[q.interval] / 0.3, short_liq_usd: 0 })).slice(0, +q.limit))));
for (const [nome, s] of [['1D', 86400], ['4h', 14400], ['1h', 3600]]) { const l = new Liquidacoes('BTC', { bolsas: ['gate'] }); await l.historia(dia, s, dia + 2 * 86400); const v = l.porVela(Array.from({ length: (2 * 86400) / s }, (_, i) => ({ t: dia + i * s })), s); certo(`velas de ${nome}: cada uma tem o que se liquidou nela`, v.every((x) => perto(x.longs, s / 0.3, 1e-6)), v.slice(0, 3).map((x) => x.longs)); }
const hora = Math.floor(agora / 3600) * 3600 - 30 * 86400, todas = Array.from({ length: 4800 }, (_, i) => ({ contract: 'BTC_USDT', time: hora + Math.floor(i * 0.75), size: i % 3 ? '100' : '-100', order_size: i % 3 ? '-100' : '100', order_price: String(50000 + (i % 977)) })); let n = 0;
rede((u, q) => (u.pathname.includes('/contracts/') ? dar({ name: 'BTC_USDT', quanto_multiplier: '0.0001' }) : (n++, dar(todas.filter((x) => x.time >= q.from && x.time <= q.to).reverse().slice(0, +q.limit))))); // mil por pedido, no máximo, e são as mais recentes
{ const l = new Liquidacoes('BTC', { bolsas: ['gate'] }); await l.historia(hora, 60, hora + 3600); const v = l.porVela(Array.from({ length: 60 }, (_, i) => ({ t: hora + i * 60 })), 60); certo('uma hora com 4800 liquidações, em velas de um minuto: contam todas', perto(somar(v), todas.reduce((t, x) => t + 0.01 * x.order_price, 0), 1e-3) && v.every((x) => x.longs + x.shorts > 0) && n <= 7, [somar(v), n]); }

console.log('O que se viu em direto e ficou gravado');
salto = Math.floor(real() / 3600e3) * 3600e3 + 20000 - real(); const t0 = Date.now(), liq = new Liquidacoes('BTC', { bolsas: ['binance'], guarda: true }); liq.ligou('binance');
for (let s = 5; s <= 600; s += 5) { salto += 5000; liq.juntar([{ t: Date.now() - 1, bolsa: 'binance', simbolo: 'BTCUSDT', lado: 'long', preco: 50000, valor: 1000 }]); if (s % 60 === 0) await liq.guardar(); } // abre-se aos 20 segundos de um minuto, e grava-se de minuto a minuto
certo('cada liquidação conta uma vez', perto((await lerGravadas('BTC', ['binance'], t0 - 60000, Date.now() + 60000)).minutos.reduce((x, m) => x + m.longs, 0), 120000), (await lerGravadas('BTC', ['binance'], t0 - 60000, Date.now() + 60000)).minutos.map((m) => m.longs));
salto = Math.ceil(Date.now() / 3600e3) * 3600e3 + 5000 - real(); const abre = (m) => { const l = new Liquidacoes(m, { bolsas: ['binance'], guarda: true }); l.ligou('binance'); return l; }, viu = (l, valor) => l.juntar([{ t: Date.now(), bolsa: 'binance', lado: 'short', preco: 1, valor }]), ficou = async (m) => (await lerGravadas(m, ['binance'], Date.now() - 120000, Date.now() + 60000)).minutos.map((x) => x.shorts).join();
const a1 = abre('ETH'); salto += 5000; viu(a1, 300); salto += 5000; await a1.guardar(); salto += 15000; const a2 = abre('ETH'); salto += 10000; viu(a2, 50); salto += 9000; await a2.guardar(); certo('  fechar e reabrir a app no mesmo minuto: somam-se os dois bocados', (await ficou('ETH')) === '350', await ficou('ETH'));
const [x1, x2] = [abre('SOL'), abre('SOL')]; salto += 5000; viu(x1, 70); viu(x2, 70); salto += 5000; await x1.guardar(); await x2.guardar(); certo('  duas janelas abertas ao mesmo tempo: conta uma vez', (await ficou('SOL')) === '70', await ficou('SOL')); salto = 0;

console.log('Open interest, com uma bolsa que não responde ao abrir');
let fora = 0; for (const m of ['BTC', 'LTC', 'ETH', 'PURR', 'CAT']) if (m !== 'PURR') M.moedas.set(m, { moeda: m, px: 50000, futuros: { s: `${m}USDT`, e: 1 } }); else M.moedas.set(m, { moeda: m, px: 0.077, hyperliquid: { s: 'PURR', e: 1 } });
const ACOES = { bybit: ['PURRUSDT', 'ONUSDT'], gate: ['PURR_USDT', 'CAT_USDT'], okx: ['PURR-USDT-SWAP', 'BB-USDT-SWAP'] }; // há ações com a sigla de uma moeda: cada bolsa diz o que são
const bolsas = (u, q) => {
  if (u.host === 'fapi.binance.com') return dar(u.pathname.endsWith('openInterest') ? { openInterest: '1000' } : pontos(q.startTime / 1000, q.endTime / 1000, S[q.period], (t) => ({ timestamp: t * 1000, sumOpenInterest: '1000' })));
  if (u.host === 'api.bybit.com') { if (fora > 0) { fora--; throw new TypeError('Failed to fetch'); } if (!/^(BTC|LTC|ETH|PURR|ON|1000CAT)USDT$/.test(q.symbol)) return dar({ retCode: 10001, result: {} }); if (u.pathname.endsWith('instruments-info')) return dar({ retCode: 0, result: { list: [{ symbolType: ACOES.bybit.includes(q.symbol) ? 'stock' : '' }] } });
    return dar({ retCode: 0, result: { list: u.pathname.endsWith('tickers') ? [{ openInterest: '600', singleOpenInterest: '300' }] : pontos(q.startTime / 1000, q.endTime / 1000, S[q.intervalTime], (t) => ({ timestamp: String(t * 1000), openInterest: '600' })) } }); }
  if (u.host === 'www.okx.com') return dar({ code: '0', data: /instruments$/.test(u.pathname) ? [{ instId: q.instId, ctVal: '1', ctMult: '1', instCategory: ACOES.okx.includes(q.instId) ? '3' : '1' }] : [] });
  const c = u.pathname.match(/contracts\/(.+)$/)?.[1]; if (c) return dar({ name: c, quanto_multiplier: '0.0001', contract_type: ACOES.gate.includes(c) ? 'stocks' : '' }); if (u.pathname.endsWith('tickers')) return dar([{ total_size: '4000000', quanto_multiplier: '0.0001' }]); if (!u.pathname.endsWith('contract_stats')) return dar([]);
  return dar(pontos(+q.from, Infinity, S[q.interval], (time) => ({ time, open_interest_usd: 400 * 50000, mark_price: 50000 })).slice(0, +q.limit));
}; rede(bolsas);
const oi = async (m, ja) => { const v = Array.from({ length: 30 }, (_, i) => ({ t: Math.floor(agora / 900) * 900 - (29 - i) * 900 })), o = ja || new OpenInterest(m, '15m', false); if (!ja) { await o.carregar(v[0].t, v.at(-1).t + 900); await o.atualizar(); } return [o, o.fontes.join('+'), o.velas(v, 900)]; };
fora = 1; let [o, quais, k] = await oi('BTC'); certo('um pedido que falha repete-se, e a soma vem inteira', quais === 'binance+bybit+gate' && perto(k.at(-1).c, 1500), [quais, k.at(-1)?.c]);
fora = 12; [o, quais, k] = await oi('LTC'); const aoAbrir = k.at(-1).c; certo('se falhar mais tempo, diz-se que falta', quais === 'binance+gate' && o.falhas.join() === 'bybit', [quais, o.falhas]); fora = 0; for (let i = 0; i < 4; i++) { salto += 30000; await o.atualizar(); }
[o, quais, k] = await oi('LTC', o); certo('  e entra quando voltar, com a história toda e sem um salto', aoAbrir === 1200 && quais === 'binance+bybit+gate' && !o.falhas.length && perto(k.at(-1).c, 1500) && k.slice(1).every((x) => x && perto(x.o, x.c)), [aoAbrir, quais, k.at(-1)]); salto = 0;

console.log('Ações com a sigla de uma moeda');
[, quais] = await oi('PURR'); certo('a PURR da Bybit e da Gate são ações, não entram no open interest', quais === '', quais); [, quais] = await oi('CAT'); certo('  a CAT: fica a Binance e a 1000CAT da Bybit, sem a ação da Gate', quais === 'binance+bybit', quais);
for (const [m, b, sim] of [['PURR', 'Gate', false], ['CAT', 'Gate', false], ['BB', 'Okx', false], ['BB', 'Gate', true], ['BTC', 'Okx', true]]) certo(`  liquidações da ${m} na ${b}: ${sim ? 'é a moeda' : 'é uma ação, não conta'}`, !!(await new Liquidacoes(m)[`contrato${b}`]()) === sim);
const LA = new Set(['BTC_USDT', '1000BONK_USDT', 'TRUMPOFFICIAL_USDT', 'PUMPFUN_USDT', 'FILECOIN_USDT']); // como se chamam os contratos da MEXC
globalThis.WebSocket = class {
  constructor(url) { Object.assign(this, { url, readyState: 0 }); globalThis.ws = this; setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 1); }
  send(m) { const { method, param } = JSON.parse(m), s = param?.symbol; if (!this.url.includes('mexc') || !method?.startsWith('sub.')) return; const r = !LA.has(s) ? { channel: 'rs.error', data: `Contract [${s}] not exists` } : method === 'sub.ticker' ? { channel: 'push.ticker', symbol: s, data: { fundingRate: 0.0001 } } : { channel: 'push.funding.rate', symbol: s, data: { rate: 0.0001, nextSettleTime: Date.now() + 3600e3 } }; setTimeout(() => this.onmessage?.({ data: JSON.stringify(r) }), 1); }
  close() { this.readyState = 3; }
};
{ const l = new Liquidacoes('ON', { bolsas: ['bybit'] }); l.seguir(); await new Promise((ok) => setTimeout(ok, 60)); globalThis.ws.onmessage({ data: JSON.stringify({ topic: 'allLiquidation.ONUSDT', data: [{ T: Date.now(), s: 'ONUSDT', S: 'Buy', v: '10', p: '65.2' }] }) }); certo('  as da ação ON, que a Bybit manda em direto, não entram', l.eventos.length === 0, l.eventos); l.parar(); }

console.log('Moedas com outro nome');
const mexc = (m) => new Promise((ok) => { let u = null; const larga = seguirFunding(m, (d) => { u = d.mexc; }); setTimeout(() => { larga(); ok(u); }, 60); });
for (const m of ['BTC', 'BONK', 'TRUMP', 'PUMP', 'FIL']) certo(`${m}: a MEXC tem-na, com o nome que for`, (await mexc(m))?.taxa === 0.0001); certo('  e uma que ela não tem continua a não ter', (await mexc('PURR')) === false);
const lista = [['BTC', 88000, 1.7e12, 'bitcoin'], ['PROS', 0.54, 73e6, 'pharos-network'], ['ONE', 0.1, 59e6, 'cross-2'], ['ONE', 0.003, 45e6, 'harmony'], ['RAY', 1.18, 320e6, 'raydium']], c = casar([['BTC', 88010], ['PHAROS', 0.541], ['CROSS', 0.0999], ['RAYSOL', 1.18], ['NADA', 0.54]].map(([moeda, px]) => ({ moeda, px })), lista);
certo('a PHAROS e a CROSS, que no CoinGecko têm outra sigla, ligam-se pelo nome e pelo preço', perto(c.PHAROS, 73e6 / 0.54) && perto(c.CROSS, 59e7) && perto(c.RAYSOL, 320e6 / 1.18) && !c.NADA && Object.keys(c).length === 4, c);

console.log('Preços parados');
const ontem = { symbol: 'PROSUSDT', priceChangePercent: '-25.896', lastPrice: '0.0372', quoteVolume: '112537.9', closeTime: Date.now() - 18 * 864e5 }, RAY = { ...ontem, symbol: 'RAYUSDT', lastPrice: '1.1839', closeTime: Date.now() - 500 };
rede((u, q) => { const d = { PROSUSDT: ontem, RAYUSDT: RAY }[q.symbol]; return dar(d, d ? 200 : 400); }); for (const m of ['PROS', 'RAY', 'CRO']) await M.garantirMoeda(m);
certo('uma moeda que já saiu da Binance à vista não fica com o último preço, nem com gráfico', M.precoDaLista('PROS') === undefined && !(M.dadosDe('PROS')?.px > 0) && M.fonteDe('PROS') === null, M.dadosDe('PROS')); certo('  uma que lá se negoceia continua, e uma que nunca lá esteve também não tem', M.precoDaLista('RAY') === 1.1839 && M.fonteDe('RAY')?.fonte === 'vista' && M.fonteDe('CRO') === null);
let ha = ['BTC', 'XPTO']; const simb = (b) => ({ symbol: `${b}USDT`, baseAsset: b, quoteAsset: 'USDT', contractType: 'PERPETUAL', status: 'TRADING', underlyingType: 'COIN', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }] });
rede((u) => dar(u.pathname.includes('exchangeInfo') ? { symbols: ['BTC', 'XPTO'].map(simb) } : u.pathname.includes('ticker/24hr') ? ha.map((b) => ({ symbol: `${b}USDT`, lastPrice: '5', priceChangePercent: '80', quoteVolume: '90000000' })) : [{ universe: [] }, []])); await M.atualizarLista(); const havia = M.moedas.get('XPTO')?.px; ha = ['BTC']; for (let i = 0; i < 3; i++) { salto += 864e5; await M.atualizarLista(); }
certo('uma que sai dos futuros com a app aberta sai também da lista', havia === 5 && !(M.moedas.get('XPTO')?.px > 0) && M.moedas.get('BTC')?.px === 5, [havia, M.moedas.get('XPTO')]); salto = 0;

console.log('VWAP com a âncora antes das velas carregadas');
// 100 dias de preços inventados, minuto a minuto. A bolsa a fingir dá as velas do tamanho que se pedir.
let semente = 11; const r = () => (semente = (semente * 16807) % 2147483647) / 2147483647 - 0.5, fimT = Math.floor(real() / 86400e3) * 86400, ini = fimT - 100 * 86400, N = 100 * 1440, mins = new Float64Array(N * 5);
for (let i = 0, p = 100; i < N; i++) { const a = p, b = p * (1 + r() * 0.002), d = p * (1 + r() * 0.002), e = (p *= 1 + r() * 0.0016); mins.set([a, Math.max(a, b, d, e), Math.min(a, b, d, e), e, 50 + 100 * Math.abs(r())], i * 5); }
const vela = (t, s) => { let y = null; for (let i = Math.max(0, (t - ini) / 60); i < Math.min(N, (t + s - ini) / 60); i++) { const [a, h, l, e, v] = mins.subarray(i * 5, i * 5 + 5); if (!y) y = [t * 1000, a, h, l, e, v, 0, 0, 0, v / 2]; else { y[2] = Math.max(y[2], h); y[3] = Math.min(y[3], l); y[4] = e; y[5] += v; y[9] += v / 2; } } return y; };
rede((u, q) => { const s = S[q.interval], v = []; for (let t = Math.max(Math.ceil(+(q.startTime ?? 0) / 1000 / s) * s, ini); t <= Math.min(+(q.endTime ?? Infinity) / 1000, fimT - 1) && v.length < +q.limit; t += s) v.push(vela(t, s)); return dar(v); }); M.moedas.set('BTC', { moeda: 'BTC', px: 100, futuros: { s: 'BTCUSDT', e: 1 } });
for (const [tf, dias] of [['15m', 14], ['15m', 90], ['1h', 95], ['1m', 3]]) for (const lado of ['h', 'l']) {
  const s = S[tf], v = []; for (let t = ini; t < fimT; t += s) { const y = vela(t, s); v.push({ t, o: y[1], h: y[2], l: y[3], c: y[4], v: y[5], vc: y[9] }); }
  const g = { chart: { subscribeCrosshairMove() {}, timeScale: () => ({}) }, tela: { addEventListener() {} }, series: { preco: null }, velas: v.slice(-1000), versao: 1, moeda: 'BTC', tf, casas: 2, posicaoDe(x) { return Math.floor((x - this.velas[0].t) / s); } }, d = new Desenhos(g, { prefs: () => ({}) }), t = Math.floor((fimT - dias * 86400 + 15300) / s) * s, x = { id: 'v', moeda: 'BTC', tipo: 'vwap', fonte: lado, a: { t, p: 1, s, lado } };
  d.contaVwap(x); for (let i = 0; i < 300 && !d.contaVwap(x); i++) await new Promise((ok) => setTimeout(ok, 5)); const linha = d.contaVwap(x)?.linha || [], devia = vwap(v, lado, (t - ini) / s).slice(-linha.length), pior = Math.max(...linha.map((y, i) => Math.abs(y / devia[i] - 1)));
  certo(`velas de ${tf}, âncora há ${dias} dias, ${lado === 'h' ? 'High' : 'Low'}: a mesma linha que se estivesse no ecrã`, linha.length > 0 && pior < 1e-9, `${(pior * 100).toFixed(3)} % ao lado`);
}
fim(); setTimeout(() => process.exit(process.exitCode || 0), 50);
