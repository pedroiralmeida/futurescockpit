// Contas do que se desenha no gráfico
import { readFileSync } from 'node:fs';
import { certo, perto, fim } from './base.mjs';
import { NIVEIS, precoNoNivel, arrumarNomes, corLegivel, acertar, pontaPerto, somar, vwap, perfil } from '../js/calculos.js';
import { eixoCurto, lerNumero, DINHEIRO } from '../js/util.js';

// ---------- Fibonacci: os preços que o TradingView mostra numa retração da SOL de 70,88 a 51,96 ----------
const TV = { 1.618: 82.57, 1.25: 75.61, 1: 70.88, 0.914: 69.25, 0.886: 68.72, 0.786: 66.83, 0.75: 66.15, 0.66: 64.45, 0.618: 63.65, 0.58: 62.93, 0.5: 61.42, 0.382: 59.19, 0.236: 56.43, 0.114: 54.12, 0: 51.96 };
for (const n of NIVEIS) certo(`nível ${n.v} igual ao do TradingView`, Math.abs(precoNoNivel({ p: 70.88 }, { p: 51.96 }, n.v) - TV[n.v]) < 0.0101, precoNoNivel({ p: 70.88 }, { p: 51.96 }, n.v));
certo('níveis de origem', NIVEIS.filter((n) => n.on).map((n) => n.v).join() === '1,0.886,0.786,0.75,0.66,0.618,0.58,0.5,0.382,0.236,0.114,0');

const ys = arrumarNomes([{ v: 1, y: 0 }, { v: 0.786, y: 40 }, { v: 0.75, y: 46 }, { v: 0.66, y: 48 }, { v: 0, y: 200 }], 11, 7), vistos = ys.filter((y) => y !== null).sort((a, b) => a - b);
certo('nomes: 0 e 1 aparecem sempre', ys[0] === 0 && ys[4] === 200);
certo('nomes: nunca se tapam', vistos.every((y, i) => !i || y - vistos[i - 1] >= 11), ys.join());
certo('nomes: nunca longe da linha', [0, 40, 46, 48, 200].every((y, i) => ys[i] === null || Math.abs(ys[i] - y) <= 7));
// Etiquetas que não se podem tapar nem ficar de fora (as pegas do stop e do alvo): empilham-se à volta das alturas pedidas
{
  const { empilhar } = await import('../js/calculos.js');
  const igual = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  certo('etiquetas afastadas ficam onde estavam', igual(empilhar([10, 60, 200], 27), [10, 60, 200]));
  certo('duas à mesma altura: uma para cada lado, a 27 px', igual(empilhar([100, 100], 27), [86.5, 113.5]));
  certo('três coladas: um monte centrado no meio delas', igual(empilhar([98, 100, 102], 27), [73, 100, 127]));
  certo('em cadeia: a terceira não chocava com a segunda, mas choca com o monte das duas primeiras', igual(empilhar([0, 20, 49], 27), [-4, 23, 50]));
  certo('a que fica longe do monte não se mexe', igual(empilhar([0, 20, 60], 27), [-3.5, 23.5, 60]));
  certo('junto ao topo: o monte começa no mínimo', igual(empilhar([2, 4], 27, 13, 500), [13, 40]));
  certo('junto ao fundo: o monte acaba no máximo', igual(empilhar([495, 499], 27, 13, 487), [460, 487]));
  certo('uma sozinha fora dos limites vem para dentro', igual(empilhar([3], 27, 13, 487), [13]) && igual(empilhar([499], 27, 13, 487), [487]));
  certo('o monte empurrado pelo topo pode chocar com a de baixo', igual(empilhar([2, 4, 50], 27, 13, 500), [13, 40, 67]));
  certo('se não couberem, começam no mínimo e mantêm a distância', igual(empilhar([5, 6, 7, 8], 27, 13, 60), [13, 40, 67, 94]));
  // Ao acaso: a ordem mantém-se, nunca se tapam, cabendo ficam dentro dos limites, e o que não choca com nada não se mexe
  let rnd = 7; const acaso = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  let ordem = true, espaco = true, dentro = true, quietas = true;
  for (let k = 0; k < 400; k++) {
    const n = 1 + Math.floor(acaso() * 7), passo = 20 + Math.floor(acaso() * 20), min = 12, max = 12 + 300 + Math.floor(acaso() * 300);
    const pedidas = Array.from({ length: n }, () => Math.round(acaso() * (max + 20))).sort((a, b) => a - b), postas = empilhar(pedidas, passo, min, max);
    ordem &&= postas.length === n && postas.every((y, i) => !i || y > postas[i - 1]);
    espaco &&= postas.every((y, i) => !i || y - postas[i - 1] >= passo - 1e-9);
    dentro &&= postas.every((y) => y >= min - 1e-9 && y <= max + 1e-9);
    quietas &&= pedidas.every((y, i) => (i && y - pedidas[i - 1] < passo) || (i < n - 1 && pedidas[i + 1] - y < passo) || y < min || y > max || postas[i] === y || postas.some((q, j) => j !== i && Math.abs(q - y) < passo));
  }
  certo('ao acaso (400 vezes): mantêm a ordem', ordem);
  certo('ao acaso: nunca se tapam', espaco);
  certo('ao acaso: cabendo, ficam dentro dos limites', dentro);
  certo('ao acaso: a que não choca com nada fica na sua linha', quietas);
}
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

// ---------- Pontas da Fibonacci: a wick mais perto do rato, sempre ----------
// Subida a pique: cada vela acima da anterior, por isso nenhuma wick do meio é topo nem fundo das vizinhas. Uma vela de 13 em 13 px.
const sobe = Array.from({ length: 20 }, (_, i) => ({ t: i * 900, o: 1000 + i * 100, h: 1000 + i * 100 + 130, l: 1000 + i * 100 - 60, c: 1000 + i * 100 + 90, v: 1 }));
const sx = (i) => i * 13, sy = (p) => (3200 - p) / 5, ponta = (x, y, extra = {}) => pontaPerto(sobe, { x, y, xDe: sx, yDe: sy, ...extra });
certo('no meio de uma subida, apontar a uma wick dá essa wick e não outra mais acima', sobe.every((v, i) => { const b = ponta(sx(i) + 2, sy(v.l) + 3), c = ponta(sx(i) - 2, sy(v.h) - 3); return b.i === i && b.p === v.l && !b.topo && c.i === i && c.p === v.h && c.topo; }));
certo('longe de todas dá na mesma uma wick, nunca um preço solto', [[-500, 900], [2000, -300], [120, 5000]].every(([x, y]) => { const r = ponta(x, y); return r && (r.p === sobe[r.i].h || r.p === sobe[r.i].l); }));
certo('as pontas à vista passam à frente das que estão fora do ecrã', (() => { const r = ponta(0, 300, { alto: 320 }); return sy(r.p) <= 320 && sy(ponta(0, 390).p) > 320; })());
certo('sem nenhuma à vista, serve a mais perto', ponta(0, 10, { alto: 0 }) !== null && pontaPerto([], { x: 0, y: 0, xDe: sx, yDe: sy }) === null);
const plano = [{ h: 105, l: 100 }, { h: 105, l: 99 }, { h: 105, l: 100 }];
certo('o desempate só vale para pontas a poucos píxeis', pontaPerto(plano, { x: 0, y: 100, xDe: (i) => i * 3, yDe: (p) => 200 - p, junto: 4 }).i === 1 && pontaPerto(plano, { x: 0, y: 100, xDe: (i) => i * 13, yDe: (p) => 200 - p, junto: 4 }).i === 0);

// ---------- VWAP ancorado: igual ao do TradingView ----------
const d = JSON.parse(readFileSync(new URL('vwap.json', import.meta.url))), velas = d.velas.map(([t, o, h, l, c, v, vc]) => ({ t, o, h, l, c, v, vc })), alto = vwap(velas, 'h'), baixo = vwap(velas, 'l');
for (const [i, [h, l]] of Object.entries(d.tradingview_alto_baixo)) certo(`High VWAP e Low VWAP na vela ${i}, iguais aos do TradingView`, perto(alto[i], h, 1e-9) && perto(baixo[i], l, 1e-9), `${alto[i]} ${h} ${baixo[i]} ${l}`);
const p2 = vwap(velas, 'l', 30, somar(velas.slice(0, 30), 'l'));
certo('VWAP com o princípio somado à parte dá o mesmo', p2.length === 42 && p2.every((x, j) => perto(x, baixo[30 + j], 1e-12)));
certo('VWAP sem volume não dá erro', vwap([{ h: 3, l: 1, c: 2, v: 0 }], 'h')[0] === 3);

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
// ---------- Ler o que se escreve num campo ----------
const lidos = [['61,24', 61.24], ['61.24', 61.24], ['0,09601', 0.09601], ['0.0', 0], ['.5', 0.5], ['61,', 61], ['49 751,1', 49751.1], ['49.751,1', 49751.1], ['49,751.1', 49751.1], ['1.234.567', 1234567], [' 1 000 $', 1000]];
certo('ler um número, com vírgula, ponto ou milhares', lidos.every(([t, v]) => lerNumero(t) === v), lidos.map(([t]) => [t, lerNumero(t)]));
const maus = ['61,,24', '61..24', '1,2,3', '49.75,1', '61x', '.', ',', '-', '', 'Infinity', '1e5', '0x10']; certo('  o que não se percebe não passa por outro número', maus.every((t) => Number.isNaN(lerNumero(t))), maus.map((t) => [t, lerNumero(t)]));
certo('  "50.000" num preço é o que estiver mais perto do de agora', [['50.000', 50113, 50000], ['50,000', 50113, 50000], ['3.450', 2990, 3450], ['1.234', 1.2, 1.234], ['61.240', 61, 61.24], ['0.096', 0.1, 0.096], ['50.000', NaN, 50]].every(([t, p, v]) => lerNumero(t, p) === v));
certo('  e num valor em dólares são cinquenta mil', [['50.000', 50000], ['1.500,50', 1500.5], ['1500', 1500], ['0.500', 0.5], ['99,90', 99.9]].every(([t, v]) => lerNumero(t, DINHEIRO) === v));
// ---------- Eixos de números grandes ----------
const x1 = eixoCurto(), semFino = (l) => l.map((t) => t.replace(/[\u202f\u00a0]/g, ' ')).join(' | ');
certo('eixo: antes de haver marcas, o valor vai em poucas letras', x1.formatter(4193456).replace(/\s/g, ' ') === '4,2 M', x1.formatter(4193456));
certo('eixo: marcas próximas levam as casas que as distinguem', semFino(x1.tickmarksFormatter([4180000, 4190000, 4200000])) === '4,18 M | 4,19 M | 4,20 M', semFino(x1.tickmarksFormatter([4180000, 4190000, 4200000])));
certo('eixo: e o valor por cima delas leva as mesmas', semFino([x1.formatter(4193456)]) === '4,19 M', x1.formatter(4193456));
certo('eixo: um passo de 2,5 mil não se arredonda', semFino(x1.tickmarksFormatter([222500, 225000, 227500, 230000])) === '222,5 mil | 225,0 mil | 227,5 mil | 230,0 mil', semFino(x1.tickmarksFormatter([222500, 225000, 227500, 230000])));
certo('eixo: passos redondos vão sem casas, na mesma unidade', semFino(eixoCurto({ semSinal: true }).tickmarksFormatter([-2e7, -1e7, 0, 1e7])) === '20 M | 10 M | 0 | 10 M' && semFino(x1.tickmarksFormatter([0, 500000, 1000000])) === '0 | 0,5 M | 1,0 M');
certo('eixo: moedas pequenas', semFino(x1.tickmarksFormatter([0.0005, 0.001, 0.0015])) === '0,0005 | 0,0010 | 0,0015' && x1.tickmarksFormatter([7]).length === 1);
certo('perfil: a zona de valor não passa dos 70%', q.total.slice(q.de, q.ate + 1).reduce((s, x) => s + x, 0) <= q.soma * 0.7 && q.de <= q.poc && q.poc <= q.ate);

console.log('Escala do gráfico');
{
  const { Grafico } = await import('../js/grafico.js'), velas = () => ({ priceRange: { minValue: 100, maxValue: 110 } }), ver = (linhas, mais = {}) => { const r = Grafico.prototype.comLinhas.call({ linhas, ...mais }, velas()).priceRange; return [r.minValue, r.maxValue]; }, igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  certo('sem linhas, a escala é a das velas', igual(ver([]), [100, 110])); certo('uma linha entre as velas não muda nada', igual(ver([{ preco: 105 }]), [100, 110]));
  certo('um stop um pouco abaixo das velas passa a ver-se', igual(ver([{ preco: 97 }]), [97, 110])); certo('  e um alvo acima também', igual(ver([{ preco: 97 }, { preco: 112 }]), [97, 112]));
  certo('uma linha longe não espalma as velas', igual(ver([{ preco: 60 }]), [100, 110])); certo('  e não impede as que estão perto', igual(ver([{ preco: 60 }, { preco: 95 }]), [95, 110]));
  certo('as velas ficam sempre com 60 % da altura', igual(ver([{ preco: 94 }, { preco: 117 }]), [94, 110])); certo('a liquidação não conta', igual(ver([{ preco: 97, solta: true }]), [100, 110]));
  certo('enquanto se arrasta uma linha, a escala está presa', igual(ver([{ preco: 97 }], { escalaPresa: { minValue: 90, maxValue: 120 } }), [90, 120])); certo('sem velas não rebenta', Grafico.prototype.comLinhas.call({ linhas: [{ preco: 1 }] }, null) === null);
}

console.log('Pôr linhas por ordem');
{
  // Uma página a fingir, que conta quantas vezes se mexe nela
  const { porFilhos } = await import('../js/util.js'); let mexeu = 0;
  const no = (n) => ({ n, pai: null, get nextElementSibling() { const v = this.pai?.filhos || []; return v[v.indexOf(this) + 1] || null; }, remove() { mexeu++; this.pai.filhos.splice(this.pai.filhos.indexOf(this), 1); this.pai = null; } });
  const lista = { filhos: [], get children() { return this.filhos; }, get firstElementChild() { return this.filhos[0] || null; }, insertBefore(x, c) { mexeu++; if (x.pai) x.pai.filhos.splice(x.pai.filhos.indexOf(x), 1); const i = c ? this.filhos.indexOf(c) : this.filhos.length; if (i < 0) throw new Error('fora da lista'); this.filhos.splice(i, 0, x); x.pai = this; } };
  const nos = Array.from({ length: 40 }, (_, i) => no(i)), ver = () => lista.filhos.map((x) => x.n).join(), por = (v) => { mexeu = 0; porFilhos(lista, v.map((i) => nos[i])); return ver() === v.join(); };
  let sorte = 7; const ao = (n) => (sorte = (sorte * 16807) % 2147483647) % n; let bem = true;
  for (let k = 0; k < 400; k++) { const v = [...nos.keys()].filter(() => ao(3)); for (let j = v.length - 1; j > 0; j--) if (!ao(4)) { const i = ao(j + 1); [v[i], v[j]] = [v[j], v[i]]; } bem &&= por(v); }
  certo('ficam sempre pela ordem pedida, venham de onde vierem', bem); const a = [...nos.keys()]; por(a); certo('  sem nada a mudar, não se mexe em nada', por(a) && mexeu === 0, mexeu);
  certo('  uma que desce muito não arrasta as outras', por([...a.slice(1, 30), 0, ...a.slice(30)]) && mexeu === 2, mexeu); certo('  uma que sobe também não', por(a) && mexeu <= 2, mexeu); certo('  vazia', por([]) && !lista.filhos.length);
}
fim();
