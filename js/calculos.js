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
export function corLegivel(cor, fundo = [5, 8, 10]) {
  const rgb = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16)), chao = luz(fundo) + 0.05;
  for (let q = 0; q < 1; q += 0.05) {
    const c = rgb.map((x) => Math.round(x + (255 - x) * q));
    if ((luz(c) + 0.05) / chao >= 4.5) return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  }
  return '#ffffff';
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

// ---------- VWAP ancorado ----------
const NADA = { v: 0, pv: 0, ppv: 0 };
export const somar = (velas, de = NADA) => velas.reduce((s, k) => { const p = (k.h + k.l + k.c) / 3; return { v: s.v + k.v, pv: s.pv + p * k.v, ppv: s.ppv + p * p * k.v }; }, de);
// Média do preço de cada vela, (máximo + mínimo + fecho) / 3, pesada pelo volume e contada a partir da vela i0. É a conta do
// ta.vwap(hlc3) do TradingView. 'antes' são as somas das velas entre a âncora e i0 que não estão carregadas.
// Devolve { meio, desvio }: um valor por vela; o desvio-padrão é a distância a que ficam as bandas.
export function vwap(velas, i0 = 0, antes = NADA) {
  const meio = [], desvio = [];
  let { v, pv, ppv } = antes;
  for (let i = i0; i < velas.length; i++) {
    const k = velas[i], p = (k.h + k.l + k.c) / 3;
    v += k.v; pv += p * k.v; ppv += p * p * k.v;
    const m = v > 0 ? pv / v : p;
    meio.push(m); desvio.push(v > 0 ? Math.sqrt(Math.max(0, ppv / v - m * m)) : 0);
  }
  return { meio, desvio };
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
