// O gráfico: velas em cima, CVD no meio, RSI em baixo. Desenhado com a biblioteca aberta do TradingView
// (Lightweight Charts).
import { createChart, CandlestickSeries, LineSeries, LineStyle, CrosshairMode } from './vendor/lightweight-charts.mjs';
import { velas as pedirVelas, seguirVelas, tempo, fonteDe, NOMES_FONTE } from './mercado.js';
import { Rsi, cvd, delta } from './indicadores.js';
import { el, num, comSinal, curto, preco, casasDoPreco, adiar } from './util.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const HORA = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' });
const DIA = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short' });
const COMPLETA = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const SO_DIA = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export class Grafico {
  constructor(tela, { prefs, aoPreco = () => {}, aoEstado = () => {}, aoAfastar = () => {} }) {
    Object.assign(this, { tela, prefs, aoPreco, aoEstado, aoAfastar, velas: [], pedido: 0, linhas: [], casas: 2 });
    this.chart = createChart(tela, {
      autoSize: true,
      layout: { background: { color: css('--ecra') }, textColor: css('--texto-2'), fontFamily: "B612, 'Segoe UI', sans-serif", fontSize: 11, attributionLogo: true,
        panes: { separatorColor: css('--linha'), separatorHoverColor: '#4a5d6966', enableResize: true } },
      grid: { vertLines: { color: '#10181d' }, horzLines: { color: '#10181d' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#7f929d', labelBackgroundColor: css('--painel-3') }, horzLine: { color: '#7f929d', labelBackgroundColor: css('--painel-3') } },
      rightPriceScale: { borderColor: css('--ecra-linha'), minimumWidth: 66 },
      timeScale: { borderColor: css('--ecra-linha'), timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 7, minBarSpacing: 1.2,
        tickMarkFormatter: (t, tipo) => (tipo >= 3 ? HORA.format(t * 1000) : tipo === 2 ? DIA.format(t * 1000) : tipo === 1 ? new Date(t * 1000).toLocaleDateString('pt-PT', { month: 'long' }) : String(new Date(t * 1000).getUTCFullYear())) },
      localization: { timeFormatter: (t) => (tempo(this.tf).s >= 86400 ? SO_DIA : COMPLETA).format(t * 1000) },
      handleScale: { axisPressedMouseMove: { time: true, price: true } },
      kineticScroll: { touch: true, mouse: false },
    });
    this.legendas = { preco: el('div.legenda'), cvd: el('div.legenda'), rsi: el('div.legenda') };
    tela.append(...Object.values(this.legendas));
    this.montar();
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (!r) return;
      if (r.from < 60) this.maisAntigas();
      this.aoAfastar(r.to < this.velas.length - 3);
    });
    this.chart.subscribeCrosshairMove((p) => { this.cursor = p.time && p.point ? p.time : null; this.legendar(); });
    this.chart.subscribeClick((p) => {
      if (!this.aEscolher || !p.point || (p.paneIndex ?? 0) !== 0) return;
      const px = this.sVelas.coordinateToPrice(p.point.y);
      if (px > 0) this.aEscolher(Number(px.toFixed(this.casas)));
    });
    new ResizeObserver(adiar(() => this.arrumarLegendas(), 60)).observe(tela);
  }

  // (Re)cria as séries conforme os indicadores ligados
  montar() {
    for (const s of [this.sVelas, this.sCvd, this.sRsi]) if (s) this.chart.removeSeries(s);
    const verde = css('--long'), vermelho = css('--short');
    const formato = { type: 'custom', minMove: 10 ** -this.casas, formatter: (p) => preco(p, this.casas) };
    this.sVelas = this.chart.addSeries(CandlestickSeries, { upColor: verde, downColor: vermelho, borderVisible: false, wickUpColor: verde, wickDownColor: vermelho, priceFormat: formato }, 0);
    let pane = 1;
    this.sCvd = this.sRsi = null;
    if (this.prefs().mostrar.cvd) {
      this.sCvd = this.chart.addSeries(LineSeries, { color: css('--ceu'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: { type: 'custom', minMove: 1e-6, formatter: curto } }, pane++);
      this.sCvd.createPriceLine({ price: 0, color: '#46565f', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false });
    }
    if (this.prefs().mostrar.rsi) {
      this.sRsi = this.chart.addSeries(LineSeries, { color: css('--terra'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: { type: 'custom', minMove: 0.1, formatter: (x) => num(x, 1), tickmarksFormatter: (v) => v.map(() => '') },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 8, maxValue: 92 } }) }, pane++);
      for (const [x, cor, estilo] of [[this.prefs().sobrecompra, '#7f929d', LineStyle.Dashed], [50, '#33434c', LineStyle.Dotted], [this.prefs().sobrevenda, '#7f929d', LineStyle.Dashed]]) {
        this.sRsi.createPriceLine({ price: x, color: cor, lineWidth: 1, lineStyle: estilo, axisLabelVisible: x !== 50, axisLabelColor: css('--ecra'), axisLabelTextColor: css('--texto-2'), title: '' });
      }
    }
    const panes = this.chart.panes();
    panes[0].setStretchFactor(pane === 1 ? 1 : 0.62);
    for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(0.38 / (pane - 1));
    this.linhasFeitas = [];
    if (this.velas.length) { this.recalcular(); this.pintar(); }
    this.desenharLinhas();
    requestAnimationFrame(() => requestAnimationFrame(() => this.arrumarLegendas()));
  }

  // ---------- Dados ----------
  async abrir(moeda, tf) {
    const n = ++this.pedido;
    this.parar?.();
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
    this.sVelas.applyOptions({ priceFormat: { type: 'custom', minMove: 10 ** -this.casas, formatter: (p) => preco(p, this.casas) } });
    this.sVelas.priceScale().applyOptions({ autoScale: true });
    this.recalcular(); this.pintar(); this.desenharLinhas();
    const largura = this.tela.clientWidth - 70;
    this.chart.timeScale().applyOptions({ barSpacing: largura < 500 ? 5.5 : 7 });
    this.chart.timeScale().scrollToRealTime();
    this.aoEstado('ligado');
    if (v.length) this.aoPreco(v.at(-1).c);
    this.parar = seguirVelas(moeda, tf, (x) => { if (n === this.pedido) this.chegou(x); }, (e) => { if (n === this.pedido) this.aoEstado(e); });
  }
  limpar() { this.velas = []; this.recalcular(); this.pintar(); }

  recalcular() {
    const p = this.prefs();
    this.rsi = new Rsi(p.rsi).carregar(this.velas.map((v) => v.c));
    this.temCvd = this.velas.some((v) => v.vc !== null);
    this.cvd = this.temCvd ? cvd(this.velas, { reinicio: p.cvd, ancora: this.ancora }) : [];
  }
  pintar() {
    const linha = (vals) => this.velas.map((v, i) => (vals[i] === null || vals[i] === undefined ? { time: v.t } : { time: v.t, value: vals[i] }));
    this.sVelas.setData(this.velas.map((v) => ({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c })));
    this.sRsi?.setData(linha(this.rsi.valores));
    this.sCvd?.setData(this.temCvd ? linha(this.cvd) : []);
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
    this.velas[i] = v;
    const r = nova ? this.rsi.novaVela(v.c) : this.rsi.atualizar(v.c);
    if (this.temCvd) {
      const dia = this.prefs().cvd === 'dia' && Math.floor(v.t / 86400) !== Math.floor((this.velas[i - 1]?.t ?? 0) / 86400);
      this.cvd[i] = (dia ? 0 : this.cvd[i - 1] ?? 0) + (delta(v) ?? 0);
      this.sCvd?.update({ time: v.t, value: this.cvd[i] });
    }
    this.sVelas.update({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c });
    if (r !== null) this.sRsi?.update({ time: v.t, value: r });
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
      this.recalcular(); this.pintar(); this.aoPreco(v.at(-1).c);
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
      this.recalcular(); this.pintar();
    } catch (e) { console.warn(e); } finally { if (n === this.pedido) this.aCarregar = false; }
  }

  // ---------- Legendas ----------
  arrumarLegendas() {
    const topo = this.tela.getBoundingClientRect().top, ps = this.chart.panes();
    const por = [['preco', ps[0]], ['cvd', this.sCvd ? ps[1] : null], ['rsi', this.sRsi ? ps[this.sCvd ? 2 : 1] : null]];
    for (const [q, p] of por) {
      const e = p?.getHTMLElement();
      this.legendas[q].hidden = !e;
      if (e) this.legendas[q].style.top = `${e.getBoundingClientRect().top - topo + 4}px`;
    }
    if (!this.observador) this.observador = new ResizeObserver(adiar(() => this.arrumarLegendas(), 30));
    this.observador.disconnect();
    for (const p of ps) if (p.getHTMLElement()) this.observador.observe(p.getHTMLElement());
  }
  legendar() {
    let i = this.velas.length - 1;
    if (this.cursor) { const j = this.velas.findIndex((v) => v.t === this.cursor); if (j >= 0) i = j; }
    const v = this.velas[i], L = this.legendas;
    if (!v) { for (const x of Object.values(L)) x.replaceChildren(); return; }
    const cor = v.c >= v.o ? 'long' : 'short', p = (x) => preco(x, this.casas);
    L.preco.replaceChildren(...(this.cursor ? [['A', v.o], ['Máx', v.h], ['Mín', v.l], ['F', v.c]] : []).map(([n, x]) => el('span', {}, n + ' ', el(`b.${cor}`, {}, p(x)))),
      this.cursor ? el(`b.${cor}`, {}, comSinal((v.c / v.o - 1) * 100) + ' %') : el('span', {}, NOMES_FONTE[this.fonte] || ''));
    if (this.sCvd) {
      const d = delta(v);
      L.cvd.replaceChildren('CVD', ...(this.temCvd ? [el('b.l-cvd', {}, curto(this.cvd[i] ?? 0) + ' ' + this.moeda), el('span', {}, 'nesta vela ', el(`b.${d >= 0 ? 'long' : 'short'}`, {}, (d > 0 ? '+' : '') + curto(d ?? 0)))]
        : [el('span', {}, 'não existe para esta moeda: a Hyperliquid não diz quem comprou a mercado em cada vela')]));
    }
    if (this.sRsi) L.rsi.replaceChildren(`RSI ${this.prefs().rsi}`, el('b.l-rsi', {}, num(this.rsi.valores[i] ?? NaN, 1)));
  }

  // ---------- Linhas de preço ----------
  // lista: [{ preco, cor, texto, tracejada }]
  porLinhas(lista) { this.linhas = lista; this.desenharLinhas(); }
  desenharLinhas() {
    for (const l of this.linhasFeitas || []) this.sVelas.removePriceLine(l);
    this.linhasFeitas = (this.linhas || []).filter((l) => l.preco > 0).map((l) => this.sVelas.createPriceLine({
      price: l.preco, color: css(`--${l.cor}`), lineWidth: 1, lineStyle: l.tracejada ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: true, axisLabelTextColor: '#04161a', title: l.texto }));
  }
  // Espera por um toque no gráfico e devolve esse preço (null se for cancelado)
  escolherPreco() {
    this.aEscolher?.(null);
    return new Promise((ok) => { this.aEscolher = (px) => { this.aEscolher = null; ok(px); }; });
  }
  aoPresente() { this.chart.timeScale().scrollToRealTime(); }
}
