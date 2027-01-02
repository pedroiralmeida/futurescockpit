// Conta simulada: abre, gere e fecha posições com preços reais, mas sem dinheiro. As ordens a mercado executam-se
// contra o livro de ordens verdadeiro da corretora escolhida e pagam a comissão dela. O funding também conta (ver funding-pago.js).
import { estado, local, gravar, carimbo, porRegisto, mexidas, receber } from './loja.js';
import { taxasDe, mercadoEm, nomeCorretora } from './corretoras.js';
import { executar, executarQtd, meio } from './rota.js';
import { sitio, eWallet, contaEnvio, validarEnvio } from './envios.js';
import { posicaoBoa, ordemBoa, fundingDe, quantasEm, quais, desdeQuando, refazer, porOrdem } from './registos.js';
import { id as novoId, dolar, preco, pct } from './util.js';
import { agora } from './hora.js';

const sinal = (lado) => (lado === 'long' ? 1 : -1);
const aberta = (p) => p.estado === 'aberta';
// As posições arrumadas em abertas e fechadas, e o que cada corretora já ganhou ou perdeu com elas. Isto pergunta-se a cada preço que chega, e ao
// fim de uns meses são milhares de trades: só se refaz quando se mexe nos registos. Por isso, mudar um é sempre pôr outro no lugar dele, com porRegisto().
// Só as inteiras entram nas contas: um registo estragado não pode deixar as outras posições sem ninguém a vigiá-las.
const lembrar = (grupo, fazer) => { let de = null, vez = -1, tem = null; return () => { const x = estado.sim[grupo]; if (x !== de || vez !== mexidas[grupo]) { tem = fazer(Object.values(x)); de = x; vez = mexidas[grupo]; } return tem; }; };
const arrumadas = lembrar('posicoes', (ps) => {
  const boas = ps.filter(posicaoBoa), deu = new Map(boas.map((p) => [p.corretora, []]));
  for (const p of boas) deu.get(p.corretora).push(p.realizado - p.comissoes + fundingDe(p));
  return { boas, abertas: boas.filter(aberta).sort((a, b) => b.aberta - a.aberta), fechadas: boas.filter((p) => p.estado === 'fechada').sort((a, b) => b.fechada - a.fechada), deu };
});
const todas = () => arrumadas().boas;

// ---------- Contas ----------
// Preço a que a corretora liquida a posição, com margem isolada: quando o que resta da margem chega à margem de
// manutenção. É uma aproximação: as corretoras têm escalões e podem juntar outras posições.
// mm: a margem de manutenção com que a posição abriu. Serve se a corretora entretanto deixar de ter a moeda.
export function precoLiquidacao({ lado, entrada, alav, corretora, moeda, mm: antes }) {
  const mm = mercadoEm(corretora, moeda)?.mm ?? antes ?? Math.min(0.05, 0.5 / alav);
  const p = lado === 'long' ? (entrada * (1 - 1 / alav)) / (1 - mm) : (entrada * (1 + 1 / alav)) / (1 + mm);
  return p > 0 ? p : 0;
}
// Com que entrada e com que alavancagem fica uma posição (ja) depois de uma ordem do mesmo lado. A corretora junta as duas, e a liquidação é a da soma.
export function comReforco(ja, { lado, corretora, moeda, valor, alav }, px) {
  if (!ja) return { lado, corretora, moeda, entrada: px, alav };
  const v = valor > 0 ? valor : 0, qtd = ja.qtd + v / px, entrada = (ja.entrada * ja.qtd + v) / qtd;
  return { ...ja, qtd, entrada, alav: (entrada * qtd) / (ja.margem + v / alav) };
}
// O stop que já lá está, se depois da ordem a liquidação passar para antes dele. parciais: os stops que fecham só uma parte
export function stopTarde(ja, liq, parciais = []) {
  const x = ja && liq > 0 && [ja.stop, ...parciais.map((o) => o.preco)].find((y) => y > 0 && sinal(ja.lado) * (y - liq) <= 0);
  return x ? `Com esta ordem, a liquidação da posição (${preco(liq)}) fica antes do stop que ela tem (${preco(x)}): ele nunca chegaria a disparar. Baixa a alavancagem ou põe um stop mais perto.` : '';
}
// Uma ordem limite para lá do stop ou da liquidação de uma posição não a reforça: quando o preço lá chegar, ela já saiu, e a ordem abre outra
export function jaSaiu(p, px, liq = precoLiquidacao(p), parciais = stops(p.id)) {
  const antes = (x) => x > 0 && sinal(p.lado) * (px - x) < 0; // o preço passa por lá primeiro
  return antes(p.stop) || antes(liq) || parciais.reduce((t, o) => t + (antes(o.preco) ? o.qtd : 0), 0) >= p.qtd * (1 - 1e-6);
}
// Preço em que a posição sai a zero depois de pagas as duas comissões
export function precoSemPerda(p) {
  const t = taxasDe(p.corretora, p.moeda).taker, s = sinal(p.lado);
  return p.entrada * (1 + s * 2 * t);
}
export const ganhoBruto = (p, px) => sinal(p.lado) * (px - p.entrada) * p.qtd;

// O que dá fechar 'qtd' moedas a este preço, já sem a comissão de as ter aberto e a de as fechar. Uma ordem a limite paga menos.
export function resultadoDe(p, px, qtd, limite) {
  const t = taxasDe(p.corretora, p.moeda);
  return sinal(p.lado) * (px - p.entrada) * qtd - (p.entrada * t.taker + px * t[limite ? 'maker' : 'taker']) * qtd;
}
// Resultado da parte ainda aberta, já descontando a comissão de abrir e a de fechar
export function resultado(p, px) {
  const t = taxasDe(p.corretora, p.moeda).taker;
  const bruto = ganhoBruto(p, px), fecho = px * p.qtd * t;
  return { bruto, liquido: bruto + p.realizado - p.comissoes + fundingDe(p) - fecho };
}

// ---------- Funding ----------
// Cada posição guarda o que pagou (negativo) ou recebeu: [[instante, dólares, 1 se foi estimado]]. Depois de fechada, e de se saber tudo, fica só
// a soma. As que já estavam fechadas antes de a app contar isto ficam como estavam.
// Os três dias são desde que se soube que fechou: pelas velas, pode ter sido há semanas.
const TRES_DIAS = 3 * 864e5;
export const fundingPorVer = () => todas().filter((p) => aberta(p) || (p.funding && !p.fundingFeito && agora() - Math.max(p.fechada, p.upd || 0) < TRES_DIAS)).map((p) => ({ p, de: Math.max(p.aberta, ...(p.funding || []).map((x) => x[0])) }));
// taxas: o que a corretora cobrou, [{ t, taxa, estimado }]. Uma taxa positiva pagam-na os longs.
export function porFunding(pid, taxas, px) {
  const p = estado.sim.posicoes[pid];
  if (!posicaoBoa(p) || p.fundingFeito) return;
  const lista = (p.funding || []).filter((x) => !(p.fechada && x[0] >= p.fechada)), ja = new Set(lista.map((x) => x[0])); // o de depois de fechar veio de um dispositivo que ainda não sabia
  for (const { t, taxa, estimado } of taxas) {
    if (t <= p.aberta || (p.fechada && t >= p.fechada) || ja.has(t) || !Number.isFinite(taxa)) continue;
    lista.push([t, -sinal(p.lado) * taxa * Math.max(0, quantasEm(p, t)) * (px > 0 ? px : p.entrada), estimado ? 1 : 0]);
  }
  const feito = p.estado === 'fechada' && taxas.some((x) => x.t >= p.fechada);
  if (lista.length === (p.funding || []).length && p.funding && !feito) return;
  lista.sort((a, b) => a[0] - b[0]);
  const funding = feito && lista.length ? [[lista.at(-1)[0], lista.reduce((s, x) => s + x[1], 0), lista.some((x) => x[2]) ? 1 : 0]] : lista;
  // A hora da última mudança quase não anda: é por ela que se sabe que velas é que contam para o stop, e aqui ninguém mexeu nele
  porRegisto('posicoes', { ...p, funding, ...(feito ? { fundingFeito: true } : {}), upd: (p.upd || 0) + 1 });
  gravar('funding');
}

export const posicoes = () => [...arrumadas().abertas];
// Ordens à espera, de três géneros:
//   de entrada: abrem ou reforçam uma posição;
//   de fecho (tipo 'fecho'): uma ordem limite que fecha parte de uma posição a um preço melhor do que o atual. É um alvo parcial;
//   stops parciais (tipo 'stop'): fecham parte da posição a mercado, se o preço lá chegar.
// As que fecham têm à espera um estado com o nome do tipo, e não 'pendente'. É de propósito: as versões da app anteriores à 1.6 tratam
// tudo o que está 'pendente' como ordem de entrada, e num dispositivo ainda por atualizar (os dados copiam-se entre eles) abriam uma
// posição com elas. Assim nem as veem. Só contam enquanto a posição delas estiver aberta.
const deFecho = (o) => o.tipo === 'fecho', deSaida = (o) => deFecho(o) || o.tipo === 'stop';
const pendente = (o) => (deSaida(o) ? o.estado === o.tipo && estado.sim.posicoes[o.pid]?.estado === 'aberta' : o.estado === 'pendente');
const aEspera = lembrar('ordens', (os) => os.filter((o) => ['pendente', 'fecho', 'stop'].includes(o.estado) && ordemBoa(o)).sort((a, b) => b.criada - a.criada));
export const ordens = () => aEspera().filter(pendente);
const saidasDe = (tipo, pid) => ordens().filter((o) => o.tipo === tipo && (!pid || o.pid === pid));
export const fechos = (pid) => saidasDe('fecho', pid);
export const stops = (pid) => saidasDe('stop', pid);
export const historico = () => [...arrumadas().fechadas];

// O dinheiro que se passou de uma conta para outra. Na simulação chega logo.
const feitas = lembrar('transf', (ts) => ts.filter((t) => !t.anulada && Number.isFinite(t.valor) && Number.isFinite(t.taxa)).sort((a, b) => b.t - a.t));
export const transferencias = () => [...feitas()];
const entrouMenosSaiu = (id, moeda) => feitas().reduce((s, t) => (moeda && t.moeda !== moeda ? s : s + (t.para === id ? t.valor - t.taxa : 0) - (t.de === id ? t.valor : 0)), 0);
// Quanto há numa conta. O ponto de partida está em sim.saldos; o resto sai das posições e das transferências.
export function saldo(idc) {
  if (eWallet(idc)) return saldoMoeda(idc, 'USDC') + saldoMoeda(idc, 'USDT');
  let s = Number(estado.sim.saldos[idc] || 0) + entrouMenosSaiu(idc);
  for (const x of arrumadas().deu.get(idc) || []) s += x;
  return s;
}
// Numa wallet, o USDC e o USDT são coisas separadas ('w-1|USDC'). Numa corretora é tudo dólares, e saem na moeda com que ela trabalha.
export function saldoMoeda(id, moeda) {
  if (!eWallet(id)) return sitio(id).moedas.includes(moeda) ? saldo(id) : 0;
  return Number(estado.sim.saldos[`${id}|${moeda}`] || 0) + entrouMenosSaiu(id, moeda);
}
export const livreMoeda = (id, moeda) => (eWallet(id) ? Math.max(0, saldoMoeda(id, moeda)) : sitio(id).moedas.includes(moeda) ? livre(id) : 0);
export function transferir({ de, para, moeda, valor }, nome) {
  const erro = validarEnvio({ de, para, moeda, valor, livre: livreMoeda(de, moeda) }, nome);
  if (erro) throw new Error(erro);
  const t = { id: novoId(), de, para, moeda, valor, taxa: contaEnvio({ de, para, valor }).taxa, t: agora(), upd: agora() };
  porRegisto('transf', t); gravar();
  return t;
}
export function emUso(idc) {
  let m = 0;
  for (const p of posicoes()) if (p.corretora === idc) m += p.margem;
  for (const o of ordens()) if (o.corretora === idc && !deSaida(o)) m += o.valor / o.alav; // as que fecham não prendem margem
  return m;
}
export const livre = (idc) => Math.max(0, saldo(idc) - emUso(idc));
// As comissões das ordens pagas numa corretora nos últimos dias
export function comissoesDe(idc, dias = 30) { const desde = agora() - dias * 864e5; return todas().reduce((s, p) => (p.corretora === idc && !(p.fechada <= desde) ? s + p.eventos.reduce((x, e) => (e.t > desde ? x + (e.comissao || 0) : x), 0) : s), 0); }

// ---------- Validar ----------
export function validarSaidas(lado, ref, { stop, alvo }, liq) {
  const s = sinal(lado);
  if (stop && s * (ref - stop) <= 0) return `Num ${lado}, o stop tem de ficar ${lado === 'long' ? 'abaixo' : 'acima'} do preço (${preco(ref)}).`;
  if (alvo && s * (alvo - ref) <= 0) return `Num ${lado}, o alvo tem de ficar ${lado === 'long' ? 'acima' : 'abaixo'} do preço (${preco(ref)}).`;
  if (stop && liq && s * (stop - liq) <= 0) return `O stop (${preco(stop)}) fica para lá da liquidação (${preco(liq)}): nunca chegaria a disparar. Baixa a alavancagem ou aproxima o stop.`;
  return '';
}

// posto: desde quando valem o stop e o alvo que lá estão (numa ordem, o preço). O upd anda também quando a app fecha uma parte sozinha; este só anda quando eles mudam. É por ele
// que se sabe que velas contam para eles e, ao juntar dois dispositivos, quais são os últimos (ver desdeQuando, em registos.js).
const porHora = (x, antes, t) => { x.posto = antes && quais(antes) === quais(x) ? desdeQuando(antes) : Math.max(t, (antes ? desdeQuando(antes) : 0) + 1); x.com = quais(x); return x; };
const mexer = (p, t = agora()) => { const antes = estado.sim.posicoes[p.id]; p.upd = carimbo(antes); porRegisto('posicoes', porHora(p, antes, t)); };
const mexerOrdem = (o, muda) => porRegisto('ordens', porHora({ ...o, ...muda, upd: carimbo(o) }, o, agora()));

function verificarContraria(moeda, corretora, lado) {
  const c = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado !== lado);
  if (c) throw new Error(`Já tens um ${c.lado} em ${moeda} na ${nomeCorretora(corretora)}. Fecha-o antes de abrir um ${lado}.`);
}

// ---------- Abrir ----------
// oid: a ordem limite de onde vem. Com a app aberta em dois dispositivos, os dois veem o preço chegar lá e executam-na. Por isso a
// posição recebe um nome tirado do da ordem (ao juntar as contas são a mesma, e não duas), e o reforço fica marcado com ela.
// partes: os stops e alvos que fecham só uma parte do que agora se abre, [{ que: 'stop' | 'alvo', preco, parte (de 0 a 1) }].
function entrar({ moeda, lado, corretora, valor, alav, stop, alvo, partes, preco: px, qtd, taxa, t = agora(), razao, oid }) {
  const comissao = px * qtd * taxa;
  const ja = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado === lado);
  const ev = { t, tipo: ja ? 'reforço' : 'abrir', qtd, preco: px, comissao, margem: ja ? valor / alav : (px * qtd) / alav, ...(oid ? { o: oid } : { k: novoId() }) };
  if (ja) {
    const p = structuredClone(ja), { entrada, alav: media } = comReforco(ja, { valor, alav }, px);
    p.qtd += qtd; p.margem += valor / alav; p.comissoes += comissao;
    p.entrada = entrada; p.alav = media;
    if (stop) p.stop = stop;
    if (alvo) p.alvo = alvo;
    p.eventos.push(ev);
    mexer(p, t); porPartes(p, partes, qtd, oid, t); gravar();
    return p;
  }
  const p = { id: oid ? `p${oid}` : novoId(), moeda, lado, corretora, alav, qtd, entrada: px, margem: (px * qtd) / alav, stop: stop || null, alvo: alvo || null,
    aberta: t, estado: 'aberta', comissoes: comissao, realizado: 0, funding: [], eventos: [ev], razao: razao || '', mm: mercadoEm(corretora, moeda)?.mm ?? null };
  mexer(p, t); porPartes(p, partes, qtd, oid, t); gravar();
  return p;
}
// t: quando começou a valer. Numa ordem que entrou com a app fechada é a hora a que ela entrou, e não a de agora: o preço pode já ter lá passado.
const novaSaida = (p, que, px, qtd, id = novoId(), t = agora()) => {
  const tipo = que === 'alvo' ? 'fecho' : 'stop';
  return porRegisto('ordens', porHora({ id, tipo, pid: p.id, moeda: p.moeda, lado: p.lado, corretora: p.corretora, preco: px, qtd, estado: tipo, criada: t, upd: agora() }, null, t));
};
function porPartes(p, partes, qtd, oid, t) { (partes || []).forEach((x, i) => novaSaida(p, x.que, x.preco, qtd * x.parte, oid ? `${oid}-${i}` : undefined, t)); }

// Os stops e alvos com que se abre: os que fecham tudo e os que fecham uma parte
function validarTudo(o, ref) {
  const ja = posicoes().find((p) => p.moeda === o.moeda && p.corretora === o.corretora && p.lado === o.lado && !jaSaiu(p, ref)), liq = precoLiquidacao(comReforco(ja, o, ref)), partes = o.partes || [];
  return validarSaidas(o.lado, ref, o, liq) || partes.map((x) => validarSaidas(o.lado, ref, { [x.que]: x.preco }, liq)).find(Boolean) || (!o.stop && stopTarde(ja, liq, ja && stops(ja.id))) || somaDemais(partes, 1);
}
// Dos stops parciais, e dos alvos parciais, não se pode fechar mais do que a posição. 'tudo' é o tamanho dela, na mesma unidade das partes.
export function somaDemais(partes, tudo) {
  for (const que of ['stop', 'alvo']) {
    const soma = partes.filter((x) => x.que === que).reduce((s, x) => s + (x.parte ?? x.qtd), 0);
    if (soma > tudo * (1 + 1e-6)) return `Os ${que}s parciais somam ${pct(soma / tudo, 0)} da posição. Baixa um deles.`;
  }
  return '';
}

// visto: o preço que estava no bilhete quando se carregou. Se o de agora já for outro (a app esteve parada, ou o mercado mexeu muito nesse
// instante), não se abre sem se confirmar.
export const DESVIO_MAX = 0.01;
const mudouOPreco = (visto, px) => visto > 0 && Math.abs(px / visto - 1) > DESVIO_MAX;
// Uma ordem limite muito para lá do preço (um zero a mais, uma vírgula no sítio errado) executava logo a mercado. É quase sempre engano.
export const paraLa = (lado, px, atual) => (atual > 0 && sinal(lado) * (px / atual - 1) > DESVIO_MAX ? `Um ${lado} a ${preco(px)} abria já: o preço está em ${preco(atual)}. ${lado === 'long' ? 'Baixa' : 'Sobe'} o preço da ordem, ou abre a mercado.` : '');
export function abrirMercado(o, livro) {
  verificarContraria(o.moeda, o.corretora, o.lado);
  const x = executar(o.lado === 'long' ? livro.vendas : livro.compras, o.valor);
  if (!x) throw new Error(`Na ${nomeCorretora(o.corretora)} não há ordens que cheguem para ${dolar(o.valor)}.`);
  if (mudouOPreco(o.visto, meio(livro))) throw new Error(`O preço já não é o que estavas a ver: passou de ${preco(o.visto)} para ${preco(meio(livro))}. Se ainda quiseres abrir, carrega outra vez.`);
  const taxa = taxasDe(o.corretora, o.moeda).taker;
  if (o.valor / o.alav + o.valor * taxa > livre(o.corretora) + 1e-6) throw new Error(`Só tens ${dolar(livre(o.corretora))} livres na ${nomeCorretora(o.corretora)}.`);
  const erro = validarTudo(o, x.preco);
  if (erro) throw new Error(erro);
  return entrar({ ...o, ...x, taxa });
}

// livro: o livro de ordens de agora, se houver. Se o preço já estiver onde se quer, a ordem executa logo, como numa corretora: ao preço que
// lá está, e não ao que se escreveu.
export function abrirLimite(o, livro = null) {
  verificarContraria(o.moeda, o.corretora, o.lado);
  if (!(o.preco > 0)) throw new Error('Falta o preço da ordem limite.');
  const engano = paraLa(o.lado, o.preco, livro ? meio(livro) : NaN);
  if (engano) throw new Error(engano);
  if (o.valor / o.alav > livre(o.corretora) + 1e-6) throw new Error(`Só tens ${dolar(livre(o.corretora))} livres na ${nomeCorretora(o.corretora)}.`);
  const erro = validarTudo(o, o.preco);
  if (erro) throw new Error(erro);
  const ja = livro && executar(o.lado === 'long' ? livro.vendas : livro.compras, o.valor);
  if (ja && sinal(o.lado) * (ja.preco - o.preco) <= 0) return entrar({ ...o, ...ja, taxa: taxasDe(o.corretora, o.moeda).taker });
  const x = { id: novoId(), moeda: o.moeda, lado: o.lado, corretora: o.corretora, preco: o.preco, valor: o.valor, alav: o.alav, stop: o.stop || null, alvo: o.alvo || null, ...(o.partes?.length ? { partes: o.partes } : {}),
    estado: 'pendente', criada: agora(), upd: agora(), razao: o.razao || '' };
  porRegisto('ordens', x); gravar();
  return x;
}
export function cancelar(oid) {
  const o = estado.sim.ordens[oid];
  if (!o || !pendente(o)) return;
  mexerOrdem(o, { estado: 'cancelada' }); gravar();
}

// ---------- Fechar ----------
function sair(p0, qtd, px, motivo, { t = agora(), taxa = taxasDe(p0.corretora, p0.moeda).taker, estimado, o, resto = 0 } = {}) {
  const p = structuredClone(p0);
  t = Math.max(t, ...p.eventos.filter((e) => e.pnl === undefined).map((e) => e.t)); // pelas velas a hora é a do princípio do minuto: não se sai de antes de lá ter entrado, senão, ao refazer, o reforço voltava a abrir
  qtd = Math.min(qtd, p.qtd);
  const tudo = p.qtd - qtd <= p.qtd * 1e-9;
  const pnl = sinal(p.lado) * (px - p.entrada) * qtd, comissao = px * qtd * taxa;
  p.realizado += pnl; p.comissoes += comissao + resto;
  p.eventos.push({ t, tipo: tudo ? 'fecho' : 'parcial', qtd, preco: px, comissao, pnl, motivo, ...(estimado ? { estimado } : {}), ...(o ? { o } : { k: novoId() }), ...(resto ? { resto } : {}) }); // k: o nome deste acontecimento, para se reconhecer ao juntar dispositivos
  // Pelas velas sabe-se tarde que se saiu: o funding já contado de depois dessa hora era de moedas que já não havia
  if (p.funding) p.funding = p.funding.filter((x) => !tudo || x[0] < t).map((x) => (x[0] < t ? x : [x[0], x[1] * (1 - qtd / p.qtd), x[2]]));
  p.margem *= tudo ? 1 : 1 - qtd / p.qtd;
  p.qtd = tudo ? 0 : p.qtd - qtd;
  if (tudo) {
    const saidas = p.eventos.filter((e) => e.pnl !== undefined);
    p.saida = saidas.reduce((s, e) => s + e.preco * e.qtd, 0) / saidas.reduce((s, e) => s + e.qtd, 0);
    Object.assign(p, { estado: 'fechada', fechada: t, motivo });
    // Já não há nada para fechar: os alvos e os stops parciais que esta posição tinha à espera deixam de valer
    for (const x of Object.values(estado.sim.ordens)) if (deSaida(x) && x.pid === p.id && x.estado === x.tipo) mexerOrdem(x, { estado: 'cancelada' });
  }
  mexer(p);
  if (!tudo) for (const tipo of ['fecho', 'stop']) {
    // Depois de fechar uma parte, os alvos (ou os stops) parciais podem somar mais do que sobra. Encolhem todos na mesma proporção:
    // dois alvos de 50 % continuam a ser 50 % cada um.
    const os = saidasDe(tipo, p.id), soma = os.reduce((s, x) => s + x.qtd, 0);
    if (soma > p.qtd * (1 + 1e-9)) for (const x of os) mexerOrdem(x, { qtd: (x.qtd * p.qtd) / soma });
  }
  gravar();
  return p;
}
export function fechar(pid, fracao, livro, estimado) {
  const p = estado.sim.posicoes[pid];
  if (!p || !aberta(p)) throw new Error('Essa posição já não está aberta.');
  const qtd = p.qtd * fracao;
  const x = executarQtd(p.lado === 'long' ? livro.compras : livro.vendas, qtd);
  if (!x) throw new Error(`Na ${nomeCorretora(p.corretora)} não há ordens que cheguem para fechar isto agora.`);
  // Num salto do preço pode-se carregar em Fechar antes de chegar o preço que a liquida. Com margem isolada nunca se perde mais do que ela.
  const liq = precoLiquidacao(p);
  if (liq > 0 && sinal(p.lado) * (x.preco - liq) <= 0) return liquidar(p, liq, { estimado });
  return sair(p, qtd, x.preco, 'fechada por ti', { estimado });
}

// Ordem a limite para fechar 'qtd' moedas de uma posição quando o preço chegar a 'preco'. Só vale do lado para onde o preço ainda não
// foi (num long, acima do atual): do outro lado fechava logo, e para isso há o fecho a mercado.
// Uma ordem de fecho só pode ficar do lado a que o preço ainda não chegou: acima do atual num long, abaixo num short
export function validarFecho(lado, marca, px) {
  const longo = lado === 'long';
  return sinal(lado) * (px - marca) <= 0 ? `Para fechar um ${lado} a limite, o preço tem de ficar ${longo ? 'acima' : 'abaixo'} do atual (${preco(marca)}). ${longo ? 'Abaixo' : 'Acima'} disso a ordem fechava logo: usa “A mercado”.` : '';
}
export function fecharLimite(pid, { preco: px, qtd }, marca) {
  const p = estado.sim.posicoes[pid];
  if (!p || !aberta(p)) throw new Error('Essa posição já não está aberta.');
  if (!(px > 0)) throw new Error('Falta o preço da ordem.');
  if (!(qtd > 0)) throw new Error('Falta dizer quanto queres fechar.');
  if (!(marca > 0)) throw new Error('Ainda não há preço desta moeda. Tenta outra vez daqui a pouco.');
  const erro = validarFecho(p.lado, marca, px);
  if (erro) throw new Error(erro);
  const postas = fechos(pid).reduce((s, o) => s + o.qtd, 0), sobra = p.qtd - postas;
  if (qtd > sobra + p.qtd * 1e-9) throw new Error(sobra > p.qtd * 1e-9 ? `Já tens ordens para fechar ${pct(postas / p.qtd, 0)} desta posição: só dá para pôr mais ${pct(sobra / p.qtd, 0)}.` : 'Já tens ordens para fechar esta posição toda. Cancela uma delas primeiro.');
  const x = novaSaida(p, 'alvo', px, Math.min(qtd, sobra)); gravar();
  return x;
}
const validarParte = (p, que, px, marca) => (que === 'alvo' ? validarSaidas(p.lado, marca, { alvo: px }) : validarSaidas(p.lado, marca, { stop: px }, precoLiquidacao(p)));
// Muda o preço de um alvo ou de um stop parcial que está à espera (no gráfico, arrasta-se a etiqueta dele)
export function mudarSaida(oid, px, marca) {
  const o = estado.sim.ordens[oid];
  if (!o || !deSaida(o) || !pendente(o)) throw new Error('Essa ordem já não está à espera.');
  if (!(px > 0)) throw new Error('Falta o preço da ordem.');
  if (!(marca > 0)) throw new Error('Ainda não há preço desta moeda. Tenta outra vez daqui a pouco.');
  const erro = validarParte(estado.sim.posicoes[o.pid], deFecho(o) ? 'alvo' : 'stop', px, marca);
  if (erro) throw new Error(erro);
  const novo = mexerOrdem(o, { preco: px }); gravar();
  return novo;
}

// Põe de uma vez todas as saídas de uma posição: o stop e o alvo que fecham tudo o que houver, e as que fecham uma parte.
// partes é a lista completa do que deve ficar, [{ id, que: 'stop' | 'alvo', preco, qtd }]: as que já existem trazem o id, e as que não
// vierem cancelam-se. Se alguma não servir, não se muda nenhuma.
export function porSaidas(pid, { stop = null, alvo = null, partes = [] }, marca) {
  const p = estado.sim.posicoes[pid];
  if (!p || !aberta(p)) throw new Error('Essa posição já não está aberta.');
  const ref = marca > 0 ? marca : p.entrada;
  partes = partes.filter((x) => estado.sim.ordens[x.id]?.estado !== 'feita'); // uma que executou com a janela aberta já cumpriu: não volta
  const erro = validarSaidas(p.lado, ref, { stop, alvo }, precoLiquidacao(p)) || partes.map((x) => validarParte(p, x.que, x.preco, ref)).find(Boolean) || somaDemais(partes, p.qtd);
  if (erro) throw new Error(erro);
  const ficam = new Set(partes.map((x) => x.id));
  for (const o of [...fechos(pid), ...stops(pid)]) if (!ficam.has(o.id)) mexerOrdem(o, { estado: 'cancelada' });
  for (const x of partes) {
    const o = x.id && estado.sim.ordens[x.id];
    if (!o || !pendente(o)) novaSaida(p, x.que, x.preco, x.qtd);
    else if (o.preco !== x.preco || Math.abs(o.qtd - x.qtd) > o.qtd * 1e-9) mexerOrdem(o, { preco: x.preco, qtd: x.qtd });
  }
  if (p.stop !== stop || p.alvo !== alvo) mexer({ ...p, stop, alvo });
  gravar();
  return estado.sim.posicoes[pid];
}

// Um alvo parcial executa ao preço dele e paga a comissão de ordem limite; um stop parcial sai a mercado, ao preço 'px'
function executarSaida(o, t, { px = o.preco, ...extra } = {}) {
  const p = estado.sim.posicoes[o.pid], ja = p?.eventos?.some((e) => e.o === o.id), limite = deFecho(o);
  mexerOrdem(o, { estado: p && aberta(p) ? 'feita' : 'cancelada' });
  if (!p || !aberta(p) || ja) { gravar(); return null; } // 'ja': outro dispositivo já a tinha executado
  return sair(p, Math.min(o.qtd, p.qtd), px, limite ? 'alvo parcial' : 'stop parcial', { t, taxa: taxasDe(p.corretora, p.moeda)[limite ? 'maker' : 'taker'], o: o.id, ...extra });
}

export function ajustar(pid, { stop, alvo }, marca) {
  const p = estado.sim.posicoes[pid];
  if (!p || !aberta(p)) throw new Error('Essa posição já não está aberta.');
  const novo = { ...p, stop: stop === undefined ? p.stop : stop, alvo: alvo === undefined ? p.alvo : alvo };
  const erro = validarSaidas(p.lado, marca ?? p.entrada, novo, precoLiquidacao(p));
  if (erro) throw new Error(erro);
  mexer(novo); gravar();
  return novo;
}

// ---------- Vigiar ----------
// Um zero, um texto vazio ou um número impossível não são um preço: sem esta porta, um zero fechava um long com tudo perdido
export const precoBom = (px) => typeof px === 'number' && Number.isFinite(px) && px > 0;
// Este preço mark faz disparar alguma coisa? Serve para confirmar antes com os outros dispositivos se está tudo na mesma.
export function aDisparar(corretora, moeda, marca) {
  if (!precoBom(marca)) return false;
  const aqui = (x) => x.corretora === corretora && x.moeda === moeda;
  return posicoes().some((p) => {
    if (!aqui(p)) return false;
    const passou = (x, s) => x > 0 && s * sinal(p.lado) * (marca - x) >= 0; // s: 1 do lado do ganho, -1 do lado da perda
    return passou(precoLiquidacao(p), -1) || passou(p.stop, -1) || passou(p.alvo, 1) || fechos(p.id).some((o) => passou(o.preco, 1)) || stops(p.id).some((o) => passou(o.preco, -1));
  }) || ordens().some((o) => aqui(o) && !deSaida(o) && sinal(o.lado) * (marca - o.preco) <= 0);
}

// Chamado sempre que chega o preço mark de uma moeda. Devolve o que aconteceu, para a app avisar.
// livro: o livro de ordens da corretora nesse instante, se houver. Um stop sai a mercado, e é por ele que se sabe a que preço.
// incerto: não se sabe o que se passou antes (faltam as velas). Fica marcado como estimado.
export function avaliar(corretora, moeda, marca, t = agora(), livro = null, incerto = false) {
  const feito = [];
  if (!precoBom(marca)) return feito;
  // Fora destes limites, o livro não é deste preço (é mais antigo, ou de outra coisa): conta o mark
  const aMercado = (p, qtd) => { const x = livro && executarQtd(p.lado === 'long' ? livro.compras : livro.vendas, qtd)?.preco; return x > 0 && Math.abs(x / marca - 1) < 0.03 ? x : marca; };
  // O stop fica sempre antes da liquidação. Se o preço deu um salto por cima dos dois, a corretora tinha saído no stop: não se perde a
  // margem toda, mas conta-se o pior preço a que ele podia ter executado.
  const saida = (p, px, qtd) => { const liq = precoLiquidacao(p), x = aMercado(p, qtd); return liq > 0 && [marca, x].some((y) => sinal(p.lado) * (y - liq) <= 0) ? liq : x; }; // o livro também pode vir já para lá dela
  const como = { serve: (x) => x.corretora === corretora && x.moeda === moeda, saida, t, feito, entrou: new Set(), deUmaVez: true, extra: incerto ? { estimado: true } : {} };
  for (const lado of ['long', 'short']) { contra(lado, marca, como); aFavor(lado, marca, como); }
  return feito;
}

// O que o preço encontra quando anda contra um dos lados, do mais perto para o mais longe: as ordens de entrada desse lado, os stops parciais, o
// stop e a liquidação. A ordem conta: um reforço que fica antes do stop entra na posição e sai com ela; um que fica depois abre outra, que até pode
// sair logo no stop dela. Por isso faz-se uma coisa de cada vez, e volta-se a ver o que há.
//   ate               até onde o preço foi
//   serve(x)          se esta posição ou esta ordem entra na conta
//   saida(p, px, qtd) a que preço sai um stop posto em px
//   feito, entrou     o que aconteceu, e as posições em que se entrou agora
//   extra             o que se junta a cada acontecimento
//   deUmaVez          em direto, tudo sai ao preço desse instante: os stops parciais logo antes do stop fecham-se com ele, numa vez só
function contra(lado, ate, { serve, saida, t, feito, entrou, extra = {}, deUmaVez = false }) {
  const s = sinal(lado), chegou = (px) => px > 0 && s * (ate - px) <= 0;
  for (;;) {
    const passos = [];
    for (const o of ordens()) if (o.lado === lado && !deSaida(o) && serve(o) && chegou(o.preco)) passos.push({ px: o.preco, faz() { const q = executarLimite(o, t); if (q) { entrou.add(q.id); feito.push({ p: q, que: 'limite' }); } } });
    // Quase sempre há só uma. Podem ser duas, se dois dispositivos abriram a mesma moeda ao mesmo tempo.
    for (const p of posicoes()) {
      if (p.lado !== lado || !serve(p)) continue;
      for (const o of stops(p.id)) if (serve(o) && chegou(o.preco) && !(p.stop && s * (o.preco - p.stop) <= 0)) passos.push({ px: o.preco, de: p.id, parte: true, faz() { const q = executarSaida(o, t, { px: saida(p, o.preco, Math.min(o.qtd, p.qtd)), ...extra }); if (q) feito.push({ p: q, que: 'stopParte' }); } });
      if (chegou(p.stop)) passos.push({ px: p.stop, de: p.id, tudo: true, faz() { feito.push({ p: sair(p, p.qtd, saida(p, p.stop, p.qtd), 'stop', { t, ...extra }), que: 'stop' }); } });
      const liq = precoLiquidacao(p); // um reforço pode trazê-la para antes do stop
      if (chegou(liq)) passos.push({ px: liq, de: p.id, faz() { feito.push({ p: liquidar(p, liq, { t, ...extra }), que: 'liquidada' }); } });
    }
    if (!passos.length) return;
    passos.sort((a, b) => s * (b.px - a.px));
    // O que vem a seguir para a mesma posição: as saídas de outra não contam, mas uma ordem de entrada sim, porque pode reforçá-la
    const [x] = passos, y = deUmaVez && x.parte && passos.find((z) => !z.de || (z.de === x.de && !z.parte));
    (y?.tudo ? y : x).faz();
  }
}
// Do lado do lucro, o preço passa pelos alvos parciais pela ordem em que os encontra, e pelo alvo quando lá chega. Um alvo parcial para lá do alvo
// já não executa: o alvo fecha tudo antes. Numa posição em que se entrou agora, não se sabe se o topo foi antes ou depois: um ganho que pode não ter
// existido não conta.
function aFavor(lado, ate, { serve, t, feito, entrou, extra = {} }) {
  const s = sinal(lado);
  for (const p of posicoes()) {
    if (p.lado !== lado || !serve(p) || entrou.has(p.id)) continue;
    for (const o of fechos(p.id).sort((a, b) => s * (a.preco - b.preco))) {
      if (!serve(o) || s * (ate - o.preco) < 0 || (p.alvo && s * (o.preco - p.alvo) > 0)) continue;
      const q = executarSaida(o, t, extra);
      if (q) feito.push({ p: q, que: 'fecho' });
    }
    const q = estado.sim.posicoes[p.id];
    if (aberta(q) && q.alvo && s * (ate - q.alvo) >= 0) feito.push({ p: sair(q, q.qtd, q.alvo, 'alvo', { t, ...extra }), que: 'alvo' });
  }
}
function executarLimite(o, t) {
  mexerOrdem(o, { estado: 'feita' });
  // Já executada por outro dispositivo: a posição veio de lá, só faltava a ordem deixar de estar à espera
  if (Object.values(estado.sim.posicoes).some((p) => p.id === `p${o.id}` || p.eventos?.some((e) => e.o === o.id))) { gravar(); return null; }
  return entrar({ ...o, oid: o.id, qtd: o.valor / o.preco, taxa: taxasDe(o.corretora, o.moeda).maker, t });
}
// Numa liquidação perde-se a margem toda: o que ainda sobrava dela fica com a corretora
function liquidar(p, liq, extra) {
  return sair(p, p.qtd, liq, 'liquidada', { ...extra, taxa: 0, resto: Math.max(0, p.margem + ganhoBruto(p, liq)) });
}

// Enquanto a app esteve fechada, os stops e alvos simulados não estavam a ser vigiados. Ao voltar, percorrem-se as
// velas desse tempo. Se a mesma vela tocar no stop e no alvo, conta o stop, que é o pior caso.
// Cada posição e cada ordem só se compara com as velas depois da última vez que mudou: um stop posto há uma hora noutro dispositivo
// não pode disparar com o preço de ontem.
// corretora: só as posições e as ordens dessa corretora (as velas são as dela); sem isso, as de todas.
// viu: até quando se esteve a ver o preço. O que se reforçou até aí (ou logo a seguir, antes do preço seguinte) já lá estava quando se deixou de olhar: o resto desse minuto é da posição toda.
export function recuperar(moeda, velas, corretora = null, viu = 0) {
  const daqui = (x) => x.moeda === moeda && (!corretora || x.corretora === corretora), feito = [], reforco = (x) => Math.max(0, ...(x.eventos || []).filter((e) => e.tipo === 'reforço' && e.t > viu + 5000).map((e) => e.t));
  // Até ao último reforço a posição era outra, com menos moedas e outra liquidação: vê-se primeiro o que as velas lhe faziam, e junta-se ao resto como num buraco por refazer
  for (const p of posicoes()) {
    const ate = daqui(p) ? reforco(p) : 0;
    if (!(ate > desdeQuando(p) && ate > velas[0]?.t * 1000)) continue;
    const antes = refazer(p, porOrdem(p.eventos.filter((e) => e.t < ate)));
    if (aberta(antes)) feito.push(...refazerBuraco({ desde: viu, ate, posicoes: [{ ...antes, upd: p.upd - 1, ...(p.funding ? { funding: p.funding.filter((x) => x[0] < ate) } : {}) }], ordens: ordens().filter((o) => daqui(o) && o.criada < ate) }, moeda, velas, p.corretora));
  }
  const desde = new Map([...posicoes(), ...ordens()].map((x) => [x.id, Math.max(desdeQuando(x), reforco(x))])), cedo = (x, t) => t < Math.max(x.aberta || x.criada || 0, desde.get(x.id) || 0);
  for (const v of velas) {
    if (![v.o, v.h, v.l].every(precoBom)) continue;
    const t = v.t * 1000, entrou = new Set(), serve = (x) => daqui(x) && !cedo(x, t);
    // A vela pode já abrir para lá do stop, mas nunca se perde mais do que a margem
    const saida = (p, px) => { const s = sinal(p.lado), liq = precoLiquidacao(p), q = s * (v.o - px) < 0 ? v.o : px; return liq > 0 && s * (q - liq) < 0 ? liq : q; };
    const como = { serve, saida, t, feito, entrou, extra: { estimado: true } };
    for (const [lado, mau, bom] of [['long', v.l, v.h], ['short', v.h, v.l]]) { contra(lado, mau, como); aFavor(lado, bom, como); }
  }
  return feito;
}
// Com um buraco por ver e sem velas, a vigia usa o preço de agora. Quando elas vierem, volta-se ao que havia antes disso (o retrato), vê-se o que elas mostram até esse
// instante (ate), e junta-se ao que entretanto se fez, como se fossem dois dispositivos: vale o que aconteceu primeiro.
export const retrato = (corretora, moeda) => { const daqui = (x) => x.corretora === corretora && x.moeda === moeda; return { posicoes: posicoes().filter(daqui), ordens: ordens().filter(daqui) }; };
export const daParaRefazer = (r) => ['posicoes', 'ordens'].every((g) => r[g].every((x) => estado.sim[g][x.id] && !estado.sim[g][x.id].anulada)); // a simulação pode ter recomeçado
export function refazerBuraco(r, moeda, velas, corretora) {
  const comoEsta = structuredClone(estado), vistos = { ...local.vistos }, depois = retrato(corretora, moeda);
  for (const g of ['posicoes', 'ordens']) { estado.sim[g] = { ...estado.sim[g] }; for (const x of depois[g]) delete estado.sim[g][x.id]; for (const x of r[g]) porRegisto(g, x); }
  // À mão (aMao) muda-se a meio de uma vela, e o que ela mostra pode ter sido depois: só contam as que já tinham acabado
  const ate = r.aMao ? velas.findLast((v) => v.t * 1000 <= r.ate)?.t * 1000 : r.ate;
  const feito = recuperar(moeda, velas.filter((v) => v.t * 1000 < ate), corretora, r.desde);
  receber(comoEsta); local.vistos = vistos; // o que lá está agora não é novo: uma posição que se esteve sempre a ver não se vê outra vez pelas velas
  return feito;
}
