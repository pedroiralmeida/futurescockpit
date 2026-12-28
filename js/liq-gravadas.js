// As liquidações que a app foi vendo em direto, guardadas neste browser. A Binance e a Bybit não guardam nenhuma: o que não se apanhar na
// altura perde-se. Com isto o painel não volta ao zero quando se reabre a app, e o gráfico de um trade passado tem as que se viram enquanto
// ele esteve aberto. Não se sincroniza entre dispositivos: cada um tem as que viu.
//
// Há um registo por moeda, bolsa e dia, com as somas de cada minuto e os bocados de tempo em que se esteve mesmo a ouvir. Sem estes, não se
// sabia distinguir um minuto sem liquidações de um minuto com a app fechada.
const BD = 'futurescockpit', LOJA = 'liquidacoes', DIA = 864e5, GUARDA = 120; // dias
let bd = null, arrumado = false;
const abrir = () => (bd ||= new Promise((ok, mal) => {
  const r = indexedDB.open(BD, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: ['moeda', 'bolsa', 'dia'] });
  r.onsuccess = () => { r.result.onclose = () => { bd = null; }; ok(r.result); }; r.onerror = () => mal(r.error);
  setTimeout(mal, 8000, new Error('a base de dados não responde')); // acontece em alguns browsers: as liquidações de agora não podem ficar à espera dela
}).catch((e) => { bd = null; throw e; }));
const espera = (r) => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
export const podeGravar = () => { try { return !!globalThis.indexedDB; } catch { return false; } }; // há browsers que nem deixam olhar para ela

// Junta os bocados de tempo [de, ate] que se tocam
export function unir(bocados) {
  const r = [];
  for (const [a, b] of bocados.filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0])) { const u = r.at(-1); if (u && a <= u[1]) u[1] = Math.max(u[1], b); else r.push([a, b]); }
  return r;
}
// Tira de um bocado de tempo os buracos em que a ligação esteve em baixo
export function semBuracos([de, ate], buracos) {
  let r = [[de, ate]];
  for (const [a, b] of buracos) r = r.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]])).filter(([x, y]) => y > x);
  return r;
}

// minutos: [{ t: segundos, longs, shorts }]. bocados: [[de, ate]] em milissegundos. Um minuto já gravado que se volte a ver ao mesmo tempo (o que
// estava a meio, ou outra janela da app aberta) conta uma vez; se foi visto em dois bocados seguidos, somam-se.
export async function gravar(moeda, bolsa, minutos, bocados) {
  const dias = new Map(), doDia = (d) => dias.get(d) || dias.set(d, { minutos: [], bocados: [] }).get(d);
  for (const m of minutos) if (m.longs || m.shorts) doDia(Math.floor((m.t * 1000) / DIA)).minutos.push(m);
  for (const [de, ate] of bocados) for (let d = Math.floor(de / DIA); d * DIA < ate; d++) doDia(d).bocados.push([Math.max(de, d * DIA), Math.min(ate, (d + 1) * DIA)]);
  if (!dias.size) return;
  const loja = (await abrir()).transaction(LOJA, 'readwrite').objectStore(LOJA);
  await Promise.all([...dias].map(async ([dia, x]) => {
    const r = (await espera(loja.get([moeda, bolsa, dia]))) || { moeda, bolsa, dia, minutos: {}, bocados: [] };
    for (const m of x.minutos) {
      const k = Math.floor((m.t - (dia * DIA) / 1000) / 60), a = r.minutos[k] || [0, 0], de = m.t * 1000;
      const junto = r.bocados.some(([b, c]) => x.bocados.some(([d, e]) => Math.max(b, d, de) < Math.min(c, e, de + 60000))) ? Math.max : (p, q) => p + q;
      r.minutos[k] = [junto(a[0], m.longs), junto(a[1], m.shorts)];
    }
    r.bocados = unir([...r.bocados, ...x.bocados]);
    await espera(loja.put(r));
  }));
  if (!arrumado) { arrumado = true; arrumar().catch((e) => console.warn(e)); }
}
// O que tem mais de uns meses sai, para não encher o dispositivo
async function arrumar() {
  const loja = (await abrir()).transaction(LOJA, 'readwrite').objectStore(LOJA), limite = Math.floor(Date.now() / DIA) - GUARDA;
  for (const k of await espera(loja.getAllKeys())) if (k[2] < limite) loja.delete(k);
}

// O que há gravado entre dois instantes (milissegundos): { minutos: [{ t, bolsa, longs, shorts }], bocados: { bolsa: [[de, ate]] } }
export async function lerGravadas(moeda, bolsas, de, ate) {
  const out = { minutos: [], bocados: {} };
  if (!podeGravar() || !(ate > de)) return out;
  const loja = (await abrir()).transaction(LOJA).objectStore(LOJA);
  await Promise.all(bolsas.map(async (bolsa) => {
    const rs = await espera(loja.getAll(IDBKeyRange.bound([moeda, bolsa, Math.floor(de / DIA)], [moeda, bolsa, Math.floor(ate / DIA)])));
    const b = unir(rs.flatMap((r) => r.bocados)).map(([x, y]) => [Math.max(x, de), Math.min(y, ate)]).filter(([x, y]) => y > x);
    if (b.length) out.bocados[bolsa] = b;
    for (const r of rs) for (const [k, [longs, shorts]] of Object.entries(r.minutos)) { const t = (r.dia * DIA) / 1000 + k * 60; if (t * 1000 >= de - 59999 && t * 1000 < ate) out.minutos.push({ t, bolsa, longs, shorts }); }
  }));
  return out;
}
