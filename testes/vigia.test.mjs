// Quem vigia as posições: preços errados da corretora, ligações que caem, a app fechada, dispositivos que mexem ao mesmo tempo. O relógio, as
// velas e as outras bolsas são a fingir.
import { certo, perto, fim } from './base.mjs';
const K = await import('../js/corretoras.js');
K.usarMercados({ corretoras: { kraken: { SOL: { s: 'PF_SOLUSD', lev: 10, mm: 0.05 }, BTC: { s: 'PF_XBTUSD', lev: 10, mm: 0.05 } }, hyperliquid: { SOL: { s: 'SOL', lev: 20, mm: 0.025 }, BTC: { s: 'BTC', lev: 40, mm: 0.0125 } } } });
const L = await import('../js/loja.js'), C = await import('../js/conta.js'), contas = await import('../js/contas.js'), { criarVigia, velasDoBuraco } = await import('../js/vigia.js');
const { moedas } = await import('../js/mercado.js'); for (const m of ['SOL', 'BTC']) moedas.set(m, { moeda: m, px: 100, t: Infinity }); // a lista de moedas que a app já tem
const livro = (m) => ({ compras: [[m * 0.9999, 1e6]], vendas: [[m * 1.0001, 1e6]] });
let agora = 1798400000000; Date.now = () => agora; const passa = (s) => { agora += s * 1000; }, folga = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let ditos = [], pedidas = [], velas = async () => [], fora = null, confirmou = 0;
function novo(x = {}) {
  L.receberTudo(null); L.mudarSaldos({ kraken: 1000, bitstamp: 1000, hyperliquid: 1000 }); L.local.vistos = {}; L.local.visto = 0; contas.marcas.clear(); ditos = []; pedidas = []; velas = async () => []; fora = null; confirmou = 0;
  const v = criarVigia({ contar: (f, s = '') => ditos.push(...f.map((y) => y.que + s)), pedirVelas: async (...a) => { pedidas.push(a); return velas(...a); }, livro: async () => null, deFora: async () => fora, confirmar: async () => { confirmou++; }, sincroniza: () => false, ...x }); return v;
}
const abrir = (x = {}) => C.abrirMercado({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 1000, alav: 5, stop: 95, alvo: 110, ...x }, livro(100)), abertas = () => C.posicoes().length;
const tique = async (v, px, s = 2, c = 'kraken', m = 'SOL') => { passa(s); v.chegou(c, m, px); await folga(); };

console.log('O normal');
let v = novo(); await v.voltar(); abrir(); await tique(v, 100); await tique(v, 97); certo('preço a meio: não faz nada, nem pede velas', abertas() === 1 && !pedidas.length && !ditos.length); await tique(v, 94.9); certo('chega ao stop: confirma com os outros dispositivos e sai', abertas() === 0 && ditos.join() === 'stop' && confirmou >= 1, ditos);
v = novo({ livro: async () => livro(94.7) }); await v.voltar(); abrir(); await tique(v, 100); await tique(v, 94.9); certo('o stop sai ao preço do livro de ordens desse instante', C.historico()[0].saida < 94.7 && C.historico()[0].saida > 94.6, C.historico()[0].saida);

console.log('Preços errados');
v = novo(); await v.voltar(); abrir(); await tique(v, 100); for (const x of [0, NaN, null, -1, Infinity, '94']) await tique(v, x); certo('zeros, vazios e textos: ficam à porta', abertas() === 1 && contas.marca(C.posicoes()[0]) === 100, contas.marca(C.posicoes()[0]));
await tique(v, 90); certo('um salto de 10 % de uma vez não executa logo, nem se mostra', abertas() === 1 && contas.marca(C.posicoes()[0]) === 100); await tique(v, 100.1); certo('  se o preço seguinte for o de antes, era um engano', abertas() === 1 && !ditos.length);
await tique(v, 90); await tique(v, 89.8); certo('  se se repetir, era a sério: o stop sai', abertas() === 0 && ditos.join() === 'stop', ditos);
v = novo(); fora = 100.05; await v.voltar(); abrir(); await tique(v, 100); for (let i = 0; i < 12; i++) await tique(v, 10); certo('dez vezes mais baixo e sempre a repetir-se, mas as outras bolsas dizem que não: não se mexe', abertas() === 1 && v.estranhos.has('kraken|SOL'), [...v.estranhos]);
await tique(v, 100.2); certo('  e quando volta ao normal, continua como se nada fosse', abertas() === 1 && !v.estranhos.size && contas.marca(C.posicoes()[0]) === 100.2);
v = novo(); fora = 61; await v.voltar(); abrir(); await tique(v, 100); await tique(v, 60); await tique(v, 60.2); certo('uma queda enorme que as outras bolsas confirmam: executa', abertas() === 0, ditos);
v = novo(); fora = 100.1; await v.voltar(); abrir(); await tique(v, 100); await tique(v, 88); await tique(v, 88); await tique(v, 88); certo('12 % mais baixo e a repetir-se, mas a outra bolsa diz que não: espera-se', abertas() === 1); await tique(v, 100); certo('  e se voltar ao normal, era um engano', abertas() === 1 && !ditos.length);
for (let i = 0; i < 7; i++) await tique(v, 88); certo('  se durar mais de dez segundos, é o preço dela: o stop dela tinha disparado', abertas() === 0, ditos);
v = novo(); fora = 87.8; await v.voltar(); abrir(); await tique(v, 100); await tique(v, 88); certo('12 % mais baixo, e a outra bolsa confirma', abertas() === 1); await tique(v, 87.9); certo('  executa ao segundo preço', abertas() === 0, ditos);
v = novo(); fora = 85; await v.voltar(); abrir(); await tique(v, 100); await tique(v, 90); await tique(v, 85); certo('a cair aos degraus de 5 %, com a outra bolsa a cair também: não se fica à espera que pare', abertas() === 0, ditos);
v = novo({ deFora: () => new Promise(() => {}) }); await v.voltar(); abrir(); await tique(v, 100); await tique(v, 90, 1); await tique(v, 90, 1); certo('a outra bolsa não responde: espera-se por ela no máximo três segundos', abertas() === 1); await tique(v, 90, 3); certo('  e depois vale o que se repetiu', abertas() === 0, ditos);
v = novo(); fora = null; await v.voltar(); abrir(); await tique(v, 100); await tique(v, 50); await tique(v, 50); certo('  sem outra bolsa a quem perguntar, espera-se mais um pouco', abertas() === 1); for (let i = 0; i < 6; i++) await tique(v, 50.1, 3); certo('  e depois executa', abertas() === 0);

console.log('Buracos');
const min = (t) => Math.floor(t / 60000) * 60, V = (t, o, h, l, c) => ({ t: min(t), o, h, l, c });
v = novo(); await v.voltar(); abrir(); await tique(v, 100); const caiu = agora; velas = async () => [V(caiu + 120000, 100, 101, 94, 99)]; await tique(v, 99.5, 300);
certo('cinco minutos sem preços, e nesse tempo bateu no stop e voltou: conta', abertas() === 0 && C.historico()[0].saida === 95 && /não chegavam preços/.test(ditos[0]), [abertas(), ditos]);
certo('  as velas pedidas são as da corretora dela, desde o último preço', pedidas.length === 1 && pedidas[0][0] === 'kraken' && Math.abs(pedidas[0][2] - caiu / 1000) < 1, pedidas[0]);
v = novo(); await v.voltar(); abrir({ stop: 95 }); abrir({ corretora: 'hyperliquid', stop: 95, alvo: null }); await tique(v, 100); await tique(v, 100, 0, 'hyperliquid'); const morreu = agora; for (let i = 0; i < 40; i++) await tique(v, 100, 15);
velas = async (c) => [V(morreu + 180000, 100, 100, 94, 99)]; await tique(v, 99, 1, 'hyperliquid'); certo('só uma das corretoras deixou de mandar preços: o buraco é visto nela, e só nela', C.posicoes().map((p) => p.corretora).join() === 'kraken' && pedidas.every((x) => x[0] === 'hyperliquid'), [C.posicoes().map((p) => p.corretora), pedidas.map((x) => x[0])]);
// A app fecha e volta a abrir: o que se guardou diz até quando se viu cada uma
v = novo(); await v.voltar(); abrir(); await tique(v, 100); const guardado = structuredClone(L.local.vistos), fechou = agora; passa(3 * 3600); velas = async () => [V(fechou + 3600000, 100, 111, 99, 108), V(fechou + 7200000, 100, 101, 90, 92)];
const v2 = criarVigia({ contar: (f, s = '') => ditos.push(...f.map((y) => y.que + s)), pedirVelas: async (...a) => { pedidas.push(a); return velas(...a); }, livro: async () => null, confirmar: async () => {}, sincroniza: () => false }); contas.marcas.clear(); v2.chegou('kraken', 'SOL', 92); await folga();
certo('ao abrir, antes de confirmar com os outros dispositivos, o preço de agora não fecha nada', abertas() === 1); await v2.voltar(); await tique(v2, 92, 1); certo('app fechada 3 horas: chegou ao alvo antes de cair, e é o alvo que conta', C.historico()[0]?.motivo === 'alvo' && /app esteve fechada/.test(ditos[0]), [C.historico()[0]?.motivo, ditos]); certo('  sabia até quando se tinha visto', guardado['kraken|SOL'] === fechou);
// As velas não vêm
v = novo(); await v.voltar(); abrir(); abrir({ moeda: 'BTC', stop: 95, alvo: null }); await tique(v, 100); await tique(v, 100, 0, 'kraken', 'BTC'); velas = async (c, m) => { if (m === 'SOL') throw new Error('sem velas'); return []; };
passa(300); v.chegou('kraken', 'BTC', 100); await folga(); await tique(v, 94, 1, 'kraken', 'BTC'); certo('as velas de uma moeda não vêm: os stops das outras funcionam na mesma', C.posicoes().map((p) => p.moeda).join() === 'SOL', C.posicoes().map((p) => p.moeda));
for (let i = 0; i < 6; i++) await tique(v, 99, 4); certo('  e insiste, cada vez mais devagar', pedidas.filter((x) => x[1] === 'SOL').length >= 2 && pedidas.filter((x) => x[1] === 'SOL').length <= 4, pedidas.length); await tique(v, 94, 4); certo('  a dela, sem velas, fecha com o preço em direto', abertas() === 0);
// A corretora não manda preço nenhum: vão-se vendo as velas
v = novo(); await v.voltar(); abrir(); velas = async () => [V(agora - 60000, 100, 100.5, 99.5, 100.2)]; passa(60); v.rondar(); await folga(); certo('corretora calada: ao fim de um bocado, vê-se pelas velas', pedidas.length === 1 && contas.marca(C.posicoes()[0]) === 100.2); passa(20); v.rondar(); await folga(); certo('  sem pedir a toda a hora', pedidas.length === 1);
velas = async () => [V(agora, 100, 100, 94, 96)]; passa(60); v.rondar(); await folga(); certo('  e o stop funciona', abertas() === 0, ditos);
// Sem velas, o stop sai com o preço de agora, mas é provisório: quando elas vierem, conta o que elas disserem, também com outra coisa já posta na mesma moeda
for (const [nome, usar] of [['', () => {}], [', com uma posição nova na moeda', () => abrir({ stop: 90, alvo: 120 })], [', com uma ordem à espera na moeda', () => C.abrirLimite({ moeda: 'SOL', lado: 'long', corretora: 'kraken', valor: 300, alav: 3, preco: 80 })]]) {
  v = novo(); await v.voltar(); abrir(); const { id } = C.posicoes()[0], dela = () => C.historico().find((p) => p.id === id); await tique(v, 100); const caiu = agora; velas = async () => { throw new Error('sem velas'); }; passa(300); for (let i = 0; i < 8; i++) await tique(v, 94, 4);
  const antes = dela()?.motivo; usar(); const posto = JSON.stringify([C.posicoes(), C.ordens()]); velas = async (c, m, a) => [V(caiu + 60000, 100, 111, 99, 108), V(caiu + 120000, 108, 108, 94, 94)].filter((x) => x.t >= a - 60); for (let i = 0; i < 60; i++) { await tique(v, 94, 4); if (i % 5 === 0) { v.rondar(); await folga(); } }
  certo(`um stop que saiu sem se saber o que houve antes refaz-se quando as velas vêm${nome}`, antes === 'stop' && dela().motivo === 'alvo' && dela().saida === 110 && !L.local.porRefazer['kraken|SOL'] && JSON.stringify([C.posicoes(), C.ordens()]) === posto, [antes, dela()?.motivo, dela()?.saida, Object.keys(L.local.porRefazer)]);
}
v = novo(); await v.voltar(); abrir(); await tique(v, 100); velas = async () => { throw new Error('sem velas'); }; passa(300); for (let i = 0; i < 8; i++) await tique(v, 94, 4); abrir({ stop: 90, alvo: 120 }); velas = () => new Promise(() => {}); for (let i = 0; i < 30; i++) await tique(v, 94, 3); pedidas.length = 0; v.rondar(); await folga(); const pediu = pedidas.length; pedidas.length = 0; await tique(v, 89.9, 3); await tique(v, 89.8, 3);
certo('  e enquanto as velas não chegam, a posição nova continua a ser vigiada', pediu === 1 && abertas() === 0 && !pedidas.length, [pediu, abertas(), pedidas.length]);
v = novo(); await v.voltar(); abrir(); await tique(v, 100); velas = async () => { throw new Error('sem velas'); }; passa(300); for (let i = 0; i < 8; i++) await tique(v, 94, 4); const ficou = !!L.local.porRefazer['kraken|SOL']; passa(6 * 86400); v.rondar(); await folga(); const ainda = pedidas.length; passa(2 * 86400); v.rondar(); await folga(); passa(600); v.rondar(); await folga();
certo('  e se as velas nunca vierem, ao fim de uma semana desiste-se', ficou && ainda > 0 && !L.local.porRefazer['kraken|SOL'] && pedidas.length === ainda, [ficou, ainda, pedidas.length, L.local.porRefazer]);
// A vela em que se deixou de olhar já se tinha visto em parte, e o preço das velas não é exatamente o do direto: um toque à justa nela não conta
for (const [baixo, alto, motivo] of [[94.97, 101, undefined], [94.9, 101, 'stop'], [99, 110.04, undefined], [99, 110.2, 'alvo']]) {
  v = novo(); await v.voltar(); abrir(); passa(60 - (agora / 1000) % 60 + 20); await tique(v, 100, 0); const fim = agora; velas = async () => [V(fim, 100, alto, baixo, 100), V(fim + 60000, 100, 100.1, 99.9, 100)]; await tique(v, 100, 300);
  certo(`na vela em que se deixou de olhar, de ${baixo} a ${alto}: ${motivo || 'nada'}`, C.historico()[0]?.motivo === motivo, C.historico()[0]?.motivo);
}
// O que outro dispositivo já viu
v = novo(); await v.voltar(); abrir(); L.local.vistos = {}; L.estado.sim.posicoes[C.posicoes()[0].id].aberta = agora - 36e5; L.estado.sim.vistos['kraken|SOL'] = agora - 5000; await tique(v, 100, 1); certo('se outro dispositivo esteve a olhar até agora, não há buraco', !pedidas.length);

console.log('Tudo a falhar ao acaso');
// Um preço a andar ao acaso, visto por quem nunca deixa de olhar (o certo) e pela app, com ela a ser fechada, a ficar sem preços, sem velas e a
// receber preços errados. No fim, tem de ter acontecido o mesmo às posições.
let semente = Number(process.env.SEMENTE || 7); const ao = () => { semente = (semente + 0x6d2b79f5) | 0; let t = Math.imul(semente ^ (semente >>> 15), 1 | semente); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, entre = (a, b) => a + (b - a) * ao(), ciclos = Number(process.env.VOLTAS || 150);
let iguais = 0, duvidas = 0, maus = [], fora_ = { fechou: 0, calada: 0, semVelas: 0, erradas: 0 };
for (let r = 0; r < ciclos; r++) {
  const T0 = agora = 1798400000000 + r * 864e5, passos = 3600, px = [100]; let vol = entre(0.0002, 0.0012);
  for (let i = 1; i < passos; i++) { if (ao() < 0.002) vol = entre(0.0002, 0.0016); px.push(px[i - 1] * (1 + (ao() - 0.5) * 2 * vol + (ao() < 0.0006 ? entre(-0.01, 0.01) : 0))); }
  const lado = ao() < 0.5 ? 'long' : 'short', s = lado === 'long' ? 1 : -1, stop = 100 * (1 - s * entre(0.006, 0.03)), alvo = 100 * (1 + s * entre(0.006, 0.04)), partes = ao() < 0.4 ? [{ que: 'alvo', preco: 100 * (1 + s * entre(0.003, 0.02)), parte: 0.5 }, { que: 'stop', preco: 100 * (1 - s * entre(0.002, 0.005)), parte: 0.3 }] : [];
  const ordem = { moeda: 'SOL', lado, corretora: 'kraken', valor: 1000, alav: 5, stop, alvo, partes }, resumo = () => { const p = Object.values(L.estado.sim.posicoes)[0]; return { p, sim: C.saldo('kraken'), motivos: p.eventos.filter((e) => e.motivo).map((e) => e.motivo) }; };
  // O certo
  let vv = novo(); C.abrirMercado(ordem, livro(100)); let limpo = 0; for (let i = 1; i < passos; i++) { agora = T0 + i * 2000; if (C.posicoes().length) { const antes = L.estado.sim.posicoes[C.posicoes()[0].id].eventos.length; C.avaliar('kraken', 'SOL', px[i]); if (Object.values(L.estado.sim.posicoes)[0].eventos.length > antes) limpo = i; } } const certoFim = resumo();
  // O que a app viu. As velas de um minuto são as do caminho verdadeiro.
  agora = T0; vv = novo(); let falham = false; const minutos = new Map(); px.forEach((p, i) => { const t = Math.floor((T0 + i * 2000) / 60000) * 60, k = minutos.get(t); if (!k) minutos.set(t, { t, o: p, h: p, l: p, c: p, i }); else { k.h = Math.max(k.h, p); k.l = Math.min(k.l, p); k.c = p; } });
  const comecam = new Set(), olhou = [0]; velas = async (c, m, de, ate) => { comecam.add(Math.floor(de / 60)); if (falham) throw new Error('sem velas'); olhou.push((agora - T0) / 2000); const l = []; for (let t = Math.floor(de / 60) * 60; t <= ate; t += 60) { const k = minutos.get(t); if (!k) continue; if (t + 60 > ate) { const x = px.slice(k.i, Math.floor((agora - T0) / 2000) + 1); l.push({ t, o: x[0], h: Math.max(...x), l: Math.min(...x), c: x.at(-1) }); } else l.push(k); } return l; };
  const nasce = () => criarVigia({ contar: () => {}, pedirVelas: velas, livro: async () => null, deFora: async () => px[Math.min(passos - 1, Math.floor((agora - T0) / 2000))], confirmar: async () => {}, sincroniza: () => false });
  let w = nasce(), modo = 'normal', acaba = 0; await w.voltar(); C.abrirMercado(ordem, livro(100));
  for (let i = 1; i < passos; i++) {
    agora = T0 + i * 2000;
    if (i >= acaba) { const x = ao(), sossego = i > passos - 200; if (modo !== 'normal' || sossego || x < 0.985) { if (modo === 'fechada') { contas.marcas.clear(); w = nasce(); w.voltar(); } if (modo !== 'normal') { modo = 'normal'; falham = false; } } else { modo = x < 0.991 ? 'fechada' : x < 0.997 ? 'calada' : 'semVelas'; fora_[modo === 'fechada' ? 'fechou' : modo]++; falham = modo === 'semVelas'; acaba = Math.min(passos - 150, i + Math.floor(entre(5, 700))); } }
    if (modo === 'fechada') continue;
    if (modo === 'normal' || (modo === 'semVelas' && i % 40 > 20)) { w.chegou('kraken', 'SOL', px[i]); olhou.push(i); if (ao() < 0.004) { fora_.erradas++; w.chegou('kraken', 'SOL', px[i] * [0, 0.1, 10, 0.88, 1.13, NaN][Math.floor(ao() * 6)]); } }
    if (i % 5 === 0) w.rondar();
    await folga();
  }
  // Dentro de uma vela não se veem os saltos: um stop por cima do qual o preço saltou conta-se ao preço dele. E um stop parcial pode aparecer
  // à parte, quando em direto o salto levou logo tudo.
  const f = resumo(), so = (m) => m.filter((x) => x !== 'stop parcial').join(), mesmos = so(f.motivos) === so(certoFim.motivos), dif = Math.abs(f.sim - certoFim.sim);
  // Numa vela em que o preço tocou dos dois lados, não se sabe qual foi primeiro: conta-se o pior. É a única diferença que pode haver.
  // Há toques que a vigia deixa passar de propósito: os que calham em menos de 20 segundos sem preço (BURACO); os que passam o nível por menos de 0,05 % na vela em que um
  // buraco começa, porque essa já a tinha visto em parte (ver olharParaTras); e os do minuto em que a posição abriu, que podem ter sido antes (cedo, em recuperar)
  const NIVEL = { stop, alvo, 'alvo parcial': partes[0]?.preco, 'stop parcial': partes[1]?.preco }, curto = (i) => olhou.find((x) => x >= i) > i && (olhou.find((x) => x >= i) - olhou.findLast((x) => x < i)) * 2 <= 20;
  const deProposito = certoFim.p.eventos.some((e) => { const n = NIVEL[e.motivo], k = minutos.get(Math.floor(e.t / 60000) * 60), ponta = (e.motivo?.startsWith('stop') ? s > 0 : s < 0) ? k.l : k.h; return n && (curto((e.t - T0) / 2000) || (k.i === 0 && !olhou.includes((e.t - T0) / 2000)) || (comecam.has(k.t / 60) && Math.abs(ponta / n - 1) < 0.0005)); });
  if (mesmos && dif < 11) iguais++; else if (deProposito || f.sim < certoFim.sim + 6 && f.motivos.length && f.p.eventos.some((e) => e.estimado)) duvidas++; else maus.push({ r, lado, stop, alvo, app: [f.motivos, f.sim], certo: [certoFim.motivos, certoFim.sim] });
}
certo(`${ciclos} posições com a app a falhar de todas as maneiras: acabaram como se nunca se tivesse deixado de olhar (${iguais} iguais, ${duvidas} em que se contou o pior)`, !maus.length && duvidas < ciclos * 0.12, [iguais, duvidas, maus.slice(0, 3), fora_]);

console.log('As velas de um buraco');
const ps = []; const vb = await velasDoBuraco(async (s, a, b) => { ps.push([s, a, b]); return [{ t: a }]; }, 1000, 1000030, 1000030 + 20 * 86400); certo('um buraco grande começa com velas de um minuto e segue com mais largas, sem falhas nem repetições', ps.length === 2 && ps[0][0] === 60 && ps[1][0] > 60 && ps[1][1] % ps[1][0] === 0 && ps[0][2] + 1 === ps[1][1] && vb.length === 2, ps); ps.length = 0; await velasDoBuraco(async (s, a, b) => { ps.push([s, a, b]); return []; }, 1000, 1000030, 1000030 + 3600); certo('um pequeno, só com as de um minuto', ps.length === 1 && ps[0][0] === 60);
// Os pedidos a cada corretora
const pedidos = []; globalThis.fetch = async (u, o = {}) => { pedidos.push([String(u), o.body && JSON.parse(o.body)]); return { ok: true, status: 200, json: async () => { const r = resposta(String(u), o.body && JSON.parse(o.body)); if (r instanceof Error) throw r; return r; } }; }; let resposta = () => ({});
K.usarMercados({ corretoras: { hyperliquid: { PEPE: { s: 'kPEPE', e: 1000, lev: 10, mm: 0.05 } }, okx: { BTC: { s: 'BTC-X', lev: 10, mm: 0.05 } }, aster: { BTC: { s: 'BTCUSDT', lev: 10, mm: 0.05 }, SOL: { s: 'SOLUSDT', lev: 10, mm: 0.05 } }, lighter: { BTC: { s: 'BTC', id: 1, lev: 10, mm: 0.05 } }, bitstamp: { BTC: { s: 'btcusd-perp', lev: 10, mm: 0.05 } }, kraken: { BTC: { s: 'X', lev: 10, mm: 0.05 } } } });
resposta = (u, b) => [{ t: b.req.startTime, o: '0.004', h: '0.005', l: '0.003', c: '0.0045' }]; let r = await K.velasDe('hyperliquid', 'PEPE', 60, 600, 1200); certo('Hyperliquid: por 1 moeda, mesmo quando o mercado é de mil', r.length === 1 && perto(r[0].h, 0.000005) && r[0].t === 600, r[0]);
resposta = (u) => { const q = new URL(u).searchParams, a = Number(q.get('before')) + 1, b = Number(q.get('after')) - 1, l = []; for (let t = Math.ceil(a / 60000) * 60000; t <= b; t += 60000) l.unshift([String(t), '1', '2', '0.5', '1.5', '1']); return { code: '0', data: l.slice(0, 100) }; }; pedidos.length = 0; r = await K.velasDe('okx', 'BTC', 60, 60000, 60000 + 250 * 60); certo('OKX: de cem em cem, por ordem e sem falhas', pedidos.length === 3 && r.length === 251 && r.every((x, i) => x.t === 60000 + i * 60), [pedidos.length, r.length]);
// A mesma vela, como cada uma a diz: as horas em segundos ou em milésimos, os números em texto ou não, e por mil moedas ou por uma
for (const [c, veio, aHora] of [['bitstamp', (t) => ({ data: { ohlc: [{ timestamp: String(t), open: '1', high: '2', low: '0.5', close: '1.5' }] } }), 1], ['hyperliquid', (t) => [{ t: t * 1000, o: '1000', h: '2000', l: '500', c: '1500' }], 1000], ['aster', (t) => [[t * 1000, '1', '2', '0.5', '1.5', '9']], 1000], ['okx', (t) => ({ data: [[String(t * 1000), '1', '2', '0.5', '1.5', '1']] }), 1000], ['lighter', (t) => ({ c: [{ t: t * 1000, o: 1, h: 2, l: 0.5, c: 1.5 }] }), 1000]]) {
  resposta = () => veio(1798400040); pedidos.length = 0; r = await K.velasDe(c, c === 'hyperliquid' ? 'PEPE' : 'BTC', 60, 1798400040, 1798400099); const texto = pedidos.map((x) => x[0] + JSON.stringify(x[1] ?? '')).join();
  certo(`${c}: a vela vem com a hora em segundos e o preço por uma moeda, e pede-se só esse bocado`, JSON.stringify(r) === '[{"t":1798400040,"o":1,"h":2,"l":0.5,"c":1.5}]' && [0, 59].every((s) => [0, 1, -1].some((d) => texto.includes(String((1798400040 + s) * aHora + d)))), [r, texto]);
}
// Um negócio sozinho longe do preço, e um preço que ficou parado antes de uma queda
const { aparar, velasDaPosicao } = await import('../js/vigia.js'), W = (t, o, h, l, c) => ({ t, o, h, l, c }), bolsa = [W(0, 100, 100.4, 99.6, 100), W(60, 100, 100.3, 99.7, 100.1), W(120, 100.1, 100.2, 97, 97.5)];
let ap = aparar([W(0, 100.1, 100.5, 94, 100.1), W(60, 100.1, 108, 99.8, 100.2), W(120, 100.2, 100.3, 96.9, 97.6), W(180, 97.6, 97.7, 90, 97.6)], bolsa); certo('uma ponta que só apareceu numa corretora com pouca gente não dispara um stop', ap[0].l > 99.4 && ap[1].h < 100.7 && perto(ap[2].l, 97 * (100.1 / 100) * 0.998, 0.002) && ap[3].l === 90, ap.map((x) => [x.h, x.l])); certo('  se as duas nem são da mesma moeda, fica como estava', aparar([W(0, 100, 101, 80, 100)], [W(0, 5, 5.1, 4.9, 5)])[0].l === 80);
K.usarMercados({ corretoras: { kraken: { SOL: { s: 'X', lev: 10, mm: 0.05 } }, bitstamp: { SOL: { s: 'solusd-perp', lev: 10, mm: 0.05 } } } }); moedas.set('SOL', { moeda: 'SOL', px: 100, t: Infinity, vista: { s: 'SOLUSDT', e: 1 } }); const b0 = 1798400040; agora = (b0 + 170) * 1000;
const deB = (v) => v.map((x) => [(b0 + x.t) * 1000, x.o, x.h, x.l, x.c, 1, 0, 0, 0, 1]); resposta = (u) => (u.includes('bitstamp') ? { data: { ohlc: [{ timestamp: b0, open: 100, high: 100.4, low: 93, close: 100 }, { timestamp: b0 + 60, open: 100, high: 100.3, low: 99.7, close: 100.1 }, { timestamp: b0 + 120, open: 100.1, high: 100.2, low: 97, close: 97.5 }] } } : deB(bolsa));
r = await velasDaPosicao('bitstamp', 'SOL', b0, b0 + 170, NaN); certo('  com os pedidos verdadeiros também: as da Bitstamp cortadas pelas da Binance', r.length === 3 && r[0].l > 99.3 && r[2].l > 96.7, r.map((x) => x.l));
r = await velasDaPosicao('kraken', 'SOL', b0, b0 + 170, 100.05, b0 + 5); certo('Kraken com o preço parado desde antes da queda: não se puxa a queda para cima por causa dele', r[2].l === 97 && r[2].c === 97.5, r.map((x) => [x.l, x.c])); r = await velasDaPosicao('kraken', 'SOL', b0, b0 + 170, 97.5 * 1.0008); certo('  com o preço de agora, encosta-se a ele', perto(r[2].l, 97 * 1.0008)); r = await velasDaPosicao('kraken', 'SOL', b0, b0 + 170, 100.05, b0 + 5); certo('  e lembra-se da diferença para a próxima', perto(r[2].l, 97 * 1.0008), r[2].l);
certo('a Kraken não dá velas a páginas web', K.loteDeVelas('kraken', 'SOL') === 0 && K.loteDeVelas('bitstamp', 'SOL') === 1000 && K.loteDeVelas('aster', 'NADA') === 0);
console.log('Uma bolsa que só guarda as últimas velas');
// A Hyperliquid só tem as últimas 5000 de cada tamanho. O preço está sempre a 100, menos num minuto, em que desce a 90.
const D = 86400, fimDe = 1798400040 + 13; let furo = 0; const minimo = (a, s) => (furo >= a && furo < a + s ? 90 : 99.9), SEG = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 };
const comHL = (u, b) => { if (b) { const s = SEG[b.req.interval], de = Math.max(Math.ceil(b.req.startTime / 1000 / s) * s, Math.floor(fimDe / s) * s - 4999 * s), l = []; for (let t = de; t * 1000 <= b.req.endTime && l.length < 5000; t += s) l.push({ t: t * 1000, o: 100, h: 100.1, l: minimo(t, s), c: 100 }); return l; }
  const q = new URL(u).searchParams, s = SEG[q.get('interval')], l = []; for (let t = Math.ceil(Number(q.get('startTime')) / 1000 / s) * s; t * 1000 <= Number(q.get('endTime')) && l.length < 1000; t += s) l.push([t * 1000, 100.1, 100.2, minimo(t, s) * 1.001, 100.1, 1, 0, 0, 0, 1]); return l; };
K.usarMercados({ corretoras: { hyperliquid: { SOL: { s: 'SOL', lev: 20, mm: 0.025 }, HYPE: { s: 'HYPE', lev: 10, mm: 0.05 } } } }); moedas.set('HYPE', { moeda: 'HYPE', px: 100, t: Infinity, hyperliquid: { s: 'HYPE', e: 1 } }); resposta = comHL; agora = fimDe * 1000;
let furos = [], tortas = []; for (const dias of [0.1, 3, 3.6, 4.1, 10, 19, 30, 55, 100, 230]) for (const depois of [70, 7000, dias * D / 2, dias * D - 200]) {
  const de = fimDe - Math.round(dias * D) + 17; furo = de + depois; const x = await velasDaPosicao('hyperliquid', 'SOL', de, fimDe, 100);
  if (!x.some((y) => y.t >= de && y.l < 95)) furos.push([dias, depois]); if (x.some((y, i) => i && y.t <= x[i - 1].t) || x[0].t > de + 60) tortas.push([dias, x[0].t - de]);
}
certo('ausências de 2 horas a 8 meses: uma descida de um minuto vê-se sempre, calhe onde calhar', !furos.length, furos); certo('  e as velas vêm por ordem, a começar na altura certa', !tortas.length, tortas);
furos = []; for (const dias of [3.6, 4.1, 19, 55, 230]) for (const depois of [7000, dias * D / 2]) { const de = fimDe - Math.round(dias * D) + 17; furo = de + Math.max(depois, 4 * 3600); const x = await velasDaPosicao('hyperliquid', 'HYPE', de, fimDe, 100); if (!x.some((y) => y.l < 95) || x[0].t > de) furos.push([dias, depois, x[0].t - de]); }
certo('  mesmo quando a moeda só existe lá', !furos.length, furos);
fim();
