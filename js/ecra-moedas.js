// Lista de moedas: procurar, favoritas e onde se pode negociar cada uma. Há duas: a que está sempre à vista e a que se
// abre por cima de qualquer aba para trocar de moeda.
import { el, preco, pctSinal } from './util.js';
import { moedas, mudouLista } from './mercado.js';
import { corretorasDe, nomeCorretora, moedasNegociaveis } from './corretoras.js';
import { estado, mudarPrefs, local, mudou } from './loja.js';

const ESTRELA = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.200l2.400 5 5.400.700-4 3.800 1 5.400-4.800-2.700-4.800 2.700 1-5.400-4-3.800 5.400-.700z"/></svg>';

const semZeros = (t) => (/^0,/.test(t) ? t.replace(/0+$/, '') : t);

// Em que corretoras se pode negociar uma moeda, dito em poucas palavras. Também se usa na aba Hot coins.
export function onde(m) {
  const c = corretorasDe(m), uso = c.filter((x) => estado.prefs.ativas.includes(x));
  if (uso.length > 1 && uso.length === estado.prefs.ativas.length) return `Nas ${uso.length} corretoras`;
  if (uso.length) return uso.map(nomeCorretora).join(', ');
  return c.length ? `Só na ${c.map(nomeCorretora).join(' e ')}` : 'Só para ver';
}

export function ecraMoedas(raiz, { escolher }) {
  let filtro = 'negociar', termo = '';
  const campo = el('input', { type: 'search', placeholder: 'Procurar moeda', 'aria-label': 'Procurar moeda', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go',
    oninput: () => { termo = campo.value.trim().toUpperCase(); desenhar(); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); lista.querySelector('.m-abrir')?.click(); } } });
  const seg = el('div.abas', { role: 'radiogroup', 'aria-label': 'Que moedas mostrar' });
  const FILTROS = [['favoritas', 'Favoritas'], ['negociar', 'Negociáveis'], ['todas', 'Todas']];
  for (const [id, nome] of FILTROS) seg.append(el('button', { role: 'radio', onclick: () => { filtro = id; desenhar(); }, dataset: { f: id } }, nome));
  const lista = el('div.m-lista');
  raiz.append(el('div.procura', {}, el('div.entrada', {}, campo), seg), lista);

  const favorita = (m) => estado.prefs.favoritas.includes(m);
  const trocar = (m) => mudarPrefs({ favoritas: favorita(m) ? estado.prefs.favoritas.filter((x) => x !== m) : [...estado.prefs.favoritas, m] });

  function escolhidas() {
    const ativas = estado.prefs.ativas;
    const negociaveis = moedasNegociaveis();
    let v = [...moedas.values()];
    for (const m of negociaveis) if (!moedas.has(m)) v.push({ moeda: m });
    if (termo) v = v.filter((m) => m.moeda.includes(termo));
    else if (filtro === 'favoritas') v = v.filter((m) => favorita(m.moeda));
    else if (filtro === 'negociar') v = v.filter((m) => corretorasDe(m.moeda).some((c) => ativas.includes(c)));
    v.sort((a, b) => (termo ? (b.moeda === termo) - (a.moeda === termo) || b.moeda.startsWith(termo) - a.moeda.startsWith(termo) : 0) || (b.vol || 0) - (a.vol || 0));
    return v;
  }
  const escondida = () => !!raiz.closest('dialog:not([open])') || getComputedStyle(raiz).display === 'none';
  function desenhar() {
    if (escondida()) return; // desenha-se quando aparecer
    for (const b of seg.children) b.setAttribute('aria-checked', b.dataset.f === filtro && !termo);
    const v = escolhidas();
    if (!v.length) {
      lista.replaceChildren(el('p.vazio', {}, !moedas.size ? 'A carregar a lista de moedas…' : termo ? `Não encontrei nenhuma moeda com “${termo}”.` : 'Ainda não tens favoritas. Toca na estrela de uma moeda para a guardar aqui.'));
      return;
    }
    lista.replaceChildren(...v.slice(0, 400).map((m) => {
      const e = el('button.estrela', { 'aria-label': `Favorita: ${m.moeda}`, 'aria-pressed': String(favorita(m.moeda)), onclick: () => trocar(m.moeda) });
      e.innerHTML = ESTRELA;
      return el(`div.m-linha${m.moeda === local.moeda ? '.atual' : ''}`, {}, e,
        el('button.m-abrir', { onclick: () => { escolher(m.moeda); if (termo) { campo.value = termo = ''; desenhar(); } } }, // escolhida a moeda, a procura limpa-se
          el('span.m-nome', {}, el('b', {}, m.moeda), el('span', {}, onde(m.moeda))),
          el('span.m-px', {}, el('span', {}, m.px ? semZeros(preco(m.px)) : '–'), el(`span.${m.var24 >= 0 ? 'long' : 'short'}`, {}, m.px ? pctSinal(m.var24) : ''))));
    }));
  }
  mudouLista.ouvir(desenhar);
  mudou.ouvir((origem) => { if (origem !== 'desenho') desenhar(); }); // guardar um desenho não muda a lista
  desenhar();
  return { desenhar, focar: () => campo.focus(), limpar: () => { campo.value = termo = ''; lista.scrollTop = 0; } };
}
