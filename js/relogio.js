// A hora certa. As horas das posições e dos stops comparam-se com as das velas, que são as das bolsas, e com as dos outros dispositivos. Num
// dispositivo com o relógio uma hora atrasado, as velas de antes de se abrir uma posição pareciam ser de depois, e podiam fechá-la. Por isso
// pergunta-se a hora às bolsas e, se o relógio daqui estiver errado, conta-se com a diferença.
import { pedir, emissor } from './util.js';
import { local, gravarLocal } from './loja.js';
import { relogio } from './hora.js';

export const mudouHora = emissor();
const FONTES = [
  async () => (await pedir('https://data-api.binance.vision/api/v3/time', { espera: 6000 })).serverTime,
  async () => (await pedir('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"l2Book","coin":"BTC"}', espera: 6000 })).time,
  async () => (await pedir(`https://www.bitstamp.net/api/v2/ticker/btcusd/?_=${Date.now()}`, { espera: 6000 })).timestamp * 1000 + 500,
];
const CERTO = 5000; // até aqui, a diferença não faz mal nenhum
async function medir(fonte) {
  const a = Date.now(), t = Number(await fonte()), b = Date.now();
  if (!(t > 1.7e12) || b - a > 5000) throw new Error('sem hora');
  return t - (a + b) / 2;
}
// Devolve quanto o relógio daqui está atrasado (ou adiantado, se for negativo), em ms. Só se acredita que está errado se duas bolsas o disserem.
export async function acertar(fontes = FONTES) {
  const ds = [];
  for (const f of fontes) {
    try { ds.push(await medir(f)); } catch { continue; }
    if (Math.abs(ds.at(-1)) < CERTO) return mudar(0);
    const par = ds.slice(0, -1).find((d) => Math.abs(d - ds.at(-1)) < CERTO);
    if (par !== undefined) return mudar(Math.round((par + ds.at(-1)) / 2));
  }
  return relogio.desvio;
}
function mudar(d) {
  if (Math.abs(d - relogio.desvio) < CERTO && !!d === !!relogio.desvio) return relogio.desvio;
  relogio.desvio = local.desvio = d; gravarLocal(); mudouHora.emitir(d);
  return d;
}

// O relógio pode ser acertado com a app aberta: quando ele dá um salto, pergunta-se outra vez. O sono do dispositivo também parece um salto.
let antes = Date.now() - performance.now(), ultima = 0;
export function conferirHora() {
  const agora = Date.now() - performance.now(), saltou = Math.abs(agora - antes) > CERTO;
  if (!saltou && Math.abs(Date.now() - ultima) < 1800000) return;
  antes = agora; ultima = Date.now();
  acertar().catch(() => {});
}
