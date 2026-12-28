// Vigia as posições simuladas. Cada preço mark que chega pode disparar um stop, um alvo, uma liquidação ou uma ordem à espera. Aqui trata-se do
// que corre mal com os preços: um que não faz sentido, uma corretora que deixou de os mandar, uma ligação que caiu, a app que esteve fechada.
//
// Para cada moeda em cada corretora sabe-se até quando se esteve a olhar (vistos). Sempre que houver um buraco, vai-se ver às velas o que
// aconteceu nele antes de se ligar ao preço de agora: um stop em que o preço tocou e voltou para trás tem de contar.
import { estado, local, gravar, gravarLocal } from './loja.js';
import * as sim from './conta.js';
import * as contas from './contas.js';
import { livroAgora, velasDe, loteDeVelas, guardaDeVelas } from './corretoras.js';
import { precoDaLista, velas as velasDoGrafico, fonteDe, garantirMoeda } from './mercado.js';
import { confirmarSync, ligado as syncLigado } from './sincronizar.js';
import { dormir, limitar, mediana } from './util.js';
import { agora as hora } from './hora.js';

const BURACO = 20000; // sem preço durante mais do que isto, o que se passou entretanto vê-se pelas velas
const CEGO = 45000; // e se continuar sem chegar nenhum, vão-se vendo as velas de vez em quando
const SALTO = 0.08, SALTO_GRANDE = 0.3; // um preço que muda tanto de uma vez só conta depois de confirmado
const NOMES_TF = { 60: '1m', 300: '5m', 900: '15m', 3600: '1h', 14400: '4h' };

// ---------- As velas de um buraco ----------
// Velas de um minuto até onde der. Num buraco grande, as do meio são mais largas, mas o princípio continua a ser de um minuto: é aí que calham
// a hora a que se abriu a posição e a do último ajuste, e o que é de antes delas não pode contar.
// guarda: há bolsas que só têm as últimas velas de cada tamanho. O tamanho tem de ser um que ainda chegue ao princípio do buraco, senão as
// primeiras horas ficavam por ver sem ninguém dar por isso; quem já não tem as de um minuto dessa altura (tem), começa pela vela larga.
const TAMANHOS = [60, 300, 900, 3600, 14400], chega = (s, desde, ate, guarda) => (ate - desde) / s <= guarda - 2;
const tamanho = (lote, desde, ate, guarda, max = 6) => TAMANHOS.find((s) => (ate - desde) / s <= lote * max && chega(s, desde, ate, guarda)) || 14400;
const viragem = (s, desde, ate) => Math.min(ate, Math.ceil(desde / s) * s);
export async function velasDoBuraco(pedir, lote, desde, ate, guarda = Infinity, tem = guarda) {
  const s = tamanho(lote, desde, ate, guarda);
  if (s === 60 || !chega(60, desde, ate, tem)) return pedir(s, desde, ate);
  const vira = viragem(s, desde, ate), [a, b] = await Promise.all([vira > desde ? pedir(60, desde, vira - 1) : [], pedir(s, vira, ate)]);
  return [...a, ...b];
}
// As da bolsa do gráfico, no preço dela. guarda: a da corretora com que se vão comparar, para virem do mesmo tamanho.
const daBolsaSo = (moeda) => (fonteDe(moeda)?.fonte === 'hyperliquid' ? guardaDeVelas('hyperliquid') : Infinity);
async function velasDaBolsa(moeda, desde, ate, lote, guarda = Infinity) {
  await garantirMoeda(moeda);
  if (!fonteDe(moeda)) throw new Error(`Não há velas de ${moeda}`);
  const tem = daBolsaSo(moeda);
  return velasDoBuraco(async (s, a, b) => { const v = []; for (let x = Math.floor(a / s) * s; x <= b; x += 1000 * s) v.push(velasDoGrafico(moeda, NOMES_TF[s], { desde: x, ate: Math.floor(Math.min(b, x + 1000 * s - 1)), limite: 1000 })); return (await Promise.all(v)).flat(); }, lote, desde, ate, Math.min(guarda, tem), tem);
}
const vezes = (v, k) => v.map((x) => ({ ...x, o: x.o * k, h: x.h * k, l: x.l * k, c: x.c * k })), perto = (k) => Math.abs(k - 1) < 0.01;
const DE_MARK = ['okx', 'aster']; // as velas destas são do preço mark, que é por onde os stops disparam. As das outras são dos negócios que lá se fizeram.
// Numa corretora com pouca gente, um negócio sozinho pode ir parar longe do preço sem o mark se mexer: um stop não disparava. Por isso, uma ponta
// que não apareça também na bolsa do gráfico corta-se à altura da de lá, com 0,2 % de folga.
// vira: se a corretora já não tem as velas de um minuto do princípio, até esse instante usam-se as da outra, encostadas ao preço desta.
export function aparar(v, daBolsa, vira = 0) {
  const w = new Map(daBolsa.map((x) => [x.t, x])), ks = v.filter((x) => x.t >= vira && w.has(x.t)).map((x) => x.c / w.get(x.t).c), k = mediana(ks);
  if (!ks.length || !perto(k)) return v;
  const antes = vezes(daBolsa.filter((x) => x.t < vira), k), resto = antes.length ? v.filter((x) => x.t >= vira) : v;
  return [...antes, ...resto.map((x) => { const y = x.t >= vira && w.get(x.t); return y ? { ...x, h: Math.max(x.o, x.c, Math.min(x.h, y.h * k * 1.002)), l: Math.min(x.o, x.c, Math.max(x.l, y.l * k * 0.998)) } : x; })];
}
// As velas de uma corretora: as dela, se as der. Senão (a Kraken), ou se não responder, as da bolsa do gráfico, encostadas ao preço dela: há
// sempre uma pequena diferença entre as duas, que chegava para disparar um stop a mais ou a menos.
// px: o último preço que se viu nela, e quando. Se já for antigo, compara-se com a vela desse instante e não com a de agora.
const acertos = new Map();
export async function velasDaPosicao(corretora, moeda, desde, ate, px, quando = ate) {
  const lote = Math.min(1000, loteDeVelas(corretora, moeda)), par = `${corretora}|${moeda}`;
  if (lote) {
    try {
      const tem = guardaDeVelas(corretora), s = tamanho(lote, desde, ate, tem);
      const [v, w] = await Promise.all([velasDoBuraco((x, a, b) => velasDe(corretora, moeda, x, a, b), lote, desde, ate, tem), DE_MARK.includes(corretora) ? null : velasDaBolsa(moeda, desde, ate, lote, tem).catch(() => null)]);
      const iguais = w && tamanho(lote, desde, ate, Math.min(tem, daBolsaSo(moeda))) === s; // só se comparam velas do mesmo tamanho
      if (v.length) return iguais ? aparar(v, w, chega(60, desde, ate, tem) ? 0 : viragem(s, desde, ate)) : v;
    } catch (e) { console.warn('velas', corretora, moeda, e.message); }
  }
  const v = await velasDaBolsa(moeda, desde, ate, 1000), u = v.at(-1);
  if (!u) return v;
  if (px > 0 && ate - quando < 5) { if (perto(px / u.c)) acertos.set(par, px / u.c); } else if (px > 0 && !acertos.has(par)) {
    const x = v.findLast((y) => y.t <= quando), k = x && px / limitar(px, x.l, x.h);
    return k && perto(k) ? vezes(v, k) : v;
  }
  return acertos.has(par) ? vezes(v, acertos.get(par)) : v;
}

// O preço da mesma moeda noutro sítio, para tirar a teima quando o da corretora dá um salto enorme. null se não houver.
async function precoDeFora(moeda) {
  try { await garantirMoeda(moeda); const v = fonteDe(moeda) && await velasDoGrafico(moeda, '1m', { limite: 1 }); return v?.at(-1)?.c > 0 ? v.at(-1).c : null; } catch { return null; }
}

export function criarVigia({ contar = () => {}, mudou = () => {}, pedirVelas = velasDaPosicao, livro = livroAgora, deFora = precoDeFora, confirmar = confirmarSync, sincroniza = syncLigado } = {}) {
  const suspeitos = new Map(), aOlhar = new Set(), aConfirmar = new Set(), falhas = new Map(), estranhos = new Map(), daVela = new Map(), nasceu = hora();
  let pronto = false;
  const chave = (x) => `${x.corretora}|${x.moeda}`, partes = (k) => k.split('|');
  const daqui = (k) => [...sim.posicoes(), ...sim.ordens()].filter((x) => chave(x) === k);
  const pares = () => [...new Set([...sim.posicoes(), ...sim.ordens()].map(chave))];

  // Até quando se esteve a olhar para uma moeda, aqui ou noutro dispositivo. O que ainda não existia nessa altura não conta como buraco.
  function vistoAte(k) {
    const v = Math.max(local.vistos[k] || 0, estado.sim.vistos[k] || 0) || Math.max(local.visto || 0, estado.sim.visto || 0), xs = daqui(k);
    return Math.min(hora(), Math.max(v, xs.length ? Math.min(...xs.map((x) => x.aberta || x.criada || 0)) : hora()));
  }
  function marcarVisto(k, t) {
    if (t > (local.vistos[k] || 0) || local.vistos[k] > t + 60000) local.vistos[k] = t; // o segundo caso: o relógio andou para trás
    const ps = pares(), todos = Math.min(...ps.map((x) => local.vistos[x] || 0));
    if (ps.length) local.visto = Math.max(local.visto || 0, todos); // é o que as versões antigas da app leem: até quando se viram todas
    gravarLocal();
    // Os outros dispositivos ficam a saber, de cinco em cinco minutos, até quando se esteve a vigiar
    if (sincroniza() && t - (estado.sim.vistos[k] || 0) > 300000) {
      for (const x of ps) if ((local.vistos[x] || 0) > (estado.sim.vistos[x] || 0)) estado.sim.vistos[x] = local.vistos[x];
      for (const x of Object.keys(estado.sim.vistos)) if (!ps.includes(x) && estado.sim.vistos[x] < t - 30 * 864e5) delete estado.sim.vistos[x];
      estado.sim.visto = Math.max(estado.sim.visto, local.visto || 0); gravar('visto');
    }
  }

  // ---------- Preços em que não se pode confiar ----------
  // Um preço que salta muito de uma vez pode ser um engano da corretora, e um stop disparado por ele era dinheiro perdido por nada. Pergunta-se a
  // outra bolsa e espera-se pelo preço seguinte: se ela confirmar, conta logo. Se disser que não, um salto médio só conta ao fim de uns segundos a
  // repetir-se (às vezes o preço de uma corretora afasta-se mesmo do das outras) e um enorme não conta. Numa queda a sério isto atrasa um ou dois segundos.
  // O preço com que se compara é o último da corretora; se já for antigo, o da última vela ou o da lista de moedas.
  function comparar(k, agora) { return [contas.marcas.get(k), daVela.get(k)].filter((m) => m && agora - m.t < 600000).sort((a, b) => b.t - a.t)[0]?.px ?? precoDaLista(partes(k)[1], 600000); }
  function duvidoso(k, px, agora) {
    const [, moeda] = partes(k), salto = Math.abs(px / comparar(k, agora) - 1);
    if (!(salto > SALTO)) { suspeitos.delete(k); estranhos.delete(k); return false; }
    let s = suspeitos.get(k);
    const concorda = s?.fora > 0 && Math.abs(px / s.fora - 1) < 0.1; // a outra bolsa também lá está: numa queda aos degraus não se fica à espera que pare
    if (!concorda && (!s || Math.abs(px / s.px - 1) > 0.03)) { s = { px, n: 1, t: agora, fora: undefined }; suspeitos.set(k, s); deFora(moeda).then((x) => { s.fora = x; }); return true; }
    s.n++;
    const ha = agora - s.t, dura = s.n >= 4 && ha > 10000;
    const bate = concorda || (salto > SALTO_GRANDE ? s.fora === null && dura : s.fora === null || (s.fora === undefined ? ha > 3000 : dura));
    if (bate) { suspeitos.delete(k); estranhos.delete(k); return false; }
    if (agora - s.t > 15000 && s.fora) estranhos.set(k, { px, fora: s.fora });
    if (agora - s.t > 60000) suspeitos.delete(k); // volta a perguntar-se
    return true;
  }

  // Chegou um preço mark. É a única entrada: o que daqui sai já se pode mostrar e usar.
  function chegou(corretora, moeda, px) {
    if (!sim.precoBom(px)) return;
    const k = `${corretora}|${moeda}`, agora = hora();
    if (duvidoso(k, px, agora)) return;
    const primeiro = !comparar(k, agora); // sem nada com que o comparar, mostra-se mas não executa nada: isso fica para o seguinte
    contas.marcas.set(k, { px, t: agora });
    if (!contas.real() && pronto && !primeiro && !aOlhar.has(k)) {
      // Se as velas não vierem, mais vale o preço de agora do que nenhum. O buraco fica por ver, e tenta-se outra vez.
      const f = falhas.get(k), semVelas = () => { if ((falhas.get(k)?.n || 0) >= 2) disparar(k, px, false); };
      if (agora - vistoAte(k) <= BURACO) disparar(k, px);
      else if (!f || agora >= f.quando) olharParaTras(k, px).then(semVelas);
      else semVelas();
    }
    mudou();
  }

  // Antes de executar uma ordem, um stop ou um alvo, confirma-se se outro dispositivo não mudou nada há instantes: um stop que acabaste de
  // afastar no telemóvel não pode fechar a posição aqui. Aproveita-se a espera para pedir o livro de ordens: um stop sai a mercado.
  async function disparar(k, px, conta = true) {
    if (aConfirmar.has(k)) return;
    const [corretora, moeda] = partes(k);
    if (sim.aDisparar(corretora, moeda, px)) {
      aConfirmar.add(k);
      let l = null;
      try { [, l] = await Promise.all([confirmar(4000), Promise.race([Promise.resolve(livro(corretora, moeda)).catch(() => null), dormir(3000)])]); } catch { /* sem confirmação, segue-se com o que há */ } finally { aConfirmar.delete(k); }
      if (contas.real() || !pronto) return;
      contar(sim.avaliar(corretora, moeda, px, hora(), l || null));
    }
    if (conta) marcarVisto(k, hora());
  }

  // O que aconteceu enquanto não se esteve a olhar
  async function olharParaTras(k, px = contas.marcas.get(k)?.px) {
    if (aOlhar.has(k)) return;
    const [corretora, moeda] = partes(k), desde = vistoAte(k), agora = hora(), ultimo = contas.marcas.get(k);
    aOlhar.add(k);
    try {
      const v = await pedirVelas(corretora, moeda, desde / 1000, agora / 1000, ultimo?.daVela ? NaN : px, (ultimo?.t ?? agora) / 1000);
      if (contas.real()) return;
      // Uma parte da primeira vela já se tinha visto, e aí nada disparou: se ela lá chega, foi depois. Mas se foi em direto que se viu, o preço
      // das velas não é exatamente o mesmo, e um toque à justa pode ser só essa diferença: nessa vela tem de passar um pouco.
      const p = v[0];
      if (p && p.t * 1000 < desde - 2000 && daVela.get(k)?.t !== desde) v[0] = { ...p, h: Math.max(p.o, p.c, p.h * 0.9995), l: Math.min(p.o, p.c, p.l * 1.0005) };
      const feito = sim.recuperar(moeda, v, corretora);
      if (feito.length) contar(feito, nasceu > desde + 60000 ? ' Foi enquanto a app esteve fechada.' : ' Foi enquanto não chegavam preços.');
      falhas.delete(k); marcarVisto(k, agora);
      // Sem preço em direto, mostra-se o da última vela
      const u = v.at(-1), m = contas.marcas.get(k);
      if (u) daVela.set(k, { px: u.c, t: agora });
      if (u && (!m || agora - m.t > CEGO)) { contas.marcas.set(k, { px: u.c, t: agora, daVela: true }); mudou(); }
    } catch (e) {
      const n = (falhas.get(k)?.n || 0) + 1; falhas.set(k, { n, quando: hora() + Math.min(60000, 3000 * 2 ** (n - 1)) });
      console.warn('velas do que não se viu', k, e.message);
    } finally { aOlhar.delete(k); }
  }

  // De vez em quando, as moedas de que não chega preço nenhum. Assim, uma corretora em baixo não deixa as posições sem ninguém a olhar.
  function rondar() {
    if (contas.real() || !pronto) return;
    const agora = hora();
    for (const k of pares()) { const m = contas.marcas.get(k), f = falhas.get(k); if ((!m || m.daVela || agora - m.t > CEGO) && agora - vistoAte(k) > CEGO && (!f || agora >= f.quando)) olharParaTras(k); }
  }

  // Ao abrir a app, ao voltar a ela e quando a rede volta: primeiro vê-se o que os outros dispositivos fizeram entretanto
  let aVoltar = null;
  function voltar() {
    if (contas.real()) { pronto = true; return Promise.resolve(); }
    if (pares().some((k) => hora() - vistoAte(k) > BURACO)) pronto = false;
    return (aVoltar ||= (async () => { try { await confirmar(20000); } catch { /* segue-se com o que há */ } finally { aVoltar = null; pronto = true; } setTimeout(rondar, 6000)?.unref?.(); })()); // uns segundos para chegarem os primeiros preços
  }

  return { chegou, voltar, rondar, olharParaTras, vistoAte, estranhos, get pronto() { return pronto; } };
}
