// O funding das posições simuladas. De tempos a tempos, quem está do lado com mais gente paga uma taxa a quem está do outro. É pouco de cada
// vez, mas numa posição aberta durante dias, ou numa moeda em que está quase toda a gente do mesmo lado, conta.
//
// Usa-se o que cada corretora cobrou mesmo. A Kraken e a Aster não o dizem a páginas web: dessas conta o que se viu com a app aberta e, no
// resto do tempo, o da Binance (ou da Gate), que costuma andar perto. Esse vai marcado como estimado.
import { horasDoFunding, fundingCobrado, fundingVisto } from './corretoras.js';
import { fundingDeFora } from './mercado.js';
import * as sim from './conta.js';
import { agora } from './hora.js';

const HORA = 3600000;
// As taxas entre dois instantes: [{ t, taxa, estimado }]
export async function taxasEntre(corretora, moeda, de, ate, { cobrado = fundingCobrado, visto = fundingVisto, deFora = fundingDeFora } = {}) {
  const certas = await cobrado(corretora, moeda, de, ate);
  if (certas) return certas;
  const vistas = visto(corretora, moeda), passo = horasDoFunding(corretora, vistas, de) * HORA, horas = [];
  for (let t = Math.floor(de / passo) * passo + passo; t <= ate; t += passo) horas.push(t);
  if (horas.every((t) => vistas.has(t))) return horas.map((t) => ({ t, taxa: vistas.get(t) }));
  const fora = await deFora(moeda, de - 16 * HORA, ate).catch((e) => { if (e.status === 400 || e.status === 404) return []; throw e; });
  if (!fora.length) { // as outras bolsas não têm esta moeda: conta ao menos o que se viu passar
    const viram = horas.filter((t) => vistas.has(t));
    if (!viram.length) throw new Error(`Não se sabe o funding de ${moeda}`);
    return viram.map((t) => ({ t, taxa: vistas.get(t) }));
  }
  // As da outra bolsa são quase sempre de oito em oito horas. Cada uma reparte-se pelas horas que cobre; as horas depois da última levam a dela.
  return horas.map((t) => {
    if (vistas.has(t)) return { t, taxa: vistas.get(t) };
    const i = fora.findIndex((x) => x.t >= t - 60000), k = i < 0 ? fora.length - 1 : i, dura = k > 0 ? fora[k].t - fora[k - 1].t : 8 * HORA;
    return { t, taxa: (fora[k].taxa * passo) / Math.min(24 * HORA, Math.max(HORA, dura)), estimado: true };
  });
}

let aCorrer = null;
const depoisDe = new Map(); // um par que falhou só se volta a tentar daí a uns minutos
// Conta o que falta em todas as posições. preco(p): o preço de agora, para se saber de quanto é a posição.
export function acertarFunding(preco = () => 0, taxas = taxasEntre) {
  return (aCorrer ||= (async () => {
    const pares = new Map(), fim = agora();
    for (const x of sim.fundingPorVer()) { const k = `${x.p.corretora}|${x.p.moeda}`; pares.set(k, [...(pares.get(k) || []), x]); }
    for (const [k, xs] of pares) {
      const [corretora, moeda] = k.split('|'), de = Math.min(...xs.map((x) => x.de)), passo = horasDoFunding(corretora, fundingVisto(corretora, moeda), de) * HORA;
      // Entre dois pagamentos não há nada para ver. A corretora demora um bocadinho a dizer quanto foi.
      if (Math.floor((fim - 90000) / passo) * passo <= de || fim < (depoisDe.get(k) || 0)) continue;
      try { const ts = await taxas(corretora, moeda, de, fim); for (const { p } of xs) sim.porFunding(p.id, ts, preco(p)); depoisDe.set(k, fim + (ts.length ? 0 : 600000)); } catch (e) { depoisDe.set(k, fim + 300000); console.warn('funding', k, e.message); }
    }
  })().finally(() => { aCorrer = null; }));
}
