// Escolha da corretora: a mais barata para aquela ordem, com as exceções que fazem sentido.
//
// "Mais barata" é o custo de abrir e fechar a posição: as duas comissões mais a derrapagem, que é a diferença entre o
// preço que se vê e o preço a que a ordem é mesmo executada. A comissão sozinha engana: a OKX Europa cobra o mesmo que
// a Kraken e, nas moedas pequenas, sai muito mais cara porque há pouca gente do outro lado.
import { CORRETORAS, mercadoEm, nomeCorretora } from './corretoras.js';
import { mediana, dolar } from './util.js';

// Percorre o livro para gastar `valor` dólares. Devolve o preço médio, ou null se não houver ordens que cheguem.
export function executar(niveis, valor) {
  let falta = valor, qtd = 0;
  for (const [p, q] of niveis) {
    const v = Math.min(p * q, falta);
    qtd += v / p; falta -= v;
    if (falta <= valor * 1e-9) return { preco: valor / qtd, qtd };
  }
  return null;
}
// O mesmo para uma quantidade de moedas (fechar uma posição)
export function executarQtd(niveis, qtd) {
  let falta = qtd, valor = 0;
  for (const [p, q] of niveis) {
    const x = Math.min(q, falta);
    valor += x * p; falta -= x;
    if (falta <= qtd * 1e-9) return { preco: valor / qtd, valor };
  }
  return null;
}

export const meio = (l) => (l?.compras.length && l?.vendas.length ? (l.compras[0][0] + l.vendas[0][0]) / 2 : NaN);

// Custo de abrir e fechar `valor` dólares nesta corretora, em dólares
export function custoOrdem(idc, livro, { lado, valor, tipo = 'mercado' }) {
  const taxa = CORRETORAS[idc].taxas, m = meio(livro);
  const compra = executar(livro.vendas, valor), venda = executar(livro.compras, valor);
  if (!compra || !venda) return null;
  const [entra, sai] = lado === 'long' ? [compra, venda] : [venda, compra];
  const derrapa = (x) => Math.abs(x.preco / m - 1) * valor;
  const abrir = tipo === 'limite' ? { comissao: taxa.maker * valor, derrapagem: 0 } : { comissao: taxa.taker * valor, derrapagem: derrapa(entra) };
  const fechar = { comissao: taxa.taker * valor, derrapagem: derrapa(sai) };
  return { preco: entra.preco, meio: m, abrir, fechar, total: abrir.comissao + abrir.derrapagem + fechar.comissao + fechar.derrapagem };
}

// Decide onde abrir.
//  livros: { corretora: livro }     ordem: { moeda, lado, valor, alav, tipo }
//  livre(id): saldo livre           posicoes: posições abertas       ativas: corretoras que o utilizador quer usar
//  folga: quanto aceita pagar a mais (fração do valor) para ficar numa corretora regulada
export function escolher({ livros, ordem, livre, posicoes = [], ativas, folga = 0.0002, desvioMax = 0.01 }) {
  const { moeda, lado, valor, alav } = ordem;
  const margem = valor / alav;
  const lista = [];
  const precos = ativas.map((id) => meio(livros[id])).filter(Number.isFinite);
  const ref = mediana(precos);
  for (const id of ativas) {
    const m = mercadoEm(id, moeda);
    if (!m) continue;
    const l = livros[id];
    const x = { id, custo: null, nao: '' };
    lista.push(x);
    if (!l) { x.nao = 'sem dados neste momento'; continue; }
    x.custo = valor > 0 ? custoOrdem(id, l, ordem) : null;
    x.preco = meio(l);
    if (valor > 0 && !x.custo) x.nao = 'não há ordens que cheguem do outro lado';
    else if (precos.length > 1 && Math.abs(x.preco / ref - 1) > desvioMax) x.nao = 'o preço está desviado do das outras';
    else if (alav > m.lev) x.nao = `só vai até ${m.lev}x`;
    else if (valor > 0 && margem + Math.max(0, x.custo.abrir.comissao) > livre(id) + 1e-9) x.nao = `só tens ${dolar(livre(id))} livres`;
  }
  const servem = lista.filter((x) => !x.nao && x.custo).sort((a, b) => a.custo.total - b.custo.total);
  lista.sort((a, b) => (a.nao ? 1 : 0) - (b.nao ? 1 : 0) || (a.custo?.total ?? Infinity) - (b.custo?.total ?? Infinity));

  const jaTem = posicoes.find((p) => p.moeda === moeda && p.lado === lado && ativas.includes(p.corretora));
  if (jaTem) {
    const x = lista.find((y) => y.id === jaTem.corretora);
    if (x && !x.nao) return { lista, id: x.id, razao: `Já tens ${moeda} ${lado} na ${nomeCorretora(x.id)}, por isso reforça lá.` };
  }
  if (!servem.length) return { lista, id: null, razao: '' };
  let s = servem[0];
  let razao = servem.length > 1 ? `${dolar(servem[1].custo.total - s.custo.total)} mais barata do que a ${nomeCorretora(servem[1].id)}.` : 'É a única que serve para esta ordem.';
  if (!CORRETORAS[s.id].ue) {
    const reg = servem.find((x) => CORRETORAS[x.id].ue);
    if (reg && reg.custo.total - s.custo.total <= folga * valor) {
      razao = `Custa só mais ${dolar(reg.custo.total - s.custo.total)} do que a ${nomeCorretora(s.id)} e é regulada na UE.`;
      s = reg;
    }
  }
  const semSaldo = lista.find((x) => x.nao.startsWith('só tens') && x.custo && x.custo.total < s.custo.total);
  if (semSaldo) razao = `A ${nomeCorretora(semSaldo.id)} seria ${dolar(s.custo.total - semSaldo.custo.total)} mais barata, mas ${semSaldo.nao}.`;
  return { lista, id: s.id, razao };
}
