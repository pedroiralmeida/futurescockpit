// Junta tudo: navegação, topo, gráfico, bilhete de ordem, posições e conta.
import { $, $$, el, preco, pctSinal, pct, dolar, curto, aviso, lerNumero, limitar } from './util.js';
import { TEMPOS, atualizarLista, garantirMoeda, moedas, mudouLista, fonteDe, velas, tempo } from './mercado.js';
import { carregarMercados, seguirMarcas, nomeCorretora } from './corretoras.js';
import { ler, estado, local, gravarLocal, mudou, mudarPrefs } from './loja.js';
import * as sim from './conta.js';
import * as contas from './contas.js';
import * as srv from './servidor.js';
import { iniciarSync } from './sincronizar.js';
import { Grafico } from './grafico.js';
import { Desenhos } from './desenhos.js';
import { ecraDesenhos } from './ecra-desenhos.js';
import { seguirFunding, contagem } from './funding.js';
import { criarCaixa } from './caixa.js';
import { ecraMoedas } from './ecra-moedas.js';
import { ecraOrdem } from './ecra-ordem.js';
import { ecraPosicoes } from './ecra-posicoes.js';
import { ecraResultados } from './ecra-resultados.js';
import { ecraConta } from './ecra-conta.js';
import { barraInstalar } from './instalar.js';

const VERSAO = '1.4.0';
const corpo = document.body, largo = matchMedia('(min-width: 1080px)');
ler();
const caixa = criarCaixa({ mudou: () => guardarVolta() });

// ---------- Navegação ----------
// Ecrãs do telemóvel: gráfico, indicadores, hot coins, posições, resultados e conta. No computador há quatro abas (negociar,
// indicadores, hot coins e resultados): as posições estão à vista em "negociar" e a conta abre-se de lado.
const ABAS = ['grafico', 'indicadores', 'quentes', 'resultados'], troca = $('#troca');
const ecra = () => corpo.dataset.ecra;
// Abre na aba em que ficou, ou na que se escolheu ao carregar sem largar no ícone da app (?ir=posicoes)
const pedida = new URLSearchParams(location.search).get('ir');
if (pedida) history.replaceState(history.state, '', location.pathname);
corpo.dataset.ecra = [...ABAS, 'posicoes'].includes(pedida) ? pedida : ABAS.includes(local.ecra) ? local.ecra : 'grafico';

function ir(novo) {
  const antes = ecra();
  if (largo.matches) corpo.classList.toggle('conta-aberta', novo === 'conta');
  if (!largo.matches || ABAS.includes(novo)) corpo.dataset.ecra = novo;
  if (novo === 'conta') ecras.conta.desenhar();
  if (ABAS.includes(novo) && local.ecra !== novo) { local.ecra = novo; gravarLocal(); }
  if (ecra() !== antes) mudouEcra(antes);
  guardarVolta();
}
function mudouEcra(antes) {
  const e = ecra();
  for (const b of $$('#barra button, #abas button')) { if (b.dataset.ir === e) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  corpo.classList.toggle('so-indicadores', e === 'indicadores'); corpo.classList.toggle('sem-velas', !vista().preco);
  $('#t-titulo').textContent = { posicoes: 'Posições', resultados: 'Resultados', conta: 'Conta', quentes: 'Hot coins' }[e] || '';
  // O gráfico é o mesmo nas duas abas: muda o que mostra
  if ((antes === 'indicadores') !== (e === 'indicadores')) montarGrafico();
  if (antes !== e) desenhos.largar();
  vigiarFunding();
  if (e === 'resultados') ecras.resultados.mostrar();
  verQuentes();
  if (e === 'posicoes') ecras.posicoes.desenhar();
  if (e === 'grafico' && antes !== e && largo.matches) ecras.moedas.desenhar(); // estava escondida
  ordem.mostrar(ordemVisivel());
}
const ordemVisivel = () => (largo.matches ? ecra() === 'grafico' && !inteiro() : corpo.classList.contains('ordem-aberta'));

function abrirOrdem(lado) {
  if (lado) ordem.lado(lado);
  if (largo.matches) return;
  $('#ordem').scrollTop = 0; corpo.classList.add('ordem-aberta'); ordem.mostrar(true); guardarVolta();
}
function esconderOrdem() {
  if (largo.matches || !corpo.classList.contains('ordem-aberta')) return;
  corpo.classList.remove('ordem-aberta'); ordem.mostrar(false); guardarVolta();
}

// Aba Hot coins. O código dela só se carrega quando se abre pela primeira vez, para o arranque não ficar mais pesado.
let quentes = null;
async function verQuentes() {
  const quer = ecra() === 'quentes';
  if (!quentes && !quer) return;
  try {
    quentes ||= import('./ecra-quentes.js').then((m) => m.ecraQuentes($('#quentes'), { escolher: (moeda) => { ir('grafico'); if (moeda !== local.moeda) mudarMoeda(moeda); } }));
    (await quentes).mostrar(ecra() === 'quentes' && !document.hidden);
  } catch (e) { console.warn(e); quentes = null; if (quer) aviso('Não consegui abrir as Hot coins. Tenta outra vez.', 'erro'); }
}

// Trocar de moeda sem sair da aba onde se está: a lista abre-se por cima
function trocarMoeda() {
  if (largo.matches && ecra() === 'grafico' && !inteiro()) return ecras.moedas.focar(); // já está à vista, à esquerda
  troca.showModal(); ecras.troca.limpar(); ecras.troca.desenhar(); guardarVolta();
  if (largo.matches) ecras.troca.focar();
}
$('button', troca).onclick = () => troca.close();
troca.addEventListener('pointerdown', (e) => { if (e.target === troca) troca.close(); });
troca.addEventListener('close', () => guardarVolta());

// Gráfico em ecrã inteiro. Onde o browser não o permite (iPhone), a app esconde pelo menos o que é dela.
const inteiro = () => corpo.classList.contains('inteiro');
function ecraInteiro(sim) {
  if (sim === inteiro()) return;
  corpo.classList.toggle('inteiro', sim);
  if (sim) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => { /* fica só o da app */ });
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const b = $('#g-cheio'), nome = sim ? 'Sair do ecrã inteiro' : 'Ecrã inteiro';
  b.title = nome; b.setAttribute('aria-label', nome); b.setAttribute('aria-pressed', String(sim));
  ordem.mostrar(ordemVisivel()); guardarVolta();
}
$('#g-cheio').onclick = () => ecraInteiro(!inteiro());
$('#g-moeda').onclick = () => trocarMoeda();
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) ecraInteiro(false); });

// O botão de voltar do telemóvel fecha o que estiver aberto, ou volta ao gráfico, em vez de sair da app. Para isso há sempre
// uma entrada a mais no histórico enquanto houver alguma coisa para fechar.
const haParaFechar = () => troca.open || $('#caixa').open || inteiro() || !!desenhos.modo || corpo.classList.contains('ordem-aberta') || (!largo.matches && (corpo.classList.contains('trade-aberto') || ecra() !== 'grafico'));
let recuos = 0;
function guardarVolta() {
  const ha = haParaFechar();
  if (ha && (!history.state?.dentro || recuos)) history.pushState({ dentro: true }, '');
  else if (!ha && history.state?.dentro && !recuos) { recuos++; history.back(); }
}
addEventListener('popstate', () => {
  if (recuos) { recuos--; return; }
  if (troca.open) troca.close(); else if ($('#caixa').open) caixa.fechar(); else if (desenhos.modo) desenhos.largar(); else if (inteiro()) ecraInteiro(false); else if (corpo.classList.contains('ordem-aberta')) esconderOrdem();
  else if (corpo.classList.contains('trade-aberto') && !largo.matches) ecras.resultados.fecharTrade(); else ir('grafico');
  guardarVolta();
});
for (const b of $$('#barra button, #abas button')) b.onclick = () => ir(b.dataset.ir);
$('#abrir-conta').onclick = () => { if (corpo.classList.contains('conta-aberta')) corpo.classList.remove('conta-aberta'); else ir('conta'); };
for (const b of $$('.modo')) b.onclick = () => ir('conta');
$('#escolher-moeda').onclick = trocarMoeda;
document.addEventListener('pointerdown', (e) => { if (e.target === corpo && corpo.classList.contains('ordem-aberta')) esconderOrdem(); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#caixa').open && !troca.open) { if (inteiro() && !document.fullscreenElement && !desenhos.modo) ecraInteiro(false); corpo.classList.remove('conta-aberta'); }
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !troca.open && ecra() !== 'resultados') { e.preventDefault(); trocarMoeda(); }
});

// ---------- Topo ----------
let precoAtual = NaN, estadoGrafico = '';
const tPreco = $('#t-preco'), tVar = $('#t-var'), tVol = $('#t-vol');
for (const t of TEMPOS) $('#tempos').append(el('button', { role: 'radio', dataset: { tf: t.id }, onclick: () => mudarTempo(t.id) }, t.nome));

function topo() {
  $('#t-moeda').textContent = $('#g-moeda b').textContent = local.moeda;
  const m = moedas.get(local.moeda), px = Number.isFinite(precoAtual) ? precoAtual : m?.px;
  tPreco.textContent = preco(px, grafico?.velas.length ? grafico.casas : undefined);
  const parado = !(estadoGrafico === 'ligado' || !estadoGrafico);
  tPreco.title = parado ? 'Preço parado: a ligação está a recompor-se' : '';
  // A lista traz a variação de 24 h; com o preço de há 24 h acompanha-se em direto
  const v = m?.px ? px / (m.px / (1 + m.var24)) - 1 : NaN;
  tVar.textContent = Number.isFinite(v) ? pctSinal(v) : ''; tVar.className = v >= 0 ? 'long' : 'short'; tVar.title = 'Nas últimas 24 horas';
  tPreco.className = `${Number.isFinite(v) ? tVar.className : ''}${parado ? ' parado' : ''}`; // o preço tem a cor do dia, como nas corretoras
  const vol = m?.vol > 0 ? `${curto(m.vol)}\u202f$` : '';
  if (tVol.textContent !== vol) tVol.textContent = vol;
  document.title = `${local.moeda} ${tPreco.textContent} | FuturesCockpit`;
  for (const b of $$('#tempos button')) b.setAttribute('aria-checked', String(b.dataset.tf === local.tf));
}
function modo() {
  const real = contas.real(), ps = contas.posicoes();
  const total = contas.ativas().reduce((s, id) => s + contas.saldo(id), 0) + ps.reduce((s, p) => s + (contas.ganho(p)?.bruto ?? 0), 0);
  for (const b of $$('.modo')) b.replaceChildren(el('b', {}, dolar(total)), el(`span${!real ? '' : srv.servidor.erro ? '.alerta' : '.viva'}`, {}, !real ? 'Simulada' : srv.servidor.erro ? 'Servidor sem resposta' : 'Real'));
  corpo.classList.toggle('real', real);
  const n = $('#n-pos'); n.hidden = !ps.length; n.textContent = ps.length;
}

// ---------- Gráfico ----------
let rascunho = [], linhasPostas = '', avisoRede = '';
// O que se vê no gráfico: na aba Gráfico, só as velas; na aba Indicadores, só o escolhido
const vista = () => (ecra() === 'indicadores' ? { ...estado.prefs.aba, peso: $('#tela').clientHeight < 320 ? 0.3 : 0.5 } : { preco: true }); // num ecrã baixo, as velas cedem altura aos indicadores
const AVISOS = { erro: 'Não consegui carregar as velas. Vou tentar outra vez daqui a pouco.', 'sem grafico': 'Não há dados desta moeda nas fontes que a app usa.' };
function avisoGrafico() {
  const a = $('#g-aviso'), v = vista();
  a.textContent = avisoRede || AVISOS[estadoGrafico] || (v.preco || v.rsi || v.cvd || v.oi ? '' : 'Escolhe em cima o que queres ver.');
  a.hidden = !a.textContent;
}
const grafico = new Grafico($('#tela'), {
  prefs: () => estado.prefs, vista,
  aoPreco: (p) => { precoAtual = p; topo(); ordemLenta(); },
  aoEstado: (e) => { estadoGrafico = e; avisoGrafico(); topo(); },
  aoAfastar: (x) => { $('#g-agora').hidden = !x; },
});
$('#g-agora').onclick = () => grafico.aoPresente();
function montarGrafico() { corpo.classList.toggle('sem-velas', !vista().preco); grafico.montar(); linhas(); avisoGrafico(); }

// Faixa por cima do gráfico: diz o que se está a fazer e traz os botões para isso. Sem texto, esconde-se.
function faixa(texto, botoes = [], classe = '') {
  const f = $('#g-faixa');
  f.hidden = !texto; f.className = classe;
  const barra = $('#g-ferramentas');
  f.style.top = `${barra.offsetTop + barra.offsetHeight + 8}px`; // logo por baixo da barra do gráfico
  f.replaceChildren(...(texto ? [el('span', {}, ...[texto].flat()), el('div', {}, ...botoes)] : []));
  const g = $('#grafico'); g.classList.toggle('com-faixa', !!texto); g.style.setProperty('--faixa', `${texto ? f.offsetHeight + 8 : 0}px`);
  $('#grafico').classList.toggle('a-escolher', classe === 'a-fazer');
}
const desenhos = new Desenhos(grafico, { prefs: () => estado.prefs, mudou: () => ferramentas.desenhar() });
const ferramentas = ecraDesenhos($('#g-desenhar'), { desenhos, caixa, faixa, mudou: () => guardarVolta() });

// ---------- Funding ----------
// Em cima do gráfico, como nas corretoras: a taxa e o tempo que falta para o próximo pagamento
let funding = { binance: null, mexc: null }, fundingDe = '', pararFunding = null;
const celulas = [['binance', 'Binance'], ['mexc', 'MEXC']].map(([bolsa, nome]) => {
  const taxa = el('b'), falta = el('span');
  $('#g-funding').append(el('div', { title: 'Quando é positivo, quem está long paga esta taxa a quem está short. Quando é negativo, é ao contrário. Ao lado, quanto falta para o próximo pagamento.' }, el('small', {}, `Funding ${nome}`), taxa, falta));
  return { bolsa, taxa, falta };
});
function pintarFunding() {
  if (ecra() !== 'grafico') return;
  for (const { bolsa, taxa, falta } of celulas) {
    const d = funding[bolsa], t = d ? pct(d.taxa, 4) : d === false ? 'não tem' : '–', f = d?.proximo ? contagem(d.proximo - Date.now()) : '';
    if (taxa.textContent !== t) taxa.textContent = t;
    if (falta.textContent !== f) falta.textContent = f;
  }
}
function vigiarFunding() {
  const quer = ecra() === 'grafico' && !document.hidden && ultimaLista ? local.moeda : '';
  if (quer === fundingDe) return;
  pararFunding?.(); pararFunding = null; fundingDe = quer;
  if (!quer) return;
  if (funding.moeda !== quer) { funding = { moeda: quer, binance: null, mexc: null }; pintarFunding(); }
  pararFunding = seguirFunding(quer, (d) => { funding = { moeda: quer, binance: d.binance ?? funding.binance, mexc: d.mexc ?? funding.mexc }; pintarFunding(); });
}
setInterval(pintarFunding, 1000);

// Botões da aba Indicadores: cada um liga ou desliga um painel. Um indicador novo só precisa de uma linha aqui.
const VER = [['cvd', 'CVD', 'CVD: comprado a mercado menos vendido a mercado, somado'], ['rsi', 'RSI', 'RSI: força do movimento, de 0 a 100'], ['oi', 'OI', 'Open interest: contratos abertos'], ['preco', 'Gráfico', 'As velas']];
for (const [q, nome, title] of VER) {
  $('#g-ver').append(el('button.ver', { dataset: { q }, title, onclick: () => { mudarPrefs({ aba: { ...estado.prefs.aba, [q]: !estado.prefs.aba[q] } }); montarGrafico(); } }, nome));
}
function botoesVer() { for (const b of $$('#g-ver button')) b.setAttribute('aria-pressed', String(!!estado.prefs.aba[b.dataset.q])); }
botoesVer();

function linhas() {
  const l = [];
  if (ecra() !== 'indicadores') for (const p of contas.posicoes()) {
    if (p.moeda !== local.moeda) continue;
    l.push({ preco: p.entrada, cor: 'texto-2', texto: `${p.lado === 'long' ? 'Long' : 'Short'} ${nomeCorretora(p.corretora)}` }, { preco: p.stop, cor: 'short', texto: 'Stop' }, { preco: p.alvo, cor: 'long', texto: 'Alvo' }, { preco: contas.liquidacao(p), cor: 'short', texto: 'Liquidação', tracejada: true });
  }
  if (ecra() !== 'indicadores') {
    for (const o of contas.ordens()) if (o.moeda === local.moeda) l.push({ preco: o.preco, cor: 'texto-2', texto: `Ordem ${o.lado}`, tracejada: true });
    l.push(...rascunho);
  }
  const s = JSON.stringify(l);
  if (s !== linhasPostas) { linhasPostas = s; grafico.porLinhas(l); }
}
// O que o bilhete e as posições podem pedir ao gráfico
const noGrafico = {
  rascunho(l) { rascunho = l; linhas(); },
  async pedirPreco(texto) {
    const tinha = corpo.classList.contains('ordem-aberta');
    corpo.classList.remove('ordem-aberta');
    if (ecra() !== 'grafico') ir('grafico');
    desenhos.largar(); ecraInteiro(false);
    faixa(texto, [el('button.mini', { onclick: () => grafico.aEscolher?.(null) }, 'Cancelar')], 'a-fazer');
    const p = await grafico.escolherPreco();
    faixa(null);
    if (tinha) corpo.classList.add('ordem-aberta');
    return p;
  },
};
function indicadores() {
  const p = estado.prefs, campo = (rotulo, k, min, max) => {
    const i = el('input', { type: 'text', inputmode: 'numeric', value: String(p[k]), 'aria-label': rotulo });
    return { k, el: el('label.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada', {}, i)), ler: () => { const x = Math.round(lerNumero(i.value)); return Number.isFinite(x) ? limitar(x, min, max) : p[k]; } };
  };
  const cs = [campo('Período do RSI', 'rsi', 2, 200), campo('Linha de cima', 'sobrecompra', 51, 99), campo('Linha de baixo', 'sobrevenda', 1, 49)];
  const escolha = (nome, opcoes, atual) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome }), marcar = () => { for (const b of s.children) b.setAttribute('aria-checked', String(b.dataset.q === s.valor)); };
    s.valor = atual;
    for (const [q, t] of opcoes) s.append(el('button', { type: 'button', role: 'radio', dataset: { q }, onclick: () => { s.valor = q; marcar(); } }, t));
    marcar(); return s;
  };
  const zero = escolha('Quando o CVD volta a zero', [['nunca', 'Nunca'], ['dia', 'Todos os dias']], p.cvd);
  const so = escolha('Bolsas do open interest', [['todas', 'Binance, Bybit e Gate'], ['binance', 'Só a Binance']], p.oi.so), em = escolha('Unidade do open interest', [['moeda', 'Moedas'], ['dolar', 'Dólares']], p.oi.em);
  caixa.abrir('Ajustar indicadores', [
    el('div.campo', {}, el('h3', {}, 'RSI'), el('div.linha-3', {}, ...cs.map((c) => c.el))),
    el('div.campo', {}, el('h3', {}, 'CVD'), el('span.rotulo', {}, 'Volta a zero'), zero, el('small.s', {}, 'O CVD soma o que foi comprado a mercado menos o que foi vendido a mercado. “Todos os dias” recomeça à meia-noite UTC.')),
    el('div.campo', {}, el('h3', {}, 'Open interest (OI)'), el('span.rotulo', {}, 'Somar'), so, el('span.rotulo', {}, 'Mostrar em'), em, el('small.s', {}, 'São os contratos abertos neste momento. Se sobe, está a entrar dinheiro novo em posições; se desce, estão a fechar-se. Só há dados dos últimos 30 dias.')),
  ], [['Cancelar'], ['Guardar', () => { mudarPrefs({ ...Object.fromEntries(cs.map((c) => [c.k, c.ler()])), cvd: zero.valor, oi: { so: so.valor, em: em.valor } }); montarGrafico(); }]]);
}
$('#g-indicadores').onclick = indicadores;

// Abre a mesma moeda e o mesmo tempo no teu TradingView
const TV = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '12h': '720', '1d': 'D', '1w': 'W' };
function ligacaoTradingView() {
  const f = fonteDe(local.moeda);
  if (!f) return null;
  const s = f.fonte === 'futuros' ? `BINANCE:${f.s}.P` : f.fonte === 'vista' ? `BINANCE:${f.s}` : `HYPERLIQUID:${f.s.toUpperCase()}USDC.P`;
  return { nome: `${local.moeda} em ${tempo(local.tf).nome}`, url: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s)}&interval=${TV[local.tf]}` };
}

// ---------- Moeda e tempo ----------
async function mudarMoeda(m) {
  local.moeda = m; gravarLocal(); precoAtual = NaN;
  topo(); ecras.moedas.desenhar(); linhas();
  await garantirMoeda(m);
  if (m !== local.moeda) return;
  ordem.mudarMoeda(m); vigiarFunding();
  grafico.abrir(m, local.tf);
}
function mudarTempo(tf) { local.tf = tf; gravarLocal(); topo(); grafico.abrir(local.moeda, tf); }

// ---------- Ecrãs ----------
const ecras = {};
const ordem = ecraOrdem($('#ordem'), {
  grafico: noGrafico, precoAtual: () => precoAtual, esconder: () => esconderOrdem(),
  confirmar: (o, px) => caixa.perguntar(`${o.tipo === 'limite' ? 'Pôr ordem' : 'Abrir'} ${o.lado} em ${o.moeda}`,
    `${dolar(o.valor)} a ${o.alav}x na ${nomeCorretora(o.corretora)}, ${o.tipo === 'limite' ? `a ${preco(o.preco)}` : `perto de ${preco(px)}`}. ${o.stop ? `Stop em ${preco(o.stop)}` : 'Sem stop'}${o.alvo ? `, alvo em ${preco(o.alvo)}` : ''}. ${contas.quemPaga(o.corretora)}`, 'Enviar a ordem', o.lado === 'long' ? 'cta.long' : 'cta.short'),
  abriu: (o, x) => {
    aviso(o.tipo === 'limite' ? `Ordem ${o.lado} de ${o.moeda} posta a ${preco(o.preco)} na ${nomeCorretora(o.corretora)}.` : `${o.moeda} ${o.lado} aberto a ${preco(x?.eventos?.at(-1)?.preco ?? x?.entrada ?? precoAtual)} na ${nomeCorretora(o.corretora)}.`, 'bom');
    if (x?.aviso) caixa.abrir('Falta proteger a posição', [el('p.nota', {}, x.aviso)], [['Já vi']]);
    esconderOrdem();
  },
});
ecras.moedas = ecraMoedas($('#moedas'), { escolher: (m) => mudarMoeda(m) });
// Escolher na janela mantém a aba, se nela se vê a moeda; nas outras vai para o gráfico
ecras.troca = ecraMoedas($('#troca-lista'), { escolher: (m) => { troca.close(); if (!['grafico', 'indicadores'].includes(ecra())) ir('grafico'); if (m !== local.moeda) mudarMoeda(m); } });
ecras.posicoes = ecraPosicoes($('#posicoes'), { caixa, grafico: noGrafico, verMoeda: (m) => { ir('grafico'); if (m !== local.moeda) mudarMoeda(m); } });
ecras.resultados = ecraResultados($('#resultados'), { prefs: () => estado.prefs, mudou: guardarVolta });
ecras.conta = ecraConta($('#conta'), { caixa, versao: VERSAO, tradingView: ligacaoTradingView, fecharPainel: () => corpo.classList.remove('conta-aberta'), mudouModo: () => { contas.marcas.clear(); ecras.posicoes.desenhar(); ecras.resultados.mostrar(); ordem.reiniciar(); vigiar(); tudo(); if (contas.real()) srv.lerContas(); } });
for (const b of $$('#g-abrir .cta')) b.onclick = () => abrirOrdem(b.dataset.lado);

// As contas do bilhete são refeitas no máximo quatro vezes por segundo
let agendado = false;
function ordemLenta() { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; if (ordemVisivel()) ordem.atualizar(); }, 250); }

// ---------- Vigiar posições e ordens ----------
let pararMarcas = () => {}, vigiados = '';
const FEITO = {
  stop: (p) => [`${p.moeda}: saiu no stop a ${preco(p.saida)}.`, 'mau'], alvo: (p) => [`${p.moeda}: chegou ao alvo, a ${preco(p.saida)}.`, 'bom'],
  liquidada: (p) => [`${p.moeda}: posição liquidada, a margem perdeu-se.`, 'mau'], limite: (p) => [`${p.moeda}: ordem ${p.lado} executada a ${preco(p.entrada)}.`, 'bom'],
};
const contar = (feito, sufixo = '') => { for (const f of feito) { const [t, c] = FEITO[f.que](f.p); aviso(t + sufixo, c); } };

function vigiar() {
  const pares = [...new Set([...contas.posicoes(), ...contas.ordens()].map((x) => `${x.corretora}|${x.moeda}`))].sort();
  const s = pares.join();
  if (s === vigiados) return;
  vigiados = s; pararMarcas();
  for (const k of [...contas.marcas.keys()]) if (!pares.includes(k)) contas.marcas.delete(k);
  pararMarcas = seguirMarcas(pares.map((x) => x.split('|')), (corretora, moeda, px) => {
    contas.marcas.set(`${corretora}|${moeda}`, px);
    // Enquanto não se vir o que aconteceu com a app fechada, os preços de agora não podem fechar posições
    if (!contas.real() && recuperado && !aRecuperar) { contar(sim.avaliar(corretora, moeda, px)); local.visto = Date.now(); gravarLocal(); }
    numeros();
  });
}
let aNumerar = false;
function numeros() { if (aNumerar) return; aNumerar = true; requestAnimationFrame(() => { aNumerar = false; ecras.posicoes.numeros(); if (ecra() === 'resultados') ecras.resultados.numeros(); modo(); }); }
function tudo() { modo(); linhas(); vigiar(); }
mudou.ouvir((origem) => { if (origem === 'desenho') return; tudo(); ordemLenta(); botoesVer(); if (origem === 'sync') montarGrafico(); });
srv.servidor.mudou.ouvir(tudo);

// O que aconteceu às posições simuladas enquanto a app esteve fechada
let aRecuperar = false, recuperado = false;
async function recuperar() {
  if (contas.real() || aRecuperar) return;
  const desde = local.visto, falta = (Date.now() - desde) / 1000;
  const ms = [...new Set([...sim.posicoes(), ...sim.ordens()].map((x) => x.moeda))];
  if (!desde || falta < 90 || !ms.length) { recuperado = true; return; }
  aRecuperar = true;
  const tf = ['1m', '5m', '15m', '1h', '4h', '1d'].find((x) => falta / tempo(x).s < 950) || '1d';
  try {
    for (const m of ms) {
      await garantirMoeda(m);
      if (!fonteDe(m)) continue;
      contar(sim.recuperar(m, await velas(m, tf, { desde: Math.floor(desde / 1000), limite: 1000 })), ' Foi enquanto a app esteve fechada.');
    }
    local.visto = Date.now(); gravarLocal(); recuperado = true;
  } catch (e) { console.warn('recuperar', e); setTimeout(recuperar, 8000); } finally { aRecuperar = false; tudo(); }
}

// ---------- Arranque ----------
function mudouLargura() {
  corpo.classList.remove('conta-aberta', 'ordem-aberta', 'trade-aberto');
  const antes = ecra();
  if (largo.matches && !ABAS.includes(antes)) corpo.dataset.ecra = 'grafico';
  mudouEcra(antes); guardarVolta(); ecras.moedas.desenhar();
}
largo.addEventListener('change', mudouLargura);
document.addEventListener('visibilitychange', () => {
  vigiarFunding(); verQuentes();
  ordem.mostrar(!document.hidden && ordemVisivel()); // escondida, a app não segue os livros de ordens
  if (document.hidden) return;
  grafico.acordar(); recuperar(); refrescarLista(); if (contas.real()) srv.lerContas();
});
addEventListener('online', () => { grafico.acordar(); recuperar(); });

let ultimaLista = 0;
async function refrescarLista() {
  if (Date.now() - ultimaLista < 45000) return;
  ultimaLista = Date.now();
  try { await atualizarLista(); } catch (e) { ultimaLista = 0; throw e; }
}
mudouLista.ouvir(topo);

// Lista de moedas e gráfico. Sem rede, volta a tentar até conseguir.
async function comecar() {
  try { await refrescarLista(); } catch (e) {
    console.warn(e);
    avisoRede = navigator.onLine ? 'As bolsas não estão a responder. Vou continuar a tentar.' : 'Sem internet. O gráfico aparece assim que houver rede.'; avisoGrafico();
    setTimeout(comecar, 5000);
    return;
  }
  avisoRede = ''; avisoGrafico();
  await mudarMoeda(local.moeda);
  await recuperar(); tudo();
}

topo(); modo(); mudouLargura(); barraInstalar($('#instalar'), caixa);
(async () => {
  await carregarMercados();
  ordem.reiniciar(); ecras.conta.desenhar(); ecras.moedas.desenhar();
  vigiar();
  comecar();
  setInterval(() => { if (!document.hidden && ultimaLista) refrescarLista().catch(() => {}); }, 60000);
  setInterval(() => { if (!document.hidden && contas.real()) srv.lerContas(); }, 5000);
  iniciarSync();
  if (srv.configurado()) { await srv.atualizarInfo(); if (contas.real()) await srv.lerContas(); }
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
  navigator.serviceWorker.ready.then((r) => r.active?.postMessage('conferir'));
  // Chegou uma versão nova: recarrega uma vez, quando não se estiver a meio de nada
  let tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!tinha) { tinha = true; return; } if (!corpo.classList.contains('ordem-aberta') && !$('#caixa').open && !troca.open && !inteiro() && !desenhos.modo) location.reload(); });
}
