// A conta que está em uso: simulada (neste browser) ou real (no servidor). O resto da app fala sempre com este módulo e
// não precisa de saber qual é.
import { estado, local } from './loja.js';
import * as sim from './conta.js';
import * as srv from './servidor.js';
import { IDS, livroAgora } from './corretoras.js';
import { wallets, eWallet } from './wallets.js';

export const real = () => local.modo === 'real' && srv.configurado();
// Uma corretora ligada pode estar na conta de teste dela
export const quemPaga = (id) => (srv.servidor.info?.corretoras?.[id]?.ambiente === 'teste' ? 'É a conta de teste, com dinheiro a fingir.' : 'É dinheiro verdadeiro.');
export const ativas = () => (real() ? estado.prefs.ativas.filter((id) => srv.ligadas().includes(id)) : estado.prefs.ativas);

const S = () => srv.servidor.contas;
// O que cada wallet tem mesmo, lido das redes: id -> { USDC, USDT, arbitrum: { USDC, USDT } } (ver ecra-saldos.js). Só conta na conta real.
export const naRede = new Map();
const tem = (id) => { const x = naRede.get(id); return x ? x.USDC + x.USDT : 0; };
export const saldo = (id) => (!real() ? sim.saldo(id) : eWallet(id) ? tem(id) : S().saldos[id]?.total ?? 0);
export const livre = (id) => (!real() ? sim.livre(id) : eWallet(id) ? tem(id) : S().saldos[id]?.livre ?? 0);
// Quanto se pode mandar de uma conta numa moeda. Os envios vão pela Arbitrum: numa wallet verdadeira só conta o que está nessa rede.
export const livreMoeda = (id, moeda) => (!real() ? sim.livreMoeda(id, moeda) : eWallet(id) ? naRede.get(id)?.arbitrum?.[moeda] ?? 0 : livre(id));
export const posicoes = () => (real() ? S().posicoes : sim.posicoes());
export const ordens = () => (real() ? S().ordens : sim.ordens());
export const historico = () => (real() ? [] : sim.historico());

// Preço mark mais recente de cada moeda em cada corretora
export const marcas = new Map();
export const marca = (p) => marcas.get(`${p.corretora}|${p.moeda}`) ?? p.marca ?? null;

export const liquidacao = (p) => (p.liq !== undefined ? p.liq : sim.precoLiquidacao(p));
export const semPerda = (p) => sim.precoSemPerda(p);
export const resultadoDe = sim.resultadoDe;
// Ganho ou perda, com as comissões descontadas quando se conhecem
export function ganho(p) {
  const m = marca(p);
  if (!m) return null;
  if (p.realizado === undefined) return { bruto: sim.ganhoBruto(p, m), liquido: sim.ganhoBruto(p, m) };
  return sim.resultado(p, m);
}

// Porque é que não se pode deixar já de usar uma corretora, ou '' se nada o impedir
export function ocupada(id) {
  const p = posicoes().find((x) => x.corretora === id), o = ordens().find((x) => x.corretora === id);
  return p ? `tens ${p.moeda} aberto` : o ? `tens uma ordem de ${o.moeda} à espera` : '';
}
// O que uma conta está a ganhar ou a perder nas posições abertas, sem contar as comissões (essas já saíram do saldo)
export const emAberto = (id) => posicoes().filter((p) => p.corretora === id).reduce((s, p) => s + (ganho(p)?.bruto ?? 0), 0);
// Todas as contas: as corretoras em uso, as que já não se usam mas ainda têm dinheiro, e as wallets
export const todas = () => { const a = ativas(); return [...a, ...IDS.filter((id) => !a.includes(id) && saldo(id) > 0.5), ...wallets().map((w) => w.id)]; };
// Tudo o que há nelas, com o que as posições abertas estão a ganhar ou a perder
export const total = () => todas().reduce((s, id) => s + saldo(id) + (eWallet(id) ? 0 : emAberto(id)), 0);

export async function abrir(o) {
  if (real()) return srv.abrir(o);
  return o.tipo === 'limite' ? sim.abrirLimite(o) : sim.abrirMercado(o, await livroAgora(o.corretora, o.moeda));
}
export async function fechar(p, fracao) {
  if (real()) return srv.fechar(p, fracao);
  return sim.fechar(p.id, fracao, await livroAgora(p.corretora, p.moeda));
}
// Ordem a limite para fechar uma parte da posição (fracao, de 0 a 1) quando o preço chegar a 'preco'
export async function fecharLimite(p, { preco, fracao }) { return real() ? srv.fecharLimite(p, { preco, fracao }) : sim.fecharLimite(p.id, { preco, qtd: p.qtd * fracao }, marca(p)); }
// O que fecha só uma parte desta posição: os alvos parciais (ordens a limite, tipo 'fecho') e os stops parciais (tipo 'stop'). Vêm do
// mais perto do preço para o mais longe.
const saidas = (tipo, p, s) => ordens().filter((o) => o.tipo === tipo && (real() ? o.corretora === p.corretora && o.moeda === p.moeda : o.pid === p.id)).sort((a, b) => s * (p.lado === 'long' ? 1 : -1) * (a.preco - b.preco));
export const fechos = (p) => saidas('fecho', p, 1);
export const stops = (p) => saidas('stop', p, -1);
// Muda o preço de um alvo ou de um stop parcial. Na conta real não há "mudar": cancela-se a ordem e põe-se outra igual ao preço novo.
export async function mudarSaida(p, o, preco) { return real() ? srv.mudarSaida(p, o, preco) : sim.mudarSaida(o.id, preco, marca(p)); }
// Põe de uma vez o stop, o alvo e a lista completa das partes: ver conta.js
export async function porSaidas(p, x) { return real() ? srv.porSaidas(p, x, [...fechos(p), ...stops(p)]) : sim.porSaidas(p.id, x, marca(p)); }
export async function ajustar(p, x) { return real() ? srv.ajustar(p, x) : sim.ajustar(p.id, x, marca(p)); }
export async function cancelar(o) { return real() ? srv.cancelar(o) : sim.cancelar(o.id); }
