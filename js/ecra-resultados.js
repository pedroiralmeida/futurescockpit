// Aba Resultados: a evolução do PnL e os trades já fechados. Ao escolher um trade, vê-se o gráfico desse momento com a entrada
// e a saída marcadas.
import { createChart, BaselineSeries, HistogramSeries, LineStyle, CrosshairMode } from './vendor/lightweight-charts.mjs';
import { el, por, num, preco, dolar, dolarSinal, pct, pctSinal, duracao, diaHora } from './util.js';
import { nomeCorretora } from './corretoras.js';
import { mudou } from './loja.js';
import { agora } from './hora.js';
import * as contas from './contas.js';
import { trade, filtrar, resumo, porTrade, porDia, diasComTrades } from './analise.js';
import { Grafico, LETRA } from './grafico.js';
import { nomesDasAbas } from './ecra-posicoes.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const MOTIVOS = { stop: 'saiu no stop', alvo: 'chegou ao alvo', liquidada: 'foi liquidado', 'fechada por ti': 'fechado por ti', 'ordem limite': 'fechado por ordem limite', 'alvo parcial': 'fechado em alvos parciais', 'stop parcial': 'saiu no stop parcial' };
const SO_DIA = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' }), DIA_LONGO = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const HORA = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' }), DIA_LOCAL = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short' });
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1), cor = (x) => (x >= 0 ? 'long' : 'short');

export function ecraResultados(raiz, { prefs, mudou: mudouAberto, verPosicoes }) {
  const f = { dias: 0, moeda: '', por: '' }; // por: 'dia' ou 'trade'; vazio = a app escolhe
  let todos = [], ts = [], pontos = [], escolhido = null, chart, linha, barras, cursor = null, feito = '';

  // ---------- Peças ----------
  const segmento = (nome, opcoes, campo) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome });
    for (const [v, t] of opcoes) s.append(el('button', { role: 'radio', onclick: () => { f[campo] = v; desenhar(); } }, t));
    s.marcar = (atual) => { [...s.children].forEach((b, i) => b.setAttribute('aria-checked', String(opcoes[i][0] === atual))); };
    return s;
  };
  const sDias = segmento('Período', [[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [0, 'Tudo']], 'dias');
  const sPor = segmento('Um ponto por', [['dia', 'Por dia'], ['trade', 'Por trade']], 'por');
  const moeda = el('select', { 'aria-label': 'Moeda', onchange: () => { f.moeda = moeda.value; desenhar(); } });
  const nums = el('dl.r-nums'), leitura = el('div.r-leitura'), tela = el('div.r-tela');
  const linhas = el('div.r-linhas'), fimDaLista = el('div.r-fim', { 'aria-hidden': 'true' }), lista = el('div.r-lista', {}, linhas, fimDaLista), vazio = el('p.vazio');
  const tTitulo = el('div.t-titulo'), tDados = el('p.s'), tTela = el('div.t-tela'), tDica = el('p.vazio', {}, 'Escolhe um trade na lista, ou uma barra no gráfico, para veres o que o preço fez nessa altura.');
  const antes = el('button.mini', { 'aria-label': 'Trade anterior', title: 'Trade anterior', onclick: () => saltar(-1) }, '‹'), depois = el('button.mini', { 'aria-label': 'Trade seguinte', title: 'Trade seguinte', onclick: () => saltar(1) }, '›');
  const painelTrade = el('div.r-trade', {}, el('div.t-cab', {}, tTitulo, el('div.t-botoes', {}, antes, depois, el('button.simples.so-movel', { onclick: () => fecharTrade() }, 'Fechar'))), tDados, tTela, tDica);
  const cheio = el('div.r-cheio', {}, nums, el('div.r-pnl', {}, el('div.r-cab', {}, sPor, leitura), tela), painelTrade, lista);
  // No telemóvel está dentro das Posições: em cima, as mesmas três abas
  const abas = el('div.abas', { role: 'radiogroup', 'aria-label': 'O que mostrar' }, ...['abertas', 'ordens', 'resultados'].map((a) => el('button', { role: 'radio', 'aria-checked': String(a === 'resultados'), dataset: { a }, onclick: () => { if (a !== 'resultados') verPosicoes(a); } })));
  raiz.append(el('div.p-topo.so-movel', {}, abas), el('div.r-filtros', {}, sDias, el('div.entrada.r-moeda', {}, moeda)), vazio, cheio);

  // ---------- Gráfico do PnL: em cima o acumulado, em baixo o resultado de cada dia ou de cada trade ----------
  function criar() {
    chart = createChart(tela, {
      autoSize: true,
      layout: { background: { color: css('--painel') }, textColor: css('--texto-2'), fontFamily: LETRA, fontSize: 11, attributionLogo: false, panes: { separatorColor: css('--linha'), enableResize: false } },
      grid: { vertLines: { visible: false }, horzLines: { color: css('--grelha') } },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') }, horzLine: { visible: false, labelVisible: false } },
      rightPriceScale: { borderColor: css('--linha'), minimumWidth: 66 },
      timeScale: { borderColor: css('--linha'), timeVisible: true, secondsVisible: false, maxBarSpacing: 56, minBarSpacing: 0.5, lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: (t, tipo) => (porQue() === 'dia' ? SO_DIA.format(t * 1000) : tipo >= 3 ? HORA.format(t * 1000) : DIA_LOCAL.format(t * 1000)) },
      localization: { timeFormatter: (t) => (porQue() === 'dia' ? SO_DIA.format(t * 1000) : diaHora(t * 1000)) },
      handleScroll: { vertTouchDrag: false }, // arrastar para cima e para baixo continua a mover a página
    });
    const formato = { type: 'custom', minMove: 0.01, formatter: (x) => dolarSinal(x, Math.abs(x) >= 1000 ? 0 : 2) };
    linha = chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: 0 }, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 4, priceFormat: formato, // o total já está escrito em cima
      topLineColor: css('--long'), topFillColor1: css('--long') + '33', topFillColor2: css('--long') + '05', bottomLineColor: css('--short'), bottomFillColor1: css('--short') + '05', bottomFillColor2: css('--short') + '33' }, 0);
    linha.createPriceLine({ price: 0, color: css('--texto-3'), lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false });
    barras = chart.addSeries(HistogramSeries, { base: 0, priceLineVisible: false, lastValueVisible: false, priceFormat: formato }, 1);
    const [a, b] = chart.panes(); a.setStretchFactor(0.66); b.setStretchFactor(0.34);
    chart.subscribeCrosshairMove((p) => { cursor = p.point && p.time ? pontos.find((x) => x.t === p.time) : null; ler(); });
    chart.subscribeClick((p) => { const x = p.time && pontos.find((y) => y.t === p.time); if (x?.trades.length) escolher(x.trades.at(-1)); });
  }
  let modo = 'trade'; // um ponto por dia ou por trade: decide-se ao desenhar, porque o gráfico pergunta-o muitas vezes
  const porQue = () => modo;

  // Lê o ponto debaixo do cursor ou, sem cursor, o total
  function ler() {
    const x = cursor || pontos.at(-1);
    if (!x) return leitura.replaceChildren();
    const quando = !cursor ? 'PnL no período' : porQue() === 'dia' ? maiuscula(DIA_LONGO.format(x.t * 1000)) : x.trades.length ? `${x.trades[0].moeda} ${x.trades[0].lado === 'long' ? 'Long' : 'Short'}, ${diaHora(x.trades[0].fechada)}` : 'Início';
    leitura.replaceChildren(el('span', {}, quando), el(`b.${cor(x.total)}`, {}, dolarSinal(x.total)),
      ...(cursor && x.trades.length ? [el('span', {}, porQue() === 'dia' ? `${x.trades.length === 1 ? '1 trade' : `${x.trades.length} trades`} neste dia: ` : 'neste trade: ', el(`strong.${cor(x.pnl)}`, {}, dolarSinal(x.pnl)))] : []));
  }

  // ---------- Desenhar ----------
  const feitos = new WeakMap(); // cada trade fechado só se analisa uma vez
  let contasFeitas = null;
  function desenhar() {
    if (getComputedStyle(raiz).display === 'none') return;
    const nomes = nomesDasAbas();
    for (const b of abas.children) por(b, nomes[b.dataset.a]);
    todos = contas.historico().map((p) => feitos.get(p) || feitos.set(p, trade(p)).get(p));
    const ms = [...new Set(todos.map((t) => t.moeda))].sort();
    if (f.moeda && !ms.includes(f.moeda)) f.moeda = '';
    if (moeda.dataset.ms !== ms.join()) { moeda.dataset.ms = ms.join(); moeda.replaceChildren(el('option', { value: '' }, 'Todas as moedas'), ...ms.map((m) => el('option', { value: m }, m))); }
    moeda.value = f.moeda;
    ts = filtrar(todos, { ...f, agora: agora() }); modo = f.por || (diasComTrades(ts) >= 5 ? 'dia' : 'trade'); contasFeitas = ts.length ? resumo(ts) : null;
    sDias.marcar(f.dias); sPor.marcar(porQue());
    raiz.querySelector('.r-filtros').hidden = !todos.length;
    cheio.hidden = !ts.length; vazio.hidden = !!ts.length;
    vazio.textContent = contas.real() ? 'Os trades da conta real ainda não aparecem aqui: por agora, vê-os no site de cada corretora. Muda para a conta simulada em Conta para veres os simulados.'
      : todos.length ? 'Não fechaste nenhum trade com estes filtros.' : 'Ainda não fechaste nenhum trade. Quando fechares o primeiro, a evolução do teu PnL aparece aqui.';
    numeros();
    if (!ts.length) return;
    if (!chart) criar();
    pontos = porQue() === 'dia' ? porDia(ts, agora()) : porTrade(ts);
    const marca = JSON.stringify([porQue(), f, pontos.map((p) => [p.t, p.pnl])]);
    if (marca !== feito) {
      feito = marca; cursor = null;
      linha.setData(pontos.map((p) => ({ time: p.t, value: p.total })));
      const folga = 0.5 + pontos.length * 0.045; // para as datas das pontas não ficarem cortadas
      chart.timeScale().setVisibleLogicalRange({ from: -folga, to: pontos.length - 1 + folga });
    }
    pintarBarras(); ler(); listar();
    if (escolhido && !ts.some((t) => t.id === escolhido.id)) escolher(null);
  }
  function pintarBarras() {
    const verde = css('--long'), vermelho = css('--short');
    // Com um trade escolhido, as outras barras ficam mais apagadas
    barras.setData(pontos.map((p) => (p.pnl === null ? { time: p.t } : { time: p.t, value: p.pnl, color: (p.pnl >= 0 ? verde : vermelho) + (escolhido && !p.trades.some((t) => t.id === escolhido.id) ? '66' : '') })));
  }
  // Muda só o texto de cada número: o "em aberto" anda com o preço, várias vezes por segundo
  const NUMS = [['Trades'], ['Com ganho'], ['Ganho médio'], ['Perda média'], ['Ganhos ÷ perdas', 'Tudo o que ganhaste a dividir por tudo o que perdeste. Acima de 1, estás a ganhar.'],
    ['Maior queda', 'Quanto o PnL chegou a cair desde o ponto mais alto.'], ['Comissões'], ['Em aberto', 'Ganho ou perda das posições ainda abertas. Não entra no gráfico.']].map(([nome, title]) => {
    const dd = el('dd'); nums.append(el('div', { title }, el('dt', {}, nome), dd)); return dd;
  });
  function numeros() {
    if (!ts.length) return;
    const r = contasFeitas, ps = contas.posicoes(), aberto = ps.map(contas.ganho).filter(Boolean).reduce((s, g) => s + g.liquido, 0);
    [[String(r.n)], [pct(r.ganhos / r.n, 0)], [r.ganhoMedio === null ? '–' : dolarSinal(r.ganhoMedio), 'long'], [r.perdaMedia === null ? '–' : dolarSinal(r.perdaMedia), 'short'], [r.relacao === null ? '–' : num(r.relacao, 2)],
      [r.queda ? dolar(r.queda) : '–'], [dolar(r.comissoes)], ps.length ? [dolarSinal(aberto), cor(aberto)] : ['–']].forEach(([texto, classe = ''], i) => {
      if (NUMS[i].textContent !== texto) NUMS[i].textContent = texto;
      if (NUMS[i].className !== classe) NUMS[i].className = classe;
    });
  }
  // A lista dos trades faz-se aos poucos: primeiro o que se vê, e o resto quando se lá chega. Com milhares de trades, fazê-la toda prendia o ecrã.
  const LOTE = 40;
  let aListar = [], listada = '';
  function listar() {
    const marca = ts.map((t) => t.id + t.pnl).join();
    if (marca === listada) return;
    listada = marca; aListar = [...ts].reverse();
    const n = Math.max(LOTE, linhas.children.length); // as que já lá estavam, para quem ia a meio da lista não perder o sítio
    linhas.replaceChildren(); juntarLinhas(n);
  }
  function juntarLinhas(ate = linhas.children.length + LOTE) {
    linhas.append(...aListar.slice(linhas.children.length, ate).map((t) => el('button.fechada', { 'aria-current': escolhido?.id === t.id ? 'true' : undefined, dataset: { id: t.id }, onclick: () => escolher(t) },
      el('span', {}, el('b', {}, t.moeda), ' ', el(`span.${t.lado}`, {}, t.lado === 'long' ? 'Long' : 'Short'), ` ${preco(t.entrada)} a ${preco(t.saida)}`), el(`b.${cor(t.pnl)}`, {}, dolarSinal(t.pnl)),
      el('span.s', {}, `${maiuscula(MOTIVOS[t.motivo] || t.motivo)}, ${duracao(t.fechada - t.aberta)}`), el('span.s', {}, diaHora(t.fechada)))));
    fimDaLista.hidden = linhas.children.length >= aListar.length;
  }
  const olheiro = new IntersectionObserver((es) => {
    if (!es.at(-1).isIntersecting) return;
    juntarLinhas(); olheiro.unobserve(fimDaLista); olheiro.observe(fimDaLista); // se o fim ainda se vir, avisa outra vez
  }, { rootMargin: '900px', scrollMargin: '900px' });
  olheiro.observe(fimDaLista);

  // ---------- Um trade ----------
  let grafico;
  function escolher(t) {
    escolhido = t;
    if (t) juntarLinhas(Math.max(linhas.children.length, aListar.findIndex((x) => x.id === t.id) + 1)); // a dele pode ainda não estar feita
    for (const b of linhas.children) { if (b.dataset.id === t?.id) { b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); }
    if (chart) pintarBarras();
    painelTrade.classList.toggle('com-trade', !!t);
    document.body.classList.toggle('trade-aberto', !!t); mudouAberto();
    if (!t) return;
    const i = ts.findIndex((x) => x.id === t.id);
    antes.disabled = i <= 0; depois.disabled = i >= ts.length - 1;
    tTitulo.replaceChildren(el('b', {}, t.moeda), ' ', el(`span.${t.lado}`, {}, `${t.lado === 'long' ? 'Long' : 'Short'} ${num(t.alav, t.alav % 1 > 0.05 ? 1 : 0)}x`), ' ', el(`b.${cor(t.pnl)}`, {}, dolarSinal(t.pnl)), el('span.s', {}, ` ${pctSinal(t.daMargem, 1)} da margem`));
    tDados.textContent = `${dolar(t.valor)} na ${nomeCorretora(t.corretora)}. Entrada a ${preco(t.entrada)}, em ${diaHora(t.aberta)}. ${maiuscula(MOTIVOS[t.motivo] || t.motivo)} a ${preco(t.saida)}, ${duracao(t.fechada - t.aberta)} depois${t.estimado ? ', com a app fechada' : ''}. Comissões: ${dolar(t.comissoes)}.${Math.abs(t.funding) >= 0.005 ? ` Funding: ${t.fundingEstimado ? '≈\u202f' : ''}${dolarSinal(t.funding)}.` : ''}`;
    // Por baixo das velas, o RSI, o open interest e as liquidações dessa altura, se houver altura para eles
    if (!grafico) grafico = new Grafico(tTela, { prefs, vista: () => { const h = tTela.clientHeight, cabe = h > 340; return { preco: true, rsi: cabe, oi: cabe, liq: cabe, peso: h < 520 ? 0.4 : 0.46, maximiza: true }; },
      aoMaximizar: () => { grafico.montar(); mudouAberto(); },
      aoEstado: (e) => { tTela.classList.toggle('parado', e === 'erro' || e === 'sem grafico'); } });
    grafico.maximo = null; grafico.abrirTrade(t);
  }
  const fecharTrade = () => escolher(null);
  const saltar = (d) => { const i = ts.findIndex((x) => x.id === escolhido?.id); if (ts[i + d]) escolher(ts[i + d]); };

  mudou.ouvir(desenhar);
  // Um dos indicadores do trade a ocupar o gráfico todo: o botão de voltar desfaz isso primeiro
  return { mostrar: desenhar, numeros, fecharTrade, maximo: () => !!escolhido && !!grafico?.maximo, desmaximizar: () => grafico?.maximizar() };
}
