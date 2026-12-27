// Escolha da corretora: a mais barata para aquela ordem, com as exceções que fazem sentido.
//
// "Mais barata" é o custo de abrir e fechar a posição: as duas comissões mais a derrapagem, que é a diferença entre o
// preço que se vê e o preço a que a ordem é mesmo executada. A comissão sozinha engana: a OKX Europa cobra o mesmo que
// a Kraken e, nas moedas pequenas, sai muito mais cara porque há pouca gente do outro lado.
import { CORRETORAS, mercadoEm, nomeCorretora, taxasDe } from './corretoras.js';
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
export function custoOrdem(idc, livro, { moeda, lado, valor, tipo = 'mercado' }) {
  const taxa = taxasDe(idc, moeda), m = meio(livro);
  const compra = executar(livro.vendas, valor), venda = executar(livro.compras, valor);
  if (!compra || !venda) return null;
  const [entra, sai] = lado === 'long' ? [compra, venda] : [venda, compra];
  const derrapa = (x) => Math.abs(x.preco / m - 1) * valor;
  const abrir = tipo === 'limite' ? { comissao: taxa.maker * valor, derrapagem: 0 } : { comissao: taxa.taker * valor, derrapagem: derrapa(entra) };
  const fechar = { comissao: taxa.taker * valor, derrapagem: derrapa(sai) };
  return { preco: entra.preco, meio: m, abrir, fechar, total: abrir.comissao + abrir.derrapagem + fechar.comissao + fechar.derrapagem };
}

// Decide onde abrir.
//  livros: { corretora: livro }     ordem: { moeda, lado, valor, alav, tipo } ou, em vez do valor, a margem que se quer usar
//  livre(id): saldo livre           posicoes: posições abertas       ativas: corretoras que o utilizador quer usar
//  folga: quanto aceita pagar a mais (fração do valor) para ficar numa corretora regulada
//  grafico: o preço que se vê no gráfico, se o houver
// Devolve { id, razao, lista }. Na lista, cada corretora traz o valor e a alavancagem com que a ordem lá entra e, se não servir, porquê
// (nao). Uma que não vá até à alavancagem pedida serve na mesma, com o máximo dela (menos), mas só se nenhuma outra servir: a posição é
// do mesmo tamanho e fica mais margem de lado.
export function escolher({ livros, ordem, livre, posicoes = [], ativas, folga = 0.0002, desvioMax = 0.01, grafico = NaN }) {
  const { moeda, lado } = ordem, lista = [];
  const precos = ativas.map((id) => meio(livros[id])).filter(Number.isFinite);
  const ref = mediana(precos);
  for (const id of ativas) {
    const m = mercadoEm(id, moeda);
    if (!m) continue;
    const l = livros[id], alav = Math.min(ordem.alav, m.lev), valor = ordem.margem > 0 ? ordem.margem * alav : ordem.valor;
    const x = { id, custo: null, nao: '', alav, valor, menos: alav < ordem.alav };
    lista.push(x);
    if (!l) { x.nao = 'sem dados neste momento'; continue; }
    x.custo = valor > 0 ? custoOrdem(id, l, { ...ordem, valor }) : null;
    x.preco = meio(l);
    const precisa = x.custo ? valor / alav + Math.max(0, x.custo.abrir.comissao) : 0;
    if (valor > 0 && !x.custo) x.nao = 'não há ordens que cheguem do outro lado';
    else if (precos.length > 1 && Math.abs(x.preco / ref - 1) > desvioMax) x.nao = 'o preço está desviado do das outras';
    else if (grafico > 0 && Math.abs(x.preco / grafico - 1) > 0.05) x.nao = 'o preço não é o do gráfico: pode ser outra moeda com o mesmo nome';
    else if (precisa > livre(id) + 1e-9) Object.assign(x, { nao: `só tens ${dolar(livre(id))} livres`, precisa, falta: precisa - livre(id) });
  }
  // Compara-se o custo por dólar de posição: pela margem, o tamanho pode não ser o mesmo em todas
  const custa = (x) => (x.custo ? x.custo.total / x.valor : Infinity), mais = (a, b) => dolar((custa(a) - custa(b)) * b.valor);
  lista.sort((a, b) => (a.nao ? 1 : 0) - (b.nao ? 1 : 0) || custa(a) - custa(b) || 0);
  const todas = lista.filter((x) => !x.nao && x.custo), servem = todas.some((x) => !x.menos) ? todas.filter((x) => !x.menos) : todas;
  // O que muda quando a corretora não chega à alavancagem pedida
  const comMenos = (x) => (!x.menos ? '' : ` Vai a ${x.alav}x, o máximo dela: ${ordem.margem > 0 ? `a posição fica em ${dolar(x.valor)}.` : `reserva ${dolar(x.valor / x.alav)} de margem em vez de ${dolar(x.valor / ordem.alav)}.`}`);

  const jaTem = posicoes.find((p) => p.moeda === moeda && p.lado === lado && ativas.includes(p.corretora));
  if (jaTem) {
    const x = lista.find((y) => y.id === jaTem.corretora);
    if (x && !x.nao) return { lista, id: x.id, razao: `Já tens ${moeda} ${lado} na ${nomeCorretora(x.id)}, por isso reforça lá.${comMenos(x)}` };
  }
  if (!servem.length) return { lista, id: null, razao: '' };
  let s = servem[0];
  let razao = servem.length > 1 ? `${mais(servem[1], s)} mais barata do que a ${nomeCorretora(servem[1].id)}.` : lista.length > 1 ? 'É a única que serve para esta ordem.' : 'É a única das tuas que tem esta moeda.';
  if (!CORRETORAS[s.id].ue) {
    const reg = servem.find((x) => CORRETORAS[x.id].ue);
    if (reg && custa(reg) - custa(s) <= folga) {
      razao = `Custa só mais ${mais(reg, s)} do que a ${nomeCorretora(s.id)} e é regulada na UE.`;
      s = reg;
    }
  }
  const melhor = lista.find((x) => (x.falta || (x.menos && !x.nao && !s.menos)) && custa(x) < custa(s));
  if (melhor) razao = `A ${nomeCorretora(melhor.id)} seria ${mais(s, melhor)} mais barata, mas ${melhor.falta ? `só lá tens ${dolar(livre(melhor.id))} livres` : `só vai até ${melhor.alav}x`}.`;
  return { lista, id: s.id, razao: razao + comMenos(s) };
}
