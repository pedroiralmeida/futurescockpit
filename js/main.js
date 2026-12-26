// Junta tudo: navegação, topo, gráfico, bilhete de ordem, posições e conta.
import { $, $$, el, preco, pctSinal, pct, dolar, aviso, lerNumero, limitar } from './util.js';
import { TEMPOS, atualizarLista, garantirMoeda, moedas, mudouLista, fonteDe, velas, tempo } from './mercado.js';
import { carregarMercados, seguirMarcas, nomeCorretora } from './corretoras.js';
import { ler, estado, local, gravarLocal, mudou, mudarPrefs } from './loja.js';
import * as sim from './conta.js';
import * as contas from './contas.js';
import * as srv from './servidor.js';
import { iniciarSync } from './sincronizar.js';
import { Grafico } from './grafico.js';
import { criarCaixa } from './caixa.js';
import { ecraMoedas } from './ecra-moedas.js';
import { ecraOrdem } from './ecra-ordem.js';
import { ecraPosicoes } from './ecra-posicoes.js';
import { ecraConta } from './ecra-conta.js';

const VERSAO = '1.0';
const corpo = document.body, largo = matchMedia('(min-width: 1080px)');
ler();
const caixa = criarCaixa();

// ---------- Navegação ----------
function ir(ecra, { historia = true } = {}) {
  if (largo.matches) { corpo.classList.toggle('conta-aberta', ecra === 'conta'); if (ecra === 'conta') ecras.conta.desenhar(); return; }
  const antes = corpo.dataset.ecra;
  corpo.dataset.ecra = ecra;
  if (ecra === 'conta') ecras.conta.desenhar();
  for (const b of $$('#barra button')) { if (b.dataset.ir === ecra) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  // O botão de voltar do telemóvel volta ao gráfico em vez de sair da app
  if (historia && antes !== ecra) { if (antes === 'grafico') history.pushState({ dentro: true }, ''); else if (ecra === 'grafico' && history.state?.dentro) recuar(); }
}
function abrirOrdem(lado) {
  if (lado) ordem.lado(lado);
  if (largo.matches) return;
  corpo.classList.add('ordem-aberta'); ordem.mostrar(true);
  if (!history.state?.dentro) history.pushState({ dentro: true }, '');
}
function esconderOrdem({ historia = true } = {}) {
  if (largo.matches || !corpo.classList.contains('ordem-aberta')) return;
  corpo.classList.remove('ordem-aberta'); ordem.mostrar(false);
  if (historia && history.state?.dentro) recuar();
}
// Quando é a própria app a recuar no histórico, já está tudo no sítio
let recuos = 0;
function recuar() { recuos++; history.back(); }
addEventListener('popstate', () => { if (recuos) { recuos--; return; } caixa.fechar(); if (corpo.classList.contains('ordem-aberta')) esconderOrdem({ historia: false }); else ir('grafico', { historia: false }); });
for (const b of $$('#barra button')) b.onclick = () => ir(b.dataset.ir);
$('#abrir-conta').onclick = () => ir(corpo.classList.contains('conta-aberta') ? 'grafico' : 'conta');
$('#t-modo').onclick = () => ir('conta');
document.addEventListener('pointerdown', (e) => { if (e.target === corpo && corpo.classList.contains('ordem-aberta')) esconderOrdem(); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && corpo.classList.contains('conta-aberta') && !$('#caixa').open) ir('grafico');
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); ir('moedas'); ecras.moedas.focar(); }
});

// ---------- Topo ----------
let precoAtual = NaN, estadoGrafico = '';
const tPreco = $('#t-preco'), tVar = $('#t-var');
for (const t of TEMPOS) $('#tempos').append(el('button', { role: 'radio', dataset: { tf: t.id }, onclick: () => mudarTempo(t.id) }, t.nome));
$('#escolher-moeda').onclick = () => { ir('moedas'); if (largo.matches) ecras.moedas.focar(); };

function topo() {
  $('#t-moeda').textContent = local.moeda;
  const m = moedas.get(local.moeda), px = Number.isFinite(precoAtual) ? precoAtual : m?.px;
  tPreco.textContent = preco(px, grafico?.velas.length ? grafico.casas : undefined);
  tPreco.className = estadoGrafico === 'ligado' || !estadoGrafico ? '' : 'ambar';
  tPreco.title = tPreco.className ? 'Preço parado: a ligação está a recompor-se' : '';
  // A lista traz a variação de 24 h; com o preço de há 24 h acompanha-se em direto
  const v = m?.px ? px / (m.px / (1 + m.var24)) - 1 : NaN;
  tVar.textContent = Number.isFinite(v) ? pctSinal(v) : ''; tVar.className = v >= 0 ? 'long' : 'short'; tVar.title = 'Nas últimas 24 horas';
  document.title = `${local.moeda} ${tPreco.textContent} | FuturesCockpit`;
  for (const b of $$('#tempos button')) b.setAttribute('aria-checked', String(b.dataset.tf === local.tf));
}
function modo() {
  const real = contas.real(), ps = contas.posicoes();
  const total = contas.ativas().reduce((s, id) => s + contas.saldo(id), 0) + ps.reduce((s, p) => s + (contas.ganho(p)?.bruto ?? 0), 0);
  $('#t-modo').replaceChildren(el('b', {}, dolar(total)), el(`span.${real && !srv.servidor.erro ? 'short' : 'ambar'}`, {}, !real ? 'Conta simulada' : srv.servidor.erro ? 'Servidor sem resposta' : 'Conta real'));
  corpo.classList.toggle('real', real);
  const n = $('#n-pos'); n.hidden = !ps.length; n.textContent = ps.length;
}

// ---------- Gráfico ----------
let rascunho = [], linhasPostas = '';
const AVISOS = { erro: 'Não consegui carregar as velas. Vou tentar outra vez daqui a pouco.', 'sem grafico': 'Não há gráfico para esta moeda nas fontes que a app usa.' };
const grafico = new Grafico($('#tela'), {
  prefs: () => estado.prefs,
  aoPreco: (p) => { precoAtual = p; topo(); ordemLenta(); },
  aoEstado: (e) => { estadoGrafico = e; $('#g-aviso').hidden = !AVISOS[e]; $('#g-aviso').textContent = AVISOS[e] || ''; topo(); },
  aoAfastar: (x) => { $('#g-agora').hidden = !x; },
});
$('#g-agora').onclick = () => grafico.aoPresente();

function linhas() {
  const l = [];
  for (const p of contas.posicoes()) {
    if (p.moeda !== local.moeda) continue;
    l.push({ preco: p.entrada, cor: 'texto-2', texto: `${p.lado === 'long' ? 'Long' : 'Short'} ${nomeCorretora(p.corretora)}` }, { preco: p.stop, cor: 'ciano', texto: 'Stop' }, { preco: p.alvo, cor: 'ciano', texto: 'Alvo' }, { preco: contas.liquidacao(p), cor: 'ambar', texto: 'Liquidação', tracejada: true });
  }
  for (const o of contas.ordens()) if (o.moeda === local.moeda) l.push({ preco: o.preco, cor: 'texto-2', texto: `Ordem ${o.lado}`, tracejada: true });
  l.push(...rascunho);
  const s = JSON.stringify(l);
  if (s !== linhasPostas) { linhasPostas = s; grafico.porLinhas(l); }
}
// O que o bilhete e as posições podem pedir ao gráfico
const noGrafico = {
  rascunho(l) { rascunho = l; linhas(); },
  async pedirPreco(texto) {
    const tinha = corpo.classList.contains('ordem-aberta');
    if (tinha) { corpo.classList.remove('ordem-aberta'); }
    if (!largo.matches) corpo.dataset.ecra = 'grafico';
    const g = $('#g-escolha'); g.hidden = false; $('span', g).textContent = texto;
    $('#grafico').classList.add('a-escolher');
    const p = await new Promise((ok) => { $('button', g).onclick = () => grafico.aEscolher?.(null); grafico.escolherPreco().then(ok); });
    g.hidden = true; $('#grafico').classList.remove('a-escolher');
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
  const ver = {}, caixinha = (k, t) => { ver[k] = el('input', { type: 'checkbox', checked: p.mostrar[k] }); return el('label.escolha', {}, ver[k], t); };
  let quando = p.cvd;
  const seg = el('div.seg', { role: 'radiogroup', 'aria-label': 'Quando o CVD volta a zero' });
  const marcar = () => { for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.q === quando)); };
  for (const [q, t] of [['nunca', 'Nunca'], ['dia', 'Todos os dias']]) seg.append(el('button', { type: 'button', role: 'radio', dataset: { q }, onclick: () => { quando = q; marcar(); } }, t));
  marcar();
  caixa.abrir('Indicadores', [
    el('div.campo', {}, caixinha('rsi', 'Mostrar o RSI'), el('div.linha-3', {}, ...cs.map((c) => c.el))),
    el('div.campo', {}, caixinha('cvd', 'Mostrar o CVD'), el('span.rotulo', {}, 'Volta a zero'), seg, el('small.s', {}, 'O CVD soma o que foi comprado a mercado menos o que foi vendido a mercado. “Todos os dias” recomeça à meia-noite UTC.')),
  ], [['Cancelar'], ['Guardar', () => { mudarPrefs({ ...Object.fromEntries(cs.map((c) => [c.k, c.ler()])), cvd: quando, mostrar: { rsi: ver.rsi.checked, cvd: ver.cvd.checked } }); grafico.montar(); }]]);
}
$('#g-indicadores').onclick = indicadores;

// Abre a mesma moeda e o mesmo tempo no teu TradingView
const TV = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '12h': '720', '1d': 'D', '1w': 'W' };
function ligacaoTradingView() {
  const f = fonteDe(local.moeda), a = $('#g-tradingview');
  a.hidden = !f;
  if (!f) return;
  const s = f.fonte === 'futuros' ? `BINANCE:${f.s}.P` : f.fonte === 'vista' ? `BINANCE:${f.s}` : `HYPERLIQUID:${f.s.toUpperCase()}USDC.P`;
  a.href = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s)}&interval=${TV[local.tf]}`;
}

// ---------- Moeda e tempo ----------
async function mudarMoeda(m, { voltar = true } = {}) {
  local.moeda = m; gravarLocal(); precoAtual = NaN;
  if (voltar) ir('grafico');
  topo(); ecras.moedas.desenhar(); linhas();
  await garantirMoeda(m);
  if (m !== local.moeda) return;
  ordem.mudarMoeda(m); ligacaoTradingView();
  grafico.abrir(m, local.tf);
}
function mudarTempo(tf) { local.tf = tf; gravarLocal(); topo(); ligacaoTradingView(); grafico.abrir(local.moeda, tf); }

// ---------- Ecrãs ----------
const ecras = {};
const ordem = ecraOrdem($('#ordem'), {
  grafico: noGrafico, precoAtual: () => precoAtual, esconder: () => esconderOrdem(),
  confirmar: (o, px) => caixa.perguntar(`${o.tipo === 'limite' ? 'Pôr ordem' : 'Abrir'} ${o.lado} em ${o.moeda}`,
    `${dolar(o.valor)} a ${o.alav}x na ${nomeCorretora(o.corretora)}, ${o.tipo === 'limite' ? `a ${preco(o.preco)}` : `perto de ${preco(px)}`}. ${o.stop ? `Stop em ${preco(o.stop)}` : 'Sem stop'}${o.alvo ? `, alvo em ${preco(o.alvo)}` : ''}. ${contas.quemPaga(o.corretora)}`, 'Enviar a ordem', o.lado === 'long' ? 'cta.long' : 'cta.short'),
  abriu: (o, x) => {
    aviso(o.tipo === 'limite' ? `Ordem ${o.lado} de ${o.moeda} posta a ${preco(o.preco)} na ${nomeCorretora(o.corretora)}.` : `${o.moeda} ${o.lado} aberto a ${preco(x?.eventos?.at(-1)?.preco ?? x?.entrada ?? precoAtual)} na ${nomeCorretora(o.corretora)}.`, 'bom');
    if (x?.aviso) caixa.abrir('Falta proteger a posição', [el('p.ambar', {}, x.aviso)], [['Já vi']]);
    esconderOrdem();
  },
});
ecras.moedas = ecraMoedas($('#moedas'), { escolher: (m) => mudarMoeda(m) });
ecras.posicoes = ecraPosicoes($('#posicoes'), { caixa, grafico: noGrafico, verMoeda: (m) => (m === local.moeda ? ir('grafico') : mudarMoeda(m)) });
ecras.conta = ecraConta($('#conta'), { caixa, versao: VERSAO, fecharPainel: () => ir('grafico'), mudouModo: () => { contas.marcas.clear(); ecras.posicoes.desenhar(); ordem.reiniciar(); vigiar(); tudo(); if (contas.real()) srv.lerContas(); } });
for (const b of $$('#g-abrir .cta')) b.onclick = () => abrirOrdem(b.dataset.lado);

// As contas do bilhete são refeitas no máximo quatro vezes por segundo
let agendado = false;
function ordemLenta() { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; if (largo.matches || corpo.classList.contains('ordem-aberta')) ordem.atualizar(); }, 250); }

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
function numeros() { if (aNumerar) return; aNumerar = true; requestAnimationFrame(() => { aNumerar = false; ecras.posicoes.numeros(); modo(); }); }
function tudo() { modo(); linhas(); vigiar(); }
mudou.ouvir((origem) => { tudo(); ordemLenta(); if (origem === 'sync') { grafico.montar(); ecras.moedas.desenhar(); } });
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
  corpo.classList.remove('conta-aberta', 'ordem-aberta');
  if (!largo.matches) ir(corpo.dataset.ecra, { historia: false });
  ordem.mostrar(largo.matches);
}
largo.addEventListener('change', mudouLargura);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; grafico.acordar(); recuperar(); refrescarLista(); if (contas.real()) srv.lerContas(); });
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
    $('#g-aviso').hidden = false; $('#g-aviso').textContent = navigator.onLine ? 'As bolsas não estão a responder. Vou continuar a tentar.' : 'Sem internet. O gráfico aparece assim que houver rede.';
    setTimeout(comecar, 5000);
    return;
  }
  $('#g-aviso').hidden = true;
  await mudarMoeda(local.moeda, { voltar: false });
  await recuperar(); tudo();
}

topo(); modo(); mudouLargura();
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
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!tinha) { tinha = true; return; } if (!corpo.classList.contains('ordem-aberta') && !$('#caixa').open) location.reload(); });
}
