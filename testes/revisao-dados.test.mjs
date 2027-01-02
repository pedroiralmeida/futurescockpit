// O resto do que a segunda revisão encontrou: a lista das moedas quando uma bolsa passa a recusar a app, o open interest quando uma volta a meio de se recuar, e o que se diz quando um
// "fechar tudo" fica sem resposta. Falhavam quase todos na 1.16.5.   node testes/revisao-dados.test.mjs
import { certo, perto, fim } from './base.mjs';
const real = Date.now, S = { '15m': 900, '15min': 900 }, DIA = 86400, dar = (j, status = 200) => ({ ok: status < 300, status, json: async () => j }), pausa = (ms) => new Promise((ok) => setTimeout(ok, ms)); let salto = 0; Date.now = () => real() + salto;
const M = await import('../js/mercado.js'), { OpenInterest } = await import('../js/oi.js'), L = await import('../js/loja.js'), srv = await import('../js/servidor.js');

console.log('A lista das moedas, atualizada de minuto a minuto');
const TODAS = ['BTC', 'ETH', 'DOGE', 'XYZ']; let naFut = new Set(TODAS), fut = 200, px = 100;
globalThis.fetch = async (u) => { u = String(u);
  if (u.includes('hyperliquid')) { const l = ['BTC', 'ETH', 'XYZ']; return dar([{ universe: l.map((name) => ({ name })) }, l.map(() => ({ markPx: String(px), prevDayPx: '90', dayNtlVlm: '1000' }))]); }
  if (u.includes('fapi.binance')) return fut !== 200 ? dar({}, fut) : dar(u.includes('exchangeInfo') ? { symbols: [...naFut].map((m) => ({ symbol: `${m}USDT`, baseAsset: m, quoteAsset: 'USDT', contractType: 'PERPETUAL', status: 'TRADING', underlyingType: 'COIN', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }] })) } : [...naFut].map((m) => ({ symbol: `${m}USDT`, lastPrice: String(px), priceChangePercent: '1', quoteVolume: '5000' })));
  return dar(TODAS.map((m) => ({ symbol: `${m}USDT`, lastPrice: String(px), openPrice: '99', quoteVolume: '500', closeTime: Date.now() }))); };
async function minutos(n) { const falta = []; for (let i = 1; i <= n; i++) { salto += 60000; px += 0.1; await M.atualizarLista().catch(() => {}); for (const m of TODAS) if (!(M.moedas.get(m)?.px > 0)) falta.push(`${m} ao fim de ${i} min`); } return falta; }
await minutos(2); naFut.delete('XYZ'); localStorage.d = {}; let falta = await minutos(15); certo('uma que sai dos futuros da Binance e continua na Hyperliquid nunca deixa de lá estar, e passa a ter o preço de lá', !falta.length && M.fonteDe('XYZ').fonte === 'hyperliquid' && perto(M.moedas.get('XYZ').px, px), [falta, M.fonteDe('XYZ')?.fonte]);
fut = 403; falta = await minutos(15); certo('a Binance passa a recusar os futuros: a lista não fica vazia nem por um minuto, e os preços vêm da que responde', !falta.length && TODAS.every((m) => M.fonteDe(m).fonte !== 'futuros' && perto(M.moedas.get(m).px, px)), [falta, TODAS.map((m) => M.fonteDe(m)?.fonte)]);

console.log('Open interest: a Gate falhou ao abrir, e volta enquanto se recua no gráfico');
{
  let gateFora = true, lenta = 0; const pontos = (a, b, p, f) => { const r = []; for (let t = Math.ceil(a / p) * p; t <= Math.min(b, Date.now() / 1000); t += p) r.push(f(t)); return r; };
  globalThis.fetch = async (url) => { const u = new URL(url), q = Object.fromEntries(u.searchParams);
    if (u.host === 'api.bybit.com') { if (!u.pathname.endsWith('open-interest')) return dar({ retCode: 0, result: { list: [{ singleOpenInterest: '300', symbolType: '' }] } }); if (lenta) await pausa(lenta); return dar({ retCode: 0, result: { list: pontos(q.startTime / 1000, q.endTime / 1000, S[q.intervalTime], (t) => ({ timestamp: String(t * 1000), singleOpenInterest: '300' })) } }); }
    if (gateFora) throw new TypeError('Failed to fetch'); if (u.pathname.includes('/contracts/')) return dar({ contract_type: '' }); if (u.pathname.endsWith('tickers')) return dar([{ total_size: '400', quanto_multiplier: '1' }]);
    return dar(pontos(+q.from, Infinity, S[q.interval], (time) => ({ time, open_interest_usd: 400, mark_price: 1 })).slice(0, +q.limit)); };
  M.moedas.set('XX', { moeda: 'XX', px: 1, hyperliquid: { s: 'XX', e: 1 } }); const agora = Math.floor(Date.now() / 1000), oi = new OpenInterest('XX', '1h', false); await oi.carregar(agora - 40 * DIA, agora); await oi.atualizar();
  salto += 61000; gateFora = false; lenta = 120; const r = oi.recuar(agora - 45 * DIA); await pausa(20); await oi.atualizar(); await r; lenta = 0; for (const d of [60, 75, 90]) for (let i = 0; i < 3; i++) await oi.recuar(agora - d * DIA); for (let i = 0; i < 3; i++) { salto += 61000; await oi.atualizar(); }
  const v = Array.from({ length: 85 }, (_, i) => ({ t: agora - (agora % DIA) - (85 - i) * DIA })), mal = oi.velas(v, DIA).map((x, i) => (x && perto(x.c, 500, 1e-6) ? null : `há ${85 - i} dias`)).filter(Boolean); certo('a soma tem as duas em todos os dias', oi.fontes.join() === 'bybit,gate' && !mal.length, [oi.fontes, mal]);
}

console.log('Fechar tudo na conta real, com o servidor sem responder');
Object.assign(L.local, { modo: 'real', servidor: { url: 'https://servidor.exemplo', chave: 'x' } }); const st = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => (ms >= 40000 ? 0 : st(() => { salto += ms; f(...a); }, 0));
let pedidos = []; globalThis.fetch = async (u, o = {}) => { if (o.body) pedidos.push(JSON.parse(o.body).pedido); throw new TypeError('Failed to fetch'); }; const erro = async (p) => { try { await p; return ''; } catch (e) { return e.message; } }, P = { corretora: 'kraken', moeda: 'SOL' };
for (const [nome, fracao] of [['tudo', 1], ['metade', 0.5]]) { pedidos = []; const e = await erro(srv.fechar(P, fracao)), um = pedidos[0]; pedidos = []; await erro(srv.fechar(P, fracao)); certo(`fechar ${nome}: o que se diz que acontece ao carregar outra vez é o que acontece`, /pergunto por este pedido em vez de mandar outro/.test(e) === (pedidos[0] === um), e); }
fim(); process.exit();
