// Transferências entre corretoras e wallets, na conta simulada, e os endereços
import { certo, perto, fim } from './base.mjs';
import * as L from '../js/loja.js';
import * as C from '../js/conta.js';
import * as R from '../js/corretoras.js';
import * as E from '../js/envios.js';
import * as W from '../js/wallets.js';
import { escolher } from '../js/rota.js';
import { keccak256, enderecoCerto, saldosDe, juntarLeitura } from '../js/cadeia.js';

R.usarMercados({ corretoras: { kraken: { SOL: { s: 'x', lev: 10, mm: 0.05 } }, hyperliquid: { SOL: { s: 'x', lev: 10, mm: 0.05 } }, aster: { SOL: { s: 'x', lev: 10, mm: 0.05 }, OKB: { s: 'x', lev: 5, mm: 0.1, tk: 0.001 } } } });
const erroDe = (f) => { try { f(); return ''; } catch (e) { return e.message.replace(/\u202f/g, ' '); } };
const nome = W.nomeConta, livro = { compras: [[100, 1e5]], vendas: [[100, 1e5]] };

console.log('Entre corretoras');
certo('ao princípio não há transferências e o saldo é o de sempre', C.saldo('kraken') === 1000 && C.transferencias().length === 0);
const total = () => C.saldo('kraken') + C.saldo('bitstamp') + C.saldo('hyperliquid') + C.saldo('aster');
let t = C.transferir({ de: 'kraken', para: 'hyperliquid', moeda: 'USDC', valor: 250 }, nome);
certo('sai tudo de um lado e chega ao outro menos a comissão', C.saldo('kraken') === 750 && C.saldo('hyperliquid') === 1249 && t.taxa === 1);
certo('ao todo só se perde a comissão', perto(total(), 2999));
C.transferir({ de: 'bitstamp', para: 'aster', moeda: 'USDC', valor: 1000 }, nome);
certo('dá para passar tudo, e a uma corretora que ainda não se usava', C.saldo('bitstamp') === 0 && C.saldo('aster') === 999);
certo('mais do que há livre não passa', /Só tens 750,00 \$ livres na Kraken/.test(erroDe(() => C.transferir({ de: 'kraken', para: 'aster', moeda: 'USDC', valor: 751 }, nome))));
C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 3000, alav: 5 }, livro);
certo('o que está em margem não se pode passar', /Só tens 148,50 \$/.test(erroDe(() => C.transferir({ de: 'kraken', para: 'aster', moeda: 'USDC', valor: 149 }, nome))), erroDe(() => C.transferir({ de: 'kraken', para: 'aster', moeda: 'USDC', valor: 149 }, nome)));
certo('abaixo do mínimo que a corretora levanta', /não levanta menos de 4,00 \$/.test(erroDe(() => C.transferir({ de: 'kraken', para: 'aster', moeda: 'USDC', valor: 3 }, nome))));
certo('abaixo do mínimo que a outra recebe', /só recebe a partir de 5,00 \$/.test(erroDe(() => C.transferir({ de: 'aster', para: 'hyperliquid', moeda: 'USDC', valor: 5 }, nome))));
certo('para a mesma conta, e sem valor', /duas contas/.test(erroDe(() => C.transferir({ de: 'aster', para: 'aster', moeda: 'USDC', valor: 5 }, nome))) && /quanto/.test(erroDe(() => C.transferir({ de: 'aster', para: 'kraken', moeda: 'USDC', valor: NaN }, nome))));
certo('USDT não entra nas corretoras reguladas na UE', /só trabalha com USDC/.test(erroDe(() => C.transferir({ de: 'aster', para: 'kraken', moeda: 'USDT', valor: 50 }, nome))) && E.moedasEntre('aster', 'kraken').join() === 'USDC');
certo('nada disto mudou os saldos', C.saldo('aster') === 999 && C.transferencias().length === 2);

console.log('Wallets');
const w = W.guardarWallet({ nome: 'Rabby', endereco: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' });
certo('aparece na lista, com o nome', W.wallets().length === 1 && nome(w) === 'Rabby' && E.eWallet(w) && C.saldo(w) === 0);
C.transferir({ de: 'aster', para: w, moeda: 'USDT', valor: 100 }, nome); C.transferir({ de: 'aster', para: w, moeda: 'USDC', valor: 50 }, nome);
certo('guarda o USDC e o USDT em separado', perto(C.saldoMoeda(w, 'USDT'), 99.49) && perto(C.saldoMoeda(w, 'USDC'), 49.49) && perto(C.saldo(w), 148.98));
certo('só se manda o que há nessa moeda', /49,49 \$ livres em USDC na Rabby/.test(erroDe(() => C.transferir({ de: w, para: 'kraken', moeda: 'USDC', valor: 60 }, nome))), erroDe(() => C.transferir({ de: w, para: 'kraken', moeda: 'USDC', valor: 60 }, nome)));
t = C.transferir({ de: w, para: 'kraken', moeda: 'USDC', valor: 49.49 }, nome);
certo('de uma wallet chega tudo: o gás paga-se em ETH', t.taxa === 0 && perto(C.saldoMoeda(w, 'USDC'), 0, 1e-9));
L.mudarSaldos({ [`${w}|USDC`]: 500 - (C.saldoMoeda(w, 'USDC') - Number(L.estado.sim.saldos[`${w}|USDC`] || 0)) });
certo('acertar à mão o saldo simulado de uma wallet', perto(C.saldoMoeda(w, 'USDC'), 500));
W.apagarWallet(w); certo('tirada, sai da lista', W.wallets().length === 0 && nome(w) === 'Rabby');
W.guardarDeposito('kraken', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'); certo('um endereço de depósito guarda-se à parte e não conta como wallet', W.enderecoDe('kraken').startsWith('0x5aAe') && W.wallets().length === 0);

console.log('Vários dispositivos');
const a = structuredClone(L.estado);
C.transferir({ de: 'aster', para: 'kraken', moeda: 'USDC', valor: 20 }, nome); const b = structuredClone(L.estado);
L.receberTudo(a); C.transferir({ de: 'aster', para: 'hyperliquid', moeda: 'USDC', valor: 30 }, nome); const ast = C.saldo('aster');
L.receber(b); certo('uma transferência em cada um: ficam as duas, uma vez só', perto(C.saldo('aster'), ast - 20)); L.receber(b); certo('  e juntar outra vez não muda nada', perto(C.saldo('aster'), ast - 20));
certo('o estado de uma versão antiga, sem isto, lê-se na mesma', L.completar({ sim: { saldos: { kraken: 5 } } }).sim.transf && L.completar({}).wallets);
L.recomecarSimulacao({ kraken: 1000 }); certo('recomeçar a simulação apaga as transferências', C.transferencias().length === 0 && C.saldo('kraken') === 1000 && C.saldo('aster') === 0);

console.log('Comissões por moeda e escolha');
certo('na Aster, as moedas do grupo B pagam 0,1 %', R.taxasDe('aster', 'OKB').taker === 0.001 && R.taxasDe('aster', 'SOL').taker === 0.0004 && R.taxasDe('kraken', 'SOL').taker === 0.0005);
let e = escolher({ livros: { aster: { compras: [[99.9, 1e5]], vendas: [[100.1, 1e5]] } }, ordem: { moeda: 'SOL', lado: 'long', valor: 100, alav: 5 }, ativas: ['aster'], livre: () => 1000, grafico: 250 });
certo('um preço muito diferente do gráfico é outra moeda com o mesmo nome', !e.id && /outra moeda/.test(e.lista[0].nao));
e = escolher({ livros: { aster: { compras: [[99.9, 1e5]], vendas: [[100.1, 1e5]] } }, ordem: { moeda: 'SOL', lado: 'long', valor: 1000, alav: 5 }, ativas: ['aster'], livre: () => 50, grafico: 100 });
certo('diz quanto falta para a ordem caber', !e.id && perto(e.lista[0].falta, 200 + 0.4 - 50, 1e-9), e.lista[0].falta);

console.log('O que uma wallet tem, lido das redes');
{ // 250 USDC na Arbitrum e 40 na Base. Cada rede responde, ou não
  const a = `0x${'12'.repeat(20)}`, tem = { arb1: 250, 'arbitrum-one': 250, 'base-rpc': 40, 'mainnet.base': 40 }; let calada = [];
  globalThis.fetch = async (no, { body }) => { const q = Object.keys(tem).find((x) => no.includes(x)), contrato = JSON.parse(body).params[0].to; if (calada.some((x) => no.includes(x))) throw new TypeError('Failed to fetch');
    return { json: async () => ({ result: `0x${BigInt(q && /^0x(af88|8335)/i.test(contrato) ? tem[q] * 1e6 : 0).toString(16)}` }) }; };
  let l = juntarLeitura(null, await saldosDe(a)); certo('soma as redes, e diz à parte o que há na Arbitrum, que é por onde se manda', l.USDC === 290 && l.USDT === 0 && l.arbitrum.USDC === 250 && !l.falhas.length, l);
  calada = ['arb1', 'arbitrum-one']; l = juntarLeitura(l, await saldosDe(a)); certo('a Arbitrum deixa de responder: fica o que lá havia, e sabe-se que não respondeu', l.USDC === 290 && l.arbitrum.USDC === 250 && l.falhas.join() === 'Arbitrum', l);
  const nova = juntarLeitura(null, await saldosDe(a)); certo('sem nunca se ter lido, não se inventa: só conta o que respondeu', nova.USDC === 40 && nova.arbitrum === undefined && nova.falhas.join() === 'Arbitrum', nova);
  calada = []; tem.arb1 = tem['arbitrum-one'] = 0; l = juntarLeitura(l, await saldosDe(a)); certo('quando volta a responder e já lá não há nada, é zero', l.USDC === 40 && !l.arbitrum && !l.falhas.length, l);
}

console.log('Endereços');
certo('Keccak-256', keccak256('') === 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470' && keccak256('abc') === '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
certo('uma letra com o tamanho trocado apanha-se', enderecoCerto('0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359') && !enderecoCerto('0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5D359') && !enderecoCerto('0x123') && enderecoCerto('0xfb6916095ca1df60bb79ce92ce3ea74c37c5d359') === '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359');
fim();
