// Contas do que se desenha no gráfico: retração de Fibonacci, VWAP ancorado, perfil de volume ancorado e o acerto à ponta da
// wick mais próxima. São contas puras, sem rede nem ecrã, para se poderem testar.
//
// Uma vela é { t, o, h, l, c, v, vc }, como em indicadores.js.

// ---------- Fibonacci ----------
// O nível 1 fica no primeiro ponto (a) e o 0 no segundo (b), como no TradingView
export const precoNoNivel = (a, b, v) => b.p + (a.p - b.p) * v;

// As cores são as da paleta do TradingView. Os três desligados ficam à mão para quem os quiser.
export const NIVEIS = [
  [1.618, '#2962FF', false], [1.25, '#00BCD4', false], [1, '#9598A1'], [0.914, '#B2EBF2', false], [0.886, '#673AB7'], [0.786, '#0097A7'], [0.75, '#3179F5'], [0.66, '#FBC02D'],
  [0.618, '#056656'], [0.58, '#80DEEA'], [0.5, '#1B5E20'], [0.382, '#81C784'], [0.236, '#B22833'], [0.114, '#F7525F'], [0, '#9598A1'],
].map(([v, cor, on = true]) => ({ v, cor, on }));

// Algumas destas cores são escuras de mais para se ler uma letra em fundo preto. A linha fica com a cor exata; o nome fica com a mesma
// cor, clareada só até se ler (contraste de 4,5 para 1).
const luz = (rgb) => rgb.map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
const legiveis = new Map(); // a conta é sempre a mesma para a mesma cor, e pede-se a cada pintura
export function corLegivel(cor, fundo = [16, 18, 22]) {
  const chave = `${cor}|${fundo}`;
  if (legiveis.has(chave)) return legiveis.get(chave);
  const rgb = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16)), chao = luz(fundo) + 0.05;
  let legivel = '#ffffff';
  for (let q = 0; q < 1; q += 0.05) {
    const c = rgb.map((x) => Math.round(x + (255 - x) * q));
    if ((luz(c) + 0.05) / chao >= 4.5) { legivel = `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`; break; }
  }
  legiveis.set(chave, legivel);
  return legivel;
}

// Numa retração pequena os nomes dos níveis não cabem todos: estes aparecem primeiro
const PRIMEIROS = [0, 1, 0.618, 0.5, 0.786, 0.382, 0.66, 0.886, 0.75, 0.236, 0.58, 0.114];
const vez = (v) => { const i = PRIMEIROS.indexOf(v); return i < 0 ? PRIMEIROS.length : i; };
// lista: [{ v, y }]. Devolve a altura de cada nome (desviada da linha no máximo 'folga') ou null se não couber sem tapar outro
export function arrumarNomes(lista, altura = 11, folga = 7) {
  const postos = [], ys = new Array(lista.length).fill(null);
  for (const i of lista.map((_, k) => k).sort((a, b) => vez(lista[a].v) - vez(lista[b].v) || a - b)) {
    for (let d = 0; d <= folga && ys[i] === null; d++) {
      for (const y of [lista[i].y - d, lista[i].y + d]) if (postos.every((p) => Math.abs(p - y) >= altura)) { ys[i] = y; postos.push(y); break; }
    }
  }
  return ys;
}
// Alturas para etiquetas que não se podem tapar nem ficar de fora (as pegas do stop e do alvo). ys: onde cada uma queria ficar, já
// por ordem de cima para baixo. As que chocam juntam-se num monte, a 'passo' px umas das outras, centrado no meio das alturas pedidas
// e sem sair de [min, max] (se não couber, começa em min). Devolve a altura que cabe a cada uma, pela mesma ordem.
export function empilhar(ys, passo, min = -Infinity, max = Infinity) {
  const montes = [], topo = (m) => Math.max(min, Math.min(max - (m.n - 1) * passo, m.soma / m.n - ((m.n - 1) * passo) / 2));
  for (const y of ys) {
    montes.push({ n: 1, soma: y });
    // Enquanto o monte novo chocar com o de cima, passam a ser um só (e esse pode chocar com o seguinte)
    for (let b = montes.at(-1), a = montes.at(-2); a && topo(a) + a.n * passo > topo(b); b = a, a = montes.at(-2)) { a.n += b.n; a.soma += b.soma; montes.pop(); }
  }
  return montes.flatMap((m) => { const t = topo(m); return Array.from({ length: m.n }, (_, i) => t + i * passo); });
}

// ---------- Acerto à ponta da wick ----------
// Quantas velas de cada lado ficam aquém desta ponta (até 'max'): 0 quer dizer que não é um topo nem um fundo
function forca(velas, i, topo, max) {
  const passa = (j) => !velas[j] || (topo ? velas[i].h >= velas[j].h : velas[i].l <= velas[j].l);
  let k = 0;
  while (k < max && passa(i - k - 1) && passa(i + k + 1)) k++;
  return k;
}
// Procura o topo ou o fundo mais perto do sítio onde se tocou, contando com as wicks.
//   x, y     onde se tocou; xDe(i) e yDe(preço) dizem onde fica cada coisa no ecrã; de e ate limitam as velas onde se procura
//   raio     até onde se procura; margem = o que um topo importante pode estar mais longe do que um insignificante e ganhar na mesma
//            (com o dedo não se acerta ao milímetro)
// Devolve { i, p, topo } ou null se não houver nenhum por perto.
export function acertar(velas, { x, y, xDe, yDe, de = 0, ate = velas.length - 1, raio = 120, margem = 8, max = 6 }) {
  let melhor = null, nota = Infinity;
  for (let i = Math.max(0, de); i <= Math.min(ate, velas.length - 1); i++) {
    const dx = xDe(i) - x;
    if (Math.abs(dx) > raio) continue;
    for (const topo of [true, false]) {
      const p = topo ? velas[i].h : velas[i].l, d = Math.hypot(dx, yDe(p) - y);
      if (d > raio || d - margem >= nota) continue;
      const f = forca(velas, i, topo, max);
      if (f < 2) continue;
      const n = d - (margem * f) / max;
      if (n < nota) { nota = n; melhor = { i, p, topo }; }
    }
  }
  return melhor;
}

// A ponta de wick mais perto do rato (ou do dedo), para as pontas da Fibonacci. Conta a de qualquer vela, seja ou não o extremo das
// vizinhas, e há sempre uma: manda só a distância no ecrã.
//   alto     altura das velas no ecrã: as pontas à vista passam à frente das que estão fora dele
//   junto    a menos disto (em píxeis) duas pontas são a mesma coisa para quem olha, e fica a mais saliente. Sem isto, com o gráfico
//            muito afastado, apontar a um fundo dava muitas vezes a vela do lado.
export function pontaPerto(velas, { x, y, xDe, yDe, de = 0, ate = velas.length - 1, alto = Infinity, junto = 4 }) {
  de = Math.max(0, de); ate = Math.min(ate, velas.length - 1);
  let m = null;
  for (let i = de; i <= ate; i++) {
    const px = xDe(i);
    for (const topo of [true, false]) {
      const p = topo ? velas[i].h : velas[i].l, py = yDe(p), fora = !(py >= 0 && py <= alto), d = Math.hypot(px - x, py - y);
      if (!m || (fora === m.fora ? d < m.d : m.fora)) m = { i, p, topo, px, py, fora, d };
    }
  }
  if (!m) return null;
  let r = m;
  for (const passo of [-1, 1]) for (let i = m.i + passo; i >= de && i <= ate && Math.abs(xDe(i) - m.px) <= junto; i += passo) {
    const p = m.topo ? velas[i].h : velas[i].l;
    if ((m.topo ? p > r.p : p < r.p) && Math.hypot(xDe(i) - m.px, yDe(p) - m.py) <= junto) r = { i, p };
  }
  return { i: r.i, p: r.p, topo: m.topo };
}

// ---------- VWAP ancorado ----------
// Preço médio desde uma vela, pesado pelo volume. Como no TradingView, conta com o máximo de cada vela ('h', a High VWAP) ou com
// o mínimo ('l', a Low VWAP): é a conta do ta.vwap(high) e do ta.vwap(low).
const NADA = { v: 0, pv: 0 };
// Somas de um conjunto de velas, para juntar às de outro
export const somar = (velas, lado = 'h', de = NADA) => velas.reduce((s, k) => ({ v: s.v + k.v, pv: s.pv + k[lado] * k.v }), de);
// Um valor por vela, a partir da vela i0. 'antes' são as somas das velas entre a âncora e i0 que não estão carregadas.
export function vwap(velas, lado = 'h', i0 = 0, antes = NADA) {
  const linha = [];
  let { v, pv } = antes;
  for (let i = i0; i < velas.length; i++) {
    const k = velas[i];
    v += k.v; pv += k[lado] * k.v;
    linha.push(v > 0 ? pv / v : k[lado]);
  }
  return linha;
}

// ---------- Perfil de volume ----------
// Quanto se negociou a cada preço. O volume de cada vela reparte-se pelas linhas que ela atravessa, na proporção do que apanha de
// cada uma. 'compra' é o que foi comprado a mercado; se a bolsa não o disser, conta como compra o volume das velas que subiram.
// A zona de valor segue a regra do TradingView: começa na linha com mais volume (POC) e junta-lhe a maior das vizinhas, uma de cada
// vez, até a próxima passar da parte pedida. VAH e VAL são o topo e o fundo dessa zona.
export function perfil(velas, { linhas = 24, zona = 0.7 } = {}) {
  let min = Infinity, max = -Infinity;
  for (const k of velas) if (k.v > 0) { if (k.l < min) min = k.l; if (k.h > max) max = k.h; }
  if (!(max > min)) return null;
  const passo = (max - min) / linhas, total = new Float64Array(linhas), compra = new Float64Array(linhas);
  const linhaDe = (p) => Math.min(linhas - 1, Math.max(0, Math.floor((p - min) / passo)));
  for (const k of velas) {
    if (!(k.v > 0)) continue;
    const parte = k.vc === null || k.vc === undefined ? (k.c >= k.o ? 1 : 0) : Math.min(1, k.vc / k.v), a = linhaDe(k.l), b = linhaDe(k.h);
    for (let j = a; j <= b; j++) {
      const q = a === b ? k.v : (k.v * (Math.min(k.h, min + (j + 1) * passo) - Math.max(k.l, min + j * passo))) / (k.h - k.l);
      if (q > 0) { total[j] += q; compra[j] += q * parte; }
    }
  }
  const soma = total.reduce((s, x) => s + x, 0);
  let poc = 0;
  for (let j = 1; j < linhas; j++) if (total[j] > total[poc]) poc = j;
  let de = poc, ate = poc, falta = soma * zona - total[poc];
  while (de > 0 || ate < linhas - 1) {
    const cima = ate < linhas - 1 ? total[ate + 1] : -1, baixo = de > 0 ? total[de - 1] : -1;
    // Iguais: ganha a que está mais perto do POC e, se for a mesma distância, a de cima
    const sobe = cima === baixo ? ate + 1 - poc <= poc - (de - 1) : cima > baixo, q = sobe ? cima : baixo;
    if (q > falta) break;
    falta -= q;
    if (sobe) ate++; else de--;
  }
  return { min, max, passo, linhas, total, compra, soma, poc, de, ate, maior: total[poc], pPoc: min + (poc + 0.5) * passo, vah: min + (ate + 1) * passo, val: min + de * passo };
}
