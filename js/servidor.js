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
// Os stops e alvos parciais põem-se depois de a posição abrir, um a um. Numa ordem limite não se sabe quando ela executa, por isso aí
// não dá. Confirma-se tudo antes: uma posição aberta sem o stop que se pediu é pior do que não abrir.
export async function abrir({ partes = [], ...o }) {
  if (partes.length && o.tipo === 'limite') throw new Error('Na conta real, os stops e alvos parciais põem-se depois de a ordem limite executar. Tira-os do bilhete, ou abre a mercado.');
  if (partes.length) sabe(partes.some((x) => x.que === 'stop') ? STOP_PARCIAL_DESDE : FECHO_LIMITE_DESDE);
  const r = await depois(pedir('/ordens', { metodo: 'POST', corpo: { ...o, pedido: novoId() }, espera: 30000 }));
  if (partes.length) {
    const p = servidor.contas.posicoes.find((x) => x.corretora === o.corretora && x.moeda === o.moeda);
    if (!p) throw new Error('A posição abriu, mas os stops e alvos parciais não ficaram postos. Põe-nos já em Posições.');
    try { for (const x of partes) await porParte(p, x.que, x.preco, x.parte); } catch (e) { throw new Error(`A posição abriu, mas um stop ou alvo parcial não ficou posto: ${e.message} Vê isso já em Posições.`); } finally { await lerContas().catch(() => {}); }
  }
  return r;
}
export const fechar = (p, fracao) => depois(pedir('/posicoes/fechar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, fracao, pedido: novoId() }, espera: 30000 }));
// O fecho a limite tem uma rota só dele, que os servidores antigos não conhecem: se fosse um campo a mais na rota de fechar, um
// servidor antigo ignorava-o e fechava a mercado.
const FECHO_LIMITE_DESDE = 1.1, STOP_PARCIAL_DESDE = 1.2;
function sabe(desde) {
  const tem = servidor.info?.versao;
  if (!(parseFloat(tem) >= desde)) throw new Error(`O teu servidor ainda não sabe pôr ${desde === STOP_PARCIAL_DESDE ? 'stops parciais' : 'ordens de fecho a limite'}: tem a versão ${tem ?? 'antiga'} e é preciso a ${desde.toFixed(1)}. Atualiza-o.`);
}
const porParte = (p, que, preco, fracao) => pedir(que === 'alvo' ? '/posicoes/fechar-limite' : '/posicoes/stop-parcial', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, fracao: Math.min(1, fracao), preco, pedido: novoId() }, espera: 30000 });
export async function fecharLimite(p, { preco, fracao }) { sabe(FECHO_LIMITE_DESDE); return depois(porParte(p, 'alvo', preco, fracao)); }
// As corretoras não têm todas um "mudar a ordem", por isso mudar um alvo ou um stop parcial são dois passos: cancelar o que lá está e
// pôr outro. Se o segundo falhar, a posição fica sem ele, e diz-se isso com todas as letras.
const tirar = (o) => pedir('/ordens/cancelar', { metodo: 'POST', corpo: { corretora: o.corretora, moeda: o.moeda, id: o.id } });
async function trocar(p, o, preco, qtd = o.qtd) {
  const que = o.tipo === 'stop' ? 'stop' : 'alvo';
  await tirar(o);
  try { return await porParte(p, que, preco, qtd / p.qtd); } catch (e) { throw new Error(`O ${que} parcial que tinhas foi cancelado, mas o novo não entrou: ${String(e.message).replace(/\.?\s*$/, '.')} Põe-no outra vez em Posições.`); }
}
export async function mudarSaida(p, o, preco) {
  sabe(o.tipo === 'stop' ? STOP_PARCIAL_DESDE : FECHO_LIMITE_DESDE);
  try { return await trocar(p, o, preco); } finally { await lerContas().catch(() => {}); }
}
// Põe o stop, o alvo e as partes como se pede, mexendo só no que mudou: 'agora' são os parciais que lá estão
export async function porSaidas(p, { stop = null, alvo = null, partes = [] }, agora) {
  if (partes.some((x) => x.que === 'stop')) sabe(STOP_PARCIAL_DESDE); else if (partes.length) sabe(FECHO_LIMITE_DESDE);
  try {
    if ((p.stop ?? null) !== stop || (p.alvo ?? null) !== alvo) await pedir('/posicoes/ajustar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, stop, alvo }, espera: 30000 });
    for (const o of agora) if (!partes.some((x) => x.id === o.id)) await tirar(o);
    for (const x of partes) {
      const o = agora.find((y) => y.id === x.id);
      if (!o) await porParte(p, x.que, x.preco, x.qtd / p.qtd);
      else if (o.preco !== x.preco || Math.abs(o.qtd - x.qtd) > o.qtd * 1e-6) await trocar(p, o, x.preco, x.qtd);
    }
  } finally { await lerContas().catch(() => {}); }
}
export const ajustar = (p, x) => depois(pedir('/posicoes/ajustar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, ...x }, espera: 30000 }));
export const cancelar = (o) => depois(pedir('/ordens/cancelar', { metodo: 'POST', corpo: { corretora: o.corretora, moeda: o.moeda, id: o.id } }));
