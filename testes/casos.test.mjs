// Casos da conta simulada em que as coisas não acontecem pela ordem do costume: uma ordem que só chega depois de a posição sair, um alvo que executa com a
// janela aberta, um stop que só se descobre dias depois. Nasceram da revisão de janeiro de 2027: todos falhavam.   node testes/casos.test.mjs
import { certo, perto, fim } from './base.mjs';
import * as K from '../js/corretoras.js';
import * as L from '../js/loja.js';
import * as C from '../js/conta.js';
import * as F from '../js/funding-pago.js';
import * as contas from '../js/contas.js';
import { criarVigia } from '../js/vigia.js';
import { fundingDe } from '../js/registos.js';

const H = 3600000, sol = { s: 'SOL', lev: 20, mm: 0.025 };
K.usarMercados({ corretoras: { kraken: { SOL: { s: 'PF_SOLUSD', lev: 10, mm: 0.05 } }, hyperliquid: { SOL: sol }, aster: { SOL: { ...sol, lev: 50, mm: 0.01 }, ...Object.fromEntries([8, 4, 1].map((h) => [`DE${h}`, { s: `DE${h}USDT`, lev: 20, mm: 0.025 }])) }, okx: { OKB: { s: 'OKB-X', lev: 10, mm: 0.05 } } } });
let agora = Math.floor(1798400000000 / (8 * H)) * 8 * H + 20 * 60000; Date.now = () => agora;
const tenta = (f) => { try { return f(); } catch (e) { return e.message; } }, folga = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const livro = (m, passo = 0) => ({ compras: [[m * (1 - passo), 1e9]], vendas: [[m * (1 + passo), 1e9]] }), l100 = livro(100);
const limpo = (saldos = { kraken: 3000 }) => { L.receberTudo(null); L.mudarSaldos(saldos); L.local.vistos = {}; L.local.visto = 0; contas.marcas.clear(); };
const lados = [['long', (x) => 100 + x], ['short', (x) => 100 - x]], avalia = (px) => C.avaliar('kraken', 'SOL', px);

console.log('Uma ordem limite para lá do stop da posição que já há');
for (const [lado, px] of lados) {
  const nova = { moeda: 'SOL', lado, corretora: 'kraken', valor: 500, alav: 10, preco: px(-6), stop: px(-11.5), alvo: null };
  const com = (x, o) => { limpo(); if (x) C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 5000, alav: 3, stop: px(-5), alvo: null, ...x }, l100); return tenta(() => C.abrirLimite({ ...nova, ...o }, l100)); }, longe = (r) => /para lá da liquidação/.test(r);
  certo(`${lado}: quando o preço lá chegar ela já saiu: o stop da ordem tem de servir para uma posição nova`, longe(com(null)) && longe(com({})), [com(null), com({})]);
  certo(`${lado}:   e também se ela sair toda em dois stops parciais`, longe(com({ stop: null, partes: [-3, -5].map((x) => ({ que: 'stop', preco: px(x), parte: 0.5 })) })));
  let r = com({ alav: 10, stop: null }, { alav: 2, preco: px(-7), stop: px(-20) }); certo(`${lado}:   uma que serve não se recusa por causa da que já terá saído`, r.estado === 'pendente', r);
  r = com({ valor: 1000, stop: px(-25) }, { valor: 20000, preco: px(-2), stop: null }); certo(`${lado}:   antes do stop é um reforço, e conta a posição toda`, /antes do stop/.test(r), r);
}

console.log('Um reforço que traz a liquidação para antes dos stops parciais');
for (const [lado, px] of lados) {
  const com = (partes, mais = {}) => { limpo(); C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 3000, alav: 3, stop: null, alvo: null, partes: partes.map((x) => ({ que: 'stop', preco: px(x), parte: 0.5 })) }, l100); return tenta(() => C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 15000, alav: 10, stop: null, alvo: null, ...mais }, l100)); };
  certo(`${lado}: não segue, seja um deles ou os dois`, /antes do stop/.test(com([-9.5, -11])) && /antes do stop/.test(com([-3, -10])), com([-9.5, -11]));
  certo(`${lado}:   com um stop novo mais perto, segue`, com([-8], { stop: px(-3) }).stop === px(-3));
}

console.log('Um parcial que executa com a janela "Stop e alvo" aberta');
for (const [lado, px] of lados) {
  const abre = (partes) => { limpo(); const p = C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: 1000, alav: 2, stop: px(-10), alvo: px(20), partes }, l100); return [p, [...C.stops(p.id), ...C.fechos(p.id)].map((o) => ({ id: o.id, que: o.tipo === 'stop' ? 'stop' : 'alvo', preco: o.preco, qtd: o.qtd }))]; };
  let [p, linhas] = abre([{ que: 'alvo', preco: px(4), parte: 0.5 }, { que: 'alvo', preco: px(8), parte: 0.25 }]); avalia(px(4.1)); let r = tenta(() => C.porSaidas(p.id, { stop: px(-5), alvo: px(20), partes: [...linhas, { que: 'stop', preco: px(-2), qtd: 1 }] }, px(3)));
  certo(`${lado}: ao guardar, o alvo que já cumpriu não volta, e o resto fica`, typeof r !== 'string' && C.fechos(p.id).map((o) => o.preco).join() === `${px(8)}` && C.stops(p.id).length === 1, [r, C.fechos(p.id)]);
  [p, linhas] = abre([{ que: 'stop', preco: px(-3), parte: 0.5 }]); avalia(px(-3)); r = tenta(() => C.porSaidas(p.id, { stop: px(-10), alvo: px(25), partes: linhas }, px(-2))); certo(`${lado}:   nem o stop`, typeof r !== 'string' && !C.stops(p.id).length, [r, C.stops(p.id)]);
}

console.log('Um stop em direto, com o livro já para lá da liquidação');
for (const [lado, px] of lados) for (const parte of [1, 0.5]) {
  limpo({ aster: 1000 }); const p = C.abrirMercado({ moeda: 'SOL', lado, corretora: 'aster', valor: 10000, alav: 50, stop: parte < 1 ? null : px(-0.8), alvo: null, partes: parte < 1 ? [{ que: 'stop', preco: px(-0.8), parte }] : [] }, l100), antes = C.saldo('aster');
  C.avaliar('aster', 'SOL', px(-0.85), agora, livro(px(-3))); const e = L.estado.sim.posicoes[p.id].eventos.at(-1), perdeu = antes - C.saldo('aster') - e.comissao;
  certo(`${lado}: nunca se perde mais do que a margem${parte < 1 ? ', também num parcial' : ''}`, e.pnl < 0 && perdeu <= p.margem * parte + 1e-6, [perdeu, p.margem * parte]);
}

console.log('O funding de quem saiu sem a app ver');
const taxa = 0.0001, taxas = async (c, m, de, ate) => { const r = []; for (let t = Math.floor(de / H) * H + H; t <= ate; t += H) r.push({ t, taxa }); return r; };
// A posição abre, a app fecha-se, o preço passa no stop ao fim de 'saiu' horas e a app volta ao fim de 'dias'. antes: o funding conta-se antes de se verem as velas
async function ausencia(dias, saiu, { antes = false, parcial = false } = {}) {
  limpo({ hyperliquid: 1000 }); const T0 = agora, p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'hyperliquid', valor: 5000, alav: 10, stop: parcial ? null : 95, alvo: null, partes: parcial ? [{ que: 'stop', preco: 95, parte: 0.5 }] : [] }, l100), passo = dias > 3 ? 300000 : 60000, t = (Math.floor((T0 + saiu * H) / passo) * passo) / 1000;
  const v = criarVigia({ pedirVelas: async () => [{ t, o: 100, h: 100, l: 94.9, c: 100 }], livro: async () => null, deFora: async () => 100, confirmar: async () => {}, sincroniza: () => false }), ve = async () => { v.chegou('hyperliquid', 'SOL', 100); await folga(); };
  if (antes) { await v.voltar(); await ve(); } agora = T0 + dias * 24 * H; if (antes) await F.acertarFunding(() => 100, taxas); else await v.voltar();
  agora += 2000; await ve(); agora += 4000; await ve(); for (let i = 0; i < 180; i++) { agora += 60000; await F.acertarFunding(() => 100, taxas); }
  const q = L.estado.sim.posicoes[p.id], e = q.eventos.at(-1); let devia = 0; for (let x = Math.floor(T0 / H) * H + H; x < (q.fechada || agora - 90000); x += H) devia -= taxa * 5000 * (x < e.t ? 1 : parcial ? 0.5 : 0);
  return [e.pnl !== undefined && perto(fundingDe(q), devia, 1e-6), [fundingDe(q), devia]];
}
certo('fora dez dias, e saiu ao segundo: paga o dos dois dias', ...(await ausencia(10, 48))); certo('fora um mês, e saiu ao fim de 25 dias', ...(await ausencia(30, 600)));
certo('se o funding se contar antes de se verem as velas, o de depois da saída não se paga', ...(await ausencia(2, 2, { antes: true }))); certo('  e num stop parcial, a parte que saiu também não', ...(await ausencia(2, 2, { antes: true, parcial: true })));

console.log('O último funding ainda não veio quando a posição fecha');
{ limpo(); const p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 2, stop: null, alvo: null }, l100), T0 = Math.floor(agora / H) * H; agora = T0 + 2 * H + 1000; C.fechar(p.id, 1, l100); const q = () => L.estado.sim.posicoes[p.id];
  C.porFunding(p.id, [{ t: T0 + H, taxa: 0.001 }], 100); certo('só vieram os de antes: ainda não está fechado, e volta-se a perguntar', !q().fundingFeito && q().funding.length === 1, q());
  C.porFunding(p.id, [{ t: T0 + H, taxa: 0.001 }, { t: T0 + 2 * H, taxa: 0.002 }, { t: T0 + 3 * H, taxa: 0.5 }], 100); certo('  quando vem o de depois da saída, sabe-se que já não falta nenhum: contam os dois, e esse não', q().fundingFeito && perto(fundingDe(q()), -3, 1e-9), [q().funding, q().fundingFeito]);
  const feito = JSON.stringify(q()); C.porFunding(p.id, [{ t: T0 + 1.5 * H, taxa: 0.9 }], 100); certo('  e depois disso não se mexe', JSON.stringify(q()) === feito); }

console.log('Ordens');
{ const l = { compras: [[99.5, 1e9]], vendas: [[100.5, 1e9]] }, limite = (lado, preco) => { limpo(); return tenta(() => C.abrirLimite({ moeda: 'SOL', lado, corretora: 'kraken', valor: 500, alav: 2, preco }, l)); };
  certo('uma ordem limite entre quem compra e quem vende fica à espera', limite('long', 100).estado === 'pendente' && limite('short', 100).estado === 'pendente'); const a = limite('long', 100.6), b = limite('short', 99.4); certo('  se já chega ao outro lado, executa logo, ao preço que lá está', perto(a.entrada, 100.5) && perto(b.entrada, 99.5), [a, b]);
  const partes = (...xs) => { limpo(); return tenta(() => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 2, stop: null, alvo: null, partes: xs.map(([que, preco, parte]) => ({ que, preco, parte })) }, l100)); };
  certo('dois stops parciais não fecham mais do que a posição', /stops parciais somam 120/.test(partes(['stop', 95, 0.6], ['stop', 90, 0.6])) && /alvos parciais somam 150/.test(partes(['alvo', 105, 1], ['alvo', 110, 0.5]))); certo('  mas um stop e um alvo de 60 % podem estar os dois', partes(['stop', 95, 0.6], ['alvo', 105, 0.6]).estado === 'aberta');
  limpo(); const o = C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 2, preco: 98 }), antes = structuredClone(o); avalia(97.9); const veio = C.posicoes()[0]; L.porRegisto('ordens', { ...antes, upd: agora + 1 }); agora += 1000; const outra = avalia(97.8);
  certo('uma ordem que já deu posição noutro dispositivo não dá outra, mesmo que aqui ainda esteja à espera', !outra.length && C.posicoes().length === 1 && C.posicoes()[0].qtd === veio.qtd && !C.ordens().length, [outra, C.posicoes(), C.ordens()]);
  limpo(); C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 2, stop: null, alvo: null }, l100); const r0 = C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 2, preco: 98 }), espera = structuredClone(r0); avalia(97.9); const qtd = C.posicoes()[0].qtd; L.porRegisto('ordens', { ...espera, upd: agora + 1 }); agora += 1000; avalia(97.8);
  certo('  nem reforça duas vezes', C.posicoes()[0].qtd === qtd && qtd > 15, [qtd, C.posicoes()[0].qtd]); }
{ limpo(); const p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 2, stop: 90, alvo: null }, l100), a = C.ajustar(p.id, { stop: 91 }, 100), b = C.ajustar(p.id, { stop: 92 }, 100), q = L.estado.sim.posicoes[p.id];
  certo('duas mudanças no mesmo instante: a segunda é mais nova do que a primeira', q.stop === 92 && q.posto === p.posto + 2 && q.upd > a.upd - 1, [p.posto, q.posto]); }

console.log('Refazer um buraco');
{ limpo(); const p = C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 500, alav: 2, stop: 95, alvo: 110 }, l100), t0 = agora, V = (min, o, h, l, c) => ({ t: (t0 + min * 60000) / 1000, o, h, l, c }); agora += 10 * 60000; const era = { desde: t0, ate: agora, ...C.retrato('kraken', 'SOL') }; C.avaliar('kraken', 'SOL', 94, agora, null, true); const saiu = structuredClone(L.estado.sim.posicoes[p.id]);
  agora += 30 * 60000; C.refazerBuraco(era, 'SOL', [V(1, 100, 101, 99, 100), V(5, 100, 100, 96, 96), V(12, 94, 111, 94, 111)], 'kraken'); let q = L.estado.sim.posicoes[p.id];
  certo('o que o preço fez depois de ela sair não conta', q.motivo === 'stop' && q.saida === 94 && q.fechada === saiu.fechada, [q.motivo, q.saida]); C.refazerBuraco(era, 'SOL', [V(1, 100, 101, 99, 100), V(5, 100, 112, 96, 96), V(12, 94, 94, 94, 94)], 'kraken'); q = L.estado.sim.posicoes[p.id]; certo('  o que fez antes, sim', q.motivo === 'alvo' && q.saida === 110, [q.motivo, q.saida]); }

console.log('De quantas em quantas horas se paga');
for (const h of [8, 4, 1]) {
  const base = Math.floor(agora / (8 * H)) * 8 * H, cobrou = Array.from({ length: 24 * 4 / h }, (_, i) => ({ t: base + (i + 1) * h * H, taxa: ((i % 5) - 1.5) * 1e-4 }));
  globalThis.fetch = async () => { const x = cobrou.find((y) => y.t > agora); return { ok: true, status: 200, json: async () => ({ markPrice: '1', lastFundingRate: String(x.taxa), nextFundingTime: x.t }) }; };
  limpo({ aster: 1000 }); agora = base + 5 * 60000; const p = C.abrirMercado({ moeda: `DE${h}`, lado: 'short', corretora: 'aster', valor: 1000, alav: 2, stop: null, alvo: null }, livro(1));
  for (const ate = base + 72 * H + 3 * 60000; agora < ate; agora += 60000) { const px = await K.marcaAgora('aster', `DE${h}`); await F.acertarFunding(() => px); }
  const q = L.estado.sim.posicoes[p.id], pagos = cobrou.filter((x) => x.t > p.aberta && x.t < agora); certo(`Aster, uma moeda que paga de ${h} em ${h} horas: contam os ${pagos.length} pagamentos`, q.funding.length === pagos.length && perto(fundingDe(q), pagos.reduce((s, x) => s + x.taxa * p.qtd, 0), 1e-6), [q.funding.length, fundingDe(q)]);
}
const T = Math.floor(agora / (8 * H)) * 8 * H; let todos;
globalThis.fetch = async (u) => { const q = new URL(u).searchParams, a = Number(q.get('before')), b = Number(q.get('after')); return { ok: true, status: 200, json: async () => ({ data: todos.filter((t) => t > a && t < b).reverse().slice(0, Number(q.get('limit'))).map((t) => ({ fundingTime: String(t), realizedRate: '0.0001' })) }) }; };
{ const f0 = globalThis.fetch, st = globalThis.setTimeout; let aoMesmoTempo = 0, mais = 0, pedidos = 0; globalThis.setTimeout = (f, ms, ...x) => st(f, 0, ...x); globalThis.fetch = async (u) => { pedidos++; mais = Math.max(mais, ++aoMesmoTempo); await new Promise((ok) => st(ok, 1)); aoMesmoTempo--; return f0(u); };
  for (const [dias, h] of [[30, 8], [30, 4], [30, 1], [90, 8], [90, 1]]) { todos = Array.from({ length: (dias * 24) / h }, (_, i) => T + (i + 1) * h * H); pedidos = 0; const r = await K.fundingCobrado('okx', 'OKB', T, T + dias * 24 * H + 60000); certo(`OKX, ${dias} dias fora numa moeda que paga de ${h} em ${h} horas: vêm todos, uma página de cada vez`, r.length === (dias * 24) / h && mais === 1 && pedidos === Math.floor(r.length / 100) + 1, [r.length, mais, pedidos]); }
  globalThis.fetch = f0; globalThis.setTimeout = st; }
const viu = new Map([2, 3, 4, 5].map((h) => [T + h * H, 0.0001])), pede = (deFora) => F.taxasEntre('kraken', 'CSPR', T, T + 5 * H, { cobrado: async () => null, visto: () => viu, deFora }).then((x) => x.length, (e) => e.message);
certo('uma moeda que as outras bolsas não têm, com um buraco: conta o que se viu passar', (await pede(async () => [])) === 4 && (await pede(async () => { throw Object.assign(new Error('400'), { status: 400 }); })) === 4);
certo('  mas se a outra bolsa só não respondeu, volta-se a tentar', (await pede(async () => { throw new Error('sem rede'); })) === 'sem rede');
fim();
