// Ligação ao servidor que tu instalas (pasta servidor/). É ele que guarda as chaves das corretoras e envia as ordens
// verdadeiras. Aqui só fica o endereço dele e a senha de acesso; as chaves nunca ficam no telemóvel nem no PC.
import { local, gravarLocal } from './loja.js';
import { emissor, id as novoId } from './util.js';

export const servidor = {
  estado: 'desligado', // desligado | a ligar | ligado | erro
  erro: '', info: null, contas: { saldos: {}, posicoes: [], ordens: [], erros: {} }, lidas: 0,
  mudou: emissor(),
};
export const configurado = () => !!(local.servidor.url && local.servidor.chave);
export const ligadas = () => Object.entries(servidor.info?.corretoras || {}).filter(([, c]) => c.ligada).map(([id]) => id);

async function pedir(rota, { metodo = 'GET', corpo, espera = 20000 } = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), espera);
  let r;
  try {
    r = await fetch(local.servidor.url.replace(/\/+$/, '') + '/api' + rota, {
      method: metodo, signal: c.signal,
      headers: { Authorization: `Bearer ${local.servidor.chave}`, ...(corpo ? { 'content-type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new Error(c.signal.aborted ? 'O servidor demorou demasiado a responder.' : 'Não consegui chegar ao servidor. Confirma o endereço e se ele está a correr.');
  } finally { clearTimeout(t); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('A senha de acesso ao servidor não está certa.');
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : `O servidor respondeu com o erro ${r.status}.`);
  return j;
}

export async function ligar(url, chave) {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(u)) throw new Error('O endereço tem de começar por https://');
  const antes = { ...local.servidor };
  local.servidor = { url: u, chave: chave.trim() };
  try { servidor.info = await pedir('/estado'); } catch (e) { local.servidor = antes; throw e; }
  gravarLocal();
  Object.assign(servidor, { estado: 'ligado', erro: '' });
  servidor.mudou.emitir();
  return servidor.info;
}
export function desligar() {
  local.servidor = { url: '', chave: '' };
  local.modo = 'simulado';
  gravarLocal();
  Object.assign(servidor, { estado: 'desligado', erro: '', info: null, contas: { saldos: {}, posicoes: [], ordens: [], erros: {} } });
  servidor.mudou.emitir();
}
export async function atualizarInfo() {
  if (!configurado()) return;
  try { servidor.info = await pedir('/estado'); Object.assign(servidor, { estado: 'ligado', erro: '' }); } catch (e) { Object.assign(servidor, { estado: 'erro', erro: e.message }); }
  servidor.mudou.emitir();
}
export async function lerContas() {
  if (!configurado()) return;
  try {
    servidor.contas = await pedir('/conta');
    Object.assign(servidor, { estado: 'ligado', erro: '', lidas: Date.now() });
  } catch (e) { Object.assign(servidor, { estado: 'erro', erro: e.message }); }
  servidor.mudou.emitir();
}

// ---------- Corretoras ----------
export async function ligarCorretora(id, dados) {
  await pedir(`/corretoras/${id}`, { metodo: 'PUT', corpo: dados, espera: 30000 });
  await atualizarInfo(); await lerContas();
}
export async function desligarCorretora(id) { await pedir(`/corretoras/${id}`, { metodo: 'DELETE' }); await atualizarInfo(); await lerContas(); }
export async function mudarLimites(l) { await pedir('/limites', { metodo: 'PUT', corpo: l }); await atualizarInfo(); }

// ---------- Ordens ----------
// `pedido` identifica o toque no botão: se o mesmo pedido chegar duas vezes, o servidor só o executa uma.
const depois = async (p) => { const r = await p; await lerContas(); return r; };
export const abrir = (o) => depois(pedir('/ordens', { metodo: 'POST', corpo: { ...o, pedido: novoId() }, espera: 30000 }));
export const fechar = (p, fracao) => depois(pedir('/posicoes/fechar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, fracao, pedido: novoId() }, espera: 30000 }));
export const ajustar = (p, x) => depois(pedir('/posicoes/ajustar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, ...x }, espera: 30000 }));
export const cancelar = (o) => depois(pedir('/ordens/cancelar', { metodo: 'POST', corpo: { corretora: o.corretora, moeda: o.moeda, id: o.id } }));
