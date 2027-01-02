// Ligação ao servidor que tu instalas (pasta servidor/). É ele que guarda as chaves das corretoras e envia as ordens
// verdadeiras. Aqui só fica o endereço dele e a senha de acesso; as chaves nunca ficam no telemóvel nem no PC.
import { local, gravarLocal, porLigacao, mudouLigacao } from './loja.js';
import { emissor, dormir, pct, id as novoId, solta } from './util.js';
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

// O Chrome só deixa um site falar com este aparelho (localhost) ou com a rede dele (a do Tailscale conta) depois de perguntar à pessoa. Isto diz qual é essa
// autorização, com o nome que tem nas definições do Chrome. A antiga chamava-se 'local-network-access': perguntar por ela deita abaixo versões velhas do Chrome.
const AQUI = /^(localhost|127\.0\.0\.1)$/, casa = () => /^https?:\/\/([^/:]+)/i.exec(local.servidor.url)?.[1] || '', tailscale = () => /\.ts\.net$/i.test(casa());
const precisaDe = () => (AQUI.test(globalThis.location?.hostname) ? null : AQUI.test(casa()) ? ['loopback-network', 'Apps no dispositivo'] : tailscale() ? ['local-network', 'Rede local'] : null);
async function autorizacao() {
  const [nome] = precisaDe() || [];
  try { return nome ? await navigator.permissions.query({ name: nome }) : null; } catch { return null; } // os outros browsers não a têm
}
function porqueNao(demorou, como) {
  const nome = precisaDe()?.[1], ha = (q) => matchMedia(q).matches;
  if (como === 'prompt') return `Falta a autorização do Chrome. Tenta outra vez e carrega em Permitir quando ele perguntar. Se o botão dele não responder, dá-a nas definições do Chrome para este site, em "${nome}".`;
  if (como === 'denied') return `O Chrome está a bloquear esta ligação. Para a permitires, liga "${nome}" ${ha('(pointer: coarse)') ? 'nas definições do Chrome para este site' : ha('(display-mode: browser)') ? 'no ícone à esquerda do endereço' : solta() ? `em chrome://settings/content/siteDetails?site=${encodeURIComponent(location.origin)} (Ctrl + N abre o Chrome desta janela)` : 'no menu ⋮ desta janela, em "Informações da aplicação"'}.`;
  if (demorou) return 'O servidor demorou demasiado a responder.';
  return `Não consegui chegar ao servidor. Confirma ${AQUI.test(casa()) ? 'que ele está a correr e, se estiver num VPS, que a janela do SSH está aberta' : tailscale() ? 'que o Tailscale está ligado neste aparelho e que o servidor está a correr' : 'o endereço e se ele está a correr'}.`;
}

const RESPOSTA = 300000;
async function pedir(rota, { metodo = 'GET', corpo, espera = 20000 } = {}) {
  const { url, chave } = local.servidor, c = new AbortController(), a = await autorizacao();
  let r, t = 0;
  const contar = (ms) => { clearTimeout(t); t = setTimeout(() => c.abort(), ms); }, respondeu = () => contar(espera);
  // Com o pedido do Chrome no ecrã, o tempo é de quem responde: a app desistia ao fim de 20 segundos, e carregar em Permitir depois disso já não fazia nada.
  // Só no que é ler: uma ordem não pode seguir minutos depois de se carregar no botão
  const calma = a?.state === 'prompt' && metodo === 'GET';
  contar(calma ? RESPOSTA : espera); if (calma) a.addEventListener('change', respondeu);
  try {
    r = await fetch(url.replace(/\/+$/, '') + '/api' + rota, {
      method: metodo, signal: c.signal,
      headers: { Authorization: `Bearer ${chave}`, ...(corpo ? { 'content-type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw Object.assign(new Error(porqueNao(c.signal.aborted, (await autorizacao())?.state)), { semResposta: true });
  } finally { clearTimeout(t); a?.removeEventListener('change', respondeu); }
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
      const tudo = rota === '/posicoes/fechar' && corpo.fracao >= 0.999; // fechar tudo pode repetir-se: só reduz. E daí a pouco já pode ser outra posição
      if (Date.now() > ate && tudo) esquecer();
      if (Date.now() > ate) throw new Error(`O servidor não responde, e não sei se isto chegou a ser feito. Vê em Posições. ${tudo ? 'Se ela ainda lá estiver, carrega outra vez: só fecha o que houver.' : 'Se carregares outra vez, pergunto por este pedido em vez de mandar outro.'}`);
      await dormir(Math.min(8000, 1000 * 2 ** n));
    }
  }
}

// dizer(texto): o que a pessoa tem de saber enquanto se espera
const vaiPedir = async () => ((await autorizacao())?.state === 'prompt' ? 'O Chrome vai pedir-te autorização para esta ligação. Carrega em Permitir.' : '');
export async function ligar(url, chave, dizer = () => {}) {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(u)) throw new Error('O endereço tem de começar por https://');
  const antes = { ...local.servidor };
  local.servidor = { ...antes, url: u, chave: chave.trim() };
  dizer(await vaiPedir());
  try { servidor.info = await pedir('/estado'); } catch (e) { local.servidor = antes; throw e; }
  porLigacao('servidor', local.servidor);
  Object.assign(servidor, { estado: 'ligado', erro: '' });
  servidor.mudou.emitir();
  return servidor.info;
}
// O endereço por onde os outros dispositivos chegam ao mesmo servidor, ou ''. Por localhost só se chega deste: aí é o do Tailscale, que o servidor diz qual é.
export const enderecoDeFora = () => (AQUI.test(casa()) ? servidor.info?.endereco || '' : local.servidor.url);
export const porLocalhost = () => configurado() && AQUI.test(casa());
// A ligação veio de outro dispositivo teu, onde está a funcionar: fica guardada mesmo que daqui ainda não se chegue lá (falta o Tailscale, por exemplo). Diz se chegou.
export async function usar({ url, chave }, dizer = () => {}) {
  porLigacao('servidor', { url, chave });
  dizer(await vaiPedir());
  await atualizarInfo();
  return servidor.estado === 'ligado';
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
  // Só vai o que mudou: um stop que o servidor ainda está a tentar pôr não se vê aqui, e mandar "sem stop" fazia-o desistir dele. E o que fecha tudo só sai
  // no fim, depois de entrarem as partes que ficam no lugar dele: se uma falhasse, a posição ficava sem stop nenhum
  const mudam = Object.entries({ stop, alvo }).filter(([q, px]) => (p[q] ?? null) !== px);
  const guardar = async (xs) => { if (xs.length) await pedir('/posicoes/ajustar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, ...Object.fromEntries(xs) }, espera: 30000 }); };
  try {
    await guardar(mudam.filter(([, px]) => px));
    for (const o of agora) if (!partes.some((x) => x.id === o.id)) await tirar(o);
    for (const x of partes) {
      const o = agora.find((y) => y.id === x.id);
      if (!o) await porParte(p, x.que, x.preco, x.qtd / p.qtd);
      else if (o.preco !== x.preco || Math.abs(o.qtd - x.qtd) > o.qtd * 1e-6) await trocar(p, o, x.preco, x.qtd);
    }
    await guardar(mudam.filter(([, px]) => !px));
  } finally { await lerContas().catch(() => {}); }
}
export const ajustar = (p, x) => depois(pedir('/posicoes/ajustar', { metodo: 'POST', corpo: { corretora: p.corretora, moeda: p.moeda, ...x }, espera: 30000 }));
export const cancelar = (o) => depois(pedir('/ordens/cancelar', { metodo: 'POST', corpo: { corretora: o.corretora, moeda: o.moeda, id: o.id } }));

// ---------- O bot ----------
// Corre no servidor, com a app fechada. Aqui só se vê o que ele anda a fazer e se lhe muda o que se quer.
export const BOT_DESDE = 1.5, ATUAL = 2.7; // a do servidor que vem com esta app (testes/ficheiros.mjs confere que é a mesma)
export const temBot = () => parseFloat(servidor.info?.versao) >= BOT_DESDE;
export const bot = {
  ler: () => pedir('/bot'),
  mudar: (x) => pedir('/bot', { metodo: 'PUT', corpo: x }),
  confirmar: (hora, sem) => pedir('/bot/confirmar', { metodo: 'POST', corpo: { hora, sem } }),
  vender: (id) => pedir('/bot/vender', { metodo: 'POST', corpo: { id } }),
  recomecar: (capital) => pedir('/bot/recomecar', { metodo: 'POST', corpo: { capital } }),
  avisos: (x) => pedir('/bot/avisos', { metodo: 'PUT', corpo: x }),
  retiradas: (x) => pedir('/bot/retiradas', { metodo: 'PUT', corpo: x }),
  desbloqueios: (x) => pedir('/bot/desbloqueios', { metodo: 'PUT', corpo: x }),
};
