// Hot coins: as moedas que estão a negociar muito mais do que o normal delas.
//
// Há duas leituras, e as duas comparam cada moeda só com ela própria:
//   24 horas     o volume das últimas 24 horas a dividir pelo de um dia normal dessa moeda. Um dia normal é o dia do meio (a mediana)
//                dos últimos 30 dias completos: põem-se por ordem e fica-se com o do meio, para um dia fora de série não mexer na conta.
//   última hora  o volume da última hora completa a dividir pelo que é habitual a essa hora do dia: o valor do meio da mesma hora e
//                das duas vizinhas nos 7 dias anteriores (21 valores). A hora do dia pesa muito: às 15h UTC negoceia-se quase o dobro
//                de uma hora qualquer, e comparar com todas as horas dava muitos falsos alarmes.
// A de 24 horas é lenta (uma moeda fica lá muitas horas); a da última hora diz se ainda está a acontecer.
//
// O volume de 24 horas já vem na lista de moedas, de minuto a minuto, e não custa nenhum pedido. O dia normal de cada moeda pede-se
// uma vez por dia (UTC) e fica guardado: só a primeira abertura do dia faz muitos pedidos. A última hora só se vê nas moedas com o
// dia mais acima do normal, para não se fazerem centenas de pedidos de hora a hora.
import { mediana, emissor, adiar } from './util.js';
import * as mercado from './mercado.js';

const CHAVE = 'futurescockpit.quentes.v1', LIMITE = 250000; // acima deste número de letras não se guarda
// Ficam de fora as moedas presas ao dólar ou ao euro (o volume sobe e desce sem o preço sair do sítio) e as embrulhadas, que
// andam coladas a outra moeda
const FORA = new Set(['USDC', 'FDUSD', 'TUSD', 'USD1', 'USDE', 'USDS', 'RLUSD', 'BFUSD', 'RWUSD', 'XUSD', 'U', 'EUR', 'EURI', 'USDP', 'DAI', 'BUSD', 'PYUSD', 'AEUR', 'USDD',
  'WBTC', 'WBETH', 'BNSOL']);

export const OPCOES = {
  minimo: 3, // 24 horas: entra quem negociar pelo menos isto, em vezes um dia normal (2 vezes acontece em mais de um dia em cada dez)
  minimoHora: 5, // última hora: o mesmo, em vezes o habitual a essa hora
  // Volume mínimo em dólares, conforme a bolsa de onde vem o volume da moeda (nos futuros da Binance negoceia-se muito mais do que
  // à vista). Um número só vale para todas as bolsas.
  chao: { futuros: 30e6, vista: 5e6, hyperliquid: 5e6 }, // nas últimas 24 horas
  chaoHora: { futuros: 1.5e6, vista: 250e3, hyperliquid: 250e3 }, // na última hora
  dias: 30, diasMin: 14, // dias que contam para o dia normal; com menos história do que o mínimo, a moeda não se classifica
  vizinhasMin: 12, // das 21 horas com que se compara a última, quantas têm de existir
  candidatas: 120, // em quantas moedas se vê a última hora
  aoMesmoTempo: 6, // pedidos em simultâneo
  esperaHl: 2, // segundos entre pedidos à Hyperliquid, que deixa fazer poucos por minuto
  max: 50, // linhas da lista
  // Raramente há 50 moedas a passar dos mínimos. A lista completa-se até ao máximo com as seguintes mais acima do normal que tenham
  // pelo menos este volume. Num dia muito parado, as últimas podem estar no normal ou um pouco abaixo: o número de vezes diz isso.
  completar: true,
  chaoBaixo: { futuros: 5e6, vista: 1e6, hyperliquid: 1e6 }, // nas últimas 24 horas
  chaoBaixoHora: { futuros: 300e3, vista: 50e3, hyperliquid: 50e3 }, // na última hora
};
const porFonte = (x, fonte) => (typeof x === 'number' ? x : x?.[fonte] ?? Infinity);

// ---------- Contas ----------
// Dólares negociados numa vela. O volume vem em moedas: multiplica-se pelo preço médio dela, (máximo + mínimo + fecho) / 3.
export const emDolares = (k) => (k.v * (k.h + k.l + k.c)) / 3;

// Volume de um dia normal. velas: diárias, da mais antiga para a mais nova. A de hoje, que ainda está a formar-se, não conta.
export function normalDiario(velas, agora, { dias = OPCOES.dias, diasMin = OPCOES.diasMin } = {}) {
  const v = velas.filter((k) => k.t + 86400 <= agora).slice(-dias).map(emDolares).filter((x) => x > 0);
  return { normal: v.length >= diasMin ? mediana(v) : null, dias: v.length };
}
// A última hora completa e o que é habitual a essa hora: a mediana da mesma hora e das duas vizinhas nos 7 dias anteriores.
// velas: de 1 hora (172 chegam). Se faltar a vela da última hora, não há leitura.
export function normalHorario(velas, agora, { vizinhasMin = OPCOES.vizinhasMin } = {}) {
  const completas = velas.filter((k) => k.t + 3600 <= agora), u = completas.at(-1);
  if (!u || u.t + 7200 <= agora) return { normal: null, ultima: null };
  const de = new Map(completas.map((k) => [k.t, emDolares(k)])), v = [];
  for (let dia = 1; dia <= 7; dia++) for (const d of [-1, 0, 1]) { const x = de.get(u.t - (24 * dia + d) * 3600); if (x > 0) v.push(x); }
  return { normal: v.length >= vizinhasMin ? mediana(v) : null, ultima: emDolares(u) };
}
// As moedas da lista, da mais fora do normal para a menos. modo: 'dia' (últimas 24 horas) ou 'hora' (última hora). Têm lugar primeiro
// as que passam do mínimo e do chão; os lugares que sobrarem são das seguintes mais acima do normal (ver 'completar').
// Cada linha é { moeda, fonte, px, var24, vol, normal, vezes, volHora, horaNormal, vezesHora }.
export function ordenar(linhas, modo = 'dia', opcoes = {}) {
  const o = { ...OPCOES, ...opcoes }, hora = modo === 'hora', q = hora ? 'vezesHora' : 'vezes', vol = hora ? 'volHora' : 'vol';
  const porVezes = (a, b) => b[q] - a[q] || b.vol - a.vol, passa = (l, minimo, chao) => l[q] >= minimo && l[vol] >= porFonte(chao, l.fonte);
  const certas = linhas.filter((l) => passa(l, hora ? o.minimoHora : o.minimo, hora ? o.chaoHora : o.chao)).sort(porVezes).slice(0, o.max);
  if (!o.completar || certas.length >= o.max) return certas;
  const ja = new Set(certas), resto = linhas.filter((l) => !ja.has(l) && l[q] > 0 && passa(l, 0, hora ? o.chaoBaixoHora : o.chaoBaixo)).sort(porVezes);
  return [...certas, ...resto.slice(0, o.max - certas.length)].sort(porVezes);
}

// ---------- Recolha ----------
// opcoes: qualquer valor de OPCOES. Nos testes também se trocam a lista de moedas, as velas, o relógio e o sítio onde se guarda.
export function criarQuentes(opcoes = {}) {
  const o = { ...OPCOES, moedas: mercado.moedas, mudouLista: mercado.mudouLista, fonteDe: mercado.fonteDe, velas: mercado.velas,
    agora: () => Date.now() / 1000, escondido: () => globalThis.document?.hidden === true, emLinha: () => globalThis.navigator?.onLine !== false,
    memoria: globalThis.localStorage, ...opcoes };
  const mudou = emissor(), pendentes = new Map(), aCorrer = new Map(), falhas = new Map();
  const pausas = {}; // por bolsa: até quando não se lhe pede nada, depois de ela pedir para abrandar
  let g = null, ligado = false, ativos = 0, seguidas = 0, proximoHl = 0, relogio = null, espera = null, largar = null;

  // O que fica guardado. d: dia normal de cada moeda, [fonte, dólares, dias], válido no dia `dia` (UTC). u: última hora de cada
  // moeda, [fonte, dólares dessa hora, dólares do habitual], válida na hora `hora`. Um zero no normal quer dizer "já se viu e não há
  // história que chegue". A fonte fica junta porque o volume de uma bolsa não se compara com o de outra.
  const vazio = (dia) => ({ v: 1, dia, hora: 0, d: {}, u: {} });
  const eObjeto = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  function acertar() {
    const t = o.agora(), dia = Math.floor(t / 86400), hora = Math.floor(t / 3600);
    if (!g) {
      try { const x = JSON.parse(o.memoria?.getItem(CHAVE)); if (x?.v === 1 && eObjeto(x.d) && eObjeto(x.u)) g = x; } catch { /* estragado ou sem autorização: começa do zero */ }
      g ||= vazio(dia);
    }
    if (g.dia !== dia) { g = vazio(dia); falhas.clear(); }
    if (g.hora !== hora) { g.hora = hora; g.u = {}; }
  }
  const gravar = () => { try { const s = JSON.stringify(g); if (s.length <= LIMITE) o.memoria?.setItem(CHAVE, s); } catch { /* sem espaço: fica só em memória */ } };
  const gravarDepois = adiar(gravar, 1500);

  // ---------- Que moedas ----------
  // A bolsa de onde vêm o volume e as velas da moeda (é a mesma: o campo `de` da lista de moedas)
  const fonteDa = (m) => o.fonteDe(m.moeda)?.fonte || '';
  // As que se veem: com gráfico, sem as que ficam de fora e com volume que chegue para poderem entrar numa das duas listas. O que
  // se negociou numa hora está dentro das últimas 24, por isso quem não chega ao chão da hora em 24 horas não entra em nenhuma.
  const universo = () => [...o.moedas.values()].filter((m) => m.px > 0 && !FORA.has(m.moeda) && fonteDa(m) && m.vol >= porFonte(o.chaoHora, fonteDa(m)));
  function linhas() {
    acertar();
    const r = [];
    for (const m of universo()) {
      const fonte = fonteDa(m), f = fonte[0], d = g.d[m.moeda];
      if (d?.[0] !== f || !(d[1] > 0)) continue;
      const u = g.u[m.moeda], ha = u?.[0] === f && u[1] >= 0 && u[2] > 0;
      r.push({ moeda: m.moeda, fonte, px: m.px, var24: m.var24, vol: m.vol, normal: d[1], vezes: m.vol / d[1], volHora: ha ? u[1] : null, horaNormal: ha ? u[2] : null, vezesHora: ha ? u[1] / u[2] : null });
    }
    return r;
  }
  // Onde se vê a última hora: as da lista de 24 horas e, a seguir, as que têm o dia mais acima do normal
  function candidatas() {
    const todas = linhas(), lista = ordenar(todas, 'dia', o), ja = new Set(lista.map((l) => l.moeda));
    return [...lista, ...todas.filter((l) => !ja.has(l.moeda)).sort((a, b) => b.vezes - a.vezes)].slice(0, Math.max(o.candidatas, lista.length));
  }

  // ---------- Pedidos ----------
  // Quantos pedidos de um tipo ('d|' dia normal, 'h|' última hora) estão na fila ou a meio. semHl: sem contar com os da Hyperliquid.
  const faltam = (tipo, semHl) => [...pendentes, ...aCorrer].filter(([k, x]) => k.startsWith(tipo) && !(semHl && x.fonte === 'hyperliquid')).length;
  const podeTentar = (chave) => !pendentes.has(chave) && !aCorrer.has(chave) && !(falhas.get(chave)?.ate > o.agora());
  async function verDia(moeda, f) {
    const v = await o.velas(moeda, '1d', { limite: o.dias + 1 }), t = o.agora();
    if (Math.floor(t / 86400) !== g.dia) return; // o dia virou a meio do pedido: já não serve
    const { normal, dias } = normalDiario(v, t, o);
    g.d[moeda] = [f, normal ? Math.round(normal) : 0, dias];
  }
  async function verHora(moeda, f) {
    const v = await o.velas(moeda, '1h', { limite: 172 }), t = o.agora(); // 7 dias, as horas vizinhas, a última completa e a que está a formar-se
    if (Math.floor(t / 3600) !== g.hora) return;
    const { normal, ultima } = normalHorario(v, t, o);
    g.u[moeda] = [f, ultima === null ? -1 : Math.round(ultima), normal ? Math.round(normal) : 0];
  }

  // Vê o que falta saber e põe-no na fila. Chama-se sempre que a lista de moedas muda (de minuto a minuto) e de 30 em 30 segundos.
  function rever() {
    if (!ligado) return;
    acertar();
    for (const m of universo().sort((a, b) => b.vol - a.vol)) { // primeiro as que negoceiam mais
      const fonte = fonteDa(m), chave = `d|${m.moeda}`;
      if (g.d[m.moeda]?.[0] !== fonte[0] && podeTentar(chave)) pendentes.set(chave, { fonte, fazer: () => verDia(m.moeda, fonte[0]) });
    }
    // A última hora só depois de se saber o dia normal das moedas, que é o que diz quais são as candidatas (não se espera pelas da
    // Hyperliquid, que vêm devagar: entram quando chegarem). E só uns segundos depois de a hora virar, para as bolsas já terem a
    // vela fechada.
    if (!faltam('d|', true) && o.agora() % 3600 >= 20) for (const l of candidatas()) {
      const chave = `h|${l.moeda}`;
      if (g.u[l.moeda]?.[0] !== l.fonte[0] && podeTentar(chave)) pendentes.set(chave, { fonte: l.fonte, fazer: () => verHora(l.moeda, l.fonte[0]) });
    }
    encher(); mudou.emitir();
  }
  const depois = (s) => { clearTimeout(espera); espera = setTimeout(encher, s * 1000 + 20); };
  // Arranca pedidos até ao máximo em simultâneo. Com o ecrã escondido ou sem rede não arranca nenhum; a uma bolsa em pausa não se pede.
  function encher() {
    clearTimeout(espera); espera = null;
    if (!ligado || o.escondido() || !o.emLinha()) return;
    const t = o.agora();
    let hl = false, acorda = Infinity; // acorda: quando vale a pena voltar a olhar para a fila
    for (const [chave, tarefa] of pendentes) {
      if (ativos >= o.aoMesmoTempo) break;
      if (t < pausas[tarefa.fonte]) { acorda = Math.min(acorda, pausas[tarefa.fonte]); continue; }
      if (tarefa.fonte === 'hyperliquid') { // um de cada vez, com intervalo
        if (hl || t < proximoHl) { acorda = Math.min(acorda, Math.max(proximoHl, t + 0.03)); continue; }
        hl = true; proximoHl = t + o.esperaHl;
      }
      pendentes.delete(chave); correr(chave, tarefa);
    }
    if (acorda < Infinity) depois(acorda - t);
  }
  async function correr(chave, tarefa) {
    ativos++; aCorrer.set(chave, tarefa);
    try { await tarefa.fazer(); falhas.delete(chave); seguidas = 0; } catch (e) {
      // Falhou: volta a tentar-se mais tarde, cada vez com mais intervalo (1, 2, 4… até 15 minutos)
      const n = (falhas.get(chave)?.n || 0) + 1;
      falhas.set(chave, { n, ate: o.agora() + Math.min(900, 60 * 2 ** (n - 1)) }); seguidas++;
      if (e?.status === 429 || e?.status === 418) pausas[tarefa.fonte] = o.agora() + 90; // essa bolsa pediu para abrandar
    }
    ativos--; aCorrer.delete(chave); gravarDepois();
    if (!ligado) return;
    // Acabaram os dias normais (ou acabou tudo): vê-se o que falta, que agora pode ser a última hora das candidatas
    if (!faltam('d|', true) && (chave.startsWith('d|') || (!pendentes.size && !ativos))) rever(); else { encher(); mudou.emitir(); }
  }

  return {
    mudou, // avisa quando a lista ou o progresso mudam
    opcoes: o, // os valores em uso (mínimos, chãos, quantas candidatas)
    // Passa a seguir a lista de moedas e a pedir o que faltar
    comecar() {
      if (ligado) return;
      ligado = true; seguidas = 0;
      largar = o.mudouLista.ouvir(rever); relogio = setInterval(rever, 30000);
      globalThis.document?.addEventListener('visibilitychange', rever); globalThis.addEventListener?.('online', rever);
      rever();
    },
    // Deixa de pedir. O que estiver a meio acaba e fica guardado.
    parar() {
      if (!ligado) return;
      ligado = false; largar?.(); clearInterval(relogio); clearTimeout(espera); espera = null;
      globalThis.document?.removeEventListener('visibilitychange', rever); globalThis.removeEventListener?.('online', rever);
      pendentes.clear(); if (g) gravar();
    },
    // As moedas fora do normal, por ordem. modo: 'dia' (24 horas) ou 'hora' (última hora).
    lista: (modo = 'dia') => ordenar(linhas(), modo, o),
    // Como vai a recolha: { semLista, total, feitas, aCarregar, horas: { total, feitas, aCarregar }, erro: '' | 'rede' | 'bolsas' }
    estado() {
      acertar();
      const u = universo(), c = candidatas();
      return { semLista: !o.moedas.size, total: u.length, feitas: u.filter((m) => g.d[m.moeda]?.[0] === fonteDa(m)[0]).length, aCarregar: faltam('d|') > 0,
        horas: { total: c.length, feitas: c.filter((l) => g.u[l.moeda]?.[0] === l.fonte[0]).length, aCarregar: faltam('h|') > 0 },
        erro: !o.emLinha() ? 'rede' : seguidas >= 6 ? 'bolsas' : '' };
    },
  };
}
