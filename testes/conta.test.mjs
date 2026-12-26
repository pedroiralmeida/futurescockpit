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
