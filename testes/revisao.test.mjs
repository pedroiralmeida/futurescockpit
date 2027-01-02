// O que uma segunda revisão encontrou nas correções de janeiro de 2027: um dispositivo que ainda tem a versão antiga, um reforço a meio de um buraco, uma moeda em que a Aster e a Binance
// andam afastadas, e o que se fica a saber a meio de uma confirmação. Falhavam quase todos na 1.16.5.   node testes/revisao.test.mjs
import { no, passa, salta, praca, preco, github, dispositivo, abrir, livroA, esconder, noBolso, volta, fechar, horas, certa, certo, perto, fim } from './palco.mjs';
const HL = 'hyperliquid', k = `${HL}|SOL`, sol = (x) => ({ moeda: 'SOL', lado: 'long', corretora: HL, valor: 1000, alav: 3, stop: 95, alvo: null, ...x }), pos = (d, p) => d.L.estado.sim.posicoes[p.id], dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const conta = (q) => [q.estado, q.motivo, q.eventos.map((e) => `${horas(e.t)} ${e.motivo || e.tipo} ${e.qtd.toFixed(2)} a ${e.preco.toFixed(2)}`)], semMarcas = (qual) => { praca.falha = (sitio, rota, corpo, d) => d === qual && corpo?.type === 'metaAndAssetCtxs'; };
// Dois dispositivos com a mesma conta, e 3000 $ na Hyperliquid
async function dois() { github.por({ v: 1 }); praca.falha = () => false; preco(100); const pc = await dispositivo('PC'), tel = await dispositivo('telemóvel'); abrir(pc); await passa(5); no(pc, () => pc.L.mudarSaldos({ [HL]: 3000 })); await passa(5); abrir(tel); await passa(10); return [pc, tel]; }
const acabou = (...ds) => { for (const d of ds) fechar(d); }, visto = () => github.dados.sim.vistos?.[k], novoVisto = async () => { const v = visto(); while (visto() === v) await passa(1); }; // de cinco em cinco minutos, diz-se aos outros até quando se viu
// Muda o stop como a 1.16.0 o fazia: põe-lhe uma versão nova (upd), e deixa ficar a hora antiga (posto)
const mudaNaAntiga = (d, p, stop) => no(d, ({ L }) => { const antes = pos(d, p); L.porRegisto('posicoes', { ...antes, stop, upd: L.carimbo(antes) }); L.gravar(); });

console.log('Um dispositivo ainda na versão antiga sobe o stop');
{
  const [pc, tel] = await dois(), p = no(pc, ({ C }) => C.abrirMercado(sol({ stop: 90 }), livroA(100))); await passa(400); preco(95); await passa(40); preco(100); await passa(120); mudaNaAntiga(tel, p, 97); await passa(90);
  certo('o preço de há dois minutos não o dispara', [pc, tel].every((d) => pos(d, p).estado === 'aberta' && pos(d, p).stop === 97), conta(pos(pc, p))); acabou(pc, tel);
}
{
  const [pc, tel] = await dois(), p = no(pc, ({ C }) => C.abrirMercado(sol({ stop: 90 }), livroA(100))); await passa(60); pc.semGitHub = true; no(pc, ({ C }) => C.porSaidas(p.id, { stop: 96, alvo: null, partes: [] }, 100)); await passa(5); mudaNaAntiga(tel, p, 92); await passa(5); pc.semGitHub = false; await passa(40);
  certo('e se os dois o mudarem sem saberem um do outro, fica o último', [pc, tel].every((d) => pos(d, p).stop === 92), [pc, tel].map((d) => pos(d, p).stop)); acabou(pc, tel);
}

console.log('Um reforço a meio do que não se viu');
{
  const [pc, tel] = await dois(), p = no(pc, ({ C }) => C.abrirMercado(sol({ valor: 500, stop: null }), livroA(100))); await passa(20); await noBolso(tel); await passa(400); await novoVisto(); for (const x of [99.2, 99.2, 100.5, 102, 104]) { await passa(25); preco(x); }
  await passa(20); no(pc, ({ C }) => C.abrirMercado(sol({ valor: 10000, alav: 20, stop: null }), livroA(104))); await passa(60); volta(tel); await passa(60); certo('a liquidação que ele traz não se compara com o preço de antes dele', [pc, tel].every((d) => pos(d, p).estado === 'aberta'), conta(pos(tel, p))); acabou(pc, tel);
}
{
  const [pc, tel] = await dois(), p = no(pc, ({ C }) => C.abrirMercado(sol(), livroA(100))); await passa(60); await noBolso(tel); await passa(300); preco(94.9); await passa(60); preco(97); await passa(300); tel.semGitHub = true; semMarcas(tel); volta(tel); await passa(2);
  no(tel, ({ C }) => C.abrirMercado(sol({ stop: null }), livroA(97))); tel.semGitHub = false; await passa(15); praca.falha = () => false; await passa(300); const aberto = [pc, tel].map((d) => pos(d, p));
  certo('o PC saiu no stop, e reforçou-se depois no telemóvel: o que se comprou agora não se vende com o preço de antes', aberto.every((q) => q.estado === 'aberta' && perto(q.qtd, 1000 / 97.0097, 0.01)), conta(aberto[0]));
  await noBolso(tel); esconder(pc, true); await passa(1); pc.parado = true; salta(3 * 3600); preco(94.5); salta(900); preco(98); salta(4 * 3600); pc.semGitHub = tel.semGitHub = true; pc.parado = false; esconder(pc, false); volta(tel); await passa(20); pc.semGitHub = tel.semGitHub = false; await passa(600);
  certo('  e quando o stop se toca outra vez, sai nos dois, ainda que cada um o tenha visto por si', [pc, tel].every((d) => pos(d, p).estado === 'fechada' && pos(d, p).motivo === 'stop'), [pc, tel].map((d) => conta(pos(d, p)))); acabou(pc, tel);
}
{
  const [pc, tel] = await dois(), p = no(pc, ({ C }) => { C.abrirLimite(sol({ valor: 500, preco: 96, stop: null }), livroA(100)); return C.abrirMercado(sol({ stop: 90 }), livroA(100)); }); await passa(60); esconder(pc, true); await passa(310); await novoVisto(); await passa(5);
  pc.semGitHub = true; no(tel, ({ C }) => C.porSaidas(p.id, { stop: 97, alvo: null, partes: [] }, 100)); await passa(8); await noBolso(tel); await passa(40); preco(96.5); await passa(50); preco(100); await passa(60); preco(95.9); await passa(20); preco(100); await passa(90); pc.semGitHub = false; await passa(330);
  esconder(pc, false); await passa(60); const q = pos(pc, p), saiu = q.eventos.filter((e) => e.pnl !== undefined); certo('um stop que se subiu no telemóvel, tocado antes de o PC executar uma ordem limite: sai o que havia nessa altura, e a ordem fica', saiu.length === 1 && perto(saiu[0].qtd, 10, 0.01) && perto(saiu[0].preco, 97, 0.006) && perto(q.qtd, 500 / 96, 0.01), conta(q)); acabou(pc, tel);
}

console.log('Um stop que o PC só fica a conhecer a meio de outra coisa');
for (const [nome, abre, depois] of [['quando ia executar um alvo parcial', { partes: [{ que: 'alvo', preco: 104, parte: 0.5 }] }, async () => { preco(104.3); await passa(40); }], ['quando ia ver as velas de meio minuto sem preços', {}, async (pc) => { semMarcas(pc); await passa(36); praca.falha = () => false; await passa(40); }]]) {
  const maus = []; for (const fase of [0, 4, 9]) { // em alturas diferentes dos quinze segundos a que o PC pergunta o preço
  const [pc, tel] = await dois(); await passa(fase); const p = no(pc, ({ C }) => C.abrirMercado(sol({ stop: 90, ...abre }), livroA(100))); await passa(60); esconder(pc, true); await passa(310); await novoVisto(); await passa(5);
  no(tel, ({ C }) => C.porSaidas(p.id, { stop: 97, alvo: null, partes: C.fechos(p.id).map((o) => ({ id: o.id, que: 'alvo', preco: o.preco, qtd: o.qtd })) }, 100)); await passa(8); await noBolso(tel); await passa(30); preco(96.5); await passa(45); preco(100); await passa(60); await depois(pc); await passa(400);
  if (!(pos(pc, p).estado === 'fechada' && perto(pos(pc, p).eventos.at(-1).preco, 97, 0.006))) maus.push(conta(pos(pc, p))); acabou(pc, tel); }
  certo(`${nome}: o preço já lá tinha passado, e conta`, !maus.length, maus);
}

const so = await dispositivo('telemóvel sozinho'), vigia = abrir(so, { ligar: false }), limpa = (d, saldos) => no(d, ({ L, contas }) => { L.receberTudo(null); L.local.vistos = {}; L.local.visto = 0; L.local.porRefazer = {}; contas.marcas.clear(); L.mudarSaldos(saldos); }); await passa(8);
console.log('Na Aster a moeda está 2 % acima do que está na Binance, e o fim das velas dela vê-se pelas da Binance');
praca.velasAte = (sitio, agora) => (sitio === 'aster' ? agora - 150 : agora);
for (const [lado, px] of [['long', 102], ['short', 98]]) {
  preco(100); praca.so = { aster: () => px }; limpa(so, { aster: 3000 }); const p = no(so, ({ C }) => C.abrirMercado(sol({ lado, corretora: 'aster', stop: px * (lado === 'long' ? 0.985 : 1.015) }), livroA(px))); await passa(60); salta(1800); no(so, () => { so.contas.marcas.clear(); vigia.voltar(); }); await passa(120);
  certo(`um ${lado} com o stop a 1,5 % não sai só por se abrir a app`, pos(so, p).estado === 'aberta', conta(pos(so, p)));
}
praca.so = {}; praca.velasAte = (sitio, agora) => agora; fechar(so);

console.log('As velas voltam a responder enquanto se está a fechar com o preço de agora');
const sv = await dispositivo('só a vigia'), errados = []; for (let bate = 8; bate <= 20; bate++) { // o stop bateu há uma hora. O alvo aparece ao fim de 'bate' segundos, as velas um segundo depois; demoram três, e o livro dois
  limpa(sv, { kraken: 3000 }); let falham = true, px = 100; const p = no(sv, ({ C }) => C.abrirMercado(sol({ corretora: 'kraken', alvo: 110 }), livroA(100))), T = certa() / 1000; no(sv, ({ L }) => { L.local.vistos['kraken|SOL'] = certa(); }); salta(3600);
  const pedirVelas = async (c, m, de, ate) => { const f = falham; await dormir(f ? 300 : 3000); if (f) throw new Error('sem velas'); return [[1200, 94.5, 99], [3600, 99.5, 100]].map(([s, l, c]) => ({ t: Math.floor((T + s) / 60) * 60, o: 100, h: 100, l, c })).filter((v) => v.t >= de - 60 && v.t <= ate); };
  const v = no(sv, ({ V }) => V.criarVigia({ pedirVelas, livro: async () => { await dormir(2000); return null; }, deFora: async () => px, confirmar: async () => {}, sincroniza: () => false })); await no(sv, () => v.voltar());
  for (let s = 0; s < 90; s++) { px = s >= bate && s < bate + 6 ? 110.2 : s < bate ? 100 + Math.min(9, s) : 104; if (s === bate + 1) falham = false; no(sv, () => { v.chegou('kraken', 'SOL', px); if (s % 10 === 0) v.rondar(); }); await passa(1); } await passa(60); if (pos(sv, p).motivo !== 'stop') errados.push([bate, pos(sv, p).motivo]);
}
certo('o que se fez refaz-se na mesma, apareça o alvo no segundo que aparecer', !errados.length, errados);

console.log('Duas janelas do mesmo browser, e o relógio atrasado');
{
  let semVelas = false; preco(100); praca.falha = (sitio, rota, corpo) => semVelas && (/klines$/i.test(rota) || corpo?.type === 'candleSnapshot'); const a = await dispositivo('app instalada'), b = await dispositivo('separador esquecido', { mesmoBrowser: a }); abrir(a, { ligar: false }); await passa(3); no(a, ({ L }) => L.mudarSaldos({ [HL]: 3000 }));
  const p = no(a, ({ C }) => C.abrirMercado(sol({ alvo: 110 }), livroA(100))); await passa(30); abrir(b, { ligar: false }); await passa(10); esconder(b, true); await passa(1); b.parado = true; esconder(a, true); a.parado = true; salta(1800); preco(94.9); salta(600); preco(111); salta(1200); semVelas = true; a.parado = false; esconder(a, false); await passa(25);
  fechar(a); await passa(1); b.parado = false; esconder(b, false); no(b, ({ L }) => L.gravarLocal()); await passa(4); fechar(b); semVelas = false; salta(60); const c = await dispositivo('app instalada, outra vez', { mesmoBrowser: a }); abrir(c, { ligar: false }); await passa(60);
  certo('o que uma deixou por refazer não se perde quando a outra grava', pos(c, p).motivo === 'stop', conta(pos(c, p))); fechar(c);
}
{
  github.por({ v: 1 }); praca.falha = () => false; preco(100); const pc = await dispositivo('PC'), tel = await dispositivo('telemóvel', { adianta: -3600000 }); abrir(pc, { relogio: true }); await passa(6); no(pc, ({ L }) => L.mudarSaldos({ [HL]: 3000 })); await passa(6); abrir(tel, { relogio: true }); await passa(20);
  no(pc, ({ C }) => C.abrirMercado(sol(), livroA(100))); await passa(400); await noBolso(tel); await passa(3600); praca.falha = (sitio, rota, corpo, d) => d === tel && sitio !== 'github'; volta(tel); await passa(3); fechar(tel); praca.falha = () => false; // abriu-se só para saber do PC até quando ele viu
  const outra = await dispositivo('telemóvel, outra vez', { mesmoBrowser: tel, adianta: -3600000 }); outra.semGitHub = true; const v = abrir(outra, { relogio: true }), ate = no(outra, () => v.vistoAte(k)); certo('com o relógio uma hora atrasado, ao abrir ainda se sabe até quando os outros viram', certa() - ate < 400000, [horas(ate), horas(certa())]); acabou(pc, outra);
}

console.log('O funding de uma parte que saiu sem se ver, ao juntar com quem ainda não sabia');
{
  const a = await dispositivo('a'), b = await dispositivo('b'), H = 36e5, devia = (q) => { let s = 0; for (let t = Math.floor(q.aberta / H) * H + H; t <= certa() - 90000; t += H) s -= 1e-4 * 100 * q.eventos.reduce((n, e) => (e.t > t ? n : e.pnl === undefined ? n + e.qtd : n - e.qtd), 0); return s; };
  const paga = (d) => no(d, ({ C }) => { for (const { p, de } of C.fundingPorVer()) { const ts = []; for (let t = Math.floor(de / H) * H + H; t <= certa() - 90000; t += H) ts.push({ t, taxa: 1e-4 }); C.porFunding(p.id, ts, 100); } }), junta = (x, y) => no(x, ({ L }) => L.receber(structuredClone(y.L.estado)));
  const p = no(a, ({ L, C }) => { L.mudarSaldos({ [HL]: 3000 }); return C.abrirMercado(sol({ partes: [{ que: 'stop', preco: 96, parte: 0.5 }] }), livroA(100)); }); junta(b, a); salta(10 * 3600); paga(a); paga(b); no(a, ({ C }) => C.recuperar('SOL', [{ t: Math.floor((certa() - 8 * H) / 6e4) * 60, o: 100, h: 100, l: 95.9, c: 100 }], HL)); junta(a, b); junta(b, a);
  const r = [a, b].map((d) => pos(d, p).funding.reduce((s, x) => s + x[1], 0)); certo('conta só o das moedas que ainda havia', r.every((x) => perto(x, devia(pos(a, p)), 1e-6)), [r, devia(pos(a, p))]);
}
console.log('De manhã, antes de se verem as velas da noite (o GitHub demora oito segundos), já se mexeu num stop ou numa ordem');
{
  const f0 = globalThis.fetch; let lento = 0; globalThis.fetch = async (u, o) => { if (lento && String(u).includes('github')) await dormir(lento); return f0(u, o); };
  for (const [nome, baixo, { stop = 95, limite, muda }, certa_] of [
    ['sobe-se o stop para 97: conta o de 95, que foi tocado de noite', 94, { muda: (d, p) => d.contas.porSaidas(pos(d, p), { stop: 97, alvo: null, partes: [] }) }, (q) => q.estado === 'fechada' && perto(q.saida, 95, 0.004)],
    ['  se de noite não se tocou em nada, fica o novo', 99, { muda: (d, p) => d.contas.porSaidas(pos(d, p), { stop: 97, alvo: null, partes: [] }) }, (q) => q.estado === 'aberta' && q.stop === 97],
    ['cancela-se uma ordem limite a 96 que de noite já tinha executado: conta', 94, { stop: 90, limite: 96, muda: (d) => d.contas.cancelar(d.C.ordens()[0]) }, (q) => q.estado === 'aberta' && perto(q.qtd, 10 + 500 / 96, 0.01)],
  ]) {
    const [so, outro] = await dois(); fechar(outro); const p = no(so, ({ C }) => { const x = C.abrirMercado(sol({ stop }), livroA(100)); if (limite) C.abrirLimite(sol({ valor: 500, preco: limite, stop: null }), livroA(100)); return x; }); await passa(60); await noBolso(so); salta(3600); preco(baixo); salta(1200); preco(100); salta(3600);
    lento = 8000; volta(so); await passa(5); await no(so, () => muda(so, p)); await passa(60); lento = 0; await passa(60); certo(nome, certa_(pos(so, p)), conta(pos(so, p))); acabou(so);
  }
  globalThis.fetch = f0;
}
fim();
