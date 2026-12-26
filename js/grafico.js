// O gráfico: velas, CVD, RSI e open interest, cada um no seu painel. Mostra só os que a aba em uso pedir. Desenhado com a biblioteca
// aberta do TradingView (Lightweight Charts). O que se desenha por cima das velas está em desenhos.js.
import { createChart, createSeriesMarkers, CandlestickSeries, LineSeries, LineStyle, CrosshairMode } from './vendor/lightweight-charts.mjs';
import { velas as pedirVelas, seguirVelas, garantirMoeda, tempo, TEMPOS, fonteDe, NOMES_FONTE } from './mercado.js';
import { Rsi, cvd, delta } from './indicadores.js';
import { OpenInterest, NOMES_OI } from './oi.js';
import { el, num, comSinal, curto, preco, casasDoPreco, adiar } from './util.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const HORA = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' });
const DIA = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short' });
const COMPLETA = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
// Open interest: com casas que cheguem para se ver mexer
const grande = (x) => (Math.abs(x) >= 1e12 ? num(x / 1e12, 3) + ' biliões' : Math.abs(x) >= 1e9 ? num(x / 1e9, 3) + ' mil M' : Math.abs(x) >= 1e6 ? num(x / 1e6, 2) + ' M' : num(x, Math.abs(x) >= 1000 ? 0 : 1));
const PAINEIS = ['preco', 'cvd', 'rsi', 'oi'];
export const LETRA = "Inter, 'Segoe UI', system-ui, sans-serif";
const SO_DIA = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export class Grafico {
  constructor(tela, { prefs, vista, aoPreco = () => {}, aoEstado = () => {}, aoAfastar = () => {} }) {
    Object.assign(this, { tela, prefs, vista, aoPreco, aoEstado, aoAfastar, velas: [], versao: 0, pedido: 0, linhas: [], casas: 2, series: {}, paineis: [] });
    this.chart = createChart(tela, {
      autoSize: true,
      // O crédito que a licença da biblioteca pede está na aba Conta, em vez do símbolo em cima do gráfico
      layout: { background: { color: css('--painel') }, textColor: css('--texto-2'), fontFamily: LETRA, fontSize: 11, attributionLogo: false,
        panes: { separatorColor: css('--linha'), separatorHoverColor: css('--aceso') + '66', enableResize: true } },
      grid: { vertLines: { color: css('--grelha') }, horzLines: { color: css('--grelha') } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') }, horzLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') } },
      rightPriceScale: { borderColor: css('--linha'), minimumWidth: 66 },
      timeScale: { borderColor: css('--linha'), timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 7, minBarSpacing: 1.2,
        tickMarkFormatter: (t, tipo) => (tipo >= 3 ? HORA.format(t * 1000) : tipo === 2 ? DIA.format(t * 1000) : tipo === 1 ? new Date(t * 1000).toLocaleDateString('pt-PT', { month: 'long' }) : String(new Date(t * 1000).getUTCFullYear())) },
      localization: { timeFormatter: (t) => (tempo(this.tf).s >= 86400 ? SO_DIA : COMPLETA).format(t * 1000) },
      handleScale: { axisPressedMouseMove: { time: true, price: true } },
      kineticScroll: { touch: true, mouse: false },
    });
    this.legendas = Object.fromEntries(PAINEIS.map((q) => [q, el(`div.legenda.de-${q}`)]));
    tela.append(...Object.values(this.legendas));
    this.recalcular(); this.montar();
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (!r) return;
      if (r.from < 60) this.maisAntigas();
      this.aoAfastar(r.to < this.velas.length - 3);
    });
    this.chart.subscribeCrosshairMove((p) => { this.cursor = p.time && p.point ? p.time : null; this.legendar(); });
    this.chart.subscribeClick((p) => {
      if (!this.aEscolher || !this.series.preco || !p.point || (p.paneIndex ?? 0) !== 0) return;
      const px = this.series.preco.coordinateToPrice(p.point.y);
      if (px > 0) this.aEscolher(Number(px.toFixed(this.casas)));
    });
    new ResizeObserver(adiar(() => this.arrumarLegendas(), 60)).observe(tela);
  }

  // (Re)cria os painéis que a aba em uso quer ver: { preco, cvd, rsi, oi, peso }. peso é a parte da altura que fica para as velas
  montar() {
    const janela = this.velas.length ? this.chart.timeScale().getVisibleLogicalRange() : null;
    for (const s of Object.values(this.series)) this.chart.removeSeries(s);
    this.series = {}; this.linhasFeitas = []; this.margens = {};
    const v = this.vista();
    this.paineis = PAINEIS.filter((q) => v[q]);
    this.paineis.forEach((q, i) => { this.series[q] = this[`serie_${q}`](i); });
    const panes = this.chart.panes(), n = this.paineis.length, peso = v.preco && n > 1 ? v.peso ?? 0.62 : 0;
    this.paineis.forEach((q, i) => panes[i].setStretchFactor(q === 'preco' ? peso || 1 : (1 - peso) / (n - (v.preco ? 1 : 0))));
    if (this.velas.length) { this.recalcular(); this.pintar(); if (janela) this.chart.timeScale().setVisibleLogicalRange(janela); }
    this.desenharLinhas(); this.marcarTrade(); this.desenhos?.ligar(this.series.preco); this.abrirOi();
    requestAnimationFrame(() => requestAnimationFrame(() => this.arrumarLegendas()));
  }
  formatoPreco() { return { type: 'custom', minMove: 10 ** -this.casas, formatter: (p) => preco(p, this.casas) }; }
  serie_preco(i) {
    const verde = css('--long'), vermelho = css('--short');
    return this.chart.addSeries(CandlestickSeries, { upColor: verde, downColor: vermelho, borderVisible: false, wickUpColor: verde, wickDownColor: vermelho, priceFormat: this.formatoPreco(),
      lastValueVisible: !this.trade, priceLineVisible: !this.trade }, i); // num trade passado, o último preço à vista não interessa
  }
  serie_cvd(i) {
    const s = this.chart.addSeries(LineSeries, { color: css('--azul-letra'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: { type: 'custom', minMove: 1e-6, formatter: curto } }, i);
    s.createPriceLine({ price: 0, color: css('--texto-3'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false });
    return s;
  }
  serie_rsi(i) {
    const s = this.chart.addSeries(LineSeries, { color: css('--azul-letra'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: { type: 'custom', minMove: 0.1, formatter: (x) => num(x, 1), tickmarksFormatter: (v) => v.map(() => '') },
      autoscaleInfoProvider: () => ({ priceRange: { minValue: 8, maxValue: 92 } }) }, i);
    for (const [x, cor, estilo] of [[this.prefs().sobrecompra, css('--texto-3'), LineStyle.Dashed], [50, css('--aceso'), LineStyle.Dotted], [this.prefs().sobrevenda, css('--texto-3'), LineStyle.Dashed]]) {
      s.createPriceLine({ price: x, color: cor, lineWidth: 1, lineStyle: estilo, axisLabelVisible: x !== 50, axisLabelColor: css('--painel'), axisLabelTextColor: css('--texto-2'), title: '' });
    }
    return s;
  }

  serie_oi(i) {
    // Em velas: verde quando entram contratos nessa vela, vermelha quando saem
    const verde = css('--long'), vermelho = css('--short');
    return this.chart.addSeries(CandlestickSeries, { upColor: verde, downColor: vermelho, borderVisible: false, wickUpColor: verde, wickDownColor: vermelho, priceLineVisible: false, priceFormat: { type: 'custom', minMove: 1e-6, formatter: curto } }, i);
  }

  // ---------- Dados ----------
  async abrir(moeda, tf) {
    const n = ++this.pedido;
    this.parar?.();
    if (moeda !== this.moeda) this.desenhos?.mudouMoeda();
    Object.assign(this, { moeda, tf, velas: [], semMais: false, aCarregar: true, cursor: null });
    this.legendar();
    this.aoEstado('a carregar');
    const f = fonteDe(moeda);
    if (!f) { this.limpar(); this.aoEstado('sem grafico'); return; }
    let v;
    try { v = await pedirVelas(moeda, tf, { limite: 1000 }); } catch (e) {
      if (n !== this.pedido) return;
      console.warn(e); this.aCarregar = false; this.aoEstado('erro');
      this.tentar = setTimeout(() => { if (n === this.pedido) this.abrir(moeda, tf); }, 6000);
      return;
    }
    if (n !== this.pedido) return;
    this.velas = v; this.fonte = f.fonte; this.aCarregar = false;
    this.ancora = v[0]?.t; // o CVD vale zero aqui, mesmo que depois se carreguem velas mais antigas
    this.casas = f.passo ? Math.max(0, Math.round(-Math.log10(f.passo) + 0.499)) : casasDoPreco(v.at(-1)?.c);
    this.series.preco?.applyOptions({ priceFormat: this.formatoPreco() });
    for (const s of Object.values(this.series)) s.priceScale().applyOptions({ autoScale: true });
    this.recalcular(); this.pintar(); this.desenharLinhas(); this.abrirOi();
    requestAnimationFrame(() => this.arrumarLegendas());
    const largura = this.tela.clientWidth - 70;
    this.chart.timeScale().applyOptions({ barSpacing: largura < 500 ? 5.5 : 7 });
    this.chart.timeScale().scrollToRealTime();
    this.aoEstado('ligado');
    if (v.length) this.aoPreco(v.at(-1).c);
    this.parar = seguirVelas(moeda, tf, (x) => { if (n === this.pedido) this.chegou(x); }, (e) => { if (n === this.pedido) this.aoEstado(e); });
  }
  limpar() { this.velas = []; this.recalcular(); this.pintar(); }

  // Mostra um trade já fechado: as velas à volta dele, com a entrada e as saídas marcadas. Não segue o preço em direto.
  async abrirTrade(t) {
    const n = ++this.pedido, ini = t.aberta / 1000, fim = t.fechada / 1000, ANTES = 40, DEPOIS = 25, AQUECER = 250; // velas (as de aquecer são para o RSI)
    this.parar?.(); this.parar = null; this.trade = null;
    // O tempo de cada vela é escolhido de modo a que o trade caiba em 60
    const tf = (TEMPOS.find((x) => (fim - ini) / x.s <= 60) || TEMPOS.at(-1)).id, s = tempo(tf).s;
    Object.assign(this, { moeda: t.moeda, tf, velas: [], linhas: [], semMais: true, aCarregar: true, cursor: null });
    this.montar(); this.legendar(); this.aoEstado('a carregar');
    let v = [], f;
    try {
      await garantirMoeda(t.moeda); f = fonteDe(t.moeda);
      if (f) v = await pedirVelas(t.moeda, tf, { desde: Math.floor(ini / s) * s - (ANTES + AQUECER) * s, ate: Math.floor(Math.min(Date.now() / 1000, fim + DEPOIS * s)), limite: 1000 });
    } catch (e) { console.warn(e); if (n === this.pedido) this.aoEstado('erro'); return; }
    if (n !== this.pedido) return;
    if (!v.length) return this.aoEstado('sem grafico');
    Object.assign(this, { velas: v, fonte: f.fonte, aCarregar: false, trade: t, casas: f.passo ? Math.max(0, Math.round(-Math.log10(f.passo) + 0.499)) : casasDoPreco(t.entrada) });
    const i = this.indiceEm(ini), j = this.indiceEm(fim);
    this.ancora = v[Math.max(0, i - ANTES)].t; // o CVD começa do zero onde começa o que se vê
    // Se saiu no stop ou no alvo, a linha da saída já é essa
    this.linhas = [{ preco: t.entrada, cor: 'texto-2', texto: 'Entrada' }, { preco: t.saida, cor: t.pnl >= 0 ? 'long' : 'short', texto: 'Saída' },
      { preco: t.motivo === 'stop' ? null : t.stop, cor: 'short', texto: 'Stop', tracejada: true }, { preco: t.motivo === 'alvo' ? null : t.alvo, cor: 'long', texto: 'Alvo', tracejada: true }];
    this.montar();
    this.chart.timeScale().setVisibleLogicalRange({ from: i - ANTES, to: Math.min(j + DEPOIS, v.length + 4) });
    this.aoEstado('ligado');
  }
  // Vela onde calha um instante (em segundos)
  indiceEm(seg) {
    let a = 0, b = this.velas.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (this.velas[m].t <= seg) a = m; else b = m - 1; }
    return a;
  }
  // O mesmo, mas também para lá das velas carregadas: a cripto não fecha, por isso basta contar a partir das pontas
  posicaoDe(seg) {
    const s = tempo(this.tf).s, u = this.velas.length - 1, ini = this.velas[0].t, fim = this.velas[u].t;
    return seg < ini ? Math.floor((seg - ini) / s) : seg >= fim ? u + Math.floor((seg - fim) / s) : this.indiceEm(seg);
  }
  tempoEm(i) { const s = tempo(this.tf).s, u = this.velas.length - 1; return i < 0 ? this.velas[0].t + i * s : i > u ? this.velas[u].t + (i - u) * s : this.velas[i].t; }
  marcarTrade() {
    const s = this.series.preco, t = this.trade;
    if (!s || !t || !this.velas.length) return;
    const NOMES = { reforço: 'Reforço', parcial: 'Saída parcial' }; // a entrada e a saída já têm uma linha com o nome
    const vela = (ms) => this.velas[this.indiceEm(ms / 1000)].t;
    createSeriesMarkers(s, [...t.eventos].sort((a, b) => a.t - b.t).map((e) => {
      const entra = e.pnl === undefined, compra = (t.lado === 'long') === entra;
      return { time: vela(e.t), price: e.preco, position: compra ? 'atPriceBottom' : 'atPriceTop', shape: compra ? 'arrowUp' : 'arrowDown', size: 1.4, color: css(entra ? '--texto' : e.pnl >= 0 ? '--long' : '--short'), text: NOMES[e.tipo] ? `${NOMES[e.tipo]} ${preco(e.preco, this.casas)}` : '' };
    }));
    const [a, b] = [vela(t.aberta), vela(t.fechada)];
    if (a === b) return;
    this.series.ligacao = this.chart.addSeries(LineSeries, { color: css(t.pnl >= 0 ? '--long' : '--short'), lineWidth: 2, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: this.formatoPreco() }, 0);
    this.series.ligacao.setData([{ time: a, value: t.entrada }, { time: b, value: t.saida }]);
  }

  recalcular() {
    const p = this.prefs();
    this.versao++;
    this.rsi = new Rsi(p.rsi).carregar(this.velas.map((v) => v.c));
    this.temCvd = this.velas.some((v) => v.vc !== null);
    this.cvd = this.temCvd ? cvd(this.velas, { reinicio: p.cvd, ancora: this.ancora }) : [];
  }
  pintar() {
    const linha = (vals) => this.velas.map((v, i) => (vals[i] === null || vals[i] === undefined ? { time: v.t } : { time: v.t, value: vals[i] }));
    this.series.preco?.setData(this.velas.map((v) => ({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c })));
    this.series.rsi?.setData(linha(this.rsi.valores));
    this.series.cvd?.setData(this.temCvd ? linha(this.cvd) : []);
    this.pintarOi();
    this.legendar();
  }

  // Chegou uma vela da ligação em direto
  chegou(v) {
    const u = this.velas.at(-1), s = tempo(this.tf).s;
    if (!u) return;
    if (v.t < u.t) {
      // Fecho da vela anterior a chegar depois de já ter começado a nova
      const i = this.velas.length - 2;
      if (this.velas[i]?.t === v.t && (this.velas[i].c !== v.c || this.velas[i].v !== v.v)) { this.velas[i] = v; this.recalcular(); this.pintar(); }
      return;
    }
    if (v.t > u.t + s * 1.5) { this.velas.push(v); return this.buraco(); }
    const i = v.t === u.t ? this.velas.length - 1 : this.velas.length;
    const nova = i === this.velas.length;
    this.velas[i] = v; this.versao++;
    const r = nova ? this.rsi.novaVela(v.c) : this.rsi.atualizar(v.c);
    if (this.temCvd) {
      const dia = this.prefs().cvd === 'dia' && Math.floor(v.t / 86400) !== Math.floor((this.velas[i - 1]?.t ?? 0) / 86400);
      this.cvd[i] = (dia ? 0 : this.cvd[i - 1] ?? 0) + (delta(v) ?? 0);
      this.series.cvd?.update({ time: v.t, value: this.cvd[i] });
    }
    this.series.preco?.update({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c });
    if (r !== null) this.series.rsi?.update({ time: v.t, value: r });
    if (nova) this.pintarOi();
    this.legendar();
    this.aoPreco(v.c);
  }

  // Faltam velas (a ligação esteve em baixo ou o telemóvel adormeceu): vão-se buscar e refaz-se a conta
  async buraco() {
    if (this.aTapar) return;
    this.aTapar = true;
    const n = this.pedido;
    try {
      const v = await pedirVelas(this.moeda, this.tf, { limite: 1000 });
      if (n !== this.pedido || !v.length) return;
      const antes = this.velas.filter((x) => x.t < v[0].t);
      // Mais tempo parado do que as velas pedidas alcançam: recomeça do princípio
      if (antes.length && v[0].t - antes.at(-1).t > tempo(this.tf).s * 1.5) return this.abrir(this.moeda, this.tf);
      this.velas = [...antes, ...v];
      this.recalcular(); this.pintar(); this.abrirOi(); this.aoPreco(v.at(-1).c);
    } catch (e) { console.warn(e); } finally { this.aTapar = false; }
  }
  acordar() { if (this.velas.length && !this.aCarregar) this.buraco(); }

  async maisAntigas() {
    if (this.aCarregar || this.semMais || !this.velas.length) return;
    this.aCarregar = true;
    const n = this.pedido;
    try {
      const v = (await pedirVelas(this.moeda, this.tf, { limite: 1000, ate: this.velas[0].t - 1 })).filter((x) => x.t < this.velas[0].t);
      if (n !== this.pedido) return;
      if (v.length < 2) { this.semMais = true; return; }
      this.velas = [...v, ...this.velas];
      this.recalcular(); this.pintar(); this.abrirOi();
    } catch (e) { console.warn(e); } finally { if (n === this.pedido) this.aCarregar = false; }
  }

  // ---------- Open interest ----------
  // Só se vai buscar enquanto o painel estiver à vista
  async abrirOi() {
    clearInterval(this.relogioOi);
    if (!this.series.oi || !this.velas.length) return;
    const so = this.prefs().oi.so === 'binance', chave = `${this.moeda}|${this.tf}|${so}`, de = this.velas[0].t, ate = this.velas.at(-1).t + tempo(this.tf).s;
    if (this.oi?.chave !== chave) { this.oi = Object.assign(new OpenInterest(this.moeda, this.tf, so), { chave }); this.pintarOi(); } // sai logo o da moeda anterior
    const oi = this.oi, certo = () => this.oi === oi && this.series.oi, passo = async () => { if (document.hidden && oi.amostras.length) return; await oi.atualizar(); if (certo()) this.pintarOi(); };
    this.relogioOi = setInterval(() => {
      if (!certo()) return clearInterval(this.relogioOi);
      if (oi.fontes?.length) passo().catch((e) => console.warn(e)); else if (oi.falhas.length && !document.hidden) { oi.fontes = null; this.abrirOi(); }
    }, 15000);
    // Um pedido de cada vez: mudar de aba e carregar velas podem pedir quase ao mesmo tempo
    oi.fila = (oi.fila || Promise.resolve()).catch(() => {}).then(() => oi.carregar(de, ate));
    try { await oi.fila; if (certo()) { this.pintarOi(); await passo(); } } catch (e) { console.warn(e); }
  }
  pintarOi() {
    if (!this.series.oi) return;
    const s = tempo(this.tf).s, dolar = this.prefs().oi.em === 'dolar', v = this.oi?.fontes?.length ? this.oi.velas(this.velas, s) : [];
    // Em dólares, cada ponta da vela vale ao preço dessa altura
    const emDolar = (x, k) => { const o = x.o * k.o, c = x.c * k.c, m = (k.o + k.c) / 2; return { o, c, h: Math.max(o, c, x.h * m), l: Math.min(o, c, x.l * m) }; };
    this.oiVelas = this.velas.map((k, i) => (v[i] ? (dolar ? emDolar(v[i], k) : v[i]) : null));
    this.series.oi.setData(this.velas.map((k, i) => { const x = this.oiVelas[i]; return x ? { time: k.t, open: x.o, high: x.h, low: x.l, close: x.c } : { time: k.t }; }));
    this.legendar();
  }
  legendaOi(i) {
    const { oi } = this, k = this.oiVelas?.[i], x = k?.c;
    if (!oi?.fontes) return [el('span', {}, 'a carregar')];
    const nomes = (l) => l.map((f) => NOMES_OI[f]).join(' + ');
    if (!oi.fontes.length) return [el('span', {}, oi.falhas.length ? `não consegui ler: ${nomes(oi.falhas)}. Vou tentar outra vez` : `esta moeda não tem futuros ${oi.pedir.length === 1 ? 'na Binance' : 'na Binance, na Bybit nem na Gate'}`)];
    const muda = k?.o ? (k.c / k.o - 1) * 100 : null;
    return [x ? el('b', {}, `${grande(x)} ${this.prefs().oi.em === 'dolar' ? '$' : this.moeda}`) : el('span', {}, 'sem dados aqui: só há dos últimos 30 dias'),
      muda === null ? null : el('span', {}, el('span.folga', {}, 'nesta vela '), el(`b.${muda >= 0 ? 'long' : 'short'}`, {}, `${comSinal(muda)} %`)), oi.fontes.length === 3 ? el('span', { title: nomes(oi.fontes) }, el('span.folga', {}, nomes(oi.fontes)), el('span.aperto', {}, '3 bolsas')) : el('span', {}, nomes(oi.fontes))].filter(Boolean);
  }

  // ---------- Legendas ----------
  arrumarLegendas() {
    const topo = this.tela.getBoundingClientRect().top, ps = this.chart.panes(), es = ps.map((p) => p.getHTMLElement()).filter(Boolean);
    for (const [q, legenda] of Object.entries(this.legendas)) {
      const e = this.paineis.includes(q) ? ps[this.paineis.indexOf(q)]?.getHTMLElement() : null;
      legenda.hidden = !e;
      if (!e) continue;
      const r = e.getBoundingClientRect(), y = `${Math.round(r.top - topo + 6)}px`;
      if (legenda.style.top !== y) legenda.style.top = y;
      // Nos indicadores, a linha fica sempre por baixo da legenda. Só se mexe na escala quando a margem muda: cada mexida repinta tudo.
      const margem = q !== 'preco' && r.height ? Math.round(Math.min(0.55, (Math.max(legenda.offsetHeight, 16) + 8) / r.height) * 200) / 200 : 0;
      if (margem && this.margens?.[q] !== margem) { (this.margens ||= {})[q] = margem; this.series[q]?.priceScale().applyOptions({ scaleMargins: { top: margem, bottom: 0.07 } }); }
    }
    // Vigia a altura de cada painel. Só se volta a vigiar quando os painéis são outros: vigiar de novo dispara logo um aviso, e isso
    // punha esta função a chamar-se a si própria sem parar.
    if (!this.observador) this.observador = new ResizeObserver(adiar(() => this.arrumarLegendas(), 30));
    if (es.length !== this.vigiados?.length || es.some((e, i) => e !== this.vigiados[i])) {
      this.observador.disconnect(); this.vigiados = es;
      for (const e of [...es, ...Object.values(this.legendas)]) this.observador.observe(e); // as legendas também: a do OI cresce quando os dados chegam
    }
  }
  legendar() {
    let i = this.velas.length - 1;
    if (this.cursor) { const j = this.velas.findIndex((v) => v.t === this.cursor); if (j >= 0) i = j; }
    const v = this.velas[i], L = this.legendas;
    if (!v) { for (const x of Object.values(L)) x.replaceChildren(); return; }
    const cor = v.c >= v.o ? 'long' : 'short', p = (x) => preco(x, this.casas);
    L.preco.replaceChildren(...(this.cursor ? [['A', v.o], ['Máx', v.h], ['Mín', v.l], ['F', v.c]] : []).map(([n, x]) => el('span', {}, n + ' ', el(`b.${cor}`, {}, p(x)))),
      this.cursor ? el(`b.${cor}`, {}, comSinal((v.c / v.o - 1) * 100) + ' %') : el('span', {}, NOMES_FONTE[this.fonte] || ''));
    if (this.series.cvd) {
      const d = delta(v);
      L.cvd.replaceChildren('CVD', ...(this.temCvd ? [el('b', {}, curto(this.cvd[i] ?? 0) + ' ' + this.moeda), el('span', {}, 'nesta vela ', el(`b.${d >= 0 ? 'long' : 'short'}`, {}, (d > 0 ? '+' : '') + curto(d ?? 0)))]
        : [el('span', {}, 'não existe para esta moeda: a Hyperliquid não diz quem comprou a mercado em cada vela')]));
    }
    if (this.series.oi) L.oi.replaceChildren('OI', ...this.legendaOi(i));
    if (this.series.rsi) L.rsi.replaceChildren(`RSI ${this.prefs().rsi}`, el('b', {}, num(this.rsi.valores[i] ?? NaN, 1)));
  }

  // ---------- Linhas de preço ----------
  // lista: [{ preco, cor, texto, tracejada }]
  porLinhas(lista) { this.linhas = lista; this.desenharLinhas(); }
  desenharLinhas() {
    const s = this.series.preco;
    if (!s) return;
    for (const l of this.linhasFeitas || []) s.removePriceLine(l);
    this.linhasFeitas = (this.linhas || []).filter((l) => l.preco > 0).map((l) => s.createPriceLine({
      price: l.preco, color: css(`--${l.cor}`), lineWidth: 1, lineStyle: l.tracejada ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: true, axisLabelTextColor: '#0b0d10', title: l.texto }));
  }
  // Espera por um toque no gráfico e devolve esse preço (null se for cancelado)
  escolherPreco() {
    this.aEscolher?.(null);
    return new Promise((ok) => { this.aEscolher = (px) => { this.aEscolher = null; ok(px); }; });
  }
  aoPresente() { this.chart.timeScale().scrollToRealTime(); }
}
