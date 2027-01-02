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
// Um preço que em direto não se aceita (a mais de 30 % do da outra bolsa, ver duvidoso) também não pode entrar pelas velas da corretora: nesses minutos valem as de fora. ref é o
// último preço em que se confiou: se a outra bolsa nem dele anda perto, não é a mesma moeda, e fica tudo como está.
export function semDisparates(v, daBolsa, ref, quando) {
  const y = daBolsa.findLast((x) => x.t <= quando), w = new Map(daBolsa.map((x) => [x.t, x])), longe = (a, b) => Math.abs(a / b - 1) > SALTO_GRANDE;
  if (!y || Math.abs(ref / limitar(ref, y.l, y.h) - 1) > SALTO) return v;
  return v.map((x) => { const z = w.get(x.t); return z && (longe(x.h, z.h) || longe(x.l, z.l)) ? z : x; });
}
// As velas de uma corretora: as dela, se as der. Senão (a Kraken), ou se não responder, as da bolsa do gráfico, encostadas ao preço dela: há
// sempre uma pequena diferença entre as duas, que chegava para disparar um stop a mais ou a menos.
// px: o último preço que se viu nela, e quando. Se já for antigo, compara-se com a vela desse instante e não com a de agora. viu: [quando, preço], o último que este dispositivo viu dela até ao princípio do buraco; negocio: o mesmo, a que se entrou ou saiu dela.
const acertos = new Map();
export async function velasDaPosicao(corretora, moeda, desde, ate, px, quando = ate, ref = px, viu = [], negocio = []) {
  const lote = Math.min(1000, loteDeVelas(corretora, moeda)), par = `${corretora}|${moeda}`;
  if (lote) {
    try {
      const tem = guardaDeVelas(corretora), s = tamanho(lote, desde, ate, tem);
      const [dela, w] = await Promise.all([velasDoBuraco((x, a, b) => velasDe(corretora, moeda, x, a, b), lote, desde, ate, tem), DE_MARK.includes(corretora) ? null : velasDaBolsa(moeda, desde, ate, lote, tem).catch(() => null)]);
      const mesmas = tamanho(lote, desde, ate, Math.min(tem, daBolsaSo(moeda))) === s, iguais = w && mesmas; // só se comparam velas do mesmo tamanho
      const estranha = (x) => ref > 0 && (Math.abs(x.h / ref - 1) > SALTO_GRANDE || Math.abs(x.l / ref - 1) > SALTO_GRANDE), fora = mesmas && dela.some(estranha) ? w || (await velasDaBolsa(moeda, desde, ate, lote, tem).catch(() => null)) : null, v = fora ? semDisparates(dela, fora, ref, quando) : dela;
      // As do preço mark chegam atrasadas (a 2/1/2027, as da Aster andavam um a três minutos atrás, de todos os tamanhos). O bocado que falta no fim vê-se pelas da bolsa do gráfico,
      // como na Kraken: sem isso dava-se por visto o que ninguém viu. Pelas de um minuto sabe-se até onde vão.
      if (v.length && DE_MARK.includes(corretora)) {
        const um = s === 60 ? v : await velasDe(corretora, moeda, 60, ate - 600, ate), fim = um.at(-1)?.t ?? ate - 600;
        return fim + 60 > ate ? v : [...v, ...(await encostadas(par, moeda, Math.max(desde, fim), ate, px, quando, um.slice(-6, -1)).catch(() => []))].sort((x, y) => x.t - y.t);
      }
      if (v.length) return iguais ? aparar(v, w, chega(60, desde, ate, tem) ? 0 : viragem(s, desde, ate)) : v;
    } catch (e) { console.warn('velas', corretora, moeda, e.message); }
  }
  return encostadas(par, moeda, desde, ate, px, quando, [], viu, negocio);
}
// As velas da bolsa do gráfico, encostadas ao preço da corretora. Numa moeda quente as duas podem andar afastadas mais de 1 %, e as de fora, tal como vêm, disparavam um stop sozinhas. Só não
// se encostam se estiverem tão longe que nem é a mesma moeda.
// A diferença entre as duas mede-se com o preço de agora ou, sem ele: com as últimas velas inteiras que a corretora deu (dela; a última da Aster vem a meio, e acaba noutro instante), ou com
// o último preço dela, à hora dele (de tudo o que essa vela deixa, a mais parecida com a da última vez). Fica guardada: enquanto a corretora estiver calada, não há outra.
// A de agora pode não ter sido a do buraco todo: quando a moeda está a mexer, uma vai atrás da outra. Se passar de 1 %, só conta o que também lá chegava com a do princípio (ou, sem se saber, com nenhuma).
async function encostadas(par, moeda, desde, ate, px, quando, dela = [], viu = [], negocio = []) {
  const todas = await velasDaBolsa(moeda, Math.min(desde, dela[0]?.t ?? desde), ate, 1000), v = dela.length ? todas.filter((x) => x.t > desde - 60) : todas, u = v.at(-1), ja = px > 0 && ate - quando < 1.5;
  const serve = (k) => Math.abs(k - 1) < SALTO, antes = acertos.get(par), a = (p, x) => limitar(antes ?? 1, p / x?.h, p / x?.l), dasVelas = mediana(dela.map((x) => x.c / todas.find((y) => y.t === x.t)?.c).filter((k) => k > 0));
  // Quem viu a moeda por último pode ter sido outro dispositivo: o preço que este sabe é de antes do buraco, e compara-se com a vela dessa hora. O de um negócio só serve para tirar a teima
  const naHora = async ([t, p] = []) => a(p, v.findLast((x) => x.t <= t) ?? (p > 0 && !(ja && perto(px / u?.c)) ? (await velasDaBolsa(moeda, t, t, 1000).catch(() => [])).at(-1) : null)), doInicio = await naHora(viu), doNegocio = ja ? await naHora(negocio) : NaN;
  const k = [ja ? px / u?.c : NaN, dasVelas, a(px, v.findLast((x) => x.t <= quando)), antes, doInicio].find(serve), k2 = !ja || perto(k) ? k : [dasVelas, ...(negocio[0] > (viu[0] || 0) ? [doNegocio, doInicio] : [doInicio, doNegocio]), antes].find(serve), [a0, b0] = [k, k2 ?? 1].sort((x, y) => x - y);
  if (!u || !k) return v;
  acertos.set(par, k);
  return v.map((x, i) => { const z = i < v.length - 1 ? k2 ?? k : k; return { ...x, o: x.o * z, c: x.c * z, h: x.h * a0, l: x.l * b0 }; });
}

// O preço da mesma moeda noutro sítio, para tirar a teima quando o da corretora dá um salto enorme. null se não houver.
async function precoDeFora(moeda) {
  try { await garantirMoeda(moeda); const v = fonteDe(moeda) && await velasDoGrafico(moeda, '1m', { limite: 1 }); return v?.at(-1)?.c > 0 ? v.at(-1).c : null; } catch { return null; }
}

export function criarVigia({ contar = () => {}, mudou = () => {}, pedirVelas = velasDaPosicao, livro = livroAgora, deFora = precoDeFora, confirmar = confirmarSync, sincroniza = syncLigado } = {}) {
  const suspeitos = new Map(), aOlhar = new Set(), aRefazer = new Set(), aConfirmar = new Set(), falhas = new Map(), estranhos = new Map(), daVela = new Map(), nasceu = hora();
  let pronto = false;
  const chave = (x) => `${x.corretora}|${x.moeda}`, partes = (k) => k.split('|');
  const daqui = (k) => [...sim.posicoes(), ...sim.ordens()].filter((x) => chave(x) === k);
  const pares = () => [...new Set([...sim.posicoes(), ...sim.ordens()].map(chave))];

  // Ao fim de uma semana sem velas, desiste-se: há moedas de que nenhuma bolsa as dá. Mas só depois de se tentar: a app pode ter estado essa semana fechada
  const porRefazer = (k) => (local.porRefazer[k] || []).filter((x) => (hora() - x.ate < 7 * 864e5 || !(falhas.get(k)?.n >= 3)) && sim.daParaRefazer(x));

  // Muda-se um stop, um alvo ou uma ordem à mão antes de se verem as velas do que não se viu: o de antes pode já ter sido tocado, e elas ainda o dizem
  contas.aoMexer.antes = (x) => {
    const k = chave(x), desde = vistoAte(k), r = { desde, ate: hora(), aMao: true, ...sim.retrato(x.corretora, x.moeda) };
    if (!(r.ate - desde > BURACO)) return null;
    local.porRefazer[k] = [...porRefazer(k), r]; gravarLocal();
    return () => { local.porRefazer[k] = porRefazer(k).filter((y) => y !== r); gravarLocal(); };
  };

  // Até quando se esteve a olhar para uma moeda, aqui ou noutro dispositivo. O que ainda não existia nessa altura não conta como buraco.
  function vistoAte(k) {
    const v = Math.max(local.vistos[k] || 0, estado.sim.vistos[k] || 0) || Math.max(local.visto || 0, estado.sim.visto || 0), xs = daqui(k);
    return Math.min(hora(), Math.max(v, xs.length ? Math.min(...xs.map((x) => x.aberta || x.criada || 0)) : hora()));
  }
  // O último preço que se sabe de uma moeda antes de uma hora, em [segundos, preço]: dos que este dispositivo viu, ou daqueles a que se entrou ou saiu dela, aqui ou noutro
  const antesDe = (t, xs) => { const x = xs.filter((y) => y?.[0] <= t).sort((y, z) => z[0] - y[0])[0]; return x ? [x[0] / 1000, x[1]] : []; };
  const negocios = (k) => daqui(k).flatMap((x) => (x.eventos || []).filter((e) => !e.estimado).map((e) => [e.t, e.preco]));
  // px: o preço dela nessa altura
  function marcarVisto(k, t, px) {
    if (px > 0) local.precos = { ...local.precos, [k]: [t, px] };
    if (t > (local.vistos[k] || 0) || local.vistos[k] > t + 60000) local.vistos[k] = t; // o segundo caso: o relógio andou para trás
    const ps = pares(), todos = Math.min(...ps.map((x) => local.vistos[x] || 0));
    if (ps.length) local.visto = local.visto > t + 60000 ? todos : Math.max(local.visto || 0, todos); // é o que as versões antigas da app leem: até quando se viram todas
    gravarLocal();
    // Os outros dispositivos ficam a saber, de cinco em cinco minutos, até quando se esteve a vigiar
    if (sincroniza() && ps.includes(k) && Math.abs(t - (estado.sim.vistos[k] || 0)) > 300000) {
      for (const x of ps) if ((local.vistos[x] || 0) > (estado.sim.vistos[x] || 0) || estado.sim.vistos[x] > t + 60000) estado.sim.vistos[x] = local.vistos[x];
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
      if (conta && hora() - vistoAte(k) > BURACO) return olharParaTras(k); // ao confirmar soube-se de um stop, ou de uma ordem, que ninguém vigiou desde que foi posto: primeiro as velas, encostadas ao preço de agora (o de antes de confirmar já não é o da última)
      // Com um buraco por ver (conta é falso), o que agora se fizer é provisório: guarda-se como estava, e refaz-se quando as velas vierem, mesmo que a app se feche entretanto
      const era = !conta && { desde: vistoAte(k), ate: hora(), ...sim.retrato(corretora, moeda) }, feito = sim.avaliar(corretora, moeda, px, hora(), l || null, !conta);
      if (era && feito.length) { local.porRefazer[k] = [...porRefazer(k), era]; gravarLocal(); }
      contar(feito);
    }
    if (conta) marcarVisto(k, hora(), px);
  }

  // O que aconteceu enquanto não se esteve a olhar. soEras: a moeda está a ser vista, e só falta refazer o que se fez de um buraco antigo. Enquanto as velas não chegam, o que
  // lá estiver agora continua a ser vigiado em direto.
  async function olharParaTras(k, px = contas.marcas.get(k)?.px, soEras = false) {
    if (aOlhar.has(k) || (soEras && aRefazer.has(k))) return;
    const [corretora, moeda] = partes(k), viu = vistoAte(k), desde = Math.min(viu, ...porRefazer(k).map((x) => x.desde)), agora = hora(), ultimo = contas.marcas.get(k), preso = soEras ? aRefazer : aOlhar;
    preso.add(k);
    try {
      // Também aqui se confirma primeiro com os outros dispositivos: um stop que se afastou no telemóvel, ou uma ordem que lá se cancelou, não pode contar pelas velas
      const [v] = await Promise.all([pedirVelas(corretora, moeda, desde / 1000, agora / 1000, ultimo?.daVela ? NaN : px, (ultimo?.t ?? agora) / 1000, ultimo?.px ?? px, antesDe(desde, [local.precos[k]]), antesDe(desde, negocios(k))), confirmar(4000).catch(() => {})]);
      if (contas.real()) return;
      if (!soEras && vistoAte(k) < viu) { preso.delete(k); return await olharParaTras(k); } // soube-se agora de um stop que outro dispositivo pôs antes: pedem-se as velas desde aí
      const eras = porRefazer(k); // só agora: o que se fez com o preço do momento enquanto as velas vinham a caminho também se refaz
      // Uma parte da primeira vela já se tinha visto, e aí nada disparou: se ela lá chega, foi depois. Mas se foi em direto que se viu, o preço
      // das velas não é exatamente o mesmo, e um toque à justa pode ser só essa diferença: nessa vela tem de passar um pouco.
      const desdeQue = (t) => v.filter((_, i) => !(v[i + 1]?.t * 1000 <= t)).map((p) => (p.t * 1000 < t - 2000 && daVela.get(k)?.t !== t ? { ...p, h: Math.min(p.h, Math.max(p.o, p.c, p.h * 0.9995)), l: Math.max(p.l, Math.min(p.o, p.c, p.l * 1.0005)) } : p));
      const feito = [...(soEras ? [] : sim.recuperar(moeda, desdeQue(viu), corretora, viu)), ...eras.flatMap((x) => sim.refazerBuraco(x, moeda, desdeQue(x.desde), corretora))]; delete local.porRefazer[k]; // por esta ordem: refazer conta como mexer agora, e o resto do buraco ficava por ver
      const umaVez = new Map(feito.map((x) => { const u = x.p.eventos.at(-1); return [`${x.p.id}|${x.que}|${u.t}|${u.preco}|${u.o}`, x]; })); // o que se refaz pode já ter vindo da primeira conta: diz-se uma vez só
      if (feito.length) contar([...umaVez.values()], nasceu > desde + 60000 ? ' Foi enquanto a app esteve fechada.' : ' Foi enquanto não chegavam preços.');
      falhas.delete(k); if (soEras) return gravarLocal();
      const u = v.at(-1), m = contas.marcas.get(k);
      marcarVisto(k, agora, u?.c);
      // Sem preço em direto, mostra-se o da última vela
      if (u) daVela.set(k, { px: u.c, t: agora });
      if (u && (!m || agora - m.t > CEGO)) { contas.marcas.set(k, { px: u.c, t: agora, daVela: true }); mudou(); }
    } catch (e) {
      const n = (falhas.get(k)?.n || 0) + 1; falhas.set(k, { n, quando: hora() + Math.min(60000, 3000 * 2 ** (n - 1)) });
      console.warn('velas do que não se viu', k, e.message);
    } finally { preso.delete(k); }
  }

  // De vez em quando, as moedas de que não chega preço nenhum. Assim, uma corretora em baixo não deixa as posições sem ninguém a olhar.
  function rondar() {
    if (contas.real() || !pronto) return;
    const agora = hora();
    for (const k of Object.keys(local.porRefazer)) { // já se fez, mas ainda não se sabe se foi assim
      const f = falhas.get(k); if (f && agora < f.quando) continue;
      if (!porRefazer(k).length) delete local.porRefazer[k]; else if (agora - vistoAte(k) <= BURACO) olharParaTras(k, undefined, true);
    }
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
