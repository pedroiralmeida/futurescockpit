// O telemóvel e o PC com as mesmas posições, e a app a abrir quando as velas não vêm ou vêm atrasadas: o que um dispositivo muda não se pode perder, e o que aconteceu ao preço tem de
// contar, esteja quem estiver a olhar. Nasceram da revisão de janeiro de 2027: falhavam quase todos.   node testes/dispositivos.test.mjs
import { no, passa, salta, praca, preco, rede, acontece, github, dispositivo, abrir, naLista, livroA, esconder, noBolso, volta, fechar, horas, certa, certo, perto, fim, MERCADOS } from './palco.mjs';
const HL = 'hyperliquid', k = `${HL}|SOL`, sol = (x) => ({ moeda: 'SOL', lado: 'long', corretora: HL, valor: 1000, alav: 5, stop: 95, alvo: null, ...x });
const posicao = (d, p) => d.L.estado.sim.posicoes[p.id], saiu = (p, motivo, px) => p.estado === 'fechada' && p.motivo === motivo && perto(p.saida, px, 0.004), limpa = (d) => no(d, ({ L, contas }) => { L.receberTudo(null); L.local.vistos = {}; L.local.visto = 0; L.local.porRefazer = {}; contas.marcas.clear(); d.ditos.length = 0; });
let pc = await dispositivo('PC', { adianta: -3600000 }), tel = await dispositivo('telemóvel');

console.log('O relógio do PC está atrasado uma hora, e acerta-se com a app aberta');
abrir(pc, { relogio: true }); await passa(6); no(pc, () => pc.L.mudarSaldos({ [HL]: 9000 })); await passa(5); abrir(tel, { relogio: true }); await passa(6);
let p = no(pc, ({ C }) => C.abrirMercado(sol(), livroA(100))); await passa(330); pc.adianta = 0; await passa(25);
certo('ninguém viu o preço de daqui a uma hora', posicao(pc, p).estado === 'aberta' && Math.max(pc.L.estado.sim.vistos[k], github.dados.sim.vistos[k]) < certa() + 60000, [pc.L.estado.sim.vistos[k], github.dados.sim.vistos[k]].map(horas));
await passa(60); esconder(pc, true); pc.parado = true; await noBolso(tel); await passa(600); preco(94); await passa(40); preco(97); await passa(600); volta(tel); await passa(120);
certo('  e um stop tocado dentro dessa hora, com a app fechada nos dois, conta ao abrir', saiu(posicao(tel, p), 'stop', 94.9), posicao(tel, p).estado); fechar(pc); fechar(tel); github.por({ v: 1 });

// Cada caso começa com a app aberta nos dois, sem posições. Acaba com tudo fechado.
pc = await dispositivo('PC'); tel = await dispositivo('telemóvel'); preco(100); abrir(pc); await passa(5); no(pc, () => pc.L.mudarSaldos({ [HL]: 9000 })); await passa(5); abrir(tel); await passa(5);
async function comeca(px = 100) { preco(px); pc.semRede = tel.semRede = false; for (const d of [pc, tel]) { if (d.parado) volta(d); esconder(d, false); } await passa(40); pc.ditos.length = tel.ditos.length = 0; }
async function acaba() { no(pc, ({ C }) => { for (const x of C.ordens()) C.cancelar(x.id); for (const x of C.posicoes()) C.fechar(x.id, 1, livroA(97)); }); await passa(30); }

console.log('Muda-se no telemóvel, e é o PC que está a ver o preço');
for (const [nome, { muda, falha, conta }] of Object.entries({
  'um stop afastado não fecha a posição no PC, em direto': { muda: (d, p) => d.C.porSaidas(p.id, { stop: 90, alvo: null, partes: [] }, 97), conta: (x) => x.estado === 'aberta' && x.stop === 90 },
  '  nem quando o PC perde uns preços e vai ver às velas': { falha: true, muda: (d, p) => d.C.porSaidas(p.id, { stop: 90, alvo: null, partes: [] }, 97), conta: (x) => x.estado === 'aberta' && x.stop === 90 },
  'uma ordem que se cancelou também não entra pelas velas': { falha: true, muda: (d, p, o) => d.C.cancelar(o.id), conta: (x) => x.estado === 'aberta' && x.eventos.length === 1 },
})) {
  const comOrdem = nome.includes('ordem'); await comeca(); const [x, o] = no(pc, ({ C }) => [C.abrirMercado(sol({ stop: comOrdem ? 88 : 95 }), livroA(100)), comOrdem && C.abrirLimite(sol({ valor: 500, preco: 95, stop: null }), livroA(100))]);
  preco(97); await passa(100); esconder(pc, true); await passa(20); pc.semGitHub = true; no(tel, () => muda(tel, x, o)); await passa(10); await noBolso(tel); await passa(40); // minimizado, o PC só sincroniza de cinco em cinco minutos: aqui ainda não soube
  praca.falha = (sitio, rota, corpo, d) => falha && d === pc && corpo?.type === 'metaAndAssetCtxs'; await passa(12); if (!falha) pc.semGitHub = false; preco(94.5); await passa(12); preco(97); await passa(4); pc.semGitHub = false; praca.falha = () => false; await passa(120);
  esconder(pc, false); volta(tel); await passa(30); certo(nome, conta(posicao(pc, x)) && conta(posicao(tel, x)), [posicao(pc, x).estado, posicao(pc, x).motivo, posicao(pc, x).stop, pc.ditos]); await acaba();
}
const sobe = (d, p) => d.C.porSaidas(p.id, { stop: 95, alvo: null, partes: [] }, 100);
for (const [nome, { muda, semRede, demora = 600, conta }] of Object.entries({
  'um stop que se subiu no telemóvel, antes de o PC saber: o preço vai lá, e conta': { muda: sobe, conta: (x) => x.estado === 'fechada' && x.motivo === 'stop' },
  '  e uma ordem limite que lá se pôs também': { muda: (d) => d.C.abrirLimite(sol({ valor: 500, preco: 95, stop: null }), livroA(100)), conta: (x) => x.eventos.length === 2 },
  '  e um stop que se subiu sem rede, com o telemóvel duas horas no bolso': { muda: sobe, semRede: true, demora: 7200, conta: (x) => x.estado === 'fechada' && x.motivo === 'stop' },
})) {
  await comeca(); const x = no(pc, ({ C }) => C.abrirMercado(sol({ stop: 90 }), livroA(100))); await passa(60); esconder(pc, true); await passa(310); if (semRede) rede(tel, false); no(tel, () => muda(tel, x)); await passa(8); await noBolso(tel);
  await passa(40); preco(94.5); await passa(45); preco(97); await passa(demora); tel.semRede = false; volta(tel); if (semRede) acontece(tel, 'online'); await passa(60); esconder(pc, false); await passa(60);
  certo(nome, conta(posicao(pc, x)) && conta(posicao(tel, x)), [posicao(pc, x).estado, posicao(tel, x).estado, posicao(tel, x).eventos.length]); await acaba();
}

console.log('Muda-se no telemóvel sem rede, e a seguir o PC executa outra coisa na mesma posição');
const partes = (d, p) => [...d.C.fechos(p.id), ...d.C.stops(p.id)].map((o) => ({ id: o.id, que: o.tipo === 'fecho' ? 'alvo' : 'stop', preco: o.preco, qtd: o.qtd })), stop98 = { muda: (d, p) => d.C.porSaidas(p.id, { stop: 98, alvo: null, partes: partes(d, p) }, 101), ver: (s, p) => s.posicoes[p.id].stop, quer: 98 };
for (const [nome, { abre = {}, limite, vai, muda, ver, quer }] of Object.entries({
  'o stop novo fica, mesmo que um alvo parcial execute depois': { ...stop98, abre: { partes: [{ que: 'alvo', preco: 104, parte: 0.5 }] }, vai: 104.2 },
  '  e com um reforço também': { ...stop98, limite: 99, vai: 98.9 },
  'o preço novo de um alvo parcial fica, mesmo que um stop parcial execute depois': { abre: { partes: [{ que: 'alvo', preco: 104, parte: 0.5 }, { que: 'alvo', preco: 108, parte: 0.5 }, { que: 'stop', preco: 99, parte: 0.25 }] }, vai: 98.9, muda: (d, p) => d.C.mudarSaida(d.C.fechos(p.id).find((o) => o.preco === 108).id, 112, 101), ver: (s, p) => Object.values(s.ordens).filter((o) => o.pid === p.id && o.estado === 'fecho').map((o) => o.preco).sort().join(), quer: '104,112' },
})) {
  await comeca(); const x = no(pc, ({ C }) => { const x = C.abrirMercado(sol(abre), livroA(100)); if (limite) C.abrirLimite(sol({ valor: 500, preco: limite, stop: null }), livroA(100)); return x; }); preco(101); await passa(60); rede(tel, false); await passa(30);
  no(tel, () => muda(tel, x)); await passa(300); preco(vai); await passa(40); preco(101); await passa(300); rede(tel, true); await passa(40); const r = [pc, tel].map((d) => ver(d.L.estado.sim, x)); certo(nome, r.every((y) => y === quer) && pc.ditos.length === 1, [r, pc.ditos]); await acaba();
}
for (const d of [pc, tel]) { fechar(d); }

console.log('Abre-se a app, e as velas do que não se viu falham dez segundos');
const so = await dispositivo('telemóvel sozinho'), vigia = abrir(so, { ligar: false }); await passa(8); let semVelas = false;
praca.falha = (sitio, rota, corpo) => semVelas && (/klines$/i.test(rota) || corpo?.type === 'candleSnapshot');
const reabre = () => no(so, () => { so.contas.marcas.clear(); vigia.voltar(); });
for (const [nome, { caminho, motivo, saida, outra }] of Object.entries({
  'bateu no stop há uma hora, e o preço está muito mais abaixo: saiu no stop': { caminho: [[60, 94.9], [70, 86]], motivo: 'stop', saida: 95 },
  'chegou ao alvo há uma hora, e agora está para lá do stop: foi um ganho': { caminho: [[60, 110.5], [70, 90]], motivo: 'alvo', saida: 110 },
  'bateu no stop há uma hora, e agora está para lá do alvo: foi uma perda': { caminho: [[60, 94.9], [70, 111]], motivo: 'stop', saida: 95 },
  '  também se a app se fechar antes de elas voltarem, e só se abrir dez minutos depois': { caminho: [[60, 94.9], [70, 111]], motivo: 'stop', saida: 95, outra: true },
})) {
  preco(100); limpa(so); const x = no(so, ({ L, C }) => { L.mudarSaldos({ [HL]: 1000 }); return C.abrirMercado(sol({ alvo: 110 }), livroA(100)); }); await passa(60); let t = 0; for (const [quando, px] of caminho) { salta((quando - t) * 60); t = quando; preco(px); } salta((120 - t) * 60);
  semVelas = true; reabre(); await passa(10); semVelas = false; if (outra) { salta(600); reabre(); } await passa(120); certo(nome, saiu(posicao(so, x), motivo, saida) && no(so, ({ C }) => C.posicoes().length) === 0, [posicao(so, x).motivo, posicao(so, x).saida, so.ditos]);
}

console.log('As velas da Aster vêm com dois minutos e meio de atraso');
praca.velasAte = (sitio, agora) => (sitio === 'aster' ? agora - 150 : agora);
for (const [corretora, toque] of [[HL, 480], ['aster', 300], ['aster', 480], ['aster', 510]]) {
  limpa(so); const ini = certa() / 1000; praca.caminho = (_, t) => { const x = t - ini; return x < 5 ? 100 : x >= toque && x < toque + 20 ? 94 : 97; }; const x = no(so, ({ L, C }) => { L.mudarSaldos({ [corretora]: 1000 }); return C.abrirMercado(sol({ corretora }), livroA(100)); });
  await passa(40); salta(540); reabre(); await passa(600); const q = posicao(so, x); certo(`${corretora}: o stop tocado ${580 - toque} segundos antes de se abrir a app conta`, q.estado === 'fechada' && q.motivo === 'stop' && q.saida > 93.9 && q.saida < 95.1, [q.estado, q.saida]);
}
praca.velasAte = (sitio, agora) => agora;

console.log('Uma corretora passa a dar um preço que não é o de mais ninguém');
for (const [corretora, mau, segundos, lado] of [['aster', 10, 30, 'long'], ['aster', 1000, 150, 'long'], ['aster', 1000, 30, 'short'], [HL, 10, 150, 'long']]) {
  praca.so = {}; preco(100); limpa(so); const s = lado === 'long' ? 1 : -1, x = no(so, ({ L, C }) => { L.mudarSaldos({ [corretora]: 1000 }); return C.abrirMercado(sol({ corretora, lado, stop: 100 - 5 * s, alvo: 100 + 10 * s }), livroA(100)); }); await passa(60);
  const de = certa() / 1000; praca.so = { [corretora]: (m, t) => (t >= de && t < de + segundos ? mau : 100) }; await passa(segundos + 90); certo(`${corretora}, ${lado}: a ${mau} durante ${segundos} segundos, com as outras a 100: a posição fica como estava`, posicao(so, x).estado === 'aberta', [posicao(so, x).motivo, so.ditos]);
}
praca.so = {}; preco(100); limpa(so); p = no(so, ({ L, C }) => { L.mudarSaldos({ aster: 1000 }); return C.abrirMercado(sol({ corretora: 'aster', alav: 2, stop: 70 }), livroA(100)); }); await passa(60); praca.falha = (sitio, rota) => sitio === 'asterdex' && rota.endsWith('premiumIndex'); await passa(20); preco(60); await passa(60); preco(95); await passa(30); praca.falha = () => false; await passa(90);
certo('uma queda de 40 % que as outras também tiveram, enquanto não chegavam preços: o stop conta', posicao(so, p).estado === 'fechada', posicao(so, p).estado); limpa(so);

console.log('Uma moeda com posição aberta sai da lista da corretora');
{
  const sai = no(so, ({ L, C }) => { L.mudarSaldos({ [HL]: 2000 }); return [C.abrirMercado(sol(), livroA(100)), C.abrirMercado(sol({ moeda: 'BTC', stop: 90 }), livroA(100))]; }), sem = structuredClone(MERCADOS); await passa(30); for (const m of ['SOL', 'BTC']) delete sem.corretoras[HL][m];
  no(so, () => { so.K.usarMercados(sem); so.contas.marcas.clear(); so.vigiar(); vigia.voltar(); }); await passa(60); preco(94); await passa(120); certo('o stop continua a contar, pelas velas da bolsa do gráfico', saiu(posicao(so, sai[0]), 'stop', 94.9), [posicao(so, sai[0]).estado, posicao(so, sai[0]).saida]);
  await no(so, () => so.contas.fechar(posicao(so, sai[1]), 1)); await passa(5); certo('  e fecha-se à mão, ao último preço', posicao(so, sai[1]).estado === 'fechada' && perto(posicao(so, sai[1]).saida, 94, 0.01), posicao(so, sai[1]).saida); no(so, () => so.K.usarMercados(MERCADOS)); limpa(so); await passa(5);
}

console.log('Kraken: fechar e reabrir a mesma moeda uma hora depois');
// Faz o que a verdadeira faz: um preço por segundo, e o livro inteiro uns 400 ms depois de pedido. O que já vinha a caminho quando se larga a moeda chega na mesma.
const REDE = 40, px = (s) => praca.caminho(s === 'PF_XBTUSD' ? 'BTC' : 'SOL', certa() / 1000), nivel = (x) => [{ price: x, qty: 1e6 }];
globalThis.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 0; this.quer = new Map(); setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.onopen?.(); this.bate = setInterval(() => this.manda({ channel: 'heartbeat' }), 1000); }, 3 * REDE); }
  send(t) { const j = JSON.parse(t); for (const s of j.params.symbol) setTimeout(() => this.servidor(j.method, `${j.params.channel}|${s}`), REDE); }
  manda(j) { const d = JSON.stringify(j); setTimeout(() => { if (this.readyState === 1) this.onmessage?.({ data: d }); }, REDE); }
  servidor(m, q) { clearInterval(this.quer.get(q)); clearTimeout(this.quer.get(q)); this.quer.delete(q); if (m !== 'subscribe' || this.readyState !== 1) return;
    const [c, s] = q.split('|'), mark = () => this.manda({ channel: 'ticker', type: 'update', data: [{ symbol: s, mark: px(s) }] }), livro = () => this.manda({ channel: 'book', type: 'snapshot', data: [{ symbol: s, bids: nivel(px(s) * 0.9999), asks: nivel(px(s) * 1.0001) }] });
    if (c === 'ticker') { mark(); this.quer.set(q, setInterval(mark, 999)); } else this.quer.set(q, setTimeout(() => { livro(); this.quer.set(q, setInterval(livro, 250)); }, 350)); }
  close() { this.readyState = 3; clearInterval(this.bate); for (const x of this.quer.values()) { clearInterval(x); clearTimeout(x); } }
};
const espera = async (f, s = 4) => { const x = no(so, f); await passa(s); return x; }, N = 24; no(so, () => so.L.mudarSaldos({ kraken: 5000 })); await passa(8); let sozinhas = 0;
for (let i = 0; i < N; i++) { // largada em alturas diferentes do segundo, para apanhar um preço a caminho
  let muda = Infinity; praca.caminho = (c, t) => (c === 'BTC' ? 50000 : t >= muda ? 110 : 107); naLista(so, 107); const larga = no(so, () => so.K.seguirLivro('kraken', 'SOL', () => {})); await passa(3);
  const a = await espera(() => so.contas.abrir(sol({ corretora: 'kraken', stop: 100 }))); await passa(20 + (i + 0.5) / N); await espera(() => so.contas.fechar(a, 1)); await passa(56); muda = certa() / 1000; naLista(so, 110); await passa(3540);
  const b = await espera(() => so.contas.abrir(sol({ corretora: 'kraken', stop: 108 })), 6); if (posicao(so, b).estado !== 'aberta') sozinhas++; else await espera(() => so.contas.fechar(posicao(so, b), 1)); no(so, larga); await passa(5);
}
certo('o preço de há uma hora não faz saltar o stop da nova', !sozinhas, `${sozinhas} em ${N} fecharam sozinhas mal abriram`);
fim();
