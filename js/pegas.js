// Pegas do stop e do alvo no gráfico. Em cada posição aberta da moeda que se está a ver, a linha do stop e a do alvo têm uma etiqueta
// pequena junto à margem esquerda: arrasta-se a etiqueta e a linha vai atrás, como na MEXC. Enquanto faltar o stop ou o alvo, a linha
// da entrada tem uma pega de onde se puxa para criar o que falta. Faltando os dois, do lado do preço em que a posição perde nasce o
// stop e do outro nasce o alvo. As ordens a limite que fecham a posição têm a mesma etiqueta: arrastar muda-lhes o preço, o × cancela-as.
//
// As etiquetas são elementos HTML postos por cima do gráfico, e não desenhos dentro dele. Um botão a sério fica com o dedo só para
// si (o gráfico não desliza nem faz zoom), tem a zona de toque que se quiser e não se mistura com os toques dos desenhos, que ignoram
// o que começa num botão. O sítio de cada etiqueta acerta-se quando o gráfico se repinta, por um gancho preso à série das velas: este
// módulo nunca pede repinturas.
//
// A etiqueta fica em cima da linha que a app desenha a esse preço e, enquanto se arrasta, a linha antiga fica no sítio até se largar.
// Se a app não desenhar linha nenhuma a esse preço, a etiqueta traz a sua.
//
// Com preços muito juntos (um stop na entrada, um gráfico de velas de um dia), as etiquetas ficariam umas em cima das outras e só se
// agarrava a de cima. Por isso afastam-se na vertical, como as etiquetas da escala dos preços: a linha fica no preço, a etiqueta ao lado.
import { el, preco, pct, dolarSinal, aviso } from './util.js';
import { nomeCorretora, CORRETORAS } from './corretoras.js';
import { local } from './loja.js';
import * as contas from './contas.js';
import { ganhoBruto, resultado, validarSaidas, validarFecho } from './conta.js';
import { empilhar } from './calculos.js';

const NOMES = { stop: 'Stop', alvo: 'Alvo', fecho: 'Fecho' }, ARTIGO = { stop: 'o stop', alvo: 'o alvo', fecho: 'o preço desta ordem de fecho' };
const PEGA = '<svg viewBox="0 0 8 12" aria-hidden="true"><circle cx="2" cy="2" r="1.1"/><circle cx="6" cy="2" r="1.1"/><circle cx="2" cy="6" r="1.1"/><circle cx="6" cy="6" r="1.1"/><circle cx="2" cy="10" r="1.1"/><circle cx="6" cy="10" r="1.1"/></svg>';
const CRUZ = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
const FOLGA = 28; // quantos píxeis para lá das velas ainda conta como estar no gráfico
// Altura da etiqueta e distância entre duas empilhadas, com o rato e com o dedo (as mesmas alturas do css; com o dedo, a distância
// deixa a cada uma a sua zona de toque de 36 px)
const MEDIDAS = { rato: { caixaAlta: 24, passo: 27 }, dedo: { caixaAlta: 28, passo: 36 } };
const sinal = (lado) => (lado === 'long' ? 1 : -1);
// O que a posição dá se sair a esse preço, com as comissões descontadas quando se conhecem: a mesma conta do cartão da posição
const estimado = (p, px) => (p.realizado === undefined ? ganhoBruto(p, px) : resultado(p, px).liquido);
// O que dá a parte que uma ordem de fecho fecha, com a comissão dessa saída (é uma ordem que fica no livro: paga a comissão maker)
const parte = (p, o) => Math.min(1, o.qtd / p.qtd);
const estimadoFecho = (p, o, px) => { const q = Math.min(o.qtd, p.qtd); return sinal(p.lado) * (px - p.entrada) * q - px * q * (CORRETORAS[p.corretora]?.taxas?.maker ?? 0); };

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
    this.gancho = { paneViews: () => vistas };
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.arrasto) { e.stopPropagation(); this.soltar(false); } }, true);
  }

  // Chama-se quando mudam as posições, a moeda ou o que o gráfico mostra. Com 'mostrar' a falso não há etiquetas: é assim na aba
  // Indicadores, que só tem os indicadores e as velas, sem nada das posições.
  desenhar(mostrar = true) {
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
      // As ordens a limite que fecham esta posição: arrasta-se a etiqueta para lhes mudar o preço, e o × cancela-as
      for (const o of contas.fechos(p)) {
        const k = `${id}|fecho|${o.id}`, l = this.linhas.get(k) || this.criar('fecho');
        Object.assign(l, { p, o, preco: o.preco, varias: ps.length > 1, ordem: 1 });
        ficam.set(k, l);
      }
    }
    for (const [k, l] of this.linhas) if (!ficam.has(k)) { if (this.arrasto?.l === l) this.soltar(false); l.el.remove(); }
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
    const { p } = l, casas = this.g.casas;
    const marca = `${que}|${px}|${estado}|${l.propria}|${l.varias}|${casas}|${p.corretora}|${p.lado}|${p.qtd}|${p.entrada}|${p.stop}|${p.alvo}|${p.realizado}|${p.comissoes}|${l.o?.qtd}`;
    if (marca === l.escrito) return;
    l.escrito = marca;
    const onde = l.varias ? ` ${nomeCorretora(p.corretora)}` : '';
    l.el.className = `pega em-${que}${estado ? ` ${estado}` : ''}${l.propria ? ' com-linha' : ''}${l.varias ? ' varias' : ''}`; // 'em-': há outras classes 'entrada' na app
    if (que === 'entrada') {
      const falta = [!(p.stop > 0) && 'stop', !(p.alvo > 0) && 'alvo'].filter(Boolean);
      l.nome.textContent = falta.map((q) => NOMES[q]).join(' / ') + onde; l.px.textContent = ''; l.ganho.textContent = '';
      l.corpo.title = `Arrasta para pôr ${falta.map((q) => ARTIGO[q]).join(' ou ')}`;
    } else if (que === 'fecho') {
      const g = estimadoFecho(p, l.o, px);
      l.nome.textContent = `Fecho ${pct(parte(p, l.o), 0)}${onde}`; l.px.textContent = preco(px, casas);
      l.ganho.textContent = dolarSinal(g); l.ganho.className = `pega-ganho ${g >= 0 ? 'long' : 'short'}`;
      l.corpo.title = 'Arrasta para mudar o preço desta ordem de fecho';
      l.tirar.title = 'Cancelar esta ordem de fecho'; l.tirar.setAttribute('aria-label', `Cancelar a ordem de fecho de ${p.moeda} a ${preco(l.o.preco, casas)}`);
    } else {
      const g = estimado(p, px);
      l.nome.textContent = NOMES[que] + onde; l.px.textContent = preco(px, casas);
      l.ganho.textContent = dolarSinal(g); l.ganho.className = `pega-ganho ${g >= 0 ? 'long' : 'short'}`;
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

  // ---------- Arrastar ----------
  agarrar(e, l) {
    if (e.button || !e.isPrimary || this.arrasto || l.pendente || !this.serie || l.y === null || l.y === undefined) return;
    e.preventDefault();
    try { l.corpo.setPointerCapture(e.pointerId); } catch { return; } // o dedo já se foi
    const r = this.caixa.getBoundingClientRect();
    this.arrasto = { l, dedo: e.pointerId, y0: e.clientY, x: e.clientX, y: e.clientY, desvio: e.clientY - (r.top + l.y), toque: e.pointerType !== 'mouse', mexeu: false, fim: null };
  }
  mover(e) {
    const a = this.arrasto;
    if (!a || e.pointerId !== a.dedo) return;
    if (!a.mexeu) {
      if (Math.abs(e.clientY - a.y0) < (a.toque ? 6 : 3)) return; // um toque que treme não é arrastar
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
      l.el.style.transform = `translateY(${l.y}px)`;
      return this.escrever(l, l.que, l.preco, 'a-arrastar fora');
    }
    const px = Number(bruto.toFixed(this.g.casas)), ref = contas.marca(p) || p.entrada;
    l.el.style.transform = `translateY(${Math.round(y)}px)`;
    let que = l.que;
    if (que === 'entrada') {
      // Da entrada nasce o que faltar. Faltando os dois, decide o lado do preço atual: para lá dele no sentido do ganho é o alvo, do
      // outro é o stop. Faltando só um, é sempre esse, e do lado errado do preço a etiqueta avisa que ali não dá.
      que = sinal(p.lado) * (px - ref) > 0 ? 'alvo' : 'stop';
      if (p[que] > 0) que = que === 'alvo' ? 'stop' : 'alvo';
    }
    const erro = que === 'fecho' ? validarFecho(p.lado, ref, px) : validarSaidas(p.lado, ref, { [que]: px }, contas.liquidacao(p));
    a.fim = { que, preco: px, erro };
    this.escrever(l, que, px, `a-arrastar${erro ? ' invalida' : ''}`);
  }
  largar(e) {
    const a = this.arrasto;
    if (!a || e.pointerId !== a.dedo) return;
    if (a.mexeu) return this.soltar(this.caixa.getClientRects().length > 0); // se o gráfico já não está à vista, não se guarda nada
    // Foi só um toque: diz para que serve
    this.arrasto = null;
    if (performance.now() - this.dica < 4000) return;
    this.dica = performance.now();
    aviso(a.l.que === 'entrada' ? `Arrasta esta etiqueta para cima ou para baixo para pôr ${[!(a.l.p.stop > 0) && ARTIGO.stop, !(a.l.p.alvo > 0) && ARTIGO.alvo].filter(Boolean).join(' ou ')}.` : `Arrasta esta etiqueta para mudar ${ARTIGO[a.l.que]}.${a.l.que === 'fecho' ? ' O × cancela-a.' : ''}`);
  }
  // Acaba de arrastar. Com 'fica', guarda-se o que a etiqueta estava a mostrar; sem isso, volta tudo ao sítio.
  soltar(fica) {
    const a = this.arrasto;
    if (!a) return;
    this.arrasto = null; this.travar(false);
    try { a.l.corpo.releasePointerCapture(a.dedo); } catch { /* já estava solto */ }
    const { l } = a, fim = fica ? a.fim : null;
    if (fim && !fim.erro && fim.preco !== (fim.que === 'fecho' ? l.o.preco : l.p[fim.que])) return this.guardar(l, fim.que, fim.preco);
    if (fim?.erro) aviso(fim.erro, 'erro');
    this.repor(l);
  }
  repor(l) { l.y = undefined; l.escrito = ''; this.posicionar(); }
  // Enquanto se arrasta, o gráfico não desliza nem faz zoom, nem com um segundo dedo
  travar(sim) {
    const c = this.g.chart;
    if (sim && !this.antes) {
      const o = c.options();
      this.antes = { handleScroll: structuredClone(o.handleScroll), handleScale: structuredClone(o.handleScale) };
      c.applyOptions({ handleScroll: false, handleScale: false });
    } else if (!sim && this.antes) { c.applyOptions(this.antes); this.antes = null; }
  }

  // ---------- Guardar ----------
  // px a null tira o stop ou o alvo, ou cancela a ordem de fecho. Enquanto a conta não responde, a etiqueta fica onde se largou,
  // mais apagada.
  async guardar(l, que, px) {
    const { p } = l, casas = this.g.casas;
    l.pendente = true;
    if (px) this.escrever(l, que, px, 'pendente'); else l.el.classList.add('pendente');
    try {
      if (que === 'fecho') await this.guardarFecho(l, px);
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
  async guardarFecho(l, px) {
    const { p, o } = l, casas = this.g.casas, antes = o.preco;
    if (!px) { await contas.cancelar(o); return aviso(`Ordem de fecho de ${p.moeda} cancelada.`); }
    await contas.mudarFecho(p, o, px);
    aviso(`Ordem de fecho de ${p.moeda} a ${preco(px, casas)}.`, 'bom', contas.real() ? null
      : ['Anular', async () => { try { await contas.mudarFecho(p, o, antes); } catch (e) { aviso(e.message, 'erro'); } }]);
  }
}
