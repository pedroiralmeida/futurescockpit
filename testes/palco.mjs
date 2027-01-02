// O palco das provas com mais do que um dispositivo: um relógio virtual, uma praça e um GitHub a fingir, e os módulos verdadeiros da app, sem lhes tocar. Meses passam num instante.
// Cada dispositivo tem a sua cópia dos módulos (numa pasta temporária), o seu armazenamento, o seu relógio e a sua janela. Dois do mesmo browser partilham o armazenamento.
import { AsyncLocalStorage } from 'node:async_hooks';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
export { certo, perto, fim } from './base.mjs';
const pastas = []; process.on('exit', () => { for (const d of pastas) rmSync(d, { recursive: true, force: true }); });
function copiaDaApp() { const d = mkdtempSync(join(tmpdir(), 'palco-')); pastas.push(d); cpSync(new URL('../js', import.meta.url), join(d, 'js'), { recursive: true }); writeFileSync(join(d, 'package.json'), '{"type":"module"}'); return pathToFileURL(join(d, 'js')).href; }
const quem = new AsyncLocalStorage(); let principal = null; export const aqui = () => quem.getStore() || principal;
// ---------- O relógio ----------
const T0 = 1798800000000, depoisDeTudo = globalThis.setImmediate; let mono = 0;
export const certa = () => T0 + mono; // a hora certa; cada dispositivo pode ter o relógio adiantado ou atrasado (d.adianta, em ms)
Date.now = () => certa() + (aqui()?.adianta || 0); globalThis.performance.now = () => mono;
const fila = new Map(); let nr = 0; const comDono = (f, a) => { const d = quem.getStore(); return () => (d ? quem.run(d, () => f(...a)) : f(...a)); };
globalThis.setTimeout = (f, ms = 0, ...a) => { const id = ++nr; fila.set(id, { quando: mono + Math.max(0, ms || 0), d: aqui(), f: comDono(f, a) }); return id; };
globalThis.setInterval = (f, ms, ...a) => { const id = ++nr, g = comDono(f, a), r = { quando: mono + ms, fica: true, d: aqui(), f: () => { r.quando = mono + ms; g(); } }; fila.set(id, r); return id; };
globalThis.clearTimeout = globalThis.clearInterval = (id) => { fila.delete(id); };
export const folga = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise((ok) => depoisDeTudo(ok)); };
export async function passa(s) { const ate = mono + s * 1000; for (;;) { await folga(); let m = null; for (const [id, r] of fila) if (!r.d?.parado && r.quando <= ate && (!m || r.quando < m.r.quando)) m = { id, r }; if (!m) break; mono = Math.max(mono, m.r.quando); if (!m.r.fica || m.r.d?.fechado) fila.delete(m.id); if (!m.r.d?.fechado) m.r.f(); } mono = ate; await folga(); }
export const salta = (s) => { mono += s * 1000; }; // o tempo passa sem ninguém estar acordado
// ---------- O browser ----------
const armazem = () => ({ d: {}, cheio: false, janelas: new Set() });
const proprio = (nome, get) => Object.defineProperty(globalThis, nome, { get, set() {}, configurable: true });
proprio('localStorage', () => { const dono = aqui(), g = dono.guarda; return { getItem: (k) => g.d[k] ?? null, removeItem: (k) => { delete g.d[k]; }, setItem(k, v) { v = String(v); if (g.cheio && v.length > (g.d[k] || '').length) throw new Error('QuotaExceededError'); g.d[k] = v; for (const j of g.janelas) if (j !== dono && !j.fechado) quem.run(j, () => setTimeout(() => acontece(j, 'storage', { key: k, newValue: v }), 5)); } }; });
proprio('sessionStorage', () => ({ getItem: (k) => aqui().sessao[k] ?? null, setItem: (k, v) => { aqui().sessao[k] = String(v); } }));
proprio('document', () => { const d = aqui(); return { get hidden() { return d.escondida; }, addEventListener: (n, f) => { (d.ouveDoc[n] ||= []).push(f); }, querySelector: () => null }; });
proprio('navigator', () => ({ onLine: !aqui().semRede })); globalThis.location = { origin: 'https://x', pathname: '/', protocol: 'https:', href: 'https://x/' };
globalThis.addEventListener = (n, f) => { (aqui().ouve[n] ||= []).push(f); };
export const acontece = (d, n, e = {}) => quem.run(d, () => { for (const f of d.ouve[n] || []) f(e); });
export const esconder = (d, sim) => { d.escondida = sim; quem.run(d, () => { for (const f of d.ouveDoc.visibilitychange || []) f({}); }); };
export const rede = (d, sim) => { d.semRede = !sim; acontece(d, sim ? 'online' : 'offline'); }; // o browser avisa a app quando a rede vai e quando volta
// Um telemóvel no bolso: a página esconde-se e, um segundo depois, o sistema para-a. Ao voltar, o que estava à espera corre logo.
export const noBolso = async (d) => { esconder(d, true); await passa(1); d.parado = true; }; export const volta = (d) => { d.parado = false; esconder(d, false); };
export const fechar = (d) => { acontece(d, 'pagehide'); d.fechado = true; }; // fecha-se a janela: nada mais corre nela
console.warn = (...a) => { if (process.env.AVISOS) console.log(`   aviso (${aqui()?.nome})`, ...a); };
// ---------- A praça ----------
// caminho(moeda, t em segundos) -> preço. As velas fazem-se dele, de segundo a segundo. falha(sítio, rota, corpo, dispositivo) -> true se não responder.
export const praca = { caminho: () => 100, so: {}, /* so.aster(moeda, t): o preço só dessa corretora */ falha: () => false, atraso: 0.15, pedidos: [], velasAte: (sitio, agora) => agora };
// O preço muda agora para p, e fica assim até mudar outra vez. As velas lembram-se do que foi.
const historia = [[0, 100]]; export const preco = (p) => { historia.push([certa() / 1000, p]); praca.caminho = (_, t) => { for (let i = historia.length - 1; ; i--) if (historia[i][0] <= t || !i) return historia[i][1]; }; };
const SEG = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1H': 3600, '4H': 14400 };
// A última vem a meio, também quando vêm atrasadas: a 2/1/2027, às 07:20:46, a última da Aster era a das 07:18, com 29 dos 60 preços.
function velas(sitio, moeda, s, de, ate, max) { const v = [], chega = Math.min(certa() / 1000, praca.velasAte(sitio, certa() / 1000)), fim = Math.min(ate, chega); for (let t = Math.ceil(de / s) * s; t <= fim && v.length < max; t += s) { let o, h = -Infinity, l = Infinity, c; for (let x = t; x < t + s && x <= chega; x++) { const p = praca.so[sitio]?.(moeda, x) ?? praca.caminho(moeda, x); o ??= p; h = Math.max(h, p); l = Math.min(l, p); c = p; } if (o !== undefined) v.push([t, o, h, l, c]); } return v; }
const livro = (p) => [[[p * 0.9999, 1e6]], [[p * 1.0001, 1e6]]];
// ---------- O GitHub ----------
export const github = { texto: '{"v":1}', sha: 0, cai: false, gravou: [], por(e) { this.texto = typeof e === 'string' ? e : JSON.stringify(e); this.sha++; }, get dados() { return JSON.parse(this.texto); } };
const de64 = (t) => Buffer.from(t, 'base64').toString(), para64 = (t) => Buffer.from(t).toString('base64'), da = (st, j, h = {}) => ({ ok: st < 300, status: st, headers: { get: (k) => h[k] ?? null }, json: async () => j });
// Ao fechar-se uma janela, o browser corta os pedidos dela que vão a meio, menos os que levam keepalive
const esperar = (ms, fica) => new Promise((ok) => { const id = ++nr, d = aqui(); fila.set(id, { quando: mono + ms, d: fica ? null : d, f: () => quem.run(d, ok) }); });
// Nada daqui pode ir à rede verdadeira: sem ligações em direto, a não ser numa prova que traga as dela (ver dispositivos.test.mjs)
globalThis.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 3; this.onclose?.(); }, 500); } send() {} close() { this.readyState = 3; } };
globalThis.fetch = async (u, o = {}) => {
  const U = new URL(u), q = U.searchParams, h = U.hostname, b = o.body && JSON.parse(o.body), met = o.method || 'GET', dono = aqui(), sitio = ['github', 'hyperliquid', 'asterdex', 'okx', 'bitstamp', 'binance'].find((x) => h.includes(x)) || h;
  await esperar(praca.atraso * 500, o.keepalive);
  if (dono.semRede || (sitio === 'github' && (github.cai || dono.semGitHub)) || praca.falha(sitio, U.pathname, b, dono)) throw new TypeError('Failed to fetch');
  const r = responder(); await esperar(praca.atraso * 500, o.keepalive); return r;
  function responder() {
    const agora = certa() / 1000, px = (m) => praca.so[sitio === 'asterdex' ? 'aster' : sitio]?.(m, Math.floor(agora)) ?? praca.caminho(m, Math.floor(agora));
    if (sitio === 'github') {
      if (!U.pathname.endsWith('/contents/futurescockpit.json')) return da(200, { private: true, sha: 's' });
      const e = `"${github.sha}"`;
      if (met === 'GET') return github.texto === null ? da(404, {}) : o.headers?.['If-None-Match'] === e ? da(304, {}) : da(200, { sha: String(github.sha), content: para64(github.texto) }, { etag: e });
      if (github.texto !== null && b.sha !== String(github.sha)) return da(409, {});
      github.por(de64(b.content)); github.gravou.push(dono.nome); return da(200, { content: { sha: String(github.sha) }, commit: { sha: 'c' } });
    }
    if (sitio === 'hyperliquid') {
      if (b.type === 'metaAndAssetCtxs') return da(200, [{ universe: ['SOL', 'BTC'].map((name) => ({ name })) }, ['SOL', 'BTC'].map((m) => ({ markPx: String(px(m)), prevDayPx: '100', dayNtlVlm: '1' }))]);
      if (b.type === 'l2Book') { const [c, v] = livro(px(b.coin)); return da(200, { time: certa(), levels: [c, v].map((l) => l.map(([p, s]) => ({ px: String(p), sz: String(s) }))) }); }
      if (b.type === 'candleSnapshot') return da(200, velas('hyperliquid', b.req.coin, SEG[b.req.interval], b.req.startTime / 1000, b.req.endTime / 1000, 5000).map(([t, o, h, l, c]) => ({ t: t * 1000, o, h, l, c, v: 1 })));
      return da(200, []);
    }
    if (sitio === 'asterdex') {
      const m = q.get('symbol')?.replace('USDT', '');
      if (U.pathname.endsWith('premiumIndex')) return da(200, { symbol: q.get('symbol'), markPrice: String(px(m)), lastFundingRate: '0.0001', nextFundingTime: certa() + 36e5 });
      if (U.pathname.endsWith('depth')) { const [bids, asks] = livro(px(m)); return da(200, { bids, asks }); }
      if (U.pathname.endsWith('markPriceKlines')) return da(200, velas('aster', m, SEG[q.get('interval')], +q.get('startTime') / 1000, +q.get('endTime') / 1000, 1500).map(([t, ...x]) => [t * 1000, ...x]));
    }
    if (sitio === 'binance') {
      if (U.pathname.endsWith('/time')) return da(200, { serverTime: certa() });
      if (U.pathname.endsWith('klines')) { const s = SEG[q.get('interval')], m = q.get('symbol').replace('USDT', ''), ate = (+q.get('endTime') || certa()) / 1000, lim = +q.get('limit') || 500, de = q.get('startTime') ? +q.get('startTime') / 1000 : ate - lim * s; return da(200, velas('binance', m, s, de, ate, lim).map(([t, ...x]) => [t * 1000, ...x, 1, 0, 0, 0, 1])); }
    }
    return da(404, {});
  }
};
// ---------- Os dispositivos ----------
export const MERCADOS = { corretoras: { kraken: { SOL: { s: 'PF_SOLUSD', lev: 10, mm: 0.05 }, BTC: { s: 'PF_XBTUSD', lev: 10, mm: 0.05 } }, hyperliquid: { SOL: { s: 'SOL', lev: 20, mm: 0.025 }, BTC: { s: 'BTC', lev: 40, mm: 0.0125 } }, aster: { SOL: { s: 'SOLUSDT', lev: 10, mm: 0.05 } } } };
export async function dispositivo(nome, { mesmoBrowser = null, adianta = 0, px = 100 } = {}) {
  const d = { nome, guarda: mesmoBrowser?.guarda || armazem(), sessao: {}, escondida: false, ouve: {}, ouveDoc: {}, adianta, fechado: false, semRede: false, semGitHub: false, ditos: [] }, antes = principal; principal = d; d.guarda.janelas.add(d);
  const casa = copiaDaApp(), m = (n) => import(`${casa}/${n}.js`);
  Object.assign(d, { L: await m('loja'), C: await m('conta'), K: await m('corretoras'), contas: await m('contas'), V: await m('vigia'), S: await m('sincronizar'), M: await m('mercado'), H: await m('hora'), R: await m('registos'), relogio: await m('relogio') });
  d.K.usarMercados(MERCADOS); naLista(d, px); principal = antes || d; return d;
}
export const no = (d, f) => quem.run(d, () => f(d)); // faz alguma coisa nesse dispositivo
export const livroA = (p) => ({ compras: [[p * 0.9999, 1e7]], vendas: [[p * 1.0001, 1e7]] });
export const naLista = (d, px = 100) => { for (const m of ['SOL', 'BTC']) d.M.moedas.set(m, { moeda: m, px, t: Infinity, futuros: { s: `${m}USDT`, e: 1 } }); };
export const horas = (ms) => new Date(ms).toISOString().slice(11, 19);
// Abre a app num dispositivo, com o que o main.js faz para guardar, sincronizar e vigiar, pela mesma ordem
export const abrir = (d, { ligar = true, relogio = false } = {}) => no(d, () => {
  const { L, K, contas, V, S } = d; L.ler(); if (ligar && !L.local.sync.repo) L.local.sync = { ...L.local.sync, repo: 'a/b', token: 'x'.repeat(30) };
  const vigia = (d.vigia = V.criarVigia({ contar: (f, s = '') => { for (const x of f) d.ditos.push(`${horas(certa())} ${x.que}${s}`); } })); let parar = () => {}, vigiados = '';
  const vigiar = (d.vigiar = () => { const pares = [...new Set([...contas.posicoes(), ...contas.ordens()].map((x) => `${x.corretora}|${x.moeda}`))].sort(), s = pares.join(); if (s === vigiados) return; vigiados = s; parar(); for (const k of [...contas.marcas.keys()]) if (!pares.includes(k)) contas.marcas.delete(k); parar = K.seguirMarcas(pares.map((x) => x.split('|')), vigia.chegou); });
  L.mudou.ouvir((origem) => { if (origem === 'desenho' || origem === 'visto') return; vigiar(); });
  setInterval(() => { if (relogio) d.relogio.conferirHora(); vigia.rondar(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { K.acordarCorretoras(); vigia.voltar(); } }); addEventListener('online', () => { K.acordarCorretoras(); vigia.voltar(); });
  vigiar(); if (relogio) d.relogio.conferirHora(); S.iniciarSync(); vigia.voltar(); return vigia;
});
