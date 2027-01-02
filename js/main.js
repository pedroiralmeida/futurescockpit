// Junta tudo: navegação, topo, gráfico, bilhete de ordem, posições e conta.
import { $, $$, el, por, porClasse, porAtributo, preco, pctSinal, pct, dolar, dolarSinal, curto, aviso, lerNumero, limitar, botaoIcone, dormir, duracao, diaHora } from './util.js';
import { TEMPOS, atualizarLista, garantirMoeda, moedas, mudouLista, fonteDe, tempo, lembrar } from './mercado.js';
import { carregarMercados, seguirMarcas, acordarCorretoras, nomeCorretora } from './corretoras.js';
import { ler, estado, local, gravarLocal, mudou, mudarPrefs, juntarCopia, semGuardar, mudouLigacao } from './loja.js';
import * as contas from './contas.js';
import * as srv from './servidor.js';
import { iniciarSync, lerLigacao } from './sincronizar.js';
import { criarVigia } from './vigia.js';
import { acertarFunding } from './funding-pago.js';
import { conferirHora, mudouHora } from './relogio.js';
import { agora as horaCerta } from './hora.js';
import { sitio } from './envios.js';
import { Grafico, FONTES_RSI } from './grafico.js';
import { Desenhos } from './desenhos.js';
import { Pegas } from './pegas.js';
import { ecraDesenhos } from './ecra-desenhos.js';
import { seguirFunding, contagem } from './funding.js';
import { Liquidacoes, GRAVAM } from './liquidacoes.js';
import { podeGravar } from './liq-gravadas.js';
import { criarCaixa } from './caixa.js';
import { ecraMoedas } from './ecra-moedas.js';
import { ecraOrdem } from './ecra-ordem.js';
import { ecraPosicoes } from './ecra-posicoes.js';
import { ecraResultados } from './ecra-resultados.js';
import { ecraConta } from './ecra-conta.js';
import { barraInstalar, lembrarInstalar } from './instalar.js';
import { iniciarAtualizacoes, abriu } from './atualizar.js';
import { usarCorretora } from './usar.js';

const VERSAO = '1.16.10';
const corpo = document.body, largo = matchMedia('(min-width: 1080px)');
ler();
const caixa = criarCaixa({ mudou: () => guardarVolta() });

// ---------- Navegação ----------
// Ecrãs do telemóvel: gráfico, indicadores, hot coins, em alta, posições, bot, saldos, resultados e conta (esta no topo, à direita). No computador há
// sete abas (negociar, indicadores, hot coins, em alta, bot, saldos e resultados): as posições estão à vista em "negociar" e a conta abre-se de lado.
const ABAS = ['grafico', 'indicadores', 'quentes', 'alta', 'bot', 'saldos', 'resultados'], troca = $('#troca');
const ecra = () => corpo.dataset.ecra;
// Abre na aba em que ficou, ou na que se escolheu ao carregar sem largar no ícone da app (?ir=posicoes)
const pedida = new URLSearchParams(location.search).get('ir');
if (pedida) history.replaceState(history.state, '', location.pathname);
// Se a entrada do histórico em que se está já traz um ecrã e uma moeda (recarregou-se a app, ou voltou-se atrás depois disso), abre aí
const guardado = !pedida && history.state?.fc === 1 ? history.state.e : null;
if (guardado?.moeda) local.moeda = guardado.moeda;
corpo.dataset.ecra = [...ABAS, 'posicoes'].includes(pedida) ? pedida : [...ABAS, 'posicoes', 'conta'].includes(guardado?.ecra) ? guardado.ecra : ABAS.includes(local.ecra) ? local.ecra : 'grafico';

function ir(novo) {
  const antes = ecra();
  if (largo.matches) corpo.classList.toggle('conta-aberta', novo === 'conta');
  if (!largo.matches || ABAS.includes(novo)) corpo.dataset.ecra = novo;
  if (novo === 'conta') ecras.conta.desenhar();
  if (ABAS.includes(novo) && local.ecra !== novo) { local.ecra = novo; if (novo === 'quentes' || novo === 'alta') local.lista = novo; gravarLocal(); }
  if (ecra() !== antes) mudouEcra(antes);
  guardarVolta();
}
function mudouEcra(antes) {
  const e = ecra();
  for (const b of $$('#barra button, #abas button')) { if (b.dataset.ir === e || b.dataset.tem?.split(' ').includes(e)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  corpo.classList.toggle('so-indicadores', e === 'indicadores'); corpo.classList.toggle('sem-velas', !vista().preco);
  $('#t-titulo').textContent = { posicoes: 'Posições', resultados: 'Posições', saldos: 'Saldos', conta: 'Conta', quentes: 'Moedas', alta: 'Moedas', bot: 'Bot' }[e] || '';
  // O gráfico é o mesmo nas duas abas: muda o que mostra
  if ((antes === 'indicadores') !== (e === 'indicadores')) montarGrafico();
  if (antes !== e) desenhos.largar();
  vigiarFunding();
  if (e === 'resultados') ecras.resultados.mostrar();
  verListas(); verSaldos(); verBot();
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

// Abas Hot coins e Em alta. O código delas só se carrega quando se abrem pela primeira vez, para o arranque não ficar mais pesado.
const listas = {
  quentes: { nome: 'as Hot coins', abrir: () => import('./ecra-quentes.js').then((m) => m.ecraQuentes) },
  alta: { nome: 'as moedas em alta', abrir: () => import('./ecra-alta.js').then((m) => m.ecraAlta) },
};
const verNoGrafico = (moeda) => { ir('grafico'); if (moeda !== local.moeda) mudarMoeda(moeda); };
async function verListas() {
  for (const [id, l] of Object.entries(listas)) {
    if (!l.feita && ecra() !== id) continue;
    try {
      l.feita ||= l.abrir().then((f) => f($(`#${id}`), { escolher: verNoGrafico, saldos: () => irSaldos(), ir }));
      (await l.feita).mostrar(ecra() === id && !document.hidden);
    } catch (e) { console.warn(e); l.feita = null; if (ecra() === id) aviso(`Não consegui abrir ${l.nome}. Tenta outra vez.`, 'erro'); }
  }
}

// Aba Saldos, também carregada só quando se abre. pedido: { de, para, valor } para a transferência já ir preenchida, ou { mudar: true } para
// escolher as corretoras.
let saldos = null, saldosFeito = null;
async function verSaldos(pedido) {
  if (!saldos && ecra() !== 'saldos') return;
  try {
    saldos ||= import('./ecra-saldos.js').then((m) => (saldosFeito = m.ecraSaldos($('#saldos'), { caixa })));
    (await saldos).mostrar(ecra() === 'saldos', pedido);
  } catch (e) { console.warn(e); saldos = null; if (ecra() === 'saldos') aviso('Não consegui abrir os saldos. Tenta outra vez.', 'erro'); }
}
// Aba Bot, o mesmo. O bot corre no servidor: enquanto a aba está à vista, vai-se perguntando como ele está
let bot = null;
async function verBot() {
  if (!bot && ecra() !== 'bot') return;
  try {
    bot ||= import('./ecra-bot.js').then((m) => m.ecraBot($('#bot'), { caixa, verGrafico: verNoGrafico, irConta: () => ir('conta'), lerCodigo: ecras.conta.lerCodigo }));
    (await bot).mostrar(ecra() === 'bot' && !document.hidden);
  } catch (e) { console.warn(e); bot = null; if (ecra() === 'bot') aviso('Não consegui abrir o bot. Tenta outra vez.', 'erro'); }
}
// Tocou-se num aviso do bot com a app aberta
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data === 'ir bot') { fecharConta(); esconderOrdem(); ir('bot'); } });
function irSaldos(pedido) { esconderOrdem(); fecharConta(); if (ecra() !== 'saldos') ir('saldos'); verSaldos(pedido); }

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

// ---------- Botão de voltar ----------
// O histórico do browser acompanha a app, para o botão de voltar do telemóvel desfazer o último passo em vez de sair dela. Cada ecrã
// ou moeda por onde se passa fica como uma entrada do histórico, e o que se abre por cima (lista de moedas, bilhete, janela, ecrã
// inteiro) como outra. As entradas nascem quando se toca em alguma coisa: ao voltar, o Chrome salta as que uma página cria sozinha.
// Fechar pelo ecrã o que se abriu recua no histórico, para não ficarem lá entradas a mais.
const VISTAS = ['grafico', 'indicadores']; // ecrãs em que a moeda faz parte do que se vê
let ordemSuspensa = false; // o bilhete está escondido só enquanto se escolhe um preço no gráfico
const aberto = () => [corpo.classList.contains('conta-aberta') && 'conta', inteiro() && 'inteiro', grafico.maximo && 'maximo', (corpo.classList.contains('ordem-aberta') || ordemSuspensa) && 'ordem',
  corpo.classList.contains('trade-aberto') && !largo.matches && 'trade', ecra() === 'resultados' && ecras.resultados?.maximo() && 'maximo-trade', grafico.aEscolher && 'escolher', (desenhos.modo || desenhos.escolhido) && 'desenho', troca.open && 'troca', $('#caixa').open && 'caixa'].filter(Boolean);
const agora = () => { const e = ecra(); return { ecra: e, moeda: VISTAS.includes(e) ? local.moeda : '', aberto: aberto().join(' ') }; };
const igual = (a, b) => !!a && !!b && a.ecra === b.ecra && a.moeda === b.moeda && a.aberto === b.aberto;
const lista = (s) => (s.aberto ? s.aberto.split(' ') : []);
const pilha = []; // o estado de cada entrada do histórico (as que se conhecem); 'pos' é aquela em que se está
let pos = history.state?.fc === 1 ? history.state.n : 0, aRecuar = false, aRepor = false, aConferir = false;
const entrada = (n) => ({ fc: 1, n, e: pilha[n] });
const trocarEntrada = (s) => { pilha[pos] = s; history.replaceState(entrada(pos), ''); };
function recuar(n) { aRecuar = true; pos -= n; history.go(-n); haAntes(); }
// A seta do topo faz o mesmo que o botão de voltar do telemóvel; sem nada para desfazer, fica apagada
const haAntes = () => { for (const b of $$('.voltar')) b.disabled = pos < 1; };
// Chama-se sempre que muda o que está à vista. A conferência faz-se no fim do gesto, para vários passos seguidos darem uma entrada só.
function guardarVolta() { if (aConferir) return; aConferir = true; queueMicrotask(() => { aConferir = false; conferir(); }); }
function conferir() {
  if (aRecuar || aRepor) return; // confere-se outra vez quando acabar
  const s = agora(), t = pilha[pos];
  if (igual(s, t)) return;
  if (!t) return trocarEntrada(s); // arranque
  const cs = lista(s), ct = lista(t), fechou = ct.some((c) => !cs.includes(c)), abriu = cs.some((c) => !ct.includes(c)), sitio = s.ecra !== t.ecra || s.moeda !== t.moeda;
  if (fechou && !abriu && !sitio) {
    // Fechou-se pelo ecrã o que estava aberto: recua-se até à entrada de antes de se abrir
    let k = pos - 1;
    while (k >= 0 && pilha[k] && pilha[k].ecra === s.ecra && pilha[k].moeda === s.moeda && !igual(s, pilha[k])) k--;
    return igual(s, pilha[k]) ? recuar(pos - k) : trocarEntrada(s);
  }
  // Fechou-se e mudou-se de sítio no mesmo gesto (escolher uma moeda na lista): a entrada do que se fechou passa a ser a do sítio novo
  if (fechou) return trocarEntrada(s);
  // Andar de um lado para o outro entre os mesmos dois sítios não enche o histórico
  if (!abriu && !ct.length && pos >= 2 && igual(s, pilha[pos - 1]) && igual(t, pilha[pos - 2])) return recuar(1);
  pilha.length = pos + 1; pilha.push(s); pos++; history.pushState(entrada(pos), ''); haAntes();
}
// Põe a app como estava numa entrada do histórico
function repor(s) {
  aRepor = true;
  try {
    const quer = lista(s), fora = (nome) => !quer.includes(nome);
    // Fecha o que estiver aberto e não fizer parte desse estado, começando pelo que está mais por cima
    if ($('#caixa').open && fora('caixa')) caixa.fechar();
    if (troca.open && fora('troca')) troca.close();
    if ((desenhos.modo || desenhos.escolhido) && fora('desenho')) desenhos.largar();
    if (grafico.aEscolher && fora('escolher')) grafico.aEscolher(null);
    if (ecras.resultados.maximo() && fora('maximo-trade')) ecras.resultados.desmaximizar();
    if (corpo.classList.contains('trade-aberto') && fora('trade') && !largo.matches) ecras.resultados.fecharTrade();
    if (corpo.classList.contains('ordem-aberta') && fora('ordem')) esconderOrdem();
    if (grafico.maximo && fora('maximo')) grafico.maximizar();
    if (inteiro() && fora('inteiro')) ecraInteiro(false);
    if (corpo.classList.contains('conta-aberta') && fora('conta') && s.ecra !== 'conta') corpo.classList.remove('conta-aberta');
    if (s.ecra !== ecra()) ir(s.ecra);
    if (s.moeda && s.moeda !== local.moeda) mudarMoeda(s.moeda);
  } catch (e) { console.warn(e); } finally { aRepor = false; }
  guardarVolta(); // o que não deu para repor (uma janela que já não existe) deixa de constar dessa entrada
}
addEventListener('popstate', (e) => {
  const st = e.state?.fc === 1 ? e.state : null;
  if (st) pos = st.n; else if (!aRecuar) pos = 0;
  haAntes();
  if (aRecuar) { aRecuar = false; if (st) pilha[pos] ||= st.e; return conferir(); } // foi a própria app a recuar
  if (!st) { pilha.length = 0; return conferir(); } // entrada que não é da app: fica-se como se está
  pilha[pos] = st.e;
  repor(st.e);
});
for (const b of $$('.voltar')) b.onclick = () => { if (pos > 0) history.back(); };
haAntes();
// No telemóvel, as abas que são da mesma coisa partilham um botão em baixo (data-tem), senão ficavam coladas umas às outras: Moedas tem as Hot coins e
// Em alta, e Posições tem os Resultados. Dentro delas, escolhe-se na linha de cima. Moedas abre a lista em que se ficou.
for (const b of $$('#barra button, #abas button')) b.onclick = () => ir(b.closest('#barra') && b.dataset.ir === 'quentes' ? local.lista : b.dataset.ir);
$('#abrir-conta').onclick = () => { if (corpo.classList.contains('conta-aberta')) fecharConta(); else ir('conta'); };
function fecharConta() { corpo.classList.remove('conta-aberta'); guardarVolta(); }
for (const b of $$('.modo')) b.onclick = () => ir('saldos');
for (const b of $$('.ver-conta')) b.onclick = () => ir('conta');
$('#escolher-moeda').onclick = trocarMoeda;
// Tocar fora do bilhete fecha-o, e o toque acaba aí: senão, o clique que vem a seguir ia carregar no que estava por baixo
document.addEventListener('pointerdown', (e) => {
  if (e.target !== corpo || !corpo.classList.contains('ordem-aberta')) return;
  const engolir = (c) => { c.stopPropagation(); c.preventDefault(); }, acabou = () => setTimeout(() => removeEventListener('click', engolir, true), 60);
  addEventListener('click', engolir, { capture: true, once: true }); // só o deste toque: um segundo toque logo a seguir já conta
  for (const fim of ['pointerup', 'pointercancel']) addEventListener(fim, acabou, { once: true });
  esconderOrdem();
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#caixa').open && !troca.open) { if (desenhos.modo) { /* o Esc é para largar o desenho */ } else if (grafico.maximo) grafico.maximizar(); else if (inteiro() && !document.fullscreenElement) ecraInteiro(false); fecharConta(); }
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !troca.open && ecra() !== 'resultados') { e.preventDefault(); trocarMoeda(); }
});

// ---------- Topo ----------
let precoAtual = NaN, estadoGrafico = '';
const tPreco = $('#t-preco'), tVar = $('#t-var'), tVol = $('#t-vol');
tVar.title = 'Nas últimas 24 horas';
// O pedido das velas sai logo que se carrega, sem esperar que o botão se levante. Numa lista, só com o rato: um dedo pode estar só a deslizar.
document.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  const tf = e.target.closest?.('#tempos [data-tf]')?.dataset.tf, moeda = e.pointerType === 'mouse' && e.target.closest?.('[data-abre]')?.dataset.abre;
  if (tf) grafico.adiantar(local.moeda, tf); else if (moeda) grafico.adiantar(moeda, local.tf);
}, { passive: true });
for (const t of TEMPOS) $('#tempos').append(el('button', { role: 'radio', dataset: { tf: t.id }, onclick: () => mudarTempo(t.id) }, t.nome));

function topo() {
  por($('#t-moeda'), local.moeda); por($('#g-moeda b'), local.moeda);
  const m = moedas.get(local.moeda), px = Number.isFinite(precoAtual) ? precoAtual : m?.px;
  por(tPreco, preco(px, grafico?.velas.length ? grafico.casas : undefined));
  const parado = !(estadoGrafico === 'ligado' || !estadoGrafico);
  porAtributo(tPreco, 'title', parado ? 'Preço parado: a ligação está a recompor-se' : '');
  // A lista traz a variação de 24 h; com o preço de há 24 h acompanha-se em direto
  const v = m?.px ? px / (m.px / (1 + m.var24)) - 1 : NaN;
  por(tVar, Number.isFinite(v) ? pctSinal(v) : ''); porClasse(tVar, v >= 0 ? 'long' : 'short');
  porClasse(tPreco, `${Number.isFinite(v) ? tVar.className : ''}${parado ? ' parado' : ''}`); // o preço tem a cor do dia, como nas corretoras
  const vol = m?.vol > 0 ? `${curto(m.vol)}\u202f$` : '';
  por(tVol, vol);
  // O preço só vai no título com a app fora da vista, para se ver no separador. À vista o título não pode mexer: o Chrome não aceita cliques nos pedidos
  // dele (o Permitir, por exemplo) enquanto a barra da janela muda, e numa moeda rápida nunca aceitava
  const titulo = `${local.moeda}${document.hidden ? ` ${tPreco.textContent}` : ''} | Futures Cockpit`;
  if (document.title !== titulo) document.title = titulo;
  for (const b of $('#tempos').children) porAtributo(b, 'aria-checked', b.dataset.tf === local.tf);
}
function modo() {
  const real = contas.real(), ps = contas.posicoes(), { erro } = srv.servidor, total = dolar(contas.total());
  for (const b of $$('.modo')) {
    if (!b.firstElementChild) b.replaceChildren(el('b'), el('span'));
    const [quanto, qual] = b.children;
    por(quanto, total); por(qual, !real ? 'Simulada' : erro ? 'Servidor sem resposta' : 'Real'); porClasse(qual, !real ? '' : erro ? 'alerta' : 'viva');
  }
  corpo.classList.toggle('real', real);
  const n = $('#n-pos'); n.hidden = !ps.length; por(n, String(ps.length));
}

// ---------- Gráfico ----------
let rascunho = [], bilhete = null, linhasPostas = '', avisoRede = '';
// O que se vê no gráfico: na aba Gráfico, só as velas; na aba Indicadores, só o escolhido
const vista = () => (ecra() === 'indicadores' ? { ...estado.prefs.aba, maximiza: true, peso: $('#tela').clientHeight < 320 ? 0.3 : 0.5 } : { preco: true }); // num ecrã baixo, as velas cedem altura aos indicadores
const AVISOS = { erro: 'Não consegui carregar as velas. Vou tentar outra vez daqui a pouco.', 'sem grafico': 'Não há dados desta moeda nas fontes que a app usa.' };
function avisoGrafico() {
  const a = $('#g-aviso'), v = vista();
  a.textContent = avisoRede || AVISOS[estadoGrafico] || (v.preco || v.rsi || v.cvd || v.oi || v.liq ? '' : 'Escolhe em cima o que queres ver.');
  a.hidden = !a.textContent;
}
const grafico = new Grafico($('#tela'), {
  prefs: () => estado.prefs, vista,
  // Ao trocar de moeda, ainda pode chegar um último preço da anterior: não é o desta
  aoPreco: (p) => { if (grafico.moeda !== local.moeda) return; precoAtual = p; topo(); ordemLenta(); },
  // Diz-se a cada preço que chega. Enquanto as velas não vêm, as que lá estão (da moeda ou do tempo de antes) apagam-se.
  aoEstado: (e) => { if (e === estadoGrafico) return; estadoGrafico = e; $('#tela').classList.toggle('a-espera', e === 'a carregar' || e === 'erro'); avisoGrafico(); topo(); },
  aoAfastar: (x) => { $('#g-agora').hidden = !x; },
  ajustar: (q) => ajustarIndicador(q),
  aoMaximizar: () => { montarGrafico(); guardarVolta(); },
});
$('#g-agora').onclick = () => grafico.aoPresente();
const pegas = new Pegas(grafico); // etiquetas para arrastar o stop e o alvo das posições abertas
// Com um indicador maximizado também não há velas à vista: as ferramentas de desenhar escondem-se
function montarGrafico() { grafico.montar(); corpo.classList.toggle('sem-velas', !grafico.paineis.includes('preco')); linhas(); avisoGrafico(); }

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
const VER = [['rsi', 'RSI', 'RSI: força do movimento, de 0 a 100'], ['cvd', 'CVD', 'CVD: comprado a mercado menos vendido a mercado, somado'], ['oi', 'OI', 'Open interest: contratos abertos'], ['liq', 'Liq', 'Liquidações: posições que as bolsas fecharam à força'], ['preco', 'Gráfico', 'As velas']];
for (const [q, nome, title] of VER) {
  $('#g-ver').append(el('button.ver', { dataset: { q }, title, onclick: () => { mudarPrefs({ aba: { ...estado.prefs.aba, [q]: !estado.prefs.aba[q] } }); if (grafico.maximo) grafico.maximizar(); else montarGrafico(); } }, nome));
}
function botoesVer() { for (const b of $$('#g-ver button')) b.setAttribute('aria-pressed', String(!!estado.prefs.aba[b.dataset.q])); }
botoesVer();

function linhas() {
  const l = [];
  if (ecra() !== 'indicadores') for (const p of contas.posicoes()) {
    if (p.moeda !== local.moeda) continue;
    l.push({ preco: p.entrada, cor: 'texto-2', texto: `${p.lado === 'long' ? 'Long' : 'Short'} ${nomeCorretora(p.corretora)}` }, { preco: p.stop, cor: 'short', texto: 'Stop' }, { preco: p.alvo, cor: 'long', texto: 'Alvo' }, { preco: contas.liquidacao(p), cor: 'short', texto: 'Liquidação', tracejada: true, solta: true });
  }
  if (ecra() !== 'indicadores') {
    const NOME = { fecho: ['Alvo parcial', 'long'], stop: ['Stop parcial', 'short'] };
    for (const o of contas.ordens()) if (o.moeda === local.moeda) { const [texto, cor] = NOME[o.tipo] || [`Ordem ${o.lado}`, 'texto-2']; l.push({ preco: o.preco, cor, texto, tracejada: true }); }
    l.push(...rascunho);
  }
  const s = JSON.stringify(l);
  if (s !== linhasPostas) { linhasPostas = s; grafico.porLinhas(l); }
  pegas.desenhar(ecra() !== 'indicadores', bilhete);
}
// O que o bilhete e as posições podem pedir ao gráfico
const noGrafico = {
  rascunho(l, b) { rascunho = l; bilhete = b || null; linhas(); },
  async pedirPreco(texto) {
    const tinha = corpo.classList.contains('ordem-aberta');
    corpo.classList.remove('ordem-aberta'); ordemSuspensa = tinha;
    if (ecra() !== 'grafico') ir('grafico');
    desenhos.largar(); ecraInteiro(false);
    faixa(texto, [botaoIcone('fechar', 'Cancelar', () => grafico.aEscolher?.(null))], 'a-fazer');
    const espera = grafico.escolherPreco();
    guardarVolta(); // o botão de voltar cancela a escolha
    const p = await espera;
    faixa(null);
    if (tinha) corpo.classList.add('ordem-aberta');
    ordemSuspensa = false; guardarVolta();
    return p;
  },
};
const NOMES_FONTE_RSI = { c: 'Fecho', o: 'Abertura', h: 'Máximo', l: 'Mínimo', hl2: '(Máximo + Mínimo) / 2', hlc3: '(Máximo + Mínimo + Fecho) / 3', ohlc4: '(Abertura + Máximo + Mínimo + Fecho) / 4' };
// Os ajustes de um indicador, abertos pela roda dentada que ele tem na legenda
function ajustarIndicador(q) {
  const p = estado.prefs, d = p.div;
  const numero = (rotulo, valor, min, max) => {
    const i = el('input', { type: 'text', inputmode: 'numeric', value: String(valor), 'aria-label': rotulo });
    return { el: el('label.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada', {}, i)), ler: () => { const x = Math.round(lerNumero(i.value)); return Number.isFinite(x) ? limitar(x, min, max) : valor; } };
  };
  const escolha = (nome, opcoes, atual) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome }), marcar = () => { for (const b of s.children) b.setAttribute('aria-checked', String(b.dataset.q === s.valor)); };
    s.valor = atual;
    for (const [k, t] of opcoes) s.append(el('button', { type: 'button', role: 'radio', dataset: { q: k }, onclick: () => { s.valor = k; marcar(); } }, t));
    marcar(); return s;
  };
  const caixinha = (texto, ligada) => { const i = el('input', { type: 'checkbox', checked: ligada }); return { el: el('label.escolha', {}, i, texto), i }; };
  // Cada indicador: [título da janela, o que lá aparece, como se lê o que ficou escolhido]
  const QUAL = {
    rsi() {
      const campo = (rotulo, k, min, max) => ({ k, ...numero(rotulo, p[k], min, max) });
      const cs = [campo('Período', 'rsi', 2, 200), campo('Linha de cima', 'sobrecompra', 51, 99), campo('Linha de baixo', 'sobrevenda', 1, 49)];
      const fonte = el('select', { 'aria-label': 'Preço de que se faz o RSI' }, ...Object.keys(FONTES_RSI).map((k) => el('option', { value: k, selected: k === p.rsiFonte }, NOMES_FONTE_RSI[k])));
      // Divergências: os mesmos valores do "RSI Divergence Indicator" do TradingView
      const dv = { esq: numero('À esquerda', d.esq, 1, 50), dir: numero('À direita', d.dir, 1, 50), min: numero('No mínimo', d.min, 0, 500), max: numero('No máximo', d.max, 1, 500) };
      const tipos = { bull: caixinha('Bullish', d.bull), bullEscondida: caixinha('Bullish escondida', d.bullEscondida), bear: caixinha('Bearish', d.bear), bearEscondida: caixinha('Bearish escondida', d.bearEscondida) };
      return ['RSI', [
        el('div.campo', {}, el('div.linha-3', {}, ...cs.map((c) => c.el)), el('label.campo', {}, el('span.rotulo', {}, 'Feito com o preço de'), el('div.entrada.com-lista', {}, fonte))),
        el('div.campo', {}, el('h3', {}, 'Divergências'),
          el('span.rotulo', {}, 'Velas de cada lado de um pivot'), el('div.linha-2', {}, dv.esq.el, dv.dir.el),
          el('span.rotulo', {}, 'Velas entre os dois pivots'), el('div.linha-2', {}, dv.min.el, dv.max.el),
          el('span.rotulo', {}, 'Desenhar'), el('div.linha-2', {}, ...Object.values(tipos).map((c) => c.el)),
          el('small.s', {}, 'Ligam dois pivots do RSI quando o preço faz um novo extremo e o RSI não o acompanha: bullish nos fundos (aviso de subida), bearish nos topos (aviso de descida). As escondidas são o contrário e apontam para a continuação. Seguem as regras do bot de 15 minutos. Um pivot só fica confirmado depois de fecharem as velas à direita dele.')),
      ], () => { const min = dv.min.ler(); return { ...Object.fromEntries(cs.map((c) => [c.k, c.ler()])), rsiFonte: fonte.value, div: { esq: dv.esq.ler(), dir: dv.dir.ler(), min, max: Math.max(min, dv.max.ler()), ...Object.fromEntries(Object.entries(tipos).map(([k, c]) => [k, c.i.checked])) } }; }];
    },
    cvd() {
      const zero = escolha('Quando o CVD volta a zero', [['nunca', 'Nunca'], ['dia', 'Todos os dias']], p.cvd);
      return ['CVD', [el('div.campo', {}, el('span.rotulo', {}, 'Volta a zero'), zero, el('small.s', {}, 'O CVD soma o que foi comprado a mercado menos o que foi vendido a mercado. “Todos os dias” recomeça à meia-noite UTC.'))], () => ({ cvd: zero.valor })];
    },
    oi() {
      const so = escolha('Bolsas do open interest', [['todas', 'Binance, Bybit e Gate'], ['binance', 'Só a Binance']], p.oi.so), em = escolha('Unidade do open interest', [['moeda', 'Moedas'], ['dolar', 'Dólares']], p.oi.em);
      return ['Open interest', [el('div.campo', {}, el('span.rotulo', {}, 'Somar'), so, el('span.rotulo', {}, 'Mostrar em'), em, el('small.s', {}, 'São os contratos abertos neste momento. Se sobe, está a entrar dinheiro novo em posições; se desce, estão a fechar-se. Recua no gráfico para ver o que é mais antigo: na Binance vai até ao fim de 2021 (na BTC, a setembro de 2020). A Gate só guarda 180 dias; para trás, conta-se o peso que ela tinha.'))], () => ({ oi: { so: so.valor, em: em.valor } })];
    },
    liq() {
      const so = escolha('Bolsas das liquidações', [['todas', 'Todas'], ['binance', 'Só a Binance']], p.liq.so);
      return ['Liquidações', [el('div.campo', {}, el('span.rotulo', {}, 'Somar'), so, el('small.s', {}, 'São as posições que as bolsas fecharam à força, em dólares: shorts liquidados a verde, para cima; longs liquidados a vermelho, para baixo. “Todas” são as que as publicam: Binance, Bybit, OKX e Gate. A Binance e a Bybit só as dão em direto, por isso só contam enquanto tiveres a app aberta nesta moeda. Para trás há o que a Gate e a OKX guardam, em barras mais apagadas. A Binance só publica a maior liquidação de cada segundo: numa cascata, o total fica abaixo do real.'))], () => ({ liq: { so: so.valor } })];
    },
  };
  if (!QUAL[q]) return;
  const [titulo, corpo, ler] = QUAL[q]();
  caixa.abrir(titulo, corpo, [['Cancelar'], ['Guardar', () => { mudarPrefs(ler()); montarGrafico(); }]]);
}

// Abre a mesma moeda e o mesmo tempo no teu TradingView
const TV = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '12h': '720', '1d': 'D', '1w': 'W' };
function ligacaoTradingView() {
  const f = fonteDe(local.moeda);
  if (!f) return null;
  const s = f.fonte === 'futuros' ? `BINANCE:${f.s}.P` : f.fonte === 'vista' ? `BINANCE:${f.s}` : `HYPERLIQUID:${f.s.toUpperCase()}USDC.P`;
  return { nome: `${local.moeda} em ${tempo(local.tf).nome}`, url: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s)}&interval=${TV[local.tf]}` };
}

// ---------- Moeda e tempo ----------
const deOnde = (m) => { const f = fonteDe(m); return f ? `${f.fonte}|${f.s}|${f.e}` : ''; };
let abertaDe = null; // de que bolsa são as velas que se pediram
async function mudarMoeda(m) {
  local.moeda = m; gravarLocal(); precoAtual = NaN; guardarVolta();
  topo(); ecras.moedas.desenhar(); linhas(); guardarLiquidacoes();
  await garantirMoeda(m);
  if (m !== local.moeda) return;
  const f = fonteDe(m);
  if (f) { local.fonte = { moeda: m, [f.fonte]: { s: f.s, e: f.e, passo: f.passo } }; gravarLocal(); }
  ordem.mudarMoeda(m); vigiarFunding();
  abertaDe = m + deOnde(m); grafico.abrir(m, local.tf);
}
function mudarTempo(tf) { local.tf = tf; gravarLocal(); topo(); grafico.abrir(local.moeda, tf); }

// O stop e o alvo de uma ordem, por palavras
function dizerSaidas(o) {
  const de = (que, cheio) => { const ps = (o.partes || []).filter((x) => x.que === que); return [...ps.map((x) => `${pct(x.parte, 0)} a ${preco(x.preco)}`), cheio && `${ps.length ? 'o resto a ' : ''}${preco(cheio)}`].filter(Boolean).join(', '); };
  const s = de('stop', o.stop), a = de('alvo', o.alvo);
  return `${s ? `Stop: ${s}` : 'Sem stop'}${a ? `. Alvo: ${a}` : ''}`;
}

// ---------- Ecrãs ----------
const ecras = {};
const ordem = ecraOrdem($('#ordem'), {
  grafico: noGrafico, precoAtual: () => precoAtual, esconder: () => esconderOrdem(),
  usar: (id, moeda) => usarCorretora(caixa, id, moeda, () => ordem.reiniciar()), transferir: (pedido) => irSaldos(pedido),
  confirmar: (o, px) => caixa.perguntar(`${o.tipo === 'limite' ? 'Pôr ordem' : 'Abrir'} ${o.lado} em ${o.moeda}`,
    `${dolar(o.valor)} a ${o.alav}x na ${nomeCorretora(o.corretora)}, ${o.tipo === 'limite' ? `a ${preco(o.preco)}` : `perto de ${preco(px)}`}. ${dizerSaidas(o)}. ${o.tipo === 'limite' && (o.stop || o.alvo) && o.corretora !== 'hyperliquid' ? `Só vão para a ${nomeCorretora(o.corretora)} quando a ordem executar, e é o servidor que os põe: tem de estar ligado nessa altura. ` : ''}${contas.quemPaga(o.corretora)}`, 'Enviar a ordem', o.lado === 'long' ? 'cta.long' : 'cta.short'),
  abriu: (o, x) => {
    aviso(o.tipo === 'limite' && !x?.eventos ? `Ordem ${o.lado} de ${o.moeda} posta a ${preco(o.preco)} na ${nomeCorretora(o.corretora)}.` : `${o.moeda} ${o.lado} aberto a ${preco(x?.eventos?.at(-1)?.preco ?? x?.entrada ?? precoAtual)} na ${nomeCorretora(o.corretora)}.`, 'bom');
    if (x?.aviso) caixa.abrir('Falta proteger a posição', [el('p.nota', {}, x.aviso)], [['Já vi']]);
    esconderOrdem();
  },
});
ecras.moedas = ecraMoedas($('#moedas'), { escolher: (m) => mudarMoeda(m) });
// Escolher na janela mantém a aba, se nela se vê a moeda; nas outras vai para o gráfico
ecras.troca = ecraMoedas($('#troca-lista'), { escolher: (m) => { troca.close(); if (!['grafico', 'indicadores'].includes(ecra())) ir('grafico'); if (m !== local.moeda) mudarMoeda(m); } });
ecras.posicoes = ecraPosicoes($('#posicoes'), { caixa, ligarConta: () => ecras.conta.ligarEste(), grafico: noGrafico, verMoeda: (m) => { ir('grafico'); if (m !== local.moeda) mudarMoeda(m); }, verResultados: () => ir('resultados') });
ecras.resultados = ecraResultados($('#resultados'), { prefs: () => estado.prefs, mudou: guardarVolta, verPosicoes: (aba) => { ecras.posicoes.abrir(aba); ir('posicoes'); } });
ecras.conta = ecraConta($('#conta'), { caixa, versao: VERSAO, tradingView: ligacaoTradingView, verSaldos: irSaldos, fecharPainel: fecharConta, mudouModo });
function mudouModo() { contas.marcas.clear(); ecras.posicoes.desenhar(); ecras.resultados.mostrar(); ordem.reiniciar(); vigiar(); tudo(); if (contas.real()) srv.lerContas(); }
mudouLigacao.ouvir((qual) => { if (qual === 'servidor') mudouModo(); }); // noutra janela deste browser
for (const b of $$('#g-abrir .cta')) b.onclick = () => abrirOrdem(b.dataset.lado);

// As contas do bilhete são refeitas no máximo quatro vezes por segundo
let agendado = false;
function ordemLenta() { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; if (ordemVisivel()) ordem.atualizar(); }, 250); }

// ---------- Vigiar posições e ordens ----------
let pararMarcas = () => {}, vigiados = '';
const FEITO = {
  stop: (p) => [`${p.moeda}: saiu no stop a ${preco(p.saida)}.`, 'mau'], alvo: (p) => [`${p.moeda}: chegou ao alvo, a ${preco(p.saida)}.`, 'bom'],
  liquidada: (p) => [`${p.moeda}: posição liquidada, a margem perdeu-se.`, 'mau'], limite: (p) => [`${p.moeda}: ordem ${p.lado} executada a ${preco(p.entrada)}.`, 'bom'],
  // Um alvo ou um stop parcial: fechou uma parte, ou o que ainda restava
  fecho: (p) => parte(p, 'alvo'), stopParte: (p) => parte(p, 'stop'),
};
function parte(p, onde) { const u = p.eventos.at(-1), deu = contas.resultadoDe(p, u.preco, u.qtd, onde === 'alvo'); return [`${p.moeda}: fechou ${p.qtd > 0 ? pct(u.qtd / (u.qtd + p.qtd), 0) : 'o que restava'} no ${onde}, a ${preco(u.preco)}, ${dolarSinal(deu)}.`, deu >= 0 ? 'bom' : 'mau']; }
const contar = (feito, sufixo = '') => { for (const f of feito) { const [t, c] = FEITO[f.que](f.p); aviso(t + sufixo, c); } };

const vigia = criarVigia({ contar, mudou: () => numeros() });
function vigiar() {
  const pares = [...new Set([...contas.posicoes(), ...contas.ordens()].map((x) => `${x.corretora}|${x.moeda}`))].sort();
  const s = pares.join();
  if (s === vigiados) return;
  vigiados = s; pararMarcas();
  for (const k of [...contas.marcas.keys()]) if (!pares.includes(k)) contas.marcas.delete(k);
  pararMarcas = seguirMarcas(pares.map((x) => x.split('|')), vigia.chegou);
}
// As liquidações das moedas em que há posições abertas também se vão ouvindo e guardando, mesmo com o gráfico noutra moeda: assim, o gráfico
// do trade já as tem quando ele fechar. A da moeda à vista já se segue no gráfico, se o indicador estiver ligado.
const aGuardar = new Map();
function guardarLiquidacoes() {
  const quer = podeGravar() ? [...new Set(contas.posicoes().map((p) => p.moeda))].filter((m) => m !== local.moeda || !estado.prefs.aba.liq).slice(0, 4) : [];
  for (const [m, l] of aGuardar) if (!quer.includes(m)) { l.parar(); aGuardar.delete(m); }
  for (const m of quer) if (!aGuardar.has(m)) { const l = new Liquidacoes(m, { bolsas: GRAVAM, guarda: true }); aGuardar.set(m, l); l.seguir(); l.historiaOkx(Date.now() - 864e5).catch(() => {}); } // a OKX ainda tem as do último dia
}
// Grava-se de minuto a minuto; ao esconder ou fechar a app, grava-se já o que falta
function gravarLiquidacoes() { grafico.liq?.guardar(); for (const l of aGuardar.values()) l.guardar(); }
addEventListener('pagehide', gravarLiquidacoes);

let aNumerar = false;
function numeros() { if (aNumerar) return; aNumerar = true; requestAnimationFrame(() => { aNumerar = false; ecras.posicoes.numeros(); if (ecra() === 'resultados') ecras.resultados.numeros(); saldosFeito?.numeros(); modo(); }); }
// Vigiar vem primeiro, e um erro a desenhar não pode deixar as posições sem ninguém a olhar
function tudo() { for (const f of [vigiar, modo, linhas, guardarLiquidacoes, alarmes]) { try { f(); } catch (e) { console.error(e); } } }
mudou.ouvir((origem) => { if (origem === 'desenho' || origem === 'visto') return; tudo(); ordemLenta(); botoesVer(); if (origem === 'sync') montarGrafico(); });
srv.servidor.mudou.ouvir(tudo);

// ---------- Alarmes ----------
// Uma linha no topo da app, só quando há alguma coisa que pode custar dinheiro: não se consegue guardar, uma posição ficou sem o stop, uma
// corretora deixou de mandar preços, o servidor não responde. Mostra-se só o mais grave.
const barra = $('#alarme'), eLista = (v) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} e ${v.at(-1)}` : v[0]);
function queAlarme() {
  if (semGuardar.aviso) return [semGuardar.aviso];
  const ps = contas.posicoes();
  if (contas.real()) {
    const { falta, erros, velhas } = srv.servidor.contas, nas = (ids) => ids.filter((id) => ps.some((p) => p.corretora === id)), sites = (ids) => ids.map((id) => [nomeCorretora(id), sitio(id)?.site]);
    if (falta[0]) { const x = falta[0]; return [`${x.moeda} na ${nomeCorretora(x.corretora)} está sem ${x.stop ? `o stop (${preco(x.stop)})` : `o alvo (${preco(x.alvo)})`}. O servidor está a tentar pô-lo. ${x.erro || ''}`, sites([x.corretora])]; }
    if (srv.servidor.erro && ps.length) return [`${srv.servidor.erro} Os stops que já estão nas corretoras continuam lá. Se precisares de fechar já, fá-lo no site:`, sites(nas([...new Set(ps.map((p) => p.corretora))]))];
    const [mau] = Object.keys(erros);
    if (mau) { const ha = horaCerta() - velhas[mau]; return [`O servidor não consegue falar com a ${nomeCorretora(mau)}. O que vês dela é de há ${ha < 60000 ? 'menos de um minuto' : duracao(ha)}.`, sites([mau])]; }
    const sem = ps.find((p) => p.perdeu), curto = ps.find((p) => p.cobre < 0.99);
    if (sem) return [`O stop de ${sem.moeda} na ${nomeCorretora(sem.corretora)} (${preco(sem.perdeu)}) já não está lá. Se não foste tu a tirá-lo, põe-no outra vez.`];
    if (curto) return [`O stop de ${curto.moeda} na ${nomeCorretora(curto.corretora)} só fecha ${pct(curto.cobre, 0)} da posição, que entretanto cresceu. Guarda-o outra vez para fechar tudo.`];
    return [''];
  }
  const [estranho] = [...vigia.estranhos.keys()].map((k) => k.split('|')), parados = [...new Set(ps.filter((p) => contas.parado(p) > 60).map((p) => nomeCorretora(p.corretora)))];
  if (estranho) return [`O preço de ${estranho[1]} na ${nomeCorretora(estranho[0])} não bate certo com o das outras bolsas. Enquanto for assim, não mexo nessa posição.`];
  if (parados.length) return [`${navigator.onLine ? `Sem preços da ${eLista(parados)}` : 'Sem internet'}. Quando ${navigator.onLine ? 'voltarem' : 'voltar'}, vejo o que aconteceu entretanto às posições.`];
  return [''];
}
let alarmeDito = '';
function alarmes() {
  const [texto, sites = []] = queAlarme(), s = texto + sites;
  if (s === alarmeDito) return;
  alarmeDito = s; barra.hidden = !texto;
  barra.replaceChildren(texto.trim(), ...sites.filter(([, u]) => u).flatMap(([nome, href]) => [' ', el('a', { href, target: '_blank', rel: 'noopener' }, nome)]));
}
// O que o servidor fez sozinho (pôr um stop que tinha falhado, fechar uma posição que já o tinha passado). Diz-se uma vez, numa janela: num aviso
// que passa, podia não se dar por ele.
function avisosDoServidor() {
  const novos = contas.real() ? srv.servidor.contas.avisos.filter((a) => a.t > (local.avisado || 0)) : [];
  if (!novos.length || $('#caixa').open || document.hidden) return;
  local.avisado = Math.max(...novos.map((a) => a.t)); gravarLocal();
  caixa.abrir('O servidor fez isto sozinho', novos.map((a) => el('p', {}, el('span.s', {}, `${diaHora(a.t)}  `), a.texto)), [['Já vi']]);
}
srv.servidor.mudou.ouvir(avisosDoServidor);
semGuardar.mudou.ouvir(alarmes);
setInterval(() => { conferirHora(); vigia.rondar(); numeros(); alarmes(); }, 10000);
const contarFunding = () => { if (!contas.real()) acertarFunding((p) => contas.marca(p)).catch((e) => console.warn(e)); };
setInterval(contarFunding, 60000);
mudouHora.ouvir((d) => { if (Math.abs(d) > 120000) aviso(`O relógio deste dispositivo está ${d > 0 ? 'atrasado' : 'adiantado'} ${duracao(Math.abs(d))}. A app já conta com isso, mas convém acertá-lo.`); });

// ---------- Arranque ----------
function mudouLargura() {
  corpo.classList.remove('conta-aberta', 'ordem-aberta', 'trade-aberto');
  const antes = ecra();
  if (largo.matches && !ABAS.includes(antes)) corpo.dataset.ecra = 'grafico';
  mudouEcra(antes); guardarVolta(); ecras.moedas.desenhar();
}
largo.addEventListener('change', mudouLargura);
document.addEventListener('visibilitychange', () => {
  topo(); // o título muda conforme se está a ver a app ou não
  vigiarFunding(); verListas(); verBot();
  ordem.mostrar(!document.hidden && ordemVisivel()); // escondida, a app não segue os livros de ordens
  if (document.hidden) return gravarLiquidacoes();
  acordarCorretoras(); vigia.voltar();
  for (const l of aGuardar.values()) l.acordar();
  grafico.acordar(); refrescarLista().catch(() => {}); if (contas.real()) srv.lerContas();
});
addEventListener('online', () => { acordarCorretoras(); vigia.voltar(); grafico.acordar(); alarmes(); });
addEventListener('offline', () => alarmes());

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
  if (abertaDe !== local.moeda + deOnde(local.moeda)) await mudarMoeda(local.moeda); // o gráfico ainda não abriu, ou a moeda passou a vir de outra bolsa
  vigiarFunding(); tudo();
}

// Ligação à mesma conta, vinda de outro dispositivo (#ligar=…). Sai logo do endereço, porque traz a chave do repositório.
function verLigacao() {
  if (!location.hash.startsWith('#ligar=')) return;
  const l = lerLigacao(location.hash);
  history.replaceState(history.state, '', location.pathname);
  if (l) ecras.conta.ligarCom(l); else aviso('Essa ligação não está completa. Copia-a outra vez no outro dispositivo.', 'erro');
}
addEventListener('hashchange', verLigacao);

topo(); modo(); mudouLargura(); barraInstalar($('#instalar'), caixa); lembrarInstalar(caixa); verLigacao();
(async () => {
  document.documentElement.dataset.pronta = '1'; // ver arranque.js: a app abriu
  // Já se sabe de onde vem a moeda da última vez: pedem-se as velas dela antes de mais nada, sem esperar pela lista das moedas todas
  lembrar(local.fonte);
  if (deOnde(local.moeda)) { abertaDe = local.moeda + deOnde(local.moeda); grafico.abrir(local.moeda, local.tf); }
  // Sem a lista de mercados não se sabe pedir preços a nenhuma corretora: insiste-se até ela vir
  for (let n = 0; ; n++) { try { await carregarMercados(); break; } catch (e) { console.warn('mercados', e); await dormir(Math.min(10000, 1000 * 2 ** n)); } }
  await juntarCopia();
  vigiar();
  for (const f of [ordem.reiniciar, ecras.conta.desenhar, ecras.moedas.desenhar, tudo]) { try { f(); } catch (e) { console.error(e); } }
  conferirHora();
  iniciarSync(aviso); // antes de se ver o que aconteceu às posições: os outros dispositivos podem ter feito alguma coisa
  vigia.voltar(); setTimeout(abriu, 3000); setTimeout(contarFunding, 12000);
  if (contas.posicoes().length || contas.ordens().length) navigator.storage?.persist?.().catch(() => {}); // que o browser não apague isto quando lhe faltar espaço
  if (abertaDe) ordem.mudarMoeda(local.moeda);
  comecar();
  setInterval(() => { if (!document.hidden && ultimaLista) refrescarLista().catch(() => {}); }, 60000);
  setInterval(() => { if (!document.hidden && contas.real()) srv.lerContas(); }, 5000);
  if (srv.configurado()) { await srv.atualizarInfo(); if (contas.real()) await srv.lerContas(); }
})();

// Recarregar a app a meio disto perdia o que se está a fazer
iniciarAtualizacoes(VERSAO, () => corpo.classList.contains('ordem-aberta') || $('#caixa').open || troca.open || inteiro() || !!desenhos.modo || !!grafico.aEscolher || !!pegas.arrasto || ordem.aMeio()
  || !!document.activeElement?.matches('input:not([type=checkbox], [type=radio], [type=range]), textarea'));
