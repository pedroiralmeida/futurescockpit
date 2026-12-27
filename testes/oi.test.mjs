// Open interest: contas e pedidos, com as três bolsas a fingir
import { deflateRawSync } from 'node:zlib';
import { certo, perto, fim } from './base.mjs';
import { OpenInterest } from '../js/oi.js';
import { acertoDaHora } from '../js/oi-antigo.js';
import { contagem } from '../js/funding.js';
import { moedas } from '../js/mercado.js';

const agora = Math.floor(Date.now() / 1000), pedidos = [];
let falha = '';
moedas.set('BTC', { moeda: 'BTC', futuros: { s: 'BTCUSDT', e: 1 } }); moedas.set('PEPE', { moeda: 'PEPE', futuros: { s: '1000PEPEUSDT', e: 1000 } }); moedas.set('HYPE', { moeda: 'HYPE' });
const S = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '5min': 300, '15min': 900 };
// Binance: 1000 + horas do instante; Bybit conta os dois lados (2 × 500); Gate também (2 × 200)
const bin = (t) => 1000 + (t / 3600) % 24;
// Os ficheiros diários da Binance: um zip com um CSV. atraso: segundos a menos na hora de cada linha, como acontece em alguns.
const preco = (t) => 50000 + 900 * Math.sin(t / 5000) + 300 * Math.sin(t / 700), nasceBinance = { BTCUSDT: 0, NOVAUSDT: agora - 60 * 86400 };
let atraso = 0;
function zip(texto) {
  const dados = deflateRawSync(Buffer.from(texto)), nome = Buffer.from('x.csv'), l = Buffer.alloc(30), c = Buffer.alloc(46), f = Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(dados.length, 18); l.writeUInt16LE(nome.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(dados.length, 20); c.writeUInt16LE(nome.length, 28);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(1, 10); f.writeUInt32LE(30 + nome.length + dados.length, 16);
  return Buffer.concat([l, nome, dados, c, nome, f]);
}
function ficheiro(caminho) {
  const [, s, dia] = caminho.match(/\/(\w+)-metrics-(\d{4}-\d\d-\d\d)\.zip$/), ini = Date.parse(dia + 'T00:00:00Z') / 1000, ls = [];
  if (!(s in nasceBinance) || ini + 86400 < nasceBinance[s]) return null;
  for (let t = ini; t < ini + 86400; t += 300) { const v = t + atraso; if (v >= nasceBinance[s]) ls.push([new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' '), s, bin(v).toFixed(8), (bin(v) * preco(v)).toFixed(8), '1', '1', '1', '1'].join()); }
  ls.sort((a, b) => (a.slice(14, 16) < b.slice(14, 16) ? -1 : 1)); // fora de ordem, como alguns dos verdadeiros
  return zip(['create_time,symbol,sum_open_interest,sum_open_interest_value,a,b,c,d', ...ls, ''].join('\n'));
}
globalThis.fetch = async (url) => {
  const u = new URL(url), q = Object.fromEntries(u.searchParams); pedidos.push([u.host, u.pathname, q]);
  const dar = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });
  if (falha && u.host.includes(falha)) return dar({}, 451);
  if (u.host === 'data.binance.vision') { const z = ficheiro(u.pathname); return z ? { ok: true, status: 200, arrayBuffer: async () => z.buffer.slice(z.byteOffset, z.byteOffset + z.length) } : dar({}, 404); }
  if (u.host === 'fapi.binance.com') {
    if (u.pathname.endsWith('/openInterest')) return dar({ openInterest: '1111' });
    const p = S[q.period], r = []; for (let t = Math.ceil(q.startTime / 1000 / p) * p; t <= q.endTime / 1000; t += p) r.push({ timestamp: t * 1000, sumOpenInterest: String(bin(t)) });
    certo('Binance: no máximo 500 pontos por pedido e nunca mais de 30 dias', r.length <= 500 && q.startTime / 1000 >= agora - 30 * 86400, `${r.length}`);
    return dar(r);
  }
  if (u.host === 'api.bybit.com') {
    if (!['BTCUSDT', '1000PEPEUSDT', 'NOVAUSDT'].includes(q.symbol)) return dar({ retCode: 10001, result: {} });
    if (u.pathname.endsWith('tickers')) return dar({ retCode: 0, result: { list: [{ openInterest: '1000', singleOpenInterest: '500' }] } });
    const p = S[q.intervalTime], r = []; for (let t = Math.ceil(q.startTime / 1000 / p) * p; t <= q.endTime / 1000; t += p) r.unshift({ timestamp: String(t * 1000), openInterest: '1000' });
    certo('Bybit: no máximo 200 pontos por pedido', r.length <= 200);
    return dar({ retCode: 0, result: { list: r } });
  }
  if (q.contract === 'HYPE_USDT') return dar({ label: 'CONTRACT_NOT_FOUND' }, 400);
  if (q.from < agora - 180 * 86400) { certo('Gate: nunca se lhe pede mais de 180 dias', false, q.from); return dar({ label: 'INVALID_PARAM_VALUE' }, 400); }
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

// ---------- Para trás dos 30 dias ----------
falha = '';
moedas.set('NOVA', { moeda: 'NOVA', futuros: { s: 'NOVAUSDT', e: 1 } });
const recuarTudo = async (y, aberturas) => { let n = 0; for (let antes = Infinity; y.oi.de > y.v[0].t && y.oi.de < antes && n < 100; n++) { antes = y.oi.de; await y.oi.recuar(y.v[0].t, aberturas); } y.k = y.oi.velas(y.v, y.v[1].t - y.v[0].t); return n; };
const em = (y, dias) => y.k[y.v.findIndex((v) => v.t >= agora - dias * 86400)], tEm = (y, dias) => y.v.find((v) => v.t >= agora - dias * 86400).t;
x = await abrir('BTC', '4h', 14400, 2000); let recente = JSON.stringify(x.k.slice(-170)), voltas = await recuarTudo(x);
certo('recua até à primeira vela, aos troços', x.oi.de <= x.v[0].t && voltas > 3, voltas);
certo('  sem mexer no que já lá estava dos últimos 30 dias', JSON.stringify(x.k.slice(-170)) === recente);
certo('  há 100 dias soma as três', perto(em(x, 100).c, bin(tEm(x, 100) + 14400) + 700), JSON.stringify(em(x, 100)));
certo('  no sítio onde os ficheiros se juntam à API não há buraco', x.k.slice(200).every((k) => k), x.k.findIndex((k, i) => i > 200 && !k));
const peso = 1 + 200 / ((1000 + 1023) / 2 + 500), d250 = em(x, 250);
certo('  para lá do que a Gate guarda, conta com o peso que ela tinha, e diz que é uma estimativa', Math.abs(d250.c / ((bin(tEm(x, 250) + 14400) + 500) * peso) - 1) < 0.005 && x.oi.quais(tEm(x, 250)).estimado && x.oi.quais(tEm(x, 250)).tem.join() === 'binance,bybit' && !x.oi.quais(tEm(x, 100)).estimado, JSON.stringify([d250, x.oi.pesos]));
certo('  sem saltos: nenhuma vela mexe mais do que o normal', x.k.slice(10).every((k) => Math.abs(k.c / k.o - 1) < 0.03), Math.max(...x.k.slice(10).map((k) => Math.abs(k.c / k.o - 1))));
x = await abrir('NOVA', '4h', 14400, 900); await recuarTudo(x);
certo('moeda que só entrou na Binance há 60 dias: antes disso somam-se as outras duas, sem estimativas', perto(em(x, 90).c, 700) && em(x, 40).c >= 1700 && !x.oi.quais(tEm(x, 90)).estimado && x.oi.quais(tEm(x, 90)).tem.join() === 'bybit,gate', JSON.stringify([em(x, 90), em(x, 40)]));
// Ficheiros com a hora do ponto anterior
for (const [d, nome] of [[300, 'atrasada'], [0, 'certa']]) {
  atraso = d; x = await abrir('BTC', '15m', 900, 4000, true); const ab = new Map(x.v.map((v) => [v.t, preco(v.t)])); await recuarTudo(x, ab);
  certo(`ficheiros com a hora ${nome}: cada ponto fica no sítio`, perto(em(x, 35).c, bin(tEm(x, 35) + 900), 1e-6) && perto(em(x, 40).c, bin(tEm(x, 40) + 900), 1e-6), JSON.stringify([em(x, 35), bin(tEm(x, 35) + 900)]));
}
certo('sem velas que cheguem para comparar, não se mexe na hora', acertoDaHora([[0, 1, 5], [300, 1, 5]], new Map([[0, 5]])) === 0);
// Uma falha a meio: fica por pedir e tenta-se outra vez
x = await abrir('BTC', '4h', 14400, 400, true); const tinha = x.oi.de; falha = 'vision'; let deu = ''; try { await x.oi.recuar(x.v[0].t); } catch (e) { deu = e.message; }
certo('ficheiros em baixo: dá erro e não deixa buraco', deu.includes('451') && x.oi.de === tinha, deu);
falha = ''; await recuarTudo(x); certo('  à segunda, vem tudo', x.k.slice(1).every((k) => k));
x = await abrir('BTC', '1w', 604800, 100, true); await recuarTudo(x); certo('velas de uma semana, dois anos para trás', x.k.slice(1).every((k) => k && k.h >= k.l));
certo('contagem até ao funding', contagem(8073e3) === '02:14:33' && contagem(-5) === '00:00:00' && contagem(36e6) === '10:00:00');

// Um trade que já fechou: pede-se logo o tempo dele, mesmo que seja de há mais de 30 dias
{
  const de = Math.floor((agora - 75 * 86400) / 900) * 900, v = Array.from({ length: 96 }, (_, i) => ({ t: de + i * 900, o: preco(de + i * 900) })), ate = de + 96 * 900;
  const oi = new OpenInterest('BTC', '15m', false, true); pedidos.length = 0; await oi.carregar(de, ate, new Map(v.map((x) => [x.t, x.o]))); const r = oi.velas(v, 900);
  certo('um trade de há 75 dias: três bolsas, com as velas todas', oi.fontes.join() === 'binance,bybit,gate' && r.every(Boolean), `${oi.fontes} ${r.filter(Boolean).length}`);
  const dias = pedidos.filter((x) => x[0] === 'data.binance.vision').length; certo('  só os ficheiros desses dias', dias >= 1 && dias <= 3, dias);
  const agoraNao = new OpenInterest('BTC', '15m'); pedidos.length = 0; await agoraNao.carregar(de, ate); certo('  no gráfico de agora, esse tempo só vem ao recuar', pedidos.length === 0);
}
fim();
