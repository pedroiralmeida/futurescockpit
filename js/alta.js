// Em alta: as moedas que mais subiram nos últimos 5 dias, só entre as que têm um market cap acima do mínimo.
//
//   subida      o preço de agora a dividir pelo de há 120 horas, que é a abertura da vela de 1 hora dessa altura
//   market cap  as moedas em circulação (capitalizacao.js) vezes o preço de agora
//   mexe        quanto o preço anda num dia, do mínimo ao máximo: a média dos últimos 14 dias completos, em percentagem da abertura de cada um. É o ATR,
//               dito em percentagem. Foi o que melhor separou, nos preços desde 2022, as moedas da lista que a seguir subiram muito (e as que caíram)
//
// O preço de agora vem na lista de moedas, de minuto a minuto. O de há 5 dias pede-se com as 24 velas seguintes: dá para o resto do dia, e cada moeda só
// custa um pedido. O desenho dos últimos dias e o que a moeda mexe só se pedem para as que estão na lista.
import { emissor, adiar } from './util.js';
import { criarFila } from './fila.js';
import { FORA } from './quentes.js';
import { emCirculacao } from './capitalizacao.js';
import * as mercado from './mercado.js';

const CHAVE = 'futurescockpit.alta.v1', LIMITE = 400000; // acima deste número de letras não se guarda
export const OPCOES = {
  capMinimo: 50e6, // dólares
  horas: 120, // 5 dias
  max: 50, // linhas da lista
  capDura: 12, // de quantas em quantas horas se volta a perguntar pelas moedas em circulação
  desenho: 4, // cada ponto do desenho são 4 horas
  dias: 14, diasMin: 5, // dias que contam para o que a moeda mexe; com menos do que o mínimo, não se diz
  aoMesmoTempo: 12, esperaHl: 2, // ver fila.js
};

// Quanto o preço anda por dia, em média. velas: diárias, da mais antiga para a mais nova. A de hoje, que ainda está a formar-se, não conta.
export function mexePorDia(velas, agora, { dias, diasMin } = OPCOES) {
  const v = velas.filter((k) => k.t + 86400 <= agora && k.o > 0).slice(-dias).map((k) => (k.h - k.l) / k.o);
  return v.length >= diasMin ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// opcoes: qualquer valor de OPCOES. Nos testes também se trocam as bolsas, o relógio e o sítio onde se guarda.
export function criarAlta(opcoes = {}) {
  const o = { ...OPCOES, moedas: mercado.moedas, mudouLista: mercado.mudouLista, fonteDe: mercado.fonteDe, velas: mercado.velas, emCirculacao,
    agora: () => Date.now() / 1000, escondido: () => globalThis.document?.hidden === true, emLinha: () => globalThis.navigator?.onLine !== false,
    memoria: globalThis.localStorage, ...opcoes };
  const mudou = emissor(), fila = criarFila({ ...o, acabou }), { faltam, pode } = fila, desenhos = new Map();
  let g = null, ligado = false, relogio = null, largar = null;
  let serve = null; // o filtro: diz se uma moeda entra. Sem ele entram todas.

  // O que fica guardado. cap: { t, de, c }, as moedas em circulação e quando se perguntou. p: preços de há 5 dias, moeda -> [fonte, hora do primeiro,
  // [preços de hora a hora]]. Uma lista vazia quer dizer "já se viu e não há": a moeda tem menos de 5 dias. m: o que cada uma mexe, moeda -> [fonte, dia
  // (UTC) em que se viu, valor], com zero se não houver dias que cheguem.
  const eObjeto = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  function ler() {
    if (g) return;
    try { const x = JSON.parse(o.memoria?.getItem(CHAVE)); if (x?.v === 1 && eObjeto(x.p) && (!x.cap || eObjeto(x.cap.c))) g = x; } catch { /* estragado ou sem autorização: começa do zero */ }
    g ||= { v: 1, cap: null, p: {} };
    if (!eObjeto(g.m)) g.m = {};
  }
  const gravar = () => { try { const s = JSON.stringify(g); if (s.length <= LIMITE) o.memoria?.setItem(CHAVE, s); } catch { /* sem espaço: fica só em memória */ } };
  const gravarDepois = adiar(gravar, 1500);

  // ---------- Que moedas ----------
  const ha5dias = () => Math.floor(o.agora() / 3600) - o.horas, hoje = () => Math.floor(o.agora() / 86400); // em horas e em dias
  const comPreco = () => [...o.moedas.values()].filter((m) => m.px > 0 && !FORA.has(m.moeda) && o.fonteDe(m.moeda));
  const cap = (m) => (g.cap?.c[m.moeda] || 0) * m.px;
  const universo = () => (g.cap ? comPreco().filter((m) => cap(m) >= o.capMinimo) : []);
  // O preço de há 5 dias: undefined se ainda não se perguntou (ou se já passou o que se sabia), null se a moeda não o tem
  function antes(m) {
    const x = g.p[m.moeda], i = x ? ha5dias() - x[1] : -1;
    if (!x || x[0] !== o.fonteDe(m.moeda).fonte[0] || i < 0 || i > 23) return undefined;
    return x[2][i] ?? null;
  }
  function linhas() {
    const r = [];
    for (const m of universo()) { const a = antes(m); if (a > 0) r.push({ moeda: m.moeda, px: m.px, var24: m.var24, cap: cap(m), antes: a, sobe: m.px / a - 1, mexe: g.m[m.moeda]?.[2] || null }); }
    return r;
  }
  const lista = () => linhas().filter((l) => !serve || serve(l.moeda)).sort((a, b) => b.sobe - a.sobe).slice(0, o.max);

  // ---------- Pedidos ----------
  // 'c|' as moedas em circulação, 'p|' o preço de há 5 dias, 'l|' o desenho, 'm|' o que a moeda mexe
  async function verCap() {
    const x = await o.emCirculacao(comPreco, o.capMinimo * 0.8, o.agora() - g.cap?.t < 7 * 86400), t = o.agora();
    if (!Object.keys(x.c).length) throw new Error('Sem market caps');
    g.cap = { t: x.de === 'coingecko' ? t : t - o.capDura * 3600 + 600, de: x.de, c: Object.fromEntries(Object.entries(x.c).map(([m, q]) => [m, Number(q.toPrecision(6))])) }; // com a reserva, tenta-se outra vez daí a 10 minutos
    for (const x of [g.p, g.m]) for (const m in x) if (!g.cap.c[m]) delete x[m];
  }
  async function verAntes(moeda, f) {
    const h = ha5dias(), v = await o.velas(moeda, '1h', { desde: h * 3600, ate: (h + 24) * 3600 - 1, limite: 24 }), de = new Map(v.map((k) => [k.t / 3600 - h, k.o]));
    // Faltar uma vela é não ter havido negócio nessa hora: o preço era o da anterior. Sem nenhuma antes, a moeda ainda não existia.
    const p = Array(24); let px = null; for (let i = 0; i < 24; i++) p[i] = px = de.has(i) ? Number(de.get(i).toPrecision(6)) : px;
    g.p[moeda] = [f, h, px ? p : []];
  }
  async function verDesenho(moeda) {
    const n = o.horas / o.desenho;
    desenhos.set(moeda, { t: o.agora(), v: (await o.velas(moeda, `${o.desenho}h`, { limite: n + 1 })).slice(-n - 1).map((k) => k.o) });
  }

  async function verMexe(moeda, f) {
    const d = hoje(), x = mexePorDia(await o.velas(moeda, '1d', { limite: o.dias + 1 }), o.agora(), o);
    g.m[moeda] = [f, d, x ? Number(x.toPrecision(4)) : 0];
  }

  // Vê o que falta saber e põe-no na fila. Chama-se sempre que a lista de moedas muda (de minuto a minuto) e de 30 em 30 segundos.
  function rever() {
    if (!ligado) return;
    ler();
    if (o.moedas.size && !(o.agora() - g.cap?.t < o.capDura * 3600) && pode('c|')) fila.por('c|', 'cap', verCap);
    for (const m of universo().sort((a, b) => b.vol - a.vol)) {
      const { fonte } = o.fonteDe(m.moeda), chave = `p|${m.moeda}`;
      if (antes(m) === undefined && pode(chave)) fila.por(chave, fonte, () => verAntes(m.moeda, fonte[0]));
    }
    if (g.cap && !faltam('p|')) for (const l of lista()) {
      const { fonte } = o.fonteDe(l.moeda), d = `l|${l.moeda}`, x = `m|${l.moeda}`, m = g.m[l.moeda];
      if (!(o.agora() - desenhos.get(l.moeda)?.t < o.desenho * 3600) && pode(d)) fila.por(d, fonte, () => verDesenho(l.moeda));
      if ((m?.[0] !== fonte[0] || m[1] !== hoje()) && pode(x)) fila.por(x, fonte, () => verMexe(l.moeda, fonte[0]));
    }
    fila.encher(); mudou.emitir();
  }
  function acabou(chave) {
    if (!chave.startsWith('l|')) gravarDepois();
    if (!ligado) return;
    if (chave === 'c|' || (chave.startsWith('p|') && !faltam('p|'))) rever(); else { fila.encher(); mudou.emitir(); }
  }

  return {
    mudou, // avisa quando a lista ou o progresso mudam
    opcoes: o,
    comecar() {
      if (ligado) return;
      ligado = true; fila.ligar();
      largar = o.mudouLista.ouvir(rever); relogio = setInterval(rever, 30000);
      globalThis.document?.addEventListener('visibilitychange', rever); globalThis.addEventListener?.('online', rever);
      rever();
    },
    parar() {
      if (!ligado) return;
      ligado = false; fila.parar(); largar?.(); clearInterval(relogio);
      globalThis.document?.removeEventListener('visibilitychange', rever); globalThis.removeEventListener?.('online', rever);
      if (g) gravar();
    },
    // Da que mais subiu para a que menos subiu. Cada linha é { moeda, px, var24, cap, antes, sobe, mexe }. mexe é null enquanto não se souber.
    lista() { ler(); return lista(); },
    // Os preços dos últimos 5 dias, de 4 em 4 horas, a acabar no de agora. null enquanto não se souberem.
    desenho(moeda) { const x = desenhos.get(moeda); return x ? [...x.v, o.moedas.get(moeda)?.px].filter((y) => y > 0) : null; },
    // Só as moedas para que f(moeda) dá verdadeiro, ou todas se f for null
    filtrar(f) { serve = f; rever(); },
    // Como vai a recolha: { semLista, semCap, de, total, feitas, aCarregar, erro: '' | 'rede' | 'cap' | 'bolsas' }
    estado() {
      ler();
      const u = universo(), feitas = u.filter((m) => antes(m) !== undefined).length, falhou = !pode('c|') && !faltam('c|');
      return { semLista: !o.moedas.size, semCap: !g.cap, de: g.cap?.de || '', total: u.length, feitas, aCarregar: faltam('c|') + faltam('p|') > 0,
        erro: !o.emLinha() ? 'rede' : !g.cap && falhou ? 'cap' : fila.seguidas() >= 6 ? 'bolsas' : '' };
    },
  };
}
