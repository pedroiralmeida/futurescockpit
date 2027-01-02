// Contas da aba Resultados
import { certo, perto, fim } from './base.mjs';
import { trade, filtrar, resumo, porTrade, porDia, diasComTrades } from '../js/analise.js';
import { estado } from '../js/loja.js';
import { usarMercados } from '../js/corretoras.js';
import * as sim from '../js/conta.js';

const D = 86400e3, H = 36e5, base = new Date(2026, 11, 20, 12).getTime(); // 20/12 às 12:00 locais
let k = 0;
const t = (dias, pnl, extra = {}) => ({ id: `x${k++}`, moeda: 'BTC', lado: 'long', aberta: base + dias * D - H, fechada: base + dias * D, pnl, comissoes: 1, ...extra });

// ---------- Resumo ----------
const v = [t(0, 100), t(1, -40), t(1.1, -30), t(3, 50), t(4, -10)], r = resumo(v);
certo('totais', r.n === 5 && r.ganhos === 2 && r.total === 70 && r.comissoes === 5, JSON.stringify(r));
certo('médias', r.ganhoMedio === 75 && perto(r.perdaMedia, -80 / 3));
certo('ganhos a dividir por perdas', perto(r.relacao, 150 / 80));
certo('maior queda: de 100 para 30', r.queda === 70, r.queda);
certo('maior queda quando se começa a perder', resumo([t(0, -20), t(1, -5), t(2, 50)]).queda === 25);
certo('só ganhos: sem perda média nem relação', resumo([t(0, 5)]).perdaMedia === null && resumo([t(0, 5)]).relacao === null && resumo([t(0, 5)]).queda === 0);
certo('sem trades', resumo([]).n === 0 && resumo([]).total === 0);

// ---------- Pontos ----------
const pt = porTrade(v);
certo('por trade: começa em zero e acaba no total', pt.length === 6 && pt[0].total === 0 && pt[0].pnl === null && pt.at(-1).total === 70);
certo('por trade: tempos sempre a crescer', pt.every((p, i) => !i || p.t > pt[i - 1].t));
const juntos = porTrade([t(0, 1), t(0, 2), t(0, 3)]);
certo('três fechados no mesmo segundo não se pisam', new Set(juntos.map((p) => p.t)).size === 4 && juntos.at(-1).total === 6);
const pd = porDia(v, base + 6 * D);
certo('por dia: um ponto por dia, até hoje, mais o zero', pd.length === 8, pd.length);
certo('por dia: junta os dois do mesmo dia', pd[2].pnl === -70 && pd[2].trades.length === 2 && pd[2].total === 30, JSON.stringify(pd[2]));
certo('por dia: dia sem trades mantém o total', pd[3].pnl === null && pd[3].total === 30);
certo('por dia e por trade acabam no mesmo valor', pd.at(-1).total === pt.at(-1).total);
certo('por dia: passo certo', pd.every((p, i) => !i || p.t - pd[i - 1].t === 86400));
certo('dias com trades', diasComTrades(v) === 4);
certo('sem trades não há pontos', porDia([]).length === 0 && porTrade([]).length === 0);
// A mudança da hora não pode criar nem comer dias (fim de outubro)
const out = new Date(2026, 9, 23, 12).getTime(), mud = porDia([t(0, 1, { fechada: out }), t(0, 1, { fechada: out + 4 * D })], out + 4 * D);
certo('mudança da hora', mud.length === 6, mud.length);

// ---------- Filtros ----------
const agora = base + 5 * D;
certo('últimos dias', filtrar(v, { dias: 3, agora }).length === 2 && filtrar(v, { dias: 0, agora }).length === 5);
certo('moeda', filtrar([...v, t(0, 1, { moeda: 'SOL' })], { moeda: 'SOL' }).length === 1);
certo('do mais antigo para o mais recente', filtrar([v[3], v[0], v[4]]).map((x) => x.pnl).join() === '100,50,-10');

// ---------- A soma dos trades é a mudança no saldo ----------
usarMercados({ corretoras: { kraken: { BTC: { s: 'PF_XBTUSD', lev: 10, mm: 0.05 } } } });
estado.sim.saldos = { kraken: 1000 };
const livro = (p) => ({ compras: [[p * 0.9999, 100]], vendas: [[p * 1.0001, 100]] });
let p = sim.abrirMercado({ moeda: 'BTC', lado: 'long', corretora: 'kraken', valor: 1000, alav: 4 }, livro(50000));
sim.fechar(p.id, 0.5, livro(51000)); sim.fechar(p.id, 1, livro(49000));
p = sim.abrirMercado({ moeda: 'BTC', lado: 'short', corretora: 'kraken', valor: 500, alav: 2 }, livro(49000));
sim.fechar(p.id, 1, livro(48000));
const ts = filtrar(sim.historico().map(trade));
certo('PnL dos trades = mudança no saldo', perto(resumo(ts).total, sim.saldo('kraken') - 1000, 1e-9), `${resumo(ts).total} ${sim.saldo('kraken') - 1000}`);
certo('margem de um trade fechado em partes é a do início', ts.some((x) => perto(x.margem, 250, 1e-6)) && ts.some((x) => perto(x.margem, 250, 1e-6)), ts.map((x) => x.margem).join());
certo('percentagem sobre a margem', ts.every((x) => perto(x.daMargem, x.pnl / x.margem)));
// 1000 $ a 5x, metade fechada, e mais 500 $ a 10x: pôs-se 200 + 50 de margem, e a alavancagem do fim é outra
const mista = { id: 'm', moeda: 'SOL', lado: 'long', corretora: 'kraken', alav: 1000 / 150, entrada: 100, saida: 110, qtd: 0, aberta: 1, fechada: 9, realizado: 150, comissoes: 0, motivo: 'alvo', eventos: [{ t: 1, tipo: 'abrir', preco: 100, qtd: 10, margem: 200, comissao: 0 }, { t: 2, tipo: 'parcial', preco: 110, qtd: 5, pnl: 50, comissao: 0 }, { t: 3, tipo: 'reforço', preco: 100, qtd: 5, margem: 50, comissao: 0 }, { t: 9, tipo: 'fecho', preco: 110, qtd: 10, pnl: 100, comissao: 0 }] };
const semMargem = { ...mista, alav: 5, eventos: mista.eventos.map(({ margem: _, ...e }) => e), funding: [[2, -7, 0]] }; certo('  num trade de uma versão antiga, sem a margem de cada entrada, conta-se pela alavancagem; e o funding entra no PnL', trade(semMargem).margem === 300 && trade(semMargem).pnl === 143, [trade(semMargem).margem, trade(semMargem).pnl]);
certo('margem de um trade reforçado depois de fechar uma parte: o que lá se pôs', trade(mista).margem === 250 && perto(trade(mista).daMargem, 0.6), trade(mista).margem);
fim();
