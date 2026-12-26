// Divergências do RSI: casos feitos à mão e um caso real (600 velas verdadeiras) conferido contra o detetor do bot de 15 minutos e
// contra o "RSI divergence indicator" do TradingView. Os números de referência foram tirados fora da app:
//   (a) bot: cópia exata das funções do bot (_find_rsi_pivots, _detect_rsi_divergence_core com enumerate_all, _compute_div_tier),
//       corridas em Python sobre estas mesmas velas, com o RSI do talib;
//   (b) TradingView: resposta do indicador STD;Divergence%1Indicator (versão 38) em BINANCE:BTCUSDT a 15 minutos, com os valores da
//       print (14, fecho, 5, 5, 60, 5).
import { certo, fim } from './base.mjs';
import { divergencias, OPCOES, OPCOES_TV, ETIQUETAS } from '../js/divergencias.js';
import { Rsi } from '../js/indicadores.js';

const TODOS = { bull: true, bear: true, bullEscondida: true, bearEscondida: true };
// Um RSI em forma de tendas: cada pico é [vela, altura, descida por vela]; fora delas fica na base
const tenda = (n, picos, base = 45) => Array.from({ length: n }, (_, i) => Math.max(base, ...picos.map(([c, alt, decl]) => alt - decl * Math.abs(i - c))));
const reta = (n, a = 100, b = 0.5) => Array.from({ length: n }, (_, i) => a + b * i);
// Velas a partir dos fechos; o máximo e o mínimo ficam 'pavio' acima e abaixo do fecho
const velasDe = (fechos, pavio = 1) => fechos.map((c, i) => ({ t: 900 * i, o: c, h: c + (Array.isArray(pavio) ? pavio[i] : pavio), l: c - (Array.isArray(pavio) ? pavio[i] : pavio), c }));
const pv = (r, tipo) => r.pivots.filter((p) => p.tipo === tipo).map((p) => p.i).join();
const dv = (r) => r.divs.map((d) => `${d.tipo} ${d.de}>${d.ate}`).join('; ');
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Valores por omissão: os da print ----------
certo('por omissão: 5 velas de cada lado, 5 a 60 velas entre pivots, bull e bear ligadas e as escondidas desligadas', OPCOES.esq === 5 && OPCOES.dir === 5 && OPCOES.min === 5 && OPCOES.max === 60 && OPCOES.bull && OPCOES.bear && !OPCOES.bullEscondida && !OPCOES.bearEscondida);
certo('por omissão vale o sistema do bot: preço de fecho, pivots mais antigos, linha limpa com 1 ponto, empates não são pivot', OPCOES.preco === 'fecho' && OPCOES.antigos === true && OPCOES.limpa === 1 && OPCOES.empates === false);
certo('etiquetas como no TradingView e nos gráficos do bot', igual(ETIQUETAS, { bull: 'Bull', bear: 'Bear', bullEscondida: 'H Bull', bearEscondida: 'H Bear' }));

// ---------- Pivots ----------
// Planalto de dois valores iguais (60 nas velas 6 e 7)
let rsi = [50, 55, 60, 55, 50, 55, 60, 60, 55, 50, 45, 50, 55], velas = velasDe(reta(13));
let r = divergencias(velas, rsi, { esq: 2, dir: 2 });
certo('pivot alto: maior do que as 2 velas antes e as 2 depois; baixo: menor', pv(r, 'alto') === '2' && pv(r, 'baixo') === '4,10', `${pv(r, 'alto')} | ${pv(r, 'baixo')}`);
certo('empate (bot): com dois valores iguais seguidos, nenhum é pivot', !r.pivots.some((p) => p.i === 6 || p.i === 7));
r = divergencias(velas, rsi, { esq: 2, dir: 2, empates: true });
certo('empate (TradingView): um valor igual à esquerda não impede; o pivot é o último do planalto', pv(r, 'alto') === '2,7', pv(r, 'alto'));
certo('os pivots vêm por ordem, com o género de cada um', igual(r.pivots, [{ i: 2, tipo: 'alto' }, { i: 4, tipo: 'baixo' }, { i: 7, tipo: 'alto' }, { i: 10, tipo: 'baixo' }]));
// Aquecimento: as três primeiras velas não têm RSI
rsi = [null, undefined, NaN, 40, 30, 45, 50, 35, 55, 60, 58]; velas = velasDe(reta(11));
r = divergencias(velas, rsi, { esq: 2, dir: 2 });
certo('aquecimento: um pivot nunca se apoia em velas sem RSI (o mínimo da vela 4 não conta, o da vela 7 sim)', pv(r, 'baixo') === '7' && pv(r, 'alto') === '', `${pv(r, 'baixo')} | ${pv(r, 'alto')}`);
certo('sem velas, ou com menos do que as precisas, não há nada', igual(divergencias([], []), { pivots: [], divs: [] }) && igual(divergencias(velasDe(reta(8)), reta(8)), { pivots: [], divs: [] }));

// ---------- Bear simples ----------
// Dois topos do RSI (75 na vela 10, 68 na vela 30) com o preço sempre a subir
rsi = tenda(41, [[10, 75, 3], [30, 68, 2.3]]); velas = velasDe(reta(41));
r = divergencias(velas, rsi);
certo('bear: preço mais alto e RSI mais baixo entre dois topos do RSI', igual(r.divs, [{ tipo: 'bear', de: 10, ate: 30, confirmada: 35, distancia: 19, classe: 'regular', zona: 'ob' }]), JSON.stringify(r.divs));
certo('a divergência só se conhece 5 velas depois do pivot novo', divergencias(velas, rsi, { fim: 35 }).divs.length === 0 && divergencias(velas, rsi, { fim: 36 }).divs.length === 1 && pv(divergencias(velas, rsi, { fim: 35 }), 'alto') === '10');
certo('fim: sem a vela em formação, a conta é a mesma que com as velas cortadas', igual(divergencias(velas, rsi, { fim: 38 }), divergencias(velas.slice(0, 38), rsi.slice(0, 38))));
certo('se o RSI tiver menos valores do que há velas, contam só as que têm', igual(divergencias(velas, rsi.slice(0, 33)), divergencias(velas.slice(0, 33), rsi.slice(0, 33))));
// O espelho
r = divergencias(velasDe(reta(41, 200, -0.5)), rsi.map((x) => 100 - x));
certo('bull: preço mais baixo e RSI mais alto entre dois fundos do RSI', igual(r.divs, [{ tipo: 'bull', de: 10, ate: 30, confirmada: 35, distancia: 19, classe: 'regular', zona: 'os' }]), JSON.stringify(r.divs));
certo('desligadas, não saem', divergencias(velas, rsi, { bear: false }).divs.length === 0 && divergencias(velasDe(reta(41, 200, -0.5)), rsi.map((x) => 100 - x), { bull: false }).divs.length === 0);

// ---------- Velas entre os pivots: 5 a 60 ----------
rsi = tenda(91, [[10, 75, 3], [80, 68, 2.3]]); velas = velasDe(reta(91));
certo('longe de mais (69 velas entre os topos): não conta; com o máximo em 80 já conta', divergencias(velas, rsi).divs.length === 0 && dv(divergencias(velas, rsi, { max: 80 })) === 'bear 10>80' && divergencias(velas, rsi, { max: 80 }).divs[0].distancia === 69);
certo('o limite conta as velas ENTRE os dois pivots: 69 passa com máximo 69 e não com 68', divergencias(velas, rsi, { max: 69 }).divs.length === 1 && divergencias(velas, rsi, { max: 68 }).divs.length === 0);
// Topos nas velas 4, 10 e 14; entre o 10 e o 14 há só 3 velas
rsi = [60, 70, 74, 78, 80, 76, 70, 64, 60, 66, 70, 66, 62, 68, 75, 70, 64, 60];
velas = velasDe([90, 92, 94, 96, 100, 99, 98, 97, 96, 100, 105, 104, 103, 106, 110, 109, 108, 107]);
r = divergencias(velas, rsi, { esq: 2, dir: 2 });
certo('perto de mais (bot): salta o pivot que está a menos de 5 velas e tenta o anterior', dv(r) === 'bear 4>10; bear 4>14' && r.divs[1].distancia === 9, dv(r));
certo('perto de mais (TradingView): só olha para o pivot imediatamente anterior, e esse não serve', dv(divergencias(velas, rsi, { esq: 2, dir: 2, antigos: false })) === 'bear 4>10');
certo('mínimo e máximo a mandar: com 10 a 60 não fica nenhuma; com 5 a 8 fica só a primeira', divergencias(velas, rsi, { esq: 2, dir: 2, min: 10 }).divs.length === 0 && dv(divergencias(velas, rsi, { esq: 2, dir: 2, max: 8 })) === 'bear 4>10');

// ---------- Linha limpa ----------
// Depois do primeiro topo o RSI fica colado lá em cima (74,9 a 74,4) antes de cair: fura a linha entre os topos por 1,5 pontos
rsi = Array.from({ length: 41 }, (_, i) => (i <= 10 ? 75 - 3 * (10 - i) : i <= 16 ? 75 - 0.1 * (i - 10) : i < 20 ? [66, 58, 51][i - 17] : Math.max(45, 68 - 2.3 * Math.abs(i - 30))));
velas = velasDe(reta(41));
certo('linha suja: o RSI fura a linha entre os dois topos por mais de 1 ponto e a divergência não vale', divergencias(velas, rsi).divs.length === 0 && pv(divergencias(velas, rsi), 'alto') === '10,30');
certo('linha suja: sem o filtro (TradingView) vale; com 2 pontos de tolerância também', dv(divergencias(velas, rsi, { limpa: null })) === 'bear 10>30' && dv(divergencias(velas, rsi, { limpa: 2 })) === 'bear 10>30' && divergencias(velas, rsi, { limpa: 1.4 }).divs.length === 0);

// ---------- Pivots mais antigos e escondidas ----------
// Três topos: o do meio (vela 22) tem o preço mais alto e o RSI mais baixo
rsi = tenda(41, [[10, 80, 3], [22, 60, 2.5], [34, 70, 2.5]]);
velas = velasDe(Array.from({ length: 41 }, (_, i) => (i <= 10 ? 90 + i : i <= 22 ? 100 + (20 * (i - 10)) / 12 : i <= 34 ? 120 - (10 * (i - 22)) / 12 : 110 - (i - 34))));
certo('o terceiro topo não diverge do segundo (preço mais baixo) mas diverge do primeiro: o bot encontra-a', dv(divergencias(velas, rsi)) === 'bear 10>22; bear 10>34', dv(divergencias(velas, rsi)));
certo('o TradingView, que só compara com o pivot anterior, fica só com a primeira', dv(divergencias(velas, rsi, { antigos: false })) === 'bear 10>22');
certo('as escondidas só saem quando se pedem', dv(divergencias(velas, rsi, TODOS)) === 'bear 10>22; bullEscondida 19>26; bear 10>34; bearEscondida 22>34', dv(divergencias(velas, rsi, TODOS)));
certo('bearEscondida: preço mais baixo e RSI mais alto entre dois topos; bullEscondida: preço mais alto e RSI mais baixo entre dois fundos', (() => { const d = divergencias(velas, rsi, TODOS).divs, a = d.find((x) => x.tipo === 'bearEscondida'), b = d.find((x) => x.tipo === 'bullEscondida'); return velas[a.ate].c < velas[a.de].c && rsi[a.ate] > rsi[a.de] && velas[b.ate].c > velas[b.de].c && rsi[b.ate] < rsi[b.de]; })());
certo('vêm por ordem do pivot novo', (() => { const d = divergencias(velas, rsi, TODOS).divs; return d.every((x, i) => !i || d[i - 1].ate <= x.ate); })());

// ---------- Fecho ou pavio ----------
// No segundo topo o fecho é mais baixo (99 contra 100) mas o máximo é mais alto (103 contra 101)
rsi = tenda(41, [[10, 75, 3], [30, 68, 2.3]]);
velas = velasDe(Array.from({ length: 41 }, (_, i) => (i === 10 ? 100 : i === 30 ? 99 : 95)), Array.from({ length: 41 }, (_, i) => (i === 30 ? 4 : 1)));
certo('preço (bot): lê-se o fecho da vela do pivot, e por ele não há divergência', divergencias(velas, rsi).divs.length === 0);
certo('preço (TradingView): pelo pavio (máximo nos topos) há', dv(divergencias(velas, rsi, { preco: 'pavio' })) === 'bear 10>30');

// ---------- O que o bot tem a mais ----------
// Zonas extremas confirmam mais depressa. Topos de 90 (vela 6) e 85 (vela 14), e só há uma vela depois do segundo
rsi = [50, 55, 60, 70, 80, 85, 90, 84, 78, 72, 70, 74, 78, 82, 85, 80]; velas = velasDe(reta(16));
const degraus = { esq: 3, dir: { normal: 3, obOs: 1, muito: 1 }, min: 1, max: 20 };
r = divergencias(velas, rsi, degraus);
certo('zonas: com o RSI acima de 80, o pivot vale com uma vela à direita (confirmada na vela seguinte)', igual(r.divs, [{ tipo: 'bear', de: 6, ate: 14, confirmada: 15, distancia: 7, classe: 'regular', zona: 'very_ob' }]), JSON.stringify(r.divs));
certo('zonas: com um só valor para a direita (3), ainda falta esperar', divergencias(velas, rsi, { ...degraus, dir: 3 }).divs.length === 0);
certo('zonas: fora das zonas extremas (limites em 88 e 95) o mesmo pivot precisa das 3 velas', divergencias(velas, rsi, { ...degraus, zonas: { ob: 88, muitoOb: 95 } }).divs.length === 0);
certo('zona da divergência: "very_ob" só com os DOIS pivots acima de 80; com o limite em 88 o segundo (85) já só dá "ob"', divergencias(velas, rsi, { ...degraus, zonas: { muitoOb: 88 } }).divs[0]?.zona === 'ob' && divergencias(velas, rsi, { ...degraus, zonas: { muitoOb: 88 }, ambas: false }).divs[0]?.zona === 'very_ob');
certo('zona "weak": nenhum dos pivots dentro da zona', divergencias(velas, rsi, { ...degraus, dir: 1, zonas: { ob: 95, muitoOb: 99 } }).divs[0]?.zona === 'weak');
// Pivots colados (uma vela entre eles)
rsi = [50, 60, 55, 58, 50]; velas = velasDe([100, 101, 102, 103, 104]);
r = divergencias(velas, rsi, { esq: 1, dir: 1, min: 1, max: 20 });
certo('classe: "small" com uma vela ou menos entre os pivots, "regular" com mais', r.divs.length === 1 && r.divs[0].classe === 'small' && r.divs[0].distancia === 1 && divergencias(velas, rsi, { esq: 1, dir: 1, min: 1, max: 20, pequena: 0 }).divs[0].classe === 'regular');

// ---------- Não estraga o que recebe ----------
rsi = Object.freeze(tenda(41, [[10, 75, 3], [30, 68, 2.3]])); velas = Object.freeze(velasDe(reta(41)).map(Object.freeze));
const opc = Object.freeze({ max: 80, zonas: Object.freeze({ ob: 70 }) });
certo('não mexe nas velas, no RSI nem nas opções, e dá sempre o mesmo', igual(divergencias(velas, rsi, opc), divergencias(velas, rsi, opc)) && divergencias(velas, rsi, opc).divs[0].zona === 'weak' && OPCOES.zonas.ob === 60);

const REAL = {
  t0: 1797413400, // 2026-12-16T09:30:00 UTC; uma vela a cada 900 s
  // Em cêntimos. c: fecho (a primeira vela inteira, depois a diferença para o fecho anterior). o: abertura menos o fecho anterior
  // (na primeira, menos o próprio fecho). h: máximo menos o fecho. l: fecho menos o mínimo.
  c: [4384978,-2878,24828,-28622,-15007,10304,8054,20896,-9121,3518,10048,15391,-1214,-12430,-14362,-803,-12023,-1720,-9652,-25191,227,-624,-13248,-23348,-22095,-1235,-4767,-10902,8150,11242,10814,-7614,9610,-31286,-6708,5815,31410,39647,22313,-3769,5726,14527,-745,6140,-5169,4194,1068,11675,6324,-4711,12740,2376,-2763,-18354,5793,3432,-3505,6429,-1003,18011,24554,-8032,20499,10000,56614,-20242,-15752,-7769,11645,-15286,14887,-6030,23101,1717,-13842,10292,249,-5661,674,9641,-3342,2044,-3266,-5902,15780,-6120,2015,9190,3272,-3445,-6296,30,11786,-38211,-4205,12324,1974,-3567,20237,12692,18293,-4458,27544,2373,-3427,6928,-2604,6501,-15026,-4461,-119,-422,-11560,7821,-15342,-15137,5352,69286,-23774,-41072,18037,-153,1671,6632,4853,10700,35885,9305,-2481,8575,16543,-23421,-12249,10419,-2044,-24595,3973,-8398,1255,16443,6696,-2034,-10593,135,-8348,6487,-15017,-21730,16409,-4963,-26832,-22479,-41501,1401,47030,4898,-16264,7570,-3729,13856,-839,-12240,-21150,-33560,-29954,14803,-2917,-1755,16582,7652,7123,-3453,-8902,-4773,-4264,-8087,29645,2035,10567,-2419,-5332,-1328,4598,-7681,-593,1659,-4520,-12547,-5204,10313,-8057,6460,-14216,-13849,-12955,-142,21730,12166,-1743,-9746,-1700,4367,3754,-2860,-6194,-15929,-25363,-6939,-287,10964,-5845,16748,85718,-30280,11511,24288,-18815,43119,-19718,48772,11304,-30164,-16532,4003,37317,-5610,9862,10667,4972,-11354,-3433,584,-6891,7387,-15301,5463,-15022,14628,-12745,650,23660,23174,-7715,-15106,9031,-16711,1500,-383,8052,-7240,8856,-3913,42137,4308,6370,48371,32326,-10413,17205,-25400,-1035,-15820,-444,12313,4876,-407,8808,-4159,-4616,-2545,-1630,7991,-13,7470,-5349,-2970,10512,-593,6117,1211,-4586,15365,7497,-6919,-13279,-9359,-3782,1452,-2877,10120,-7761,-7993,12362,12974,-633,9113,-6248,3878,-4653,-6207,1665,6900,7155,1148,-6227,7078,-1340,-2583,11110,-8688,3133,8299,-859,-14179,-5556,1192,2186,-4500,-13602,-27865,13206,-5741,-10336,-1385,10515,3553,7622,9160,2367,-13054,-135,6695,5062,-5396,21769,-747,2786,-899,-14701,7354,7390,-5143,-4677,-291,691,-4657,-14831,-2007,9345,-2181,6140,-8131,-1125,5355,-19733,-9371,1323,-5356,-31874,7413,-2166,9861,-5828,-2063,-1896,-642,1755,-6767,7098,5025,18438,476,-4492,-8178,-6814,-2089,12003,-745,10844,-6945,-3505,2944,-16476,8451,5434,-8753,-7129,-3103,2588,-1022,4280,5768,6979,-5396,-5521,11625,-4688,-848,59704,16656,-9322,-9874,-56639,-6161,-15377,-12428,7295,10064,-804,4037,17262,-4700,5458,19356,7312,-779,-1094,-9250,7742,-5091,2110,10514,373,581,2172,-2947,1700,-4811,-7334,-17940,8868,-2549,-33028,7717,3404,-16901,-15341,-12811,30061,5919,1869,8168,-19261,1126,-13107,-13697,-11357,8009,3676,9692,5277,-12818,-14838,-22549,12605,-4580,-12585,-1827,-8517,10369,5379,3064,-4388,-2510,-1626,17520,-4362,19509,-3600,-3131,-1472,16403,-4322,1397,-23475,-15452,10565,-39654,5650,-3616,8957,-6633,-10817,-4270,2157,-9187,1717,-5787,5918,2054,-12519,-851,9516,-5832,5578,-13420,8023,10313,-8117,-6340,-29832,35051,15160,-18793,7056,7644,1641,-2719,5836,714,-16965,-4724,-2962,-12402,-3497,-2708,2225,-306,-1435,-6167,7725,-1324,-671,-20485,3376,7964,18344,-7616,4175,5870,5854,1716,11742,986,-11728,-8132,5538,6347,-8711,9710,2104,-5303,-13159,156,-5071,24110,-3802,29918,20786,-7978,24877,-5379,5012,13455,3696,-18110,-2062,-6685,2701,-64904,-9149,-10021,8056,4613,-16194,8448,-4747,11310,-2545,5759,-4265,35465,23805,2741,1957,5860,-20359,-3125,1250,11028,9246,1955,-3492,-4998,-8060,-16898,11959,8426,-15512,-10128,-2414,4221,-4841,-3864,22762,-11342,10061,11538,-304,-4697],
  o: [-7562,0,-1,-1,0,0,0,0,-1,-1,0,1,0,-5,0,0,23,0,0,0,5,15,0,0,0,0,1,-1,1,0,0,33,-13,-1,-1,0,0,-32,0,0,0,0,0,0,0,0,0,-1,0,0,0,0,1,0,1,0,0,0,29,-1,0,1,0,-1,0,-1,-1,-1,-1,-1,1,-1,0,0,0,-1,0,0,-1,0,-1,0,-1,-41,1,-1,0,53,0,-1,0,1,19,1,-1,0,0,1,-1,-1,-46,-1,-1,-1,-1,0,0,1,0,1,1,-1,0,-1,-15,0,-1,0,0,0,-1,-1,11,1,0,1,-1,0,1,1,-1,-1,0,0,1,0,0,-1,1,0,-1,0,-1,-1,0,0,0,0,0,0,0,0,0,-1,-1,0,0,-1,70,1,0,0,12,0,-1,-22,0,-12,-1,-1,0,0,0,1,1,0,32,0,0,-1,0,-1,1,1,0,1,-14,0,0,0,1,0,0,0,0,75,-1,-1,-1,-1,0,0,0,1,-1,-1,1,-1,-1,-1,0,0,-1,0,0,1,1,1,-1,-1,0,0,-10,-1,0,0,0,1,43,1,0,0,-8,-1,0,1,-1,0,26,0,0,0,0,0,1,0,-29,0,1,0,-1,1,19,1,0,-1,-2,-1,0,-1,0,-1,0,1,1,1,0,19,0,1,0,-1,0,0,0,1,0,1,1,-1,1,-1,0,-1,1,-1,1,1,0,0,-1,1,0,0,1,0,0,0,0,0,0,-1,-1,1,1,0,1,-1,0,0,0,0,62,0,-1,1,-1,1,-1,-1,0,0,-1,29,1,-1,0,1,0,1,0,-1,1,0,0,-1,0,0,-1,1,0,0,0,0,0,0,-1,0,-1,0,0,-1,-1,-1,-1,0,1,0,0,-50,0,0,0,0,1,0,0,0,0,-1,-1,-1,0,1,0,0,0,0,-3,170,0,1,1,0,0,0,0,0,-48,0,-1,0,-1,0,0,-1,-100,-1,1,0,4,-1,0,0,1,0,0,0,1,1,0,0,-1,0,-1,-1,0,1,0,-1,0,0,0,0,1,16,-1,0,0,0,0,-1,0,0,0,-1,0,0,-1,-1,1,1,-1,257,-1,37,0,-1,0,-1,0,0,-1,0,0,-1,-1,1,-63,-1,1,1,0,0,0,1,0,0,-1,0,0,0,1,1,0,0,1,0,1,0,0,-1,0,-1,0,-48,-1,0,1,0,0,1,-1,1,1,-1,-1,1,-90,0,-14,0,-1,-1,-2,1,1,42,27,1,2,-1,0,0,0,-1,-1,0,1,0,0,1,0,-1,-1,-1,0,0,0,0,0,0,1,0,0,0,0,0,0,0,-1,-1,0,-1,-1,0,1,0,-1,-69,0,1,0,-1,22,-1,0,1,0,0,-1,0,22,1,-1,-11,1,-16,1,0,71,0,1,-1,0,0,-1,1,0,1,-1,1,1,0,1,0,0,0,-1,0,0,1,-3,-1,-1,0,23,0,0,1],
  h: [6200,11128,4072,29682,15467,7547,18285,4812,14373,6874,2902,10911,22424,20095,28488,4986,12758,14086,17537,30970,23284,16520,14770,26558,27564,20328,9085,25998,4079,8660,8821,14026,0,44855,14151,8580,2867,19215,4950,9074,3648,9694,17866,396,27276,4748,12346,21458,9433,10888,6081,286,19534,19093,9204,18676,4868,3876,10559,2774,14635,16002,28128,6286,11854,21436,17252,11580,8564,15286,10351,6331,7831,4975,23124,4196,12399,9629,7571,3880,8705,2535,7379,10217,5618,16570,3116,11356,2204,8518,6296,8969,1743,38433,13983,5173,17766,12006,4335,3440,21800,5744,15970,11034,10088,5419,6278,3685,29534,13871,2777,2098,11560,2557,15327,16046,4950,25198,53436,44358,3699,12397,8345,8757,9455,11504,27476,12780,11787,1808,2167,27430,21533,3779,6856,34663,3099,9693,3022,12094,8964,6226,22278,4091,10418,3396,15154,32428,4622,10635,27702,23782,41501,8109,3408,9735,25569,490,16158,9198,16571,16663,22418,35091,29953,1730,24785,12944,1004,8694,3104,4132,9514,5628,5837,14532,8005,3120,7169,18208,7033,11658,2065,10376,10204,10169,13049,15395,11496,10598,11754,319,21347,16061,13147,6829,1206,7218,11091,15456,5522,2471,2050,5431,8693,19943,28688,10751,3191,4718,10079,6940,0,78041,10730,25735,21114,1700,23680,15738,19018,35441,27201,9468,3857,13910,11374,10814,7745,14183,12462,7847,18497,4175,16728,879,16662,461,15006,9689,1,19465,16939,25886,2934,24316,3522,2199,7255,11860,4981,6599,17882,5620,14079,19507,15304,18686,589,25399,10138,17642,6622,6402,1640,4258,1119,17631,12072,5963,6634,2188,6912,18091,21977,5098,2633,1736,0,8073,28859,8520,11848,22716,16848,14762,10863,4884,11907,691,7760,12704,3533,1858,9365,3423,11553,3694,4653,12537,4074,3536,8062,3344,6437,7240,7589,7945,3695,11591,5636,369,6360,17517,7638,5334,888,5575,18132,29806,2636,8326,11511,6517,841,17486,2679,6006,5683,13230,3795,3249,3224,7682,12772,10896,2267,9742,14909,3570,1,8216,8856,6168,3177,4658,14831,2856,2048,5796,546,8130,13044,5867,20027,10526,4651,6429,31874,621,11474,692,6484,10563,5765,11656,4794,13772,5878,2397,4030,4490,7164,9949,6814,4531,783,6906,169,7278,9511,1203,21383,4078,9158,8753,8853,3523,3055,3952,1559,7648,0,5634,10218,3395,7858,5130,33376,4288,21072,19422,56640,15584,16186,17305,5467,9768,11470,7333,612,9522,2821,9214,5440,3903,6271,11373,406,5497,3387,12853,1884,6679,2546,7017,6894,10107,7529,18384,4136,4599,35035,2259,7134,19132,15622,19991,7528,6913,1374,2949,22230,7786,17757,16605,15921,2125,1167,4211,6381,20914,15779,22549,5484,8763,13085,3080,17120,2627,769,3843,8635,2752,5641,7356,5626,5120,16683,7553,6356,2805,12132,1663,24056,16014,2370,39654,12202,13301,4879,6796,13870,7429,2694,11809,5082,20342,3088,3994,14075,4967,4617,9712,6824,17244,3800,1626,28141,23386,35907,1840,4839,28820,8713,7632,5090,5836,1,23988,19988,10700,10334,15950,8992,9160,3661,9056,7026,10479,2454,8382,2960,21206,5483,3718,5024,14676,1201,1003,6540,3740,12735,3609,11728,17883,2187,4194,8853,3120,8811,11952,13159,8724,5447,7324,10506,5395,5667,9590,5311,11625,10587,3829,2540,18888,7265,10384,549,64904,17554,13511,1,7874,16708,5145,5431,1279,9179,2236,5663,6173,11226,10408,9654,6684,26131,8438,4683,0,14551,6306,7582,8154,11127,19344,2211,4251,22874,13502,7810,3583,9114,3863,1983,19695,13919,5335,9397,14838],
  l: [7974,1100,31058,2326,3221,10833,13117,28540,1881,4871,15998,30635,8597,907,5505,10267,11557,5207,3499,18194,8871,15424,18049,13942,19239,7513,7937,5561,22403,23296,15297,2395,19810,2403,2334,18325,36108,42311,28077,10721,16575,17877,4543,12926,3751,5564,10068,18608,6940,1854,12741,14327,3301,15437,7447,9340,7274,9333,7310,33897,25015,5134,27458,16448,58336,14803,2491,2037,17328,5441,16313,6011,24374,7145,4444,14870,4668,2715,6010,10095,4376,15562,8693,2472,15839,1741,5968,10530,8189,1003,18691,4026,15846,7678,5811,15353,4310,2434,24134,13304,19073,6264,27545,6355,2651,9627,4428,7206,0,4506,8365,15649,1452,10603,4542,4192,16470,71978,18490,7521,47304,10384,7641,13942,9975,14496,37195,15988,3174,10566,21810,8814,2953,11860,5532,4425,6116,3450,9163,16939,8783,5435,237,8103,8267,7062,6058,502,22711,2156,1875,1614,30252,17914,49539,21894,744,13727,7909,13855,6278,3325,6370,21909,5637,16779,5370,5221,17492,8574,11502,6364,1087,15389,6325,454,29892,8976,12211,2677,12369,4337,8009,157,3216,7528,2663,3070,795,11980,8825,13933,102,3901,7910,4919,25079,12652,2335,2094,5905,5251,10782,6609,7253,3251,5780,12157,17874,23192,4372,18617,90606,22150,20215,27463,16103,47970,12321,50592,32709,1256,8914,7225,41924,1026,10296,11106,14712,9512,1670,6404,2920,27585,1409,6109,4930,21013,3898,3697,25177,38549,6957,9913,33389,2234,12095,12161,13913,122,11579,7890,42118,16398,12516,57292,48218,9730,25475,0,5243,4246,10610,12313,9624,11793,9926,4060,2636,2274,8957,7992,1791,7471,1794,7458,13065,4622,10458,3727,259,16146,7497,1080,534,16247,2488,5232,0,12423,986,4273,12363,17348,5822,9518,1,3878,8396,1740,10216,6901,8689,3059,7968,7079,5782,1987,13597,910,6042,12641,3080,1,3447,4705,5096,6090,11289,8536,31892,6105,6048,3774,10568,3554,7622,11914,4218,2087,8508,12159,5368,452,23829,2139,5773,1327,6636,8173,14875,3322,2203,6157,3468,374,12146,4391,10438,6142,9254,2494,638,9231,4209,3114,7450,8271,20422,13853,0,13327,3190,3242,1783,3680,8680,6079,12786,8232,18439,7187,1432,1282,5616,901,12160,880,14741,10359,223,4881,8166,13000,6112,937,2779,11120,6937,4380,8217,10054,7617,640,3245,12985,3291,3718,60840,26264,4236,0,61661,922,11995,19695,11902,10730,4250,4771,22406,6849,13774,23663,8312,10155,7253,5466,11252,1492,4865,10514,4930,5081,6682,785,4879,1890,5101,1,13432,3897,16228,9711,8333,803,26391,24480,31333,14483,9623,11212,640,5862,1708,7593,10501,14209,11926,17157,26895,2437,13198,13378,16890,2132,2865,5862,10421,14660,13294,11966,3964,6732,6323,18448,5680,19509,1362,2902,2788,17357,0,2028,5840,15448,15326,3760,5649,315,8958,1616,13300,8544,9938,1,18378,2265,23848,10372,6784,4146,10049,2376,5577,5180,11044,15011,20945,1630,4622,40168,21259,291,19675,7798,7136,10462,11823,27538,847,7946,2341,4159,4966,2352,8679,6215,10005,2437,7978,302,12108,13516,10646,9477,22673,1,9982,8535,7313,2479,12290,3203,1593,1,12852,6347,1,10751,11718,2552,7465,2711,4218,26289,1497,32704,22190,6416,31684,10375,9229,15704,12741,0,8048,4134,10069,1374,12064,9226,18877,6482,13409,15805,8133,14987,1443,9283,7769,35465,26704,8208,7269,9364,11344,3831,3327,20999,15569,4884,0,3463,0,3747,14753,13688,1444,3541,4883,10873,1017,8310,24087,418,12261,19606,5778,15177],
};
// (a) O detetor verdadeiro do bot (cópia exata de _detect_rsi_divergence_core, enumerate_all) sobre estas 600 velas, com esq 5, dir 5, 5 a 60 e linha limpa 1,0: [de, ate]
const BOT = {"bear":[[73,79],[73,88],[64,107],[107,117],[107,130],[220,228],[228,241],[256,282],[282,308]],"bull":[[27,34],[152,164],[164,195],[164,208],[358,367],[375,387],[367,405],[437,446],[437,458],[458,477],[458,487],[458,500],[500,523]],"bearEscondida":[[159,178],[159,212],[350,371],[350,378],[450,471],[509,533]],"bullEscondida":[[69,83],[69,94],[94,115],[222,238],[262,275],[262,291]]};
const BOT_ZONAS = {"bear|64|107":"ob","bear|73|79":"ob","bear|73|88":"ob","bear|107|117":"ob","bear|107|130":"ob","bear|220|228":"ob","bear|228|241":"ob","bear|256|282":"ob","bear|282|308":"ob","bull|27|34":"os","bull|152|164":"os","bull|164|195":"os","bull|164|208":"os","bull|358|367":"os","bull|367|405":"weak","bull|375|387":"weak","bull|437|446":"os","bull|437|458":"os","bull|458|477":"weak","bull|458|487":"os","bull|458|500":"os","bull|500|523":"os","bearEscondida|159|178":"weak","bearEscondida|159|212":"weak","bearEscondida|350|371":"weak","bearEscondida|350|378":"weak","bearEscondida|450|471":"weak","bearEscondida|509|533":"weak","bullEscondida|69|83":"weak","bullEscondida|69|94":"weak","bullEscondida|94|115":"weak","bullEscondida|222|238":"weak","bullEscondida|262|275":"ob","bullEscondida|262|291":"weak"};
const BOT_SEM_LINHA_LIMPA = {"bear":13,"bull":17,"bearEscondida":9,"bullEscondida":10}; // quantas dá sem o filtro da linha limpa
const BOT_PIVOTS = {"alto":[51,64,73,79,88,107,117,130,140,159,170,178,197,212,220,228,241,256,266,282,295,308,336,350,371,378,399,414,424,441,450,471,502,509,520,533,554,575,581],"baixo":[27,34,53,69,83,94,115,137,152,164,175,195,208,222,238,249,262,275,291,299,319,347,358,367,375,387,405,437,446,458,477,487,500,523,535,544,561,577,593]};
// O mesmo detetor com os valores que o bot usa nas regulares (esq 3, dir 3 / 1 / 1 conforme a zona, 1 a 20)
const BOT_CONFIG = {"bull":[[27,34],[152,164],[319,323],[358,367],[375,382],[375,387],[437,446],[437,453],[437,458],[458,477],[487,491],[491,495]],"bear":[[73,79],[79,84],[73,88],[88,92],[107,117],[107,127],[212,217],[220,228],[228,241],[266,273],[266,279],[295,303]]};
// (b) O que o "RSI divergence indicator" do TradingView (versão 38, valores da print) respondeu em BINANCE:BTCUSDT a 15 minutos: vela do pivot novo
const TV_DESDE = 200;
const TV = {"bull":[387,477,523],"bullEscondida":[238,275],"bear":[228,241],"bearEscondida":[371,378,471]};
const TV_PIVOTS = {"baixo":[208,222,238,249,262,275,291,299,319,347,358,367,375,387,405,437,446,458,477,487,500,523,535,544,561,577,593],"alto":[212,220,228,241,256,266,282,295,308,336,350,371,378,399,414,424,441,450,471,502,509,520,533,554,575,581]};

// ---------- Caso real: 600 velas de BTCUSDT a 15 minutos ----------
const velasReais = [];
for (let i = 0, c = 0; i < REAL.c.length; i++) {
  const antes = c;
  c += REAL.c[i];
  velasReais.push({ t: REAL.t0 + 900 * i, o: ((i ? antes : c) + REAL.o[i]) / 100, h: (c + REAL.h[i]) / 100, l: (c - REAL.l[i]) / 100, c: c / 100 });
}
const rsiReal = new Rsi(14).carregar(velasReais.map((v) => v.c)).valores;
certo('caso real: 600 velas inteiras (máximo e mínimo a envolver a abertura e o fecho) e RSI a partir da vela 14', velasReais.length === 600 && velasReais.every((v) => v.h >= Math.max(v.o, v.c) && v.l <= Math.min(v.o, v.c)) && rsiReal[13] === null && rsiReal[14] > 0 && velasReais[0].c === 43849.78);
const pares = (l, tipo) => JSON.stringify(l.filter((d) => d.tipo === tipo).map((d) => [d.de, d.ate]));
const lista = (l) => JSON.stringify(l);

// (a) contra o bot
r = divergencias(velasReais, rsiReal, TODOS);
for (const tipo of Object.keys(BOT)) certo(`bot, ${tipo}: as mesmas ${BOT[tipo].length} divergências, com os mesmos dois pivots`, pares(r.divs, tipo) === lista(BOT[tipo]), pares(r.divs, tipo));
certo('bot: a mesma zona em cada uma das 34', r.divs.length === 34 && r.divs.every((d) => BOT_ZONAS[`${d.tipo}|${d.de}|${d.ate}`] === d.zona));
certo('bot: os mesmos pivots (38 altos e 39 baixos)', lista(r.pivots.filter((p) => p.tipo === 'alto').map((p) => p.i)) === lista(BOT_PIVOTS.alto) && lista(r.pivots.filter((p) => p.tipo === 'baixo').map((p) => p.i)) === lista(BOT_PIVOTS.baixo), `${r.pivots.length}`);
certo('bot: confirmada 5 velas depois do pivot novo, distância certa e classe "regular" em todas', r.divs.every((d) => d.confirmada === d.ate + 5 && d.distancia === d.ate - d.de - 1 && d.distancia >= 5 && d.distancia <= 60 && d.classe === 'regular'));
const sem = divergencias(velasReais, rsiReal, { ...TODOS, limpa: null }).divs;
certo('bot sem a linha limpa: as mesmas contagens (13 bear, 17 bull, 9 e 10 escondidas)', Object.keys(BOT_SEM_LINHA_LIMPA).every((t) => sem.filter((d) => d.tipo === t).length === BOT_SEM_LINHA_LIMPA[t]), JSON.stringify(Object.keys(BOT_SEM_LINHA_LIMPA).map((t) => sem.filter((d) => d.tipo === t).length)));
const cfg = divergencias(velasReais, rsiReal, { esq: 3, dir: { normal: 3, obOs: 1, muito: 1 }, min: 1, max: 20 }).divs;
certo('bot com os valores do próprio bot (3 velas à esquerda; 3, 1 ou 1 à direita conforme a zona; 1 a 20): as mesmas 12 bull e 12 bear', pares(cfg, 'bull') === lista(BOT_CONFIG.bull) && pares(cfg, 'bear') === lista(BOT_CONFIG.bear), `${pares(cfg, 'bull')} ${pares(cfg, 'bear')}`);
r = divergencias(velasReais, rsiReal);
certo('por omissão saem só as bull e as bear do bot (13 e 9)', r.divs.length === 22 && pares(r.divs, 'bull') === lista(BOT.bull) && pares(r.divs, 'bear') === lista(BOT.bear));

// (b) contra o TradingView (a partir da vela 200, onde o RSI destas 600 velas já é o que o TradingView calcula com a história toda)
const tv = divergencias(velasReais, rsiReal, { ...TODOS, ...OPCOES_TV });
const desde = (l) => l.filter((x) => x >= TV_DESDE && x < 595);
for (const tipo of Object.keys(TV)) certo(`TradingView, ${tipo}: as mesmas ${TV[tipo].length}, no mesmo pivot`, lista(desde(tv.divs.filter((d) => d.tipo === tipo).map((d) => d.ate))) === lista(TV[tipo]), lista(desde(tv.divs.filter((d) => d.tipo === tipo).map((d) => d.ate))));
certo('TradingView: os mesmos pivots (26 altos e 27 baixos)', lista(desde(tv.pivots.filter((p) => p.tipo === 'alto').map((p) => p.i))) === lista(TV_PIVOTS.alto) && lista(desde(tv.pivots.filter((p) => p.tipo === 'baixo').map((p) => p.i))) === lista(TV_PIVOTS.baixo));
// O sistema do bot não é o do TradingView: nestas velas, as bull e bear do TradingView estão todas entre as do bot, que encontra mais
const chave = (d) => `${d.tipo}|${d.de}|${d.ate}`, doBot = divergencias(velasReais, rsiReal).divs.filter((d) => d.ate >= TV_DESDE), doTv = tv.divs.filter((d) => d.ate >= TV_DESDE && (d.tipo === 'bull' || d.tipo === 'bear'));
certo('bot e TradingView, bull e bear a partir da vela 200: as 5 do TradingView estão nas 14 do bot', doTv.length === 5 && doBot.length === 14 && doTv.every((d) => doBot.some((x) => chave(x) === chave(d))), `${doTv.length} ${doBot.length}`);

// ---------- Nada do que se desenha muda depois ----------
// Com as velas a chegarem uma a uma, o que já estava confirmado fica igual
const tudo = divergencias(velasReais, rsiReal, TODOS);
let firme = true;
for (let k = 0; k <= 600 && firme; k++) {
  const ate = divergencias(velasReais, rsiReal, { ...TODOS, fim: k });
  firme = igual(ate.divs, tudo.divs.filter((d) => d.confirmada < k)) && igual(ate.pivots, tudo.pivots.filter((p) => p.i + 5 < k));
}
certo('vela a vela, uma divergência ou um pivot já confirmados nunca mudam nem desaparecem', firme);
let firmeBot = true;
const comDegraus = { ...TODOS, esq: 3, dir: { normal: 3, obOs: 1, muito: 1 }, min: 1, max: 20 }, tudoBot = divergencias(velasReais, rsiReal, comDegraus);
for (let k = 0; k <= 600 && firmeBot; k += 3) firmeBot = igual(divergencias(velasReais, rsiReal, { ...comDegraus, fim: k }).divs, tudoBot.divs.filter((d) => d.confirmada < k));
certo('o mesmo com a confirmação mais rápida nas zonas extremas', firmeBot && tudoBot.divs.some((d) => d.confirmada === d.ate + 1) && tudoBot.divs.some((d) => d.confirmada === d.ate + 3));

// ---------- Custo ----------
// A app refaz a conta toda quando chegam velas: tem de crescer a direito com o número de velas
const muitas = Array.from({ length: 100000 }, (_, i) => velasReais[i % 600]), rsiMuitas = Array.from({ length: 100000 }, (_, i) => rsiReal[14 + (i % 586)]);
const t0 = performance.now(), grande = divergencias(muitas, rsiMuitas, TODOS), ms = performance.now() - t0;
certo('100 000 velas em menos de meio segundo', ms < 500 && grande.divs.length > 1000, `${ms.toFixed(0)} ms`);
fim();
