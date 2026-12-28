// Uma segunda cópia do que não se pode perder (posições, ordens, saldos), na base de dados do browser. O resto da app guarda no
// localStorage; se esse ficar vazio, estragado ou cheio, ao abrir junta-se o que está aqui. Fica a última e uma por dia, durante uma semana.
const BD = 'futurescockpit-copia', LOJA = 'copias', DIAS = 7;
let bd = null;
const abrir = () => (bd ||= new Promise((ok, falha) => {
  const r = indexedDB.open(BD, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); bd = null; }; r.result.onclose = () => { bd = null; }; ok(r.result); };
  r.onerror = () => falha(r.error); r.onblocked = () => falha(new Error('base de dados ocupada'));
  setTimeout(falha, 8000, new Error('a base de dados não responde')); // acontece em alguns browsers; da próxima vez pede-se outra vez
}).catch((e) => { bd = null; throw e; }));
const pedido = (r) => new Promise((ok, falha) => { r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error); });

export async function guardarCopia(texto, agora = Date.now()) {
  const t = (await abrir()).transaction(LOJA, 'readwrite'), l = t.objectStore(LOJA), dia = (ms) => new Date(ms).toISOString().slice(0, 10);
  l.put(texto, 'ultima'); l.put(texto, dia(agora));
  for (const k of await pedido(l.getAllKeys())) if (k !== 'ultima' && k < dia(agora - DIAS * 864e5)) l.delete(k);
  await new Promise((ok, falha) => { t.oncomplete = ok; t.onerror = t.onabort = () => falha(t.error); });
}
// A última cópia que se consiga ler, ou null. ja: o texto que se leu do outro sítio. Se a última for igual (é o costume), não traz nada: null.
export async function lerCopia(ja = null) {
  const l = (await abrir()).transaction(LOJA).objectStore(LOJA), ks = (await pedido(l.getAllKeys())).sort().reverse();
  for (const k of ks) { try { const t = await pedido((await abrir()).transaction(LOJA).objectStore(LOJA).get(k)); if (t === ja) return null; return JSON.parse(t); } catch { /* estragada: vê-se a anterior */ } }
  return null;
}
