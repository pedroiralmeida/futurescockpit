// O que pode estragar o ganho ou a perda de uma posição: preços sem sentido, a app fechada, registos estragados e dois dispositivos a mexer
// ao mesmo tempo. A segunda metade faz milhares de operações ao acaso e confere que o dinheiro bate certo no fim.
import { certo, perto, fim, ouvem } from './base.mjs';
const { usarMercados } = await import('../js/corretoras.js');
const M = { corretoras: { kraken: { SOL: { s: 'PF_SOLUSD', lev: 10, mm: 0.05 }, BTC: { s: 'PF_XBTUSD', lev: 10, mm: 0.05 } }, hyperliquid: { SOL: { s: 'SOL', lev: 20, mm: 0.025 }, BTC: { s: 'BTC', lev: 40, mm: 0.0125 } } } };
usarMercados(M);
const L = await import('../js/loja.js'), C = await import('../js/conta.js'), R = await import('../js/registos.js');
const livro = (m, passo = 0.01, q = 1000) => ({ compras: Array.from({ length: 50 }, (_, i) => [m - passo * (i + 1), q]), vendas: Array.from({ length: 50 }, (_, i) => [m + passo * (i + 1), q]) });
const limpar = () => { L.receberTudo(null); L.mudarSaldos({ kraken: 1000, bitstamp: 1000, hyperliquid: 1000 }); };
const abrir = (x = {}) => { limpar(); return C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 95, alvo: 110, ...x }, livro(100)); };
const tenta = (f) => { try { return f(); } catch (e) { return 'ERRO ' + e.message; } }, copia = () => structuredClone(L.estado);

console.log('Preços sem sentido');
for (const px of [0, NaN, -5, Infinity, null, undefined, '', '94']) { abrir(); const r = tenta(() => C.avaliar('kraken', 'SOL', px)); certo(`preço ${JSON.stringify(px) ?? px}: a posição fica como está`, C.posicoes().length === 1 && r.length === 0 && !C.aDisparar('kraken', 'SOL', px), r); }

console.log('Saltos do preço');
let p = abrir({ alav: 10, stop: 97, alvo: null }), liq = C.precoLiquidacao(p), f = C.avaliar('kraken', 'SOL', liq - 1);
certo('salta por cima do stop e da liquidação: sai pelo stop, e nunca pior do que a liquidação', f.length === 1 && f[0].que === 'stop' && f[0].p.saida === liq && C.saldo('kraken') > 1000 - p.margem - p.comissoes - 1, [f[0]?.que, f[0]?.p.saida, C.saldo('kraken')]);
p = abrir({ lado: 'short', alav: 10, stop: 103, alvo: null }); liq = C.precoLiquidacao(p); f = C.avaliar('kraken', 'SOL', liq + 5); certo('  num short também', f[0]?.que === 'stop' && f[0].p.saida === liq, f[0]?.que);
p = abrir({ alav: 10, stop: null, alvo: null }); f = C.avaliar('kraken', 'SOL', 80); certo('  sem stop, é mesmo liquidada', f[0]?.que === 'liquidada' && perto(C.saldo('kraken'), 1000 - p.margem - p.comissoes));
abrir(); f = C.avaliar('kraken', 'SOL', 94.9, Date.now(), livro(94.8, 0.05, 2)); certo('com o livro de ordens, o stop sai ao preço que lá havia', f[0].p.saida < 94.8 && f[0].p.saida > 94.3, f[0].p.saida);
abrir(); f = C.avaliar('kraken', 'SOL', 94.9, Date.now(), livro(50)); certo('  um livro de outro preço não conta', f[0].p.saida === 94.9, f[0].p.saida);
abrir(); f = C.avaliar('kraken', 'SOL', 94.9, Date.now(), livro(94.8, 0.05, 0.001)); certo('  nem um que não chega para a posição', f[0].p.saida === 94.9, f[0].p.saida);

console.log('Enganos ao abrir');
const L1 = { moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 90, alvo: null };
limpar(); let er = tenta(() => C.abrirMercado({ ...L1, visto: 97 }, livro(100))); certo('o preço que se estava a ver já não é o de agora: não abre, e diz os dois', /97,000|97,00/.test(er) && /100,00/.test(er) && !C.posicoes().length, er); er = tenta(() => C.abrirMercado({ ...L1, visto: 99.5 }, livro(100))); certo('  meio por cento de diferença é o normal', er.entrada > 100);
limpar(); er = tenta(() => C.abrirLimite({ ...L1, preco: 1000 }, livro(100))); certo('ordem limite com um zero a mais: não segue', /abria já/.test(er) && !C.ordens().length && !C.posicoes().length, er); er = tenta(() => C.abrirLimite({ ...L1, lado: 'short', preco: 10, stop: null }, livro(100))); certo('  um short com um zero a menos também não', /abria já/.test(er) && /Sobe/.test(er), er);
limpar(); er = C.abrirLimite({ ...L1, preco: 100.4 }, livro(100)); certo('um pouco para lá do preço: executa logo, ao preço do livro e com a comissão de mercado', er.eventos?.length === 1 && er.entrada < 100.2 && perto(er.comissoes, er.entrada * er.qtd * 0.0005, 0.3), [er.entrada, er.comissoes]);
limpar(); er = C.abrirLimite({ ...L1, preco: 99 }, livro(100)); certo('do lado de cá: fica à espera', er.estado === 'pendente' && !C.posicoes().length); limpar(); er = C.abrirLimite({ ...L1, preco: 100.4 }, null); certo('sem livro de ordens: fica à espera, e executa quando houver preço', er.estado === 'pendente');

console.log('A hora do dispositivo');
const { acertar } = await import('../js/relogio.js'), { relogio, agora: hora } = await import('../js/hora.js'), H = 3600000;
const diz = (d) => async () => Date.now() + d, cai = async () => { throw new Error('sem rede'); };
let ds = []; for (const fs of [[diz(800)], [diz(H), diz(H + 300)], [diz(H)], [diz(H), cai, diz(H)], [diz(H), diz(100)], [cai, cai, cai], [diz(-2 * H), diz(-2 * H)], [diz(NaN), async () => null, diz(0)]]) { const antes = relogio.desvio; ds.push(Math.round(await acertar(fs) / 1000)); if (fs.length === 1 && antes === 0) relogio.desvio = 0; }
certo('só se corrige o relógio se duas bolsas disserem o mesmo, e volta-se atrás quando ele fica certo', ds.join() === '0,3600,3600,3600,0,0,-7200,0', ds.join());
relogio.desvio = H; limpar(); er = C.abrirMercado(L1, livro(100)); certo('as horas que se guardam são as certas', Math.abs(er.aberta - Date.now() - H) < 1000 && Math.abs(er.upd - hora()) < 1000); relogio.desvio = 0; L.local.desvio = 0;

console.log('App fechada');
const vela = (o, h, l, c, t = Math.floor(Date.now() / 1000) + 60) => ({ t, o, h, l, c });
limpar(); C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, preco: 98, stop: 95, alvo: 104 }); f = C.recuperar('SOL', [vela(103, 105, 97, 99)]);
certo('entra e o topo da mesma vela passa do alvo: pode ter sido antes de entrar, não conta como ganho', f.map((x) => x.que).join() === 'limite' && C.posicoes().length === 1, f.map((x) => x.que).join());
f = C.recuperar('SOL', [vela(103, 105, 97, 99), vela(100, 104.5, 99, 103, Math.floor(Date.now() / 1000) + 120)]); certo('  na vela seguinte já conta', f.map((x) => x.que).join() === 'alvo', f.map((x) => x.que).join());
limpar(); C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, preco: 98, stop: 95, alvo: 104 }); f = C.recuperar('SOL', [vela(103, 105, 94, 99)]); certo('  entra e bate no stop na mesma vela: conta a perda', f.map((x) => x.que).join() === 'limite,stop', f.map((x) => x.que).join());
abrir({ alav: 10, stop: 97 }); f = C.recuperar('SOL', [vela(80, 82, 79, 81)]); certo('a vela abre para lá do stop e da liquidação: não se perde mais do que a margem', f[0].que === 'stop' && f[0].p.saida === C.precoLiquidacao(f[0].p), f[0].p.saida);
abrir(); f = tenta(() => C.recuperar('SOL', [vela(0, 0, 0, 0), vela(NaN, 100, NaN, 1), vela(null, null, null, null)])); certo('velas a zeros ou sem números não contam', f.length === 0 && C.posicoes().length === 1, JSON.stringify(f).slice(0, 90));
abrir(); f = C.recuperar('SOL', [vela(94, 94, 93, 94)], 'hyperliquid'); certo('as velas de uma corretora não mexem nas posições de outra', f.length === 0); f = C.recuperar('SOL', [vela(94, 94, 93, 94)], 'kraken'); certo('  e mexem nas dela', f[0]?.que === 'stop');
abrir({ corretora: 'hyperliquid', alav: 20, stop: null, alvo: null }); usarMercados({ corretoras: { kraken: M.corretoras.kraken, hyperliquid: { BTC: M.corretoras.hyperliquid.BTC } } });
certo('a corretora deixa de ter a moeda: a posição não é liquidada por isso', C.recuperar('SOL', [vela(100, 100.2, 99.9, 100)]).length === 0 && C.posicoes().length === 1);
const semMm = copia(); for (const x of Object.values(semMm.sim.posicoes)) delete x.mm; L.receberTudo(semMm); certo('  nem uma aberta por uma versão antiga da app', C.recuperar('SOL', [vela(100, 100.2, 99.9, 100)]).length === 0 && C.posicoes().length === 1); usarMercados(M);

console.log('Registos estragados');
abrir(); const boa = structuredClone(C.posicoes()[0]);
for (const [n, x] of [['nulo', null], ['texto', 'abc'], ['sem campos', { id: 'x', estado: 'aberta' }], ['sem quantidade', { ...boa, id: 'x', qtd: null }], ['sem acontecimentos', { ...boa, id: 'x', eventos: null }], ['de uma corretora que esta versão não conhece', { ...boa, id: 'x', corretora: 'nova' }]]) {
  L.receberTudo({ v: 1, sim: { saldos: { kraken: 1000 }, posicoes: { [boa.id]: boa, x }, ordens: { a: null, b: { id: 'b', estado: 'pendente' } } } });
  const r = tenta(() => { const s = C.saldo('kraken'); for (const q of [...C.posicoes(), ...C.ordens(), ...C.historico()]) { C.precoLiquidacao(q); if (q.eventos) C.resultado(q, 100); } C.avaliar('kraken', 'SOL', 94); return [s, C.posicoes().some((q) => q.id === boa.id)]; });
  certo(`um registo ${n}: o saldo dá um número e a posição boa continua a ser vigiada`, Array.isArray(r) && Number.isFinite(r[0]) && r[1] === false, JSON.stringify(r));
}
for (const e of [null, 7, [], 'x', { sim: 5 }, { sim: { posicoes: [], ordens: 3, saldos: null }, prefs: 'a', desenhos: 9 }, { prefs: { ativas: 3, fib: null } }]) certo(`estado ${JSON.stringify(e)}: a app fica com um que serve`, (() => { L.receberTudo(e); return C.posicoes().length === 0 && Number.isFinite(C.saldo('kraken')) && Array.isArray(L.estado.prefs.ativas) && !!L.estado.prefs.fib.niveis; })());
// Guardar quando o browser não deixa
abrir(); const por = localStorage.setItem; localStorage.setItem = () => { throw new Error('cheio'); }; C.fechar(C.posicoes()[0].id, 1, livro(104)); certo('sem espaço para guardar: a posição fecha na mesma e fica um aviso', C.posicoes().length === 0 && /guardar/.test(L.semGuardar.aviso));
localStorage.setItem = por; L.gravar(); certo('  e o aviso sai quando voltar a dar', L.semGuardar.aviso === '' && Object.values(JSON.parse(localStorage.getItem('futurescockpit.estado.v1')).sim.posicoes)[0].estado === 'fechada');
// Dois separadores do mesmo browser: o que esteve parado não pode apagar o que o outro escreveu
abrir(); const parado = copia(), outro = copia(); outro.sim.posicoes.nova = { ...structuredClone(boa), id: 'nova', moeda: 'BTC' }; L.receberTudo(parado); localStorage.setItem('futurescockpit.estado.v1', JSON.stringify(outro)); L.gravar('visto');
certo('um separador parado grava: a posição que o outro abriu não se perde', !!JSON.parse(localStorage.getItem('futurescockpit.estado.v1')).sim.posicoes.nova && C.posicoes().length === 2);
// Os dois gravam no mesmo instante, sem verem o que o outro escreveu: o segundo passa por cima, e o primeiro, quando recebe o aviso, volta a pôr o que falta
{
  const K = 'futurescockpit.estado.v1', la = () => JSON.parse(localStorage.getItem(K)); abrir(); L.gravar(); const p1 = C.posicoes()[0].id, comum = copia(), dele = structuredClone(comum); dele.sim.posicoes.dele = { ...structuredClone(boa), id: 'dele', moeda: 'BTC' };
  C.ajustar(p1, { stop: 97 }, 100); let vezes = 0; const por2 = localStorage.setItem; localStorage.setItem = function (k, v) { if (k === K) vezes++; por2.call(this, k, v); };
  const texto = JSON.stringify(dele); por2.call(localStorage, K, texto); ouvem.storage({ key: K, newValue: texto }); certo('dois separadores a gravar ao mesmo tempo: na memória ficam as duas coisas', C.posicoes().length === 2 && L.estado.sim.posicoes[p1].stop === 97);
  await new Promise((ok) => setTimeout(ok, 300)); certo('  e no que está guardado também', la().sim.posicoes.dele && la().sim.posicoes[p1].stop === 97 && vezes === 1, [vezes, la().sim.posicoes[p1].stop]);
  const igual = JSON.stringify(la()); ouvem.storage({ key: K, newValue: igual.replace('{"v":1', '{"v":1,"x":1') }); await new Promise((ok) => setTimeout(ok, 300)); certo('  o que já lá está não se grava outra vez', vezes === 1, vezes); localStorage.setItem = por2;
}

// A ligação ao GitHub e a do servidor são do browser: o que se liga numa janela não pode ser apagado pela que já estava aberta
{
  const K = 'futurescockpit.local.v1', la = () => JSON.parse(localStorage.getItem(K)), espera = (ms) => new Promise((ok) => setTimeout(ok, ms)); let avisos = []; L.mudouLigacao.ouvir((q) => avisos.push(q));
  L.gravarLocal(); await espera(200); const dela = la(); dela.sync = { ...dela.sync, repo: 'a/b', token: 't', desde: Date.now() }; localStorage.setItem(K, JSON.stringify(dela)); // a outra ligou-se, e a esta não chegou o aviso
  L.local.tf = '4h'; L.gravarLocal(); await espera(200); certo('liga-se a conta noutra janela: esta grava, e a ligação não se perde', la().sync.repo === 'a/b' && la().tf === '4h' && L.local.sync.token === 't' && avisos.join() === 'sync', [la().sync, avisos]);
  const s = la(); s.servidor = { url: 'https://x', chave: 'c', desde: Date.now() }; ouvem.storage({ key: K, newValue: JSON.stringify(s) }); certo('  a do servidor também, assim que chega o aviso', L.local.servidor.url === 'https://x' && avisos.join() === 'sync,servidor', avisos);
  L.porLigacao('sync', { ...L.local.sync, repo: '', token: '', desligada: true }); ouvem.storage({ key: K, newValue: JSON.stringify(s) }); certo('  desligada aqui: a antiga, que ainda vinha da outra, não a traz de volta', !L.local.sync.repo && la().sync.desligada && la().sync.repo === '' && avisos.length === 2, la().sync);
  for (const mau of ['', 'x{', 'null', '{"sync":5,"servidor":null}']) ouvem.storage({ key: K, newValue: mau }); certo('  e o que vier estragado não conta', L.local.sync.desligada && L.local.servidor.url === 'https://x'); L.porLigacao('servidor', { url: '', chave: '' });
}

limpar(); for (const [i, tipo] of [['a', undefined], ['b', 'limite']]) L.porRegisto('ordens', { id: i, moeda: 'SOL', lado: 'long', corretora: 'kraken', preco: 90, valor: 100, alav: 3, estado: 'pendente', criada: 1, upd: 1, ...(tipo ? { tipo } : {}) }); certo('as ordens guardadas por versões antigas continuam a valer', C.ordens().length === 2, C.ordens().map((o) => o.id));

console.log('Dois dispositivos');
const em = (e, faz, t) => { const g = Date.now; Date.now = () => t; try { L.receberTudo(structuredClone(e)); faz(); return copia(); } finally { Date.now = g; } }, T0 = Date.now();
abrir(); const b0 = copia(), id = C.posicoes()[0].id, de = (e) => e.sim.posicoes[id], junta = (a, b) => { const x = L.juntar(a, b), y = L.juntar(b, a); certo('  (pela outra ordem dá o mesmo)', JSON.stringify(x.sim.posicoes) === JSON.stringify(y.sim.posicoes)); return x; };
let A = em(b0, () => C.fechar(id, 1, livro(104)), T0 + 1000), B = em(b0, () => C.ajustar(id, { stop: 96 }, 104), T0 + 5000); certo('fechada num, stop mudado a seguir no outro: fica fechada', de(junta(A, B)).estado === 'fechada');
A = em(b0, () => C.fechar(id, 0.5, livro(104)), T0 + 1000); let j = junta(A, B); certo('metade fechada num, stop mudado a seguir no outro: ficam as duas coisas', de(j).realizado > 0 && de(j).stop === 96 && perto(de(j).qtd, de(b0).qtd / 2));
B = em(b0, () => C.fechar(id, 0.25, livro(106)), T0 + 5000); j = junta(A, B); certo('metade fechada num e um quarto no outro: contam as duas', perto(de(j).qtd, de(b0).qtd / 4) && perto(de(j).realizado, de(A).realizado + de(B).realizado) && perto(de(j).margem, de(b0).margem / 4), de(j).qtd);
B = em(b0, () => C.avaliar('kraken', 'SOL', 94), T0 + 5000); A = em(b0, () => C.avaliar('kraken', 'SOL', 94.5), T0 + 4000); j = junta(A, B); certo('os dois executam o mesmo stop: conta uma vez, a primeira', de(j).eventos.length === 2 && de(j).saida === 94.5, de(j).saida);
A = em(b0, () => C.recuperar('SOL', [vela(95, 95.5, 94, 95)]), T0 + 9000); B = em(b0, () => C.fechar(id, 1, livro(104)), T0 + 200000); j = junta(A, B); certo('um deles fez as contas pelas velas e o outro estava a ver: vale o que estava a ver', de(j).motivo === 'fechada por ti' && de(j).realizado > 0, de(j).motivo);
{ const L0 = structuredClone(b0); L0.sim.posicoes[id].stop = null; A = em(L0, () => C.avaliar('kraken', 'SOL', 50), T0 + 9000); B = em(L0, () => C.fechar(id, 0.5, livro(104)), T0 + 1000); j = junta(A, B); const p = de(j), m0 = de(b0).margem;
  certo('liquidada num, e metade já fechada no outro: perde-se só a margem da metade que restava', p.motivo === 'liquidada' && p.eventos.length === 3 && perto(p.realizado - p.comissoes, de(B).realizado - de(B).comissoes - m0 / 2, 1e-6) && p.upd > Math.max(de(A).upd, de(B).upd), [p.realizado - p.comissoes, de(B).realizado - de(B).comissoes - m0 / 2]); }
A = em(b0, () => L.recomecarSimulacao({ kraken: 500 }), T0 + 1000); B = em(b0, () => C.ajustar(id, { stop: 96 }, 104), T0 + 5000); certo('simulação recomeçada num: a posição não volta por o outro lhe ter mexido', junta(A, B).sim.posicoes[id].anulada === true);
limpar(); const o = C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, preco: 98 }), o0 = copia(); A = em(o0, () => C.cancelar(o.id), T0 + 1000); B = structuredClone(o0); B.sim.ordens[o.id].preco = 97; B.sim.ordens[o.id].upd = T0 + 5000; certo('ordem cancelada num e mexida no outro: fica cancelada', L.juntar(A, B).sim.ordens[o.id].estado === 'cancelada' && L.juntar(B, A).sim.ordens[o.id].estado === 'cancelada');
A = em(o0, () => C.avaliar('kraken', 'SOL', 97.9), T0 + 1000); B = em(o0, () => C.avaliar('kraken', 'SOL', 97.5), T0 + 1500); j = L.juntar(A, B); certo('os dois executam a mesma ordem limite: uma posição só', Object.values(j.sim.posicoes).length === 1 && Object.values(j.sim.posicoes)[0].eventos.length === 1);
// Num fecha-se a posição, e no outro, que ainda não sabe, a mesma ordem limite reforça-a em vez de abrir uma nova
abrir(); const antiga = C.posicoes()[0].id, r1 = C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 600, alav: 3, preco: 99, partes: [{ que: 'alvo', preco: 108, parte: 0.5 }] }), nova = `p${r1.id}`, c0 = copia();
A = em(c0, () => { C.fechar(antiga, 1, livro(104)); C.avaliar('kraken', 'SOL', 98.9, T0 + 2000); }, T0 + 1000); B = em(c0, () => C.avaliar('kraken', 'SOL', 98.95, T0 + 1500), T0 + 1500);
certo('  (num abre-se outra posição, no outro reforça-se a antiga)', A.sim.posicoes[nova] && !B.sim.posicoes[nova] && B.sim.posicoes[antiga].eventos.length === 2); j = junta(A, B);
certo('a mesma ordem numa posição em cada dispositivo: conta uma vez só', j.sim.posicoes[antiga].estado === 'fechada' && j.sim.posicoes[antiga].eventos.length === 2 && perto(j.sim.posicoes[antiga].realizado, A.sim.posicoes[antiga].realizado) && perto(j.sim.posicoes[nova].qtd, 600 / 99), j.sim.posicoes[antiga]);
certo('  o alvo parcial dela fica na posição certa', j.sim.ordens[`${r1.id}-0`].pid === nova && L.juntar(B, A).sim.ordens[`${r1.id}-0`].pid === nova);
const outraVez = (x, y) => JSON.stringify(L.juntar(x, y).sim) === JSON.stringify(x.sim); certo('  e juntar outra vez não muda nada', outraVez(j, j) && outraVez(j, L.juntar(B, A))); let vai = j; for (let i = 0; i < 6; i++) vai = L.juntar(vai, i % 2 ? A : B); certo('  nem com um dispositivo atrasado a mandar o antigo', vai.sim.posicoes[antiga].estado === 'fechada' && vai.sim.posicoes[antiga].eventos.length === 2 && (vai.sim.posicoes[antiga].upd || 0) <= (j.sim.posicoes[antiga].upd || 0) + 1, [vai.sim.posicoes[antiga].upd, j.sim.posicoes[antiga].upd]);

console.log('O funding e as saídas, ao juntar');
{ const H = 36e5, t0 = Math.floor(T0 / H) * H, ev = (t, tipo, qtd, preco, x = {}) => ({ t, k: `${tipo}-${t}`, tipo, qtd, preco, comissao: 0, ...(tipo === 'abrir' || tipo === 'reforço' ? { margem: (qtd * preco) / 5 } : { pnl: qtd * (preco - 100), motivo: 'stop' }), ...x });
  const P = (eventos, x = {}) => R.refazer({ id: 'x', moeda: 'SOL', lado: 'long', corretora: 'kraken', alav: 5, aberta: t0, stop: 90, alvo: null, upd: t0 + eventos.length, ...x }, eventos), abre = ev(t0, 'abrir', 10, 100), dois = (a, b) => { const x = R.juntarPosicao(a, b), y = R.juntarPosicao(b, a); certo('  (pela outra ordem dá o mesmo)', JSON.stringify(x) === JSON.stringify(y)); return x; };
  const julgava = P([abre], { funding: [[t0 + H, -1, 0], [t0 + 2 * H, -1, 0], [t0 + 3 * H, -2, 1]] }), sabia = P([abre, ev(t0 + 1.5 * H, 'parcial', 4, 95, { estimado: true })], { funding: [[t0 + H, -1, 0]] }), x = dois(julgava, sabia);
  certo('uma parte que saiu, e que só o outro sabia: o funding de depois conta com o que sobrou', perto(x.qtd, 6) && x.funding.map((f) => f[1].toFixed(6)).join() === '-1.000000,-0.600000,-1.200000', x.funding); certo('  e juntar outra vez não o encolhe de novo', JSON.stringify(R.juntarPosicao(x, julgava).funding) === JSON.stringify(x.funding), R.juntarPosicao(x, julgava).funding);
  const final = P([abre, ev(t0 + 2.5 * H, 'fecho', 10, 95)], { funding: [[t0 + 2 * H, -2, 0]], fundingFeito: true }); certo('  o que já está fechado e feito não se mexe', dois(final, julgava).funding.map((f) => f[1]).join() === '-2', R.juntarPosicao(final, julgava).funding);
  // Da mesma saída, vale quem a viu em direto. Com uma entrada pelo meio, são duas saídas
  const viu = ev(t0 + 2 * H, 'fecho', 10, 94.9, { todo: true }), contas = ev(t0 + H, 'fecho', 10, 95, { todo: true, estimado: true }), mais = ev(t0 + 1.5 * H, 'reforço', 3, 96);
  let j = dois(P([abre, viu]), P([abre, contas])); certo('a mesma saída vista em direto num, e feita pelas velas no outro: conta uma, a que se viu', j.estado === 'fechada' && j.eventos.length === 2 && j.saida === 94.9, j.eventos); j = dois(P([abre, mais, { ...viu, qtd: 13 }]), P([abre, contas]));
  certo('  se entre as duas se comprou mais, a primeira levou o que havia e a segunda o que se comprou depois', j.estado === 'fechada' && j.eventos.map((e) => e.qtd).join() === '10,10,3,3', j.eventos.map((e) => [e.tipo, e.qtd])); }

// ---------- Ao acaso ----------
let semente = Number(process.env.SEMENTE) || 7; const acaso = () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente / 2147483648; }, um = (v) => v[Math.floor(acaso() * v.length)];
// O que tem de ser verdade em qualquer altura. Devolve o que estiver errado, ou ''.
function conferir(e) {
  let soma = 0;
  for (const q of Object.values(e.sim.posicoes)) {
    if (q.anulada) continue;
    if (!R.posicaoBoa(q)) return `registo estragado ${JSON.stringify(q).slice(0, 200)}`;
    const de = q.eventos.filter((x) => x.pnl !== undefined), entrou = q.eventos.filter((x) => x.pnl === undefined).reduce((s, x) => s + x.qtd, 0), saiu = de.reduce((s, x) => s + x.qtd, 0);
    if (!perto(entrou - saiu, q.qtd, 1e-6)) return `quantidade ${entrou} − ${saiu} ≠ ${q.qtd}`;
    if (!perto(de.reduce((s, x) => s + x.pnl, 0), q.realizado, 1e-6)) return 'realizado';
    if (!perto(q.eventos.reduce((s, x) => s + x.comissao + (x.resto || 0), 0), q.comissoes, 1e-6)) return `comissões ${q.comissoes} ${q.motivo}`;
    if ((q.qtd === 0) !== (q.estado === 'fechada')) return 'estado';
    if (q.estado === 'aberta' && !(q.margem > 0)) return 'margem';
    // As contas outra vez, do princípio: a entrada média, a margem, o ganho e a comissão de cada saída, e o que fica com a corretora numa liquidação
    let n = 0, en = 0, m = 0;
    for (const x of q.eventos) {
      const taxa = x.comissao / (x.preco * x.qtd); if (!(taxa > -0.0001 && taxa < 0.0011)) return `comissão de ${taxa} (${x.motivo})`;
      if (x.pnl === undefined) { en = (en * n + x.preco * x.qtd) / (n + x.qtd); m = (n > 0 ? m : 0) + x.margem; n += x.qtd; continue; }
      if (!perto(x.pnl, (q.lado === 'long' ? 1 : -1) * (x.preco - en) * x.qtd, 1e-6)) return `ganho de uma saída ${x.pnl}`;
      if (!perto(x.resto || 0, x.motivo === 'liquidada' && x.tipo === 'fecho' ? Math.max(0, m + x.pnl) : 0, 1e-6)) return `resto ${x.resto}`;
      if (x.qtd >= n * (1 - 1e-9)) n = 0; else { m *= 1 - x.qtd / n; n -= x.qtd; }
    }
    if (q.estado === 'aberta' && !(perto(q.entrada, en, 1e-6) && perto(q.margem, m, 1e-6) && perto(q.alav, (en * n) / m, 1e-6))) return `entrada, margem ou alavancagem: ${[q.entrada, en, q.margem, m, q.alav, (en * n) / m]}`;
    // Com margem isolada, nunca se perde mais do que o que se pôs lá (mais as comissões)
    if (q.realizado < -q.eventos.reduce((s, x) => s + (x.margem || 0), 0) * 1.0001 - 1e-6) return `perdeu mais do que a margem: ${q.realizado}`;
    soma += q.realizado - q.comissoes;
  }
  return Number.isFinite(soma) ? '' : 'soma';
}
let erros = [], fechadas = 0;
for (let volta = 0; volta < 400 && !erros.length; volta++) {
  limpar(); let px = 100, t = T0; const g = Date.now; Date.now = () => t;
  for (let k = 0; k < 60; k++) {
    t += 1000 + Math.floor(acaso() * 60000); px *= 1 + (acaso() - 0.5) * (acaso() < 0.05 ? 0.4 : 0.04); const c = um(['kraken', 'hyperliquid']), q = um(C.posicoes()), s = um([1, -1]), long = s > 0;
    tenta(() => { switch (um(['abrir', 'abrir', 'limite', 'fechar', 'ajustar', 'saidas', 'cancelar', 'preco', 'preco', 'preco', 'velas'])) {
      case 'abrir': return C.abrirMercado({ moeda: 'SOL', lado: long ? 'long' : 'short', corretora: c, valor: 50 + acaso() * 900, alav: 1 + Math.floor(acaso() * 10), stop: acaso() < 0.6 ? px * (1 - s * acaso() * 0.08) : null, alvo: acaso() < 0.5 ? px * (1 + s * acaso() * 0.1) : null, partes: acaso() < 0.4 ? [{ que: 'stop', preco: px * (1 - s * 0.02), parte: 0.5 }, { que: 'alvo', preco: px * (1 + s * 0.03), parte: 0.25 }] : [] }, livro(px, px * 1e-4));
      case 'limite': return C.abrirLimite({ moeda: 'SOL', lado: long ? 'long' : 'short', corretora: c, valor: 50 + acaso() * 300, alav: 3, preco: px * (1 - s * acaso() * 0.03) });
      case 'fechar': return q && C.fechar(q.id, um([0.25, 0.5, 1]), livro(px, px * 1e-4));
      case 'ajustar': return q && C.ajustar(q.id, { stop: px * (1 - (q.lado === 'long' ? 1 : -1) * acaso() * 0.05) }, px);
      case 'saidas': return q && C.porSaidas(q.id, { stop: null, alvo: null, partes: [{ que: 'stop', preco: px * (1 - (q.lado === 'long' ? 1 : -1) * 0.02), qtd: q.qtd * 0.6 }, { que: 'alvo', preco: px * (1 + (q.lado === 'long' ? 1 : -1) * 0.02), qtd: q.qtd * 0.6 }] }, px);
      case 'cancelar': return C.ordens()[0] && C.cancelar(C.ordens()[0].id);
      case 'velas': { t += 120000; return C.recuperar('SOL', [vela(px, px * 1.03, px * 0.97, px, Math.floor(t / 1000) - 60)]); }
      default: return C.avaliar(c, 'SOL', px, t, acaso() < 0.5 ? livro(px, px * 1e-4) : null);
    } });
    const e = conferir(L.estado); if (e) { erros.push(`volta ${volta}, passo ${k}: ${e}`); break; }
    for (const q of C.posicoes()) for (const que of ['fechos', 'stops']) if (C[que](q.id).reduce((x, o) => x + o.qtd, 0) > q.qtd * 1.000001) erros.push(`${que} parciais passam da posição`);
  }
  fechadas += C.historico().length; Date.now = g;
}
certo(`400 contas ao acaso, ${fechadas} posições fechadas: o dinheiro bate sempre certo com o que aconteceu`, !erros.length && fechadas > 500, erros.slice(0, 3));

// Três dispositivos a mexer na mesma conta, a sincronizar quando calha. No fim têm todos o mesmo, e nenhuma saída de uma posição se perdeu.
erros = []; let perdidas = 0, juntas = 0, dobradas = 0;
for (let volta = 0; volta < 250 && !erros.length; volta++) {
  limpar(); let t = T0, px = 100, la = null; const g = Date.now; Date.now = () => t; const ds = [copia(), copia(), copia()], relogio = [0, 45000, -30000], fechou = new Map(), entradas = (x) => x.eventos.filter((e) => e.pnl === undefined).length;
  const sincronizar = (i) => { const x = la ? L.juntar(la, ds[i]) : ds[i]; ds[i] = structuredClone(L.juntar(ds[i], x)); la = structuredClone(x); juntas++; };
  for (let k = 0; k < 50; k++) {
    const i = Math.floor(acaso() * 3); t += 500 + Math.floor(acaso() * 20000); px *= 1 + (acaso() - 0.5) * 0.05; if (acaso() < 0.45) { sincronizar(i); continue; }
    const real = t; Date.now = () => real + relogio[i]; L.receberTudo(ds[i]); const q = um(C.posicoes());
    tenta(() => { switch (um(['abrir', 'fechar', 'fechar', 'ajustar', 'preco', 'preco', 'limite'])) {
      case 'abrir': return C.abrirMercado({ moeda: um(['SOL', 'BTC']), lado: 'long', corretora: 'kraken', valor: 100 + acaso() * 300, alav: 3, stop: px * 0.95, partes: acaso() < 0.5 ? [{ que: 'alvo', preco: px * 1.02, parte: 0.5 }] : [] }, livro(px, px * 1e-4));
      case 'limite': return C.abrirLimite({ moeda: um(['SOL', 'BTC']), lado: 'long', corretora: 'kraken', valor: 100, alav: 3, preco: px * 0.99 });
      case 'fechar': return q && C.fechar(q.id, um([0.25, 0.5, 1]), livro(px, px * 1e-4));
      case 'ajustar': return q && C.ajustar(q.id, { stop: px * 0.97 }, px);
      default: return [C.avaliar('kraken', 'SOL', px), C.avaliar('kraken', 'BTC', px)];
    } });
    ds[i] = copia(); for (const [n, x] of Object.entries(ds[i].sim.posicoes)) if (x.estado === 'fechada') fechou.set(n, Math.max(fechou.get(n) || 0, entradas(x))); const e = conferir(ds[i]); if (e) erros.push(`volta ${volta}: ${e}`); Date.now = () => t;
  }
  for (let k = 0; k < 4; k++) for (const i of [0, 1, 2]) sincronizar(i);
  const s = ds.map((d) => JSON.stringify([Object.entries(d.sim.posicoes).sort(), Object.entries(d.sim.ordens).sort()])); if (s[0] !== s[1] || s[1] !== s[2]) erros.push(`volta ${volta}: não ficaram iguais`);
  const vezes = {}; for (const q of Object.values(ds[0].sim.posicoes)) for (const e of q.eventos || []) if (e.o && e.pnl === undefined) vezes[e.o] = (vezes[e.o] || 0) + 1; dobradas += Object.values(vezes).filter((n) => n > 1).length;
  const e = conferir(ds[0]); if (e) erros.push(`volta ${volta}, no fim: ${e}`); for (const [n, k] of fechou) { const x = ds[0].sim.posicoes[n]; if (x.estado !== 'fechada' && entradas(x) <= k) perdidas++; } // se outro dispositivo a reforçou sem este saber, o reforço fica aberto Date.now = g;
}
certo(`250 vezes três dispositivos ao mesmo tempo (${juntas} sincronizações): ficam iguais, com o dinheiro certo`, !erros.length, erros.slice(0, 3)); certo('  e nenhuma posição fechada voltou a abrir', perdidas === 0, perdidas); certo('  e nenhuma ordem contou em duas posições', dobradas === 0, dobradas);

// O mesmo caminho do preço, visto em direto ou pelas velas com a app fechada: tem de acabar da mesma maneira
let iguais = 0, casos = 0; const diferentes = [];
for (let volta = 0; volta < 600; volta++) {
  const stop = acaso() < 0.8 ? 95 - acaso() * 3 : null, alvo = acaso() < 0.8 ? 105 + acaso() * 3 : null, lado = um(['long', 'short']), x = { lado, stop: lado === 'long' ? stop : alvo, alvo: lado === 'long' ? alvo : stop, alav: um([2, 5, 10]) };
  const ts = []; let px = 100; for (let k = 0; k < 600; k++) { px *= 1 + (acaso() - 0.5) * 0.006; ts.push(px); }
  const g = Date.now, t0 = Math.floor(T0 / 60000) * 60000 + 60000; let agora = t0 - 1000; Date.now = () => agora;
  const v = tenta(() => abrir(x)); if (typeof v === 'string') { Date.now = g; continue; } const e0 = copia(); let direto = null; for (let k = 0; k < ts.length && !direto; k++) { agora = t0 + k * 5000; direto = C.avaliar('kraken', 'SOL', ts[k], agora)[0]; }
  L.receberTudo(e0); const velas = Array.from({ length: 50 }, (_, i) => { const w = ts.slice(i * 12, i * 12 + 12); return { t: t0 / 1000 + i * 60, o: w[0], h: Math.max(...w), l: Math.min(...w), c: w.at(-1) }; }); agora = t0 + 3e6; const depois = C.recuperar('SOL', velas)[0]; Date.now = g;
  casos++; if (direto?.que === depois?.que && (!direto || Math.abs(direto.p.saida / depois.p.saida - 1) < 0.004)) iguais++; else diferentes.push([direto?.que, depois?.que, direto?.p.saida, depois?.p.saida]);
}
certo(`${casos} posições vistas em direto e pelas velas: acabam da mesma maneira`, iguais === casos, [iguais, JSON.stringify(diferentes.slice(0, 3))]);
fim();
