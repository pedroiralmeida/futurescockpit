// Open interest: quantos contratos estão abertos neste momento, contados em moedas. Sobe quando entra dinheiro novo em posições
// e desce quando elas se fecham.
//
// Lê-se diretamente de três bolsas. Um contrato junta sempre um long e um short: a Binance conta-o uma vez, a Bybit e a Gate
// contam os dois lados, por isso essas dividem-se por dois.
//
// Até onde se pode recuar: a API da Binance dá 30 dias e para trás há os ficheiros diários dela (ver oi-antigo.js), a Bybit guarda tudo
// e a Gate 180 dias. O que tem mais de 30 dias só se vai buscar quando se recua no gráfico até lá.
import { pedir, mediana } from './util.js';
import { dadosDe } from './mercado.js';

export const NOMES_OI = { binance: 'Binance', bybit: 'Bybit', gate: 'Gate' };
const FAPI = 'https://fapi.binance.com', BYBIT = 'https://api.bybit.com/v5/market', GATE = 'https://api.gateio.ws/api/v4/futures/usdt';
const DIA = 86400, HISTORICO = 30 * DIA - 3600, GATE_GUARDA = 180 * DIA - 7200;
export const OI_COMECA = Date.UTC(2020, 8, 1) / 1000; // o primeiro ficheiro da Binance
const FICHEIROS_DESDE = Date.UTC(2021, 11, 3) / 1000; // uma moeda com ficheiros desde aqui já existia antes, só que não há registo

// De quanto em quanto tempo há um ponto, para cada tempo de vela. São mais finos do que a vela, para ela ter máximo e mínimo. O mais
// fino que existe são 5 minutos: as velas de 1 e de 5 minutos só ganham pavios com o que se lê em direto.
const PERIODO = { '1m': 300, '5m': 300, '15m': 300, '30m': 900, '1h': 900, '4h': 3600, '12h': 14400, '1d': 14400, '1w': 86400 };
const NOME = { 300: '5m', 900: '15m', 1800: '30m', 3600: '1h', 14400: '4h', 86400: '1d' }, NOME_BYBIT = { ...NOME, 300: '5min', 900: '15min', 1800: '30min' };

// Um pedido que falha por causa da rede repete-se uma vez. Um "não existe" (4xx) não se repete.
const pedir2 = (u) => pedir(u).catch((e) => (e.status >= 400 && e.status < 500 && e.status !== 429 ? Promise.reject(e) : new Promise((ok) => setTimeout(ok, 400)).then(() => pedir(u))));

// Parte um intervalo em pedidos de n pontos
const partir = (de, ate, p, n) => { const r = []; for (let a = de; a <= ate; a += n * p) r.push([a, Math.min(ate, a + (n - 1) * p)]); return r; };

// O nome da moeda muda de bolsa para bolsa (1000PEPEUSDT são 1000 PEPE): experimentam-se os possíveis e guarda-se o que existir
// A mesma sigla pode ser também a de uma ação (a PURR, a ON, a CAT…): essas não contam, e as bolsas dizem quais são
const nomesBybit = {}, acoesGate = {};
// O nome que a Bybit dá a algumas, e que não se adivinha (vistas uma a uma a 2/1/2027, pelo preço de uma semana)
export const NA_BYBIT = { PUMP: 'PUMPFUN', NEIRO: 'NEIROCTO', LAYER: 'SOLAYER', PLAY: 'PLAYSOUT', BEAMX: 'BEAM', BROCCOLI714: 'BROCCOLI', SKYAI: 'SKYAI1', DATAIP: 'DATA' };
const acaoNaGate = async (moeda) => (acoesGate[moeda] ??= (await pedir(`${GATE}/contracts/${moeda}_USDT`)).contract_type === 'stocks');
export async function simboloBybit(moeda) {
  if (nomesBybit[moeda] !== undefined) return nomesBybit[moeda];
  const la = NA_BYBIT[moeda] || moeda;
  for (const [s, e] of [[`${la}USDT`, 1], [`1000${la}USDT`, 1e3], [`${la}1000USDT`, 1e3], [`10000${la}USDT`, 1e4], [`1000000${la}USDT`, 1e6]]) {
    const r = await pedir2(`${BYBIT}/tickers?category=linear&symbol=${s}`);
    if (r.retCode === 0 && r.result?.list?.length && (await pedir(`${BYBIT}/instruments-info?category=linear&symbol=${s}`)).result?.list?.[0]?.symbolType !== 'stock') return (nomesBybit[moeda] = { s, e });
  }
  return (nomesBybit[moeda] = null);
}
const umLado = (x) => (x.singleOpenInterest ? Number(x.singleOpenInterest) : Number(x.openInterest) / 2);

// historico(moeda, período, de, ate, aberturas) devolve [[instante, moedas]]; agora(moeda) devolve as moedas; null se a moeda não
// existir lá. aberturas: ver oi-antigo.js
const FONTES = {
  binance: {
    async historico(moeda, p, de, ate, aberturas) {
      const f = dadosDe(moeda)?.futuros;
      if (!f) return null;
      const corte = Math.ceil((Date.now() / 1000 - HISTORICO) / p) * p; // daqui para a frente responde a API
      const [antigos, ...r] = await Promise.all([
        de < corte ? import('./oi-antigo.js').then((m) => m.pontosAntigos(f.s, f.e, p, de, Math.min(ate, corte - p), aberturas)) : [],
        ...partir(Math.max(de, corte), ate, p, 500).map(([a, b]) => pedir2(`${FAPI}/futures/data/openInterestHist?symbol=${f.s}&period=${NOME[p]}&limit=500&startTime=${a * 1000}&endTime=${b * 1000}`)),
      ]);
      return [...antigos, ...r.flat().map((x) => [x.timestamp / 1000, Number(x.sumOpenInterest) * f.e])];
    },
    async agora(moeda) {
      const f = dadosDe(moeda)?.futuros;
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
      de = Math.max(de, Math.ceil((Date.now() / 1000 - GATE_GUARDA) / p + 1) * p);
      if (ate < de) return [];
      try {
        if (await acaoNaGate(moeda)) return null;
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
  // passado: é para um trade que já fechou, que pode ser de há mais de 30 dias
  constructor(moeda, tf, soBinance, passado = false) {
    // pontos: Map por bolsa; primeiro e ultimo: o instante do ponto mais antigo e do mais novo de cada uma; de e ate: o que já se pediu
    Object.assign(this, { moeda, p: PERIODO[tf] || 3600, pedir: soBinance ? ['binance'] : ['binance', 'bybit', 'gate'], passado, fontes: null, pontos: {}, primeiro: {}, ultimo: {}, de: 0, ate: 0, amostras: [], falhas: [], tras: {}, pesos: {} });
  }

  // Vai buscar os pontos entre dois instantes (em segundos). Se já houver uma parte, pede só o que falta. No gráfico de agora fica-se
  // pelos últimos 30 dias, que se leem depressa: o que está para trás só vem quando se recua até lá.
  async carregar(de, ate, aberturas) {
    const { p } = this, agora = Date.now() / 1000;
    de = Math.max(Math.floor(de / p) * p, this.passado ? OI_COMECA : Math.ceil((agora - HISTORICO) / p) * p); ate = Math.floor(Math.min(ate, agora) / p) * p;
    if (ate < de) return;
    if (this.fontes?.length) { // já com as bolsas decididas
      const { de: tinha } = this;
      if (ate > this.ate) await this.juntar(this.ate, ate, aberturas);
      if (de < tinha) await this.juntar(de, tinha - p, aberturas);
      return;
    }
    await this.juntar(de, ate, aberturas);
  }
  // Para trás do que já se tem, um troço de cada vez, até ao instante que se quer
  async recuar(alvo, aberturas) {
    const { p } = this, troco = Math.min(60 * DIA, Math.max(10 * DIA, 300 * p));
    alvo = Math.max(OI_COMECA, Math.floor(alvo / p) * p);
    if (this.fontes?.length && alvo < this.de) await this.juntar(Math.max(alvo, this.de - troco), this.de - p, aberturas);
  }
  async juntar(de, ate, aberturas) {
    const { p } = this, quais = this.fontes ?? this.pedir; this.aMeio = (this.aMeio || 0) + 1;
    const r = await Promise.allSettled(quais.map((f) => FONTES[f].historico(this.moeda, p, de, ate, aberturas))); this.aMeio--;
    // Com as bolsas já decididas, um troço que falha fica por pedir (volta a tentar-se mais tarde) em vez de deixar um buraco para sempre
    if (this.fontes && r.some((x) => x.status === 'rejected')) throw r.find((x) => x.status === 'rejected').reason;
    if (!this.fontes) {
      this.falhas = quais.filter((_, i) => r[i].status === 'rejected');
      this.fontes = quais.filter((_, i) => r[i].value?.some(([t, q]) => q > 0 && t <= ate + 60));
    }
    quais.forEach((f, i) => { if (this.fontes.includes(f)) this.por(f, r[i].value || [], ate); });
    this.de = this.de ? Math.min(this.de, de) : de; this.tras = {}; this.pesos = {};
    this.ate = this.fontes.length ? Math.min(...this.fontes.map((f) => this.ultimo[f])) : 0;
  }
  por(f, pontos, ate) {
    const { p } = this, m = (this.pontos[f] ||= new Map());
    for (const [t, q] of pontos) {
      if (!(q > 0 && t <= ate + 60)) continue;
      const k = Math.round(t / p) * p;
      m.set(k, q);
      this.primeiro[f] = Math.min(this.primeiro[f] ?? k, k); this.ultimo[f] = Math.max(this.ultimo[f] ?? k, k);
    }
  }
  // Uma bolsa que não respondeu ao abrir volta a tentar-se de minuto a minuto. Quando vier, entra com a história toda, para as velas não darem um salto.
  async tentarFaltas() {
    if (!this.fontes?.length || !this.falhas.length || Date.now() - (this.tentou ?? 0) < 60000) return;
    this.tentou = Date.now();
    for (const f of [...this.falhas]) {
      const { de } = this, ate = Math.floor(Date.now() / 1000 / this.p) * this.p, r = await FONTES[f].historico(this.moeda, this.p, de, ate).catch(() => undefined);
      if (r === undefined || de !== this.de || this.aMeio) continue; // ainda não respondeu, ou está-se a recuar no gráfico (ficava sem o troço que já vinha a caminho): fica para a próxima
      this.falhas = this.falhas.filter((x) => x !== f);
      if (!r?.some(([t, q]) => q > 0 && t <= ate + 60)) continue; // afinal não tem a moeda
      this.fontes = this.pedir.filter((x) => x === f || this.fontes.includes(x)); this.por(f, r, ate);
      this.amostras = []; this.tras = {}; this.pesos = {}; this.ate = Math.min(...this.fontes.map((x) => this.ultimo[x]));
    }
  }

  // Valor deste momento, somado. Fica guardado: as bolsas demoram um ou dois minutos a publicar cada ponto.
  async atualizar() {
    if (!this.fontes?.length) return;
    await this.tentarFaltas();
    const r = await Promise.all(this.fontes.map((f) => FONTES[f].agora(this.moeda)));
    if (r.every((q) => q > 0)) { this.amostras.push([Date.now() / 1000, r.reduce((s, q) => s + q, 0)]); if (this.amostras.length > 2000) this.amostras.splice(0, 500); }
  }

  // O que há para trás do primeiro ponto de uma bolsa: '' se ainda não se procurou o bastante; 'nasceu' se a moeda só lá entrou nesse
  // dia (antes disso não havia contratos nenhuns); 'acaba' se é a bolsa que não guarda mais para trás.
  antes(f) {
    if (this.tras[f]) return this.tras[f];
    const p1 = this.primeiro[f], agora = Date.now() / 1000;
    if (f === 'gate' && p1 < agora - GATE_GUARDA + 3 * DIA) return (this.tras.gate = 'acaba');
    if (p1 - this.de <= 3 * DIA) return '';
    if (f === 'gate') return (this.tras.gate = 'nasceu');
    if (f === 'binance') return (this.tras.binance = p1 > FICHEIROS_DESDE ? 'nasceu' : 'acaba');
    // Na Bybit não se sabe. Uma moeda acabada de entrar começa com poucos contratos abertos, e uma série cortada a meio não.
    const depois = [];
    for (let g = p1; g < p1 + 10 * DIA; g += this.p) if (this.pontos[f].has(g)) depois.push(this.pontos[f].get(g));
    return (this.tras[f] = depois[0] < mediana(depois) / 2 ? 'nasceu' : 'acaba');
  }
  // Quantas vezes a soma com esta bolsa era maior do que sem ela, nos primeiros dias que ela ainda guarda. Contam as que continuam para trás.
  pesoDe(f) {
    if (this.pesos[f]) return this.pesos[f];
    const p1 = this.primeiro[f], outras = this.fontes.filter((x) => x !== f && this.primeiro[x] < p1), r = [];
    for (let g = p1; g < p1 + 10 * DIA; g += this.p) {
      const q = this.pontos[f].get(g), s = outras.reduce((t, x) => t + (this.pontos[x].get(g) ?? NaN), 0);
      if (q > 0 && s > 0) r.push(1 + q / s);
    }
    return (this.pesos[f] = r.length ? mediana(r) : 1);
  }
  // Que bolsas têm um ponto neste instante, e se a soma conta com o peso de outra que não guarda tanto tempo
  quais(t) {
    const fs = this.fontes || [], tem = fs.filter((f) => t >= this.primeiro[f]);
    return { tem, estimado: fs.some((f) => !tem.includes(f) && this.antes(f) === 'acaba') };
  }

  // Soma das bolsas num instante, com o último ponto que cada uma já tinha dado. Se faltar alguma, não há valor.
  // Para trás do que uma bolsa guarda, a soma das outras multiplica-se pelo peso que ela tinha: sem isso o gráfico dava ali um salto que
  // nunca aconteceu.
  em(t) {
    const g = Math.floor(t / this.p) * this.p;
    let soma = 0, vezes = 1;
    for (const f of this.fontes || []) {
      const q = this.pontos[f].get(g) ?? this.pontos[f].get(g - this.p);
      if (q !== undefined) { soma += q; continue; }
      const a = g < this.primeiro[f] ? this.antes(f) : '';
      if (!a || (a === 'acaba' && f === 'binance')) return null; // a Binance é a maior: sem ela não se faz a conta
      if (a === 'acaba') vezes *= this.pesoDe(f);
    }
    return soma ? soma * vezes : null;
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
