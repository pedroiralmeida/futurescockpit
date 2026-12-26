// Ajudas pequenas usadas em toda a app: números em português, datas, DOM.

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

// Cria um elemento: el('button.principal', { onclick }, 'Texto', outroElemento)
export function el(desc, props = {}, ...filhos) {
  const [tag, ...classes] = desc.split('.');
  const e = document.createElement(tag || 'div');
  if (classes.length) e.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k in e && !['list', 'type', 'form', 'role'].includes(k) && typeof v !== 'string') e[k] = v;
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat(3).filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

// Botão pequeno com uma mira: escolher um preço tocando no gráfico
export function mira(onclick) {
  const b = el('button.mira', { type: 'button', 'aria-label': 'Escolher no gráfico', title: 'Escolher no gráfico', onclick });
  b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1v5M10 14v5M1 10h5M14 10h5"/><circle cx="10" cy="10" r="5.500"/></svg>';
  return b;
}

// ---------- Números ----------
// Espaço fino entre milhares e vírgula nas decimais: 49 751,10
const FINO = '\u202f';
export function num(x, casas = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  const [i, d] = Math.abs(x).toFixed(casas).split('.');
  const neg = x < 0 && Number(Math.abs(x).toFixed(casas)) !== 0;
  return (neg ? '−' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, FINO) + (d ? ',' + d : '');
}
export const comSinal = (x, casas = 2) => (x > 0 && Number(x.toFixed(casas)) !== 0 ? '+' : '') + num(x, casas);

// Casas decimais certas para o preço de uma moeda (a BTC leva 1, a PEPE leva 10)
export function casasDoPreco(p) {
  if (!Number.isFinite(p) || p <= 0) return 2;
  if (p >= 10000) return 1;
  if (p >= 100) return 2;
  return Math.min(12, Math.max(2, 4 - Math.floor(Math.log10(p)) - (p >= 1 ? 1 : 0)));
}
export const preco = (p, casas = casasDoPreco(p)) => num(p, casas);
export const dolar = (x, casas) => num(x, casas ?? (Math.abs(x) >= 10000 ? 0 : 2)) + FINO + '$';
export const dolarSinal = (x, casas) => comSinal(x, casas ?? (Math.abs(x) >= 10000 ? 0 : 2)) + FINO + '$';
export const pct = (x, casas = 2) => num(x * 100, casas) + FINO + '%';
export const pctSinal = (x, casas = 2) => comSinal(x * 100, casas) + FINO + '%';

// Números grandes em poucas letras: 1,3 mil M
export function curto(x) {
  const a = Math.abs(x);
  if (a >= 1e9) return num(x / 1e9, a >= 1e10 ? 0 : 1) + ' mil M';
  if (a >= 1e6) return num(x / 1e6, a >= 1e8 ? 0 : 1) + ' M';
  if (a >= 1e4) return num(x / 1e3, a >= 1e5 ? 0 : 1) + ' mil';
  return num(x, a >= 100 ? 0 : a >= 1 ? 1 : 3);
}

// Quantidade de moedas: sem zeros à direita e com precisão que chegue
export function quantidade(q) {
  if (!Number.isFinite(q)) return '–';
  const casas = q >= 1000 ? 0 : q >= 1 ? 3 : 6;
  return num(q, casas).replace(/(,\d*?)0+$/, '$1').replace(/,$/, '');
}

// Lê o que se escreve num campo: aceita 61,24 e 61.24 e 49 751,1
export function lerNumero(texto) {
  if (typeof texto === 'number') return texto;
  let t = String(texto ?? '').replace(/[\s\u202f\u00a0$%]/g, '').replace('−', '-');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return Number(t);
}
// Escreve um número num campo de preço, sem separador de milhares
export const paraCampo = (x, casas) => (Number.isFinite(x) ? x.toFixed(casas).replace('.', ',').replace(/(,\d*?)0+$/, '$1').replace(/,$/, '') : '');

// ---------- Tempo ----------
const DIA = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit' });
const HORA = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' });
export const hora = (ms) => HORA.format(ms);
export const diaHora = (ms) => `${DIA.format(ms)} ${HORA.format(ms)}`;
export function duracao(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${String(m % 60).padStart(2, '0')}`;
  return `${Math.floor(h / 24)} dias`;
}

// ---------- Vários ----------
export const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const limitar = (x, a, b) => Math.min(b, Math.max(a, x));
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
export const mediana = (v) => {
  const s = [...v].sort((a, b) => a - b);
  return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
export function adiar(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export async function pedir(url, { espera = 12000, ...opts } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), espera);
  try {
    // Sem a cache do browser: são preços
    const r = await fetch(url, { cache: 'no-store', ...opts, signal: c.signal });
    if (!r.ok) throw Object.assign(new Error(`O pedido falhou (${r.status})`), { status: r.status });
    return await r.json();
  } finally { clearTimeout(t); }
}

// Avisa quem estiver à escuta de alguma coisa
export function emissor() {
  const quem = new Set();
  return {
    ouvir: (fn) => { quem.add(fn); return () => quem.delete(fn); },
    emitir: (...a) => { for (const fn of [...quem]) { try { fn(...a); } catch (e) { console.error(e); } } },
  };
}

// Mensagem curta no fundo do ecrã. acao: [texto, função] põe-lhe um botão (por exemplo, para anular).
export function aviso(texto, tipo = '', acao = null) {
  const caixa = $('#avisos');
  if (!caixa) return;
  const a = el('div.aviso', { role: tipo === 'erro' ? 'alert' : 'status' }, texto, acao && el('button', { onclick: () => { acao[1](); a.remove(); } }, acao[0]));
  if (tipo) a.classList.add(tipo);
  caixa.append(a);
  setTimeout(() => { a.classList.add('sai'); setTimeout(() => a.remove(), 250); }, tipo === 'erro' || acao ? 7000 : 4000);
}
