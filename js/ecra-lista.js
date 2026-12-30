// O que as abas Hot coins e Em alta têm de igual: uma lista de moedas por ordem, o progresso da recolha e o filtro das que se podem comprar. O que cada
// uma mede, e como o mostra, é com ela. Tocar numa moeda abre-a no gráfico.
import { el, por, porFilhos } from './util.js';
import { mudou as mudouEstado, local, gravarLocal } from './loja.js';
import { corretorasDe, nomeCorretora } from './corretoras.js';
import * as contas from './contas.js';

// Onde se pode comprar agora: as corretoras em uso com dinheiro livre. Com menos de um dólar nenhuma aceita uma ordem.
const comDinheiro = () => contas.ativas().filter((id) => contas.livre(id) >= 1);
const frase = (v) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} e ${v.at(-1)}` : v[0] || '');
export const semZeros = (t) => (/^0,/.test(t) ? t.replace(/0+$/, '') : t);

//  id           a aba ('quentes' ou 'alta'): com ele se guarda, neste dispositivo, se o filtro está ligado
//  ir(id)       passa para a outra lista
//  dados        a recolha: mudou, comecar(), parar() e filtrar(f)
//  colunas      os cabeçalhos, no PC. abas: botões por cima da lista, se os houver
//  nova(moeda)  faz uma linha: { e: o botão, n: onde vai o número dela, … }. acertar(p, l, i, linhas) escreve nela
//  ver()        { linhas, nota, aVer, vazio }. aVer é [feitas, total, 'de que é que são'] enquanto falta alguma coisa. vazio: o que dizer sem linhas
//  saldos()     abre a aba dos saldos
// Devolve { mostrar(sim), desenhar(), cab }.
export function listaDeMoedas(raiz, { id, titulo, dados, colunas, abas, nova, acertar, ver, saldos, ir: outra }) {
  let visivel = false, marcado = false, ordem = '', dinheiro = [];
  const so = () => !!local.comprar?.[id], serve = (m) => corretorasDe(m).some((c) => dinheiro.includes(c));
  const caixa = el('input', { type: 'checkbox', checked: so(), onchange: () => { local.comprar = { ...local.comprar, [id]: caixa.checked }; gravarLocal(); filtrar(); raiz.scrollTop = 0; desenhar(); } });
  const filtrar = () => { dinheiro = comDinheiro(); dados.filtrar(so() ? serve : null); };
  const quantas = el('span'), palavra = el('span.so-largo'), conta = el('span.q-conta', { role: 'status' }, quantas, palavra), fio = el('i'), progresso = el('div.q-progresso', { hidden: true }, fio);
  const nota = el('p.q-nota'), lista = el('div.q-lista'), vazio = el('div.vazio', { hidden: true }), dizer = el('p');
  const ir = el('button.simples', { onclick: saldos }, 'Ver os saldos'); vazio.append(dizer, ir);
  const cab = el('div.q-cab', { 'aria-hidden': 'true' }, ...colunas.map((t) => el('span', {}, t))), tabela = el('div.q-tabela', { hidden: true }, cab, lista);
  // No telemóvel, as duas listas estão na mesma aba (Moedas), e passa-se de uma para a outra aqui
  const listas = el('nav.abas.so-movel', { 'aria-label': 'Que moedas ver' }, ...[['quentes', 'Hot coins'], ['alta', 'Em alta']].map(([i, t]) => el('button', i === id ? { 'aria-current': 'page' } : { onclick: () => outra(i) }, t)));
  raiz.append(el('div.q-dentro', {}, el('h2.q-titulo.so-largo', {}, titulo), nota,
    el('div.q-topo', {}, el('div.q-abas', {}, listas, ...(abas ? [abas] : [])), el('div.q-barra', {}, conta, el('label.escolha.q-filtro', {}, caixa, 'Só as que posso comprar'), progresso)), tabela, vazio));

  // As linhas ficam feitas e só muda o que está escrito nelas: se fossem refeitas a cada preço, um toque dado nesse instante perdia-se
  const feitas = new Map();
  const linhaDe = (moeda) => { if (!feitas.has(moeda)) feitas.set(moeda, nova(moeda)); return feitas.get(moeda); };
  function desenhar() {
    marcado = false;
    if (!visivel) return;
    dinheiro = comDinheiro();
    const r = ver(), nada = so() && !dinheiro.length, ls = nada ? [] : r.linhas, aVer = nada ? null : r.aVer;
    por(nota, r.nota + (so() && !nada ? ` Só as que há ${frase(dinheiro.map((c) => `na ${nomeCorretora(c)}`))}, onde tens dinheiro livre.` : ''));
    progresso.hidden = !aVer; fio.style.width = aVer?.[1] ? `${(aVer[0] / aVer[1]) * 100}%` : '0';
    por(quantas, aVer ? `A ver ${aVer[2]}${aVer[0]} de ${aVer[1]}` : ls.length === 1 ? '1 moeda' : ls.length ? `${ls.length} moedas` : ''); por(palavra, aVer ? ' moedas' : ''); // no telemóvel não cabe ao lado do filtro
    const es = ls.map((l, i) => { const p = linhaDe(l.moeda); por(p.n, String(i + 1)); acertar(p, l, i, ls); return p.e; }), novaOrdem = ls.map((l) => l.moeda).join();
    if (novaOrdem !== ordem) {
      ordem = novaOrdem; porFilhos(lista, es);
      for (const m of [...feitas.keys()]) if (!ls.some((l) => l.moeda === m)) feitas.delete(m);
    }
    tabela.hidden = !ls.length; vazio.hidden = !!ls.length; ir.hidden = !nada;
    if (!ls.length) por(dizer, nada ? 'Não tens dinheiro livre em nenhuma corretora.' : r.vazio);
  }
  // Durante a recolha chegam muitos avisos seguidos: desenha-se no máximo umas seis vezes por segundo
  const pedir = () => { if (marcado || !visivel) return; marcado = true; setTimeout(desenhar, 150); };
  dados.mudou.ouvir(pedir); mudouEstado.ouvir(pedir);

  return {
    desenhar, cab,
    // Com a aba à vista segue as moedas e pede o que faltar; escondida, pára
    mostrar(sim) {
      sim = !!sim;
      if (sim === visivel) return;
      visivel = sim;
      if (sim) { filtrar(); dados.comecar(); desenhar(); } else dados.parar();
    },
  };
}
