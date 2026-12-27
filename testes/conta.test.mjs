import { certo, perto, fim } from './base.mjs';
const { usarMercados } = await import('../js/corretoras.js');
usarMercados({ corretoras: {
  kraken: { SOL: { s: 'PF_SOLUSD', lev: 10, mm: 0.05 }, BTC: { s: 'PF_XBTUSD', lev: 10, mm: 0.05 } },
  bitstamp: { SOL: { s: 'solusd-perp', lev: 10, mm: 0.05 } },
  hyperliquid: { SOL: { s: 'SOL', lev: 20, mm: 0.025 }, WIF: { s: 'WIF', lev: 3, mm: 1 / 6 } } } });
const L = await import('../js/loja.js');
const C = await import('../js/conta.js');
const R = await import('../js/rota.js');
const livro = (m, passo = 0.01, q = 100) => ({ compras: Array.from({ length: 50 }, (_, i) => [m - passo * (i + 1), q]), vendas: Array.from({ length: 50 }, (_, i) => [m + passo * (i + 1), q]) });
const limpar = () => L.recomecarSimulacao({ kraken: 1000, bitstamp: 1000, hyperliquid: 1000 });
const l100 = livro(100);

console.log('Execução no livro');
certo('preço médio de uma ordem que come vários níveis', perto(R.executar([[100, 1], [101, 1], [102, 10]], 100 + 101 + 51).preco, 252 / 2.5));
certo('sem ordens que cheguem dá null', R.executar([[100, 1]], 500) === null);
const c = R.custoOrdem('kraken', l100, { lado: 'long', valor: 1000 });
certo('custo = 2 comissões + 2 derrapagens', perto(c.total, 1000 * 0.0005 * 2 + 2 * (1000 * 0.01 / 100), 1e-3), c.total);
certo('limite paga maker e não derrapa a abrir', perto(R.custoOrdem('bitstamp', l100, { lado: 'long', valor: 1000, tipo: 'limite' }).abrir.comissao, -0.05));

console.log('Liquidação');
certo('long 10x, manutenção 5%', perto(C.precoLiquidacao({ lado: 'long', entrada: 100, alav: 10, corretora: 'kraken', moeda: 'SOL' }), 90 / 0.95));
certo('short 10x, manutenção 5%', perto(C.precoLiquidacao({ lado: 'short', entrada: 100, alav: 10, corretora: 'kraken', moeda: 'SOL' }), 110 / 1.05));
certo('long 1x não se liquida', C.precoLiquidacao({ lado: 'long', entrada: 100, alav: 1, corretora: 'kraken', moeda: 'SOL' }) === 0);

console.log('Abrir, fechar em parte e fechar');
limpar();
let p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 95, alvo: 110 }, l100);
certo('entrou acima do meio', p.entrada > 100 && p.entrada < 100.02, p.entrada);
certo('margem = valor / alavancagem', perto(p.margem, 200, 1e-9), p.margem);
certo('saldo livre desceu margem e comissão', perto(C.livre('kraken'), 1000 - 200 - p.comissoes, 1e-9));
C.fechar(p.id, 0.5, livro(104));
p = C.posicoes()[0];
certo('metade fechada', perto(p.qtd, 1000 / p.entrada / 2, 1e-6) && perto(p.margem, 100, 1e-6));
certo('lucro da metade', perto(p.realizado, (103.99 - p.entrada) * p.eventos[1].qtd, 1e-9));
C.fechar(p.id, 1, livro(104));
certo('ficou no histórico', C.posicoes().length === 0 && C.historico().length === 1 && C.historico()[0].motivo === 'fechada por ti');
certo('saldo = inicial + ganho − comissões', perto(C.saldo('kraken'), 1000 + C.historico()[0].realizado - C.historico()[0].comissoes));
certo('margem toda libertada', C.emUso('kraken') === 0);

console.log('Stops, alvos e liquidação');
limpar();
C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 95, alvo: 110 }, l100);
certo('preço a meio não faz nada', C.avaliar('kraken', 'SOL', 97).length === 0);
certo('outra corretora não mexe', C.avaliar('hyperliquid', 'SOL', 90).length === 0 && C.posicoes().length === 1);
let f = C.avaliar('kraken', 'SOL', 94.9);
certo('stop disparou ao preço mark', f[0]?.que === 'stop' && f[0].p.saida === 94.9);
C.abrirMercado({ moeda: 'SOL', lado: 'short', corretora: 'kraken', valor: 1000, alav: 5, stop: 105, alvo: 90 }, l100);
f = C.avaliar('kraken', 'SOL', 89);
certo('alvo do short', f[0]?.que === 'alvo' && f[0].p.saida === 90 && f[0].p.realizado > 0);
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 5000, alav: 10 }, l100);
f = C.avaliar('kraken', 'SOL', 80);
certo('liquidada: perde a margem toda, nem mais nem menos', f[0]?.que === 'liquidada' && perto(C.saldo('kraken'), 1000 - p.margem - p.comissoes, 1e-9), C.saldo('kraken'));

console.log('Regras');
limpar();
const falha = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
certo('stop do lado errado', /abaixo/.test(falha(() => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 100, alav: 2, stop: 101 }, l100))));
certo('stop para lá da liquidação', /liquidação/.test(falha(() => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 100, alav: 10, stop: 90 }, l100))));
certo('sem saldo', /livres/.test(falha(() => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 20000, alav: 10 }, livro(100, 0.01, 1e5)))));
C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 100, alav: 2 }, l100);
certo('não abre o contrário na mesma corretora', /Fecha-o/.test(falha(() => C.abrirMercado({ moeda: 'SOL', lado: 'short', corretora: 'kraken', valor: 100, alav: 2 }, l100))));
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 300, alav: 3 }, livro(120));
certo('reforço junta e faz a média', C.posicoes().length === 1 && perto(p.entrada, (100.01 * (100 / 100.01) + 120.01 * (300 / 120.01)) / (100 / 100.01 + 300 / 120.01), 1e-6));
certo('margem do reforço', perto(p.margem, 50 + 100, 1e-6));
certo('ajustar o stop', C.ajustar(p.id, { stop: 110 }, 118).stop === 110);
certo('stop na entrada cobre as comissões', C.precoSemPerda(p) > p.entrada);

console.log('Ordens limite');
limpar();
C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'bitstamp', valor: 500, alav: 5, preco: 98, stop: 95 });
certo('prende margem', perto(C.emUso('bitstamp'), 100));
certo('não executa acima', C.avaliar('bitstamp', 'SOL', 98.5).length === 0);
f = C.avaliar('bitstamp', 'SOL', 97.9);
certo('executa ao preço da ordem e com a comissão de maker', f[0]?.que === 'limite' && C.posicoes()[0].entrada === 98 && C.posicoes()[0].comissoes < 0 && C.ordens().length === 0);

console.log('Recuperar o tempo em que a app esteve fechada');
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'hyperliquid', valor: 500, alav: 5, stop: 95, alvo: 110 }, l100);
const t0 = Math.floor(p.aberta / 1000) + 60;
f = C.recuperar('SOL', [{ t: t0 - 600, o: 90, h: 90, l: 80, c: 90 }, { t: t0, o: 100, h: 101, l: 99, c: 100 }, { t: t0 + 60, o: 100, h: 112, l: 94, c: 100 }]);
certo('ignora velas anteriores à abertura e, na dúvida, conta o stop', f.length === 1 && f[0].que === 'stop' && f[0].p.saida === 95);

console.log('Ordens a limite para fechar');
limpar();
const erroDe = (fn) => { try { fn(); return ''; } catch (x) { return x.message; } };
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 95, alvo: 120 }, l100);
const qtd0 = p.qtd, livreAntes = C.livre('kraken');
certo('num long, o preço da ordem de fecho tem de ficar acima do atual', /acima do atual/.test(erroDe(() => C.fecharLimite(p.id, { preco: 99, qtd: qtd0 / 2 }, 100))) && /acima do atual/.test(erroDe(() => C.fecharLimite(p.id, { preco: 100, qtd: qtd0 / 2 }, 100))));
certo('sem preço atual não se põe a ordem', /não há preço/.test(erroDe(() => C.fecharLimite(p.id, { preco: 105, qtd: 1 }))));
let o1 = C.fecharLimite(p.id, { preco: 105, qtd: qtd0 / 2 }, 100);
certo('ordem de fecho guardada com a posição, o lado dela e a quantidade em moedas', o1.tipo === 'fecho' && o1.pid === p.id && o1.lado === 'long' && perto(o1.qtd, qtd0 / 2) && C.ordens().length === 1 && C.fechos(p.id).length === 1);
certo('uma ordem de fecho não prende margem', perto(C.livre('kraken'), livreAntes, 1e-9));
certo('uma versão antiga da app não a toma por ordem de entrada (não fica com o estado pendente)', o1.estado !== 'pendente' && o1.valor === undefined);
certo('não deixa pôr ordens para mais do que a posição tem', /só dá para pôr mais 50/.test(erroDe(() => C.fecharLimite(p.id, { preco: 106, qtd: qtd0 * 0.6 }, 100))), erroDe(() => C.fecharLimite(p.id, { preco: 106, qtd: qtd0 * 0.6 }, 100)));
let o2 = C.fecharLimite(p.id, { preco: 108, qtd: qtd0 / 2 }, 100);
certo('com a posição toda coberta por ordens, recusa mais', /posição toda/.test(erroDe(() => C.fecharLimite(p.id, { preco: 109, qtd: 0.01 }, 100))));
certo('abaixo do preço da ordem não executa', C.avaliar('kraken', 'SOL', 104.9).length === 0 && C.fechos(p.id).length === 2);
f = C.avaliar('kraken', 'SOL', 105.3);
p = C.posicoes()[0];
const ev = p.eventos.at(-1);
certo('executa ao preço da ordem, não ao do mercado, e só a parte pedida', f.length === 1 && f[0].que === 'fecho' && ev.preco === 105 && perto(ev.qtd, qtd0 / 2) && perto(p.qtd, qtd0 / 2) && ev.motivo === 'ordem limite' && ev.tipo === 'parcial');
certo('paga a comissão maker', perto(ev.comissao, 105 * (qtd0 / 2) * 0.0002, 1e-9), ev.comissao);
certo('a outra ordem continua à espera', C.fechos(p.id).length === 1 && C.fechos(p.id)[0].id === o2.id);
C.cancelar(o2.id);
certo('cancela-se como as outras', C.fechos(p.id).length === 0 && C.ordens().length === 0);
// A posição fecha por outra razão: as ordens de fecho dela deixam de valer
o2 = C.fecharLimite(p.id, { preco: 108, qtd: p.qtd }, 106);
f = C.avaliar('kraken', 'SOL', 94);
certo('saiu no stop: a ordem de fecho fica cancelada e não executa depois', f.length === 1 && f[0].que === 'stop' && C.ordens().length === 0 && C.avaliar('kraken', 'SOL', 109).length === 0 && L.estado.sim.ordens[o2.id].estado === 'cancelada');
// Fecha tudo por ordem limite
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'short', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
certo('num short, o preço tem de ficar abaixo do atual', /abaixo do atual/.test(erroDe(() => C.fecharLimite(p.id, { preco: 101, qtd: p.qtd }, 100))));
C.fecharLimite(p.id, { preco: 96, qtd: p.qtd }, 100);
certo('short: acima do preço da ordem não executa', C.avaliar('kraken', 'SOL', 96.1).length === 0);
f = C.avaliar('kraken', 'SOL', 95.5);
certo('short fechado todo pela ordem: vai para o histórico com o motivo certo', f.length === 1 && f[0].que === 'fecho' && C.posicoes().length === 0 && C.historico()[0].motivo === 'ordem limite' && C.historico()[0].saida === 96 && C.historico()[0].realizado > 0);
// Fechar à mão uma parte: a ordem de fecho fica com a quantidade dela, mas nunca fecha mais do que resta
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
C.fecharLimite(p.id, { preco: 110, qtd: p.qtd }, 100);
C.fechar(p.id, 0.75, livro(102));
f = C.avaliar('kraken', 'SOL', 110);
certo('depois de fechar 75 % à mão, a ordem fecha só o que resta', f.length === 1 && C.posicoes().length === 0 && perto(C.historico()[0].eventos.at(-1).qtd, p.qtd * 0.25, 1e-9));
// O preço salta por cima de uma ordem de fecho e do alvo no mesmo instante
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, alvo: 110 }, l100);
C.fecharLimite(p.id, { preco: 105, qtd: p.qtd * 0.5 }, 100);
C.fecharLimite(p.id, { preco: 112, qtd: p.qtd * 0.5 }, 100);
f = C.avaliar('kraken', 'SOL', 113);
certo('salto por cima de tudo: primeiro a ordem de fecho mais perto, depois o alvo, e a ordem para lá do alvo não executa', f.length === 2 && f[0].que === 'fecho' && f[1].que === 'alvo' && C.posicoes().length === 0 && C.ordens().length === 0 && C.historico()[0].eventos.at(-2).preco === 105 && C.historico()[0].eventos.at(-1).preco === 110, f.map((x) => x.que));
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'short', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
C.fecharLimite(p.id, { preco: 97, qtd: p.qtd * 0.25 }, 100);
C.fecharLimite(p.id, { preco: 95, qtd: p.qtd * 0.25 }, 100);
f = C.avaliar('kraken', 'SOL', 94);
certo('short sem alvo: as duas ordens executam, da mais perto para a mais longe', f.length === 2 && f.every((x) => x.que === 'fecho') && C.posicoes()[0].eventos.at(-2).preco === 97 && C.posicoes()[0].eventos.at(-1).preco === 95 && perto(C.posicoes()[0].qtd, p.qtd * 0.5, 1e-9));
// Mudar o preço de uma ordem de fecho
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
o1 = C.fecharLimite(p.id, { preco: 105, qtd: p.qtd / 2 }, 100);
certo('mudar o preço de uma ordem de fecho', C.mudarFecho(o1.id, 103, 100).preco === 103 && C.fechos(p.id)[0].preco === 103 && perto(C.fechos(p.id)[0].qtd, p.qtd / 2));
certo('não deixa mudar para o lado errado do preço, e a ordem fica como estava', /acima do atual/.test(erroDe(() => C.mudarFecho(o1.id, 99, 100))) && C.fechos(p.id)[0].preco === 103);
f = C.avaliar('kraken', 'SOL', 103.2);
certo('executa ao preço novo', f.length === 1 && f[0].que === 'fecho' && f[0].p.eventos.at(-1).preco === 103);
certo('uma ordem que já executou não se muda', /já não está à espera/.test(erroDe(() => C.mudarFecho(o1.id, 104, 100))));
certo('validarFecho: num short tem de ficar abaixo', /abaixo do atual/.test(C.validarFecho('short', 100, 100.5)) && C.validarFecho('short', 100, 99) === '' && C.validarFecho('long', 100, 101) === '');
// A posição fechou noutro dispositivo com uma versão antiga, que não sabe cancelar as ordens de fecho: aqui deixam de contar
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
o1 = C.fecharLimite(p.id, { preco: 105, qtd: p.qtd }, 100);
L.estado.sim.posicoes[p.id] = { ...L.estado.sim.posicoes[p.id], estado: 'fechada', fechada: Date.now(), qtd: 0 };
certo('ordem de fecho de uma posição que já fechou não aparece nem executa', C.ordens().length === 0 && C.avaliar('kraken', 'SOL', 106).length === 0);
// Com a app fechada
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'hyperliquid', valor: 500, alav: 5, stop: 95, alvo: 110 }, l100);
C.fecharLimite(p.id, { preco: 104, qtd: p.qtd / 2 }, 100);
C.fecharLimite(p.id, { preco: 115, qtd: p.qtd / 2 }, 100);
const t1 = Math.floor(Date.now() / 1000) + 120;
f = C.recuperar('SOL', [{ t: t1, o: 100, h: 104.5, l: 99, c: 103 }]);
certo('app fechada: a vela chegou à ordem de fecho e ela conta, ao preço dela', f.length === 1 && f[0].que === 'fecho' && f[0].p.eventos.at(-1).preco === 104 && f[0].p.eventos.at(-1).estimado === true && perto(C.posicoes()[0].qtd, p.qtd / 2));
f = C.recuperar('SOL', [{ t: t1 + 60, o: 103, h: 116, l: 102, c: 115 }]);
certo('app fechada: o alvo vem antes de uma ordem de fecho mais longe, e essa fica cancelada', f.length === 1 && f[0].que === 'alvo' && C.posicoes().length === 0 && C.ordens().length === 0);
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'hyperliquid', valor: 500, alav: 5, stop: 95 }, l100);
C.fecharLimite(p.id, { preco: 104, qtd: p.qtd }, 100);
f = C.recuperar('SOL', [{ t: t1, o: 100, h: 105, l: 94, c: 100 }]);
certo('app fechada: se a mesma vela toca no stop e na ordem de fecho, conta o stop', f.length === 1 && f[0].que === 'stop' && C.ordens().length === 0);

console.log('Escolha da corretora');
const livros = { kraken: livro(100, 0.02), bitstamp: livro(100, 0.01), hyperliquid: livro(100, 0.005) };
const ativas = ['kraken', 'bitstamp', 'hyperliquid'];
const base = { livros, ativas, livre: () => 1000, folga: 0.0002 };
let e = R.escolher({ ...base, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('ganha a mais barata no total', e.id === 'bitstamp', JSON.stringify(e.lista.map((x) => [x.id, x.custo?.total])));
e = R.escolher({ ...base, ordem: { moeda: 'WIF', lado: 'long', valor: 1000, alav: 3 } });
certo('só existe numa', e.id === 'hyperliquid' && /única/.test(e.razao));
e = R.escolher({ ...base, livre: (i) => (i === 'bitstamp' ? 10 : 1000), ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('sem saldo passa à seguinte e diz porquê', e.id === 'kraken' || e.id === 'hyperliquid', e.id); certo('  razão fala do saldo', /Bitstamp seria/.test(e.razao), e.razao);
e = R.escolher({ ...base, ativas: ['kraken', 'hyperliquid'], livros: { ...livros, kraken: livro(100, 0.005) }, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('diferença mínima: fica na regulada', e.id === 'kraken' && /regulada/.test(e.razao), e.id + e.razao);
e = R.escolher({ ...base, ativas: ['kraken', 'hyperliquid'], folga: 0, livros: { ...livros, kraken: livro(100, 0.005) }, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('sem folga ganha a mais barata', e.id === 'hyperliquid');
e = R.escolher({ ...base, posicoes: [{ moeda: 'SOL', lado: 'long', corretora: 'kraken' }], ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('já tem posição: reforça lá', e.id === 'kraken' && /reforça/.test(e.razao));
e = R.escolher({ ...base, livros: { ...livros, bitstamp: livro(119, 0.01) }, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 } });
certo('preço desviado fica de fora', e.id !== 'bitstamp' && /desviado/.test(e.lista.find((x) => x.id === 'bitstamp').nao));
e = R.escolher({ ...base, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 15 } });
certo('alavancagem acima do teto', e.id === 'hyperliquid');

console.log('Sincronização');
{
  // Dois dispositivos com a mesma conta: 'noutro' corre uma coisa com uma cópia do estado e devolve o que lá ficou
  const copia = () => structuredClone(L.estado), noutro = (de, fn) => { const meu = copia(); L.receberTudo(de); fn(); const o = copia(); L.receberTudo(meu); return o; };
  limpar();
  C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', preco: 99, valor: 500, alav: 5 });
  let base = copia(), b1 = noutro(base, () => C.avaliar('kraken', 'SOL', 98.9));
  C.avaliar('kraken', 'SOL', 98.8); L.receber(b1);
  certo('dois dispositivos executam a mesma ordem limite: fica uma posição só', C.posicoes().length === 1 && perto(C.posicoes()[0].qtd, 500 / 99) && C.ordens().length === 0, JSON.stringify(C.posicoes().map((x) => x.id)));
  C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', preco: 95, valor: 475, alav: 5 }); // reforço
  base = copia(); b1 = noutro(base, () => C.avaliar('kraken', 'SOL', 94.9)); C.avaliar('kraken', 'SOL', 94.8); L.receber(b1);
  certo('  e o reforço também só conta uma vez', C.posicoes().length === 1 && perto(C.posicoes()[0].qtd, 500 / 99 + 5) && C.posicoes()[0].eventos.length === 2, C.posicoes()[0].qtd);
  // A posição já veio do outro dispositivo, mas a ordem ainda aparece aqui à espera
  const o = Object.values(L.estado.sim.ordens).find((z) => z.estado === 'feita'); L.estado.sim.ordens[o.id] = { ...o, estado: 'pendente' };
  certo('  nem se a ordem ainda aparecer à espera', C.avaliar('kraken', 'SOL', 94).filter((x) => x.que === 'limite').length === 0 && C.posicoes().length === 1 && C.ordens().length === 0);
  // Mexeu-se no stop num, cancelou-se uma ordem no outro
  limpar();
  const p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 5, stop: 95 }, l100), x = C.abrirLimite({ moeda: 'ETH', lado: 'long', corretora: 'kraken', preco: 99, valor: 100, alav: 5 });
  b1 = noutro(copia(), () => C.ajustar(p.id, { stop: 90 }, 100)); C.cancelar(x.id); L.receber(b1);
  certo('cada dispositivo muda uma coisa: ficam as duas', C.posicoes()[0].stop === 90 && C.ordens().length === 0);
  // Relógio adiantado noutro dispositivo
  L.estado.sim.posicoes[p.id].upd = Date.now() + 60000; const adiantado = copia();
  C.ajustar(p.id, { stop: 92 }, 100); L.receber(adiantado);
  certo('com o relógio do outro adiantado, ganha na mesma a alteração feita depois', C.posicoes()[0].stop === 92);
  // Mesma hora, conteúdo diferente
  const m1 = { sim: { posicoes: { x: { id: 'x', upd: 5, v: 'a' } }, visto: 7 } }, m2 = { sim: { posicoes: { x: { id: 'x', upd: 5, v: 'b' } }, visto: 9 } };
  certo('à mesma hora, todos escolhem o mesmo', JSON.stringify(L.juntar(m1, m2).sim) === JSON.stringify(L.juntar(m2, m1).sim) && L.juntar(m1, m2).sim.visto === 9);
  // aDisparar diz o mesmo que avaliar
  let iguais = true, dispararam = 0;
  for (let k = 0; k < 3000 && iguais; k++) {
    limpar();
    const s = k % 2 ? 'long' : 'short', d = s === 'long' ? 1 : -1, r = () => Math.random();
    const q = C.abrirMercado({ moeda: 'SOL', lado: s, corretora: 'kraken', valor: 300, alav: 5, stop: r() < 0.6 ? 100 - d * (2 + 8 * r()) : null, alvo: r() < 0.6 ? 100 + d * (2 + 8 * r()) : null }, l100);
    if (r() < 0.5) C.fecharLimite(q.id, { preco: 100 + d * (1 + 9 * r()), qtd: q.qtd / 2 }, 100);
    if (r() < 0.5) C.abrirLimite({ moeda: 'SOL', lado: s, corretora: 'kraken', preco: 100 - d * (1 + 9 * r()), valor: 100, alav: 5 });
    const px = 100 + (r() * 2 - 1) * 25, diz = C.aDisparar('kraken', 'SOL', px), fez = C.avaliar('kraken', 'SOL', px).length > 0;
    iguais = diz === fez; dispararam += fez;
  }
  certo('saber se um preço dispara alguma coisa dá o mesmo que disparar (3000 casos)', iguais && dispararam > 500 && dispararam < 2900, dispararam);
  // Um stop posto agora noutro dispositivo não dispara com velas de antes
  limpar();
  const v = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 5, stop: 90 }, l100), agora = Date.now();
  L.estado.sim.posicoes[v.id] = { ...L.estado.sim.posicoes[v.id], aberta: agora - 864e5, stop: 98, upd: agora - 36e5 };
  const vela = (min, l) => ({ t: Math.floor(agora / 1000) - min * 60, o: 100, h: 101, l, c: 100 });
  certo('app fechada: o stop não dispara com um preço anterior a ele ter mudado', C.recuperar('SOL', [vela(600, 95), vela(120, 97)]).length === 0);
  certo('  mas dispara com um preço de depois', C.recuperar('SOL', [vela(600, 95), vela(30, 97)]).map((z) => z.que).join() === 'stop');
}
const a = { sim: { posicoes: { x: { id: 'x', upd: 5, v: 'a' }, y: { id: 'y', upd: 1 } } }, prefs: { rsi: 14, upd: 3 } };
const b = { sim: { posicoes: { x: { id: 'x', upd: 9, v: 'b' }, z: { id: 'z', upd: 1 } } }, prefs: { rsi: 21, upd: 2 } };
const ab = L.juntar(a, b), ba = L.juntar(b, a);
certo('junta sem perder nada e ganha o mais recente', ab.sim.posicoes.x.v === 'b' && ab.sim.posicoes.y && ab.sim.posicoes.z && ab.prefs.rsi === 14);
certo('a ordem não interessa', JSON.stringify(Object.entries(ab.sim.posicoes).sort()) === JSON.stringify(Object.entries(ba.sim.posicoes).sort()));
const da = L.juntar({ desenhos: { f: { id: 'f', moeda: 'BTC', tipo: 'fib', upd: 5 }, g: { id: 'g', moeda: 'BTC', upd: 2 } } }, { desenhos: { f: { id: 'f', apagado: true, upd: 9 }, h: { id: 'h', moeda: 'ETH', upd: 1 } } });
certo('desenhos: junta os dos dois lados e o que se apagou não volta', da.desenhos.f.apagado && da.desenhos.g.upd === 2 && da.desenhos.h.moeda === 'ETH');
L.guardarDesenho({ id: 'q', moeda: 'SOL', tipo: 'vwap', a: { t: 1, p: 2 } }); certo('desenhos: guardam-se por moeda', L.desenhosDe('SOL').length === 1 && L.desenhosDe('BTC').length === 0);
L.apagarDesenho('q'); certo('desenhos: apagar esconde', L.desenhosDe('SOL').length === 0 && L.estado.desenhos.q.apagado);
const velho = L.completar({ prefs: { rsi: 21, mostrar: { cvd: true }, aba: { rsi: true, cvd: false, preco: true } } }).prefs;
certo('preferências de uma versão antiga: mantém as escolhas e ganha as novas', velho.rsi === 21 && velho.aba.cvd === false && velho.aba.preco && velho.aba.oi === true && velho.fib.niveis.length === 15 && velho.oi.so === 'todas');
fim();
