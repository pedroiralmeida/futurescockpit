// O que fica guardado. `estado` é o que faz sentido ter igual no telemóvel e no PC (posições e transferências simuladas, favoritas,
// preferências, o que se desenhou nos gráficos, os endereços das wallets) e pode sincronizar-se. `local` é só deste dispositivo: moeda aberta, ligação ao
// servidor e afins.
import { emissor, adiar, dormir } from './util.js';
import { NIVEIS } from './calculos.js';
import { objeto, maisNovo, juntarPosicao, juntarOrdem, umaVezSo, desdeQuando, quais } from './registos.js';
import { guardarCopia, lerCopia } from './copia.js';
import { relogio, agora } from './hora.js';

const CHAVE = 'futurescockpit.estado.v1', CHAVE_LOCAL = 'futurescockpit.local.v1';

export const PREFS = {
  rsi: 14, sobrecompra: 70, sobrevenda: 30, rsiFonte: 'c', // de que preço se faz o RSI: fecho (c), abertura, máximo, mínimo ou médias
  // Divergências do RSI: velas de cada lado de um pivot, velas entre os dois pivots, e que tipos se desenham
  div: { esq: 5, dir: 5, min: 5, max: 60, bull: true, bear: true, bullEscondida: false, bearEscondida: false },
  cvd: 'nunca', // quando volta a zero: 'nunca' ou 'dia'
  oi: { so: 'todas', em: 'moeda' }, // so: 'todas' (Binance, Bybit e Gate) ou 'binance'; em: 'moeda' ou 'dolar'
  liq: { so: 'todas' }, // liquidações: 'todas' (Binance, Bybit, OKX e Gate) ou 'binance'
  aba: { rsi: true, cvd: true, oi: true, liq: true, preco: false }, // o que se vê na aba Indicadores
  iman: true, // o VWAP e o perfil acertam ao topo ou fundo que estiver mesmo ao pé (a Fibonacci acerta sempre)
  fib: { niveis: NIVEIS, direita: true }, vwap: { fonte: 'h' }, perfil: { linhas: 24, zona: 70, poc: true, vah: true, val: true },
  ativas: ['kraken', 'bitstamp', 'hyperliquid'], // no máximo três
  folga: 0.0002, // paga até 0,02% a mais para ficar numa corretora regulada
  alav: 3, risco: 1, // alavancagem e risco por negócio (% do saldo) com que o bilhete abre
  favoritas: ['BTC', 'ETH', 'SOL'],
};
const vazio = () => ({ v: 1, prefs: { ...structuredClone(PREFS), upd: 0 }, desenhos: {}, wallets: {}, sim: { saldos: { kraken: 1000, bitstamp: 1000, hyperliquid: 1000, upd: 0 }, posicoes: {}, ordens: {}, transf: {}, visto: 0, vistos: {} } });

export let estado = vazio();
export let local = {
  moeda: 'BTC', tf: '15m', ecra: 'grafico', lista: 'quentes', modo: 'simulado', visto: 0, vistos: {},
  porRefazer: {}, // o que se fez sem se saber o que o preço tinha feito antes, até haver velas que o digam (ver vigia.js)
  precos: {}, // a que preço estava cada moeda quando se deixou de a ver: 'kraken|BTC' -> [instante, preço] (ver encostadas, em vigia.js)
  fonte: null, // de que bolsa vem a última moeda que se viu no gráfico (ver lembrar, em mercado.js)
  comprar: {}, // em que listas de moedas está ligado o filtro das que se podem comprar (ver ecra-lista.js)
  desvio: 0, // quanto o relógio deste dispositivo está atrasado, em ms (ver relogio.js)
  servidor: { url: '', chave: '', desde: 0 },
  sync: { repo: '', token: '', ultima: 0, erro: '', de: '', desligada: false, calado: false, desde: 0 }, // ver sincronizar.js
};
export const mudou = emissor();
// Contam as vezes que se mexeu em cada grupo de registos da simulação. Quem guarda contas feitas com eles sabe assim se ainda valem (ver conta.js).
export const mexidas = { posicoes: 0, ordens: 0, transf: 0 };
export function porRegisto(grupo, x) { estado.sim[grupo][x.id] = x; mexidas[grupo]++; return x; }

// Um grupo de registos, sem o que nem registo é. O que vier estragado por dentro fica, mas não entra nas contas (ver registos.js).
const grupo = (x) => (objeto(x) ? Object.fromEntries(Object.entries(x).filter(([, v]) => objeto(v))) : {});
// Ninguém viu o que ainda não aconteceu: uma hora no futuro veio de um relógio errado, ou que se acertou com a app aberta (ver relogio.js)
const jaPassou = (t) => Number(t) <= agora() + 60000;
export function completar(e) {
  const b = vazio();
  if (!objeto(e)) return b;
  const prefs = objeto(e.prefs) ? e.prefs : {}, sim = objeto(e.sim) ? e.sim : {};
  return {
    v: 1,
    prefs: { ...b.prefs, ...prefs, ativas: Array.isArray(prefs.ativas) ? prefs.ativas : b.prefs.ativas, favoritas: Array.isArray(prefs.favoritas) ? prefs.favoritas : b.prefs.favoritas,
      ...Object.fromEntries(['oi', 'liq', 'div', 'aba', 'fib', 'vwap', 'perfil'].map((k) => [k, { ...b.prefs[k], ...(prefs[k] || {}) }])) },
    desenhos: grupo(e.desenhos), wallets: grupo(e.wallets),
    sim: { saldos: { ...(objeto(sim.saldos) ? sim.saldos : b.sim.saldos) }, posicoes: grupo(sim.posicoes), ordens: grupo(sim.ordens), transf: grupo(sim.transf),
      // até quando algum dos dispositivos esteve a vigiar as posições: todas (visto) e cada uma ('kraken|BTC')
      visto: jaPassou(sim.visto) ? Number(sim.visto) || 0 : 0, vistos: objeto(sim.vistos) ? Object.fromEntries(Object.entries(sim.vistos).filter(([, t]) => jaPassou(t))) : {} },
  };
}

// Há browsers que não deixam sequer olhar para o localStorage: aí a app funciona, mas nada fica guardado
const tirar = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
let escrito = null; // o que este separador leu ou escreveu pela última vez
export function ler() {
  escrito = tirar(CHAVE);
  try {
    const l = JSON.parse(tirar(CHAVE_LOCAL)) || {};
    local = { ...local, ...l, vistos: objeto(l.vistos) ? l.vistos : {}, porRefazer: objeto(l.porRefazer) ? l.porRefazer : {}, servidor: { ...local.servidor, ...l.servidor }, sync: { ...local.sync, ...l.sync } };
    refazerEra = JSON.stringify(local.porRefazer);
  } catch { /* fica como está */ }
  relogio.desvio = Number(local.desvio) || 0;
  try { estado = completar(JSON.parse(escrito)); } catch { estado = vazio(); } // já com a hora certa: com o relógio atrasado, o que os outros viram há pouco parecia ser do futuro
}
// Ao abrir, junta-se a segunda cópia: não traz nada se estiver tudo bem, e traz as posições de volta se o que estava guardado se perdeu. Há browsers em
// que a base de dados às vezes nunca responde: não se fica à espera dela com posições por vigiar. Se ainda vier, junta-se nessa altura.
let copiaLida = false;
const lerDeLa = () => lerCopia(escrito).then((c) => { copiaLida = true; if (c) receber(c); });
export function juntarCopia(espera = 3000) { return Promise.race([lerDeLa().catch(() => {}), dormir(espera)]); }

// Guardar pode falhar, por o browser não ter espaço ou não deixar. Uma posição que não ficou guardada desaparecia ao fechar a app: diz-se
// logo, e volta-se a tentar até dar. aviso: o que se diz, ou ''.
export const semGuardar = { aviso: '', mudou: emissor() };
const PASSAGEIROS = ['futurescockpit.alta.v1', 'futurescockpit.quentes.v1', 'futurescockpit.binance.v1', 'futurescockpit.funding.v1']; // listas que se vão buscar outra vez: saem primeiro, para dar lugar
let outraVez = null;
function guardar() {
  // Outro separador pode ter escrito sem que este desse por isso (os que estão parados não recebem o aviso): junta-se antes de escrever por cima
  const la = tirar(CHAVE), antes = la !== escrito && la && semHora(estado);
  if (antes) { try { estado = juntar(JSON.parse(la), estado); } catch { /* estava estragado: fica o daqui */ } if (semHora(estado) !== antes) setTimeout(mudou.emitir, 0, 'sync'); } // diz-se: senão ficava no ecrã, e a ser seguida, uma posição que lá já tinha fechado
  const t = JSON.stringify(estado);
  let erro = null;
  try { localStorage.setItem(CHAVE, t); } catch { try { for (const k of PASSAGEIROS) localStorage.removeItem(k); localStorage.setItem(CHAVE, t); } catch (e) { erro = e; } }
  if (!erro) escrito = t;
  copiar(!!erro, t);
  const aviso = erro ? 'Não consigo guardar neste browser: falta espaço, ou ele não deixa. Não feches a app sem libertar espaço, senão perdes o que mudou agora.' : '';
  clearTimeout(outraVez); outraVez = erro ? setTimeout(guardar, 10000) : null; outraVez?.unref?.();
  if (aviso !== semGuardar.aviso) { semGuardar.aviso = aviso; semGuardar.mudou.emitir(); }
}
// Enquanto não se conseguir ler a que lá está, não se escreve por cima: pode ser a única que tem as posições. Se ao abrir a base de dados não respondeu, lê-se agora.
const copiarJa = (texto) => { (copiaLida ? guardarCopia(texto) : lerDeLa().then(() => guardarCopia(JSON.stringify(estado)))).catch(() => { /* sem base de dados: fica só a primeira cópia */ }); };
const copiarLogo = adiar(copiarJa, 2000);
const copiar = (ja, texto) => { if (!globalThis.document) return; if (ja) copiarJa(texto); else copiarLogo(texto); };
export function gravar(origem = 'aqui') { guardar(); mudou.emitir(origem); }
// A hora que se põe num registo quando ele muda. É sempre posterior à da versão que substitui: se o relógio de outro dispositivo
// estiver adiantado, o que se muda aqui a seguir tem de ganhar na mesma.
export const carimbo = (antes) => Math.max(agora(), (antes?.upd || 0) + 1);
// O que há por refazer também é do browser, e não de cada janela: se esta não lhe mexeu desde a última vez que gravou, fica o que a outra lá pôs (ou tirou)
let refazerEra = '{}';
function refazerDoOutro(t) { if (JSON.stringify(local.porRefazer) === refazerEra) try { const x = JSON.parse(t).porRefazer; local.porRefazer = objeto(x) ? x : {}; } catch { /* não há nada guardado */ } refazerEra = JSON.stringify(local.porRefazer); }
const gravarJa = () => { const la = tirar(CHAVE_LOCAL); ligacoesDoOutro(la); refazerDoOutro(la); try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(local)); } catch (e) { console.warn(e); } };
export const gravarLocal = adiar(gravarJa, 150);
globalThis.addEventListener?.('pagehide', gravarJa);

// As ligações ao GitHub e ao servidor são deste browser, e não de cada janela dele: a app instalada e um separador do Chrome guardam no mesmo sítio. Quem
// muda uma ligação põe-lhe a hora (desde), e as outras janelas passam a usar a mais recente. Sem isto, a app que já estava aberta apagava a ligação que
// se tinha acabado de fazer no Chrome, ao ler o código com o telemóvel.
export const mudouLigacao = emissor();
export function porLigacao(qual, x) { local[qual] = { ...x, desde: Math.max(Date.now(), (local[qual].desde || 0) + 1) }; gravarJa(); }
function ligacoesDoOutro(t) {
  let l;
  try { l = JSON.parse(t); } catch { return; }
  for (const qual of ['sync', 'servidor']) if (objeto(l?.[qual]) && (l[qual].desde || 0) > (local[qual].desde || 0)) { local[qual] = l[qual]; mudouLigacao.emitir(qual); }
}

export function mudarPrefs(p) {
  estado.prefs = { ...estado.prefs, ...p, upd: carimbo(estado.prefs) };
  gravar();
}
export function mudarSaldos(s) {
  estado.sim.saldos = { ...estado.sim.saldos, ...s, upd: carimbo(estado.sim.saldos) };
  gravar();
}
// O que se desenhou num gráfico. Apagar deixa só uma marca, para a sincronização não o trazer de volta de outro dispositivo.
export const desenhosDe = (moeda) => Object.values(estado.desenhos).filter((d) => d.moeda === moeda && !d.apagado);
export function guardarDesenho(d) { estado.desenhos[d.id] = { ...d, upd: carimbo(estado.desenhos[d.id]) }; gravar('desenho'); }
export function apagarDesenho(id) { estado.desenhos[id] = { id, apagado: true, upd: carimbo(estado.desenhos[id]) }; gravar('desenho'); }

export function recomecarSimulacao(saldos) {
  // Não se apagam registos: marcam-se como anulados, para a sincronização não os trazer de volta de outro dispositivo
  for (const g of ['posicoes', 'ordens', 'transf']) for (const [id, x] of Object.entries(estado.sim[g])) porRegisto(g, { id, anulada: true, upd: carimbo(x) });
  estado.sim.saldos = { ...saldos, upd: carimbo(estado.sim.saldos) };
  gravar();
}

// Até quando se viu uma moeda (vistos) só vale para o que quem a esteve a ver já sabia. Um stop novo, ou uma ordem, que esse lado ainda não conhecesse, ninguém o vigiou desde que
// foi posto: daí para a frente volta a ser preciso ver as velas. sabia e fica: as posições e as ordens dele, e as que resultam de juntar os dois.
const oQueSeVigia = (x) => x && JSON.stringify([x.estado, x.stop, x.alvo, x.preco]), porVigiar = (x) => ['aberta', 'pendente', 'fecho', 'stop'].includes(x.estado);
function vistosPor(vistos, sabia, fica) {
  const v = { ...vistos };
  for (const g of ['posicoes', 'ordens']) for (const x of Object.values(fica[g])) {
    const k = `${x.corretora}|${x.moeda}`, desde = desdeQuando(x);
    if (porVigiar(x) && oQueSeVigia(sabia[g][x.id]) !== oQueSeVigia(x) && !(v[k] < desde)) v[k] = desde;
  }
  return v;
}

// ---------- Juntar o que vem de outro dispositivo ----------
// Em cada registo ganha a versão mais recente; numa posição juntam-se os acontecimentos das duas (ver registos.js). Não há contas
// acumuladas guardadas (o saldo calcula-se a partir das posições), por isso juntar registos nunca estraga o saldo.
export function juntar(a, b) {
  a = completar(a); b = completar(b);
  const mapa = (x, y, escolher = maisNovo) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = !out[k] ? v : JSON.stringify(out[k]) === JSON.stringify(v) ? out[k] : escolher(out[k], v); // quase todos são iguais nos dois lados
    return out;
  };
  const posicoes = mapa(a.sim.posicoes, b.sim.posicoes, juntarPosicao), ordens = mapa(a.sim.ordens, b.sim.ordens, juntarOrdem);
  umaVezSo(posicoes, ordens);
  return {
    v: 1, prefs: maisNovo(a.prefs, b.prefs), desenhos: mapa(a.desenhos, b.desenhos), wallets: mapa(a.wallets, b.wallets),
    sim: { saldos: maisNovo(a.sim.saldos, b.sim.saldos), posicoes, ordens, transf: mapa(a.sim.transf, b.sim.transf),
      visto: Math.max(a.sim.visto, b.sim.visto), vistos: mapa(vistosPor(a.sim.vistos, a.sim, { posicoes, ordens }), vistosPor(b.sim.vistos, b.sim, { posicoes, ordens }), Math.max) },
  };
}
export const receberTudo = (e) => { estado = completar(e); escrito = tirar(CHAVE); }; // para os testes
const semHora = (e) => JSON.stringify({ ...e, sim: { ...e.sim, visto: 0, vistos: 0 } });
// O que há por refazer guarda como as coisas estavam para este dispositivo, e outro pode já ter afastado o stop, ou cancelado a ordem, sem ele o saber: desde aí, é o que o outro pôs que vale. Se o
// outro lhe voltou a mexer depois, já não se sabe o que lá estava nessa altura, e não se refaz.
function acertarRetratos(sim) {
  const era = JSON.stringify(local.porRefazer);
  for (const [k, rs] of Object.entries(local.porRefazer)) local.porRefazer[k] = rs.filter((r) => {
    let serve = true;
    for (const g of ['posicoes', 'ordens']) r[g] = r[g].map((x) => {
      const y = sim?.[g]?.[x.id], t = objeto(y) && !y.anulada ? desdeQuando(y) : 0, ordem = g === 'ordens';
      if (t && y.upd < r.ate && (ordem || porVigiar(y))) return (ordem ? juntarOrdem : juntarPosicao)(x, y); // se a fechou, junta-se no fim: o que aqui se vir pode ter sido antes
      if (!(t > desdeQuando(x)) || quais(y) === quais(x) || (ordem && !porVigiar(y))) return x;
      if (t < r.ate) return { ...x, stop: y.stop, alvo: y.alvo, ...(y.preco > 0 ? { preco: y.preco } : {}), posto: t, com: quais(y), upd: Math.max(x.upd || 0, t) };
      if (t > desdeQuando(estado.sim[g][x.id] || {})) serve = false;
      return x;
    });
    return serve;
  });
  if (JSON.stringify(local.porRefazer) !== era) gravarLocal();
}
export function receber(outro) {
  acertarRetratos(outro?.sim);
  const antes = semHora(estado), sabia = estado.sim;
  estado = juntar(estado, outro); local.vistos = vistosPor(local.vistos, sabia, estado.sim);
  if (semHora(estado) !== antes) gravar('sync'); else guardar(); // se só mudou a hora, não há nada para redesenhar
}

// Outro separador deste browser mudou os dados. Se os dois gravaram no mesmo instante, o segundo passou por cima do que o primeiro tinha mudado: quem
// ainda o sabe volta a gravar. (Fica a ordem do que lá está, para dois textos com o mesmo se poderem comparar.)
const repor = adiar(guardar, 50 + Math.random() * 150);
function doOutro(t) {
  if (!t || t === escrito) return;
  const antes = semHora(estado), sabia = estado.sim;
  let la;
  try { la = completar(JSON.parse(t)); } catch { return; }
  estado = juntar(la, estado); escrito = t; local.vistos = vistosPor(local.vistos, sabia, estado.sim);
  const ficou = semHora(estado);
  if (ficou !== antes) mudou.emitir('sync');
  if (ficou !== semHora(la)) repor();
}
globalThis.addEventListener?.('storage', (e) => { if (e.key === CHAVE) doOutro(e.newValue); else if (e.key === CHAVE_LOCAL) ligacoesDoOutro(e.newValue); });
globalThis.document?.addEventListener('visibilitychange', () => { if (!document.hidden) { ligacoesDoOutro(tirar(CHAVE_LOCAL)); doOutro(tirar(CHAVE)); } }); // parado, este pode não ter recebido o aviso
