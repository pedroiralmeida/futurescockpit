// Indicadores. Contas puras, sem rede nem ecrã, para se poderem testar.
//
// As fórmulas:
//  - RSI: talib.RSI, ou seja, com a média de Wilder (a primeira média é simples, as seguintes são suavizadas).
//    É também o ta.rsi do TradingView.
//  - CVD: soma acumulada de (volume de quem comprou a mercado − volume de quem vendeu a mercado). Em cada vela isso é
//    2 × volume comprador − volume total, porque o volume total é a soma dos dois.
//
// Uma vela é { t, o, h, l, c, v, vc }: t em segundos (UTC), v = volume total, vc = volume comprador (null se a
// corretora não o der).

// ---------- RSI ----------
const rsiDe = (g, p) => (g + p === 0 ? 0 : (100 * g) / (g + p));

export function rsi(fechos, n = 14) {
  return new Rsi(n).carregar(fechos).valores;
}

// Guarda as médias da última vela fechada, para a vela em formação custar uma conta só e não refazer tudo.
export class Rsi {
  constructor(n = 14) { this.n = n; this.valores = []; }

  // fechos: todos os preços de fecho; o último pode ser o da vela ainda em formação
  carregar(fechos) {
    const { n } = this;
    const out = new Array(fechos.length).fill(null);
    this.valores = out;
    this.base = null; // { g, p, c }: médias e fecho da penúltima vela
    this.fim = null;
    // Moeda acabada de listar: com tão poucas velas, refaz-se a conta toda de cada vez
    this.poucas = fechos.length <= n + 1 ? [...fechos] : null;
    if (fechos.length <= n) return this;
    let g = 0, p = 0;
    for (let i = 1; i <= n; i++) {
      const d = fechos[i] - fechos[i - 1];
      if (d > 0) g += d; else p -= d;
    }
    g /= n; p /= n;
    out[n] = rsiDe(g, p);
    let antes = null;
    for (let i = n + 1; i < fechos.length; i++) {
      antes = { g, p, c: fechos[i - 1] };
      const d = fechos[i] - fechos[i - 1];
      g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
      p = (p * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = rsiDe(g, p);
    }
    this.base = antes;
    this.fim = { g, p, c: fechos[fechos.length - 1] };
    return this;
  }

  // Valor da última vela com o preço atual, sem mexer no que já fechou
  atualizar(fecho) {
    if (this.poucas) {
      if (this.poucas.length) this.poucas[this.poucas.length - 1] = fecho;
      return this.carregar(this.poucas).valores.at(-1) ?? null;
    }
    const { g, p, c } = this.base, { n } = this, d = fecho - c;
    const g2 = (g * (n - 1) + (d > 0 ? d : 0)) / n, p2 = (p * (n - 1) + (d < 0 ? -d : 0)) / n;
    this.fim = { g: g2, p: p2, c: fecho };
    return (this.valores[this.valores.length - 1] = rsiDe(g2, p2));
  }

  // A última vela fechou e começou outra
  novaVela(fecho) {
    if (this.poucas) return this.carregar([...this.poucas, fecho]).valores.at(-1) ?? null;
    this.base = this.fim;
    this.valores.push(null);
    return this.atualizar(fecho);
  }
}

// ---------- CVD ----------
export const delta = (vela) => (vela.vc === null || vela.vc === undefined ? null : 2 * vela.vc - vela.v);

const DIA = 86400;
// reinicio: 'nunca' soma desde a âncora; 'dia' volta a zero às 00:00 UTC.
// ancora: instante (s) onde a soma vale zero. Fica fixa quando se carregam velas mais antigas, para os valores já
// desenhados não mudarem: para trás da âncora a soma anda ao contrário.
export function cvd(velas, { reinicio = 'nunca', ancora = velas[0]?.t } = {}) {
  const out = new Array(velas.length).fill(null);
  if (reinicio === 'dia') {
    let soma = 0, dia = null;
    velas.forEach((v, i) => {
      const d = Math.floor(v.t / DIA);
      if (d !== dia) { dia = d; soma = 0; }
      const x = delta(v);
      if (x !== null) out[i] = (soma += x);
    });
    return out;
  }
  let k = velas.findIndex((v) => v.t >= ancora);
  if (k < 0) k = velas.length;
  let soma = 0;
  for (let i = k; i < velas.length; i++) { const x = delta(velas[i]); if (x !== null) out[i] = (soma += x); }
  // Antes da âncora: o valor no fim de cada vela é o que falta somar até lá chegar a zero
  soma = 0;
  for (let i = k - 1; i >= 0; i--) { const x = delta(velas[i]); if (x === null) continue; out[i] = soma === 0 ? 0 : soma; soma -= x; }
  return out;
}
