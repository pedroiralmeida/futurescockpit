// Ligação ao servidor que tu instalas (pasta servidor/). É ele que guarda as chaves das corretoras e envia as ordens
// verdadeiras. Aqui só fica o endereço dele e a senha de acesso; as chaves nunca ficam no telemóvel nem no PC.
import { local, gravarLocal, porLigacao, mudouLigacao } from './loja.js';
import { emissor, dormir, pct, id as novoId } from './util.js';
import { agora } from './hora.js';

export const servidor = {
  estado: 'desligado', // desligado | a ligar | ligado | erro
  erro: '', info: null, lidas: 0,
  // velhas: as corretoras que agora não respondem ao servidor, e de quando é o que se sabe delas. falta: os stops que o servidor ainda não
  // conseguiu pôr. avisos: o que ele fez sozinho.
  contas: { saldos: {}, posicoes: [], ordens: [], erros: {}, velhas: {}, falta: [], avisos: [] },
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
    throw Object.assign(new Error(c.signal.aborted ? 'O servidor demorou demasiado a responder.' : 'Não consegui chegar ao servidor. Confirma o endereço e se ele está a correr.'), { semResposta: true });
  } finally { clearTimeout(t); }
  const j = await r.json().catch(() => null);
  if (r.status === 401) throw new Error('A senha de acesso ao servidor não está certa.');
  // Sem a explicação dele, não foi o servidor a responder: foi alguma coisa pelo caminho
  if (!r.ok) throw typeof j?.detail === 'string' ? new Error(j.detail) : Object.assign(new Error(`O servidor respondeu com o erro ${r.status}.`), { semResposta: r.status >= 500 });
  if (!j) throw Object.assign(new Error('A resposta do servidor veio cortada.'), { semResposta: true });
  return j;
}

// Um pedido que mexe em dinheiro leva um nome. Se a resposta não vier, volta-se a perguntar com o mesmo nome: o servidor diz o que fez, e nunca o
// faz duas vezes. Se nem assim se souber, o nome fica guardado: carregar outra vez no mesmo botão pergunta por essa ordem, em vez de mandar outra.
const TEIMA = 75000, LEMBRA = 600000;
async function mandar(rota, corpo) {
  const { visto: _, razao: __, ...o } = corpo, chave = rota + JSON.stringify(o), porSaber = (local.porSaber ||= {});
  for (const [k, x] of Object.entries(porSaber)) if (!(Date.now() - x.t < LEMBRA)) delete porSaber[k];
  const pedido = porSaber[chave]?.pedido || novoId(), ate = Date.now() + TEIMA;
  const esquecer = () => { delete porSaber[chave]; gravarLocal(); };
  porSaber[chave] = { pedido, t: Date.now() }; gravarLocal();
  for (let n = 0; ; n++) {
    try { const r = await pedir(rota, { metodo: 'POST', corpo: { ...corpo, pedido }, espera: 45000 }); esquecer(); return r; } catch (e) {
      if (!e.semResposta) { esquecer(); throw e; }
      if (Date.now() > ate) throw new Error('O servidor não responde, e não sei se isto chegou a ser feito. Vê em Posições. Se carregares outra vez, pergunto por este pedido em vez de mandar outro.');
      await dormir(Math.min(8000, 1000 * 2 ** n));
    }
  }
}

export async function ligar(url, chave) {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(u)) throw new Error('O endereço tem de começar por https://');
  const antes = { ...local.servidor };
  local.servidor = { ...antes, url: u, chave: chave.trim() };
  try { servidor.info = await pedir('/estado'); } catch (e) { local.servidor = antes; throw e; }
  porLigacao('servidor', local.servidor);
  Object.assign(servidor, { estado: 'ligado', erro: '' });
  servidor.mudou.emitir();
  return servidor.info;
}
export function desligar() {
  local.modo = 'simulado';
  porLigacao('servidor', { url: '', chave: '' });
  largar();
}
function largar() {
  Object.assign(servidor, { estado: 'desligado', erro: '', info: null, lidas: 0, contas: { saldos: {}, posicoes: [], ordens: [], erros: {}, velhas: {}, falta: [], avisos: [] } });
  servidor.mudou.emitir();
}
// Ligou-se ou desligou-se noutra janela deste browser
mudouLigacao.ouvir((qual) => {
  if (qual !== 'servidor') return;
  if (configurado()) { atualizarInfo().then(lerContas); return; }
  local.modo = 'simulado'; gravarLocal(); largar();
});
export async function atualizarInfo() {
  if (!configurado()) return;
  try { servidor.info = await pedir('/estado'); Object.assign(servidor, { estado: 'ligado', erro: '' }); } catch (e) { Object.assign(servidor, { estado: 'erro', erro: e.message }); }
  servidor.mudou.emitir();
}
let leituras = 0, aplicada = 0;
export async function lerContas() {
  if (!configurado()) return;
  const n = ++leituras;
  try {
    const r = await pedir('/conta');
    if (n < aplicada) return; // chegou depois de uma mais recente
    aplicada = n;
    const antes = servidor.contas, velhas = {};
    // Uma corretora que não respondeu agora não quer dizer que as posições dela se fecharam: fica o que se sabia, e de quando é
    for (const id of Object.keys(r.erros || {})) {
      velhas[id] = antes.velhas[id] || servidor.lidas || agora();
      if (antes.saldos[id]) r.saldos[id] = antes.saldos[id];
      for (const g of ['posicoes', 'ordens']) r[g].push(...antes[g].filter((x) => x.corretora === id));
    }
    servidor.contas = { falta: [], avisos: [], ...r, velhas };
    Object.assign(servidor, { estado: 'ligado', erro: '', lidas: agora() });
  } catch (e) { if (n >= aplicada) Object.assign(servidor, { estado: 'erro', erro: e.message }); }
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
const depois = async (p) => { try { return await p; } finally { await lerContas().catch(() => {}); } }; // corra bem ou mal, vê-se logo como ficou
// Os stops e alvos parciais põem-se depois de a posição abrir, um a um. Numa ordem limite não se sabe quando ela executa, por isso aí
// não dá. Confirma-se tudo antes: uma posição aberta sem o stop que se pediu é pior do que não abrir.
export async function abrir({ partes = [], ...o }) {
  if (partes.length && o.tipo === 'limite') throw new Error('Na conta real, os stops e alvos parciais põem-se depois de a ordem limite executar. Tira-os do bilhete, ou abre a mercado.');
  if (partes.length) sabe(partes.some((x) => x.que === 'stop') ? STOP_PARCIAL_DESDE : FECHO_LIMITE_DESDE);
  const r = await depois(mandar('/ordens', o));
  if (partes.length) {
    const p = servidor.contas.posicoes.find((x) => x.corretora === o.corretora && x.moeda === o.moeda);
    if (!p) throw new Error('A posição abriu, mas os stops e alvos parciais não ficaram postos. Põe-nos já em Posições.');
    try { for (const x of partes) await porParte(p, x.que, x.preco, x.parte); } catch (e) { throw new Error(`A posição abriu, mas um stop ou alvo parcial não ficou posto: ${e.message} Vê isso já em Posições.`); } finally { await lerContas().catch(() => {}); }
  }
  return r;
}
export async function fechar(p, fracao) {
  const r = await depois(mandar('/posicoes/fechar', { corretora: p.corretora, moeda: p.moeda, fracao }));
  if (fracao >= 0.999 && r.resta > 0) throw new Error(`Não havia ordens que chegassem: ${r.fechou >= 0 ? `só fechou ${pct(r.fechou, 0)}` : 'não fechou tudo'}. Carrega outra vez para fechar o que falta.`);
  return r;
}
// O fecho a limite tem uma rota só dele, que os servidores antigos não conhecem: se fosse um campo a mais na rota de fechar, um
// servidor antigo ignorava-o e fechava a mercado.
const FECHO_LIMITE_DESDE = 1.1, STOP_PARCIAL_DESDE = 1.2;
function sabe(desde) {
  const tem = servidor.info?.versao;
  if (!(parseFloat(tem) >= desde)) throw new Error(`O teu servidor ainda não sabe pôr ${desde === STOP_PARCIAL_DESDE ? 'stops parciais' : 'ordens de fecho a limite'}: tem a versão ${tem ?? 'antiga'} e é preciso a ${desde.toFixed(1)}. Atualiza-o.`);
}
const porParte = (p, que, preco, fracao) => mandar(que === 'alvo' ? '/posicoes/fechar-limite' : '/posicoes/stop-parcial', { corretora: p.corretora, moeda: p.moeda, fracao: Math.min(1, fracao), preco });
export async function fecharLimite(p, { preco, fracao }) { sabe(FECHO_LIMITE_DESDE); return depois(porParte(p, 'alvo', preco, fracao)); }
// As corretoras não têm todas um "mudar a ordem", por isso mudar um alvo ou um stop parcial são dois passos: cancelar o que lá está e
// pôr outro. Se o novo não entrar, volta-se a pôr o antigo; se nem isso, diz-se que a posição ficou sem ele, com todas as letras.
const tirar = (o) => pedir('/ordens/cancelar', { metodo: 'POST', corpo: { corretora: o.corretora, moeda: o.moeda, id: o.id } });
async function trocar(p, o, preco, qtd = o.qtd) {
  const que = o.tipo === 'stop' ? 'stop' : 'alvo';
  await tirar(o);
  try { return await porParte(p, que, preco, qtd / p.qtd); } catch (e) {
    const motivo = String(e.message).replace(/\.?\s*$/, '.');
    try { await porParte(p, que, o.preco, o.qtd / p.qtd); } catch { throw new Error(`O ${que} parcial que tinhas foi cancelado, mas o novo não entrou: ${motivo} Põe-no outra vez em Posições.`); }
    throw new Error(`O ${que} parcial não mudou: ${motivo} O que lá estava continua posto.`);
  }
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

// ---------- O bot ----------
// Corre no servidor, com a app fechada. Aqui só se vê o que ele anda a fazer e se lhe muda o que se quer.
export const BOT_DESDE = 1.5;
export const temBot = () => parseFloat(servidor.info?.versao) >= BOT_DESDE;
export const bot = {
  ler: () => pedir('/bot'),
  mudar: (x) => pedir('/bot', { metodo: 'PUT', corpo: x }),
  confirmar: (hora, sem) => pedir('/bot/confirmar', { metodo: 'POST', corpo: { hora, sem } }),
  vender: (id) => pedir('/bot/vender', { metodo: 'POST', corpo: { id } }),
  recomecar: (capital) => pedir('/bot/recomecar', { metodo: 'POST', corpo: { capital } }),
  avisos: (x) => pedir('/bot/avisos', { metodo: 'PUT', corpo: x }),
};
