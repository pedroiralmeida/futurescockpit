// Régua de uma posição: mostra à escala onde estão o preço, a entrada, o stop, o alvo e a liquidação.
// O troço vermelho na ponta é a zona de liquidação.
import { el, preco, limitar } from './util.js';

export function regua() {
  const caixa = el('div.regua', { 'aria-hidden': 'true' }), fita = el('div.fita'), zona = el('div.perigo-zona'), corrido = el('div.corrido');
  const partes = {};
  for (const [n, cls, cor] of [['stop', 'cima', 'short'], ['alvo', 'cima', 'long'], ['entrada', 'risco', ''], ['atual', 'baixo', '']]) {
    partes[n] = { m: el(`div.marca.${cls}${cor ? '.' + cor : ''}`), t: el(`span.txt.${cls === 'baixo' ? 't-baixo' : 't-cima'}${cor ? '.' + cor : n === 'entrada' ? '.s' : ''}`) };
  }
  const tLiq = el('span.txt.t-baixo.short');
  caixa.append(fita, zona, corrido, ...Object.values(partes).flatMap((p) => [p.m, p.t]), tLiq);

  return {
    el: caixa,
    atualizar({ lado, entrada, atual, stop, alvo, liq, casas }) {
      const pontos = [stop, alvo, entrada, atual].filter((x) => x > 0);
      caixa.classList.toggle('vazia', !pontos.length);
      if (!pontos.length) return;
      let a = Math.min(...pontos), b = Math.max(...pontos);
      const vao = Math.max(b - a, a * 0.004), longo = lado === 'long';
      if (liq > 0 && (longo ? liq >= entrada : liq <= entrada)) liq = 0; // com muita margem, algumas corretoras dão um valor sem sentido
      a -= vao * 0.16; b += vao * 0.16;
      // A liquidação só entra na escala se estiver perto; senão fica encostada à ponta
      const perto = liq > 0 && (longo ? a - liq < vao * 1.1 : liq - b < vao * 1.1);
      if (perto) { if (longo) a = Math.min(a, liq - vao * 0.12); else b = Math.max(b, liq + vao * 0.12); }
      const pos = (x) => limitar(((x - a) / (b - a)) * 100, 0, 100);
      const f = (x) => preco(x, casas);

      zona.hidden = !(liq > 0);
      if (liq > 0) {
        const w = perto ? (longo ? pos(liq) : 100 - pos(liq)) : 3.5;
        Object.assign(zona.style, longo ? { left: 0, right: 'auto', width: w + '%' } : { right: 0, left: 'auto', width: w + '%' });
      }
      const ganha = longo ? atual >= entrada : atual <= entrada;
      const [x1, x2] = [pos(Math.min(atual || entrada, entrada)), pos(Math.max(atual || entrada, entrada))];
      Object.assign(corrido.style, { left: x1 + '%', width: x2 - x1 + '%', background: `var(--${ganha ? 'long' : 'short'})` });

      const mesmo = !atual || Math.abs(atual / entrada - 1) < 1e-6;
      const por = (n, x, texto) => {
        const { m, t } = partes[n];
        m.hidden = t.hidden = !(x > 0);
        if (!(x > 0)) return null;
        m.style.left = pos(x) + '%'; t.textContent = texto;
        return { t, x: pos(x), l: texto.length * 1.15 + 3 };
      };
      const cima = [por('stop', stop, `Stop ${f(stop)}`), por('entrada', mesmo ? 0 : entrada, `Entrada ${f(entrada)}`), por('alvo', alvo, `Alvo ${f(alvo)}`)].filter(Boolean);
      const baixo = [por('atual', atual || entrada, f(atual || entrada))].filter(Boolean);
      tLiq.hidden = !(liq > 0);
      if (liq > 0) { tLiq.textContent = `Liq. ${f(liq)}`; baixo.push({ t: tLiq, x: perto ? pos(liq) : longo ? 0 : 100, l: tLiq.textContent.length * 1.15 + 3 }); }
      for (const fila of [cima, baixo]) separar(fila, caixa.clientWidth || 340);
    },
  };
}

// Afasta as legendas que se iam sobrepor e não as deixa sair da caixa
function separar(fila, largura) {
  // Meia largura de cada legenda, em % da caixa, com 5 px de folga de cada lado. Mede-se a legenda verdadeira; com a régua
  // escondida não há medida e fica uma estimativa pelo número de letras.
  for (const x of fila) x.w = (((x.t.offsetWidth || x.t.textContent.length * 6.9) / 2 + 5) / largura) * 100;
  fila.sort((p, q) => p.x - q.x);
  for (const x of fila) x.p = limitar(x.x, x.w, 100 - x.w);
  for (let volta = 0; volta < 6; volta++) {
    for (let i = 1; i < fila.length; i++) {
      const falta = fila[i - 1].w + fila[i].w - (fila[i].p - fila[i - 1].p);
      if (falta > 0) { fila[i - 1].p -= falta / 2; fila[i].p += falta / 2; }
    }
    for (const x of fila) x.p = limitar(x.p, x.w, 100 - x.w);
  }
  for (const x of fila) x.t.style.left = x.p + '%';
}
