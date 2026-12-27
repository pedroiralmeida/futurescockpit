// Conta simulada: abre, gere e fecha posições com preços reais, mas sem dinheiro. As ordens a mercado executam-se
// contra o livro de ordens verdadeiro da corretora escolhida e pagam a comissão dela.
//
// O que a simulação não conta: o funding (a taxa que longs e shorts pagam uns aos outros de tempos a tempos).
import { estado, gravar, carimbo } from './loja.js';
import { CORRETORAS, mercadoEm, nomeCorretora } from './corretoras.js';
import { executar, executarQtd } from './rota.js';
import { id as novoId, dolar, preco, pct } from './util.js';

const sinal = (lado) => (lado === 'long' ? 1 : -1);
const aberta = (p) => p.estado === 'aberta';

// ---------- Contas ----------
// Preço a que a corretora liquida a posição, com margem isolada: quando o que resta da margem chega à margem de
// manutenção. É uma aproximação: as corretoras têm escalões e podem juntar outras posições.
export function precoLiquidacao({ lado, entrada, alav, corretora, moeda }) {
  const mm = mercadoEm(corretora, moeda)?.mm ?? 0.05;
  const p = lado === 'long' ? (entrada * (1 - 1 / alav)) / (1 - mm) : (entrada * (1 + 1 / alav)) / (1 + mm);
  return p > 0 ? p : 0;
}
// Preço em que a posição sai a zero depois de pagas as duas comissões
export function precoSemPerda(p) {
  const t = CORRETORAS[p.corretora].taxas.taker, s = sinal(p.lado);
  return p.entrada * (1 + s * 2 * t);
}
export const ganhoBruto = (p, px) => sinal(p.lado) * (px - p.entrada) * p.qtd;

// Resultado da parte ainda aberta, já descontando a comissão de abrir e a de fechar
export function resultado(p, px) {
  const t = CORRETORAS[p.corretora].taxas.taker;
  const bruto = ganhoBruto(p, px), fecho = px * p.qtd * t;
  return { bruto, liquido: bruto + p.realizado - p.comissoes - fecho };
}

export const posicoes = () => Object.values(estado.sim.posicoes).filter(aberta).sort((a, b) => b.aberta - a.aberta);
// Ordens à espera, de dois géneros: as de entrada (abrem ou reforçam uma posição) e as de fecho (tipo 'fecho': fecham parte de uma
// posição que já existe, a um preço melhor do que o atual).
// Uma ordem de fecho à espera tem o estado 'fecho', e não 'pendente'. É de propósito: as versões da app anteriores à 1.6 tratam tudo
// o que está 'pendente' como ordem de entrada, e num dispositivo ainda por atualizar (os dados copiam-se entre eles) abriam uma
// posição com ela. Assim nem a veem. Só conta enquanto a posição dela estiver aberta.
const deFecho = (o) => o.tipo === 'fecho', ESPERA_FECHO = 'fecho';
const pendente = (o) => (deFecho(o) ? o.estado === ESPERA_FECHO && estado.sim.posicoes[o.pid]?.estado === 'aberta' : o.estado === 'pendente');
export const ordens = () => Object.values(estado.sim.ordens).filter(pendente).sort((a, b) => b.criada - a.criada);
export const fechos = (pid) => ordens().filter((o) => deFecho(o) && (!pid || o.pid === pid));
export const historico = () => Object.values(estado.sim.posicoes).filter((p) => p.estado === 'fechada').sort((a, b) => b.fechada - a.fechada);

export function saldo(idc) {
  let s = Number(estado.sim.saldos[idc] || 0);
  for (const p of Object.values(estado.sim.posicoes)) if (p.corretora === idc && !p.anulada) s += p.realizado - p.comissoes;
  return s;
}
export function emUso(idc) {
  let m = 0;
  for (const p of posicoes()) if (p.corretora === idc) m += p.margem;
  for (const o of ordens()) if (o.corretora === idc && !deFecho(o)) m += o.valor / o.alav; // uma ordem de fecho não prende margem
  return m;
}
export const livre = (idc) => Math.max(0, saldo(idc) - emUso(idc));

// ---------- Validar ----------
export function validarSaidas(lado, ref, { stop, alvo }, liq) {
  const s = sinal(lado);
  if (stop && s * (ref - stop) <= 0) return `Num ${lado}, o stop tem de ficar ${lado === 'long' ? 'abaixo' : 'acima'} do preço (${preco(ref)}).`;
  if (alvo && s * (alvo - ref) <= 0) return `Num ${lado}, o alvo tem de ficar ${lado === 'long' ? 'acima' : 'abaixo'} do preço (${preco(ref)}).`;
  if (stop && liq && s * (stop - liq) <= 0) return `O stop (${preco(stop)}) fica para lá da liquidação (${preco(liq)}): nunca chegaria a disparar. Baixa a alavancagem ou aproxima o stop.`;
  return '';
}

const mexer = (p) => { p.upd = carimbo(estado.sim.posicoes[p.id]); estado.sim.posicoes[p.id] = p; };
const mexerOrdem = (o, muda) => (estado.sim.ordens[o.id] = { ...o, ...muda, upd: carimbo(o) });

function verificarContraria(moeda, corretora, lado) {
  const c = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado !== lado);
  if (c) throw new Error(`Já tens um ${c.lado} em ${moeda} na ${nomeCorretora(corretora)}. Fecha-o antes de abrir um ${lado}.`);
}

// ---------- Abrir ----------
// oid: a ordem limite de onde vem. Com a app aberta em dois dispositivos, os dois veem o preço chegar lá e executam-na. Por isso a
// posição recebe um nome tirado do da ordem (ao juntar as contas são a mesma, e não duas), e o reforço fica marcado com ela.
function entrar({ moeda, lado, corretora, valor, alav, stop, alvo, preco: px, qtd, taxa, t = Date.now(), razao, oid }) {
  const comissao = px * qtd * taxa;
  const ja = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado === lado);
  const ev = { t, tipo: ja ? 'reforço' : 'abrir', qtd, preco: px, comissao, ...(oid ? { o: oid } : {}) };
  if (ja) {
    const p = structuredClone(ja);
    p.entrada = (p.entrada * p.qtd + px * qtd) / (p.qtd + qtd);
    p.qtd += qtd; p.margem += valor / alav; p.comissoes += comissao;
    p.alav = (p.entrada * p.qtd) / p.margem;
    if (stop) p.stop = stop;
    if (alvo) p.alvo = alvo;
    p.eventos.push(ev);
    mexer(p); gravar();
    return p;
  }
  const p = { id: oid ? `p${oid}` : novoId(), moeda, lado, corretora, alav, qtd, entrada: px, margem: (px * qtd) / alav, stop: stop || null, alvo: alvo || null,
    aberta: t, estado: 'aberta', comissoes: comissao, realizado: 0, eventos: [ev], razao: razao || '' };
  mexer(p); gravar();
  return p;
}

export function abrirMercado(o, livro) {
  verificarContraria(o.moeda, o.corretora, o.lado);
  const x = executar(o.lado === 'long' ? livro.vendas : livro.compras, o.valor);
  if (!x) throw new Error(`Na ${nomeCorretora(o.corretora)} não há ordens que cheguem para ${dolar(o.valor)}.`);
  const taxa = CORRETORAS[o.corretora].taxas.taker;
  if (o.valor / o.alav + o.valor * taxa > livre(o.corretora) + 1e-6) throw new Error(`Só tens ${dolar(livre(o.corretora))} livres na ${nomeCorretora(o.corretora)}.`);
  const erro = validarSaidas(o.lado, x.preco, o, precoLiquidacao({ ...o, entrada: x.preco }));
  if (erro) throw new Error(erro);
  return entrar({ ...o, ...x, taxa });
}

export function abrirLimite(o) {
  verificarContraria(o.moeda, o.corretora, o.lado);
  if (!(o.preco > 0)) throw new Error('Falta o preço da ordem limite.');
  if (o.valor / o.alav > livre(o.corretora) + 1e-6) throw new Error(`Só tens ${dolar(livre(o.corretora))} livres na ${nomeCorretora(o.corretora)}.`);
  const erro = validarSaidas(o.lado, o.preco, o, precoLiquidacao({ ...o, entrada: o.preco }));
  if (erro) throw new Error(erro);
  const x = { id: novoId(), moeda: o.moeda, lado: o.lado, corretora: o.corretora, preco: o.preco, valor: o.valor, alav: o.alav, stop: o.stop || null, alvo: o.alvo || null,
    estado: 'pendente', criada: Date.now(), upd: Date.now(), razao: o.razao || '' };
  estado.sim.ordens[x.id] = x; gravar();
  return x;
}
export function cancelar(oid) {
  const o = estado.sim.ordens[oid];
  if (!o || !pendente(o)) return;
  mexerOrdem(o, { estado: 'cancelada' }); gravar();
}

// ---------- Fechar ----------
function sair(p0, qtd, px, motivo, { t = Date.now(), taxa = CORRETORAS[p0.corretora].taxas.taker, estimado } = {}) {
  const p = structuredClone(p0);
  qtd = Math.min(qtd, p.qtd);
  const tudo = p.qtd - qtd <= p.qtd * 1e-9;
  const pnl = sinal(p.lado) * (px - p.entrada) * qtd, comissao = px * qtd * taxa;
  p.realizado += pnl; p.comissoes += comissao;
  p.eventos.push({ t, tipo: tudo ? 'fecho' : 'parcial', qtd, preco: px, comissao, pnl, motivo, ...(estimado ? { estimado } : {}) });
  p.margem *= tudo ? 1 : 1 - qtd / p.qtd;
  p.qtd = tudo ? 0 : p.qtd - qtd;
  if (tudo) {
    const saidas = p.eventos.filter((e) => e.pnl !== undefined);
    p.saida = saidas.reduce((s, e) => s + e.preco * e.qtd, 0) / saidas.reduce((s, e) => s + e.qtd, 0);
    Object.assign(p, { estado: 'fechada', fechada: t, motivo });
    // Já não há nada para fechar: as ordens de fecho que esta posição tinha à espera deixam de valer
    for (const o of Object.values(estado.sim.ordens)) if (deFecho(o) && o.pid === p.id && o.estado === ESPERA_FECHO) mexerOrdem(o, { estado: 'cancelada' });
  }
  mexer(p); gravar();
  return p;
}
export function fechar(pid, fracao, livro) {
  const p = estado.sim.posicoes[pid];
  if (!p || !aberta(p)) throw new Error('Essa posição já não está aberta.');
  const qtd = p.qtd * fracao;
  const x = executarQtd(p.lado === 'long' ? livro.compras : livro.vendas, qtd);
  if (!x) throw new Error(`Na ${nomeCorretora(p.corretora)} não há ordens que cheguem para fechar isto agora.`);
  return sair(p, qtd, x.preco, 'fechada por ti');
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
  const x = { id: novoId(), tipo: 'fecho', pid, moeda: p.moeda, lado: p.lado, corretora: p.corretora, preco: px, qtd: Math.min(qtd, sobra), estado: ESPERA_FECHO, criada: Date.now(), upd: Date.now() };
  estado.sim.ordens[x.id] = x; gravar();
  return x;
}
// Muda o preço de uma ordem de fecho que está à espera (no gráfico, arrasta-se a etiqueta dela)
export function mudarFecho(oid, px, marca) {
  const o = estado.sim.ordens[oid];
  if (!o || !deFecho(o) || !pendente(o)) throw new Error('Essa ordem já não está à espera.');
  if (!(px > 0)) throw new Error('Falta o preço da ordem.');
  if (!(marca > 0)) throw new Error('Ainda não há preço desta moeda. Tenta outra vez daqui a pouco.');
  const erro = validarFecho(o.lado, marca, px);
  if (erro) throw new Error(erro);
  const novo = mexerOrdem(o, { preco: px }); gravar();
  return novo;
}

function executarFecho(o, t, extra = {}) {
  const p = estado.sim.posicoes[o.pid];
  mexerOrdem(o, { estado: p && aberta(p) ? 'feita' : 'cancelada' });
  if (!p || !aberta(p)) { gravar(); return null; }
  return sair(p, Math.min(o.qtd, p.qtd), o.preco, 'ordem limite', { t, taxa: CORRETORAS[p.corretora].taxas.maker, ...extra });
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
// Este preço mark faz disparar alguma coisa? Serve para confirmar antes com os outros dispositivos se está tudo na mesma.
export function aDisparar(corretora, moeda, marca) {
  const aqui = (x) => x.corretora === corretora && x.moeda === moeda;
  return posicoes().some((p) => {
    if (!aqui(p)) return false;
    const passou = (x, s) => x > 0 && s * sinal(p.lado) * (marca - x) >= 0; // s: 1 do lado do ganho, -1 do lado da perda
    return passou(precoLiquidacao(p), -1) || passou(p.stop, -1) || passou(p.alvo, 1) || fechos(p.id).some((o) => passou(o.preco, 1));
  }) || ordens().some((o) => aqui(o) && !deFecho(o) && sinal(o.lado) * (marca - o.preco) <= 0);
}

// Chamado sempre que chega o preço mark de uma moeda. Devolve o que aconteceu, para a app avisar.
export function avaliar(corretora, moeda, marca, t = Date.now()) {
  const feito = [];
  for (const p of posicoes()) {
    if (p.corretora !== corretora || p.moeda !== moeda) continue;
    const s = sinal(p.lado), liq = precoLiquidacao(p);
    if (liq > 0 && s * (marca - liq) <= 0) feito.push({ p: liquidar(p, liq, { t }), que: 'liquidada' });
    else if (p.stop && s * (marca - p.stop) <= 0) feito.push({ p: sair(p, p.qtd, marca, 'stop', { t }), que: 'stop' });
    else {
      // Do lado do lucro o preço passa pelas ordens de fecho pela ordem em que as encontra, e pelo alvo quando lá chega.
      // Uma ordem de fecho para lá do alvo já não executa: o alvo fecha tudo antes.
      for (const o of fechos(p.id).sort((a, b) => s * (a.preco - b.preco))) {
        if (s * (marca - o.preco) < 0 || (p.alvo && s * (o.preco - p.alvo) > 0)) break;
        const q = executarFecho(o, t);
        if (q) feito.push({ p: q, que: 'fecho' });
      }
      const q = estado.sim.posicoes[p.id];
      if (aberta(q) && q.alvo && s * (marca - q.alvo) >= 0) feito.push({ p: sair(q, q.qtd, q.alvo, 'alvo', { t }), que: 'alvo' });
    }
  }
  for (const o of ordens()) {
    if (o.corretora !== corretora || o.moeda !== moeda || deFecho(o)) continue;
    if (sinal(o.lado) * (marca - o.preco) <= 0) { const p = executarLimite(o, t); if (p) feito.push({ p, que: 'limite' }); }
  }
  return feito;
}
function executarLimite(o, t) {
  mexerOrdem(o, { estado: 'feita' });
  // Já executada por outro dispositivo: a posição veio de lá, só faltava a ordem deixar de estar à espera
  if (Object.values(estado.sim.posicoes).some((p) => p.id === `p${o.id}` || p.eventos?.some((e) => e.o === o.id))) { gravar(); return null; }
  return entrar({ ...o, oid: o.id, qtd: o.valor / o.preco, taxa: CORRETORAS[o.corretora].taxas.maker, t });
}
// Numa liquidação perde-se a margem toda: o que ainda sobrava dela fica com a corretora
function liquidar(p, liq, extra) {
  const resto = p.margem + ganhoBruto(p, liq);
  const q = sair(p, p.qtd, liq, 'liquidada', { ...extra, taxa: 0 });
  if (resto > 0) { q.comissoes += resto; mexer(q); gravar(); }
  return q;
}

// Enquanto a app esteve fechada, os stops e alvos simulados não estavam a ser vigiados. Ao voltar, percorrem-se as
// velas desse tempo. Se a mesma vela tocar no stop e no alvo, conta o stop, que é o pior caso.
// Cada posição e cada ordem só se compara com as velas depois da última vez que mudou: um stop posto há uma hora noutro dispositivo
// não pode disparar com o preço de ontem.
export function recuperar(moeda, velas) {
  const feito = [], desde = new Map([...posicoes(), ...ordens()].map((x) => [x.id, x.upd || 0])), cedo = (x, t) => t < Math.max(x.aberta || x.criada || 0, desde.get(x.id) || 0);
  for (const v of velas) {
    const t = v.t * 1000;
    for (const o of ordens()) {
      if (o.moeda !== moeda || cedo(o, t) || deFecho(o)) continue;
      if (o.lado === 'long' ? v.l <= o.preco : v.h >= o.preco) { const p = executarLimite(o, t); if (p) feito.push({ p, que: 'limite' }); }
    }
    for (const p of posicoes()) {
      if (p.moeda !== moeda || cedo(p, t)) continue;
      const longo = p.lado === 'long', liq = precoLiquidacao(p);
      const contra = longo ? v.l : v.h, favor = longo ? v.h : v.l, s = sinal(p.lado);
      const extra = { t, estimado: true };
      if (p.stop && s * (contra - p.stop) <= 0) {
        const px = s * (v.o - p.stop) < 0 ? v.o : p.stop; // abriu já para lá do stop
        feito.push({ p: sair(p, p.qtd, px, 'stop', extra), que: 'stop' });
      } else if (liq > 0 && s * (contra - liq) <= 0) feito.push({ p: liquidar(p, liq, extra), que: 'liquidada' });
      else {
        // Do lado do lucro, o preço passa primeiro pelas ordens de fecho que ficam antes do alvo, e só depois pelo alvo
        for (const o of fechos(p.id).sort((a, b) => s * (a.preco - b.preco))) {
          if (cedo(o, t) || s * (favor - o.preco) < 0 || (p.alvo && s * (o.preco - p.alvo) > 0)) continue;
          const q = executarFecho(o, t, { estimado: true });
          if (q) feito.push({ p: q, que: 'fecho' });
        }
        const q = estado.sim.posicoes[p.id];
        if (aberta(q) && q.alvo && s * (favor - q.alvo) >= 0) feito.push({ p: sair(q, q.qtd, q.alvo, 'alvo', extra), que: 'alvo' });
      }
    }
  }
  return feito;
}
