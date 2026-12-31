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

// Escrever na página só quando muda mesmo. Os preços chegam várias vezes por segundo, e escrever outra vez o mesmo também obriga o browser a refazer
// aquele bocado do ecrã: com umas posições abertas, era a maior parte do que a app gastava parada.
export const por = (no, texto) => { if (no.textContent !== texto) no.textContent = texto; };
export const porClasse = (no, classe) => { if (no.className !== classe) no.className = classe; };
export const porAtributo = (no, nome, valor) => { if (no.getAttribute(nome) !== String(valor)) no.setAttribute(nome, valor); };
// Os filhos por esta ordem, a mexer só nos que mudaram de sítio: um botão que sai e volta a entrar perde o toque que estivesse a meio
export function porFilhos(no, filhos) {
  const ficam = new Set(filhos);
  for (const x of [...no.children]) if (!ficam.has(x)) x.remove();
  let c = no.firstElementChild;
  for (const x of filhos) {
    if (x === c) c = c.nextElementSibling;
    else if (c && c.nextElementSibling === x) { const saiu = c; c = x.nextElementSibling; saiu.remove(); } // este entra mais à frente
    else no.insertBefore(x, c);
  }
}
// Uma lista de contas (dl): [[nome, valor, classe]…]
export function porContas(dl, linhas) {
  if (dl.children.length !== linhas.length) dl.replaceChildren(...linhas.map(() => el('div', {}, el('dt'), el('dd'))));
  linhas.forEach(([nome, valor, classe = ''], i) => { const [dt, dd] = dl.children[i].children; por(dt, nome); por(dd, valor); porClasse(dd, classe); });
}

// Ícones de traço para botões só com ícone (caixa de 24, como os da barra do gráfico). A roda dentada abre os ajustes de alguma coisa.
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICONES = {
  roda: svg('<path d="M10.16 5.35 10.32 2.95h3.36l.16 2.4a6.900 6.900 0 0 1 1.56.64l1.810-1.570 2.370 2.370-1.570 1.810a6.900 6.900 0 0 1 .640 1.560l2.400.160v3.360l-2.400.160a6.900 6.900 0 0 1-.640 1.560l1.570 1.810-2.370 2.370-1.810-1.570a6.900 6.900 0 0 1-1.560.640l-.160 2.400h-3.360l-.160-2.400a6.900 6.900 0 0 1-1.560-.640l-1.810 1.570-2.370-2.370 1.570-1.810a6.900 6.900 0 0 1-.640-1.560l-2.400-.160v-3.360l2.400-.160a6.900 6.900 0 0 1 .640-1.560l-1.570-1.810 2.370-2.370 1.810 1.570a6.900 6.900 0 0 1 1.560-.640z"/><circle cx="12" cy="12" r="2.800"/>'),
  painel: svg('<path d="M4.500 9.500V8A3 3 0 0 1 7.500 5h9a3 3 0 0 1 3 3v1.500M4.500 14.500V16a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-1.500"/>'),
  fechar: svg('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
  lapis: svg('<path d="M4.500 19.500l.900-4.300L16.200 4.400a1.700 1.700 0 0 1 2.400 0l1 1a1.700 1.700 0 0 1 0 2.400L8.800 18.600z"/><path d="M14.200 6.400l3.400 3.400"/>'),
};
export function botaoIcone(nome, rotulo, onclick, classes = '') {
  const b = el(`button.icone${classes}`, { type: 'button', title: rotulo, 'aria-label': rotulo, onclick });
  b.innerHTML = ICONES[nome];
  return b;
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

// Formato de um eixo de números grandes. As marcas vão todas na mesma unidade e com as casas que o passo entre elas pedir: 4,19 M e 4,20 M, e
// não 4,2 M em todas. O valor que se escreve por cima do eixo leva as mesmas. semSinal: para barras que se desenham para baixo.
export function eixoCurto({ minMove = 1, semSinal = false } = {}) {
  let casas = null, div = 1, letras = '';
  const dizer = (x) => (Math.abs(x / div) * 10 ** casas < 0.5 ? '0' : num((semSinal ? Math.abs(x) : x) / div, casas) + letras);
  return {
    type: 'custom', minMove, formatter: (x) => (casas === null ? curto(semSinal ? Math.abs(x) : x) : dizer(x)),
    tickmarksFormatter: (xs) => {
      const maior = Math.max(...xs.map(Math.abs)), passos = xs.slice(1).map((x, i) => Math.abs(x - xs[i])).filter((d) => d > 0);
      [div, letras] = maior >= 1e9 ? [1e9, ' mil M'] : maior >= 1e6 ? [1e6, ' M'] : maior >= 1e4 ? [1e3, ' mil'] : [1, ''];
      const passo = passos.length ? Math.min(...passos) / div : 0.1;
      for (casas = 0; casas < 8 && Math.abs(passo * 10 ** casas - Math.round(passo * 10 ** casas)) > 1e-6; casas++);
      return xs.map(dizer);
    },
  };
}

// Quantidade de moedas: sem zeros à direita e com precisão que chegue
export function quantidade(q) {
  if (!Number.isFinite(q)) return '–';
  const casas = q >= 1000 ? 0 : q >= 1 ? 3 : 6;
  return num(q, casas).replace(/(,\d*?)0+$/, '$1').replace(/,$/, '');
}

// Lê o que se escreve num campo: 61,24 ou 61.24, 49 751,1 ou 49.751,1 ou 49,751.1. O que não se percebe dá NaN.
// "50.000" tanto pode ser cinquenta como cinquenta mil. Com 'perto' (num preço, o de agora) fica a leitura mais chegada a ele: um stop mil vezes
// abaixo do que se queria nunca disparava. Nos campos de dólares, 'perto' é DINHEIRO: três algarismos a seguir ao ponto são milhares.
export const DINHEIRO = 1e12;
export function lerNumero(texto, perto) {
  if (typeof texto === 'number') return texto;
  const t = String(texto ?? '').replace(/[\s\u202f\u00a0$%]/g, '').replace('−', '-');
  if (!/^-?(\d+[.,]?|[.,]\d)[\d.,]*$/.test(t)) return NaN;
  if (t.includes(',') && t.includes('.')) return /^-?\d{1,3}(\.\d{3})+,\d*$|^-?\d{1,3}(,\d{3})+\.\d*$/.test(t) ? Number(t.replace(t.includes('.', t.lastIndexOf(',')) ? /,/g : /\./g, '').replace(',', '.')) : NaN;
  const n = Number(t.replace(',', '.')), mil = /^-?[1-9]\d{0,2}(([.,])\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, '')) : NaN;
  if (Number.isNaN(mil) || Number.isNaN(n)) return Number.isNaN(n) ? mil : n;
  return perto > 0 && Math.abs(Math.log(Math.abs(mil) / perto)) < Math.abs(Math.log(Math.abs(n) / perto)) ? mil : n;
}
export const naoPercebo = (texto, onde) => `Não percebo "${texto.trim()}" ${onde}. Escreve só o número.`;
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
  for (const x of [...caixa.children]) if (x.firstChild?.data === texto) x.remove(); // o mesmo outra vez: fica só o novo
  caixa.append(a);
  setTimeout(() => { a.classList.add('sai'); setTimeout(() => a.remove(), 250); }, tipo === 'erro' || acao ? 7000 : 4000);
}

// O que é para correr noutro sítio, com um botão que o copia
export const comandos = (t) => el('div.b-comandos', {}, el('pre', {}, t), el('button.mini', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(t); aviso('Copiado.', 'bom'); } catch { aviso('Copia tu os comandos que estão na caixa.'); } } }, 'Copiar'));

// A app separada do Chrome (js/instalar.js). `separada`: estes dados são só dela. `solta`: esta janela abriu-se por um comando ou atalho, e ainda não é a da
// app instalada
export const JANELA = 'fc.janela';
const marcada = (onde) => { try { return onde().getItem(JANELA) === '1'; } catch { return false; } };
export const separada = () => marcada(() => localStorage), solta = () => marcada(() => sessionStorage);
