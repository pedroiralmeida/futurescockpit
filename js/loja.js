// O que fica guardado. `estado` é o que faz sentido ter igual no telemóvel e no PC (posições simuladas, favoritas,
// preferências, o que se desenhou nos gráficos) e pode sincronizar-se. `local` é só deste dispositivo: moeda aberta, ligação ao
// servidor e afins.
import { emissor, adiar } from './util.js';
import { NIVEIS } from './calculos.js';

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
const vazio = () => ({ v: 1, prefs: { ...structuredClone(PREFS), upd: 0 }, desenhos: {}, sim: { saldos: { kraken: 1000, bitstamp: 1000, hyperliquid: 1000, upd: 0 }, posicoes: {}, ordens: {} } });

export let estado = vazio();
export let local = {
  moeda: 'BTC', tf: '15m', ecra: 'grafico', modo: 'simulado', visto: 0,
  servidor: { url: '', chave: '' },
  sync: { repo: '', token: '', ultima: 0, erro: '' },
};
export const mudou = emissor();

const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
export function completar(e) {
  const b = vazio();
  if (!obj(e)) return b;
  return {
    v: 1,
    prefs: { ...b.prefs, ...(e.prefs || {}), ...Object.fromEntries(['oi', 'liq', 'div', 'aba', 'fib', 'vwap', 'perfil'].map((k) => [k, { ...b.prefs[k], ...(e.prefs?.[k] || {}) }])) },
    desenhos: { ...(e.desenhos || {}) },
    sim: { saldos: { ...(e.sim?.saldos || b.sim.saldos) }, posicoes: { ...(e.sim?.posicoes || {}) }, ordens: { ...(e.sim?.ordens || {}) } },
  };
}

export function ler() {
  try { estado = completar(JSON.parse(localStorage.getItem(CHAVE))); } catch { estado = vazio(); }
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_LOCAL)) || {};
    local = { ...local, ...l, servidor: { ...local.servidor, ...l.servidor }, sync: { ...local.sync, ...l.sync } };
  } catch { /* fica como está */ }
}
export function gravar(origem = 'aqui') {
  try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { console.error(e); }
  mudou.emitir(origem);
}
const gravarJa = () => { try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(local)); } catch (e) { console.error(e); } };
export const gravarLocal = adiar(gravarJa, 150);
globalThis.addEventListener?.('pagehide', gravarJa);

export function mudarPrefs(p) {
  estado.prefs = { ...estado.prefs, ...p, upd: Date.now() };
  gravar();
}
export function mudarSaldos(s) {
  estado.sim.saldos = { ...estado.sim.saldos, ...s, upd: Date.now() };
  gravar();
}
// O que se desenhou num gráfico. Apagar deixa só uma marca, para a sincronização não o trazer de volta de outro dispositivo.
export const desenhosDe = (moeda) => Object.values(estado.desenhos).filter((d) => d.moeda === moeda && !d.apagado);
export function guardarDesenho(d) { estado.desenhos[d.id] = { ...d, upd: Date.now() }; gravar('desenho'); }
export function apagarDesenho(id) { estado.desenhos[id] = { id, apagado: true, upd: Date.now() }; gravar('desenho'); }

export function recomecarSimulacao(saldos) {
  // Não se apagam registos: marcam-se como anulados, para a sincronização não os trazer de volta de outro dispositivo
  const t = Date.now();
  for (const g of ['posicoes', 'ordens']) for (const x of Object.values(estado.sim[g])) estado.sim[g][x.id] = { id: x.id, anulada: true, upd: t };
  estado.sim.saldos = { ...saldos, upd: t };
  gravar();
}

// ---------- Juntar o que vem de outro dispositivo ----------
// Em cada registo ganha a versão mais recente. Não há contas acumuladas guardadas (o saldo calcula-se a partir das
// posições), por isso juntar registos nunca estraga o saldo.
export function juntar(a, b) {
  a = completar(a); b = completar(b);
  const maisNovo = (x, y) => ((y?.upd || 0) > (x?.upd || 0) ? y : x);
  const mapa = (x, y) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = out[k] ? maisNovo(out[k], v) : v;
    return out;
  };
  return {
    v: 1, prefs: maisNovo(a.prefs, b.prefs), desenhos: mapa(a.desenhos, b.desenhos),
    sim: { saldos: maisNovo(a.sim.saldos, b.sim.saldos), posicoes: mapa(a.sim.posicoes, b.sim.posicoes), ordens: mapa(a.sim.ordens, b.sim.ordens) },
  };
}
export function receber(outro) {
  const antes = JSON.stringify(estado);
  estado = juntar(estado, outro);
  if (JSON.stringify(estado) !== antes) gravar('sync');
}

// Outro separador deste browser mudou os dados
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== CHAVE || !e.newValue) return;
  try { estado = juntar(estado, JSON.parse(e.newValue)); mudou.emitir('sync'); } catch { /* ignora */ }
});
