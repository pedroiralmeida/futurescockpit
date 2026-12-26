// A conta que está em uso: simulada (neste browser) ou real (no servidor). O resto da app fala sempre com este módulo e
// não precisa de saber qual é.
import { estado, local } from './loja.js';
import * as sim from './conta.js';
import * as srv from './servidor.js';
import { livroAgora } from './corretoras.js';

export const real = () => local.modo === 'real' && srv.configurado();
// Uma corretora ligada pode estar na conta de teste dela
export const quemPaga = (id) => (srv.servidor.info?.corretoras?.[id]?.ambiente === 'teste' ? 'É a conta de teste, com dinheiro a fingir.' : 'É dinheiro verdadeiro.');
export const ativas = () => (real() ? estado.prefs.ativas.filter((id) => srv.ligadas().includes(id)) : estado.prefs.ativas);

const S = () => srv.servidor.contas;
export const saldo = (id) => (real() ? S().saldos[id]?.total ?? 0 : sim.saldo(id));
export const livre = (id) => (real() ? S().saldos[id]?.livre ?? 0 : sim.livre(id));
export const posicoes = () => (real() ? S().posicoes : sim.posicoes());
export const ordens = () => (real() ? S().ordens : sim.ordens());
export const historico = () => (real() ? [] : sim.historico());

// Preço mark mais recente de cada moeda em cada corretora
export const marcas = new Map();
export const marca = (p) => marcas.get(`${p.corretora}|${p.moeda}`) ?? p.marca ?? null;

export const liquidacao = (p) => (p.liq !== undefined ? p.liq : sim.precoLiquidacao(p));
export const semPerda = (p) => sim.precoSemPerda(p);
// Ganho ou perda, com as comissões descontadas quando se conhecem
export function ganho(p) {
  const m = marca(p);
  if (!m) return null;
  if (p.realizado === undefined) return { bruto: sim.ganhoBruto(p, m), liquido: sim.ganhoBruto(p, m) };
  return sim.resultado(p, m);
}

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
// As ordens a limite que fecham esta posição, da mais perto do preço para a mais longe
export const fechos = (p) => ordens().filter((o) => o.tipo === 'fecho' && (real() ? o.corretora === p.corretora && o.moeda === p.moeda : o.pid === p.id)).sort((a, b) => (p.lado === 'long' ? 1 : -1) * (a.preco - b.preco));
// Muda o preço de uma ordem de fecho. Na conta real não há "mudar": cancela-se a ordem e põe-se outra igual ao preço novo.
export async function mudarFecho(p, o, preco) { return real() ? srv.mudarFecho(p, o, preco) : sim.mudarFecho(o.id, preco, marca(p)); }
export const validarFecho = (p, preco) => sim.validarFecho(p.lado, marca(p), preco);
export async function ajustar(p, x) { return real() ? srv.ajustar(p, x) : sim.ajustar(p.id, x, marca(p)); }
export async function cancelar(o) { return real() ? srv.cancelar(o) : sim.cancelar(o.id); }
