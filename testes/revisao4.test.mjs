// O que uma quarta revisão encontrou na 1.16.9. O que se guarda quando se mexe num stop antes de se verem as velas: outro dispositivo já o podia ter afastado, e o preço pode ter lá passado só depois.
// A Kraken sempre afastada da Binance, com outro dispositivo a ver a moeda por último. E o funding da OKX com uma página vazia.   node testes/revisao4.test.mjs
import { no, passa, salta, praca, preco, github, dispositivo, abrir, livroA, noBolso, volta, rede, fechar, horas, certa, certo, perto, fim } from './palco.mjs';
const HL = 'hyperliquid', sol = (x) => ({ moeda: 'SOL', lado: 'long', corretora: HL, valor: 1000, alav: 3, stop: 95, alvo: null, ...x }), pos = (d, p) => d.L.estado.sim.posicoes[p.id], f0 = globalThis.fetch;
const conta = (q) => [q.estado, q.motivo, `stop ${q.stop}`, `${q.qtd.toFixed(2)} moedas`, q.eventos.map((e) => `${horas(e.t)} ${e.motivo || e.tipo} ${e.qtd.toFixed(2)} a ${e.preco.toFixed(2)}`)];
let lento = 0, semVelas = false; globalThis.fetch = async (u, o) => { if (lento && String(u).includes('github')) await new Promise((ok) => setTimeout(ok, lento)); return f0(u, o); };
const limpa = () => { lento = 0; semVelas = false; praca.so = {}; praca.falha = (sitio, rota, corpo) => semVelas && (/klines$/i.test(rota) || corpo?.type === 'candleSnapshot'); github.por({ v: 1 }); preco(100); };
async function um(nome, saldo = { [HL]: 5000 }) { const d = await dispositivo(nome); abrir(d); await passa(5); no(d, ({ L }) => L.mudarSaldos(saldo)); await passa(5); return d; }

console.log('O PC muda uma coisa, e só depois o preço passa pelo sítio de antes. Abre-se o telemóvel, e mexe-se noutra antes de o GitHub responder');
const afasta = ({ contas }, p) => contas.porSaidas(p, { stop: 90, alvo: null, partes: [] }), cancela = (px) => ({ C, contas }) => contas.cancelar(C.ordens().find((o) => o.preco === px)), poeAlvo = (stop) => ({ contas }, p) => contas.porSaidas(p, { stop, alvo: 110, partes: [] });
for (const [nome, stop, limite, noPC, noTel] of [['o stop que o PC afastou, e no telemóvel cancela-se uma ordem', 95, 80, afasta, cancela(80)], ['o stop que o PC afastou, e no telemóvel põe-se um alvo', 95, 80, afasta, poeAlvo(95)], ['a ordem que o PC cancelou, e no telemóvel põe-se um alvo', 90, 96, cancela(96), poeAlvo(90)]]) {
  limpa(); const pc = await um('PC'), tel = await dispositivo('telemóvel'); abrir(tel); await passa(10); const p = no(pc, ({ C }) => { const x = C.abrirMercado(sol({ stop }), livroA(100)); C.abrirLimite(sol({ valor: 2000, preco: limite, stop: null }), livroA(100)); return x; });
  await passa(330); await noBolso(tel); await passa(600); no(pc, (d) => noPC(d, pos(d, p))); await passa(600); preco(94.5); await passa(180); preco(98); await passa(300); lento = 4000; volta(tel); await passa(2); no(tel, (d) => noTel(d, pos(d, p))); await passa(30); lento = 0; await passa(120);
  certo(`${nome}: não conta`, [pc, tel].every((d) => pos(d, p).estado === 'aberta' && perto(pos(d, p).qtd, 10, 0.01)), [pc, tel].map((d) => conta(pos(d, p)))); fechar(pc); fechar(tel);
}

{ // no PC fecha-se a posição e abre-se outra, que uma ordem limite reforça; no telemóvel, sem rede, ainda se vê a antiga
  limpa(); const pc = await um('PC'), tel = await dispositivo('telemóvel'); abrir(tel); await passa(10); const x = no(pc, ({ C }) => { const p = C.abrirMercado(sol({ stop: 80 }), livroA(100)); C.abrirLimite(sol({ valor: 2000, preco: 96, stop: null }), livroA(100)); return p; }); await passa(330); await noBolso(tel); await passa(600);
  no(pc, ({ C }) => C.fechar(x.id, 1, livroA(100))); await passa(60); const y = no(pc, ({ C }) => C.abrirMercado(sol({ valor: 500, stop: 82 }), livroA(100))); await passa(600); preco(95.5); await passa(200); preco(98); await passa(300); rede(tel, false); volta(tel); await passa(20); await no(tel, ({ contas }) => contas.porSaidas(pos(tel, x), { stop: 80, alvo: 120, partes: [] })); await passa(600); rede(tel, true); await passa(200);
  certo('a posição que o PC fechou não volta a abrir, e a nova fica com o que tinha', [pc, tel].every((d) => pos(d, x).estado === 'fechada' && perto(pos(d, y).qtd, 5 + 2000 / 96, 0.01)), [pc, tel].map((d) => [conta(pos(d, x)), conta(pos(d, y))])); fechar(pc); fechar(tel);
}

{ // o PC, sem rede, sobe o stop para 97; o telemóvel, que só conhecia os 90, fecha mais tarde a 90, pelas velas; e no PC ainda se mexe outra vez antes de a rede voltar
  limpa(); const pc = await um('PC'), tel = await dispositivo('telemóvel'); abrir(tel); await passa(10); const p = no(pc, ({ C }) => C.abrirMercado(sol({ stop: 90 }), livroA(100))), sobe = (stop) => no(pc, ({ contas }) => contas.porSaidas(pos(pc, p), { stop, alvo: null, partes: [] })); await passa(330); await noBolso(tel); rede(pc, false); await passa(60);
  await sobe(97); await passa(300); preco(96.5); await passa(130); preco(98); await passa(200); preco(89.5); await passa(130); preco(95); await passa(200); volta(tel); await passa(60); await sobe(93); await passa(60); rede(pc, true); await passa(200);
  certo('o que se pôs sem rede também conta: sai a 97, que foi primeiro', [pc, tel].every((d) => pos(d, p).estado === 'fechada' && perto(pos(d, p).saida, 97, 0.01)), [pc, tel].map((d) => conta(pos(d, p)))); fechar(pc); fechar(tel);
}

console.log('Afasta-se o stop, e é só depois, ainda nesse minuto, que o preço passa pelo sítio de antes');
for (const que of ['o stop', 'uma ordem limite', 'um alvo parcial']) {
  limpa(); const d = await um('telemóvel'), P = (x) => (que === 'um alvo parcial' ? 200 - x : x), p = no(d, ({ C }) => { const x = C.abrirMercado(sol({ stop: que === 'o stop' ? 95 : 88, partes: que === 'um alvo parcial' ? [{ que: 'alvo', preco: 105, parte: 0.5 }] : [] }), livroA(100)); if (que === 'uma ordem limite') C.abrirLimite(sol({ valor: 2000, preco: 95, stop: null }), livroA(100)); return x; });
  await passa(330); await noBolso(d); salta(1200); preco(P(95.6)); salta(1200); salta(64 - (certa() / 1000) % 60); semVelas = true; volta(d); await passa(5);
  await no(d, ({ C, contas }) => (que === 'o stop' ? contas.porSaidas(pos(d, p), { stop: 90, alvo: null, partes: [] }) : que === 'uma ordem limite' ? contas.cancelar(C.ordens()[0]) : contas.mudarSaida(pos(d, p), C.fechos(p.id)[0], 112))); await passa(1.2); preco(P(94.7)); await passa(2); preco(P(97)); await passa(8); semVelas = false; await passa(180);
  certo(`${que}: não conta`, pos(d, p).estado === 'aberta' && perto(pos(d, p).qtd, 10, 0.01), [conta(pos(d, p)), d.ditos]); fechar(d);
}

console.log('O stop foi mesmo tocado de noite, e mexe-se noutra coisa antes de se verem as velas');
for (const [nome, faz] of [['cancela-se uma ordem que nada tem a ver', cancela(80)], ['tenta-se um stop do lado errado, e a app recusa', ({ contas }, p) => contas.porSaidas(p, { stop: 120, alvo: null, partes: [] }).catch(() => {})], ['muda-se o stop três vezes', async ({ contas }, p) => { for (const stop of [96, 97, 98]) await contas.porSaidas(p, { stop, alvo: null, partes: [] }); }]]) {
  limpa(); const d = await um('telemóvel'), p = no(d, ({ C }) => { const x = C.abrirMercado(sol(), livroA(100)); C.abrirLimite(sol({ valor: 2000, preco: 80, stop: null }), livroA(100)); return x; }); await passa(330); await noBolso(d); salta(1200); preco(94); salta(1200); preco(100); salta(3600); lento = 8000; volta(d); await passa(5); await no(d, (x) => faz(x, pos(d, p))); await passa(60); lento = 0; await passa(120);
  certo(`${nome}: sai a 95, e diz-se uma vez`, pos(d, p).estado === 'fechada' && perto(pos(d, p).saida, 95, 0.004) && d.ditos.length === 1, [conta(pos(d, p)), d.ditos]); fechar(d);
}

console.log('A Kraken sempre 3 % afastada da Binance, e o stop tocado de noite');
globalThis.WebSocket = class {
  constructor(url) { this.readyState = 0; setTimeout(() => { if (this.readyState) return; if (!url.includes('kraken.com/v2')) { this.readyState = 3; this.onclose?.(); return; } this.readyState = 1; this.onopen?.(); }, 100); }
  send(t) { const j = JSON.parse(t), s = j.params?.symbol[0]; if (j.method === 'subscribe' && j.params.channel === 'ticker') this.bate = setInterval(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify({ channel: 'ticker', data: [{ symbol: s, mark: praca.so.kraken('SOL', certa() / 1000) }] }) }); }, 1000); }
  close() { this.readyState = 3; clearInterval(this.bate); }
};
for (const lado of ['long', 'short']) for (const como of ['o PC foi o último a ver', 'este browser nunca tinha visto a moeda']) {
  limpa(); const s = lado === 'long' ? 1 : -1, P = (x) => 100 + s * (x - 100), de = { t: Infinity }, k = (t) => (t >= de.t && t < de.t + 300 ? P(98.4) : 100); praca.so = { kraken: (_, t) => k(t), binance: (_, t) => k(t) * (1 + s * 0.03) };
  const tel = await um('telemóvel', { kraken: 5000 }), pc = await dispositivo('PC'); abrir(pc); await passa(10); const p = no(tel, ({ C }) => C.abrirMercado(sol({ lado, corretora: 'kraken', stop: P(98.5) }), livroA(100))); await passa(400); fechar(tel); await passa(700); fechar(pc); salta(3600); de.t = certa() / 1000; salta(7200);
  const b = await dispositivo('telemóvel, de manhã', como.startsWith('o PC') ? { mesmoBrowser: tel } : {}); abrir(b); await passa(60); certo(`${como}: um ${lado} sai na mesma`, pos(b, p).estado === 'fechada' && perto(pos(b, p).saida, P(98.5), 0.01), conta(pos(b, p))); fechar(b);
}
for (const lado of ['long', 'short']) { // o telemóvel sobe o stop e vai para o bolso, e o PC, que está a ver o preço, só o sabe daí a uns minutos
  limpa(); const s = lado === 'long' ? 1 : -1, P = (x) => 100 + s * (x - 100), de = { t: Infinity }, k = (t) => (t >= de.t && t < de.t + 100 ? P(98.4) : 100); praca.so = { kraken: (_, t) => k(t), binance: (_, t) => k(t) * (1 + s * 0.03) };
  const pc = await um('PC', { kraken: 5000 }), tel = await dispositivo('telemóvel'); abrir(tel); await passa(10); const p = no(pc, ({ C }) => C.abrirMercado(sol({ lado, corretora: 'kraken', stop: P(90) }), livroA(100))); await passa(400); pc.semGitHub = true; await no(tel, ({ contas }) => contas.porSaidas(pos(tel, p), { stop: P(98.5), alvo: null, partes: [] })); await passa(5); await noBolso(tel);
  await passa(60); de.t = certa() / 1000; await passa(240); pc.semGitHub = false; await passa(120); certo(`o stop que o PC só soube depois de o preço lá ter passado: um ${lado} sai`, pos(pc, p).estado === 'fechada' && perto(pos(pc, p).saida, P(98.5), 0.01), conta(pos(pc, p))); fechar(pc); fechar(tel);
}

console.log('O funding da OKX, página a página');
{
  const d = await dispositivo('um'), H = 36e5, T = Math.floor(certa() / (8 * H)) * 8 * H; let tem = []; no(d, ({ K }) => K.usarMercados({ corretoras: { okx: { SOL: { s: 'SOL-USDT', lev: 10, mm: 0.05 } } } }));
  globalThis.fetch = async (u) => { const q = new URL(u).searchParams; return { ok: true, status: 200, json: async () => ({ data: tem.filter((t) => t > +q.get('before') && t < +q.get('after')).sort((a, b) => b - a).slice(0, 100).map((t) => ({ fundingTime: String(t), realizedRate: '0.0001' })) }) }; };
  for (const quantos of [0, 100, 250]) { tem = Array.from({ length: quantos }, (_, i) => T - i * H); let r = null; no(d, ({ K }) => K.fundingCobrado('okx', 'SOL', T - 20 * 24 * H, T + 6e4)).then((x) => { r = x; }, (e) => { r = e.message; }); await passa(5); certo(`${quantos} pagamentos: vêm todos`, r?.length === quantos && Array.isArray(r), Array.isArray(r) ? r.length : r); }
}
fim(); process.exit();
