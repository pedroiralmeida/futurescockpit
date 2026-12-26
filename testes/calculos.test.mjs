// Contas do que se desenha no gráfico
import { readFileSync } from 'node:fs';
import { certo, perto, fim } from './base.mjs';
import { NIVEIS, precoNoNivel, arrumarNomes, corLegivel, acertar, somar, vwap, perfil } from '../js/calculos.js';

// ---------- Fibonacci: os preços que o TradingView mostra numa retração da SOL de 70,88 a 51,96 ----------
const TV = { 1.618: 82.57, 1.25: 75.61, 1: 70.88, 0.914: 69.25, 0.886: 68.72, 0.786: 66.83, 0.75: 66.15, 0.66: 64.45, 0.618: 63.65, 0.58: 62.93, 0.5: 61.42, 0.382: 59.19, 0.236: 56.43, 0.114: 54.12, 0: 51.96 };
for (const n of NIVEIS) certo(`nível ${n.v} igual ao do TradingView`, Math.abs(precoNoNivel({ p: 70.88 }, { p: 51.96 }, n.v) - TV[n.v]) < 0.0101, precoNoNivel({ p: 70.88 }, { p: 51.96 }, n.v));
certo('níveis de origem', NIVEIS.filter((n) => n.on).map((n) => n.v).join() === '1,0.886,0.786,0.75,0.66,0.618,0.58,0.5,0.382,0.236,0.114,0');

const ys = arrumarNomes([{ v: 1, y: 0 }, { v: 0.786, y: 40 }, { v: 0.75, y: 46 }, { v: 0.66, y: 48 }, { v: 0, y: 200 }], 11, 7), vistos = ys.filter((y) => y !== null).sort((a, b) => a - b);
certo('nomes: 0 e 1 aparecem sempre', ys[0] === 0 && ys[4] === 200);
certo('nomes: nunca se tapam', vistos.every((y, i) => !i || y - vistos[i - 1] >= 11), ys.join());
certo('nomes: nunca longe da linha', [0, 40, 46, 48, 200].every((y, i) => ys[i] === null || Math.abs(ys[i] - y) <= 7));
certo('cor que já se lê fica igual', corLegivel('#FBC02D') === '#fbc02d');
certo('cor escura fica mais clara', corLegivel('#1B5E20') !== '#1b5e20');

// ---------- Acerto à ponta da wick ----------
// Uma vela de 8 em 8 px; 1 px = 10 $. O fundo é a vela 10, com a wick em 86 500.
const base = Array.from({ length: 21 }, (_, i) => { const m = 87000 + Math.abs(i - 10) * 60; return { t: i * 900, o: m, h: m + 90, l: m - 90, c: m + 20, v: 1 }; });
base[10] = { ...base[10], l: 86500 };
const xDe = (i) => i * 8, yDe = (p) => (90000 - p) / 10, em = (i, p, extra = {}) => acertar(base, { x: xDe(i), y: yDe(p), xDe, yDe, ...extra });
certo('tocar em 86 514 acerta em 86 500', em(10, 86514)?.p === 86500 && em(10, 86514).i === 10 && em(10, 86514).topo === false);
certo('tocar ao lado também', em(11, 86560)?.p === 86500 && em(9, 86450)?.p === 86500);
const topos = structuredClone(base); topos[4].h = 89000; topos[15].h = 88200;
const emT = (i, p, extra = {}) => acertar(topos, { x: xDe(i), y: yDe(p), xDe, yDe, ...extra });
certo('topo: vai à wick, não ao corpo', emT(4.5, 88940)?.p === 89000 && emT(4, 89050).topo === true);
certo('entre dois topos ganha o mais próximo', emT(14.6, 88150)?.p === 88200);
certo('longe de tudo não inventa', em(10, 60000) === null && acertar([], { x: 0, y: 0, xDe, yDe }) === null);
certo('só procura nas velas pedidas', em(10, 86514, { de: 12, ate: 20 })?.i !== 10);
// Um fundo importante ganha a um degrau insignificante ao lado, sobretudo com o dedo
const degrau = structuredClone(base); degrau[13].l = degrau[13].l - 130; degrau[12].l += 60; degrau[14].l += 60;
const toque = { x: xDe(11.6), y: yDe(86640), xDe, yDe };
certo('com o dedo, o fundo a sério ganha ao degrau do lado', acertar(degrau, { ...toque, margem: 20 })?.p === 86500, JSON.stringify(acertar(degrau, { ...toque, margem: 20 })));
certo('em cheio no degrau, fica no degrau', acertar(degrau, { x: xDe(13), y: yDe(degrau[13].l), xDe, yDe, margem: 8 })?.i === 13);

// ---------- VWAP ancorado: igual ao do TradingView ----------
const d = JSON.parse(readFileSync(new URL('vwap.json', import.meta.url))), velas = d.velas.map(([t, o, h, l, c, v, vc]) => ({ t, o, h, l, c, v, vc })), r = vwap(velas);
for (const [i, [meio, cima, baixo]] of Object.entries(d.tradingview)) certo(`VWAP e bandas na vela ${i}`, perto(r.meio[i], meio, 1e-10) && perto(r.meio[i] + r.desvio[i], cima, 1e-8) && perto(r.meio[i] - r.desvio[i], baixo, 1e-8), `${r.meio[i]} ${meio}`);
const p2 = vwap(velas, 30, somar(velas.slice(0, 30)));
certo('VWAP com o princípio somado à parte dá o mesmo', p2.meio.length === 42 && p2.meio.every((x, j) => perto(x, r.meio[30 + j], 1e-12)) && p2.desvio.every((x, j) => perto(x, r.desvio[30 + j], 1e-6)));
certo('VWAP sem volume não dá erro', vwap([{ h: 3, l: 1, c: 2, v: 0 }]).meio[0] === 2);

// ---------- Perfil de volume ----------
const k = (l, h, v, vc = null, o = l, c = h) => ({ t: 0, o, h, l, c, v, vc });
let q = perfil([k(0, 10, 100, 60), k(2, 4, 40, 10)], { linhas: 5, zona: 0.7 });
certo('perfil: o volume reparte-se pelas linhas atravessadas', [20, 60, 20, 20, 20].every((x, i) => perto(q.total[i], x)), q.total.join());
certo('perfil: o comprado também', perto(q.compra[0], 12) && perto(q.compra[1], 22), q.compra.join());
certo('perfil: POC a meio da linha com mais volume', q.poc === 1 && perto(q.pPoc, 3));
// Zona de valor, 70% de 140 = 98: 60 do POC; ao lado há 20 em baixo e 20 em cima: iguais e à mesma distância, entra a de cima (80); a seguinte passaria de 98
certo('perfil: zona de valor pela regra do TradingView', q.de === 1 && q.ate === 2 && perto(q.val, 2) && perto(q.vah, 6), `${q.de} ${q.ate}`);
q = perfil([k(0, 3, 30, 15), k(1, 2, 10, 5)], { linhas: 6, zona: 1 });
certo('perfil: 100% apanha tudo', q.de === 0 && q.ate === 5 && perto(q.val, 0) && perto(q.vah, 3));
q = perfil([k(0, 4, 10, null, 1, 3), k(0, 4, 30, null, 3, 1)], { linhas: 2 });
certo('perfil: sem o volume comprado, conta a direção da vela', perto(q.compra[0] / q.total[0], 0.25));
certo('perfil: velas sem amplitude contam na linha delas', perto(perfil([k(1, 1, 7), k(0, 2, 2)], { linhas: 2 }).soma, 9));
certo('perfil: sem dados devolve null', perfil([]) === null && perfil([k(1, 1, 5)]) === null);
q = perfil(velas, { linhas: 24 });
certo('perfil: não perde volume', perto(q.soma, velas.reduce((s, v) => s + v.v, 0), 1e-12));
certo('perfil: a zona de valor não passa dos 70%', q.total.slice(q.de, q.ate + 1).reduce((s, x) => s + x, 0) <= q.soma * 0.7 && q.de <= q.poc && q.poc <= q.ate);
fim();
