// Open interest: quantos contratos estão abertos neste momento, contados em moedas. Sobe quando entra dinheiro novo em posições
// e desce quando elas se fecham.
//
// Lê-se diretamente de três bolsas. Um contrato junta sempre um long e um short: a Binance conta-o uma vez, a Bybit e a Gate
// contam os dois lados, por isso essas dividem-se por dois. A Binance só guarda os últimos 30 dias.
import { pedir } from './util.js';
import { moedas } from './mercado.js';

export const NOMES_OI = { binance: 'Binance', bybit: 'Bybit', gate: 'Gate' };
const FAPI = 'https://fapi.binance.com', BYBIT = 'https://api.bybit.com/v5/market', GATE = 'https://api.gateio.ws/api/v4/futures/usdt';
const HISTORICO = 30 * 86400 - 3600;

// De quanto em quanto tempo há um ponto, para cada tempo de vela. São mais finos do que a vela, para ela ter máximo e mínimo. O mais
// fino que existe são 5 minutos: as velas de 1 e de 5 minutos só ganham pavios com o que se lê em direto.
const PERIODO = { '1m': 300, '5m': 300, '15m': 300, '30m': 900, '1h': 900, '4h': 3600, '12h': 14400, '1d': 14400, '1w': 86400 };
const NOME = { 300: '5m', 900: '15m', 1800: '30m', 3600: '1h', 14400: '4h', 86400: '1d' }, NOME_BYBIT = { ...NOME, 300: '5min', 900: '15min', 1800: '30min' };

// Um pedido que falha por causa da rede repete-se uma vez. Um "não existe" (4xx) não se repete.
const pedir2 = (u) => pedir(u).catch((e) => (e.status >= 400 && e.status < 500 && e.status !== 429 ? Promise.reject(e) : new Promise((ok) => setTimeout(ok, 400)).then(() => pedir(u))));

// Parte um intervalo em pedidos de n pontos
const partir = (de, ate, p, n) => { const r = []; for (let a = de; a <= ate; a += n * p) r.push([a, Math.min(ate, a + (n - 1) * p)]); return r; };

// O nome da moeda muda de bolsa para bolsa (1000PEPEUSDT são 1000 PEPE): experimentam-se os possíveis e guarda-se o que existir
const nomesBybit = {};
async function simboloBybit(moeda) {
  if (nomesBybit[moeda] !== undefined) return nomesBybit[moeda];
  for (const [s, e] of [[`${moeda}USDT`, 1], [`1000${moeda}USDT`, 1e3], [`${moeda}1000USDT`, 1e3], [`10000${moeda}USDT`, 1e4], [`1000000${moeda}USDT`, 1e6]]) {
    const r = await pedir(`${BYBIT}/tickers?category=linear&symbol=${s}`);
    if (r.retCode === 0 && r.result?.list?.length) return (nomesBybit[moeda] = { s, e });
  }
  return (nomesBybit[moeda] = null);
}
const umLado = (x) => (x.singleOpenInterest ? Number(x.singleOpenInterest) : Number(x.openInterest) / 2);

// historico(moeda, período, de, ate) devolve [[instante, moedas]]; agora(moeda) devolve as moedas; null se a moeda não existir lá
const FONTES = {
  binance: {
    async historico(moeda, p, de, ate) {
      const f = moedas.get(moeda)?.futuros;
      if (!f) return null;
      const r = await Promise.all(partir(de, ate, p, 500).map(([a, b]) => pedir2(`${FAPI}/futures/data/openInterestHist?symbol=${f.s}&period=${NOME[p]}&limit=500&startTime=${a * 1000}&endTime=${b * 1000}`)));
      return r.flat().map((x) => [x.timestamp / 1000, Number(x.sumOpenInterest) * f.e]);
    },
    async agora(moeda) {
      const f = moedas.get(moeda)?.futuros;
      return f ? Number((await pedir(`${FAPI}/fapi/v1/openInterest?symbol=${f.s}`)).openInterest) * f.e : null;
    },
  },
  bybit: {
    async historico(moeda, p, de, ate) {
      const f = await simboloBybit(moeda);
      if (!f) return null;
      const r = await Promise.all(partir(de, ate, p, 200).map(([a, b]) => pedir2(`${BYBIT}/open-interest?category=linear&symbol=${f.s}&intervalTime=${NOME_BYBIT[p]}&limit=200&startTime=${a * 1000}&endTime=${b * 1000}`)));
      return r.flatMap((x) => x.result?.list || []).map((x) => [Number(x.timestamp) / 1000, umLado(x) * f.e]);
    },
    async agora(moeda) {
      const f = await simboloBybit(moeda);
      return f ? umLado((await pedir(`${BYBIT}/tickers?category=linear&symbol=${f.s}`)).result.list[0]) * f.e : null;
    },
  },
  gate: {
    // Aqui cada ponto traz a hora a que o período começou, mas o valor é o do fim
    async historico(moeda, p, de, ate) {
      try {
        const r = (await Promise.all(partir(de - p, ate, p, 2000).map(([a, b]) => pedir2(`${GATE}/contract_stats?contract=${moeda}_USDT&interval=${NOME[p]}&from=${a}&limit=${Math.round((b - a) / p) + 1}`)))).flat();
        return r.filter((x) => x.mark_price > 0).map((x) => [x.time + p, x.open_interest_usd / x.mark_price / 2]);
      } catch (e) { if (e.status === 400 || e.status === 404) return null; throw e; }
    },
    async agora(moeda) {
      try {
        const [x] = await pedir(`${GATE}/tickers?contract=${moeda}_USDT`);
        return x ? (Number(x.total_size) * Number(x.quanto_multiplier)) / 2 : null;
      } catch (e) { if (e.status === 400 || e.status === 404) return null; throw e; }
    },
  },
};

// O open interest de um gráfico aberto. As bolsas que contam ficam decididas ao abrir: se uma falhar a meio, as velas não dão um salto.
export class OpenInterest {
  constructor(moeda, tf, soBinance) {
    Object.assign(this, { moeda, p: PERIODO[tf] || 3600, pedir: soBinance ? ['binance'] : ['binance', 'bybit', 'gate'], fontes: null, pontos: {}, de: 0, ate: 0, amostras: [], falhas: [] });
  }

  // Vai buscar os pontos entre dois instantes (em segundos). Se já houver uma parte, pede só o que falta de cada lado.
  async carregar(de, ate) {
    const { p } = this, agora = Date.now() / 1000;
    de = Math.max(Math.floor(de / p) * p, Math.ceil((agora - HISTORICO) / p) * p); ate = Math.floor(Math.min(ate, agora) / p) * p;
    if (ate < de) return;
    if (this.fontes?.length) { // já com as bolsas decididas
      const { de: tinha } = this;
      if (ate > this.ate) await this.juntar(this.ate, ate);
      if (de < tinha) await this.juntar(de, tinha - p);
      return;
    }
    await this.juntar(de, ate);
  }
  async juntar(de, ate) {
    const { p } = this, quais = this.fontes ?? this.pedir, r = await Promise.allSettled(quais.map((f) => FONTES[f].historico(this.moeda, p, de, ate)));
    // Com as bolsas já decididas, um troço que falha fica por pedir (volta a tentar-se mais tarde) em vez de deixar um buraco para sempre
    if (this.fontes && r.some((x) => x.status === 'rejected')) throw r.find((x) => x.status === 'rejected').reason;
    if (!this.fontes) {
      this.falhas = quais.filter((_, i) => r[i].status === 'rejected');
      this.fontes = quais.filter((_, i) => r[i].value?.some(([t, q]) => q > 0 && t <= ate + 60));
    }
    quais.forEach((f, i) => { if (this.fontes.includes(f)) for (const [t, q] of r[i].value || []) if (q > 0 && t <= ate + 60) (this.pontos[f] ||= new Map()).set(Math.round(t / p) * p, q); });
    this.de = this.de ? Math.min(this.de, de) : de;
    this.ate = this.fontes.length ? Math.min(...this.fontes.map((f) => Math.max(...this.pontos[f].keys()))) : 0;
  }

  // Valor deste momento, somado. Fica guardado: as bolsas demoram um ou dois minutos a publicar cada ponto.
  async atualizar() {
    if (!this.fontes?.length) return;
    const r = await Promise.all(this.fontes.map((f) => FONTES[f].agora(this.moeda)));
    if (r.every((q) => q > 0)) { this.amostras.push([Date.now() / 1000, r.reduce((s, q) => s + q, 0)]); if (this.amostras.length > 2000) this.amostras.splice(0, 500); }
  }

  // Soma das bolsas num instante, com o último ponto que cada uma já tinha dado. Se faltar alguma, não há valor.
  em(t) {
    const g = Math.floor(t / this.p) * this.p;
    let soma = 0;
    for (const f of this.fontes || []) {
      const q = this.pontos[f].get(g) ?? this.pontos[f].get(g - this.p);
      if (q === undefined) return null;
      soma += q;
    }
    return soma || null;
  }
  // Uma vela por vela do gráfico: { o, h, l, c }. Abre onde a anterior fechou; o máximo e o mínimo saem dos pontos das bolsas que
  // caem dentro dela e, na parte que elas ainda não publicaram, do que se foi lendo em direto.
  velas(velas, s) {
    const { p, amostras } = this;
    let j = 0, fecho = null, visto = -Infinity; // visto: instante do último valor que veio mesmo de uma bolsa
    return velas.map((v) => {
      const fim = v.t + s, base = v.t <= this.ate ? this.em(v.t) : null, o = base ?? fecho;
      if (base !== null && fecho === null) visto = v.t;
      let c = null, h = -Infinity, l = Infinity, primeiro = null;
      const junta = (q, t) => { if (q > 0) { primeiro ??= q; c = q; visto = t; if (q > h) h = q; if (q < l) l = q; } };
      for (let g = (Math.floor(v.t / p) + 1) * p; g <= fim && g <= this.ate; g += p) junta(this.em(g), g);
      while (j < amostras.length && amostras[j][0] <= v.t) j++;
      for (let k = j; k < amostras.length && amostras[k][0] <= fim; k++) if (amostras[k][0] > this.ate) junta(amostras[k][1], amostras[k][0]);
      // Sem nada de novo dentro dela (velas mais curtas do que os pontos): fica onde estava, mas só enquanto o último valor verdadeiro
      // for recente. Num buraco de dados não se inventam velas planas.
      if (c === null && o !== null && v.t - visto <= 2 * p) c = o;
      if (c === null) return (fecho = null);
      fecho = c;
      const a = o ?? primeiro;
      return { o: a, h: Math.max(h, a, c), l: Math.min(l, a, c), c };
    });
  }
}
