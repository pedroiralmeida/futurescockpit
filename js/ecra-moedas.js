// Lista de moedas: procurar, favoritas e onde se pode negociar cada uma. Há duas: a que está sempre à vista e a que se
// abre por cima de qualquer aba para trocar de moeda.
import { el, por, porClasse, porAtributo, porFilhos, preco, pctSinal } from './util.js';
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
  const lista = el('div.m-lista'), nada = el('p.vazio.m-nada', { hidden: true });
  raiz.append(el('div.procura', {}, el('div.entrada', {}, campo), seg), nada, lista);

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
  // As linhas ficam feitas e só muda o que está escrito nelas: a lista chega de minuto a minuto, e refazê-la perdia o toque que estivesse a meio
  const feitas = new Map(), linhaDe = (m) => { if (!feitas.has(m)) feitas.set(m, nova(m)); return feitas.get(m); };
  function nova(m) {
    const e = el('button.estrela', { 'aria-label': `Favorita: ${m}`, onclick: () => trocar(m) }), sitio = el('span'), px = el('span'), v24 = el('span');
    e.innerHTML = ESTRELA;
    const l = el('div.m-linha', {}, e, el('button.m-abrir', { dataset: { abre: m }, onclick: () => { escolher(m); if (termo) { campo.value = termo = ''; desenhar(); } } }, // escolhida a moeda, a procura limpa-se
      el('span.m-nome', {}, el('b', {}, m), sitio), el('span.m-px', {}, px, v24)));
    return { el: l, acertar(x) {
      porAtributo(e, 'aria-pressed', favorita(m)); porClasse(l, `m-linha${m === local.moeda ? ' atual' : ''}`);
      por(sitio, onde(m)); por(px, x.px ? semZeros(preco(x.px)) : '–'); por(v24, x.px ? pctSinal(x.var24) : ''); porClasse(v24, x.var24 >= 0 ? 'long' : 'short');
    } };
  }
  const escondida = () => !!raiz.closest('dialog:not([open])') || getComputedStyle(raiz).display === 'none';
  function desenhar() {
    if (escondida()) return; // desenha-se quando aparecer
    for (const b of seg.children) porAtributo(b, 'aria-checked', b.dataset.f === filtro && !termo);
    const v = escolhidas().slice(0, 400);
    nada.hidden = !!v.length;
    if (!v.length) por(nada, !moedas.size ? 'A carregar a lista de moedas…' : termo ? `Não encontrei nenhuma moeda com “${termo}”.` : 'Ainda não tens favoritas. Toca na estrela de uma moeda para a guardar aqui.');
    porFilhos(lista, v.map((m) => { const l = linhaDe(m.moeda); l.acertar(m); return l.el; }));
  }
  mudouLista.ouvir(desenhar);
  mudou.ouvir((origem) => { if (origem !== 'desenho') desenhar(); }); // guardar um desenho não muda a lista
  desenhar();
  return { desenhar, focar: () => campo.focus(), limpar: () => { campo.value = termo = ''; lista.scrollTop = 0; } };
}
