// O que uma terceira revisão encontrou na 1.16.7. As velas da Binance encostadas ao preço da Kraken ou da Aster: com a corretora calada, com a moeda a mexer quando se abre a app, e com a última vela da Aster a
// meio. E um reforço no minuto em que se deixa de olhar, o que fica por refazer, duas janelas, e juntar.   node testes/revisao3.test.mjs
import { no, passa, salta, praca, preco, github, dispositivo, abrir, livroA, esconder, noBolso, volta, fechar, horas, certa, certo, perto, fim } from './palco.mjs';
const HL = 'hyperliquid', sol = (x) => ({ moeda: 'SOL', lado: 'long', corretora: HL, valor: 1000, alav: 3, stop: 95, alvo: null, ...x }), pos = (d, p) => d.L.estado.sim.posicoes[p.id];
const conta = (q) => [q.estado, q.motivo, `${q.qtd.toFixed(2)} moedas`, q.eventos.map((e) => `${horas(e.t)} ${e.motivo || e.tipo} ${e.qtd.toFixed(2)} a ${e.preco.toFixed(2)}`)], limpa = () => { praca.falha = () => false; praca.so = {}; praca.velasAte = (sitio, agora) => agora; mudo = false; preco(100); };
// A Kraken só fala em direto. Calada, a ligação fica aberta e não traz nada.
let mudo = false; globalThis.WebSocket = class {
  constructor(url) { this.readyState = 0; setTimeout(() => { if (this.readyState) return; if (!url.includes('kraken.com/v2')) { this.readyState = 3; this.onclose?.(); return; } this.readyState = 1; this.onopen?.(); }, 100); }
  send(t) { const j = JSON.parse(t), s = j.params?.symbol[0]; if (j.method === 'subscribe' && j.params.channel === 'ticker') this.bate = setInterval(() => { if (!mudo && this.readyState === 1) this.onmessage?.({ data: JSON.stringify({ channel: 'ticker', data: [{ symbol: s, mark: praca.so.kraken?.('SOL', certa() / 1000) ?? praca.caminho('SOL', certa() / 1000) }] }) }); }, 1000); }
  close() { this.readyState = 3; clearInterval(this.bate); }
};
// Uma posição vista dois minutos, e depois a app fecha-se. Devolve quem a abre outra vez.
async function umDia(corretora, px, x) { const a = await dispositivo('telemóvel'); abrir(a, { ligar: false }); await passa(6); no(a, ({ L }) => L.mudarSaldos({ [corretora]: 5000 })); const p = no(a, ({ C }) => C.abrirMercado(sol({ corretora, ...x }), livroA(px))); await passa(125); return { p, a, fecha: () => fechar(a), abre: async () => { const b = await dispositivo('telemóvel, outra vez', { mesmoBrowser: a }); abrir(b, { ligar: false }); return b; } }; }

console.log('A corretora cala-se uns minutos, e o preço não mexe. As velas são as da Binance, onde a moeda está um pouco mais barata ou mais cara');
for (const [corretora, longe, stop, segundos] of [['kraken', 0.03, 0.02, 60], ['kraken', 0.0067, 0.005, 150], ['aster', 0.03, 0.02, 60], ['aster', 0.0067, 0.005, 110], ['kraken', -0.03, -0.02, 60]]) {
  limpa(); const px = 100 * (1 + longe), lado = stop > 0 ? 'long' : 'short'; preco(px); praca.so = { binance: () => 100 }; praca.velasAte = (sitio, agora) => (sitio === 'aster' ? agora - 137 : agora); praca.falha = (sitio, rota) => mudo && rota.endsWith('premiumIndex');
  const { p, a, fecha } = await umDia(corretora, px, { lado, stop: px * (1 - stop) }); mudo = true; await passa(segundos); mudo = false; await passa(120); certo(`${corretora}, ${longe * 100} %, ${segundos} s calada: um ${lado} com o stop a ${Math.abs(stop * 100)} % não sai`, pos(a, p).estado === 'aberta', conta(pos(a, p))); fecha();
}
{ // de manhã as duas andavam a par (foi o que se mediu ao voltar à app), e à tarde já não
  limpa(); praca.so = { binance: () => 100 }; const { p, a, fecha } = await umDia('kraken', 100, { stop: 97 }); await noBolso(a); await passa(300); volta(a); await passa(30); preco(103); await passa(20); no(a, ({ C }) => C.porSaidas(p.id, { stop: 101, alvo: null, partes: [] }, 103)); await passa(125); mudo = true; await passa(60); mudo = false; await passa(60);
  certo('kraken, a par da Binance de manhã e 3 % acima à tarde, 60 s calada: um long com o stop a 2 % não sai', pos(a, p).estado === 'aberta', conta(pos(a, p))); fecha();
}
console.log('Abre-se a app com a moeda a mexer: a Kraken anda afastada da Binance agora, e de noite não andava');
for (const [nome, lado, stop, kr, bi, sai, sempre] of [['a Binance dispara 4 % e a Kraken vai atrás', 'long', 97, 101, 104, false], ['a Kraken sobe 2,5 % sozinha', 'short', 103, 102.5, 100, false], ['andava 3 % afastada desde sempre', 'short', 98.5, 97, 100, false, 97], ['andava 3 % afastada desde sempre, e o stop foi tocado de noite', 'long', 95.5, 97, 100, true, 95]]) {
  limpa(); const r = bi / kr, de = { t: Infinity }, k = (t) => (sempre ? (t >= de.t && t < de.t + 300 ? sempre : kr) : t >= de.t + 7200 ? kr : t >= de.t && t < de.t + 300 ? 99.3 : t >= de.t + 300 && t < de.t + 600 ? 100.7 : 100); praca.so = { kraken: (_, t) => k(t), binance: (_, t) => (sempre ? k(t) * r : t >= de.t + 7200 ? bi : k(t)) };
  const { p, fecha, abre } = await umDia('kraken', sempre ? kr : 100, { lado, stop }); fecha(); salta(3600); de.t = certa() / 1000; salta(7220); const b = await abre(); await passa(60); certo(`${nome}: um ${lado} com o stop a ${stop} ${sai ? 'sai' : 'não sai'}`, (pos(b, p).estado === 'fechada') === sai, conta(pos(b, p))); fechar(b);
}
console.log('A última vela da Aster vem a meio, e a moeda mexeu no resto desse minuto');
for (const [lado, stop, antes, depois] of [['long', 99.5, 101.5, 100.9], ['short', 100.5, 98.5, 99.1]]) {
  limpa(); praca.velasAte = (sitio, agora) => (sitio === 'aster' ? agora - 137 : agora); praca.falha = (sitio, rota) => mudo && rota.endsWith('premiumIndex'); const { p, fecha, abre } = await umDia('aster', 100, { lado, stop, alav: 5 }); fecha(); const as = Math.ceil((certa() / 1000 + 3600) / 60) * 60 + 30;
  salta(as - 130 - certa() / 1000); preco(antes); salta(70); preco(depois); salta(as - certa() / 1000); mudo = true; const b = await abre(); await passa(20); mudo = false; await passa(60); certo(`um ${lado} com o stop a ${stop}, onde o preço nunca foi, não sai`, pos(b, p).estado === 'aberta', conta(pos(b, p))); fechar(b);
}

console.log('Reforça-se, guarda-se logo o telemóvel, e o preço toca no stop ainda nesse minuto');
for (const como of ['uma ordem limite', 'à mão']) for (const lado of ['long', 'short']) {
  limpa(); const s = lado === 'long' ? 1 : -1, P = (x) => 100 + s * (x - 100), { p, a, fecha } = await umDia(HL, 100, { lado, stop: P(95) }), o = { lado, valor: 2000, stop: null }; if (como !== 'à mão') no(a, ({ C }) => C.abrirLimite(sol({ ...o, preco: P(96) }), livroA(100))); await passa(85 - (certa() / 1000) % 60); preco(P(95.9)); await passa(5);
  if (como === 'à mão') no(a, ({ C }) => C.abrirMercado(sol(o), livroA(P(95.9)))); await passa(4); const tinha = pos(a, p).qtd; await noBolso(a); await passa(8); preco(P(94.8)); await passa(8); preco(P(97)); await passa(300); volta(a); await passa(60); certo(`${como}, um ${lado}: sai tudo, também o que se reforçou`, tinha > 25 && pos(a, p).estado === 'fechada', conta(pos(a, p))); fecha();
}

console.log('O que ficou por refazer');
{
  limpa(); praca.falha = (sitio, rota, corpo) => mudo && (/klines$/i.test(rota) || corpo?.type === 'candleSnapshot'); const { p, a, fecha, abre } = await umDia(HL, 100, { alvo: 110 }); fecha(); salta(3600); preco(110.5); salta(600); preco(90); salta(3600); mudo = true; const b = await abre(); await passa(20); const era = pos(b, p).motivo; fechar(b); mudo = false; salta(8 * 86400);
  const c = await dispositivo('telemóvel, oito dias depois', { mesmoBrowser: a }); abrir(c, { ligar: false }); await passa(60); certo('refaz-se na mesma, se a app esteve mais de uma semana fechada', era === 'stop' && pos(c, p).motivo === 'alvo', [era, conta(pos(c, p))]); fechar(c);
}
{
  limpa(); let pedido = 0; praca.falha = (sitio, rota, corpo) => { if (corpo?.type === 'metaAndAssetCtxs') pedido = certa(); return mudo && (/klines$/i.test(rota) || corpo?.type === 'candleSnapshot'); }; const { p, a, fecha } = await umDia(HL, 100, {}); esconder(a, true); a.parado = true; salta(3000); preco(94.9); salta(600); preco(93); salta(1800); mudo = true; a.parado = false; esconder(a, false); await passa(40);
  const n = no(a, ({ C }) => C.abrirMercado(sol({ stop: 90 }), livroA(93))); await passa(1800); for (const x = pedido; pedido === x;) await passa(0.25); preco(89.9); await passa(2); preco(93); await passa(1800); mudo = false; await passa(300); certo('a posição nova, que se esteve sempre a ver, não se vê outra vez pelas velas', perto(pos(a, p).saida, 95, 0.004) && pos(a, n).estado === 'aberta', [conta(pos(a, p)), conta(pos(a, n))]); fecha();
}

console.log('Um stop que o PC só fica a conhecer ao confirmar outra coisa, e o preço mexe enquanto confirma');
{ // na Aster, com o PC minimizado: pergunta o preço de quinze em quinze segundos, e o fim das velas vê-se pelas da Binance
  limpa(); praca.velasAte = (sitio, agora) => (sitio === 'aster' ? agora - 137 : agora); github.por({ v: 1 }); const k = 'aster|SOL', pc = await dispositivo('PC'), tel = await dispositivo('telemóvel'), f0 = globalThis.fetch, visto = () => github.dados.sim.vistos?.[k]; let pedido = 0, lento = 0; praca.falha = (sitio, rota, corpo, d) => { if (d === pc && rota.endsWith('premiumIndex')) pedido = certa(); return false; };
  globalThis.fetch = async (u, o) => { if (lento && String(u).includes('github')) await new Promise((ok) => setTimeout(ok, lento)); return f0(u, o); }; abrir(pc); await passa(5); no(pc, ({ L }) => L.mudarSaldos({ aster: 3000 })); await passa(5); abrir(tel); await passa(10); const p = no(pc, ({ C }) => C.abrirMercado(sol({ corretora: 'aster', stop: 90, partes: [{ que: 'alvo', preco: 104, parte: 0.5 }] }), livroA(100))); await passa(60); esconder(pc, true); await passa(310);
  for (const v = visto(); visto() === v;) await passa(1); await passa(5); no(tel, ({ C }) => C.porSaidas(p.id, { stop: 97, alvo: null, partes: C.fechos(p.id).map((o) => ({ id: o.id, que: 'alvo', preco: o.preco, qtd: o.qtd })) }, 100)); await passa(3); await noBolso(tel); await passa(5); preco(96.5); await passa(16); preco(100); await passa(40); for (const x = pedido; pedido === x;) await passa(0.25); await passa(13);
  lento = 1500; preco(104.3); for (const x = pedido; pedido === x;) await passa(0.25); await passa(0.5); preco(102.6); await passa(30); lento = 0; await passa(400); certo('o preço já lá tinha passado, e conta', pos(pc, p).estado === 'fechada' && perto(pos(pc, p).eventos.at(-1).preco, 97, 0.006), conta(pos(pc, p))); globalThis.fetch = f0; fechar(pc); fechar(tel);
}

console.log('Duas janelas do mesmo browser: fecha-se uma posição numa, no instante em que a outra está a guardar');
{
  limpa(); github.por({ v: 1 }); const a = await dispositivo('app instalada'), b = await dispositivo('separador', { mesmoBrowser: a }); abrir(a); await passa(5); no(a, ({ L }) => L.mudarSaldos({ [HL]: 3000, aster: 3000 })); await passa(5); abrir(b); await passa(20); const [h] = no(a, ({ C }) => [HL, 'aster'].map((corretora) => C.abrirMercado(sol({ corretora, stop: 90 }), livroA(100)))); await passa(400);
  no(a, ({ C }) => C.fechar(h.id, 1, livroA(100))); no(b, ({ L }) => L.gravar('visto')); await passa(30); const g = github.gravou.length; await passa(3600); certo('a outra deixa de a seguir, e não se grava no GitHub a cada preço', ![...b.contas.marcas.keys()].includes(`${HL}|SOL`) && github.gravou.length - g < 40, [[...b.contas.marcas.keys()], github.gravou.length - g]); fechar(a); fechar(b);
}

console.log('Juntar');
{
  const d = await dispositivo('um'), T = certa(), ev = (k, t, x) => ({ k, t: T + t * 1000, preco: 100, comissao: 0.5, ...x }), base = { id: 'p', moeda: 'SOL', lado: 'long', corretora: HL, alav: 5, entrada: 100, stop: 95, alvo: null, aberta: T, comissoes: 0, realizado: 0, margem: 200 }, R = d.R, abre = ev('a', 0, { tipo: 'abrir', qtd: 10 }), mais = ev('b', 60, { tipo: 'reforço', qtd: 20 }), sai = (k, t, qtd, x) => ev(k, t, { tipo: 'fecho', qtd, preco: 95, pnl: -5 * qtd, motivo: 'stop', ...x });
  const pc = { ...base, upd: T + 9e5, qtd: 0, estado: 'fechada', fechada: T + 385e3, eventos: [abre, sai('pc', 385, 10)] }, tel = { ...base, upd: T + 9e5 + 1, qtd: 0, estado: 'fechada', fechada: T + 360e3, eventos: [abre, mais, sai('tel', 360, 30, { estimado: true })] }, q = R.juntarPosicao(pc, tel), outra = R.juntarPosicao(q, { ...tel, eventos: [abre, mais, sai('outro', 360, 30, { estimado: true })] });
  certo('o PC viu sair o que conhecia, e o telemóvel tudo, pelas velas: continua fechada, com um dispositivo ou com dois', [q, outra].every((x) => x.estado === 'fechada' && perto(x.realizado, -150, 1e-9)), [q, outra].map((x) => [x.estado, x.qtd, x.realizado]));
}
fim();
