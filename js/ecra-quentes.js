// Aba Hot coins: as moedas que estão a negociar muito mais do que o normal delas, da mais fora do normal para a menos. As contas e os pedidos às bolsas
// estão em quentes.js; o que tem de igual à aba Em alta, em ecra-lista.js.
import { el, por, preco, pctSinal, curto, num } from './util.js';
import { onde } from './ecra-moedas.js';
import { listaDeMoedas, semZeros } from './ecra-lista.js';
import { criarQuentes } from './quentes.js';

const MODOS = [['dia', '24 horas', '24 h'], ['hora', 'Última hora', '1 h']]; // o nome no PC e no telemóvel
const COLUNAS = ['', 'Moeda', 'Preço', 'Variação 24 h', 'Volume 24 h', 'Dia normal', 'Face ao normal', ''];
const vezes = (x) => `${num(x, x >= 10 ? 0 : 1)}×`;
const dolares = (x) => `${curto(x)}\u202f$`;

// raiz: a secção da aba. escolher(moeda): o que fazer quando se toca numa linha. saldos(): abrir a aba dos saldos. ir(id): passar para a outra
// lista. Devolve { mostrar(sim) }.
export function ecraQuentes(raiz, { escolher, saldos, ir, quentes = criarQuentes() }) {
  let modo = 'dia';
  const { max, candidatas } = quentes.opcoes;
  const NOTAS = {
    dia: `As ${max} moedas a negociar mais acima do normal delas nas últimas 24 horas. O normal é o dia do meio dos últimos 30. A última hora diz se ainda está a acontecer. Repara no volume: as que têm pouco são mais difíceis de comprar e vender ao preço que se vê. Não é sinal de compra nem de venda.`,
    hora: `As ${max} moedas com a última hora mais acima do habitual a esta hora do dia, nos últimos 7 dias. Só se vê nas ${candidatas} moedas com o dia mais acima do normal. Não é sinal de compra nem de venda.`,
  };
  const abas = el('div.abas.q-modo', { role: 'radiogroup', 'aria-label': 'Que volume comparar com o normal' });
  for (const [m, nome, curto] of MODOS) abas.append(el('button', { role: 'radio', 'aria-label': nome, dataset: { m }, onclick: () => { if (m === modo) return; modo = m; raiz.scrollTop = 0; lista.desenhar(); } }, el('span.so-largo', {}, nome), el('span.so-movel', {}, curto)));

  function nova(moeda) {
    const p = { n: el('span.q-n'), onde: el('small'), px: el('span.q-px'), var: el('span.q-var'), vol: el('span.q-vol'), normal: el('span.q-normal'),
      vezes: el('b'), barra: el('span.q-vezes'), outra: el('b'), deQue: el('small'), ao: el('span.q-outra'), largura: '' };
    p.barra.append(el('i'), p.vezes, el('small', {}, ' o normal')); p.ao.append(p.outra, p.deQue);
    // No telemóvel são duas linhas: em cima a moeda e o preço, em baixo o que a app mediu. No PC, cada coisa na sua coluna.
    p.e = el('button.q-linha', { dataset: { abre: moeda }, onclick: () => escolher(moeda) }, p.n, el('span.q-l1', {}, el('span.q-moeda', {}, el('b', {}, moeda), p.onde), p.px, p.var), el('span.q-l2', {}, p.barra, p.ao, p.vol, p.normal));
    return p;
  }
  function acertar(p, l, i, ls) {
    // A barra de cada linha é proporcional: cheia é a moeda mais fora do normal, ou 10× se nenhuma lá chegar
    const hora = modo === 'hora', x = hora ? l.vezesHora : l.vezes, y = hora ? l.vezes : l.vezesHora, escala = Math.max(10, hora ? ls[0].vezesHora : ls[0].vezes);
    const cor = `q-var ${l.var24 >= 0 ? 'long' : 'short'}`, largura = `${Math.max(3, Math.min(100, (x / escala) * 100)).toFixed(1)}%`;
    por(p.onde, onde(l.moeda)); por(p.px, semZeros(preco(l.px))); por(p.var, pctSinal(l.var24)); por(p.vol, dolares(hora ? l.volHora : l.vol)); por(p.normal, dolares(hora ? l.horaNormal : l.normal)); // os volumes são os da leitura escolhida
    if (p.var.className !== cor) p.var.className = cor;
    por(p.vezes, vezes(x));
    if (p.largura !== largura) { p.largura = largura; p.barra.style.setProperty('--p', largura); }
    // Ao lado, a outra leitura. Nas 24 horas é a última hora: se já está abaixo do habitual, o movimento acalmou.
    const calma = !hora && y !== null && y < 1;
    por(p.outra, y === null ? '' : calma ? 'já acalmou' : vezes(y)); por(p.deQue, y === null || calma ? '' : hora ? ' em 24 horas' : ' na última hora');
    p.ao.classList.toggle('calma', calma); p.ao.classList.toggle('sem', y === null);
    const dizer = `${l.moeda}: ${vezes(x)} o volume normal ${hora ? 'na última hora' : 'em 24 horas'}${y === null ? '' : calma ? ', já acalmou' : `, ${vezes(y)} ${hora ? 'em 24 horas' : 'na última hora'}`}. Preço ${semZeros(preco(l.px))}, ${pctSinal(l.var24)} em 24 horas. Abrir no gráfico.`;
    if (p.e.getAttribute('aria-label') !== dizer) p.e.setAttribute('aria-label', dizer);
    const dica = `${dolares(l.vol)} nas últimas 24 horas; num dia normal, ${dolares(l.normal)}.${l.volHora === null ? '' : ` Na última hora, ${dolares(l.volHora)}; o habitual a esta hora são ${dolares(l.horaNormal)}.`}`;
    if (p.e.title !== dica) p.e.title = dica;
  }
  function ver() {
    const e = quentes.estado(), hora = modo === 'hora';
    for (const b of abas.children) b.setAttribute('aria-checked', String(b.dataset.m === modo));
    por(lista.cab.children[4], hora ? 'Volume da hora' : 'Volume 24 h'); por(lista.cab.children[5], hora ? 'Hora normal' : 'Dia normal'); por(lista.cab.lastChild, hora ? 'Em 24 horas' : 'Na última hora');
    // Progresso: primeiro o dia normal de cada moeda e, depois, a última hora das candidatas
    const aVer = e.aCarregar ? [e.feitas, e.total, ''] : e.horas.aCarregar ? [e.horas.feitas, e.horas.total, 'a última hora de '] : null;
    return { linhas: quentes.lista(modo), nota: NOTAS[modo], aVer: e.erro === 'rede' || e.semLista ? null : aVer,
      vazio: e.erro === 'rede' ? 'Sem internet. A lista aparece assim que houver rede.'
        : e.erro === 'bolsas' && !e.feitas ? 'As bolsas não estão a responder. Vou continuar a tentar.'
          : e.semLista ? 'A carregar a lista de moedas…' : aVer ? 'A ver quanto se negoceia em cada moeda…'
            : hora ? 'Agora não há nenhuma moeda com a última hora fora do normal.' : 'Agora não há nenhuma moeda com volume fora do normal.' };
  }
  const lista = listaDeMoedas(raiz, { id: 'quentes', titulo: 'Hot coins', dados: quentes, colunas: COLUNAS, abas, nova, acertar, ver, saldos, ir });
  return { mostrar: lista.mostrar };
}
