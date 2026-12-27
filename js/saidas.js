// As saídas de uma posição: a que preço, e que parte dela fecha aí. O mesmo bloco serve a janela de uma posição aberta e o bilhete.
// Há um grupo para os stops e outro para os alvos. Cada grupo começa com uma linha a 100 %. Baixando a parte (50 %, por exemplo),
// aparece o botão para juntar outra com o que falta. Uma linha a 100 % quer dizer "tudo o que restar".
import { el, mira, botaoIcone, lerNumero, naoPercebo, paraCampo, pct } from './util.js';

export const NOMES = { stop: 'Stop', alvo: 'Alvo' };
const PARTES = [0.25, 0.5, 0.75, 1], tudo = (x) => x >= 0.9995;

// casas(): casas decimais do preço. perto(): o preço de agora. aoEscolher(linha): escolher o preço no gráfico. nota(linha): o que se diz por baixo de cada uma.
// livre: deixa escrever uma percentagem que não esteja nos botões.
export function grupoSaidas(que, { casas, perto, mudou, aoEscolher, nota = () => '', livre = false }) {
  const nome = NOMES[que], lista = el('div.saidas-linhas'), rotulo = el('span.rotulo'), g = { que, linhas: [], el: null };
  const juntar = el('button.a-juntar', { type: 'button', onclick: () => { const l = nova({ parte: falta() }); g.desenhar(); mudou(); if (!matchMedia('(pointer: coarse)').matches) l.i.focus(); } }, `+ Outro ${nome.toLowerCase()}`);
  g.el = el('div.campo.saidas', {}, rotulo, lista, juntar);

  const parciais = () => g.linhas.filter((l) => !tudo(l.parte)), falta = () => Math.max(0, 1 - parciais().reduce((s, l) => s + l.parte, 0));
  function nova({ id, preco = NaN, parte = 1, qtd } = {}) {
    const l = { que, id, preco, parte: parte > 0 ? parte : 1, qtd }; // qtd: a quantidade certa de uma ordem que já existe, enquanto não se lhe mudar a parte
    l.i = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: preco > 0 ? paraCampo(preco, casas()) : '', oninput: () => { l.preco = lerNumero(l.i.value, perto()); acertar(); mudou(); } });
    l.tirar = botaoIcone('fechar', `Tirar este ${nome.toLowerCase()}`, () => { if (g.linhas.length > 1) g.linhas.splice(g.linhas.indexOf(l), 1); else { Object.assign(l, { id: undefined, preco: NaN, parte: 1, qtd: undefined }); l.i.value = ''; } g.desenhar(); mudou(); }, '.saida-tirar');
    l.quanto = el('div.fichas.partes', { role: 'radiogroup', 'aria-label': 'Quanto da posição fecha' }, ...PARTES.map((x) => el('button', { type: 'button', role: 'radio', title: `Fechar ${pct(x, 0)} da posição neste preço`, onclick: () => por(l, x) }, pct(x, 0))));
    if (livre) {
      l.outra = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Outra percentagem', placeholder: 'outra', oninput: () => { const x = lerNumero(l.outra.value); if (x > 0) por(l, Math.min(100, x) / 100, true); } });
      l.quanto.append(el('label.outra', {}, l.outra, '%'));
    }
    l.nota = el('small.s');
    l.el = el('div.saida', {}, el('div.entrada', {}, l.i, l.tirar, mira(() => aoEscolher(l))), l.quanto, l.nota);
    g.linhas.push(l);
    return l;
  }
  function por(l, parte, aEscrever = false) { l.parte = parte; l.qtd = undefined; g.desenhar(aEscrever ? l : null); mudou(); }
  function acertar(aEscrever) {
    const varias = g.linhas.length > 1;
    rotulo.textContent = varias ? `${nome}s` : nome;
    g.linhas.forEach((l, k) => {
      const n = varias ? ` ${k + 1}` : '';
      l.i.setAttribute('aria-label', `Preço do ${nome.toLowerCase()}${n}`); l.i.placeholder = `sem ${nome.toLowerCase()}`;
      [...l.quanto.querySelectorAll('button')].forEach((b, j) => b.setAttribute('aria-checked', String(Math.abs(PARTES[j] - l.parte) < 0.0005)));
      if (l.outra && l !== aEscrever) l.outra.value = PARTES.some((x) => Math.abs(x - l.parte) < 0.0005) ? '' : paraCampo(l.parte * 100, 0);
      l.tirar.hidden = !varias && !(l.preco > 0);
      const t = l.preco > 0 ? nota(l) : ''; l.nota.textContent = t; l.nota.hidden = !t;
    });
    juntar.hidden = g.linhas.some((l) => tudo(l.parte)) || falta() < 0.0095 || !g.linhas.every((l) => l.preco > 0);
  }
  g.desenhar = (aEscrever) => { if (lista.children.length !== g.linhas.length || g.linhas.some((l, k) => lista.children[k] !== l.el)) lista.replaceChildren(...g.linhas.map((l) => l.el)); acertar(aEscrever); };
  g.acertar = acertar;
  // Põe as linhas todas de uma vez. Sem nenhuma, fica uma vazia.
  g.por = (ls) => { g.linhas.length = 0; for (const l of ls.length ? ls : [{}]) nova(l); g.desenhar(); };
  g.porPreco = (l, px) => { l.preco = px > 0 ? Number(px.toFixed(casas())) : NaN; l.i.value = l.preco > 0 ? paraCampo(l.preco, casas()) : ''; acertar(); mudou(); };
  g.por([]);
  // O que está escrito: { cheio: preço da que fecha tudo (ou null), partes: [{ id, que, preco, parte, qtd }], erro }
  g.ler = () => {
    // Um preço que não se percebe não é o mesmo que não querer stop: sem este aviso, a posição ficava sem ele e ninguém dava por isso
    const mal = g.linhas.find((l) => l.i.value.trim() && !(l.preco >= 0));
    const ls = g.linhas.filter((l) => l.preco > 0), cheias = ls.filter((l) => tudo(l.parte) && !l.qtd), partes = ls.filter((l) => !cheias.includes(l));
    const soma = partes.reduce((s, l) => s + l.parte, 0);
    return { cheio: cheias[0]?.preco ?? null, partes: partes.map(({ id, preco, parte, qtd }) => ({ id, que, preco, parte, qtd })),
      erro: mal ? naoPercebo(mal.i.value, `no ${nome.toLowerCase()}`) : cheias.length > 1 ? `Só pode haver um ${nome.toLowerCase()} de 100 %.` : soma > 1.0005 ? `Os ${nome.toLowerCase()}s parciais somam ${pct(soma, 0)} da posição. Baixa um deles.` : '' };
  };
  return g;
}

// Quanto da posição sai em cada linha, se o preço passar por todas: as parciais levam a parte delas, a de 100 % leva o que restar
export function repartir({ cheio, partes }) {
  const soma = partes.reduce((s, x) => s + x.parte, 0);
  return [...partes.map((x) => [x.preco, x.parte]), ...(cheio > 0 && soma < 0.9995 ? [[cheio, 1 - soma]] : [])];
}
