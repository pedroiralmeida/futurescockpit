// Hot coins: as contas e a recolha, com as bolsas a fingir
import { certo, perto, fim } from './base.mjs';
import { emDolares, normalDiario, normalHorario, ordenar as ordenarTudo, criarQuentes, OPCOES } from '../js/quentes.js';
import { emissor, dormir } from '../js/util.js';

const DIA = 86400, HORA = 3600;
// Uma vela que vale x dólares: preço 1 e x moedas
const vela = (t, x) => ({ t, o: 1, h: 1, l: 1, c: 1, v: x });
const T0 = Math.floor(1798300000 / DIA) * DIA + 12 * HORA + 1800; // um dia qualquer, às 12:30 UTC
const hoje = Math.floor(T0 / DIA) * DIA, estaHora = Math.floor(T0 / HORA) * HORA;
// Velas diárias: os dias completos, do mais antigo para o mais novo, e por fim o de hoje, a formar-se
const diarias = (completos, t = T0) => [...completos, 1].map((x, i, a) => vela(Math.floor(t / DIA) * DIA - (a.length - 1 - i) * DIA, x));
// 172 velas de 1 hora. vizinhas: os 21 valores da mesma hora ±1 h dos 7 dias anteriores, na ordem i−24k+d (k de 1 a 7, d de −1 a 1).
// As outras horas levam `resto`: não podem contar.
function horarias(ultima, vizinhas, resto, t = T0) {
  const u = Math.floor(t / HORA) * HORA - HORA;
  return Array.from({ length: 172 }, (_, i) => {
    const x = 170 - i, k = Math.round(x / 24), d = 24 * k - x; // x: horas antes da última completa
    return vela(u - x * HORA, x === -1 ? 7 : x === 0 ? ultima : k >= 1 && k <= 7 && Math.abs(d) <= 1 ? (Array.isArray(vizinhas) ? vizinhas[3 * (k - 1) + d + 1] : vizinhas) : resto);
  });
}

// Casos verdadeiros da Binance à vista (26/12/2026): volumes diários dos 30 dias completos, volume de 24 horas e a razão esperada
const CASOS = {
  CATI: { d: [96306, 682552, 309997, 148528, 148086, 123689, 112612, 1196222, 551070, 475276, 554610, 300390, 146229, 803814, 201843, 263985, 118597, 113987, 96077, 194512, 2112216, 324031, 226021, 121990, 305200, 1056270, 809348, 254367, 1049799, 19664824], v: 14247559, r: 50.4897 },
  ID: { d: [184943, 158349, 150556, 235825, 180540, 205739, 1041212, 674923, 457612, 372438, 131401, 137454, 155839, 181073, 147344, 109712, 116169, 34128, 565366, 160745, 137130, 103028, 88025, 41873, 90491, 69410, 73640, 68646, 153479, 96569], v: 6072119, r: 40.7662,
    u: 220752, viz: [833, 1033, 70, 4097, 402, 4572, 2998, 1811, 631, 2895, 2686, 1024, 3269, 2434, 5830, 21420, 4057, 1149, 9130, 398, 348], rh: 90.6937 },
  HOME: { d: [167563, 356234, 244633, 251107, 215888, 232955, 422525, 550145, 896172, 654824, 243045, 217438, 208799, 3339463, 876262, 446998, 135089, 98875, 273484, 659490, 954139, 449223, 284532, 166612, 248503, 52704465, 32590363, 19526360, 9948483, 9573179], v: 7355026, r: 18.8891 },
  TAO: { d: [10872521, 11037591, 8344923, 12733772, 11281801, 11636668, 11724133, 39634446, 31800757, 35782248, 16532936, 17038148, 10783368, 16506279, 9439489, 7848668, 5226430, 5252928, 16063471, 18820186, 10758686, 13368259, 9250075, 14191052, 8973319, 5208211, 11613557, 12078898, 8020509, 5598959], v: 13311235, r: 1.1628 },
  DYM: { d: [357633, 285615, 318191, 387648, 148776, 212019, 233908, 438334, 473151, 422864, 199812, 245946, 307965, 265085, 200749, 243002, 7805506, 2236964, 650321, 692936, 646841, 929238, 634403, 241408, 176645, 1417887, 439915, 348717, 233204, 141500], v: 3579296, r: 10.734,
    u: 1067194, viz: [3213, 8608, 4396, 10946, 26269, 12456, 16267, 27142, 8358, 21472, 10273, 5624, 5640, 927327, 242225, 8943, 17277, 6658, 9064, 10736, 3908], rh: 103.8878 },
  USDE: { d: [378331, 818666, 4600342, 493602, 1330552, 1229892, 890019, 1905019, 2736707, 5763573, 829358, 1712901, 1507609, 582686, 496730, 2460211, 2568042, 4039027, 3568522, 2287543, 1126938, 503903, 460351, 650161, 179205, 3331471, 1934000, 5228028, 1195414, 557551], v: 3780799, r: 2.9532 },
  MON: { d: [12621789, 12132579, 5984764, 4580956, 5761037, 8424615, 5260457, 5434205, 4622683, 9025868, 11427761, 5809661, 8591961, 5588030, 3734693, 7454006, 7543778, 3647594, 1767994, 1560193, 3453064, 3800936, 3241233, 3899854], v: 3607783, r: 0.6546 },
  KUAISHOUB: { d: [132099, 38116, 89676], v: 15429 },
  BTC: { d: Array.from({ length: 30 }, () => 1287564506), v: 768631570, r: 0.597,
    u: 22797202, viz: [26754501, 21887366, 15345248, 98523497, 75694753, 104832127, 52144071, 45067302, 17375903, 30632134, 68020380, 36088553, 53624955, 36394900, 19797508, 25859611, 17626848, 10642085, 28727144, 47019115, 20511916], rh: 0.7442 },
};

// ---------- Contas ----------
certo('dólares de uma vela: volume vezes o preço médio', emDolares({ v: 10, h: 4, l: 2, c: 3 }) === 30);
let r = normalDiario(diarias(Array.from({ length: 30 }, (_, i) => i + 1)), T0);
certo('dia normal: a mediana dos 30 dias completos, sem o de hoje', r.normal === 15.5 && r.dias === 30, JSON.stringify(r));
r = normalDiario(diarias([5000, 5000, ...Array.from({ length: 30 }, () => 7)]), T0);
certo('dia normal: só contam os últimos 30', r.normal === 7 && r.dias === 30);
certo('um dia fora de série não mexe no normal', normalDiario(diarias([1, 1, 1, 1, 1, 1, 1000, 1, 1, 1, 1, 1, 1, 50]), T0).normal === 1);
certo('moeda com 13 dias: não se classifica', normalDiario(diarias(Array.from({ length: 13 }, () => 3)), T0).normal === null);
certo('com 14 dias já se classifica', normalDiario(diarias(Array.from({ length: 14 }, () => 3)), T0).normal === 3);
certo('dias sem volume não contam, e sem velas não dá erro', normalDiario(diarias(Array.from({ length: 30 }, () => 0)), T0).normal === null && normalDiario([], T0).dias === 0);
for (const [moeda, c] of Object.entries(CASOS)) if (c.r) certo(`caso verdadeiro, 24 horas: ${moeda} a ${String(c.r).replace('.', ',')}× o normal`, perto(c.v / normalDiario(diarias(c.d), T0).normal, c.r, 1e-4));
r = normalHorario(horarias(40, 4, 1e9), T0);
certo('hora normal: a mediana da mesma hora e das vizinhas nos 7 dias anteriores; as outras horas não contam', r.normal === 4 && r.ultima === 40, JSON.stringify(r));
for (const [moeda, c] of Object.entries(CASOS)) if (c.rh) { r = normalHorario(horarias(c.u, c.viz, 1e12), T0); certo(`caso verdadeiro, última hora: ${moeda} a ${String(c.rh).replace('.', ',')}× o habitual`, perto(r.ultima / r.normal, c.rh, 1e-4), `${r.ultima / r.normal}`); }
certo('a hora que está a formar-se não conta', normalHorario(horarias(6, 2, 2), T0).ultima === 6);
certo('se a bolsa não tiver a vela da última hora, não há leitura', normalHorario(horarias(6, 2, 2).slice(0, 170), T0).ultima === null);
certo('com poucas horas vizinhas não se classifica', normalHorario(horarias(6, 2, 2).slice(-30), T0).normal === null && normalHorario(horarias(6, 2, 2).slice(-30), T0).ultima === 6);
// Quase todas as provas são sobre quem passa dos mínimos; o que completa a lista até 50 tem as suas, já a seguir
const ordenar = (l, modo = 'dia', o = {}) => ordenarTudo(l, modo, { completar: false, ...o });
const L = (moeda, vezes, vezesHora = null, vol = 50e6, volHora = 2e6, fonte = 'vista') => ({ moeda, vezes, vezesHora, vol, volHora, fonte });
certo('24 horas: da mais fora do normal para a menos, só a partir de 3×', ordenar([L('A', 3.5), L('B', 9), L('C', 2.99), L('D', 3)]).map((l) => l.moeda).join() === 'B,A,D');
certo('última hora: só a partir de 5×, e quem não a tem fica de fora', ordenar([L('A', 9, 5), L('B', 2, 8), L('C', 5), L('D', 9, 4.9)], 'hora').map((l) => l.moeda).join() === 'B,A');
certo('empate: primeiro a que negoceia mais', ordenar([L('A', 4, null, 6e6), L('B', 4, null, 7e6)]).map((l) => l.moeda).join() === 'B,A');
certo('a lista tem no máximo 50 linhas', OPCOES.max === 50 && ordenar(Array.from({ length: 80 }, (_, i) => L(`M${i}`, 3 + i))).length === 50 && ordenar([L('A', 3), L('B', 4)], 'dia', { max: 1 })[0].moeda === 'B');
certo('chão de 24 horas conforme a bolsa: 30 M$ nos futuros, 5 M$ à vista e na Hyperliquid',
  ordenar([L('F1', 9, null, 29e6, 0, 'futuros'), L('F2', 8, null, 30e6, 0, 'futuros'), L('V1', 7, null, 4.9e6), L('V2', 6, null, 5e6), L('H1', 5, null, 4.9e6, 0, 'hyperliquid'), L('H2', 4, null, 5e6, 0, 'hyperliquid')]).map((l) => l.moeda).join() === 'F2,V2,H2');
certo('chão da última hora conforme a bolsa: 1,5 M$ nos futuros, 250 mil $ à vista e na Hyperliquid',
  ordenar([L('F1', 1, 9, 1e9, 1.4e6, 'futuros'), L('F2', 1, 8, 1e9, 1.5e6, 'futuros'), L('V1', 1, 7, 1e6, 249e3), L('V2', 1, 6, 1e6, 250e3), L('H2', 1, 5, 1e6, 250e3, 'hyperliquid')], 'hora').map((l) => l.moeda).join() === 'F2,V2,H2');
certo('um chão em número vale para todas as bolsas', ordenar([L('F1', 9, null, 2e6, 0, 'futuros'), L('V1', 7, null, 0.5e6)], 'dia', { chao: 1e6 }).map((l) => l.moeda).join() === 'F1');

// Completar a lista até 50
const so = (l, modo, o) => ordenarTudo(l, modo, o).map((x) => x.moeda).join();
certo('completa com as de pouco volume e com as que ficam abaixo de 3×, tudo por ordem', so([L('A', 9), L('B', 2), L('C', 40, null, 2e6), L('D', 1.2)]) === 'C,A,B,D', so([L('A', 9), L('B', 2), L('C', 40, null, 2e6), L('D', 1.2)]));
certo('quem está no normal ou abaixo só entra no fim, e quem quase não negoceia não entra', so([L('A', 9), L('B', 1), L('C', 0.4), L('D', 50, null, 0.9e6), L('F', 50, null, 4.9e6, 0, 'futuros')]) === 'A,B,C' && so([L('C', 0.4), L('A', 9), L('B', 1.1)], 'dia', { max: 2 }) === 'A,B');
certo('quem passa dos mínimos tem lugar garantido', (() => { const r = ordenarTudo([...Array.from({ length: 40 }, (_, i) => L(`P${i}`, 100 + i, null, 2e6)), ...Array.from({ length: 20 }, (_, i) => L(`G${i}`, 3 + i))]); return r.length === 50 && r.filter((l) => l.moeda[0] === 'G').length === 20 && r[0].moeda === 'P39'; })());
certo('com muitas moedas dá mesmo 50, sem repetir', (() => { const r = ordenarTudo(Array.from({ length: 200 }, (_, i) => L(`M${i}`, 1.01 + i / 100))); return r.length === 50 && new Set(r.map((l) => l.moeda)).size === 50; })());
certo('última hora: completa da mesma maneira', so([L('A', 1, 9), L('B', 1, 2), L('C', 1, 30, 50e6, 60e3), L('D', 1, 30, 50e6, 40e3), L('E', 1, 0.9), L('G', 9)], 'hora') === 'C,A,B,E');

// ---------- Recolha ----------
// Bolsa a fingir. dados[moeda] = [dólares por dia, dias de história, dólares por hora, dólares da última hora], ou um caso verdadeiro
function mundo({ dados, lento = 0, falha = () => false, ...opcoes } = {}) {
  const m = { salto: T0 - Date.now() / 1000, pedidos: [], juntos: 0, maximo: 0, inicios: [], moedas: new Map(), mudouLista: emissor(), memoria: globalThis.localStorage, escondido: false, emLinha: true, fonte: {} };
  m.agora = () => Date.now() / 1000 + m.salto;
  m.por = (moeda, vol, fonte = 'vista') => { m.moedas.set(moeda, { moeda, px: 2, var24: 0.01, vol, de: fonte }); m.fonte[moeda] = fonte; };
  m.q = criarQuentes({ moedas: m.moedas, mudouLista: m.mudouLista, fonteDe: (moeda) => (m.fonte[moeda] ? { fonte: m.fonte[moeda], s: moeda } : null), agora: m.agora,
    escondido: () => m.escondido, emLinha: () => m.emLinha, memoria: m.memoria, esperaHl: 0.04, completar: false, ...opcoes,
    velas: async (moeda, tf, { limite }) => {
      m.pedidos.push(`${tf}|${moeda}|${limite}`); m.inicios.push([m.fonte[moeda], Date.now()]); m.juntos++; m.maximo = Math.max(m.maximo, m.juntos);
      try {
        await dormir(lento);
        const e = falha(moeda, tf, m.pedidos.length); if (e) throw Object.assign(new Error('falhou'), { status: e === true ? 500 : e });
        const x = dados[moeda] || [0, 0], t = m.agora();
        if (!Array.isArray(x)) return tf === '1d' ? diarias(x.d, t) : horarias(x.u ?? 1, x.viz ?? 1, 1e12, t);
        const [dia, dias = 30, hora = dia / 24, ultima = hora] = x;
        return tf === '1d' ? diarias(Array.from({ length: Math.min(limite - 1, dias) }, () => dia), t) : horarias(ultima, hora, hora, t);
      } finally { m.juntos--; }
    } });
  // Espera até não haver pedidos a meio nem na fila
  m.quieto = async () => { for (let i = 0; i < 600; i++) { await dormir(5); const e = m.q.estado(); if (!m.juntos && !e.aCarregar && !e.horas.aCarregar) { await dormir(15); if (!m.juntos) return; } } throw new Error('não acabou'); };
  return m;
}
const nomes = (l) => l.map((x) => x.moeda).join();
const de = (m, tf) => m.pedidos.filter((p) => p.startsWith(tf)).map((p) => p.split('|')[1]).sort().join();
const limpar = () => localStorage.removeItem('futurescockpit.quentes.v1');

// A: 5× o dia normal. B: dia normal, mas a última hora 6× acima. C: quase sem volume. D: moeda nova. E: 3×. USDC e WBTC: de fora.
const DADOS = { A: [2e6, 30, 1e5, 1e5], B: [4e6, 30, 1e5, 6e5], C: [1e5], D: [1e6, 9], E: [3e6, 30, 1e5, 2.5e5], USDC: [1e6], WBTC: [1e6] };
let m = mundo({ dados: DADOS });
for (const [moeda, vol] of [['A', 10e6], ['B', 4e6], ['C', 2e5], ['D', 9e6], ['E', 9e6], ['USDC', 50e6], ['WBTC', 50e6]]) m.por(moeda, vol);
certo('antes de começar não pede nada', m.pedidos.length === 0 && m.q.lista().length === 0);
let avisos = 0; m.q.mudou.ouvir(() => avisos++);
m.q.comecar(); await m.quieto();
certo('pede o dia normal só a quem tem volume para entrar numa lista, sem as presas ao dólar nem as embrulhadas', de(m, '1d') === 'A,B,D,E', de(m, '1d'));
certo('pede 31 dias: os 30 completos e o de hoje', m.pedidos.filter((p) => p.startsWith('1d')).every((p) => p.endsWith('|31')));
certo('24 horas: só as que passam de 3× o normal, por ordem', nomes(m.q.lista('dia')) === 'A,E', nomes(m.q.lista('dia')));
let a = m.q.lista()[0];
certo('cada linha traz a bolsa, o preço, a variação, o volume, o normal e as vezes', a.fonte === 'vista' && a.px === 2 && a.var24 === 0.01 && a.vol === 10e6 && a.normal === 2e6 && a.vezes === 5, JSON.stringify(a));
certo('e a última hora ao lado, para se ver se ainda está a acontecer', a.volHora === 1e5 && a.horaNormal === 1e5 && a.vezesHora === 1, JSON.stringify(a));
certo('a moeda nova e a de pouco volume ficam de fora', !m.q.lista().some((l) => 'CD'.includes(l.moeda)));
let e = m.q.estado();
certo('progresso: 4 moedas a ver, 4 vistas', e.total === 4 && e.feitas === 4 && !e.aCarregar && e.erro === '' && !e.semLista && e.horas.total === 3 && e.horas.feitas === 3, JSON.stringify(e));
certo('a última hora vê-se nas classificadas (A, B e E), com 172 velas', de(m, '1h') === 'A,B,E' && m.pedidos.filter((p) => p.startsWith('1h')).every((p) => p.endsWith('|172')), m.pedidos.join(' '));
certo('última hora: B aparece (6×), apesar de o dia dela ser normal; E (2,5×) não', nomes(m.q.lista('hora')) === 'B', nomes(m.q.lista('hora')));
a = m.q.lista('hora')[0];
certo('a linha traz a última hora, o habitual e as vezes', a.volHora === 6e5 && a.horaNormal === 1e5 && a.vezesHora === 6 && a.vezes === 1, JSON.stringify(a));
certo('avisou quem está à escuta', avisos > 3);
const quantos = m.pedidos.length;
m.mudouLista.emitir(); await m.quieto();
certo('a lista de moedas muda de minuto a minuto e não se pede nada outra vez', m.pedidos.length === quantos);
m.moedas.get('B').vol = 13e6; // o volume de 24 horas vem na lista: sem pedidos
certo('o volume de 24 horas acompanha a lista de moedas, sem pedidos', nomes(m.q.lista()) === 'A,B,E' && perto(m.q.lista()[1].vezes, 3.25) && m.pedidos.length === quantos);
m.por('F', 20e6); DADOS.F = [2e6]; m.mudouLista.emitir(); await m.quieto();
certo('uma moeda que passa a ter volume que chegue é vista nessa altura', m.q.lista()[0].moeda === 'F' && m.pedidos.filter((p) => p.includes('|F|')).length === 2, m.pedidos.slice(quantos).join(' '));
m.q.parar();

// Só as que se podem comprar: faz-se outra lista, e volta a encher-se até 50
{
  const dados = {}, f = mundo({ dados, completar: true, aoMesmoTempo: 40, memoria: null });
  for (let i = 0; i < 130; i++) { dados[`M${i}`] = [1e6, 30, 1e5, 1e5 * (i % 7)]; f.por(`M${i}`, 1e6 * (1 + i / 10)); }
  for (let i = 0; i < 40; i++) { dados[`P${i}`] = [2e5, 30, 5e3, 1e4]; f.por(`P${i}`, 3e5 + i * 1e3); } // pouco volume: numa lista normal não entram
  f.q.comecar(); await f.quieto(); let l = f.q.lista(); const serve = (x) => x.startsWith('P') || Number(x.slice(1)) % 4 === 0;
  certo('sem filtro: 50, sem as que quase não negoceiam', l.length === 50 && l[0].moeda === 'M129' && !l.some((x) => x.moeda.startsWith('P')), nomes(l));
  const antes = de(f, '1h').split(',').length; f.q.filtrar(serve); await f.quieto(); l = f.q.lista();
  certo('com o filtro: outras 50, só das que servem, por ordem', l.length === 50 && l.every((x) => serve(x.moeda)) && l[0].moeda === 'M128' && l.every((x, i) => !i || l[i - 1].vezes >= x.vezes), nomes(l));
  certo('  para chegar às 50 entram também as de pouco volume', l.filter((x) => x.moeda.startsWith('P')).length === 17, l.filter((x) => x.moeda.startsWith('P')).length);
  certo('  a última hora das novas pede-se logo', l.every((x) => x.vezesHora !== null) && de(f, '1h').split(',').length > antes); l = f.q.lista('hora'); certo('  e a lista da última hora também se filtra', l.length === 50 && l.every((x) => serve(x.moeda)), nomes(l));
  f.q.filtrar((x) => ['M7', 'M8', 'NAOHA'].includes(x)); certo('  se só houver duas para comprar, são duas', nomes(f.q.lista()) === 'M8,M7'); f.q.filtrar(null); certo('  tirar o filtro traz as de antes', f.q.lista()[0].moeda === 'M129' && f.q.lista().length === 50); f.q.parar();
}

// Guardado por dia
const guardado = JSON.parse(localStorage.getItem('futurescockpit.quentes.v1'));
certo('fica guardado, com o dia', guardado.dia === Math.floor(T0 / DIA) && guardado.d.A[1] === 2e6 && guardado.d.D[1] === 0, JSON.stringify(guardado).slice(0, 200));
let m2 = mundo({ dados: DADOS });
for (const x of m.moedas.values()) m2.por(x.moeda, x.vol);
m2.q.comecar(); await m2.quieto();
certo('ao reabrir no mesmo dia e na mesma hora não faz nenhum pedido', m2.pedidos.length === 0 && nomes(m2.q.lista()) === 'F,A,B,E', m2.pedidos.join(' '));
m2.salto += HORA; m2.mudouLista.emitir(); await m2.quieto();
certo('na hora seguinte pede só a última hora das candidatas', de(m2, '1d') === '' && de(m2, '1h') === 'A,B,E,F', m2.pedidos.join(' '));
m2.salto += DIA; m2.pedidos.length = 0; m2.mudouLista.emitir(); await m2.quieto();
certo('no dia seguinte volta a pedir o dia normal de todas', de(m2, '1d') === 'A,B,D,E,F', de(m2, '1d'));
m2.q.parar();
m2.fonte.A = 'hyperliquid'; m2.pedidos.length = 0; m2.q.comecar(); await m2.quieto();
certo('se a moeda passa a vir de outra bolsa, o normal antigo não serve', de(m2, '1d') === 'A', de(m2, '1d'));
m2.q.parar(); limpar();

// Casos verdadeiros, de ponta a ponta
m = mundo({ dados: CASOS });
for (const [moeda, c] of Object.entries(CASOS)) m.por(moeda, c.v);
m.q.comecar(); await m.quieto(); m.q.parar();
certo('casos verdadeiros, 24 horas: CATI, ID e HOME; DYM tem pouco volume, USDE é estável, TAO e BTC estão normais', nomes(m.q.lista('dia')) === 'CATI,ID,HOME', nomes(m.q.lista('dia')));
certo('casos verdadeiros, última hora: DYM entra mesmo sem chegar ao chão de 24 horas; ID fica abaixo de 250 mil $ na hora', nomes(m.q.lista('hora')) === 'DYM', nomes(m.q.lista('hora')));
a = m.q.lista('dia').find((l) => l.moeda === 'ID');
certo('ID: 40,8× em 24 horas e 90,7× na última hora, lado a lado', perto(a.vezes, 40.7662, 1e-4) && perto(a.vezesHora, 90.6937, 1e-3), JSON.stringify(a));
certo('a moeda com 3 dias de história e 15 mil $ nem se pede; a de 24 dias classifica-se', !m.pedidos.some((p) => p.includes('KUAISHOUB')) && m.pedidos.includes('1d|MON|31') && !m.pedidos.some((p) => p.includes('USDE')));
limpar();

// Bolsas diferentes, chãos diferentes
m = mundo({ dados: { FUT: [5e6], FUT2: [5e6, 30, 1e5, 2e6], VIS: [1e6], HL: [1e6] } });
m.por('FUT', 25e6, 'futuros'); m.por('FUT2', 40e6, 'futuros'); m.por('VIS', 6e6); m.por('HL', 6e6, 'hyperliquid'); m.por('POUCO', 1e6, 'futuros');
m.q.comecar(); await m.quieto(); m.q.parar();
certo('nos futuros é preciso 30 M$ em 24 horas; à vista e na Hyperliquid bastam 5 M$', nomes(m.q.lista()) === 'FUT2,VIS,HL', nomes(m.q.lista()));
certo('nos futuros, quem não chega a 1,5 M$ em 24 horas nem se pede', !m.pedidos.some((p) => p.includes('POUCO')) && m.pedidos.includes('1d|FUT|31'));
certo('última hora nos futuros: 20× o habitual com 2 M$ entra', nomes(m.q.lista('hora')) === 'FUT2');
limpar();

// De ponta a ponta, a completar
m = mundo({ dados: Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`N${i}`, [2e6]])), completar: true, candidatas: 0 });
for (let i = 0; i < 70; i++) m.por(`N${i}`, 2.1e6 + i * 1e5); // de 1,05× a 4,5× o normal
m.q.comecar(); await m.quieto(); m.q.parar();
certo('com 70 moedas acima do normal, a lista dá 50 e todas trazem a última hora', m.q.lista().length === 50 && m.q.lista()[0].moeda === 'N69' && m.q.lista().every((l) => l.vezesHora !== null), m.q.lista().length);
limpar();

// Pedidos em simultâneo
const muitas = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`M${i}`, [1e6]]));
m = mundo({ dados: muitas, lento: 8 });
for (const x of Object.keys(muitas)) m.por(x, 5e6);
m.q.comecar();
await dormir(20); e = m.q.estado();
certo('a meio: diz quantas já viu', e.aCarregar && e.total === 40 && e.feitas > 0 && e.feitas < 40, JSON.stringify(e));
await m.quieto();
certo('40 moedas: nunca mais de 12 pedidos ao mesmo tempo', m.maximo === 12 && de(m, '1d').split(',').length === 40, m.maximo);
certo('todas as linhas da lista de 24 horas têm a última hora ao lado', m.q.lista().length === 40 && m.q.lista().every((l) => l.vezesHora !== null));
m.q.parar(); limpar();
m = mundo({ dados: muitas, lento: 8, aoMesmoTempo: 2, candidatas: 5, max: 3 });
for (const x of Object.keys(muitas)) m.por(x, 5e6);
m.q.comecar(); await m.quieto();
certo('o máximo em simultâneo e o número de candidatas mudam-se', m.maximo === 2 && de(m, '1h').split(',').length === 5, `${m.maximo} ${de(m, '1h')}`);
m.q.parar(); limpar();
m = mundo({ dados: muitas, candidatas: 2, max: 25 });
for (const x of Object.keys(muitas)) m.por(x, 5e6);
m.q.comecar(); await m.quieto(); m.q.parar();
certo('as moedas da lista de 24 horas são sempre candidatas, mesmo que passem do número', de(m, '1h').split(',').length === 25);
limpar();

// Hyperliquid: um pedido de cada vez, com intervalo
m = mundo({ dados: muitas, lento: 1, candidatas: 0 });
for (let i = 0; i < 6; i++) m.por(`M${i}`, 2e6, i < 4 ? 'hyperliquid' : 'vista');
m.q.comecar(); await m.quieto();
const hl = m.inicios.filter(([f]) => f === 'hyperliquid').map(([, t]) => t), intervalos = hl.slice(1).map((t, i) => t - hl[i]);
certo('Hyperliquid: pedidos espaçados', hl.length === 4 && intervalos.every((d) => d >= 35), intervalos.join());
m.q.parar(); limpar();

// Ecrã escondido e sem rede
m = mundo({ dados: DADOS }); m.por('A', 10e6); m.escondido = true;
m.q.comecar(); await dormir(40);
certo('com o ecrã escondido não pede nada', m.pedidos.length === 0);
m.escondido = false; m.emLinha = false; m.mudouLista.emitir(); await dormir(40);
certo('sem rede não pede nada e diz que não há rede', m.pedidos.length === 0 && m.q.estado().erro === 'rede');
m.emLinha = true; m.mudouLista.emitir(); await m.quieto();
certo('quando volta, pede', nomes(m.q.lista()) === 'A' && m.q.estado().erro === '');
m.q.parar(); m.pedidos.length = 0; m.salto += DIA; m.mudouLista.emitir(); await dormir(40);
certo('parado não pede nada', m.pedidos.length === 0);
limpar();

// Falhas
let primeira = true;
m = mundo({ dados: DADOS, falha: (moeda, tf) => (moeda === 'E' && tf === '1d' && primeira ? !(primeira = false) : false) });
for (const [moeda, vol] of [['A', 10e6], ['E', 9e6]]) m.por(moeda, vol);
m.q.comecar(); await m.quieto();
certo('uma moeda falha: as outras aparecem na mesma e nada rebenta', nomes(m.q.lista()) === 'A' && m.q.estado().feitas === 1 && m.q.estado().erro === '');
m.mudouLista.emitir(); await m.quieto();
certo('não insiste logo a seguir', m.pedidos.filter((p) => p === '1d|E|31').length === 1);
m.salto += 61; m.mudouLista.emitir(); await m.quieto();
certo('um minuto depois tenta outra vez e consegue', nomes(m.q.lista()) === 'A,E' && m.pedidos.filter((p) => p === '1d|E|31').length === 2);
m.q.parar(); limpar();

m = mundo({ dados: muitas, falha: () => true });
for (let i = 0; i < 8; i++) m.por(`M${i}`, 5e6);
m.q.comecar(); await m.quieto(); e = m.q.estado();
certo('todas a falhar: diz que as bolsas não respondem, sem lista e sem erros no ar', e.erro === 'bolsas' && e.feitas === 0 && m.q.lista().length === 0 && m.pedidos.length === 8, JSON.stringify(e));
m.q.parar(); limpar();

m = mundo({ dados: muitas, lento: 2, aoMesmoTempo: 1, candidatas: 0, falha: (moeda, tf, n) => (n === 1 ? 429 : false) });
for (let i = 0; i < 5; i++) m.por(`M${i}`, 2e6);
m.q.comecar(); await dormir(80);
certo('a bolsa pede para abrandar (429): pára de pedir', m.pedidos.length === 1, m.pedidos.length);
m.salto += 91; m.mudouLista.emitir(); await m.quieto();
certo('minuto e meio depois continua', m.q.estado().feitas === 5, m.q.estado().feitas);
m.q.parar(); limpar();
m = mundo({ dados: muitas, lento: 2, candidatas: 0, falha: (moeda) => (moeda === 'M0' ? 429 : false) });
m.por('M0', 9e6, 'hyperliquid'); for (let i = 1; i < 5; i++) m.por(`M${i}`, 2e6);
m.q.comecar(); await m.quieto();
certo('se só uma bolsa pede para abrandar, as outras continuam', m.q.estado().feitas === 4 && m.pedidos.length === 5, `${m.q.estado().feitas} ${m.pedidos.length}`);
m.q.parar(); limpar();

// O que está guardado estragado, e o telemóvel sem espaço
localStorage.setItem('futurescockpit.quentes.v1', '{"v":1,"dia":"x","d":[1,2]');
m = mundo({ dados: DADOS }); m.por('A', 10e6);
m.q.comecar(); await m.quieto();
certo('o que estava guardado veio estragado: começa do zero', nomes(m.q.lista()) === 'A');
m.q.parar();
const cheia = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
m = mundo({ dados: DADOS, memoria: cheia }); m.por('A', 10e6);
m.q.comecar(); await m.quieto(); m.q.parar();
certo('sem espaço para guardar: funciona na mesma', nomes(m.q.lista()) === 'A');
m = mundo({ dados: DADOS, memoria: undefined }); m.por('A', 10e6);
m.q.comecar(); await m.quieto(); m.q.parar();
certo('sem sítio onde guardar: funciona na mesma', nomes(m.q.lista()) === 'A');
m = mundo({ dados: DADOS });
certo('sem lista de moedas: diz que ainda não há lista', m.q.estado().semLista && m.q.lista().length === 0);
certo('os valores em uso ficam à vista de quem monta o ecrã', m.q.opcoes.minimo === 3 && m.q.opcoes.minimoHora === 5 && m.q.opcoes.candidatas === 120);
fim();
