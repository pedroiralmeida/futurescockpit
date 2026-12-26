// Conta simulada: abre, gere e fecha posições com preços reais, mas sem dinheiro. As ordens a mercado executam-se
// contra o livro de ordens verdadeiro da corretora escolhida e pagam a comissão dela.
//
// O que a simulação não conta: o funding (a taxa que longs e shorts pagam uns aos outros de tempos a tempos).
import { estado, gravar } from './loja.js';
import { CORRETORAS, mercadoEm, nomeCorretora } from './corretoras.js';
import { executar, executarQtd } from './rota.js';
import { id as novoId, dolar, preco } from './util.js';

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
export const ordens = () => Object.values(estado.sim.ordens).filter((o) => o.estado === 'pendente').sort((a, b) => b.criada - a.criada);
export const historico = () => Object.values(estado.sim.posicoes).filter((p) => p.estado === 'fechada').sort((a, b) => b.fechada - a.fechada);

export function saldo(idc) {
  let s = Number(estado.sim.saldos[idc] || 0);
  for (const p of Object.values(estado.sim.posicoes)) if (p.corretora === idc && !p.anulada) s += p.realizado - p.comissoes;
  return s;
}
export function emUso(idc) {
  let m = 0;
  for (const p of posicoes()) if (p.corretora === idc) m += p.margem;
  for (const o of ordens()) if (o.corretora === idc) m += o.valor / o.alav;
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

const mexer = (p) => { p.upd = Date.now(); estado.sim.posicoes[p.id] = p; };

function verificarContraria(moeda, corretora, lado) {
  const c = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado !== lado);
  if (c) throw new Error(`Já tens um ${c.lado} em ${moeda} na ${nomeCorretora(corretora)}. Fecha-o antes de abrir um ${lado}.`);
}

// ---------- Abrir ----------
function entrar({ moeda, lado, corretora, valor, alav, stop, alvo, preco: px, qtd, taxa, t = Date.now(), razao }) {
  const comissao = px * qtd * taxa;
  const ja = posicoes().find((p) => p.moeda === moeda && p.corretora === corretora && p.lado === lado);
  const ev = { t, tipo: ja ? 'reforço' : 'abrir', qtd, preco: px, comissao };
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
  const p = { id: novoId(), moeda, lado, corretora, alav, qtd, entrada: px, margem: (px * qtd) / alav, stop: stop || null, alvo: alvo || null,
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
  if (o?.estado !== 'pendente') return;
  estado.sim.ordens[oid] = { ...o, estado: 'cancelada', upd: Date.now() };
  gravar();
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
// Chamado sempre que chega o preço mark de uma moeda. Devolve o que aconteceu, para a app avisar.
export function avaliar(corretora, moeda, marca, t = Date.now()) {
  const feito = [];
  for (const p of posicoes()) {
    if (p.corretora !== corretora || p.moeda !== moeda) continue;
    const s = sinal(p.lado), liq = precoLiquidacao(p);
    if (liq > 0 && s * (marca - liq) <= 0) feito.push({ p: liquidar(p, liq, { t }), que: 'liquidada' });
    else if (p.stop && s * (marca - p.stop) <= 0) feito.push({ p: sair(p, p.qtd, marca, 'stop', { t }), que: 'stop' });
    else if (p.alvo && s * (marca - p.alvo) >= 0) feito.push({ p: sair(p, p.qtd, p.alvo, 'alvo', { t }), que: 'alvo' });
  }
  for (const o of ordens()) {
    if (o.corretora !== corretora || o.moeda !== moeda || sinal(o.lado) * (marca - o.preco) > 0) continue;
    feito.push({ p: executarLimite(o, t), que: 'limite' });
  }
  return feito;
}
function executarLimite(o, t) {
  estado.sim.ordens[o.id] = { ...o, estado: 'feita', upd: Date.now() };
  return entrar({ ...o, qtd: o.valor / o.preco, taxa: CORRETORAS[o.corretora].taxas.maker, t });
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
export function recuperar(moeda, velas) {
  const feito = [];
  for (const v of velas) {
    const t = v.t * 1000;
    for (const o of ordens()) {
      if (o.moeda !== moeda || t < o.criada) continue;
      if (o.lado === 'long' ? v.l <= o.preco : v.h >= o.preco) feito.push({ p: executarLimite(o, t), que: 'limite' });
    }
    for (const p of posicoes()) {
      if (p.moeda !== moeda || t < p.aberta) continue;
      const longo = p.lado === 'long', liq = precoLiquidacao(p);
      const contra = longo ? v.l : v.h, favor = longo ? v.h : v.l, s = sinal(p.lado);
      const extra = { t, estimado: true };
      if (p.stop && s * (contra - p.stop) <= 0) {
        const px = s * (v.o - p.stop) < 0 ? v.o : p.stop; // abriu já para lá do stop
        feito.push({ p: sair(p, p.qtd, px, 'stop', extra), que: 'stop' });
      } else if (liq > 0 && s * (contra - liq) <= 0) feito.push({ p: liquidar(p, liq, extra), que: 'liquidada' });
      else if (p.alvo && s * (favor - p.alvo) >= 0) feito.push({ p: sair(p, p.qtd, p.alvo, 'alvo', extra), que: 'alvo' });
    }
  }
  return feito;
}

// ---------- Resumo ----------
export function resumo() {
  const h = historico();
  const liquido = (p) => p.realizado - p.comissoes;
  const ganhos = h.filter((p) => liquido(p) > 0).length;
  return {
    n: h.length, ganhos, total: h.reduce((s, p) => s + liquido(p), 0),
    comissoes: Object.values(estado.sim.posicoes).reduce((s, p) => s + (p.comissoes || 0), 0),
  };
}
