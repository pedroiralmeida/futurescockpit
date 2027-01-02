// O que se desenha por cima das velas: retrações de Fibonacci, VWAP ancorado e perfil de volume ancorado. Aqui trata-se de os
// pintar, de os criar com toques no gráfico, de os escolher e de arrastar as pontas. As contas estão em calculos.js.
//
// Um desenho é { id, moeda, tipo: 'fib' | 'vwap' | 'perfil', a, b?, fonte? }. No VWAP, fonte é 'h' (High) ou 'l' (Low). Um ponto é { t, p, s, lado }: instante e preço, quantos segundos
// tinha a vela onde foi posto, e 'h' ou 'l' se acertou num máximo ou num mínimo.
import { precoNoNivel, arrumarNomes, corLegivel, acertar, pontaPerto, vwap, somar, perfil } from './calculos.js';
import { velas as pedirVelas, velasFinas, tempo } from './mercado.js';
import { desenhosDe, guardarDesenho, apagarDesenho } from './loja.js';
import { id as novoId, preco, limitar } from './util.js';

// As cores do tema leem-se uma vez: não mudam com a app aberta, e isto corre a cada pintura
const cores = new Map();
const css = (v) => { let c = cores.get(v); if (!c) { c = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); if (c) cores.set(v, c); } return c; };
const LETRA = "500 12px Inter, 'Segoe UI', sans-serif", LETRA_P = "500 11px Inter, 'Segoe UI', sans-serif", CINZA = '#787b86';
// A High VWAP é laranja-escura e a Low VWAP verde-escura
export const VWAP = { h: { nome: 'High', cor: '#e65100' }, l: { nome: 'Low', cor: '#2e7d32' } };
export const ladoVwap = (d) => (d.fonte === 'l' || (!d.fonte && d.a.lado === 'l') ? 'l' : 'h');
export const nomeNivel = (v) => String(Number(v.toFixed(4))).replace('.', ',');

export class Desenhos {
  // prefs: função que devolve as preferências. mudou: chamada quando muda o que está escolhido ou o que se está a desenhar.
  constructor(grafico, { prefs, mudou = () => {} }) {
    Object.assign(this, { g: grafico, prefs, mudou, serie: null, modo: null, escolhido: null, previa: null, arrasto: null, dedo: false, vwaps: new Map(), restos: new Map(), perfis: new Map() });
    grafico.desenhos = this;
    const vista = (nivel) => ({ zOrder: () => nivel, renderer: () => ({ draw: (alvo) => this.pintar(alvo, nivel === 'bottom') }) });
    const vistas = [vista('bottom'), vista('normal')];
    this.camada = {
      attached: ({ requestUpdate }) => { this.pedir = requestUpdate; }, detached: () => { this.pedir = null; },
      paneViews: () => vistas, priceAxisViews: () => this.etiquetas(),
      hitTest: (x, y) => { const e = !this.modo && !this.dedo && this.debaixo(x, y); return e ? { externalId: e.d.id, zOrder: 'normal', cursorStyle: e.ponta ? 'grab' : 'pointer' } : null; },
    };
    grafico.chart.subscribeCrosshairMove((p) => {
      if (!this.modo || this.dedo) return;
      this.previa = p.point && (p.paneIndex ?? 0) === 0 ? this.pontoEm(p.point.x, p.point.y) : null;
      this.redesenhar();
    });
    this.ouvirDedos(grafico.tela);
    this.ligar(grafico.series.preco);
    setInterval(() => this.atualizarPerfis(), 20000);
  }
  redesenhar() { this.pedir?.(); }
  // O gráfico refez as séries: volta-se a pôr a camada por cima das velas
  ligar(serie) { this.serie = serie || null; if (serie) serie.attachPrimitive(this.camada); else this.largar(); }
  mudouMoeda() { for (const m of [this.vwaps, this.restos, this.perfis]) m.clear(); this.largar(); }
  lista() { const l = desenhosDe(this.g.moeda), a = this.arrasto?.d; return a ? l.map((d) => (d.id === a.id ? a : d)) : l; }

  // ---------- Criar, escolher, apagar ----------
  comecar(tipo) { this.modo = { tipo, a: null }; this.escolhido = this.previa = null; this.mudou(); this.redesenhar(); }
  largar() { if (!this.modo && !this.escolhido) return; this.modo = this.escolhido = this.previa = null; this.mudou(); this.redesenhar(); }
  escolher(id) { if (id === this.escolhido) return; this.escolhido = id; this.mudou(); this.redesenhar(); }
  atual() { return this.lista().find((d) => d.id === this.escolhido) || null; }
  apagar(id) { apagarDesenho(id); for (const m of [this.vwaps, this.restos, this.perfis]) m.delete(id); this.escolhido = null; this.mudou(); this.redesenhar(); }

  tocar(x, y) {
    const m = this.modo;
    if (!this.nasVelas(x, y)) { if (!m) this.escolher(null); return; }
    if (!m) return this.escolher(this.debaixo(x, y)?.d.id ?? null);
    const pt = this.pontoEm(x, y);
    if (!pt) return;
    if (m.tipo === 'fib') {
      if (!m.a) { m.a = pt; this.previa = null; this.mudou(); return this.redesenhar(); }
      if (pt.p === m.a.p) return; // o mesmo ponto duas vezes não é uma retração
    }
    const d = { id: novoId(), moeda: this.g.moeda, tipo: m.tipo, a: m.a || pt, ...(m.a ? { b: pt } : {}), ...(m.tipo === 'vwap' ? { fonte: this.prefs().vwap.fonte } : {}) };
    this.modo = this.previa = null; this.escolhido = d.id;
    guardarDesenho(d); this.mudou(); this.redesenhar();
  }

  // Ponto do gráfico que corresponde a um sítio do ecrã. Na Fibonacci é sempre a ponta da wick mais perto dele, tanto a desenhar como a
  // arrastar: um extremo da retração nunca fica num preço solto. No VWAP e no perfil, que começam numa vela qualquer, o íman só puxa
  // se se tocar mesmo ao pé de um topo ou de um fundo.
  pontoEm(x, y, tipo = this.modo?.tipo) {
    const { g } = this, n = g.velas.length, s = tempo(g.tf).s, ts = g.chart.timeScale(), logico = ts.coordinateToLogical(x);
    if (!n || logico === null) return null;
    const onde = { x, y, xDe: (k) => this.x(k), yDe: (p) => this.y(p) }, ponto = (o) => ({ t: g.velas[o.i].t, p: o.p, s, lado: o.topo ? 'h' : 'l' });
    if (tipo === 'fib') {
      const v = ts.getVisibleLogicalRange(), de = Math.max(0, Math.ceil(v?.from ?? 0)), ate = Math.min(n - 1, Math.floor(v?.to ?? n - 1));
      const o = pontaPerto(g.velas, { ...onde, ...(de <= ate ? { de, ate } : {}), alto: g.chart.panes()[0].getHeight(), junto: this.dedo ? 10 : 4 });
      return o && ponto(o);
    }
    const i = Math.min(n - 1, Math.round(logico)), alcance = Math.ceil(120 / ts.options().barSpacing);
    const alvo = this.prefs().iman ? acertar(g.velas, { ...onde, de: i - alcance, ate: i + alcance, raio: this.dedo ? 24 : 14, margem: this.dedo ? 20 : 8 }) : null;
    if (alvo) return ponto(alvo);
    const p = this.serie.coordinateToPrice(y);
    return p > 0 ? { t: g.tempoEm(i), p: Number(p.toFixed(g.casas)), s } : null;
  }

  // ---------- Toques e arrastos ----------
  // Os toques contam-se aqui, e não pelo gráfico, porque ele deita fora o segundo de dois toques rápidos. Os que caem numa ponta do que
  // está escolhido não lhe chegam: senão ele andava ao mesmo tempo que a ponta.
  ouvirDedos(tela) {
    const onde = (e) => { const r = tela.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let toque = null;
    tela.addEventListener('pointerdown', (e) => {
      this.dedo = e.pointerType !== 'mouse';
      if (!this.serie || e.button || !e.isPrimary || this.g.aEscolher || e.target.closest?.('button')) { toque = null; return; }
      const [x, y] = onde(e);
      toque = { x, y, t: performance.now() };
      const alvo = this.escolhido && this.debaixo(x, y);
      if (!alvo?.ponta) return;
      this.arrasto = { d: structuredClone(alvo.d), ponta: alvo.ponta, dedo: e.pointerId, x, y, mexeu: false };
      e.preventDefault(); e.stopPropagation(); tela.setPointerCapture(e.pointerId);
    }, true);
    for (const q of ['mousedown', 'touchstart']) tela.addEventListener(q, (e) => { if (!this.arrasto) return; e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
    tela.addEventListener('pointermove', (e) => {
      const a = this.arrasto, [x, y] = onde(e);
      if (toque && Math.hypot(x - toque.x, y - toque.y) > (this.dedo ? 10 : 4)) toque = null;
      if (!a || e.pointerId !== a.dedo) return;
      if (!a.mexeu && Math.hypot(x - a.x, y - a.y) < (this.dedo ? 6 : 3)) return; // agarrar sem arrastar não muda nada
      const pt = this.pontoEm(x, y, a.d.tipo);
      if (!pt || (a.d.tipo === 'fib' && pt.p === a.d[a.ponta === 'a' ? 'b' : 'a'].p)) return;
      a.d[a.ponta] = pt; a.mexeu = true; this.redesenhar();
    }, true);
    const largou = (e) => {
      const a = this.arrasto, q = toque;
      if (e.isPrimary) toque = null;
      if (!a && q && e.type === 'pointerup' && performance.now() - q.t < 600) this.tocar(q.x, q.y);
      if (!a || e.pointerId !== a.dedo) return;
      this.arrasto = null;
      if (a.mexeu && e.type === 'pointerup') { guardarDesenho(a.d); this.mudou(); }
      this.redesenhar();
    };
    tela.addEventListener('pointerup', largou, true); tela.addEventListener('pointercancel', largou, true);
  }

  // ---------- Onde fica cada coisa no ecrã ----------
  x(i) { return this.g.chart.timeScale().logicalToCoordinate(i) ?? 0; }
  y(p) { return this.serie.priceToCoordinate(p) ?? -1e4; }
  largura() { return this.g.chart.timeScale().width(); }
  // Num tempo mais pequeno do que aquele em que o ponto foi posto, procura a vela onde aquele máximo ou mínimo aconteceu mesmo
  vela(pt) {
    const { g } = this, i = g.posicaoDe(pt.t);
    if (!pt.lado || pt.s <= tempo(g.tf).s || i < 0) return i;
    let melhor = i;
    for (let j = i + 1; j < g.velas.length && g.velas[j].t < pt.t + pt.s; j++) if (pt.lado === 'h' ? g.velas[j].h > g.velas[melhor].h : g.velas[j].l < g.velas[melhor].l) melhor = j;
    return melhor;
  }
  ponta(d, q) {
    if (d.tipo === 'fib') return [this.x(this.vela(d[q])), this.y(d[q].p)];
    const i = this.g.posicaoDe(d.a.t), v = this.g.velas[limitar(i, 0, this.g.velas.length - 1)];
    return [this.x(i), this.y(d.tipo === 'vwap' ? this.contaVwap(d)?.linha[0] ?? v[ladoVwap(d)] : v.l)];
  }
  medidasFib(d) {
    const f = this.prefs().fib, [xa, ya] = this.ponta(d, 'a'), [xb, yb] = this.ponta(d, 'b'), x0 = Math.min(xa, xb);
    return { xa, ya, xb, yb, x0, x1: f.direita ? this.largura() : Math.max(xa, xb), niveis: f.niveis.filter((n) => n.on).map((n) => { const p = precoNoNivel(d.a, d.b, n.v); return { v: n.v, cor: n.cor, p, y: this.y(p) }; }) };
  }
  medidasPerfil(d) {
    const xa = this.x(this.g.posicaoDe(d.a.t)), W = this.largura(), fim = Math.min(W, this.x(this.g.velas.length - 1)), x0 = Math.max(0, xa);
    // Com a âncora fora do ecrã, as barras encostam à esquerda e ficam mais curtas, para não taparem as velas
    return { xa, x0, W, cheio: limitar((fim - x0) * 0.3, 50, W * (xa < 0 ? 0.18 : 0.4)) };
  }

  nasVelas(x, y) { return !!this.serie && this.g.velas.length > 0 && x >= 0 && y >= 0 && x <= this.largura() && y <= this.g.chart.panes()[0].getHeight(); }

  // O que está debaixo de um sítio do ecrã: { d, ponta? }
  debaixo(x, y) {
    if (!this.nasVelas(x, y)) return null;
    const perto = this.dedo ? 26 : 10, tol = this.dedo ? 11 : 5, esc = this.atual();
    if (esc) {
      const pontas = (esc.tipo === 'fib' ? ['b', 'a'] : ['a']).map((q) => { const [px, py] = this.ponta(esc, q); return [q, Math.hypot(px - x, py - y)]; }).sort((u, v) => u[1] - v[1]);
      if (pontas[0][1] <= perto) return { d: esc, ponta: pontas[0][0] };
    }
    for (const d of this.lista().reverse()) {
      if (d.tipo === 'fib') {
        const m = this.medidasFib(d);
        if (x >= m.x0 - 6 && x <= m.x1 + 6 && m.niveis.some((n) => Math.abs(n.y - y) <= tol)) return { d };
        const q = limitar(((x - m.xa) * (m.xb - m.xa) + (y - m.ya) * (m.yb - m.ya)) / ((m.xb - m.xa) ** 2 + (m.yb - m.ya) ** 2 || 1), 0, 1);
        if (Math.hypot(m.xa + q * (m.xb - m.xa) - x, m.ya + q * (m.yb - m.ya) - y) <= tol) return { d };
      } else if (d.tipo === 'vwap') {
        const r = this.contaVwap(d), k = Math.round(this.g.chart.timeScale().coordinateToLogical(x) ?? -1) - (r?.i0 ?? 0);
        if (r && k >= 0 && k < r.linha.length && Math.abs(this.y(r.linha[k]) - y) <= tol) return { d };
      } else {
        const r = this.contaPerfil(d), m = this.medidasPerfil(d), j = r ? Math.floor((this.serie.coordinateToPrice(y) - r.min) / r.passo) : -1;
        if (!r || x < m.x0 || m.xa > m.W) continue;
        if (this.linhasPerfil(r).some(([, p]) => Math.abs(this.y(p) - y) <= tol) || (j >= 0 && j < r.linhas && x <= m.x0 + (m.cheio * r.total[j]) / r.maior)) return { d };
      }
    }
    return null;
  }

  // ---------- Contas de cada desenho ----------
  contaVwap(d) {
    const { g } = this, lado = ladoVwap(d), v0 = g.velas[0].t, antigo = d.a.t < v0, antes = antigo ? this.resto(d, v0, lado) : undefined, i0 = antigo ? 0 : g.posicaoDe(d.a.t);
    if ((antigo && !antes) || i0 >= g.velas.length) return null;
    const k = `${g.versao}|${i0}|${lado}|${antes?.v ?? 0}`;
    let c = this.vwaps.get(d.id);
    if (c?.k !== k) this.vwaps.set(d.id, (c = { k, i0, lado, linha: vwap(g.velas, lado, i0, antes) }));
    return c;
  }
  // Âncora anterior às velas carregadas: soma-se o que falta com velas do mesmo tamanho das do gráfico (ou maiores, se fossem mais de 9000), em vez de o
  // carregar todo até lá. Com outras, o máximo de cada vela é outro, e a linha saía ao lado da do TradingView (quase 1 % na BTC, com a âncora há 90 dias).
  resto(d, v0, lado) {
    const k = `${d.a.t}|${v0}|${lado}`, c = this.restos.get(d.id);
    if (c?.k === k) return c.soma;
    const novo = { k, soma: null }, { moeda } = this.g;
    this.restos.set(d.id, novo);
    velasFinas(moeda, d.a.t, { ate: v0 - 1, max: 9000, min: tempo(this.g.tf).s }).then((r) => { novo.soma = somar(r.velas.filter((v) => v.t >= d.a.t && v.t < v0), lado); this.redesenhar(); })
      .catch((e) => { console.warn(e); setTimeout(() => { if (this.restos.get(d.id) === novo) { this.restos.delete(d.id); this.redesenhar(); } }, 15000); });
    return null;
  }
  // O perfil usa velas próprias, mais finas do que as do gráfico, desde a âncora até agora
  contaPerfil(d) {
    const c = this.perfis.get(d.id);
    if (c?.t !== d.a.t && !this.arrasto) this.carregarPerfil(d);
    if (!c?.velas) return null;
    const p = this.prefs().perfil, k = `${c.versao}|${d.a.t}|${p.linhas}|${p.zona}`;
    if (c.k !== k) { c.k = k; c.r = perfil(c.velas.filter((v) => v.t >= d.a.t), { linhas: p.linhas, zona: p.zona / 100 }); }
    return c.r;
  }
  estadoPerfil(d) { const c = this.perfis.get(d.id); return c?.falhou ? 'não consegui carregar, vou tentar outra vez' : !c?.velas ? 'a carregar' : ''; }
  async carregarPerfil(d) {
    const antes = this.perfis.get(d.id), c = { ...antes, t: d.a.t, versao: (antes?.versao || 0) + 1, falhou: false };
    this.perfis.set(d.id, c);
    try {
      const r = await velasFinas(d.moeda, d.a.t);
      if (this.perfis.get(d.id) !== c) return;
      Object.assign(c, r, { versao: c.versao + 1 }); this.redesenhar();
    } catch (e) { console.warn(e); c.falhou = true; }
    if (this.escolhido === d.id) this.mudou();
  }
  // De 20 em 20 segundos juntam-se as velas novas
  async atualizarPerfis() {
    if (document.hidden || !this.serie || !this.g.tela.clientHeight || !this.g.velas.length || this.arrasto) return;
    for (const d of this.lista()) {
      const c = d.tipo === 'perfil' && this.perfis.get(d.id);
      if (!c) continue;
      const u = c.velas?.at(-1), s = c.tf && tempo(c.tf).s, faltam = u ? (Date.now() / 1000 - u.t) / s : 0;
      if (c.falhou || faltam > 900 || c.velas?.length > 6000) { this.carregarPerfil(d); continue; }
      if (!u) continue;
      try {
        const novas = await pedirVelas(d.moeda, c.tf, { desde: u.t, limite: 1000 });
        if (!novas.length || this.perfis.get(d.id) !== c) continue;
        c.velas = [...c.velas.filter((v) => v.t < novas[0].t), ...novas]; c.versao++; this.redesenhar();
      } catch (e) { console.warn(e); }
    }
  }

  // ---------- Pintar ----------
  pintar(alvo, fundo) {
    const { g } = this;
    if (!this.serie || !g.velas.length) return;
    const r = g.chart.timeScale().getVisibleLogicalRange();
    if (!r) return;
    alvo.useMediaCoordinateSpace(({ context: c }) => {
      c.save(); c.lineJoin = 'round'; this.nomes = [];
      for (const d of this.lista()) {
        if (d.tipo === 'perfil') this[fundo ? 'pintarBarras' : 'pintarLinhas'](c, d);
        else if (!fundo) this[d.tipo === 'fib' ? 'pintarFib' : 'pintarVwap'](c, d, r);
      }
      if (!fundo) this.pintarMao(c);
      c.restore();
    });
  }
  traco(c, x0, y0, x1, y1, cor, largura = 1, tracos = []) { c.beginPath(); c.setLineDash(tracos); c.lineWidth = largura; c.strokeStyle = cor; c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); }
  pintarFib(c, d) {
    const m = this.medidasFib(d);
    this.traco(c, m.xa, m.ya, m.xb, m.yb, CINZA, 1.5, [7, 6]);
    for (const n of m.niveis) this.traco(c, m.x0, Math.round(n.y), m.x1, Math.round(n.y), n.cor, 2);
    c.font = LETRA; c.textBaseline = 'middle';
    const nomes = m.niveis.map((n) => `${nomeNivel(n.v)} (${preco(n.p, this.g.casas)})`), larguras = nomes.map((t) => c.measureText(t).width), largo = Math.max(0, ...larguras);
    // Os nomes ficam à esquerda da linha, como no TradingView; se aí não couberem, ficam em cima dela
    const cabem = m.x0 >= largo + 10, ys = arrumarNomes(m.niveis.map((n) => ({ v: n.v, y: n.y - (cabem ? 0 : 8) })));
    c.textAlign = cabem ? 'right' : 'left';
    nomes.forEach((t, i) => {
      if (ys[i] === null) return;
      const x = cabem ? m.x0 - 6 : Math.max(0, m.x0) + 6, w = larguras[i];
      c.fillStyle = css('--painel') + 'b0'; c.fillRect(cabem ? x - w - 2 : x - 2, ys[i] - 6, w + 4, 12); // apaga um pouco as velas por trás do nome
      c.fillStyle = corLegivel(m.niveis[i].cor); c.fillText(t, x, ys[i]);
    });
  }
  // Só a linha, como no TradingView: sem bandas nem fundo
  pintarVwap(c, d, visivel) {
    const r = this.contaVwap(d);
    if (!r) return;
    const de = Math.max(0, Math.floor(visivel.from) - r.i0), ate = Math.min(r.linha.length - 1, Math.ceil(visivel.to) - r.i0), { nome, cor } = VWAP[r.lado];
    if (ate < de) return;
    c.beginPath();
    for (let j = de; j <= ate; j++) c[j > de ? 'lineTo' : 'moveTo'](this.x(r.i0 + j), this.y(r.linha[j]));
    c.lineWidth = 2; c.strokeStyle = cor; c.stroke();
    this.nomeNaPonta(c, `VWAP ${nome}`, this.y(r.linha.at(-1)), corLegivel(cor));
  }
  pintarBarras(c, d) {
    const r = this.contaPerfil(d), m = this.medidasPerfil(d);
    if (!r || m.xa > m.W) return;
    const verde = css('--long'), vermelho = css('--short');
    for (let j = 0; j < r.linhas; j++) {
      const cima = this.y(r.min + (j + 1) * r.passo), alto = Math.max(1, this.y(r.min + j * r.passo) - cima - 1), larg = (m.cheio * r.total[j]) / r.maior, compra = r.total[j] ? (larg * r.compra[j]) / r.total[j] : 0;
      const forca = j >= r.de && j <= r.ate ? '80' : '38'; // a zona de valor fica mais viva
      c.fillStyle = verde + forca; c.fillRect(m.x0, cima, compra, alto);
      c.fillStyle = vermelho + forca; c.fillRect(m.x0 + compra, cima, larg - compra, alto);
    }
  }
  pintarLinhas(c, d) {
    const r = this.contaPerfil(d), m = this.medidasPerfil(d);
    if (!r || m.xa > m.W) return;
    const poc = this.prefs().perfil.poc ? this.y(r.pPoc) : -1e6; // sem POC à vista, os nomes do VAH e do VAL não têm de se desviar dele
    for (const [nome, p, cor, tracos] of this.linhasPerfil(r)) {
      const y = Math.round(this.y(p)) + 0.5;
      this.traco(c, m.x0, y, m.W, y, cor, 1, tracos);
      if (nome === 'POC' || Math.abs(y - poc) > 13) this.nomeNaPonta(c, nome, y, cor);
    }
  }
  // As linhas do perfil que estão ligadas nos ajustes: [nome, preço, cor, tracejado]
  linhasPerfil(r) {
    const p = this.prefs().perfil;
    return [p.vah && ['VAH', r.vah, css('--texto-2'), [4, 4]], p.val && ['VAL', r.val, css('--texto-2'), [4, 4]], p.poc && ['POC', r.pPoc, css('--texto'), []]].filter(Boolean);
  }
  // Nome de uma linha, na ponta direita. Se já lá houver outro à mesma altura, fica ao lado dele.
  nomeNaPonta(c, nome, y, cor) {
    c.font = LETRA_P; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.fillStyle = cor;
    const w = c.measureText(nome).width;
    let x = this.largura() - 5;
    for (const o of [...this.nomes].sort((a, b) => b.x - a.x)) if (Math.abs(o.y - y) < 12 && x > o.x - o.w - 7 && x - w < o.x) x = o.x - o.w - 7;
    this.nomes.push({ x, y, w });
    c.fillStyle = css('--painel') + 'b0'; c.fillRect(x - w - 2, y - 15, w + 4, 12); // apaga um pouco as velas por trás do nome
    c.fillStyle = cor; c.fillText(nome, x, y - 4);
  }
  // As pontas do que está escolhido e o que se está a desenhar
  pintarMao(c) {
    const bola = (x, y, r = 6) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = css('--painel'); c.fill(); c.lineWidth = 2; c.strokeStyle = css('--azul-letra'); c.stroke(); };
    const esc = this.atual(), m = this.modo;
    if (esc) for (const q of esc.tipo === 'fib' ? ['a', 'b'] : ['a']) bola(...this.ponta(esc, q));
    if (!m) return;
    if (m.a && this.previa && this.previa.p !== m.a.p) { c.globalAlpha = 0.75; this.pintarFib(c, { tipo: 'fib', a: m.a, b: this.previa }); c.globalAlpha = 1; }
    for (const pt of [m.a, this.previa]) if (pt) {
      const x = this.x(this.vela(pt)), y = this.y(pt.p);
      bola(x, y, 5);
      if (m.tipo === 'fib') { c.font = LETRA; c.textBaseline = 'middle'; const cabe = x + 90 < this.largura(); c.textAlign = cabe ? 'left' : 'right'; c.fillStyle = css('--texto'); c.fillText(preco(pt.p, this.g.casas), x + (cabe ? 11 : -11), y); }
    }
  }
  // Valores na escala do preço
  etiquetas() {
    if (!this.serie || !this.g.velas.length) return [];
    const e = (p, fundo, letra) => ({ coordinate: () => this.y(p), text: () => preco(p, this.g.casas), textColor: () => letra, backColor: () => fundo });
    const perfis = this.lista().filter((d) => d.tipo === 'perfil').map((d) => this.contaPerfil(d)).filter(Boolean), vwaps = this.lista().filter((d) => d.tipo === 'vwap').map((d) => this.contaVwap(d)).filter(Boolean);
    const todas = [...vwaps.map((r) => e(r.linha.at(-1), VWAP[r.lado].cor, '#ffffff')), ...perfis.flatMap((r) => this.linhasPerfil(r).filter(([n]) => n === 'POC')).map(([, p]) => e(p, css('--texto'), '#0b0d10')), ...perfis.flatMap((r) => this.linhasPerfil(r).filter(([n]) => n !== 'POC')).map(([, p]) => e(p, css('--aceso'), css('--texto')))], ficam = [];
    // As que ficariam por cima de outra, ou do último preço, não se mostram: primeiro o VWAP, depois o POC, depois as pontas da zona de valor
    const ocupados = [this.y(this.g.velas.at(-1).c)];
    for (const x of todas) { const y = x.coordinate(); if (ocupados.every((o) => Math.abs(o - y) > 15)) { ocupados.push(y); ficam.push(x); } }
    return ficam;
  }
}
