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
certo('executa ao preço da ordem, não ao do mercado, e só a parte pedida', f.length === 1 && f[0].que === 'fecho' && ev.preco === 105 && perto(ev.qtd, qtd0 / 2) && perto(p.qtd, qtd0 / 2) && ev.motivo === 'alvo parcial' && ev.tipo === 'parcial');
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
certo('short fechado todo pela ordem: vai para o histórico com o motivo certo', f.length === 1 && f[0].que === 'fecho' && C.posicoes().length === 0 && C.historico()[0].motivo === 'alvo parcial' && C.historico()[0].saida === 96 && C.historico()[0].realizado > 0);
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
certo('mudar o preço de uma ordem de fecho', C.mudarSaida(o1.id, 103, 100).preco === 103 && C.fechos(p.id)[0].preco === 103 && perto(C.fechos(p.id)[0].qtd, p.qtd / 2));
certo('não deixa mudar para o lado errado do preço, e a ordem fica como estava', /acima do preço/.test(erroDe(() => C.mudarSaida(o1.id, 99, 100))) && C.fechos(p.id)[0].preco === 103);
f = C.avaliar('kraken', 'SOL', 103.2);
certo('executa ao preço novo', f.length === 1 && f[0].que === 'fecho' && f[0].p.eventos.at(-1).preco === 103);
certo('uma ordem que já executou não se muda', /já não está à espera/.test(erroDe(() => C.mudarSaida(o1.id, 104, 100))));
certo('validarFecho: num short tem de ficar abaixo', /abaixo do atual/.test(C.validarFecho('short', 100, 100.5)) && C.validarFecho('short', 100, 99) === '' && C.validarFecho('long', 100, 101) === '');
// A posição fechou noutro dispositivo com uma versão antiga, que não sabe cancelar as ordens de fecho: aqui deixam de contar
limpar();
p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5 }, l100);
o1 = C.fecharLimite(p.id, { preco: 105, qtd: p.qtd }, 100);
L.porRegisto('posicoes', { ...L.estado.sim.posicoes[p.id], estado: 'fechada', fechada: Date.now(), qtd: 0 });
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

console.log('Stops e alvos parciais');
{
  const deNovo = () => L.receberTudo({ sim: { saldos: { kraken: 1e4, bitstamp: 1e4, hyperliquid: 1e4 } } }); // sem o rasto das anteriores
  const abre = (extra = {}) => { deNovo(); return C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'hyperliquid', valor: 1000, alav: 5, ...extra }, l100); };
  const q = () => C.posicoes()[0]?.qtd ?? 0, aberto = () => C.posicoes().length;
  let p = abre({ partes: [{ que: 'alvo', preco: 104, parte: 0.5 }, { que: 'alvo', preco: 108, parte: 0.5 }, { que: 'stop', preco: 97, parte: 0.25 }], stop: 92 });
  const q0 = p.qtd;
  certo('abre com dois alvos de 50 %, um stop de 25 % e um stop para o resto', C.fechos(p.id).length === 2 && C.stops(p.id).length === 1 && perto(C.stops(p.id)[0].qtd, q0 / 4) && p.stop === 92);
  certo('  não prendem margem nem contam como posições', C.emUso('hyperliquid') === p.margem && aberto() === 1);
  certo('nada acontece entre o stop e o alvo mais perto', C.avaliar('hyperliquid', 'SOL', 103.9).length === 0 && C.avaliar('hyperliquid', 'SOL', 97.1).length === 0);
  let f = C.avaliar('hyperliquid', 'SOL', 96.8);
  certo('o stop parcial fecha só a parte dele, ao preço do mercado e com comissão de ordem a mercado', f.length === 1 && f[0].que === 'stopParte' && perto(q(), q0 * 0.75) && f[0].p.eventos.at(-1).preco === 96.8 && perto(f[0].p.eventos.at(-1).comissao, 96.8 * q0 * 0.25 * 0.00045));
  certo('  e os dois alvos encolhem na mesma proporção: cada um continua a ser metade do que há', C.fechos(p.id).every((o) => perto(o.qtd, q0 * 0.375)), JSON.stringify(C.fechos(p.id).map((o) => o.qtd / q0)));
  f = C.avaliar('hyperliquid', 'SOL', 104.2);
  certo('o primeiro alvo fecha metade do que restava, ao preço dele', f.length === 1 && f[0].que === 'fecho' && perto(q(), q0 * 0.375) && f[0].p.eventos.at(-1).preco === 104, q() / q0);
  f = C.avaliar('hyperliquid', 'SOL', 109);
  certo('o segundo fecha o que resta, e já não fica nada à espera', f.length === 1 && aberto() === 0 && C.ordens().length === 0 && C.historico()[0].motivo === 'alvo parcial');
  p = abre({ partes: [{ que: 'stop', preco: 97, parte: 0.5 }], stop: 92 });
  f = C.avaliar('hyperliquid', 'SOL', 91);
  certo('um preço que salta para lá do stop fecha tudo de uma vez', f.length === 1 && f[0].que === 'stop' && aberto() === 0 && C.ordens().length === 0);
  // Regras
  certo('não deixa pôr alvos parciais que somem mais do que a posição', /somam 125 %/.test(erroDe(() => abre({ partes: [{ que: 'alvo', preco: 104, parte: 0.75 }, { que: 'alvo', preco: 108, parte: 0.5 }] })).replace(/\u202f/g, ' ')));
  certo('nem um stop parcial do lado errado, nem para lá da liquidação', /abaixo do preço/.test(erroDe(() => abre({ partes: [{ que: 'stop', preco: 101, parte: 0.5 }] }))) && /liquidação/.test(erroDe(() => abre({ partes: [{ que: 'stop', preco: 60, parte: 0.5 }] }))));
  // Mudar tudo de uma vez, na janela
  p = abre({ stop: 95, alvo: 110 });
  C.porSaidas(p.id, { stop: null, alvo: 110, partes: [{ que: 'stop', preco: 96, qtd: q0 / 2 }, { que: 'stop', preco: 93, qtd: q0 / 2 }, { que: 'alvo', preco: 105, qtd: q0 / 4 }] }, 100);
  const s1 = C.stops(p.id).find((o) => o.preco === 96), a1 = C.fechos(p.id)[0];
  certo('trocar o stop de tudo por dois de metade, e juntar um alvo parcial', C.posicoes()[0].stop === null && C.posicoes()[0].alvo === 110 && C.stops(p.id).length === 2 && C.fechos(p.id).length === 1);
  C.porSaidas(p.id, { stop: null, alvo: 110, partes: [{ id: s1.id, que: 'stop', preco: 97, qtd: q0 / 2 }, { id: a1.id, que: 'alvo', preco: 105, qtd: q0 / 4 }] }, 100);
  certo('  mudar um, manter outro e tirar o terceiro', C.stops(p.id).length === 1 && C.stops(p.id)[0].id === s1.id && C.stops(p.id)[0].preco === 97 && C.fechos(p.id)[0].upd === a1.upd);
  const antes = JSON.stringify(L.estado.sim);
  certo('  se um não servir, não muda nada', /acima do preço/.test(erroDe(() => C.porSaidas(p.id, { stop: 90, partes: [{ que: 'alvo', preco: 99, qtd: 1 }] }, 100))) && JSON.stringify(L.estado.sim) === antes);
  certo('arrastar um stop parcial no gráfico', C.mudarSaida(s1.id, 96.5, 100).preco === 96.5 && /abaixo do preço/.test(erroDe(() => C.mudarSaida(s1.id, 101, 100))));
  // Ordem limite com partes: só nascem quando ela executa, e dois dispositivos criam as mesmas
  deNovo();
  C.abrirLimite({ moeda: 'SOL', lado: 'short', corretora: 'kraken', preco: 102, valor: 510, alav: 5, stop: 110, partes: [{ que: 'alvo', preco: 96, parte: 0.5 }] });
  certo('ordem limite com um alvo parcial: enquanto espera, só há uma ordem', C.ordens().length === 1 && aberto() === 0);
  const base = structuredClone(L.estado); C.avaliar('kraken', 'SOL', 102.1); const la = structuredClone(L.estado);
  L.receberTudo(base); C.avaliar('kraken', 'SOL', 102.2); L.receber(la);
  certo('  executada em dois dispositivos, fica uma posição com um alvo parcial', aberto() === 1 && C.fechos().length === 1 && perto(C.fechos()[0].qtd, 2.5) && C.posicoes()[0].stop === 110, JSON.stringify(C.fechos()));
  // Com a app fechada
  p = abre({ partes: [{ que: 'stop', preco: 97, parte: 0.5 }], stop: 94, alvo: 110 });
  const t1 = Math.floor(Date.now() / 1000) + 120, e0 = p.qtd;
  f = C.recuperar('SOL', [{ t: t1, o: 99, h: 100, l: 93, c: 95 }]);
  certo('app fechada: a vela passou pelos dois stops, cada parte sai ao preço dela', f.map((x) => x.que).join() === 'stopParte,stop' && perto(C.historico()[0].saida, (97 + 94) / 2, 1e-9) && aberto() === 0);
  p = abre({ partes: [{ que: 'stop', preco: 97, parte: 0.5 }] });
  f = C.recuperar('SOL', [{ t: t1, o: 96, h: 98, l: 95, c: 97 }]);
  certo('app fechada: se a vela já abriu para lá do stop parcial, sai ao preço de abertura', f.length === 1 && f[0].p.eventos.at(-1).preco === 96 && perto(q(), e0 / 2, 1e-6));
  // Ao calhas: o que se fecha é sempre o que se abriu, e as contas batem certo
  let bem = true, k = 0;
  const r = () => Math.random();
  for (; k < 1500 && bem; k++) {
    const lado = k % 2 ? 'long' : 'short', d = lado === 'long' ? 1 : -1, partes = [];
    for (const que of ['stop', 'alvo']) for (let resta = 4, n = 1 + Math.floor(r() * 3); n-- && resta;) { const c = 1 + Math.floor(r() * resta); resta -= c; partes.push({ que, preco: 100 + (que === 'alvo' ? d : -d) * (1 + 11 * r()), parte: c / 4 }); }
    const x = abre({ lado, partes, stop: r() < 0.5 ? 100 - d * 13 : null, alvo: r() < 0.5 ? 100 + d * 13 : null });
    let px = 100;
    for (let i = 0; i < 40 && aberto(); i++) {
      px *= 1 + (r() - 0.5) * 0.05;
      if (r() < 0.7) { const diz = C.aDisparar('hyperliquid', 'SOL', px), fez = C.avaliar('hyperliquid', 'SOL', px).length > 0; if (diz !== fez) bem = false; } else C.recuperar('SOL', [{ t: t1 + i * 60, o: px, h: px * 1.03, l: px * 0.97, c: px }]);
    }
    const z = L.estado.sim.posicoes[x.id], saiu = z.eventos.filter((e) => e.pnl !== undefined), soma = saiu.reduce((s, e) => s + e.qtd, 0);
    const pnl = saiu.reduce((s, e) => s + d * (e.preco - z.entrada) * e.qtd, 0);
    if (!perto(soma + z.qtd, x.qtd, 1e-6) || !perto(z.realizado, pnl, 1e-6) || z.qtd < 0 || (z.estado === 'fechada' && C.ordens().length)) bem = false;
  }
  certo('1500 posições ao calhas: fecha-se sempre o que se abriu, e o PnL bate certo', bem, k);
}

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
certo('alavancagem acima do teto de algumas: fica na que lá chega', e.id === 'hyperliquid' && e.lista.find((x) => x.id === 'hyperliquid').alav === 15);
certo('  e diz que há uma mais barata com menos alavancagem', /Bitstamp seria .* mas só vai até 10x/.test(e.razao), e.razao);
// Já aconteceu: só uma corretora chegava à alavancagem pedida, e não havia lá dinheiro
e = R.escolher({ ...base, livre: (i) => (i === 'hyperliquid' ? 30 : 1000), ordem: { moeda: 'SOL', lado: 'long', valor: 2000, alav: 15, tipo: 'limite' } });
let vai = e.lista.find((x) => x.id === e.id);
certo('a única que lá chega não tem saldo: vai para a mais barata com saldo, no máximo dela', e.id === 'bitstamp' && vai.alav === 10 && vai.valor === 2000 && vai.menos, JSON.stringify([e.id, vai]));
certo('  e diz que margem reserva', /10x, o máximo dela: reserva 200,00.\$ de margem em vez de 133,33.\$/.test(e.razao), e.razao);
e = R.escolher({ ...base, livre: (i) => (i === 'hyperliquid' ? 30 : 1000), ordem: { moeda: 'SOL', lado: 'long', valor: 3000, margem: 200, alav: 15 } });
vai = e.lista.find((x) => x.id === e.id); certo('pela margem, é a posição que fica mais pequena', vai.valor === 2000 && vai.alav === 10 && /a posição fica em 2.000,00.\$/.test(e.razao), e.razao);
e = R.escolher({ ...base, livre: () => 150, ordem: { moeda: 'SOL', lado: 'long', valor: 2000, alav: 15 } });
certo('com menos alavancagem é precisa mais margem: sem ela, também não serve', e.id === 'hyperliquid' && e.lista.filter((x) => x.falta > 0).length === 2, JSON.stringify(e.lista.map((x) => [x.id, x.nao])));
e = R.escolher({ ...base, livre: () => 100, ordem: { moeda: 'SOL', lado: 'long', valor: 2000, alav: 15 } });
certo('sem saldo em lado nenhum, diz quanto falta em cada uma', !e.id && e.lista.every((x) => x.falta > 0 && x.precisa > 100));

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
  const o = Object.values(L.estado.sim.ordens).find((z) => z.estado === 'feita'); L.porRegisto('ordens', { ...o, estado: 'pendente' });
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
    L.receberTudo({ sim: { saldos: { kraken: 1e4 } } });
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
  L.porRegisto('posicoes', { ...L.estado.sim.posicoes[v.id], aberta: agora - 864e5, stop: 98, upd: agora - 36e5 });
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

console.log('Contas guardadas entre dois preços');
{
  // As contas feitas com os registos só se refazem quando se mexe neles: têm de dar sempre o mesmo do que fazê-las de novo
  const e = { v: 1, sim: { saldos: { kraken: 1000 }, posicoes: {}, ordens: {}, transf: {} } }, px = 100, livro = { compras: [[px, 1e6]], vendas: [[px, 1e6]] };
  L.receberTudo(e); certo('sem nada, não há nada', !C.posicoes().length && !C.ordens().length && C.saldo('kraken') === 1000);
  const p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 300, alav: 3, stop: 90 }, livro), s1 = C.saldo('kraken'); certo('abrir vê-se logo', C.posicoes().length === 1 && s1 < 1000);
  C.fecharLimite(p.id, { preco: 110, qtd: p.qtd / 2 }, px); certo('  e a ordem também', C.ordens().length === 1 && C.fechos(p.id).length === 1);
  C.fechar(p.id, 1, livro); certo('fechar tira a posição e a ordem, e muda o saldo', !C.posicoes().length && !C.ordens().length && C.historico().length === 1 && C.saldo('kraken') < s1);
  C.posicoes().push('lixo'); C.historico().length = 0; certo('quem recebe a lista pode mexer nela sem estragar a de dentro', !C.posicoes().length && C.historico().length === 1);
  const outro = JSON.parse(JSON.stringify(L.estado)); L.receberTudo(e); certo('trocar os dados todos também se vê', !C.historico().length && C.saldo('kraken') === 1000); L.receber(outro); certo('  e juntar os de outro dispositivo', C.historico().length === 1);
  L.recomecarSimulacao({ kraken: 500 }); certo('  e recomeçar', !C.historico().length && C.saldo('kraken') === 500);
  const { readdirSync, readFileSync } = await import('node:fs'), pasta = new URL('../js/', import.meta.url), diretos = readdirSync(pasta).filter((n) => n.endsWith('.js') && /sim\.(posicoes|ordens|transf)\[[^\]]*\]\s*=[^=]/.test(readFileSync(new URL(n, pasta), 'utf8')));
  certo('no código, só se mexe nos registos com porRegisto()', !diretos.length, diretos);
}

console.log('Um salto do preço por cima de um reforço e do stop');
{
  // O que conta é a ordem por que o preço os encontra. Um reforço antes do stop entra na posição e sai com ela; um depois do stop abre outra.
  const livroDe = (m) => ({ compras: [[m * 0.99999, 1e7]], vendas: [[m * 1.00001, 1e7]] }), V = (t, o, h, l, c) => ({ t, o, h, l, c });
  const caso = (lado, reforco, seuStop) => { const s = lado === 'long' ? 1 : -1, px = (d) => 100 + s * d; L.receberTudo(null); L.mudarSaldos({ kraken: 1000 }); C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 1000, alav: 3, stop: px(-3), alvo: px(20) }, livroDe(100)); C.abrirLimite({ moeda: 'SOL', lado, corretora: 'kraken', valor: 500, alav: 3, preco: px(reforco), stop: seuStop ? px(seuStop) : null }, livroDe(100)); return px; };
  const ver = () => ({ abertas: C.posicoes().map((p) => [+p.entrada.toFixed(3), +(p.qtd * p.entrada).toFixed(1), p.stop]), fechadas: C.historico().map((p) => [p.motivo, +p.realizado.toFixed(1), p.eventos.length]), ordens: C.ordens().length });
  for (const lado of ['long', 'short']) for (const [como, anda] of [['num preço só', (px) => C.avaliar('kraken', 'SOL', px(-6))], ['numa vela', (px) => { const t = Math.floor(Date.now() / 60000) * 60 + 120; C.recuperar('SOL', [V(t, 100, Math.max(100, px(-6)), Math.min(100, px(-6)), px(-6))], 'kraken'); }]]) {
    let px = caso(lado, -2, null); anda(px); let r = ver(); certo(`${lado}, ${como}: reforço antes do stop: entra e sai tudo no stop, não fica nada aberto sem stop`, !r.abertas.length && r.fechadas.length === 1 && r.fechadas[0][0] === 'stop' && r.fechadas[0][2] === 3 && r.fechadas[0][1] < 0 && !r.ordens, r);
    px = caso(lado, -5, null); anda(px); r = ver(); certo(`${lado}, ${como}: reforço depois do stop: a primeira perdeu o que tinha a perder, e abre-se outra no preço da ordem`, r.fechadas.length === 1 && r.fechadas[0][0] === 'stop' && r.fechadas[0][1] <= -29.9 && r.fechadas[0][2] === 2 && r.abertas.length === 1 && Math.abs(r.abertas[0][0] - px(-5)) < 1e-6 && Math.abs(r.abertas[0][1] - 500) < 0.1, r);
    px = caso(lado, -5, -5.5); anda(px); r = ver(); certo(`${lado}, ${como}: e se a nova já traz um stop que também foi tocado, sai logo`, !r.abertas.length && r.fechadas.length === 2 && r.fechadas.every((x) => x[0] === 'stop' && x[1] < 0), r);
  }
}

console.log('Uma ordem com stops e alvos parciais que entra com a app fechada');
{
  const V = (t, h, l) => ({ t, o: 100, h, l, c: 100 }), t0 = Math.floor(Date.now() / 60000) * 60 - 36000, agoraMesmo = Date.now; Date.now = () => (t0 - 60) * 1000;
  const por = () => { L.receberTudo(null); L.mudarSaldos({ kraken: 1000 }); C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 3, preco: 98, stop: 90, alvo: 120, partes: [{ que: 'alvo', preco: 104, parte: 0.5 }, { que: 'stop', preco: 95, parte: 0.5 }] }, livro(100)); Date.now = agoraMesmo; };
  por(); C.recuperar('SOL', [V(t0, 101, 99), V(t0 + 60, 100, 97.5), V(t0 + 120, 101, 98), V(t0 + 180, 105, 100), V(t0 + 240, 101, 99)], 'kraken');
  let p = C.posicoes()[0]; certo('o alvo parcial tocado horas depois de ela entrar conta', p?.eventos.map((e) => e.tipo).join() === 'abrir,parcial' && perto(p.eventos[1].preco, 104) && p.eventos[1].t === (t0 + 180) * 1000 && perto(p.qtd, 1000 / 98 / 2), p?.eventos);
  Date.now = () => (t0 - 60) * 1000; por(); C.recuperar('SOL', [V(t0 + 60, 100, 97.5), V(t0 + 120, 101, 94.5)], 'kraken'); p = C.posicoes()[0]; certo('e o stop parcial também', p?.eventos.length === 2 && perto(p.eventos[1].preco, 95) && p.eventos[1].motivo === 'stop parcial', p?.eventos);
  Date.now = () => (t0 - 60) * 1000; por(); C.recuperar('SOL', [V(t0 + 60, 105, 97.5)], 'kraken'); p = C.posicoes()[0]; certo('na vela em que se entrou, um alvo que pode ter sido antes não conta', p?.eventos.length === 1, p?.eventos);
}

console.log('Reforçar uma posição');
{
  const com = (alav, valor, stop, px, x) => { L.receberTudo(null); L.mudarSaldos({ kraken: 1e5 }); const l = (m) => ({ compras: [[m * 0.9999, 1e7]], vendas: [[m, 1e7]] }), p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor, alav, stop }, l(100)), fica = C.comReforco(p, { valor: x.valor, alav: x.alav }, px); return { fica, vai: () => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', stop: null, ...x }, l(px)), p }; };
  let r = com(10, 1000, null, 97, { valor: 100, alav: 2 }), q = r.vai(); certo('a liquidação que se diz antes é a que fica depois', perto(C.precoLiquidacao(r.fica), C.precoLiquidacao(q)) && perto(r.fica.entrada, q.entrada) && C.precoLiquidacao(q) > 85, [C.precoLiquidacao(r.fica), C.precoLiquidacao(q)]);
  certo('  sem posição nenhuma, é a da ordem', perto(C.precoLiquidacao(C.comReforco(undefined, { lado: 'long', corretora: 'kraken', moeda: 'SOL', valor: 500, alav: 10 }, 100)), 90 / 0.95));
  r = com(3, 1000, 75, 98, { valor: 20000, alav: 10 }); let diz = ''; try { r.vai(); } catch (e) { diz = e.message; } certo('um reforço que traz a liquidação para antes do stop que já lá está: não segue, e diz porquê', /antes do stop/.test(diz) && C.posicoes()[0].eventos.length === 1, diz);
  r = com(3, 1000, 75, 98, { valor: 20000, alav: 10, stop: 95 }); r.vai(); certo('  com um stop novo mais perto, segue, e passa a valer para a posição toda', C.posicoes()[0].stop === 95 && C.posicoes()[0].eventos.length === 2);
}

console.log('A mesma moeda aberta em dois dispositivos ao mesmo tempo');
{
  // Cada um abriu a sua sem saber da outra: ficam duas posições iguais, e as duas têm de ser vigiadas
  const duas = (ao = false, dt = 0) => { const g = Date.now, um = (stop, alvo) => { L.receberTudo(null); L.mudarSaldos({ kraken: 5000 }); C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 3, stop, alvo, partes: [{ que: 'stop', preco: stop + 1, parte: 0.5 }] }, l100); return structuredClone(L.estado); }; const a = um(95, 110), t = g() + dt; Date.now = () => t; const b = um(94, 112); Date.now = g; L.receberTudo(ao ? L.juntar(b, a) : L.juntar(a, b)); };
  const V = (o, h, l, c) => [{ t: Math.floor(Date.now() / 60000) * 60 + 120, o, h, l, c }];
  duas(); certo('ficam as duas', C.posicoes().length === 2); let f; for (const [ao, dt] of [[false, 0], [true, 0], [false, 5], [true, 5], [false, -5]]) { duas(ao, dt); f = C.avaliar('kraken', 'SOL', 93); certo('  o preço passa os dois stops: saem as duas', !C.posicoes().length && f.map((x) => x.que).join() === 'stop,stop', f.map((x) => x.que)); }
  for (const ao of [false, true]) { duas(ao); f = C.avaliar('kraken', 'SOL', 94.5); certo('  só passa um: sai essa, esteja em que ordem estiver', C.posicoes().length === 1 && C.posicoes()[0].stop === 94, f.map((x) => x.que)); duas(ao); C.recuperar('SOL', V(100, 100, 94.5, 95), 'kraken'); certo('  e pelas velas', C.posicoes().length === 1 && C.posicoes()[0].stop === 94); } duas(); C.avaliar('kraken', 'SOL', 113); certo('  e os dois alvos', !C.posicoes().length);
  duas(); f = C.recuperar('SOL', V(100, 100, 93, 93), 'kraken'); certo('  pelas velas também, com os stops parciais pelo caminho', !C.posicoes().length && f.map((x) => x.que).sort().join() === 'stop,stop,stopParte,stopParte', f.map((x) => x.que)); duas(); C.recuperar('SOL', V(100, 113, 100, 113), 'kraken'); certo('  e os alvos', !C.posicoes().length);
}
// Num salto do preço, carrega-se em Fechar antes de a app saber que ele já passou a liquidação: perde-se a margem, e não mais do que ela
{
  for (const [lado, px] of [['long', 60], ['short', 140]]) for (const parte of [1, 0.5]) {
    L.receberTudo(null); L.mudarSaldos({ kraken: 1000 }); const l100 = { vendas: [[100, 1e6]], compras: [[100, 1e6]] };
    C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 1000, alav: 5 }, l100); const p = C.posicoes()[0], antes = C.saldo('kraken');
    const q = C.fechar(p.id, parte, { vendas: [[px, 1e6]], compras: [[px, 1e6]] });
    certo(`${lado}: fechar ${parte === 1 ? 'tudo' : 'metade'} para lá da liquidação perde só a margem`, q.motivo === 'liquidada' && Math.abs(antes - C.saldo('kraken') - 200) < 1e-6, [q.motivo, antes - C.saldo('kraken')]);
  }
}

// Números que se mostram, ou com que a app decide, e que estas provas não viam: trocar um sinal em qualquer deles passava despercebido
{
  const T = 0.0005, plano = (m) => ({ compras: [[m, 1e9]], vendas: [[m, 1e9]] }), novo = (k = 1000) => { L.receberTudo(null); L.mudarSaldos({ kraken: k, hyperliquid: 1000 }); }, sol = (x) => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: null, alvo: null, ...x }, plano(100));
  const nao = (f) => { try { f(); return ''; } catch (e) { return e.message; } }, agora = Date.now;
  for (const lado of ['long', 'short']) {
    const s = lado === 'long' ? 1 : -1, t0 = agora(); novo(); Date.now = () => t0 - 10000; let p = sol({ lado }); Date.now = agora; const z = C.precoSemPerda(p);
    certo(`${lado}: o preço de sair a zero paga as duas comissões, e mais nada`, s * (z - 100) > 0 && Math.abs(C.resultadoDe(p, z, p.qtd)) < 0.01 && Math.abs(C.resultadoDe(p, 100 + s * 2 * T * 100, p.qtd)) < 0.01, [z, C.resultadoDe(p, z, p.qtd)]);
    certo(`${lado}: fechar 4 moedas a ${100 + 10 * s} dá o ganho menos as comissões de entrar e de sair`, perto(C.resultadoDe(p, 100 + 10 * s, 4), 40 - 4 * 100 * T - 4 * (100 + 10 * s) * T) && perto(C.resultadoDe(p, 100 + 10 * s, 4, true), 40 - 4 * 100 * T - 4 * (100 + 10 * s) * 0.0002), C.resultadoDe(p, 100 + 10 * s, 4));
    const antes = C.saldo('kraken') + 1000 * T; C.fechar(p.id, 0.5, plano(100 + 10 * s)); C.porFunding(p.id, [{ t: t0 - 5000, taxa: 0.0001 }], 100); [p] = C.posicoes(); const r = C.resultado(p, 100 + 10 * s), f = C.fechar(p.id, 1, plano(100 + 10 * s));
    certo(`${lado}: o ganho em aberto, depois de fechar metade, é o que a conta ganha se se fechar já`, perto(r.bruto, 50) && perto(r.liquido, C.saldo('kraken') - antes, 1e-9) && f.estado === 'fechada', [r, C.saldo('kraken') - antes]);
  }
  novo(); const t0 = Date.now(); Date.now = () => t0 - 40 * 864e5; C.fechar(sol().id, 1, plano(100)); Date.now = () => t0 - 31 * 864e5; let p = sol({ valor: 500 }); Date.now = () => t0 - 29 * 864e5; C.fechar(p.id, 1, plano(100)); Date.now = () => t0 - 1000; sol({ corretora: 'hyperliquid', valor: 200 }); sol({ valor: 300 }); Date.now = agora;
  certo('comissões dos últimos 30 dias: só as pagas nesses dias, nessa corretora', perto(C.comissoesDe('kraken'), (500 + 300) * T, 1e-9) && perto(C.comissoesDe('hyperliquid'), 200 * 0.00045, 1e-9) && perto(C.comissoesDe('kraken', 50), (2000 + 1000 + 300) * T, 1e-9), C.comissoesDe('kraken'));
  novo(200.4); certo('a margem e a comissão têm de caber as duas no que há livre', /Só tens/.test(nao(() => sol())) && C.posicoes().length === 0); novo(200.6); certo('  e quando cabem à justa, segue', !nao(() => sol()) && C.posicoes().length === 1, nao(() => sol()));
  novo(); p = sol({ stop: 90, alvo: 120 }); C.ajustar(p.id, { stop: 95 }, 100); certo('mudar só o stop deixa o alvo, e mudar só o alvo deixa o stop', C.posicoes()[0].stop === 95 && C.posicoes()[0].alvo === 120 && (C.ajustar(p.id, { alvo: 130 }, 100), C.posicoes()[0].stop === 95 && C.posicoes()[0].alvo === 130)); C.porSaidas(p.id, { stop: 95, alvo: 125, partes: [] }, 100); certo('  na janela também', C.posicoes()[0].alvo === 125 && C.posicoes()[0].stop === 95);
  novo(); p = sol(); C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 10 }, plano(50)); certo('um reforço: a margem dele é o valor a dividir pela alavancagem dele, e fica no acontecimento', perto(C.posicoes()[0].margem, 250) && perto(C.posicoes()[0].eventos.at(-1).margem, 50) && perto(C.posicoes()[0].alav, 1500 / 250), C.posicoes()[0]);
  certo('só se confirma com os outros dispositivos quando algum preço desta moeda, nesta corretora, está para disparar', (C.ajustar(p.id, { stop: 70 }, 80), !C.aDisparar('kraken', 'SOL', 80) && C.aDisparar('kraken', 'SOL', 69) && !C.aDisparar('hyperliquid', 'SOL', 69) && !C.aDisparar('kraken', 'BTC', 69)));

  // O funding que dois dispositivos contaram, cada um com os seus
  const { juntarPosicao, fundingDe } = await import('../js/registos.js'); novo(); const base = { ...structuredClone(sol()), upd: 10 }, com = (funding, x = {}) => ({ ...structuredClone(base), funding, ...x }), junta = (a, b) => { const x = juntarPosicao(a, b), y = juntarPosicao(b, a); return JSON.stringify(x.funding) === JSON.stringify(y.funding) ? x : { funding: 'não dá o mesmo pelas duas ordens' }; };
  let j = junta(com([[1, -1, 0], [3, -2, 1]]), com([[2, -4, 0], [3, -8, 0]])); certo('juntam-se os pagamentos dos dois, por ordem, e de cada hora fica o certo e não o estimado', JSON.stringify(j.funding) === '[[1,-1,0],[2,-4,0],[3,-8,0]]' && fundingDe(j) === -13, j.funding);
  j = junta(com([[1, -1, 0]]), com([[1, -1.5, 0]])); certo('  se os dois a têm por certa e não dizem o mesmo, conta-se o que custa mais, e uma vez só', JSON.stringify(j.funding) === '[[1,-1.5,0]]', j.funding); j = junta(com(undefined), com([[1, -1, 0]])); certo('  e se um é de uma versão da app que não o contava, vale o do outro', fundingDe(j) === -1, j.funding);
  const fim_ = { estado: 'fechada', fechada: 50, saida: 100, motivo: 'manual', qtd: 0, margem: 0, upd: 20 }, soma = com([[3, -9, 0]], { ...fim_, fundingFeito: true }); j = junta(soma, com([[1, -1, 0], [2, -2, 0]], fim_)); certo('  e quem já fez as contas até ao fim vale por cima de quem ainda vai a meio', fundingDe(j) === -9 && j.fundingFeito === true, j.funding);
}

// A corretora escolhida, e fechar quando ela não responde
{
  const livros = { kraken: livro(100), bitstamp: livro(100, 0.02), hyperliquid: livro(100.01) }, ordem = (x) => ({ moeda: 'SOL', lado: 'long', valor: 500, tipo: 'mercado', alav: 5, ...x }), esc = (x = {}) => R.escolher({ livros, ordem: ordem(x.ordem), livre: () => 1000, ativas: ['kraken', 'bitstamp', 'hyperliquid'], folga: 0, ...x }), ja = (c, x = {}) => [{ moeda: 'SOL', lado: 'long', corretora: c, ...x }];
  certo('um long entra pelo preço de quem vende, e um short pelo de quem compra', perto(R.custoOrdem('kraken', { compras: [[99, 1e6]], vendas: [[101, 1e6]] }, { lado: 'short', valor: 1000 }).preco, 99) && perto(R.custoOrdem('kraken', { compras: [[99, 1e6]], vendas: [[101, 1e6]] }, { lado: 'long', valor: 1000 }).preco, 101));
  const nova = esc().id, outra = nova === 'kraken' ? 'bitstamp' : 'kraken'; certo('um reforço vai para onde a posição está, mesmo que outra seja mais barata', esc({ posicoes: ja(outra) }).id === outra, [nova, esc({ posicoes: ja(outra) }).id]); certo('  mas só se for da mesma moeda, do mesmo lado, e numa das que estão em uso', esc({ posicoes: ja(outra, { lado: 'short' }) }).id === nova && esc({ posicoes: ja(outra, { moeda: 'BTC' }) }).id === nova && esc({ posicoes: ja('okx') }).id === nova);
  const longe = esc({ livros: { ...livros, [nova]: livro(103) } }); certo('uma corretora com o preço a 3 % do das outras não serve', longe.id !== nova && /preço/.test(longe.lista.find((x) => x.id === nova).nao), longe.lista); certo('  nem uma em que não há margem que chegue', esc({ livre: (id) => (id === nova ? 99 : 1000) }).id !== nova && esc({ livre: (id) => (id === nova ? 101 : 1000) }).id === nova);
}
fim();
