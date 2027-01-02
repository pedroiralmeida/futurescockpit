// A app a falar com o servidor das ordens verdadeiras, quando a ligação falha a meio: nunca mandar a mesma ordem duas vezes, e não perder de vista
// as posições de uma corretora que não responde. O servidor é a fingir.
import { certo, fim } from './base.mjs';
const L = await import('../js/loja.js'), srv = await import('../js/servidor.js'), contas = await import('../js/contas.js');
Object.assign(L.local, { modo: 'real', servidor: { url: 'https://servidor.exemplo', chave: 'x' } });
// O relógio anda sozinho nas esperas, para a prova não demorar
let agora = 1798400000000; Date.now = () => agora; const st = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => (ms >= 40000 ? 0 : st(() => { agora += ms; f(...a); }, 0));
let pedidos = [], responder = () => ({}); const J = (j, status = 200) => ({ ok: status < 400, status, json: async () => j }), cai = () => { throw new TypeError('Failed to fetch'); };
globalThis.fetch = async (u, o = {}) => { const rota = new URL(u).pathname.replace('/api', ''), corpo = o.body && JSON.parse(o.body); pedidos.push({ rota, corpo }); agora += 50; return responder(rota, corpo, pedidos.filter((x) => x.rota === rota).length); };
const conta = (x = {}) => ({ saldos: { kraken: { total: 1000, livre: 900 }, bitstamp: { total: 500, livre: 500 } }, posicoes: [], ordens: [], erros: {}, ...x });
const P = (corretora, moeda, x = {}) => ({ id: `${corretora}:${moeda}`, corretora, moeda, lado: 'long', qtd: 5, entrada: 100, alav: 5, margem: 100, stop: 95, alvo: null, marca: 101, ...x });
const nomes = (rota) => pedidos.filter((x) => x.rota === rota).map((x) => x.corpo.pedido), erro = async (p) => { try { await p; return ''; } catch (e) { return e.message; } }, limpar = () => { pedidos = []; L.local.porSaber = {}; };
const ordem = { moeda: 'SOL', lado: 'long', tipo: 'mercado', corretora: 'kraken', valor: 500, alav: 5, stop: 95, alvo: null, visto: 100, razao: 'a mais barata', partes: [] };

console.log('Uma resposta que não vem');
responder = (r, c, n) => (r === '/conta' ? J(conta({ posicoes: [P('kraken', 'SOL')] })) : n < 4 ? cai() : J({ entrada: 100 })); let r = await srv.abrir(ordem);
certo('a ligação cai três vezes: volta a perguntar pela mesma ordem, até saber', r.entrada === 100 && nomes('/ordens').length === 4 && new Set(nomes('/ordens')).size === 1, nomes('/ordens')); certo('  e depois já não se lembra dela', !Object.keys(L.local.porSaber).length); certo('  a conta lê-se logo a seguir', contas.posicoes().length === 1);
limpar(); responder = (r, c, n) => (r === '/conta' ? J(conta()) : n < 3 ? J({}, 502) : J({ entrada: 100 })); r = await srv.abrir(ordem); certo('um erro do caminho (502, sem explicação do servidor) conta como não ter resposta', r.entrada === 100 && new Set(nomes('/ordens')).size === 1);
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : { ok: true, status: 200, json: async () => { throw new Error('cortado'); } }); let e = await erro(srv.abrir(ordem)); certo('  tal como uma resposta cortada a meio', nomes('/ordens').length > 2 && /não sei se/.test(e), e);
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : J({ detail: 'Só tens 3 $.' }, 400)); e = await erro(srv.abrir(ordem)); certo('um não é um não: não insiste', e === 'Só tens 3 $.' && nomes('/ordens').length === 1); await erro(srv.abrir(ordem)); certo('  e carregar outra vez manda uma nova', new Set(nomes('/ordens')).size === 2);
limpar(); responder = (r) => (r === '/conta' ? cai() : cai()); e = await erro(srv.abrir(ordem)); const um = nomes('/ordens')[0]; certo('servidor em baixo: ao fim de um minuto diz que não sabe', /não sei se/.test(e) && new Set(nomes('/ordens')).size === 1, e);
responder = (r) => (r === '/conta' ? J(conta()) : J({ entrada: 100 })); await srv.abrir({ ...ordem, visto: 101.5, razao: 'outra' }); certo('  carregar outra vez, já com outro preço à vista, pergunta pela mesma', nomes('/ordens').at(-1) === um); await srv.abrir(ordem); certo('  e, sabido o que deu, a seguinte já é nova', nomes('/ordens').at(-1) !== um);
limpar(); responder = () => cai(); await erro(srv.abrir(ordem)); agora += 11 * 60000; responder = (r) => J(r === '/conta' ? conta() : { entrada: 1 }); await srv.abrir(ordem); certo('  passados dez minutos, já é outra', new Set(nomes('/ordens')).size === 2);
limpar(); responder = (r, c, n) => (r === '/conta' ? J(conta()) : n < 2 ? cai() : J({ resta: 0, fechou: 1 })); await srv.fechar(P('kraken', 'SOL'), 1); certo('fechar também', new Set(nomes('/posicoes/fechar')).size === 1 && nomes('/posicoes/fechar').length === 2);
responder = (r) => J(r === '/conta' ? conta() : { resta: 2, fechou: 0.6 }); e = await erro(srv.fechar(P('kraken', 'SOL'), 1)); certo('se só fechou uma parte, diz qual', /só fechou 60/.test(e) && /outra vez/.test(e), e); certo('  numa metade, o que sobra é o normal', !(await erro(srv.fechar(P('kraken', 'SOL'), 0.5))));

// Repetir um "fechar tudo" não faz mal, porque só reduz. Perguntar pelo antigo fazia: se entretanto se abrisse outra posição, a app dizia que a tinha fechado
limpar(); responder = () => cai(); const p0 = P('kraken', 'SOL'); await erro(srv.fechar(p0, 1)); const fecho0 = nomes('/posicoes/fechar')[0]; responder = (r) => J(r === '/conta' ? conta() : { resta: 0, fechou: 1 }); await srv.fechar(p0, 1); certo('fechar tudo que ficou sem resposta: a seguir manda-se outro, não se pergunta pelo antigo', nomes('/posicoes/fechar').at(-1) !== fecho0);
limpar(); responder = () => cai(); await erro(srv.fechar(p0, 0.5)); const meio0 = nomes('/posicoes/fechar')[0]; responder = (r) => J(r === '/conta' ? conta() : { resta: 2.5, fechou: 0.5 }); await srv.fechar(p0, 0.5); certo('  mas fechar metade pergunta-se, senão fechava duas', nomes('/posicoes/fechar').at(-1) === meio0);

console.log('Uma corretora que não responde ao servidor');
responder = () => J(conta({ posicoes: [P('kraken', 'SOL'), P('bitstamp', 'BTC')], ordens: [{ id: '1', corretora: 'kraken', moeda: 'SOL', lado: 'long', preco: 90, valor: 100 }] })); await srv.lerContas(); const lida = srv.servidor.lidas; agora += 60000;
responder = () => J({ saldos: { bitstamp: { total: 500, livre: 500 } }, posicoes: [P('bitstamp', 'BTC')], ordens: [], erros: { kraken: 'Não respondeu a tempo.' } }); await srv.lerContas();
certo('as posições, as ordens e o saldo dela não desaparecem', contas.posicoes().length === 2 && contas.ordens().length === 1 && contas.saldo('kraken') === 1000, [contas.posicoes().length, contas.ordens().length]); certo('  e sabe-se de quando são', srv.servidor.contas.velhas.kraken === lida && contas.parado(contas.posicoes().find((p) => p.corretora === 'kraken')) >= 60 && !contas.parado(contas.posicoes().find((p) => p.corretora === 'bitstamp')), srv.servidor.contas.velhas);
agora += 60000; await srv.lerContas(); certo('  a hora continua a ser a da última vez que se soube', srv.servidor.contas.velhas.kraken === lida); responder = () => J(conta({ posicoes: [P('bitstamp', 'BTC')] })); await srv.lerContas(); certo('  quando volta, vale o que ela diz', contas.posicoes().length === 1 && !Object.keys(srv.servidor.contas.velhas).length);
let soltar; responder = (r, c, n) => (n === 1 ? new Promise((ok) => { soltar = () => ok(J(conta({ posicoes: [] }))); }) : J(conta({ posicoes: [P('kraken', 'SOL')] }))); pedidos = []; const lenta = srv.lerContas(); await srv.lerContas(); soltar(); await lenta; certo('uma leitura atrasada não apaga uma mais recente', contas.posicoes().length === 1);
responder = () => cai(); await srv.lerContas(); certo('servidor em baixo: fica o que se sabia, com o erro à vista', contas.posicoes().length === 1 && /Não consegui chegar/.test(srv.servidor.erro));

console.log('O total da conta');
responder = () => J(conta({ posicoes: [P('kraken', 'SOL', { entrada: 100, marca: 120, qtd: 5 })] })); await srv.lerContas(); // ganha 100 $, que já estão dentro dos 1000 que a Kraken diz
certo('o que a corretora diz já traz o ganho em aberto: não se soma outra vez', contas.emAberto('kraken') === 100 && contas.total() === 1500, [contas.emAberto('kraken'), contas.total()]);

console.log('Mudar um stop parcial');
srv.servidor.info = { versao: '1.3' }; const o = { id: 's1', tipo: 'stop', corretora: 'kraken', moeda: 'SOL', lado: 'long', preco: 96, qtd: 2.5 };
limpar(); responder = (r, c, n) => (r === '/conta' ? J(conta()) : r === '/posicoes/stop-parcial' && n === 1 ? J({ detail: 'O preço não é válido' }, 400) : J({})); e = await erro(srv.mudarSaida(P('kraken', 'SOL'), o, 98)); let ps = pedidos.filter((x) => x.rota === '/posicoes/stop-parcial').map((x) => x.corpo.preco); certo('o novo não entra: volta a pôr o antigo', ps.join() === '98,96' && /continua posto/.test(e), [ps, e]);
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : r === '/posicoes/stop-parcial' ? J({ detail: 'A corretora está fechada.' }, 400) : J({})); e = await erro(srv.mudarSaida(P('kraken', 'SOL'), o, 98)); certo('nem o antigo entra: diz que ficou sem ele', /foi cancelado, mas o novo não entrou/.test(e), e);

console.log('Trocar o stop da posição toda por dois parciais');
const dois = { stop: null, alvo: null, partes: [98.5, 94].map((preco) => ({ que: 'stop', preco, qtd: 2.5 })) }, feitos = () => pedidos.filter((x) => x.rota !== '/conta').map((x) => [x.rota.split('/').pop(), ...['stop', 'alvo', 'preco'].filter((k) => k in x.corpo).map((k) => x.corpo[k])].join(' '));
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : J({})); await srv.porSaidas(P('kraken', 'SOL'), dois, []); certo('o que fecha tudo só sai depois de entrarem os dois', feitos().join() === 'stop-parcial 98.5,stop-parcial 94,ajustar ', feitos()); certo('  e não se fala do alvo, que não mudou', !('alvo' in pedidos.find((x) => x.rota === '/posicoes/ajustar').corpo));
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : r === '/posicoes/stop-parcial' ? J({ detail: 'O preço já passou' }, 400) : J({})); e = await erro(srv.porSaidas(P('kraken', 'SOL'), dois, [])); certo('se um não entrar, o que lá estava fica', /já passou/.test(e) && !pedidos.some((x) => x.rota === '/posicoes/ajustar'), feitos());
limpar(); responder = (r) => (r === '/conta' ? J(conta()) : J({})); await srv.porSaidas(P('kraken', 'SOL', { stop: null }), { stop: null, alvo: 120, partes: [] }, []); certo('juntar só um alvo não diz "sem stop": o servidor pode estar a tentar pô-lo', feitos().join() === 'ajustar 120' && !('stop' in pedidos.find((x) => x.rota === '/posicoes/ajustar').corpo), feitos());
limpar(); await srv.porSaidas(P('kraken', 'SOL', { stop: null }), { stop: 95, alvo: null, partes: [] }, [o]); certo('dos parciais para um só: entra primeiro o que fecha tudo', feitos()[0] === 'ajustar 95' && feitos()[1].startsWith('cancelar'), feitos());
fim();
