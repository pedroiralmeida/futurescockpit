// Em alta: as moedas que mais subiram em 5 dias, com o market cap certo. As bolsas, o CoinGecko e o CoinPaprika são a fingir.
import { certo, perto, fim } from './base.mjs';
import { criarAlta, mexePorDia, OPCOES } from '../js/alta.js';
import { casar, emCirculacao } from '../js/capitalizacao.js';
import { emissor, dormir } from '../js/util.js';

const HORA = 3600, T0 = Math.floor(1798412000 / HORA) * HORA + 1500; // a meio de uma hora qualquer

console.log('O market cap de cada moeda');
// Casos verdadeiros de 27/12/2026
const LISTA = [['btc', 49394, 994016e6], ['aero', 0.406329, 323e6], ['aero', 0.407805, 71e6], ['meta', 4.41, 53e6], ['pepe', 0.0000041, 1700e6], ['ray', 1.328, 356e6], ['beam', 0.00344529, 198e6], ['me', 0.0712, 19e6], ['xai', 0.198801, 29e6], ['usdc', 1, 74000e6], ['semcap', 2, null], ['sempreco', null, 60e6]];
const casa = (moeda, px) => { const c = casar([{ moeda, px }], LISTA)[moeda]; return c ? Math.round((c * px) / 1e6) : null; };
certo('liga-se pela sigla e pelo preço', perto(casa('BTC', 49500), 996149, 1e-5) && casa('PEPE', 0.0000041) === 1700, [casa('BTC', 49500), casa('PEPE', 0.0000041)]);
certo('duas com a mesma sigla e o mesmo preço: fica a maior', casa('AERO', 0.4065) === 323, casa('AERO', 0.4065));
certo('a mesma sigla com outro preço é outra moeda (a META ação, a XAI da Hyperliquid)', casa('META', 640) === null && casa('XAI', 0.00438) === null);
certo('um preço de há uns minutos, numa moeda a mexer muito, ainda serve', casa('ME', 0.0712 * 1.25) === 24 && casa('ME', 0.0712 * 1.5) === null, [casa('ME', 0.0712 * 1.25), casa('ME', 0.0712 * 1.5)]);
certo('siglas com letras a mais: RAYSOL é a RAY e BEAMX a BEAM, mas só com o preço quase igual', casa('RAYSOL', 1.33) === 357 && casa('BEAMX', 0.00344) === 198 && casa('RAYSOL', 1.5) === null && casa('BEAMX', 0.0036) === null);
certo('uma sigla curta não apanha as que começam da mesma maneira', casa('MET', 4.41) === null && casa('BT', 49394) === null);
certo('sem market cap ou sem preço não se inventa nada', casa('SEMCAP', 2) === null && casa('SEMPRECO', 1) === null && casa('NAOHA', 1) === null && casa('BTC', 0) === null);

const respostas = {}; let pedidos = [];
globalThis.fetch = async (u) => { pedidos.push(u); const r = respostas[u.includes('coingecko') ? 'cg' : 'pa'](u); if (r instanceof Error) throw r; return { ok: true, status: 200, json: async () => r }; };
const gecko = (n, cap) => Array.from({ length: n }, (_, i) => ({ symbol: `m${i}`, current_price: 1, market_cap: cap }));
respostas.cg = (u) => { const p = Number(u.match(/&page=(\d+)/)[1]); return p === 1 ? gecko(250, 900e6) : p === 2 ? [...gecko(249, 90e6), { symbol: 'zz', current_price: 2, market_cap: 39e6 }] : gecko(250, 1e6); };
let r = await emCirculacao(() => [{ moeda: 'ZZ', px: 2 }], 40e6); certo('CoinGecko: pede páginas até o market cap ser pequeno de mais', pedidos.length === 2 && r.de === 'coingecko' && r.c.ZZ === 19.5e6, [pedidos, r]);
respostas.cg = () => new TypeError('Failed to fetch'); respostas.pa = () => [{ symbol: 'ZZ', quotes: { USD: { price: 2, market_cap: 80e6 } } }]; pedidos = []; r = await emCirculacao(() => [{ moeda: 'ZZ', px: 2 }], 40e6);
certo('  se não responder, vale o CoinPaprika', r.de === 'coinpaprika' && r.c.ZZ === 40e6, r); r = await emCirculacao(() => [], 40e6, true).catch((e) => e); certo('  mas não quando já há dados guardados', r instanceof TypeError);

// ---------- Recolha ----------
// dados[moeda] = { px, antes (há 5 dias), cap em milhões, fonte, idade em horas, faltam: horas sem vela, mexe: por dia, dias: quantos dias tem }
function mundo(dados, opcoes = {}) {
  const m = { salto: T0 - Date.now() / 1000, pedidos: [], caps: 0, moedas: new Map(), mudouLista: emissor(), memoria: { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } }, escondido: false, emLinha: true, falhaCap: false, falha: () => false };
  m.agora = () => Date.now() / 1000 + m.salto;
  m.por = (moeda, d) => { dados[moeda] = d; m.moedas.set(moeda, { moeda, px: d.px, var24: 0.02, vol: d.vol ?? 1e6 }); };
  for (const [k, d] of Object.entries(dados)) m.por(k, d);
  m.abrir = () => { m.q = criarAlta({ moedas: m.moedas, mudouLista: m.mudouLista, agora: m.agora, escondido: () => m.escondido, emLinha: () => m.emLinha, memoria: m.memoria, esperaHl: 0.03,
    fonteDe: (x) => (dados[x] ? { fonte: dados[x].fonte || 'futuros', s: x } : null),
    emCirculacao: async (moedas) => { m.caps++; if (m.falhaCap) throw new Error('não respondeu'); return { de: m.reserva ? 'coinpaprika' : 'coingecko', c: Object.fromEntries([...moedas()].filter((x) => dados[x.moeda].cap).map((x) => [x.moeda, (dados[x.moeda].cap * 1e6) / x.px])) }; },
    velas: async (moeda, tf, { desde, ate, limite }) => {
      m.pedidos.push(`${tf}|${moeda}|${limite}`); const e = m.falha(moeda, tf); if (e) throw Object.assign(new Error('falhou'), { status: e });
      const d = dados[moeda], h = Math.floor(m.agora() / HORA);
      const hoje = Math.floor(m.agora() / 86400);
      if (tf === '1d') return Array.from({ length: Math.min(limite, (d.dias ?? 99) + 1) }, (_, i, a = Math.min(limite, (d.dias ?? 99) + 1)) => ({ t: (hoje - a + 1 + i) * 86400, o: 10, h: 10 * (1 + (d.mexe ?? 0.05)), l: 10 })).map((k) => (k.t === hoje * 86400 ? { ...k, h: 99 } : k)); // hoje ainda está a formar-se
      if (tf === '4h') return Array.from({ length: limite }, (_, i) => ({ t: 0, o: d.antes + ((d.px - d.antes) * i) / limite }));
      return Array.from({ length: limite }, (_, i) => desde / HORA + i).filter((x) => x * HORA <= ate && x >= h - (d.idade ?? 1e6) && !(d.faltam || []).includes(x - desde / HORA)).map((x) => ({ t: x * HORA, o: d.antes * (1 + (x - desde / HORA) / 1000) }));
    }, ...opcoes }); return m; };
  m.quieto = async () => { for (let i = 0; i < 400; i++) { await dormir(4); if (!m.q.estado().aCarregar) { await dormir(25); return; } } throw new Error('não acabou'); };
  return m.abrir();
}
const nomes = (l) => l.map((x) => x.moeda).join(), de = (m, tf) => m.pedidos.filter((p) => p.startsWith(`${tf}|`)).map((p) => p.split('|')[1]).sort().join();

console.log('Quanto mexe por dia');
{
  const dia = 86400, t = 1798400000 - (1798400000 % dia), v = (n, f) => Array.from({ length: n }, (_, i) => ({ t: t - (n - 1 - i) * dia, o: 100, ...f(n - 1 - i) })), agora = t + 40000; // o último é o de hoje
  certo('a média de 14 dias, do mínimo ao máximo, em percentagem da abertura; o de hoje não conta', perto(mexePorDia(v(15, (d) => (d ? { h: 100 + d, l: 100 } : { h: 900, l: 1 })), agora), 0.075, 1e-9), mexePorDia(v(15, (d) => ({ h: 100 + d, l: 100 })), agora));
  certo('  só contam os últimos 14', perto(mexePorDia(v(40, (d) => (d > 14 ? { h: 500, l: 1 } : { h: 104, l: 98 })), agora), 0.06, 1e-9)); certo('  com menos de 5 dias não se diz; com 5 já', mexePorDia(v(5, () => ({ h: 104, l: 98 })), agora) === null && perto(mexePorDia(v(6, () => ({ h: 104, l: 98 })), agora), 0.06, 1e-9) && mexePorDia([], agora) === null);
}

console.log('A lista');
const D = { A: { px: 1.5, antes: 1, cap: 60, mexe: 0.123 }, B: { px: 3, antes: 1, cap: 49 }, C: { px: 1.2, antes: 1, cap: 5000 }, D: { px: 0.9, antes: 1, cap: 80 }, E: { px: 2, antes: 1, cap: 90, idade: 100 }, F: { px: 1.3, antes: 1, cap: 70, fonte: 'hyperliquid', dias: 5 }, G: { px: 9, antes: 1 }, USDC: { px: 1, antes: 1, cap: 9e4 } };
const DM = structuredClone(D); let m = mundo(DM); certo('antes de começar não pede nada', !m.caps && !m.pedidos.length && !m.q.lista().length && m.q.estado().semCap);
const l_ = (x) => m.q.lista().find((y) => y.moeda === x); m.q.comecar(); await m.quieto(); let l = m.q.lista();
certo('só as de market cap acima de 50 milhões, da que mais subiu para a que menos subiu', nomes(l) === 'A,F,C,D' && OPCOES.capMinimo === 50e6 && OPCOES.max === 50, nomes(l));
certo('  a subida é o preço de agora face ao de há 120 horas', perto(l[0].sobe, 0.5, 1e-6) && perto(l[3].sobe, -0.1, 1e-6) && OPCOES.horas === 120, l.map((x) => x.sobe));
certo('  e cada linha traz o preço, a variação de 24 horas e o market cap', l[0].px === 1.5 && l[0].var24 === 0.02 && perto(l[0].cap, 60e6, 1), l[0]);
certo('  uma moeda com menos de 5 dias não entra, nem as presas ao dólar', !/E|USDC/.test(nomes(l)));
certo('não se pergunta nada às bolsas sobre as que são pequenas', de(m, '1h') === 'A,C,D,E,F', de(m, '1h')); await dormir(120); certo('  e o desenho só se pede para as da lista', de(m, '4h') === 'A,C,D,F', de(m, '4h'));
certo('  tal como o que cada uma mexe', de(m, '1d') === 'A,C,D,F' && m.pedidos.filter((p) => p.startsWith('1d')).every((p) => p.endsWith('|15')) && perto(l_('A').mexe, 0.123, 1e-3) && perto(l_('F').mexe, 0.05, 1e-3), [de(m, '1d'), m.q.lista().map((x) => x.mexe)]);
let v = m.q.desenho('A'); certo('o desenho são os 5 dias de 4 em 4 horas, a acabar no preço de agora', v.length === 32 && v[0] === 1 && v.at(-1) === 1.5 && m.q.desenho('B') === null, v);
let e = m.q.estado(); certo('progresso: tudo visto', e.total === 5 && e.feitas === 5 && !e.aCarregar && !e.semCap && e.de === 'coingecko' && e.erro === '', e);

m.moedas.get('B').px = 3.2; DM.B.cap = 52; m.moedas.get('C').px = 1.8; m.mudouLista.emitir(); await m.quieto(); // B passa a valer 52 milhões
certo('os preços mudam: a ordem também, e quem passa dos 50 milhões entra', nomes(m.q.lista()) === 'B,C,A,F,D' && m.caps === 1 && de(m, '1h') === 'A,B,C,D,E,F', [nomes(m.q.lista()), de(m, '1h')]);
let n = m.pedidos.length; m.mudouLista.emitir(); await m.quieto(); certo('  sem voltar a pedir o que já se sabe', m.pedidos.length === n);
m.q.filtrar((x) => 'CDF'.includes(x)); certo('com o filtro, só as que servem', nomes(m.q.lista()) === 'C,F,D'); m.q.filtrar(null); certo('  e sem ele voltam todas', nomes(m.q.lista()) === 'B,C,A,F,D');

const cem = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`M${i}`, { px: 1 + i / 100, antes: 1, cap: 100 }])); let g = mundo(cem, { aoMesmoTempo: 12 }); g.q.comecar(); await g.quieto(); l = g.q.lista();
certo('com muitas, são mesmo as 50 que mais subiram', l.length === 50 && l[0].moeda === 'M119' && l[49].moeda === 'M70', [l.length, l[0], l.at(-1)]); g.q.filtrar((x) => Number(x.slice(1)) < 80); l = g.q.lista();
certo('  e com o filtro é um novo top 50, com as que faltavam', l.length === 50 && l[0].moeda === 'M79' && l[49].moeda === 'M30', [l.length, l[0], l.at(-1)]); g.q.parar();

console.log('O tempo a passar');
m.salto += 5 * HORA; certo('cinco horas depois compara-se com o preço de há 5 dias a essa hora, sem mais pedidos', perto(m.q.lista().find((x) => x.moeda === 'A').antes, 1.005, 1e-6) && m.q.estado().feitas === 6, m.q.lista()[2]);
n = m.pedidos.filter((p) => p.startsWith('1h')).length; m.salto += 8 * HORA; m.mudouLista.emitir(); await m.quieto(); certo('ao fim de 12 horas volta a perguntar-se pelas moedas em circulação', m.caps === 2 && m.pedidos.filter((p) => p.startsWith('1h')).length === n);
m.salto += 12 * HORA; m.mudouLista.emitir(); await m.quieto(); certo('  e ao fim de um dia pelos preços de há 5 dias', m.pedidos.filter((p) => p.startsWith('1h')).length === n + 6 && m.q.lista().length === 5 && m.pedidos.filter((p) => p.startsWith('1d|A')).length >= 2, [m.pedidos.filter((p) => p.startsWith('1h')).length - n, m.q.lista().length, m.q.estado(), m.pedidos.slice(-14)]); m.q.parar();
const outra = mundo({}, { memoria: m.memoria }); for (const x of m.moedas.values()) outra.moedas.set(x.moeda, x); outra.salto = m.salto; outra.q = criarAlta({ moedas: outra.moedas, mudouLista: outra.mudouLista, agora: outra.agora, memoria: m.memoria, fonteDe: (x) => ({ fonte: D[x].fonte || 'futuros' }), emCirculacao: async () => { throw new Error('não era preciso'); }, velas: async (moeda, tf) => { outra.pedidos.push(tf); return []; } });
certo('ao reabrir, a lista está logo lá', nomes(outra.q.lista()) === nomes(m.q.lista()) && outra.q.lista().length === 5, nomes(outra.q.lista())); outra.q.comecar(); await dormir(60); certo('  sem voltar a pedir nada, menos os desenhos', !outra.pedidos.includes('1h') && !outra.pedidos.includes('1d') && perto(outra.q.lista().find((x) => x.moeda === 'A').mexe, 0.123, 1e-3) && outra.q.estado().erro === '', outra.pedidos); outra.q.parar();

console.log('Quando falha');
m = mundo({ A: D.A, H: { px: 2, antes: 1, cap: 60, faltam: [3, 4] }, I: { px: 2, antes: 1, cap: 60, idade: 118 } }); m.falhaCap = true; m.q.comecar(); await dormir(60); e = m.q.estado();
certo('o CoinGecko não responde: diz-se, e não se enche de pedidos', e.semCap && e.erro === 'cap' && m.caps === 1 && !m.pedidos.length, [e, m.caps]); m.falhaCap = false; m.salto += 61; m.mudouLista.emitir(); await m.quieto(); certo('  um minuto depois tenta outra vez', m.caps === 2 && nomes(m.q.lista()) === 'H,A', [m.caps, nomes(m.q.lista())]);
m.salto += 3 * HORA; certo('uma hora sem negócios vale o preço da anterior', perto(m.q.lista().find((x) => x.moeda === 'H').antes, 1.002, 1e-6), m.q.lista()); certo('  e uma moeda nova entra quando fizer 5 dias', m.q.lista().some((x) => x.moeda === 'I'), nomes(m.q.lista())); m.q.parar();
m = mundo({ A: D.A }); m.reserva = true; m.q.comecar(); await m.quieto(); certo('com dados do CoinPaprika a lista aparece', nomes(m.q.lista()) === 'A' && m.q.estado().de === 'coinpaprika'); m.salto += 11 * 60; m.reserva = false; m.mudouLista.emitir(); await m.quieto(); certo('  e daí a dez minutos tenta-se outra vez o CoinGecko', m.caps === 2 && m.q.estado().de === 'coingecko', m.caps); m.q.parar();
m = mundo({ A: D.A, C: D.C }); m.falha = (x) => x === 'A' && 500; m.q.comecar(); await m.quieto(); certo('uma bolsa falha numa moeda: as outras aparecem', nomes(m.q.lista()) === 'C' && m.q.estado().feitas === 1); m.q.parar();
m = mundo({ A: D.A }); m.memoria.d['futurescockpit.alta.v1'] = '{"v":1,"p":7'; m.abrir(); m.q.comecar(); await m.quieto(); certo('o que estava guardado estragou-se: começa do zero', nomes(m.q.lista()) === 'A'); m.q.parar();
m = mundo({ A: D.A }); m.escondido = true; m.q.comecar(); await dormir(40); certo('com o ecrã escondido não pede nada', !m.caps); m.q.parar(); m = mundo({ A: D.A }); m.emLinha = false; m.q.comecar(); await dormir(40); certo('sem rede também não, e diz porquê', !m.caps && m.q.estado().erro === 'rede'); m.q.parar();
fim();
