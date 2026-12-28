// Régua de uma posição: mostra à escala onde estão o preço, a entrada, o stop, o alvo e a liquidação.
// O troço vermelho na ponta é a zona de liquidação.
import { el, por, preco, limitar } from './util.js';

// A largura de uma legenda, em píxeis. Medir obriga o browser a arrumar a página nesse instante, e a régua acerta-se a cada preço: como os algarismos
// têm todos a mesma largura, mede-se uma vez cada feitio de texto. Escondida não há medida: fica uma estimativa pelo número de letras.
const medidas = new Map();
document.fonts?.addEventListener?.('loadingdone', () => medidas.clear()); // com a letra certa, as larguras são outras
function larguraDe(t) {
  const feitio = t.textContent.replace(/\d/g, '0');
  if (!medidas.get(feitio)) medidas.set(feitio, t.offsetWidth);
  return medidas.get(feitio) || feitio.length * 6.9;
}

export function regua() {
  const caixa = el('div.regua', { 'aria-hidden': 'true' }), fita = el('div.fita'), zona = el('div.perigo-zona'), corrido = el('div.corrido');
  const partes = {};
  for (const [n, cls, cor] of [['stop', 'cima', 'short'], ['alvo', 'cima', 'long'], ['entrada', 'risco', ''], ['atual', 'baixo', '']]) {
    partes[n] = { m: el(`div.marca.${cls}${cor ? '.' + cor : ''}`), t: el(`span.txt.${cls === 'baixo' ? 't-baixo' : 't-cima'}${cor ? '.' + cor : n === 'entrada' ? '.s' : ''}`) };
  }
  const tLiq = el('span.txt.t-baixo.short');
  caixa.append(fita, zona, corrido, ...Object.values(partes).flatMap((p) => [p.m, p.t]), tLiq);

  // O que já lá está escrito não se volta a escrever
  const postos = new Map(), estilo = (no, novo) => { const v = postos.get(no) || {}; for (const k in novo) if (v[k] !== novo[k]) no.style[k] = v[k] = novo[k]; postos.set(no, v); };
  const pc = (x) => `${x.toFixed(1)}%`, esconder = (no, sim) => { if (no.hidden !== sim) no.hidden = sim; };
  let largura = 0, ultima = null, apertada = false; // apertada: as três legendas de cima não cabem lado a lado, e a da entrada fica só com o preço
  function atualizar(x) {
    ultima = x;
    const { lado, entrada, atual, stop, alvo, casas } = x, pontos = [stop, alvo, entrada, atual].filter((y) => y > 0);
    let { liq } = x;
    caixa.classList.toggle('vazia', !pontos.length);
    if (!pontos.length) return;
    let a = Math.min(...pontos), b = Math.max(...pontos);
    const vao = Math.max(b - a, a * 0.004), longo = lado === 'long';
    if (liq > 0 && (longo ? liq >= entrada : liq <= entrada)) liq = 0; // com muita margem, algumas corretoras dão um valor sem sentido
    a -= vao * 0.16; b += vao * 0.16;
    // A liquidação só entra na escala se estiver perto; senão fica encostada à ponta
    const perto = liq > 0 && (longo ? a - liq < vao * 1.1 : liq - b < vao * 1.1);
    if (perto) { if (longo) a = Math.min(a, liq - vao * 0.12); else b = Math.max(b, liq + vao * 0.12); }
    const pos = (y) => limitar(((y - a) / (b - a)) * 100, 0, 100);
    const f = (y) => preco(y, casas);

    esconder(zona, !(liq > 0));
    if (liq > 0) {
      const w = pc(perto ? (longo ? pos(liq) : 100 - pos(liq)) : 3.5);
      estilo(zona, longo ? { left: '0', right: 'auto', width: w } : { right: '0', left: 'auto', width: w });
    }
    const ganha = longo ? atual >= entrada : atual <= entrada;
    const [x1, x2] = [pos(Math.min(atual || entrada, entrada)), pos(Math.max(atual || entrada, entrada))];
    estilo(corrido, { left: pc(x1), width: pc(x2 - x1), background: `var(--${ganha ? 'long' : 'short'})` });

    const mesmo = !atual || Math.abs(atual / entrada - 1) < 1e-6;
    const marcar = (n, y, texto) => {
      const { m, t } = partes[n];
      esconder(m, !(y > 0)); esconder(t, !(y > 0));
      if (!(y > 0)) return null;
      estilo(m, { left: pc(pos(y)) }); por(t, texto);
      return { t, x: pos(y) };
    };
    const porCima = () => [marcar('stop', stop, `Stop ${f(stop)}`), marcar('entrada', mesmo ? 0 : entrada, apertada ? f(entrada) : `Entrada ${f(entrada)}`), marcar('alvo', alvo, `Alvo ${f(alvo)}`)].filter(Boolean);
    let cima = porCima();
    const sobra = (largura || 340) - cima.reduce((s, y) => s + larguraDe(y.t) + 10, 0);
    if (apertada ? sobra > 56 : sobra < 0) { apertada = !apertada; cima = porCima(); } // 56: o que ocupa a palavra "Entrada"
    const baixo = [marcar('atual', atual || entrada, f(atual || entrada))].filter(Boolean);
    esconder(tLiq, !(liq > 0));
    if (liq > 0) { por(tLiq, `Liq. ${f(liq)}`); baixo.push({ t: tLiq, x: perto ? pos(liq) : longo ? 0 : 100 }); }
    for (const fila of [cima, baixo]) { separar(fila, largura || 340); for (const y of fila) estilo(y.t, { left: pc(y.p) }); }
  }
  // A largura da caixa sabe-se por aqui, sem a medir de cada vez
  new ResizeObserver(([e]) => { const l = Math.round(e.contentRect.width); if (!l || l === largura) return; largura = l; if (ultima) atualizar(ultima); }).observe(caixa);
  return { el: caixa, atualizar };
}

// Afasta as legendas que se iam sobrepor e não as deixa sair da caixa
function separar(fila, largura) {
  for (const x of fila) x.w = ((larguraDe(x.t) / 2 + 5) / largura) * 100; // meia largura de cada uma, em % da caixa, com 5 px de folga de cada lado
  fila.sort((p, q) => p.x - q.x);
  for (const x of fila) x.p = limitar(x.x, x.w, 100 - x.w);
  for (let volta = 0; volta < 6; volta++) {
    for (let i = 1; i < fila.length; i++) {
      const falta = fila[i - 1].w + fila[i].w - (fila[i].p - fila[i - 1].p);
      if (falta > 0) { fila[i - 1].p -= falta / 2; fila[i].p += falta / 2; }
    }
    for (const x of fila) x.p = limitar(x.p, x.w, 100 - x.w);
  }
}
