// Pegas do stop e do alvo no gráfico. Em cada posição aberta da moeda que se está a ver, a linha do stop e a do alvo têm uma etiqueta
// pequena junto à margem esquerda: arrasta-se a etiqueta e a linha vai atrás, como na MEXC. Enquanto faltar o stop ou o alvo, a linha
// da entrada tem uma pega de onde se puxa para criar o que falta. Faltando os dois, do lado do preço em que a posição perde nasce o
// stop e do outro nasce o alvo. Os stops e os alvos que fecham só uma parte têm a mesma etiqueta: arrastar muda-lhes o preço, o × tira-os.
//
// As etiquetas são elementos HTML postos por cima do gráfico, e não desenhos dentro dele. Um botão a sério fica com o dedo só para
// si (o gráfico não desliza nem faz zoom), tem a zona de toque que se quiser e não se mistura com os toques dos desenhos, que ignoram
// o que começa num botão. O sítio de cada etiqueta acerta-se quando o gráfico se repinta, por um gancho preso à série das velas: este
// módulo nunca pede repinturas.
//
// A etiqueta fica em cima da linha que a app desenha a esse preço e, enquanto se arrasta, a linha antiga fica no sítio até se largar.
// Se a app não desenhar linha nenhuma a esse preço, a etiqueta traz a sua.
//
// No bilhete (a ordem que ainda se está a preparar), o preço da ordem limite, o stop e o alvo têm a mesma etiqueta. Aí não há conta a
// quem pedir nada: o campo do bilhete muda enquanto se arrasta.
//
// Também se agarra a própria linha, em qualquer sítio dela (ver linhaEm). Aí não há elemento nenhum por cima: quem ouve é o gráfico
// todo, para a mira, o zoom e os toques nos desenhos continuarem a funcionar em cima das linhas.
//
// Com preços muito juntos (um stop na entrada, um gráfico de velas de um dia), as etiquetas ficariam umas em cima das outras e só se
// agarrava a de cima. Por isso afastam-se na vertical, como as etiquetas da escala dos preços: a linha fica no preço, a etiqueta ao lado.
import { el, preco, pct, pctSinal, dolarSinal, aviso } from './util.js';
import { nomeCorretora } from './corretoras.js';
import { local } from './loja.js';
import * as contas from './contas.js';
import { ganhoBruto, resultado, resultadoDe, validarSaidas } from './conta.js';
import { empilhar } from './calculos.js';

// 'fecho' é o tipo de um alvo parcial e 'parada' o de um stop parcial (ver ordens, em conta.js)
const NOMES = { stop: 'Stop', alvo: 'Alvo', fecho: 'Alvo', parada: 'Stop', ordem: 'Ordem' }, ARTIGO = { ordem: 'o preço da ordem', stop: 'o stop', alvo: 'o alvo', fecho: 'este alvo', parada: 'este stop' };
const parcial = (que) => que === 'fecho' || que === 'parada';
const PEGA = '<svg viewBox="0 0 8 12" aria-hidden="true"><circle cx="2" cy="2" r="1.1"/><circle cx="6" cy="2" r="1.1"/><circle cx="2" cy="6" r="1.1"/><circle cx="6" cy="6" r="1.1"/><circle cx="2" cy="10" r="1.1"/><circle cx="6" cy="10" r="1.1"/></svg>';
const CRUZ = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
const FOLGA = 28; // quantos píxeis para lá das velas ainda conta como estar no gráfico
// Altura da etiqueta e distância entre duas empilhadas, com o rato e com o dedo (as mesmas alturas do css; com o dedo, a distância
// deixa a cada uma a sua zona de toque de 36 px)
const MEDIDAS = { rato: { caixaAlta: 24, passo: 27 }, dedo: { caixaAlta: 28, passo: 36 } };
const sinal = (lado) => (lado === 'long' ? 1 : -1);
// O que a posição dá se sair a esse preço, com as comissões descontadas quando se conhecem: a mesma conta do cartão da posição
const estimado = (p, px) => (p.realizado === undefined ? ganhoBruto(p, px) : resultado(p, px).liquido);
// O que dá a parte que um alvo ou um stop parcial fecha, já sem as comissões (o alvo fica no livro e paga a de ordem limite; o stop sai a
// mercado)
const parte = (p, o) => Math.min(1, o.qtd / p.qtd);
const estimadoFecho = (p, o, px) => resultadoDe(p, px, Math.min(o.qtd, p.qtd), o.tipo !== 'stop');

export class Pegas {
  constructor(grafico) {
    Object.assign(this, { g: grafico, linhas: new Map(), serie: null, arrasto: null, geo: '', alto: 0, dica: 0, antes: null, legenda: 0 });
    this.caixa = el('div.pegas', { hidden: true });
    grafico.tela.append(this.caixa);
    const dedo = matchMedia('(pointer: coarse)'), medir = () => Object.assign(this, dedo.matches ? MEDIDAS.dedo : MEDIDAS.rato);
    medir(); dedo.addEventListener('change', () => { medir(); this.posicionar(); });
    // O nome da fonte, no canto de cima das velas, é um obstáculo: as etiquetas ficam por baixo dele. Só se mede quando muda de tamanho.
    const nome = grafico.legendas?.preco;
    if (nome) new ResizeObserver(() => { const fim = nome.offsetHeight ? nome.offsetTop + nome.offsetHeight : 0; if (fim !== this.legenda) { this.legenda = fim; this.posicionar(); } }).observe(nome);
    // O gancho: o gráfico chama-o sempre que repinta as velas (mudou a escala, chegou um preço, mexeu-se no tempo ou no tamanho)
    const vistas = [{ zOrder: () => 'bottom', renderer: () => ({ draw: () => this.posicionar() }) }];
    // Com o rato em cima de uma linha que se pode agarrar, o cursor diz isso
    this.gancho = { paneViews: () => vistas, hitTest: (x, y) => (!this.dedo && this.linhaEm(x, y) ? { externalId: 'linha', zOrder: 'top', cursorStyle: 'ns-resize' } : null) };
    this.ouvir(grafico.tela);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.arrasto) { e.stopPropagation(); this.soltar(false); } }, true);
  }

  // Chama-se quando mudam as posições, a moeda ou o que o gráfico mostra. Com 'mostrar' a falso não há etiquetas: é assim na aba
  // Indicadores, que só tem os indicadores e as velas, sem nada das posições.
  desenhar(mostrar = this.mostrar, bilhete = this.bilhete) {
    Object.assign(this, { mostrar, bilhete });
    const serie = this.g.series.preco || null;
    if (serie !== this.serie) { this.soltar(false); this.serie = serie; serie?.attachPrimitive(this.gancho); } // o gráfico refez as séries
    const ps = serie && mostrar ? contas.posicoes().filter((p) => p.moeda === local.moeda) : [], ficam = new Map();
    for (const p of ps) {
      const id = p.id || `${p.corretora}|${p.moeda}`;
      for (const que of ['alvo', 'stop', 'entrada']) {
        // A pega da entrada só existe enquanto houver alguma coisa para criar a partir dela
        if (que === 'entrada' ? p.stop > 0 && p.alvo > 0 : !(p[que] > 0)) continue;
        const k = `${id}|${que}`, l = this.linhas.get(k) || this.criar(que);
        // 'ordem' desempata preços iguais: o que costuma estar por cima fica por cima (num long, o alvo; num short, o stop)
        Object.assign(l, { p, preco: que === 'entrada' ? p.entrada : p[que], varias: ps.length > 1, ordem: que === 'entrada' ? 1 : (que === 'alvo') === (p.lado === 'long') ? 0 : 2 });
        ficam.set(k, l);
      }
      // Os alvos e os stops que fecham só uma parte: arrasta-se a etiqueta para lhes mudar o preço, e o × tira-os
      for (const o of [...contas.fechos(p), ...contas.stops(p)]) {
        const k = `${id}|parte|${o.id}`, l = this.linhas.get(k) || this.criar(o.tipo === 'stop' ? 'parada' : 'fecho');
        Object.assign(l, { p, o, preco: o.preco, varias: ps.length > 1, ordem: 1 });
        ficam.set(k, l);
      }
    }
    const r = serie && mostrar && bilhete?.moeda === local.moeda ? bilhete : null;
    // linhas: [{ que: 'ordem' | 'stop' | 'alvo', preco, parte (de 0 a 1), n (a linha do bilhete) }]
    if (r) for (const { que, preco: px, parte: fatia = 1, n = 0 } of r.linhas) {
      const k = `bilhete|${que}|${n}`, l = this.linhas.get(k) || this.criar(que);
      Object.assign(l, { p: r, r, n, fatia, preco: px, varias: ps.length > 0, ordem: que === 'ordem' ? 1 : (que === 'alvo') === (r.lado === 'long') ? 0 : 2 });
      ficam.set(k, l);
    }
    for (const [k, l] of this.linhas) if (!ficam.has(k)) { if (this.arrasto?.l === l) { if (l.r) { this.arrasto = null; this.travar(false); } else this.soltar(false); } l.el.remove(); }
    this.linhas = ficam;
    for (const l of ficam.values()) if (!l.el.isConnected) this.caixa.append(l.el);
    this.posicionar();
  }

  criar(que) {
    const l = { que, y: undefined, fora: 0, escrito: '', propria: false, pendente: false };
    l.nome = el('span.pega-nome'); l.px = el('b'); l.ganho = el('span.pega-ganho');
    l.corpo = el('button.pega-corpo', { type: 'button', tabindex: '-1' }, l.nome, l.px, l.ganho);
    l.corpo.insertAdjacentHTML('afterbegin', PEGA);
    l.tirar = el('button.pega-tirar', { type: 'button', onclick: () => { if (!l.pendente) this.guardar(l, l.que, null); } });
    l.tirar.innerHTML = CRUZ;
    l.el = el(`div.pega.em-${que}`, {}, el('i.pega-linha'), el('div.pega-caixa', {}, l.corpo, l.tirar));
    l.corpo.addEventListener('pointerdown', (e) => this.agarrar(e, l));
    l.corpo.addEventListener('pointermove', (e) => this.mover(e));
    l.corpo.addEventListener('pointerup', (e) => this.largar(e));
    // Se o dedo se perder sem se largar (o sistema ficou com o toque, a janela perdeu a vez), volta tudo ao sítio
    for (const perdido of ['pointercancel', 'lostpointercapture']) l.corpo.addEventListener(perdido, (e) => { if (this.arrasto?.dedo === e.pointerId) this.soltar(false); });
    l.el.addEventListener('contextmenu', (e) => e.preventDefault()); // o toque demorado não abre o menu do browser
    l.el.addEventListener('wheel', (e) => this.roda(e), { passive: false });
    return l;
  }

  // Escreve a etiqueta. Sem mais nada, com o que está guardado; a arrastar, com o que fica se se largar ali.
  escrever(l, que = l.que, px = l.preco, estado = '') {
    const { p, r } = l, casas = this.g.casas;
    // Numa ordem ainda sem tamanho não há dólares para mostrar: diz-se a distância à entrada
    const dolares = r ? r.resultado(px, l.fatia) : null, longe = r && dolares === null ? pctSinal(px / r.entrada - 1) : '';
    const marca = `${dolares}|${longe}|${que}|${px}|${estado}|${l.propria}|${l.varias}|${casas}|${p.corretora}|${p.lado}|${p.qtd}|${p.entrada}|${p.stop}|${p.alvo}|${p.realizado}|${p.comissoes}|${l.o?.qtd}|${l.fatia}`;
    if (marca === l.escrito) return;
    l.escrito = marca;
    const onde = !l.varias ? '' : r ? (que === 'ordem' ? ' nova' : ' da ordem') : ` ${nomeCorretora(p.corretora)}`;
    l.el.className = `pega em-${que}${estado ? ` ${estado}` : ''}${l.propria ? ' com-linha' : ''}${l.varias ? ' varias' : ''}`; // 'em-': há outras classes 'entrada' na app
    if (que === 'entrada') {
      const falta = [!(p.stop > 0) && 'stop', !(p.alvo > 0) && 'alvo'].filter(Boolean);
      l.nome.textContent = falta.map((q) => NOMES[q]).join(' / ') + onde; l.px.textContent = ''; l.ganho.textContent = '';
      l.corpo.title = `Arrasta para pôr ${falta.map((q) => ARTIGO[q]).join(' ou ')}`;
    } else if (parcial(que)) {
      const g = estimadoFecho(p, l.o, px);
      l.nome.textContent = `${NOMES[que]} ${pct(parte(p, l.o), 0)}${onde}`; l.px.textContent = preco(px, casas);
      l.ganho.textContent = dolarSinal(g); l.ganho.className = `pega-ganho ${g >= 0 ? 'long' : 'short'}`;
      l.corpo.title = `Arrasta para mudar ${ARTIGO[que]}`;
      l.tirar.title = `Tirar ${ARTIGO[que]}`; l.tirar.setAttribute('aria-label', `Tirar o ${NOMES[que].toLowerCase()} parcial de ${p.moeda} a ${preco(l.o.preco, casas)}`);
    } else if (que === 'ordem') {
      l.nome.textContent = NOMES.ordem + onde; l.px.textContent = preco(px, casas); l.ganho.textContent = '';
      l.corpo.title = `Arrasta para mudar ${ARTIGO.ordem}`;
    } else {
      const g = r ? dolares ?? (que === 'alvo' ? 1 : -1) : estimado(p, px);
      l.nome.textContent = NOMES[que] + (l.fatia < 0.9995 ? ` ${pct(l.fatia, 0)}` : '') + onde; l.px.textContent = preco(px, casas);
      l.ganho.textContent = longe || dolarSinal(g); l.ganho.className = `pega-ganho ${g >= 0 ? 'long' : 'short'}`;
      l.corpo.title = `Arrasta para mudar ${ARTIGO[que]}`;
      l.tirar.title = `Tirar ${ARTIGO[que]}`; l.tirar.setAttribute('aria-label', `Tirar ${ARTIGO[que]} de ${p.moeda}`);
    }
    l.corpo.setAttribute('aria-label', `${l.corpo.title} de ${p.moeda}`);
  }

  // Põe cada linha à altura do seu preço e arruma as etiquetas. Só escreve no ecrã o que mudou e não mede o ecrã (os tamanhos vêm da
  // biblioteca), para se poder chamar a meio de outras escritas sem obrigar o browser a arrumar a página.
  posicionar() {
    const { g, serie } = this;
    // As velas são sempre o primeiro painel: a caixa das etiquetas começa no canto do gráfico e acaba onde começa a escala dos preços
    if (!serie || g.paineis[0] !== 'preco' || !this.linhas.size) { if (!this.caixa.hidden) this.caixa.hidden = true; return; }
    const { width, height } = g.chart.paneSize(0), geo = `${width}|${height}`;
    if (geo !== this.geo) {
      this.geo = geo; this.alto = height;
      Object.assign(this.caixa.style, { width: `${width}px`, height: `${height}px` });
      this.caixa.classList.toggle('estreita', width < 400); // no telemóvel, as etiquetas com o nome da corretora encurtam-se (ver o css)
    }
    if (this.caixa.hidden) this.caixa.hidden = false;
    const visiveis = [];
    for (const l of this.linhas.values()) {
      if (l.pendente) continue; // essa está onde se largou, à espera da conta
      if (this.arrasto?.l !== l) { // a que se arrasta está onde o dedo a tem; não se lhe mexe, mas guarda o seu lugar entre as outras
        l.propria = !(g.linhas || []).some((x) => x.preco === l.preco); // se a app não desenha uma linha a este preço, a etiqueta traz a sua
        this.escrever(l);
        const y = serie.priceToCoordinate(l.preco), yy = y === null || y < 0 || y > this.alto ? null : Math.round(y);
        if (yy !== l.y) { l.y = yy; l.el.hidden = yy === null; if (yy !== null) l.el.style.transform = `translateY(${yy}px)`; }
      }
      if (l.y !== null && l.y !== undefined) visiveis.push(l);
    }
    this.arrumar(visiveis);
  }
  // Afasta as etiquetas que ficariam umas em cima das outras, em cima do nome da fonte ou cortadas pela borda das velas: empilham-se
  // pela ordem dos preços, à volta das suas linhas. 'fora' é quanto a etiqueta se desvia da linha, que fica sempre no preço.
  arrumar(ls) {
    const meia = this.caixaAlta / 2;
    ls.sort((a, b) => a.y - b.y || b.preco - a.preco || a.ordem - b.ordem); // no mesmo píxel, manda o preço
    empilhar(ls.map((l) => l.y), this.passo, (this.legenda ? this.legenda + 2 : 1) + meia, this.alto - meia - 1).forEach((y, i) => {
      const l = ls[i], fora = Math.round(y - l.y);
      if (fora !== l.fora && this.arrasto?.l !== l) { l.fora = fora; l.el.style.setProperty('--fora', `${fora}px`); } // a que se arrasta leva o desvio que tinha
    });
  }

  // A roda do rato em cima de uma etiqueta faz zoom no gráfico, como se a etiqueta não estivesse lá: passa-se-lhe uma cópia da roda
  roda(e) {
    const copia = this.arrasto ? null : new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, bubbles: true, cancelable: true });
    if (!copia || !this.g.chart.chartElement().dispatchEvent(copia)) e.preventDefault(); // o gráfico tratou dela (ou está-se a arrastar): a página não desliza
  }

  // ---------- Agarrar a própria linha ----------
  // A linha que está debaixo de um sítio do gráfico, se der para a agarrar. Com o dedo só dão as do bilhete: numa posição aberta, um
  // toque para deslizar o gráfico que calhasse em cima da linha mudava o stop sem querer. A da entrada tem a pega dela.
  linhaEm(x, y) {
    const { g } = this, d = g.desenhos;
    if (!this.serie || this.caixa.hidden || this.arrasto || g.aEscolher || d?.modo || x < 0 || y < 0 || x > g.chart.timeScale().width() || y > this.alto) return null;
    let melhor = null, perto = this.dedo ? 14 : 5;
    for (const l of this.linhas.values()) {
      if (l.que === 'entrada' || l.pendente || l.y === null || l.y === undefined || (this.dedo && !l.r)) continue;
      const longe = Math.abs(l.y - y);
      if (longe <= perto && !(melhor && longe === perto)) { perto = longe; melhor = l; }
    }
    return melhor && !d?.debaixo(x, y)?.ponta ? melhor : null; // as pontas do desenho escolhido passam à frente: são mais pequenas
  }
  ouvir(tela) {
    const onde = (e) => { const r = tela.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let espera = null; // com o dedo: a linha em que se tocou, enquanto não se sabe se é para a arrastar ou para deslizar o gráfico
    tela.addEventListener('pointerdown', (e) => {
      this.dedo = e.pointerType !== 'mouse'; espera = null; // um segundo dedo também desiste: é para fazer zoom
      if (e.button || !e.isPrimary || e.target.closest?.('button')) return;
      const l = this.linhaEm(...onde(e));
      if (!l) return;
      if (this.dedo) espera = { l, dedo: e.pointerId, x: e.clientX, y: e.clientY }; else this.agarrar(e, l, tela);
    }, true);
    tela.addEventListener('pointermove', (e) => {
      const q = espera;
      if (q && q.dedo === e.pointerId) {
        const dx = Math.abs(e.clientX - q.x), dy = Math.abs(e.clientY - q.y);
        if (dx > 8 && dx >= dy) espera = null; // foi para o lado: é para deslizar o gráfico
        else if (dy > 8) { espera = null; if ([...this.linhas.values()].includes(q.l)) this.agarrar(e, q.l, tela, q.y); }
      }
      if (this.arrasto?.alvo === tela) this.mover(e);
    }, true);
    tela.addEventListener('pointerup', (e) => { espera = null; if (this.arrasto?.alvo === tela) this.largar(e); }, true);
    // Ao ficar com o dedo, o gráfico tira-o à tela onde se tocou, e isso também dá um 'lostpointercapture': só conta quando o perde ele
    for (const perdido of ['pointercancel', 'lostpointercapture']) tela.addEventListener(perdido, (e) => { if (perdido === 'lostpointercapture' && e.target !== tela) return; espera = null; if (this.arrasto?.alvo === tela && this.arrasto.dedo === e.pointerId) this.soltar(false); });
    // Com o gráfico travado, ninguém dizia ao browser que o movimento do dedo está a ser usado: ele ficava com ele, para deslizar a página
    tela.addEventListener('touchmove', (e) => { if (this.arrasto?.alvo === tela && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
    // O gráfico não pode começar a deslizar com a linha agarrada
    tela.addEventListener('mousedown', (e) => { if (this.arrasto?.alvo === tela) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  // ---------- Arrastar ----------
  // alvo: quem fica com o rato ou o dedo até se largar (a etiqueta, ou o gráfico quando se agarra a linha). y0: onde se tocou.
  agarrar(e, l, alvo = l.corpo, y0 = e.clientY) {
    if (e.button > 0 || !e.isPrimary || this.arrasto || l.pendente || !this.serie || l.y === null || l.y === undefined) return;
    e.preventDefault();
    try { alvo.setPointerCapture(e.pointerId); } catch { return; } // o dedo já se foi
    const r = this.caixa.getBoundingClientRect();
    this.arrasto = { l, alvo, inicio: l.preco, dedo: e.pointerId, y0, x: e.clientX, y: e.clientY, desvio: y0 - (r.top + l.y), toque: e.pointerType !== 'mouse', mexeu: false, fim: null };
  }
  mover(e) {
    const a = this.arrasto;
    if (!a || e.pointerId !== a.dedo) return;
    if (!a.mexeu) {
      if (Math.abs(e.clientY - a.y0) < (a.toque ? 6 : a.alvo === a.l.corpo ? 3 : 5)) return; // um toque que treme não é arrastar
      a.mexeu = true; this.travar(true);
    }
    a.x = e.clientX; a.y = e.clientY;
    this.seguir();
  }
  // Põe a linha debaixo do dedo e diz na etiqueta o que fica se se largar ali
  seguir() {
    const a = this.arrasto, { l } = a, { p } = l, r = this.caixa.getBoundingClientRect(), rt = this.g.tela.getBoundingClientRect();
    if (!r.width && !r.height) return this.soltar(false); // o gráfico saiu da vista (mudou-se de ecrã com outro dedo): acabou
    const dentro = a.x >= rt.left - FOLGA && a.x <= rt.right + FOLGA && a.y >= r.top - FOLGA && a.y <= r.bottom + FOLGA;
    const y = Math.max(0, Math.min(this.alto, a.y - a.desvio - r.top)), bruto = dentro ? this.serie.coordinateToPrice(y) : null;
    a.fim = null;
    if (!(bruto > 0)) { // fora do gráfico: a linha volta ao sítio, e largar aqui não muda nada
      if (l.r) l.r.por(l.que, a.inicio, l.n);
      l.el.style.transform = `translateY(${l.y}px)`;
      return this.escrever(l, l.que, l.preco, 'a-arrastar fora');
    }
    const px = Number(bruto.toFixed(this.g.casas)), ref = l.r ? p.entrada : contas.marca(p) || p.entrada;
    l.el.style.transform = `translateY(${Math.round(y)}px)`;
    let que = l.que;
    if (que === 'entrada') {
      // Da entrada nasce o que faltar. Faltando os dois, decide o lado do preço atual: para lá dele no sentido do ganho é o alvo, do
      // outro é o stop. Faltando só um, é sempre esse, e do lado errado do preço a etiqueta avisa que ali não dá.
      que = sinal(p.lado) * (px - ref) > 0 ? 'alvo' : 'stop';
      if (p[que] > 0) que = que === 'alvo' ? 'stop' : 'alvo';
    }
    const erro = que === 'ordem' ? '' : validarSaidas(p.lado, ref, { [NOMES[que].toLowerCase()]: px }, l.r ? p.liq : contas.liquidacao(p));
    if (l.r && !erro) l.r.por(que, px, l.n); // o bilhete acompanha
    a.fim = { que, preco: px, erro };
    this.escrever(l, que, px, `a-arrastar${erro ? ' invalida' : ''}`);
  }
  largar(e) {
    const a = this.arrasto;
    if (!a || e.pointerId !== a.dedo) return;
    if (a.mexeu) return this.soltar(this.caixa.getClientRects().length > 0); // se o gráfico já não está à vista, não se guarda nada
    // Foi só um toque: diz para que serve
    this.arrasto = null;
    if (a.alvo !== a.l.corpo) return; // um clique na linha é um clique no gráfico
    if (performance.now() - this.dica < 4000) return;
    this.dica = performance.now();
    aviso(a.l.que === 'entrada' ? `Arrasta esta etiqueta para cima ou para baixo para pôr ${[!(a.l.p.stop > 0) && ARTIGO.stop, !(a.l.p.alvo > 0) && ARTIGO.alvo].filter(Boolean).join(' ou ')}.` : `Arrasta esta etiqueta para mudar ${ARTIGO[a.l.que]}.`);
  }
  // Acaba de arrastar. Com 'fica', guarda-se o que a etiqueta estava a mostrar; sem isso, volta tudo ao sítio.
  soltar(fica) {
    const a = this.arrasto;
    if (!a) return;
    this.arrasto = null; this.travar(false);
    try { a.alvo.releasePointerCapture(a.dedo); } catch { /* já estava solto */ }
    const { l } = a, fim = fica ? a.fim : null;
    if (l.r) { // o bilhete já tem o preço novo; se não ficou, repõe-se o que tinha
      if (!fim || fim.erro) l.r.por(l.que, a.inicio, l.n);
      if (fim?.erro) aviso(fim.erro, 'erro');
      return this.repor(l);
    }
    if (fim && !fim.erro && fim.preco !== (parcial(fim.que) ? l.o.preco : l.p[fim.que])) return this.guardar(l, fim.que, fim.preco);
    if (fim?.erro) aviso(fim.erro, 'erro');
    this.repor(l);
  }
  repor(l) { l.y = undefined; l.escrito = ''; this.posicionar(); }
  // Enquanto se arrasta, o gráfico não desliza nem faz zoom, nem com um segundo dedo
  travar(sim) {
    const c = this.g.chart;
    this.g.escalaPresa = sim ? this.g.escala : null; // a linha que se arrasta não pode empurrar a escala por baixo do dedo
    this.g.tela.classList.toggle('a-mexer-linha', sim && this.arrasto?.alvo === this.g.tela); // o cursor não muda a meio, mesmo fora da linha
    if (sim && !this.antes) {
      const o = c.options();
      this.antes = { handleScroll: structuredClone(o.handleScroll), handleScale: structuredClone(o.handleScale) };
      c.applyOptions({ handleScroll: false, handleScale: false });
    } else if (!sim && this.antes) { c.applyOptions(this.antes); this.antes = null; }
  }

  // ---------- Guardar ----------
  // px a null tira o stop ou o alvo. Enquanto a conta não responde, a etiqueta fica onde se largou,
  // mais apagada.
  async guardar(l, que, px) {
    if (l.r) return l.r.por(que, px, l.n);
    const { p } = l, casas = this.g.casas;
    l.pendente = true;
    if (px) this.escrever(l, que, px, 'pendente'); else l.el.classList.add('pendente');
    try {
      if (parcial(que)) await this.guardarParte(l, que, px);
      else {
        const antes = p[que] ?? null;
        await contas.ajustar(p, { [que]: px });
        aviso(px ? `${NOMES[que]} de ${p.moeda} em ${preco(px, casas)}.` : `${NOMES[que]} de ${p.moeda} tirado.`, px ? 'bom' : '',
          ['Anular', async () => { try { await contas.ajustar(p, { [que]: antes }); } catch (e) { aviso(e.message, 'erro'); } }]);
      }
    } catch (e) { aviso(e.message, 'erro'); }
    l.pendente = false; l.y = undefined; l.escrito = '';
    this.desenhar();
  }
  // Na conta simulada a ordem é a mesma com outro preço, e dá para anular. Na real cancelou-se uma e pôs-se outra: já não há a que voltar.
  async guardarParte(l, que, px) {
    const { p, o } = l, casas = this.g.casas, antes = o.preco, nome = `${NOMES[que]} parcial de ${p.moeda}`;
    if (!px) { await contas.cancelar(o); return aviso(`${nome} tirado.`); }
    await contas.mudarSaida(p, o, px);
    aviso(`${nome} em ${preco(px, casas)}.`, 'bom', contas.real() ? null
      : ['Anular', async () => { try { await contas.mudarSaida(p, o, antes); } catch (e) { aviso(e.message, 'erro'); } }]);
  }
}
