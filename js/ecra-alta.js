// Aba Em alta: as moedas que mais subiram nos últimos 5 dias, só entre as maiores. As contas e os pedidos estão em alta.js; o que tem de igual à aba Hot
// coins, em ecra-lista.js.
import { el, preco, pctSinal, curto } from './util.js';
import { onde } from './ecra-moedas.js';
import { listaDeMoedas, por, semZeros } from './ecra-lista.js';
import { criarAlta } from './alta.js';
import { FONTES_CAP } from './capitalizacao.js';

const COLUNAS = ['', 'Moeda', 'Preço', 'Subida em 5 dias', 'Últimos 5 dias', 'Variação 24 h', 'Market cap'];
const dolares = (x) => `${curto(x)}\u202f$`;
// O desenho do preço, numa caixa de 100 por 28: do mais antigo, à esquerda, ao de agora, à direita
const L = 100, A = 28, SVG = 'http://www.w3.org/2000/svg';
export function pontos(v) {
  const a = Math.min(...v), b = Math.max(...v), m = 2;
  return v.map((x, i) => `${((i / (v.length - 1)) * L).toFixed(1)},${(b > a ? m + (1 - (x - a) / (b - a)) * (A - 2 * m) : A / 2).toFixed(1)}`).join(' ');
}

// raiz: a secção da aba. escolher(moeda): o que fazer quando se toca numa linha. saldos(): abrir a aba dos saldos. Devolve { mostrar(sim) }.
export function ecraAlta(raiz, { escolher, saldos, alta = criarAlta() }) {
  const { max, capMinimo } = alta.opcoes;
  function nova(moeda) {
    const p = { n: el('span.q-n'), onde: el('small'), px: el('span.q-px'), sobe: el('b.a-sobe'), dia: el('b'), cap: el('span.a-cap'), tela: document.createElementNS(SVG, 'svg'), linha: document.createElementNS(SVG, 'polyline'), feito: '' };
    p.tela.setAttribute('viewBox', `0 0 ${L} ${A}`); p.tela.setAttribute('preserveAspectRatio', 'none'); p.tela.setAttribute('class', 'a-desenho'); p.tela.append(p.linha);
    p.e = el('button.q-linha', { onclick: () => escolher(moeda) }, p.n, el('span.q-l1', {}, el('span.q-moeda', {}, el('b', {}, moeda), p.onde), p.px, p.sobe),
      el('span.q-l2', {}, p.tela, el('span.a-dia', {}, el('small', {}, '24 h '), p.dia), p.cap));
    return p;
  }
  const pintar = (no, classe, x) => { const c = `${classe} ${x >= 0 ? 'long' : 'short'}`; if (no.getAttribute('class') !== c) no.setAttribute('class', c); };
  function acertar(p, l) {
    por(p.onde, onde(l.moeda)); por(p.px, semZeros(preco(l.px))); por(p.sobe, pctSinal(l.sobe, 1)); por(p.dia, pctSinal(l.var24, 1)); por(p.cap, dolares(l.cap));
    pintar(p.sobe, 'a-sobe', l.sobe); pintar(p.dia, '', l.var24); pintar(p.tela, 'a-desenho', l.sobe);
    const v = alta.desenho(l.moeda), t = v?.length > 1 ? pontos(v) : '';
    if (p.feito !== t) { p.feito = t; p.linha.setAttribute('points', t); }
    const dizer = `${l.moeda}: ${pctSinal(l.sobe, 1)} em 5 dias. Preço ${semZeros(preco(l.px))}, ${pctSinal(l.var24, 1)} em 24 horas. Market cap de ${dolares(l.cap)}. Abrir no gráfico.`;
    if (p.e.getAttribute('aria-label') !== dizer) p.e.setAttribute('aria-label', dizer);
  }
  function ver() {
    const e = alta.estado(), linhas = alta.lista(), aVer = e.aCarregar && !e.semCap && e.feitas < e.total ? [e.feitas, e.total, ''] : null;
    return { linhas, aVer: e.erro === 'rede' ? null : aVer,
      nota: `As ${max} moedas que mais subiram nos últimos 5 dias, com market cap acima de ${capMinimo / 1e6} milhões de dólares.${!aVer && linhas.at(-1)?.sobe < 0 ? ` Não há ${max} a subir: as últimas desceram.` : ''} Market cap do ${FONTES_CAP[e.de] || FONTES_CAP.coingecko}. Não é sinal de compra.`,
      vazio: e.erro === 'rede' ? 'Sem internet. A lista aparece assim que houver rede.'
        : e.erro === 'cap' ? `O ${FONTES_CAP.coingecko}, que diz o market cap de cada moeda, não está a responder. Vou continuar a tentar.`
          : e.erro === 'bolsas' && !e.feitas ? 'As bolsas não estão a responder. Vou continuar a tentar.'
            : e.semLista ? 'A carregar a lista de moedas…' : e.semCap ? 'A ver o market cap de cada moeda…' : 'A ver quanto subiu cada moeda…' };
  }
  return { mostrar: listaDeMoedas(raiz, { id: 'alta', titulo: 'Em alta', dados: alta, colunas: COLUNAS, nova, acertar, ver, saldos }).mostrar };
}
