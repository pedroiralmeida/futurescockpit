// A caixa de diálogo da app: uma só, reutilizada.
import { $, el, aviso } from './util.js';

export function criarCaixa({ mudou = () => {} } = {}) {
  const d = $('#caixa');
  let resolver = null;
  const fechar = () => { if (d.open) d.close(); };
  d.addEventListener('close', () => { const r = resolver; resolver = null; r?.(false); mudou(); });
  d.addEventListener('pointerdown', (e) => { if (e.target === d) fechar(); }); // toque fora da caixa

  // botoes: [texto, função, classe]. Sem função, só fecha. Se a função devolver false, a caixa fica aberta.
  function abrir(titulo, corpo, botoes = [['Fechar']]) {
    fechar();
    const fim = botoes.map(([texto, fn, classe = fn ? 'cta.neutro' : 'simples']) => el(`button.${classe}`, { onclick: async (e) => {
      if (!fn) return fechar();
      const b = e.currentTarget; b.disabled = true;
      try { if ((await fn()) !== false) fechar(); } catch (x) { aviso(x.message, 'erro'); } finally { b.disabled = false; }
    } }, texto));
    d.replaceChildren(el('div.d-corpo', { onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); fim.at(-1)?.click(); } } },
      el('h2', { tabindex: '-1', autofocus: true }, titulo), ...corpo, el('div.d-fim', {}, ...fim)));
    d.showModal(); mudou();
    return d;
  }
  const perguntar = (titulo, texto, sim, classe) => new Promise((ok) => {
    abrir(titulo, [el('p', {}, texto)], [['Cancelar'], [sim, () => { resolver = null; ok(true); }, classe]]);
    resolver = ok;
  });
  return { abrir, fechar, perguntar };
}
