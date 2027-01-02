// O gráfico: velas, CVD, RSI, open interest e liquidações, cada um no seu painel. Mostra só os que a aba em uso pedir. Desenhado com a biblioteca
// aberta do TradingView (Lightweight Charts). O que se desenha por cima das velas está em desenhos.js.
import { createChart, createSeriesMarkers, CandlestickSeries, LineSeries, HistogramSeries, LineStyle, CrosshairMode } from './vendor/lightweight-charts.mjs';
import { velas as pedirVelas, seguirVelas, garantirMoeda, tempo, TEMPOS, fonteDe, NOMES_FONTE } from './mercado.js';
import { Rsi, cvd, delta } from './indicadores.js';
import { OpenInterest, NOMES_OI, OI_COMECA } from './oi.js';
import { Liquidacoes, NOMES_LIQ } from './liquidacoes.js';
import { divergencias, ETIQUETAS } from './divergencias.js';
import { el, num, comSinal, curto, eixoCurto, preco, casasDoPreco, adiar, limitar, ICONES } from './util.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const HORA = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' });
// Os dias, os meses e os anos marcados no eixo começam à meia-noite UTC, como as velas: fora de Portugal, na hora local calhavam na véspera
const DIA = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' }), MES = new Intl.DateTimeFormat('pt-PT', { month: 'long', timeZone: 'UTC' });
const COMPLETA = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
// Open interest: com casas que cheguem para se ver mexer
const grande = (x) => (Math.abs(x) >= 1e12 ? num(x / 1e12, 3) + ' biliões' : Math.abs(x) >= 1e9 ? num(x / 1e9, 3) + ' mil M' : Math.abs(x) >= 1e6 ? num(x / 1e6, 2) + ' M' : num(x, Math.abs(x) >= 1000 ? 0 : 1));
const PAINEIS = ['preco', 'rsi', 'cvd', 'oi', 'liq'], NOMES_PAINEL = { preco: 'gráfico', rsi: 'RSI', cvd: 'CVD', oi: 'open interest', liq: 'liquidações' };
// De que preço de cada vela se faz o RSI
export const FONTES_RSI = { c: (v) => v.c, o: (v) => v.o, h: (v) => v.h, l: (v) => v.l, hl2: (v) => (v.h + v.l) / 2, hlc3: (v) => (v.h + v.l + v.c) / 3, ohlc4: (v) => (v.o + v.h + v.l + v.c) / 4 };
// Dólares sem sinal e sem cêntimos, para as liquidações (os longs liquidados desenham-se para baixo, mas o valor é positivo)
const dolares = (x) => { const a = Math.abs(x); return a < 0.5 ? '0' : a < 1e4 ? num(a, 0) : curto(a); };
export const LETRA = "Inter, 'Segoe UI', system-ui, sans-serif";
const COM_ANO = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); // para velas de outro ano
const SO_DIA = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

// A biblioteca refaz todas as velas carregadas por cada uma que muda. Quando se anda muito para trás chegam a ser dezenas de milhares, e cada preço
// prendia o telemóvel: acima de MUITAS desenha-se uma vez por segundo e, de volta ao presente, largam-se as antigas (ver aliviar).
const MUITAS = 3000, SOBRAM = 4000;

export class Grafico {
  // ajustar(q): se vier, cada indicador ganha uma roda dentada na legenda, que chama isto com o nome do painel ('rsi', 'cvd', 'oi', 'liq')
  // aoMaximizar(): chamado quando um painel passa a ocupar o gráfico todo, ou deixa de o ocupar
  constructor(tela, { prefs, vista, aoPreco = () => {}, aoEstado = () => {}, aoAfastar = () => {}, ajustar = null, aoMaximizar = () => {} }) {
    Object.assign(this, { tela, prefs, vista, aoPreco, aoEstado, aoAfastar, ajustar, aoMaximizar, maximo: null, alturas: null, velas: [], versao: 0, pedido: 0, linhas: [], casas: 2, series: {}, paineis: [], vistas: new Map(), vivas: false, adiantado: null, porDesenhar: null, relogioVelas: null });
    this.chart = createChart(tela, {
      autoSize: true,
      // O crédito que a licença da biblioteca pede está na aba Conta, em vez do símbolo em cima do gráfico
      layout: { background: { color: css('--painel') }, textColor: css('--texto-2'), fontFamily: LETRA, fontSize: 11, attributionLogo: false,
        panes: { separatorColor: css('--linha'), separatorHoverColor: css('--aceso') + '66', enableResize: true } },
      grid: { vertLines: { color: css('--grelha') }, horzLines: { color: css('--grelha') } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') }, horzLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') } },
      rightPriceScale: { borderColor: css('--linha'), minimumWidth: 66 },
      timeScale: { borderColor: css('--linha'), timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 7, minBarSpacing: 1.2,
        tickMarkFormatter: (t, tipo) => (tipo >= 3 ? HORA.format(t * 1000) : tipo === 2 ? DIA.format(t * 1000) : tipo === 1 ? MES.format(t * 1000) : String(new Date(t * 1000).getUTCFullYear())) },
      localization: { timeFormatter: (t) => (tempo(this.tf).s >= 86400 ? SO_DIA : new Date(t * 1000).getFullYear() === new Date().getFullYear() ? COMPLETA : COM_ANO).format(t * 1000) },
      handleScale: { axisPressedMouseMove: { time: true, price: true } },
      kineticScroll: { touch: true, mouse: false },
    });
    this.legendas = Object.fromEntries(PAINEIS.map((q) => [q, el(`div.legenda.de-${q}`)]));
    // No canto de cima, à direita, o botão que põe um painel a ocupar o gráfico todo. O duplo clique no painel faz o mesmo.
    this.maximizadores = Object.fromEntries(PAINEIS.map((q) => { const b = el('button.maximizar', { type: 'button', hidden: true, onclick: () => this.maximizar(q) }); b.innerHTML = ICONES.painel; return [q, b]; }));
    tela.append(...Object.values(this.legendas), ...Object.values(this.maximizadores));
    this.chart.timeScale().subscribeSizeChange(() => this.arrumarBotoes()); // a escala dos preços alargou ou encolheu
    this.chart.subscribeDblClick((p) => { const q = p.point && this.paineis[p.paneIndex ?? 0]; if (q && q !== 'preco') this.maximizar(q); }); // nas velas, os toques são para desenhar
    this.recuarOi = adiar(() => this.oiParaTras(), 200);
    this.aliviarLogo = adiar(() => this.aliviar(), 4000);
    this.recalcular(); this.montar();
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (!r) return;
      if (r.from < 60) this.maisAntigas();
      this.recuarOi(); if (this.velas.length > SOBRAM) this.aliviarLogo();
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
    const v = this.vista(), todos = PAINEIS.filter((q) => v[q]);
    if (!v.maximiza || !todos.includes(this.maximo)) this.maximo = null;
    this.paineis = this.maximo ? [this.maximo] : todos;
    this.podeMaximizar = !!v.maximiza && todos.length > 1;
    this.paineis.forEach((q, i) => { this.series[q] = this[`serie_${q}`](i); });
    const panes = this.chart.panes(), n = this.paineis.length, peso = v.preco && n > 1 ? v.peso ?? 0.62 : 0;
    this.paineis.forEach((q, i) => panes[i].setStretchFactor(q === 'preco' ? peso || 1 : (1 - peso) / (n - (v.preco ? 1 : 0))));
    // De volta de um painel maximizado: cada um com a altura que tinha, que pode ter sido acertada à mão
    if (!this.maximo && this.alturas) { if (this.paineis.join() === Object.keys(this.alturas).join()) this.paineis.forEach((q, i) => panes[i].setStretchFactor(this.alturas[q])); this.alturas = null; }
    if (this.velas.length) { this.recalcular(); this.pintar(); if (janela) this.chart.timeScale().setVisibleLogicalRange(janela); }
    this.desenharLinhas(); this.marcarTrade(); this.desenhos?.ligar(this.series.preco); this.abrirOi(); this.abrirLiq();
    requestAnimationFrame(() => requestAnimationFrame(() => this.arrumarLegendas()));
  }
  // Põe um painel a ocupar o gráfico todo. Se já ocupar, ou sem painel, voltam todos.
  maximizar(q = null) {
    const novo = q && q !== this.maximo && this.podeMaximizar ? q : null;
    if (novo === this.maximo) return;
    if (!this.maximo) { const ps = this.chart.panes(); this.alturas = Object.fromEntries(this.paineis.map((x, i) => [x, ps[i].getStretchFactor()])); }
    this.maximo = novo; this.aoMaximizar();
  }
  formatoPreco() { return { type: 'custom', minMove: 10 ** -this.casas, formatter: (p) => preco(p, this.casas) }; }
  serie_preco(i) {
    const verde = css('--long'), vermelho = css('--short');
    return this.chart.addSeries(CandlestickSeries, { upColor: verde, downColor: vermelho, borderVisible: false, wickUpColor: verde, wickDownColor: vermelho, priceFormat: this.formatoPreco(),
      autoscaleInfoProvider: (normal) => this.comLinhas(normal()),
      lastValueVisible: !this.trade, priceLineVisible: !this.trade }, i); // num trade passado, o último preço à vista não interessa
  }
  // A escala abre espaço para o stop, o alvo e a ordem que fiquem um pouco fora das velas à vista: senão nem se viam, nem se podiam agarrar. As velas
  // ficam sempre com pelo menos 60 % da altura, por isso uma linha que esteja longe não conta. Enquanto se arrasta uma, a escala não mexe.
  comLinhas(r) {
    if (!r?.priceRange) return r;
    if (this.escalaPresa) return { ...r, priceRange: this.escalaPresa };
    let { minValue: a, maxValue: b } = r.priceRange;
    const alto = b - a, fora = (p) => Math.max(a - p, p - b);
    for (const p of this.linhas.filter((l) => !l.solta && l.preco > 0 && fora(l.preco) > 0).map((l) => l.preco).sort((x, y) => fora(x) - fora(y))) if (Math.max(b, p) - Math.min(a, p) <= alto / 0.6) { a = Math.min(a, p); b = Math.max(b, p); }
    return { ...r, priceRange: (this.escala = { minValue: a, maxValue: b }) };
  }
  serie_cvd(i) {
    const s = this.chart.addSeries(LineSeries, { color: css('--azul-letra'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: eixoCurto({ minMove: 1e-6 }) }, i);
    s.createPriceLine({ price: 0, color: css('--texto-3'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false });
    return s;
  }
  serie_rsi(i) {
    const s = this.chart.addSeries(LineSeries, { color: css('--azul-letra'), lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 3, priceFormat: { type: 'custom', minMove: 0.1, formatter: (x) => num(x, 1), tickmarksFormatter: (v) => v.map(() => '') },
      autoscaleInfoProvider: () => ({ priceRange: { minValue: 8, maxValue: 92 } }) }, i);
    for (const [x, cor, estilo] of [[this.prefs().sobrecompra, css('--texto-3'), LineStyle.Dashed], [50, css('--aceso'), LineStyle.Dotted], [this.prefs().sobrevenda, css('--texto-3'), LineStyle.Dashed]]) {
      s.createPriceLine({ price: x, color: cor, lineWidth: 1, lineStyle: estilo, axisLabelVisible: x !== 50, axisLabelColor: css('--painel'), axisLabelTextColor: css('--texto-2'), title: '' });
    }
    s.attachPrimitive({ paneViews: () => [{ zOrder: () => 'top', renderer: () => ({ draw: (alvo) => this.pintarDivs(alvo) }) }] });
    return s;
  }
  // Divergências por cima do RSI, como nos gráficos do bot: uma linha entre os dois pivots (tracejada nas escondidas), uma bolinha em
  // cada um e a etiqueta junto ao pivot novo, por baixo nas bull e por cima nas bear.
  pintarDivs(alvo) {
    const s = this.series.rsi, r = this.rsi?.valores;
    if (!s || !r || !this.divs?.length) return;
    alvo.useMediaCoordinateSpace(({ context: c, mediaSize: m }) => {
      const ts = this.chart.timeScale(), postas = [], cores = { true: [css('--long'), css('--long-botao')], false: [css('--short'), css('--short-botao')] };
      const topo = (this.margens?.rsi || 0) * m.height - 6; // até aqui o painel é da legenda: as etiquetas ficam por baixo
      c.save(); c.lineWidth = 1.5; c.lineCap = 'round'; c.font = `600 10px ${LETRA}`; c.textBaseline = 'middle'; c.textAlign = 'center';
      for (const d of this.divs) {
        const x1 = ts.logicalToCoordinate(d.de), x2 = ts.logicalToCoordinate(d.ate);
        if (x1 === null || x2 === null || x2 < -30 || x1 > m.width + 30) continue;
        const y1 = s.priceToCoordinate(r[d.de]), y2 = s.priceToCoordinate(r[d.ate]);
        if (y1 === null || y2 === null) continue;
        const bull = d.tipo.startsWith('bull'), [cor, fundo] = cores[bull];
        c.strokeStyle = c.fillStyle = cor;
        c.setLineDash(d.tipo.endsWith('Escondida') ? [4, 3] : []);
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]);
        for (const [x, y] of [[x1, y1], [x2, y2]]) { c.beginPath(); c.arc(x, y, 2.5, 0, 2 * Math.PI); c.fill(); }
        // A etiqueta afasta-se do pivot enquanto calhar em cima de outra, e nunca sai do painel
        const texto = ETIQUETAS[d.tipo], w = Math.ceil(c.measureText(texto).width) + 10, h = 15, lado = bull ? 1 : -1;
        let y = y2 + lado * 14;
        for (let k = 0; k < 4 && postas.some((p) => Math.abs(p.x - x2) < (p.w + w) / 2 + 2 && Math.abs(p.y - y) < h + 1); k++) y += lado * (h + 2);
        y = Math.max(Math.max(0, topo) + h / 2 + 1, Math.min(m.height - h / 2 - 1, y));
        postas.push({ x: x2, y, w });
        c.fillStyle = fundo; c.beginPath(); c.roundRect(x2 - w / 2, y - h / 2, w, h, 4); c.fill();
        c.fillStyle = '#fff'; c.fillText(texto, x2, y + 0.5);
      }
      c.restore();
    });
  }

  serie_oi(i) {
    // Em velas: verde quando entram contratos nessa vela, vermelha quando saem
    const verde = css('--long'), vermelho = css('--short');
    return this.chart.addSeries(CandlestickSeries, { upColor: verde, downColor: vermelho, borderVisible: false, wickUpColor: verde, wickDownColor: vermelho, priceLineVisible: false, priceFormat: eixoCurto({ minMove: 1e-6 }) }, i);
  }

  // Liquidações em barras: para cima e a verde, os shorts liquidados (compras forçadas); para baixo e a vermelho, os longs liquidados
  // (vendas forçadas). São duas séries na mesma escala; a escala mostra os dólares sem sinal.
  serie_liq(i) {
    const barras = (cor) => this.chart.addSeries(HistogramSeries, { color: cor, base: 0, priceLineVisible: false, lastValueVisible: false, priceFormat: eixoCurto({ semSinal: true }) }, i);
    this.series.liqLongs = barras(css('--short'));
    const s = barras(css('--long'));
    s.createPriceLine({ price: 0, color: css('--texto-3'), lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false });
    return s;
  }

  // ---------- Dados ----------
  async abrir(moeda, tf) {
    const n = ++this.pedido, par = `${moeda}|${tf}`, aCaminho = this.aCaminho(par);
    this.adiantado = null; this.lembrarVista();
    this.parar?.(); this.parar = null;
    if (moeda !== this.moeda) this.desenhos?.mudouMoeda();
    Object.assign(this, { moeda, tf, velas: [], semMais: false, aCarregar: true, cursor: null });
    this.legendar();
    this.aoEstado('a carregar');
    const f = fonteDe(moeda);
    this.aoVivo = !!f; this.abrirLiq(); // as liquidações seguem-se desde já, sem esperar pelas velas
    if (!f) { this.limpar(); this.aoEstado('sem grafico'); return; }
    // Se se esteve aqui há pouco, desenham-se já as velas dessa altura, até chegarem as de agora. É só o desenho: o preço espera pelas novas.
    const antes = this.vistas.get(par), jaSeVe = antes?.fonte === f.fonte && Date.now() - antes.quando < 600000;
    if (jaSeVe) this.mostrar(antes.velas, f);
    let v;
    try { v = (aCaminho && await aCaminho.catch(() => null)) || await pedirVelas(moeda, tf, { limite: 1000 }); } catch (e) {
      if (n !== this.pedido) return;
      console.warn(e); this.velas = []; this.aCarregar = false; this.aoEstado('erro'); // as que se veem já não são de agora: nada pode contar com elas
      this.tentar = setTimeout(() => { if (n === this.pedido) this.abrir(moeda, tf); }, 6000);
      return;
    }
    if (n !== this.pedido) return;
    this.mostrar(v, f, jaSeVe); this.aCarregar = false; this.vivas = true; this.abrirOi(); this.abrirLiq();
    this.aoEstado('ligado');
    if (v.length) this.aoPreco(v.at(-1).c);
    this.parar = seguirVelas(moeda, tf, (x) => { if (n === this.pedido) this.chegou(x); }, (e) => { if (n === this.pedido) this.aoEstado(e); });
  }
  // refrescar: já se veem velas desta moeda e deste tempo, e o sítio onde se está a olhar não muda
  mostrar(v, f, refrescar = false) {
    this.velas = v; this.fonte = f.fonte;
    this.ancora = v[0]?.t; // o CVD vale zero aqui, mesmo que depois se carreguem velas mais antigas
    this.casas = f.passo ? Math.max(0, Math.round(-Math.log10(f.passo) + 0.499)) : casasDoPreco(v.at(-1)?.c);
    this.series.preco?.applyOptions({ priceFormat: this.formatoPreco() });
    if (!refrescar) for (const s of Object.values(this.series)) s.priceScale().applyOptions({ autoScale: true });
    this.recalcular(); this.pintar(); this.desenharLinhas();
    requestAnimationFrame(() => this.arrumarLegendas());
    if (refrescar) return;
    const largura = this.tela.clientWidth - 70;
    this.chart.timeScale().applyOptions({ barSpacing: largura < 500 ? 5.5 : 7 });
    this.chart.timeScale().scrollToRealTime();
  }
  // As velas que estavam à vista ficam para quando se voltar a elas: anda-se muito entre dois tempos ou duas moedas. Só as das últimas oito.
  lembrarVista() {
    if (this.vivas && this.velas.length) {
      const par = `${this.moeda}|${this.tf}`;
      this.vistas.delete(par); this.vistas.set(par, { velas: this.velas.slice(-1000), fonte: this.fonte, quando: Date.now() });
      if (this.vistas.size > 8) this.vistas.delete(this.vistas.keys().next().value);
    }
    this.vivas = false;
  }
  // O dedo já tocou no botão: pedem-se logo as velas, e quando ele se levantar já vêm a caminho
  adiantar(moeda, tf) {
    const par = `${moeda}|${tf}`;
    if ((moeda === this.moeda && tf === this.tf) || !fonteDe(moeda) || this.aCaminho(par)) return;
    const velas = pedirVelas(moeda, tf, { limite: 1000 }); velas.catch(() => { /* o abrir volta a pedir */ });
    this.adiantado = { par, quando: Date.now(), velas };
  }
  aCaminho(par) { const a = this.adiantado; return a?.par === par && Date.now() - a.quando < 3000 ? a.velas : null; }
  limpar() { this.velas = []; this.recalcular(); this.pintar(); }

  // Mostra um trade já fechado: as velas à volta dele, com a entrada e as saídas marcadas. Não segue o preço em direto.
  async abrirTrade(t) {
    const n = ++this.pedido, ini = t.aberta / 1000, fim = t.fechada / 1000, ANTES = 40, DEPOIS = 25, AQUECER = 250; // velas (as de aquecer são para o RSI)
    this.parar?.(); this.parar = null; this.trade = null; this.aoVivo = false; this.vivas = false;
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
    this.rsi = new Rsi(p.rsi).carregar(this.velas.map(this.fonteRsi()));
    this.calcularDivs();
    this.temCvd = this.velas.some((v) => v.vc !== null);
    this.cvd = this.temCvd ? cvd(this.velas, { reinicio: p.cvd, ancora: this.ancora }) : [];
  }
  fonteRsi() { return FONTES_RSI[this.prefs().rsiFonte] || FONTES_RSI.c; }
  // Divergências do RSI, só com velas fechadas: a que está a decorrer ainda pode mudar, e assim nada do que se desenha desaparece depois
  calcularDivs() {
    const d = this.prefs().div, n = this.velas.length - (this.trade ? 0 : 1);
    this.divs = n > 2 && (d.bull || d.bear || d.bullEscondida || d.bearEscondida)
      ? divergencias(this.velas, this.rsi.valores, { esq: d.esq, dir: d.dir, min: d.min, max: d.max, bull: d.bull, bear: d.bear, bullEscondida: d.bullEscondida, bearEscondida: d.bearEscondida, fim: n }).divs : [];
  }
  pintar() {
    clearTimeout(this.relogioVelas); this.relogioVelas = this.porDesenhar = null; // vai tudo
    const linha = (vals) => this.velas.map((v, i) => (vals[i] === null || vals[i] === undefined ? { time: v.t } : { time: v.t, value: vals[i] }));
    this.series.preco?.setData(this.velas.map((v) => ({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c })));
    this.series.rsi?.setData(linha(this.rsi.valores));
    this.series.cvd?.setData(this.temCvd ? linha(this.cvd) : []);
    this.pintarOi(); this.pintarLiq();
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
    const x = this.fonteRsi()(v); if (nova) this.rsi.novaVela(x); else this.rsi.atualizar(x);
    if (nova) this.calcularDivs(); // fechou uma vela: pode ter ficado confirmado um pivot
    if (this.temCvd) {
      const dia = this.prefs().cvd === 'dia' && Math.floor(v.t / 86400) !== Math.floor((this.velas[i - 1]?.t ?? 0) / 86400);
      this.cvd[i] = (dia ? 0 : this.cvd[i - 1] ?? 0) + (delta(v) ?? 0);
    }
    this.porDesenhar = Math.min(this.porDesenhar ?? i, i);
    if (this.velas.length <= MUITAS) this.pintarUltimas(); else this.relogioVelas ??= setTimeout(() => this.pintarUltimas(), 1000);
    if (nova) { this.pintarOi(); this.pintarLiq(); if (this.velas.length > SOBRAM) this.aliviarLogo(); }
    this.legendar();
    this.aoPreco(v.c);
  }
  // As velas que mudaram desde a última vez que se desenhou
  pintarUltimas() {
    const { velas, cvd: soma, rsi: { valores }, series } = this;
    for (let i = this.porDesenhar ?? velas.length; i < velas.length; i++) {
      const v = velas[i], x = valores[i];
      if (this.temCvd) series.cvd?.update({ time: v.t, value: soma[i] });
      series.preco?.update({ time: v.t, open: v.o, high: v.h, low: v.l, close: v.c });
      if (x !== null && x !== undefined) series.rsi?.update({ time: v.t, value: x });
    }
    clearTimeout(this.relogioVelas); this.relogioVelas = this.porDesenhar = null;
  }
  // De volta ao presente, as velas antigas que se foram buscar já não fazem falta: ficam as que se veem e umas centenas para trás
  aliviar() {
    const r = this.chart.timeScale().getVisibleLogicalRange(), n = this.velas.length;
    if (n <= SOBRAM || !r || r.to < n - 3 || this.aCarregar || this.aTapar || this.trade) return;
    const i = Math.min(n - 1500, Math.floor(r.from) - 500);
    if (i < 1000) return;
    this.velas = this.velas.slice(i); this.semMais = false;
    if (this.ancora < this.velas[0].t) this.ancora = this.velas[0].t; // o CVD tem de contar de um sítio que ainda cá esteja
    this.recalcular(); this.pintar(); this.abrirOi(); this.abrirLiq();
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
      this.recalcular(); this.pintar(); this.abrirOi(); this.abrirLiq(); this.aoPreco(v.at(-1).c);
    } catch (e) { console.warn(e); } finally { this.aTapar = false; }
  }
  acordar() { this.liq?.acordar(); if (this.velas.length && !this.aCarregar) this.buraco(); }

  async maisAntigas() {
    if (this.aCarregar || this.semMais || !this.velas.length) return;
    this.aCarregar = true;
    const n = this.pedido;
    try {
      const v = (await pedirVelas(this.moeda, this.tf, { limite: 1000, ate: this.velas[0].t - 1 })).filter((x) => x.t < this.velas[0].t);
      if (n !== this.pedido) return;
      if (v.length < 2) { this.semMais = true; return; }
      this.velas = [...v, ...this.velas];
      this.recalcular(); this.pintar(); this.abrirOi(); this.abrirLiq();
    } catch (e) { console.warn(e); } finally { if (n === this.pedido) this.aCarregar = false; }
  }

  // ---------- Open interest ----------
  // Só se vai buscar enquanto o painel estiver à vista
  async abrirOi() {
    clearInterval(this.relogioOi);
    if (!this.series.oi || !this.velas.length) return;
    const t = this.trade, s = tempo(this.tf).s, so = this.prefs().oi.so === 'binance', chave = `${this.moeda}|${this.tf}|${so}|${t?.id || ''}`, ate = this.velas.at(-1).t + s;
    // De um trade antigo, com velas grandes, pede-se só o que está à vista: são ficheiros de um dia cada (o resto vem ao recuar)
    const de = t && s > 3600 ? this.ancora : this.velas[0].t;
    if (this.oi?.chave !== chave) { this.oi = Object.assign(new OpenInterest(this.moeda, this.tf, so, !!t), { chave }); this.pintarOi(); } // sai logo o da moeda anterior
    const oi = this.oi, certo = () => this.oi === oi && this.series.oi, passo = async () => { if (t || (document.hidden && oi.amostras.length)) return; await oi.atualizar(); if (certo()) this.pintarOi(); };
    this.relogioOi = setInterval(() => {
      if (!certo()) return clearInterval(this.relogioOi);
      if (oi.fontes?.length) passo().catch((e) => console.warn(e)); else if (oi.falhas.length && !document.hidden) { oi.fontes = null; this.abrirOi(); }
    }, 15000);
    // Um pedido de cada vez: mudar de aba e carregar velas podem pedir quase ao mesmo tempo
    oi.fila = (oi.fila || Promise.resolve()).catch(() => {}).then(() => oi.carregar(de, ate, t && this.aberturas()));
    try { await oi.fila; if (certo()) { this.pintarOi(); this.recuarOi(); await passo(); } } catch (e) { console.warn(e); }
  }
  // Com velas pequenas, o preço de abertura de cada uma serve para acertar a hora dos ficheiros antigos (ver oi-antigo.js)
  aberturas() { return tempo(this.tf).s <= 3600 ? new Map(this.velas.map((v) => [v.t, v.o])) : null; }
  // O que tem mais de 30 dias vai-se buscar só até onde se está a ver, e mais meio ecrã, um troço de cada vez
  async oiParaTras() {
    const { oi } = this, certo = () => this.oi === oi && this.series.oi && this.velas.length && !document.hidden;
    if (!oi?.fontes?.length || oi.aRecuar || !certo()) return;
    const alvo = () => { const r = certo() && this.chart.timeScale().getVisibleLogicalRange(); return r ? this.tempoEm(limitar(Math.floor(r.from - (r.to - r.from) / 2), 0, this.velas.length - 1)) : Infinity; };
    oi.aRecuar = true;
    try {
      while (alvo() < oi.de && oi.de > OI_COMECA) {
        this.legendar();
        await (oi.fila = oi.fila.catch(() => {}).then(() => oi.recuar(alvo(), this.aberturas())));
        oi.semSorte = 0;
        if (certo()) this.pintarOi();
      }
    } catch (e) {
      console.warn(e); oi.semSorte = (oi.semSorte || 0) + 1;
      if (oi.semSorte < 4) setTimeout(() => this.recuarOi(), 4000 * oi.semSorte);
    } finally { oi.aRecuar = false; }
    if (this.oi === oi) this.legendar();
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
    const muda = k?.o ? (k.c / k.o - 1) * 100 : null, t = this.velas[i]?.t;
    if (!x) return [el('span', {}, t < oi.de && oi.aRecuar ? 'a carregar' : t < oi.de && oi.semSorte ? 'não consegui ler esta parte' : 'sem dados aqui')];
    // Para trás dos 180 dias que a Gate guarda, conta-se o peso que ela tinha
    const { tem, estimado } = oi.quais(t + tempo(this.tf).s), falta = estimado ? oi.fontes.filter((f) => !tem.includes(f)) : [];
    const quem = el('span', { title: falta.length ? `${nomes(falta)}: não guarda tanto tempo. Conta com o peso que tinha logo a seguir.` : nomes(tem) }, ...(tem.length === 3 ? [el('span.folga', {}, nomes(tem)), el('span.aperto', {}, '3 bolsas')] : [nomes(tem), falta.length ? el('span.folga', {}, `, e ${nomes(falta)} por estimativa`) : '']), oi.falhas.length ? `. Falta: ${nomes(oi.falhas)} (não respondeu)` : '');
    return [el('b', {}, `${falta.length ? '≈ ' : ''}${grande(x)} ${this.prefs().oi.em === 'dolar' ? '$' : this.moeda}`),
      muda === null ? null : el('span', {}, el('span.folga', {}, 'nesta vela '), el(`b.${muda >= 0 ? 'long' : 'short'}`, {}, `${comSinal(muda)} %`)), quem].filter(Boolean);
  }

  // ---------- Liquidações ----------
  // Seguem-se desde que se abre a moeda e enquanto o indicador estiver ligado, mesmo com o painel escondido (noutra aba): a Binance e
  // a Bybit não guardam história, por isso delas só se tem o que chegar com a app aberta nessa moeda.
  async abrirLiq() {
    clearInterval(this.relogioLiq);
    if (this.trade) return this.liqDoTrade();
    const so = this.prefs().liq.so, chave = `${this.moeda}|${so}`;
    if (!this.aoVivo || !this.prefs().aba.liq) { this.liq?.parar(); this.liq = null; return this.pintarLiq(); }
    if (this.liq?.chave !== chave) {
      this.liq?.parar();
      this.liq = Object.assign(new Liquidacoes(this.moeda, { so, guarda: true, mudou: () => this.pintarLiq() }), { chave });
      this.liq.seguir();
    }
    this.pintarLiq();
    if (!this.series.liq || !this.velas.length) return; // o que as bolsas guardam para trás só se pede com o painel à vista
    const liq = this.liq, certo = () => this.liq === liq && this.series.liq && this.velas.length;
    // Um pedido de cada vez: mudar de aba e carregar velas podem pedir quase ao mesmo tempo
    const historia = () => (liq.fila = (liq.fila || Promise.resolve()).then(() => (certo() ? liq.historia(this.velas[0].t, tempo(this.tf).s) : null)).then(() => { if (certo()) this.pintarLiq(); }, (e) => console.warn(e)));
    // De 5 em 5 minutos, as somas certas da Gate tomam o lugar das liquidações soltas
    this.relogioLiq = setInterval(() => { if (!certo()) return clearInterval(this.relogioLiq); if (!document.hidden) historia(); }, 300000);
    await historia();
  }
  // Num trade já fechado não há nada para seguir em direto: pede-se o que as bolsas guardaram desse tempo
  async liqDoTrade() {
    if (!this.series.liq || !this.velas.length) return;
    const s = tempo(this.tf).s, chave = `trade|${this.trade.id}`, de = s < 300 ? this.ancora : this.velas[0].t;
    if (this.liq?.chave === chave) return this.pintarLiq();
    this.liq?.parar();
    const liq = this.liq = Object.assign(new Liquidacoes(this.moeda, { mudou: () => { if (this.liq === liq) this.pintarLiq(); } }), { chave });
    this.pintarLiq();
    await liq.historia(de, s, this.velas.at(-1).t + s);
    if (this.liq === liq) this.pintarLiq();
  }
  pintarLiq() {
    if (!this.series.liq) return;
    const v = this.liq ? this.liq.porVela(this.velas, tempo(this.tf).s) : [], antes = this.liqDe === this.series.liq ? this.liqVelas : null, u = v.length - 1;
    const verde = css('--long'), vermelho = css('--short');
    // As velas em que falta alguma bolsa ficam mais apagadas
    const barra = (x, campo, sinal, cor) => (x[campo] > 0 ? { time: x.t, value: sinal * x[campo], color: cor + (x.parcial ? '99' : '') } : { time: x.t });
    const igual = (x, y) => x.t === y.t && x.longs === y.longs && x.shorts === y.shorts && x.parcial === y.parcial;
    this.liqVelas = v; this.liqDe = this.series.liq;
    // Em direto quase sempre só muda a vela que está a decorrer: troca-se só essa, em vez de refazer as barras todas
    if (antes && u >= 0 && antes.length === v.length && v.every((x, i) => i === u || igual(x, antes[i]))) {
      if (!igual(v[u], antes[u])) { this.series.liq.update(barra(v[u], 'shorts', 1, verde)); this.series.liqLongs.update(barra(v[u], 'longs', -1, vermelho)); }
    } else { this.series.liq.setData(v.map((x) => barra(x, 'shorts', 1, verde))); this.series.liqLongs.setData(v.map((x) => barra(x, 'longs', -1, vermelho))); }
    this.legendar();
  }
  legendaLiq(i) {
    const { liq } = this, x = this.liqVelas?.[i];
    if (!liq) return [];
    const nomes = (l) => l.map((b) => NOMES_LIQ[b]).join(' + '), ativas = liq.bolsas.filter((b) => liq.estado[b] !== 'não tem'), uma = liq.bolsas.length === 1, { trade } = this;
    const SEM = 'A Binance e a Bybit só dão as liquidações em direto: delas contam as que esta app viu na altura. A Gate guarda 180 dias e a OKX cerca de um.';
    if (trade && !ativas.length) return [el('span', { title: SEM }, 'nenhuma bolsa guardou as desta moeda')];
    if (!ativas.length) return [el('span', {}, `esta moeda não tem futuros ${uma ? 'na Binance' : 'na Binance, na Bybit, na OKX nem na Gate'}`)];
    if (!x) return [el('span', {}, 'a carregar')];
    // As bolsas que têm esta vela inteira, e as que só têm um bocado dela (começaram a ser seguidas a meio, ou a ligação caiu)
    const s = tempo(this.tf).s, de = x.t * 1000, ate = de + s * 1000, tem = ativas.filter((b) => liq.cobre(b, de, ate)), total = x.longs + x.shorts;
    const parte = ativas.filter((b) => !tem.includes(b) && liq.toca(b, de, ate));
    // Sem nenhuma bolsa a cobrir a vela, nem em parte, e sem nada contado, não se sabe se houve liquidações
    if (trade && !tem.length && !parte.length && !total) return [el('span', { title: SEM }, !liq.lida ? 'a carregar' : liq.falhou ? 'não consegui ler' : 'sem dados aqui')];
    if (!tem.length && !parte.length && !total) return [el('span', {}, !liq.fontes().length ? 'a ligar' : 'sem dados aqui', uma && liq.fontes().length ? el('span.folga', {}, ': a Binance só dá as liquidações em direto') : null)];
    // Em ecrãs estreitos não cabem os nomes: quando falta alguma bolsa, o total fica mais apagado, como as barras
    const falta = tem.length < ativas.length;
    const quais = el('span.folga', trade ? { title: SEM } : {}, !falta ? `${trade && tem.length < 4 ? 'só ' : ''}${nomes(tem)}` : [tem.length ? `${parte.length ? '' : 'só '}${nomes(tem)}` : '', parte.length ? `${nomes(parte)} em parte` : ''].filter(Boolean).join('; ') || 'incompleta');
    return [el(`b${falta ? '.parcial' : ''}`, {}, `${dolares(total)}\u202f$`), el('span', {}, 'longs ', el('b.short', {}, dolares(x.longs)), el('span.folga', {}, '\u202f$')), el('span', {}, 'shorts ', el('b.long', {}, dolares(x.shorts)), el('span.folga', {}, '\u202f$')), quais];
  }

  // ---------- Legendas ----------
  // Os botões de maximizar ficam encostados à escala dos preços, que muda de largura com os números
  arrumarBotoes() { const x = `${this.chart.timeScale().width() - 6}px`; for (const b of Object.values(this.maximizadores)) if (b.style.left !== x) b.style.left = x; }
  arrumarLegendas() {
    this.arrumarBotoes();
    const topo = this.tela.getBoundingClientRect().top, ps = this.chart.panes(), es = ps.map((p) => p.getHTMLElement()).filter(Boolean);
    for (const [q, legenda] of Object.entries(this.legendas)) {
      const e = this.paineis.includes(q) ? ps[this.paineis.indexOf(q)]?.getHTMLElement() : null;
      const b = this.maximizadores[q], sim = this.maximo === q;
      legenda.hidden = !e; b.hidden = !e || !this.podeMaximizar;
      if (!e) continue;
      const r = e.getBoundingClientRect(), y = `${Math.round(r.top - topo + 6)}px`;
      if (legenda.style.top !== y) legenda.style.top = b.style.top = y;
      if (b.getAttribute('aria-pressed') !== String(sim)) { b.setAttribute('aria-pressed', String(sim)); b.title = sim ? 'Voltar a ver todos' : 'Maximizar (duplo clique)'; b.setAttribute('aria-label', sim ? 'Voltar a ver todos os painéis' : `Maximizar: ${NOMES_PAINEL[q]}`); }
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
    if (!v) { for (const x of Object.values(L)) this.porValores(x, []); return; }
    const cor = v.c >= v.o ? 'long' : 'short', p = (x) => preco(x, this.casas);
    this.porValores(L.preco, [...(this.cursor ? [['A', v.o], ['Máx', v.h], ['Mín', v.l], ['F', v.c]] : []).map(([n, x]) => el('span', {}, n + ' ', el(`b.${cor}`, {}, p(x)))),
      this.cursor ? el(`b.${cor}`, {}, comSinal((v.c / v.o - 1) * 100) + ' %') : el('span', {}, NOMES_FONTE[this.fonte] || '')]);
    if (this.series.cvd) {
      const d = delta(v);
      this.porLegenda('cvd', 'CVD', this.temCvd ? [el('b', {}, curto(this.cvd[i] ?? 0) + ' ' + this.moeda), el('span', {}, el('span.folga', {}, 'nesta vela '), el(`b.${d >= 0 ? 'long' : 'short'}`, {}, (d > 0 ? '+' : '') + curto(d ?? 0)))]
        : [el('span', {}, 'não existe para esta moeda: a Hyperliquid não diz quem comprou a mercado em cada vela')]);
    }
    if (this.series.oi) this.porLegenda('oi', 'OI', this.legendaOi(i));
    if (this.series.liq) this.porLegenda('liq', 'Liq', this.legendaLiq(i));
    if (this.series.rsi) this.porLegenda('rsi', `RSI ${this.prefs().rsi}`, [el('b', {}, num(this.rsi.valores[i] ?? NaN, 1))]);
  }
  // Legenda de um indicador: o nome e a roda dentada são sempre os mesmos elementos, e só os valores se trocam. Se a roda fosse refeita
  // a cada preço que chega, um toque nela podia perder-se a meio.
  porLegenda(q, nome, valores) {
    const l = this.legendas[q];
    if (!l.nome) {
      l.nome = el('span.l-nome'); l.append(l.nome);
      if (this.ajustar) { l.roda = el('button.l-roda', { type: 'button', onclick: () => this.ajustar(q) }); l.roda.innerHTML = ICONES.roda; l.append(l.roda); }
      l.fixos = l.childNodes.length;
    }
    if (l.nome.textContent !== nome) { l.nome.textContent = nome; l.roda?.setAttribute('aria-label', `Ajustar: ${nome}`); l.roda?.setAttribute('title', 'Ajustar'); }
    this.porValores(l, valores.filter(Boolean));
  }
  // Troca os valores de uma legenda, se forem outros. Chama-se a cada preço, e quase sempre fica tudo igual.
  porValores(l, valores) {
    const feitio = valores.map((x) => x.outerHTML).join('');
    if (l.feitio === feitio) return;
    l.feitio = feitio;
    while (l.childNodes.length > (l.fixos || 0)) l.lastChild.remove();
    l.append(...valores);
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
