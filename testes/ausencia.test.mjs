// Dias ou meses sem abrir a app, com uma posição aberta: o que ela conclui pelas velas de cada corretora tem de ser o que teria acontecido se nunca
// se tivesse deixado de olhar. O preço anda ao acaso, minuto a minuto, e cada corretora a fingir tem os limites da verdadeira: quantas velas dá de
// cada vez e, na Hyperliquid, só as últimas 5000 de cada tamanho.
//   SEMENTE=5 CASOS=500 node testes/ausencia.test.mjs   corre outras
import { certo, fim } from './base.mjs';
const SEMENTE = Number(process.env.SEMENTE || 1), CASOS = Number(process.env.CASOS || 120);
const K = await import('../js/corretoras.js'), L = await import('../js/loja.js'), C = await import('../js/conta.js'), { velasDaPosicao } = await import('../js/vigia.js'), { moedas } = await import('../js/mercado.js');
let s0 = SEMENTE * 7919 + 13; const ao = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647, entre = (a, b) => a + (b - a) * ao();
const m = { s: 'SOL', lev: 20, mm: 0.025 }; K.usarMercados({ corretoras: { hyperliquid: { SOL: m }, bitstamp: { SOL: { ...m, s: 'solusd-perp' } }, kraken: { SOL: m }, okx: { SOL: m }, lighter: { SOL: { ...m, id: 1 } }, aster: { SOL: m } } });
let agora = 0; Date.now = () => agora * 1000;
let caminho, t0; // caminho: por minuto, [o, h, l, c]
const SEG = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '4H': 14400, '1H': 3600 };
const junta = (t, s, k = 1) => { let o, h = -Infinity, l = Infinity, c; for (let i = Math.max(0, (t - t0) / 60); i < (t - t0 + s) / 60 && i < caminho.length; i++) { const x = caminho[i]; if (t0 + i * 60 > agora) break; o ??= x[0]; h = Math.max(h, x[1]); l = Math.min(l, x[2]); c = x[3]; } return o === undefined ? null : [o * k, h * k, l * k, c * k]; };
const lista = (de, ate, s, max, k, guarda = Infinity, ultimas = false) => { let v = []; for (let t = Math.max(Math.ceil(de / s) * s, Math.ceil(t0 / s) * s, Math.floor(agora / s) * s - (guarda - 1) * s); t <= ate && t <= agora; t += s) { const x = junta(t, s, k); if (x) v.push([t, ...x]); if (!ultimas && v.length >= max) break; } return ultimas ? v.slice(-max) : v; };
globalThis.fetch = async (u, o = {}) => {
  const U = new URL(u), q = U.searchParams, b = o.body && JSON.parse(o.body), h = U.hostname; let r;
  if (h.includes('hyperliquid')) r = lista(b.req.startTime / 1000, b.req.endTime / 1000, SEG[b.req.interval], 5000, 1, 5000).map(([t, o, h, l, c]) => ({ t: t * 1000, o, h, l, c, v: 1 }));
  else if (h.includes('bitstamp')) r = { data: { ohlc: lista(+q.get('start'), +q.get('end'), +q.get('step'), +q.get('limit'), 1).map(([t, open, high, low, close]) => ({ timestamp: t, open, high, low, close })) } };
  else if (h.includes('okx')) r = { data: lista((+q.get('before') + 1) / 1000, (+q.get('after') - 1) / 1000, SEG[q.get('bar')], 100, 1, Infinity, true).reverse().map((x) => [x[0] * 1000, ...x.slice(1)]) };
  else if (h.includes('zklighter')) r = { c: lista(+q.get('start_timestamp') / 1000, +q.get('end_timestamp') / 1000, SEG[q.get('resolution')], 500, 1, Infinity, true).map(([t, o, h, l, c]) => ({ t: t * 1000, o, h, l, c })) };
  else r = lista(+q.get('startTime') / 1000, (+q.get('endTime') || agora * 1000) / 1000, SEG[q.get('interval')], +q.get('limit'), h.includes('aster') ? 1 : 1.0015).map((x) => [x[0] * 1000, ...x.slice(1), 1, 0, 0, 0, 1]);
  return { ok: true, status: 200, json: async () => r, headers: new Map() };
};
moedas.set('SOL', { moeda: 'SOL', px: 100, t: Infinity, futuros: { s: 'SOLUSDT', e: 1 } });
const conta = { igual: 0, pior: 0, mal: 0 }, maus = [], livro = (x) => ({ compras: [[x * 0.99999, 1e7]], vendas: [[x * 1.00001, 1e7]] });
for (let k = 0; k < CASOS; k++) {
  const dias = [0.3, 2, 3.2, 3.6, 4.1, 5, 12, 18, 20, 30, 45, 55, 61, 90][Math.floor(ao() * 14)], corretora = ['hyperliquid', 'hyperliquid', 'hyperliquid', 'bitstamp', 'kraken', 'okx', 'lighter', 'aster'][Math.floor(ao() * 8)], n = Math.round(dias * 1440) + 200;
  t0 = Math.floor((1790000000 + Math.floor(ao() * 5e6)) / 60) * 60; let p = 100; const vol = entre(0.0003, 0.0012); caminho = [];
  for (let i = 0; i < n; i++) { const o = p; let h = p, l = p; for (let j = 0; j < 4; j++) { p *= 1 + vol * (ao() - 0.5) * 2; h = Math.max(h, p); l = Math.min(l, p); } if (ao() < 0.0008) { if (ao() < .5) h *= 1 + entre(0, .05); else l *= 1 - entre(0, .05); } caminho.push([o, h, l, p]); }
  const i0 = 60 + Math.floor(ao() * 60), abre = t0 + i0 * 60 + Math.floor(ao() * 50); agora = abre; L.receberTudo(null); L.mudarSaldos({ [corretora]: 1000 }); const px = caminho[i0][0], lado = ao() < .5 ? 'long' : 'short', s = lado === 'long' ? 1 : -1;
  const stop = px * (1 - s * entre(.004, .12)), alvo = ao() < .85 ? px * (1 + s * entre(.004, .15)) : 0; let pos;
  try { pos = C.abrirMercado({ moeda: 'SOL', lado, corretora, valor: 500, alav: 3, stop, alvo }, livro(px)); } catch { continue; }
  // Olhou-se até um bocadinho depois de abrir; volta-se no fim do caminho
  const visto = abre + Math.floor(ao() * 90); agora = t0 + (n - 1) * 60 + 30;
  // A verdade: minuto a minuto, desde a primeira vela inteira depois de abrir
  let certo = null; for (let i = Math.ceil((abre - t0) / 60); i < n && !certo; i++) { const [, h, l] = caminho[i], tocaS = s > 0 ? l <= stop : h >= stop, tocaA = alvo && (s > 0 ? h >= alvo : l <= alvo); if (tocaS || tocaA) certo = { que: tocaS ? 'stop' : 'alvo', t: t0 + i * 60, os2: tocaS && tocaA }; }
  const v = await velasDaPosicao(corretora, 'SOL', visto, agora, caminho.at(-1)[3], agora); C.recuperar('SOL', v, corretora); const f = L.estado.sim.posicoes[pos.id], teve = f.estado === 'fechada' ? { que: f.motivo, t: f.fechada / 1000 } : null;
  const larga = v.length > 2 ? Math.max(v.at(-2).t - v.at(-3).t, 60) : 60;
  if ((!certo && !teve) || (certo && teve && certo.que === teve.que && Math.abs(certo.t - teve.t) <= larga)) conta.igual++;
  else if (teve?.que === 'stop' && certo?.que === 'alvo' && Math.abs(certo.t - teve.t) <= larga) conta.pior++; // na mesma vela larga tocou nos dois: conta-se o stop
  else { conta.mal++; maus.push({ k, dias, corretora, lado, larga, certo: certo && { ...certo, ha: ((certo.t - abre) / 3600).toFixed(2) + ' h' }, teve: teve && { ...teve, ha: ((teve.t - abre) / 3600).toFixed(2) + ' h' }, primeira: v[0] ? v[0].t - visto : 'sem velas', n: v.length }); }
}
certo(`${conta.igual + conta.pior} ausências de 7 horas a 3 meses, em seis corretoras: acabaram como se se tivesse estado sempre a olhar`, !conta.mal && conta.igual > CASOS * 0.9, [conta, maus.slice(0, 3)]);
fim();
