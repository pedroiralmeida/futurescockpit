// As corretoras onde a app sabe negociar: comissões, limites, e os livros de ordens públicos de cada uma.
// O livro de ordens é a lista de quem quer comprar e vender, com preço e quantidade. É com ele que se calcula quanto
// custa mesmo uma ordem.
import { pedir, emissor, dormir } from './util.js';

// taxas: maker = ordem limite que fica à espera; taker = ordem a mercado. Valores do escalão de entrada, em fração.
// real: o servidor já sabe negociar lá com dinheiro verdadeiro. As outras só servem, por agora, na conta simulada.
export const CORRETORAS = {
  kraken: { nome: 'Kraken', ue: true, real: true, taxas: { maker: 0.0002, taker: 0.0005 }, regulador: 'CySEC, Chipre' },
  bitstamp: { nome: 'Bitstamp', ue: true, real: true, taxas: { maker: -0.00005, taker: 0.00015 }, regulador: 'ATVP, Eslovénia' },
  hyperliquid: { nome: 'Hyperliquid', ue: false, real: true, taxas: { maker: 0.00015, taker: 0.00045 } },
  lighter: { nome: 'Lighter', ue: false, taxas: { maker: 0, taker: 0 } },
  okx: { nome: 'OKX Europa', ue: true, taxas: { maker: 0.0002, taker: 0.0005 }, regulador: 'MFSA, Malta' },
  aster: { nome: 'Aster', ue: false, taxas: { maker: 0, taker: 0.0004 } }, // é a que tem mais moedas; 17 delas pagam 0,1 % (ver taxasDe)
};
export const IDS = Object.keys(CORRETORAS);
export const nomeCorretora = (id) => CORRETORAS[id]?.nome || id;

let mercados = { corretoras: {} };
export let mercadosDe = '';
export async function carregarMercados() {
  mercados = await (await fetch('./dados/mercados.json')).json();
  mercadosDe = mercados.feito;
}
export const usarMercados = (m) => { mercados = m; }; // para os testes
export const mercadoEm = (id, moeda) => mercados.corretoras[id]?.[moeda] || null;
// As comissões de uma moeda numa corretora: há mercados que pagam mais do que o normal (tk, em mercados.json)
export function taxasDe(id, moeda) { const t = CORRETORAS[id].taxas, tk = mercadoEm(id, moeda)?.tk; return tk ? { ...t, taker: tk } : t; }
export const moedasEm = (id) => Object.keys(mercados.corretoras[id] || {}).length;
export const corretorasDe = (moeda) => IDS.filter((id) => mercadoEm(id, moeda));
export const moedasNegociaveis = () => new Set(IDS.flatMap((id) => Object.keys(mercados.corretoras[id] || {})));

// ---------- Livros e preço mark ----------
// Um livro é { compras: [[preço, quantidade]…], vendas: […] }, do melhor preço para o pior, tudo por 1 moeda.
const n = Number;
const porUnidade = (niveis, e) => niveis.map(([p, q]) => [p / e, q * e]);

// A Bitstamp guarda cada resposta durante um segundo e, quando a repete, esquece-se da autorização de que o browser
// precisa para a ler. Um número diferente em cada pedido obriga-a a responder de novo.
const bitstamp = (rota) => pedir(`https://www.bitstamp.net/api/v2/${rota}/?_=${Date.now()}${Math.floor(Math.random() * 1e4)}`);

const ASTER = 'https://fapi.asterdex.com/fapi/v1';

const LIVRO = {
  async bitstamp(m) {
    const j = await bitstamp(`order_book/${m.s}`);
    return { compras: j.bids.map((x) => [n(x[0]), n(x[1])]), vendas: j.asks.map((x) => [n(x[0]), n(x[1])]) };
  },
  async hyperliquid(m) {
    const corpo = (extra) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'l2Book', coin: m.s, ...extra }) });
    const ler = (j) => j.levels.map((lado) => lado.map((x) => [n(x.px), n(x.sz)]));
    // Só vêm 20 níveis de cada lado. Junta-se uma versão mais larga (preços arredondados a 4 algarismos) para as ordens
    // maiores: os níveis largos só contam para lá do fim dos exatos.
    const [fino, largo] = (await Promise.all([pedir('https://api.hyperliquid.xyz/info', corpo()), pedir('https://api.hyperliquid.xyz/info', corpo({ nSigFigs: 4 }))])).map(ler);
    const juntar = (a, b, pior) => (a.length ? [...a, ...b.filter((x) => pior(x[0], a.at(-1)[0]))] : b);
    return { compras: juntar(fino[0], largo[0], (x, y) => x < y), vendas: juntar(fino[1], largo[1], (x, y) => x > y) };
  },
  async lighter(m) {
    const j = await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/orderBookOrders?market_id=${m.id}&limit=100`);
    const ler = (v) => v.map((x) => [n(x.price), n(x.remaining_base_amount)]);
    return { compras: ler(j.bids), vendas: ler(j.asks) };
  },
  async okx(m) {
    const { data } = await pedir(`https://www.okx.com/api/v5/market/books?instId=${m.s}&sz=400`);
    const ler = (v) => v.map((x) => [n(x[0]), n(x[1]) * (m.ct || 1)]);
    return { compras: ler(data[0].bids), vendas: ler(data[0].asks) };
  },
  async aster(m) {
    const j = await pedir(`${ASTER}/depth?symbol=${m.s}&limit=100`), ler = (v) => v.map((x) => [n(x[0]), n(x[1])]);
    return { compras: ler(j.bids), vendas: ler(j.asks) };
  },
};

// Preço mark: o preço de referência que a corretora usa para as liquidações. É por ele que os stops devem disparar,
// porque o do último negócio às vezes dá saltos que não existem em mais lado nenhum.
const MARCA = {
  async bitstamp(ms) {
    return Object.fromEntries(await Promise.all(ms.map(async ([moeda, m]) => [moeda, n((await bitstamp(`ticker/${m.s}`)).mark_price)])));
  },
  async hyperliquid(ms) {
    const [{ universe }, ctx] = await pedir('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}' });
    const px = Object.fromEntries(universe.map((u, i) => [u.name, n(ctx[i].markPx)]));
    return Object.fromEntries(ms.map(([moeda, m]) => [moeda, px[m.s]]));
  },
  async lighter(ms) {
    return Object.fromEntries(await Promise.all(ms.map(async ([moeda, m]) => {
      const j = await pedir(`https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails?market_id=${m.id}`);
      const d = j.order_book_details[0];
      return [moeda, n(d.mark_price || d.last_trade_price)];
    })));
  },
  async okx(ms) {
    return Object.fromEntries(await Promise.all(ms.map(async ([moeda, m]) => [moeda, n((await pedir(`https://www.okx.com/api/v5/public/mark-price?instType=FUTURES&instId=${m.s}`)).data[0].markPx)])));
  },
  async aster(ms) {
    return Object.fromEntries(await Promise.all(ms.map(async ([moeda, m]) => [moeda, n((await pedir(`${ASTER}/premiumIndex?symbol=${m.s}`)).markPrice)])));
  },
};

// A Kraken não responde a pedidos normais vindos de uma página web, só a uma ligação em direto.
const kraken = {
  ws: null, livros: new Map(), marcas: new Map(), querem: new Map(), mudou: emissor(), falhas: 0,
  pedirCanal(feed, s) {
    const k = `${feed}|${s}`;
    this.querem.set(k, (this.querem.get(k) || 0) + 1);
    if (this.querem.get(k) === 1) this.enviar('subscribe', feed, s);
    let largado = false;
    return () => {
      if (largado) return;
      largado = true;
      const q = this.querem.get(k) - 1;
      if (q > 0) return this.querem.set(k, q);
      this.querem.delete(k); this.enviar('unsubscribe', feed, s);
      if (feed === 'book') this.livros.delete(s); else this.marcas.delete(s);
      if (!this.querem.size) { const w = this.ws; this.ws = null; try { w?.close(); } catch { /* já fechou */ } }
    };
  },
  enviar(event, feed, s) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ event, feed, product_ids: [s] }));
    else if (!this.ws && event === 'subscribe') this.ligar();
  },
  ligar() {
    const ws = (this.ws = new WebSocket('wss://futures.kraken.com/ws/v1'));
    ws.onopen = () => {
      this.falhas = 0;
      for (const k of this.querem.keys()) { const [feed, s] = k.split('|'); this.enviar('subscribe', feed, s); }
    };
    ws.onmessage = (m) => this.ler(JSON.parse(m.data));
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null; this.livros.clear(); this.falhas++;
      if (this.querem.size) setTimeout(() => { if (!this.ws && this.querem.size) this.ligar(); }, Math.min(15000, 700 * 2 ** this.falhas));
    };
    ws.onerror = () => { try { ws.close(); } catch { /* já fechou */ } };
  },
  ler(j) {
    if (j.feed === 'book_snapshot') {
      this.livros.set(j.product_id, { compras: new Map(j.bids.map((x) => [x.price, x.qty])), vendas: new Map(j.asks.map((x) => [x.price, x.qty])), t: Date.now() });
    } else if (j.feed === 'book' && j.price !== undefined) {
      const l = this.livros.get(j.product_id);
      if (!l) return;
      const lado = j.side === 'buy' ? l.compras : l.vendas;
      if (j.qty > 0) lado.set(j.price, j.qty); else lado.delete(j.price);
      l.t = Date.now();
    } else if (j.feed === 'ticker' && j.markPrice) {
      this.marcas.set(j.product_id, { px: j.markPrice, t: Date.now() });
      this.mudou.emitir(j.product_id);
    }
  },
  livro(s) {
    const l = this.livros.get(s);
    if (!l || !l.compras.size || !l.vendas.size) return null;
    return { compras: [...l.compras].sort((a, b) => b[0] - a[0]), vendas: [...l.vendas].sort((a, b) => a[0] - b[0]) };
  },
};

function arrumar(livro, m) {
  const e = m.e || 1;
  const compras = livro.compras.filter((x) => x[1] > 0), vendas = livro.vendas.filter((x) => x[1] > 0);
  compras.sort((a, b) => b[0] - a[0]); vendas.sort((a, b) => a[0] - b[0]);
  return { compras: porUnidade(compras, e), vendas: porUnidade(vendas, e), t: Date.now() };
}

// Livro de uma moeda numa corretora, neste instante
export async function livroAgora(idc, moeda) {
  const m = mercadoEm(idc, moeda);
  if (!m) throw new Error(`${moeda} não existe na ${nomeCorretora(idc)}`);
  if (idc !== 'kraken') {
    // Uma falha passageira não pode impedir de fechar uma posição: tenta três vezes
    for (let i = 0; ; i++) {
      try { return arrumar(await LIVRO[idc](m), m); } catch (e) {
        console.warn('livro', idc, e.message);
        if (i === 2) throw new Error(`A ${nomeCorretora(idc)} não respondeu. Tenta outra vez daqui a uns segundos.`);
        await dormir(600 * (i + 1));
      }
    }
  }
  const largar = kraken.pedirCanal('book', m.s);
  try {
    for (let i = 0; i < 80; i++) {
      const l = kraken.livro(m.s);
      if (l) return arrumar(l, m);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('A Kraken não respondeu. Tenta outra vez daqui a uns segundos.');
  } finally { setTimeout(largar, 1500); }
}

// Segue o livro enquanto o bilhete de ordem está aberto. cb(livro ou null, erro)
export function seguirLivro(idc, moeda, cb) {
  const m = mercadoEm(idc, moeda);
  if (!m) return () => {};
  let parado = false, relogio;
  if (idc === 'kraken') {
    const largar = kraken.pedirCanal('book', m.s);
    const inicio = Date.now();
    relogio = setInterval(() => {
      if (document.hidden) return;
      const l = kraken.livro(m.s);
      if (l) cb(arrumar(l, m)); else if (Date.now() - inicio > 8000) cb(null, new Error('sem resposta'));
    }, 700);
    return () => { parado = true; clearInterval(relogio); largar(); };
  }
  // A Lighter só deixa fazer 60 pedidos por minuto
  const intervalo = idc === 'lighter' ? 4000 : 2500;
  const volta = async () => {
    if (parado) return;
    if (!document.hidden) {
      try { const l = arrumar(await LIVRO[idc](m), m); if (!parado) cb(l); } catch (e) { if (!parado) cb(null, e); }
    }
    if (!parado) relogio = setTimeout(volta, intervalo);
  };
  volta();
  return () => { parado = true; clearTimeout(relogio); };
}

// Segue o preço mark das moedas com posição aberta. pares: [[corretora, moeda]…]; cb(corretora, moeda, preço)
export function seguirMarcas(pares, cb) {
  let parado = false;
  const largar = [], relogios = [];
  const porCorretora = Map.groupBy ? Map.groupBy(pares, (x) => x[0]) : pares.reduce((a, x) => a.set(x[0], [...(a.get(x[0]) || []), x]), new Map());
  for (const [idc, lista] of porCorretora) {
    const ms = [...new Set(lista.map((x) => x[1]))].map((moeda) => [moeda, mercadoEm(idc, moeda)]).filter((x) => x[1]);
    if (!ms.length) continue;
    if (idc === 'kraken') {
      const porS = new Map(ms.map(([moeda, m]) => [m.s, [moeda, m]]));
      for (const [, m] of ms) largar.push(kraken.pedirCanal('ticker', m.s));
      const dizer = (s) => { const x = porS.get(s), p = kraken.marcas.get(s); if (x && p && !parado) cb(idc, x[0], p.px / (x[1].e || 1)); };
      largar.push(kraken.mudou.ouvir(dizer));
      for (const s of porS.keys()) dizer(s);
      continue;
    }
    const volta = async () => {
      if (parado) return;
      if (!document.hidden) {
        try {
          const px = await MARCA[idc](ms);
          if (!parado) for (const [moeda, m] of ms) if (px[moeda] > 0) cb(idc, moeda, px[moeda] / (m.e || 1));
        } catch (e) { console.warn('preço mark', idc, e.message); }
      }
      if (!parado) relogios[idc] = setTimeout(volta, idc === 'lighter' ? 6000 : 4000);
    };
    volta();
  }
  return () => { parado = true; for (const f of largar) f(); for (const t of Object.values(relogios)) clearTimeout(t); };
}

export async function marcaAgora(idc, moeda) {
  const m = mercadoEm(idc, moeda);
  if (idc !== 'kraken') return n((await MARCA[idc]([[moeda, m]]))[moeda]) / (m.e || 1);
  return new Promise((ok, falha) => {
    const t = setTimeout(() => { parar(); falha(new Error('A Kraken não respondeu')); }, 8000);
    const parar = seguirMarcas([[idc, moeda]], (_, __, p) => { clearTimeout(t); setTimeout(() => parar(), 0); ok(p); });
  });
}
