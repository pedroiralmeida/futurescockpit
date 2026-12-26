// Gera dados/mercados.json: que moedas existem em cada corretora, com que símbolo, alavancagem máxima e margem de
// manutenção. A app precisa disto num ficheiro porque a Kraken não deixa uma página web pedir-lhe a lista.
//
// Correr:  node ferramentas/mercados.mjs        (com proxy: NODE_USE_ENV_PROXY=1 node ferramentas/mercados.mjs)
import { writeFile } from 'node:fs/promises';

const json = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`${r.status} em ${url}`);
  return r.json();
};

// Alguns símbolos trazem um multiplicador à frente (1000PEPE, kPEPE). O nome fica limpo e guarda-se quantas moedas
// valem uma unidade desse símbolo, para todos os preços da app serem por 1 moeda.
const NOMES = { XBT: 'BTC', XDG: 'DOGE', RNDR: 'RENDER' };
export function limpar(nome) {
  let e = 1, s = nome;
  const m = s.match(/^(1000000|100000|10000|1000|1M)(?=[A-Z])/);
  if (m) { e = m[1] === '1M' ? 1e6 : Number(m[1]); s = s.slice(m[1].length); }
  else if (/^k[A-Z0-9]{2,}$/.test(s)) { e = 1000; s = s.slice(1); }
  s = s.toUpperCase();
  return { moeda: NOMES[s] || s, e };
}
const n = (x) => Number(x);
const curto = (x) => Number(Number(x).toPrecision(8));

async function kraken() {
  const FORA = new Set(['xStocks', 'Equities', 'Commodities', 'Forex', 'Pre-IPO', 'Stablecoin']);
  const [{ instruments }, { tickers }] = await Promise.all([
    json('https://futures.kraken.com/derivatives/api/v3/instruments'),
    json('https://futures.kraken.com/derivatives/api/v3/tickers'),
  ]);
  const px = Object.fromEntries(tickers.map((t) => [t.symbol, n(t.markPrice)]));
  const out = {};
  for (const i of instruments) {
    if (!i.symbol.startsWith('PF_') || !i.tradeable || i.suspended || FORA.has(i.category)) continue;
    if (!(i.platformsPermitted || []).includes('europa')) continue; // só o que os clientes europeus podem negociar
    // Algumas moedas permitidas na Europa não trazem tabela própria: valem as margens gerais, com o teto de 10x
    const nivel = i.marginSchedules?.europa?.retail?.[0] || i.marginLevels?.[0];
    if (!nivel) continue;
    const { moeda, e } = limpar(i.base);
    out[moeda] = { s: i.symbol, e, lev: Math.min(10, Math.floor(1 / nivel.initialMargin + 1e-9)), mm: Math.max(0.05, nivel.maintenanceMargin), tick: i.tickSize,
      min: 10 ** -(i.contractValueTradePrecision ?? 0), px: px[i.symbol] };
  }
  return out;
}

async function bitstamp() {
  const [mercados, niveis] = await Promise.all([json('https://www.bitstamp.net/api/v2/markets/'), json('https://www.bitstamp.net/api/v2/margin_tiers/')]);
  const mm = Object.fromEntries(niveis.map((x) => [x.market, x.tiers[0]]));
  const out = {};
  for (const m of mercados) {
    if (m.market_type !== 'PERPETUAL' || m.asset_class !== 'CRYPTO' || m.trading !== 'Enabled' || m.base_currency === 'PAXG') continue;
    const t = mm[m.name];
    const { mark_price: px } = await json(`https://www.bitstamp.net/api/v2/ticker/${m.market_symbol}/`);
    const { moeda, e } = limpar(m.base_currency);
    out[moeda] = { s: m.market_symbol, e, lev: n(t?.max_leverage ?? m.max_leverage), mm: n(t?.maintenance_margin_rate ?? 0.05),
      tick: 10 ** -n(m.counter_decimals), min: n(m.minimum_order_amount), px: n(px) };
  }
  return out;
}

async function hyperliquid() {
  const [{ universe }, ctx] = await json('https://api.hyperliquid.xyz/info', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}',
  });
  const out = {};
  universe.forEach((u, i) => {
    if (u.isDelisted) return;
    const { moeda, e } = limpar(u.name);
    // Margem de manutenção: metade da margem inicial à alavancagem máxima (documentação da Hyperliquid)
    out[moeda] = { s: u.name, e, lev: u.maxLeverage, mm: 1 / (2 * u.maxLeverage), min: 10 ** -u.szDecimals, px: n(ctx[i].markPx) };
  });
  return out;
}

// A Lighter mistura cripto com ações, moedas e matérias-primas e não diz qual é qual. Fica só o que alguma outra
// corretora lista como cripto.
async function criptoDaMexc() {
  const FORA = /tradfi|stock|etf|forex|commodit|metal|oil|preipo/i;
  const { data } = await json('https://contract.mexc.com/api/v1/contract/detail');
  return new Set(data.filter((x) => x.state === 0 && !x.conceptPlate.some((z) => FORA.test(z))).map((x) => limpar(x.baseCoin || x.symbol.split('_')[0]).moeda));
}

async function lighter() {
  const { order_book_details: d } = await json('https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails');
  const out = {};
  for (const m of d) {
    if (m.status !== 'active' || m.market_type !== 'perp') continue;
    const { moeda, e } = limpar(m.symbol);
    out[moeda] = { s: m.symbol, id: m.market_id, e, lev: Math.floor(1e4 / m.min_initial_margin_fraction), mm: m.maintenance_margin_fraction / 1e4,
      tick: 10 ** -m.supported_price_decimals, min: n(m.min_base_amount), px: n(m.mark_price || m.last_trade_price) };
  }
  return out;
}

async function okx() {
  const [{ data }, marcas] = await Promise.all([
    json('https://www.okx.com/api/v5/public/instruments?instType=FUTURES'),
    json('https://www.okx.com/api/v5/public/mark-price?instType=FUTURES'),
  ]);
  const px = Object.fromEntries(marcas.data.map((x) => [x.instId, n(x.markPx)]));
  const out = {};
  for (const i of data) {
    if (i.ruleType !== 'xperp' || i.instCategory !== '1' || i.state !== 'live') continue;
    const { moeda, e } = limpar(i.ctValCcy);
    // Os particulares na UE ficam limitados a 10x, mesmo quando o contrato permite mais
    out[moeda] = { s: i.instId, e, ct: n(i.ctVal) * n(i.ctMult || 1), lev: Math.min(10, n(i.lever)), mm: 0.05, tick: n(i.tickSz), min: n(i.minSz) * n(i.ctVal), px: px[i.instId] };
  }
  return out;
}

const partes = { kraken, bitstamp, hyperliquid, lighter, okx };
const corretoras = {};
for (const [id, f] of Object.entries(partes)) {
  corretoras[id] = await f();
  console.log(id.padEnd(12), Object.keys(corretoras[id]).length, 'moedas');
}

const cripto = await criptoDaMexc().catch(() => new Set());
for (const id of ['kraken', 'bitstamp', 'hyperliquid', 'okx']) for (const m of Object.keys(corretoras[id])) cripto.add(m);
for (const m of Object.keys(corretoras.lighter)) if (!cripto.has(m)) delete corretoras.lighter[m];
console.log('lighter     ', Object.keys(corretoras.lighter).length, 'depois de tirar o que não é cripto');

// O mesmo nome pode ser moedas diferentes em corretoras diferentes. Compara-se o preço por 1 moeda com a mediana das
// corretoras e deita-se fora o que não bater certo.
const med = (v) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const moedas = new Set(Object.values(corretoras).flatMap((c) => Object.keys(c)));
for (const m of moedas) {
  const onde = Object.entries(corretoras).filter(([, c]) => c[m]?.px > 0).map(([id, c]) => [id, c[m].px / c[m].e]);
  if (onde.length < 2) continue;
  const ref = med(onde.map((x) => x[1]));
  for (const [id, p] of onde) {
    if (Math.abs(p / ref - 1) <= 0.05) continue;
    if (onde.length === 2) { console.log('  dúvida:', m, onde.map(([i, x]) => `${i} ${x}`).join(' / ')); for (const [i] of onde) corretoras[i][m].duvida = true; break; }
    console.log('  retirada:', m, 'em', id, `(${p} contra ${ref})`); delete corretoras[id][m];
  }
}
for (const c of Object.values(corretoras)) for (const x of Object.values(c)) { delete x.px; for (const k of ['tick', 'min', 'mm', 'ct']) if (x[k] !== undefined) x[k] = curto(x[k]); if (x.e === 1) delete x.e; }

await writeFile(new URL('../dados/mercados.json', import.meta.url), JSON.stringify({ feito: new Date().toISOString(), corretoras }));
console.log('dados/mercados.json gravado');
