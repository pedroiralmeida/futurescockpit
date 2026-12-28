// Saltos do preço por cima de várias coisas ao mesmo tempo: reforços, stops, alvos, parciais e a liquidação, dos dois lados. Um simulador à parte
// anda pelo caminho e faz o que encontra, por ordem; a app tem de acabar no mesmo sítio, tanto com preços em direto como com velas.
//   SEMENTE=5 CASOS=20000 node testes/saltos.test.mjs   corre outros
import { certo, fim } from './base.mjs';
const SEMENTE = Number(process.env.SEMENTE || 1), CASOS = Number(process.env.CASOS || 6000);
const K = await import('../js/corretoras.js'), L = await import('../js/loja.js'), C = await import('../js/conta.js');
const MM = 0.05; K.usarMercados({ corretoras: { kraken: { SOL: { s: 'X', lev: 20, mm: MM } } } }); const { taker, maker } = K.taxasDe('kraken', 'SOL');
let s0 = SEMENTE * 7919 + 13; const ao = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647, entre = (a, b) => a + (b - a) * ao(), um = (v) => v[Math.floor(ao() * v.length)];
let agora = 1798400000000; Date.now = () => agora;
const livro = (m) => ({ compras: [[m * 0.9999, 1e7]], vendas: [[m * 1.0001, 1e7]] }), sinal = (l) => (l === 'long' ? 1 : -1);

// O que a app tem, copiado para o simulador
function copiar() {
  const pos = {}; for (const p of C.posicoes()) pos[p.lado] = { qtd: p.qtd, entrada: p.entrada, margem: p.margem, stop: p.stop, alvo: p.alvo, partes: [...C.fechos(p.id), ...C.stops(p.id)].map((o) => ({ alvo: o.tipo === 'fecho', preco: o.preco, qtd: o.qtd })) };
  return { pos, ordens: C.ordens().filter((o) => !o.pid).map((o) => ({ ...o })), saldo: C.saldo('kraken') };
}
// O preço vai de 'de' a 'ate' sempre no mesmo sentido. sai(stop, liq): a que preço sai um stop.
function andar(e, de, ate, sai) {
  const desce = ate < de; let aqui = de;
  for (;;) {
    let perto = null; const ver = (px, ordem, faz) => { if (!(px > 0) || (desce ? px > aqui || px < ate : px < aqui || px > ate)) return; const longe = Math.abs(px - aqui); if (!perto || longe < perto.longe - 1e-12 || (Math.abs(longe - perto.longe) <= 1e-12 && ordem < perto.ordem)) perto = { px, longe, ordem, faz }; };
    for (const lado of ['long', 'short']) {
      const s = sinal(lado), contra = (s > 0) === desce, p = e.pos[lado], paga = (qtd, px, taxa) => { e.saldo += s * (px - p.entrada) * qtd - px * qtd * taxa; p.margem *= 1 - qtd / p.qtd; p.qtd -= qtd; if (p.qtd < 1e-9) delete e.pos[lado]; };
      if (contra) for (const o of e.ordens) if (o.lado === lado) ver(o.preco, 0, () => {
        e.ordens.splice(e.ordens.indexOf(o), 1); const qtd = o.valor / o.preco, novas = (o.partes || []).map((x) => ({ alvo: x.que === 'alvo', preco: x.preco, qtd: qtd * x.parte, nova: true })); e.saldo -= o.valor * maker;
        const q = (e.pos[lado] ||= { qtd: 0, entrada: 0, margem: 0, stop: null, alvo: null, partes: [], nova: true }); q.entrada = (q.entrada * q.qtd + o.valor) / (q.qtd + qtd); q.qtd += qtd; q.margem += o.valor / o.alav; if (o.stop) q.stop = o.stop; if (o.alvo) q.alvo = o.alvo; q.partes.push(...novas);
      });
      if (!p) continue;
      const alav = (p.entrada * p.qtd) / p.margem, liq = s > 0 ? p.entrada * (1 - 1 / alav) / (1 - MM) : p.entrada * (1 + 1 / alav) / (1 + MM);
      if (contra) {
        for (const x of p.partes) if (!x.alvo && !(p.stop && s * (x.preco - p.stop) <= 0)) ver(x.preco, 1, () => { p.partes.splice(p.partes.indexOf(x), 1); paga(Math.min(x.qtd, p.qtd), sai(x.preco, liq, s), taker); });
        if (p.stop) ver(p.stop, 2, () => paga(p.qtd, sai(p.stop, liq, s), taker)); ver(liq, 3, () => { e.saldo -= p.margem; delete e.pos[lado]; });
      } else {
        for (const x of p.partes) if (x.alvo && !(p.alvo && s * (x.preco - p.alvo) > 0)) ver(x.preco, 1, () => { p.partes.splice(p.partes.indexOf(x), 1); paga(Math.min(x.qtd, p.qtd), x.preco, maker); });
        if (p.alvo) ver(p.alvo, 2, () => paga(p.qtd, p.alvo, taker));
      }
    }
    if (!perto) return e;
    aqui = perto.px; perto.faz();
  }
}
const resumo = (e) => ({ saldo: e.saldo, ordens: e.ordens.length, ...Object.fromEntries(['long', 'short'].map((l) => [l, e.pos[l] ? [e.pos[l].qtd, e.pos[l].entrada, e.pos[l].margem, e.pos[l].stop || 0, e.pos[l].alvo || 0, e.pos[l].partes.length] : 0])) });
const iguais = (a, b) => JSON.stringify(a, (k, v) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v)) === JSON.stringify(b, (k, v) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v)) || (Object.keys(a).every((k) => [a[k]].flat().length === [b[k]].flat().length && [a[k]].flat().every((x, i) => Math.abs(x - [b[k]].flat()[i]) <= 1e-7 * Math.max(1, Math.abs(x)))));

const maus = { direto: [], velas: [] }; let mexeu = 0, px = 100;
for (let k = 0; k < CASOS; k++) {
  if (k % 40 === 0) { L.receberTudo(null); L.mudarSaldos({ kraken: 1e6 }); px = 100; }
  agora += 60000;
  // Umas ordens e uns ajustes ao acaso
  for (let i = 0; i < 3; i++) try {
    const lado = um(['long', 'short']), s = sinal(lado), ref = px * (1 - s * entre(0.001, 0.07)), tem = C.posicoes(), q = um(tem);
    const saidas = (r) => ({ stop: ao() < 0.6 ? r * (1 - s * entre(0.002, 0.06)) : null, alvo: ao() < 0.5 ? r * (1 + s * entre(0.002, 0.06)) : null, partes: [ao() < 0.4 && { que: 'alvo', preco: r * (1 + s * entre(0.002, 0.05)), parte: um([0.25, 0.5]) }, ao() < 0.4 && { que: 'stop', preco: r * (1 - s * entre(0.002, 0.05)), parte: um([0.25, 0.5]) }].filter(Boolean) });
    if (i === 0 && !tem.length && ao() < 0.7) C.abrirMercado({ moeda: 'SOL', lado, corretora: 'kraken', valor: entre(100, 2000), alav: um([2, 5, 10, 15]), ...saidas(px) }, livro(px));
    else if (ao() < 0.6) C.abrirLimite({ moeda: 'SOL', lado, corretora: 'kraken', valor: entre(100, 2000), alav: um([2, 5, 10, 15]), preco: ref, ...saidas(ref) }, livro(px));
    else if (q) { const z = sinal(q.lado); C.porSaidas(q.id, { stop: ao() < 0.6 ? px * (1 - z * entre(0.002, 0.05)) : null, alvo: ao() < 0.6 ? px * (1 + z * entre(0.002, 0.05)) : null, partes: [ao() < 0.5 && { que: 'stop', preco: px * (1 - z * entre(0.002, 0.05)), qtd: q.qtd * 0.4 }, ao() < 0.5 && { que: 'alvo', preco: px * (1 + z * entre(0.002, 0.05)), qtd: q.qtd * 0.4 }].filter(Boolean) }, px); }
  } catch { /* a app não deixou: não conta */ }
  const antes = JSON.stringify(L.estado), ate = px * (1 + um([-1, 1]) * entre(0, um([0.01, 0.04, 0.12]))); agora += 120000;
  // Em direto, um stop sai ao preço a que o mercado está nesse instante, mas nunca para lá da liquidação
  const a = resumo(andar(copiar(), px, ate, (stop, liq, s) => (s * (ate - liq) <= 0 ? liq : ate)));
  C.avaliar('kraken', 'SOL', ate); const b = resumo(copiar()); if (!iguais(a, b) && maus.direto.length < 5) maus.direto.push({ k, px, ate, certo: a, app: b }); if (JSON.stringify(L.estado) !== antes) mexeu++;
  // Numa vela, sai ao preço dele. Uma vela que só anda para um lado não deixa dúvidas sobre o que foi primeiro.
  L.receberTudo(JSON.parse(antes)); const c = andar(copiar(), px, ate, (stop) => stop);
  C.recuperar('SOL', [{ t: Math.floor(agora / 1000), o: px, h: Math.max(px, ate), l: Math.min(px, ate), c: ate }], 'kraken'); const d = resumo(copiar()); if (!iguais(resumo(c), d) && maus.velas.length < 5) maus.velas.push({ k, px, ate, certo: resumo(c), app: d });
  px = ate;
}
certo(`${CASOS} saltos ao acaso, ${mexeu} em que aconteceu alguma coisa: em direto, a app acaba onde o preço a deixava`, !maus.direto.length && mexeu > CASOS * 0.3, JSON.stringify(maus.direto.slice(0, 2)));
certo('  e pelas velas também', !maus.velas.length, JSON.stringify(maus.velas.slice(0, 2)));
fim();
