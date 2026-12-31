// A mesma conta em todos os browsers e dispositivos, com um ficheiro num repositório privado teu do GitHub (como na Forja).
// Vai lá o que está em `estado`: posições e ordens simuladas, saldos, favoritas, preferências e desenhos. As ligações às corretoras
// não vão. O que muda aqui segue ao fim de um segundo; o que muda nos outros vê-se em dez segundos, no máximo.
//
// Se neste browser já ligaste a Forja ao GitHub, a app usa essa ligação sozinha: é o mesmo site, por isso o browser deixa lê-la. Nos
// outros, abre-se uma ligação copiada de um dispositivo já ligado (ver ligacaoParaOutro).
import { estado, local, gravarLocal, receber, juntar, completar, mudou, porLigacao, mudouLigacao } from './loja.js';
import { adiar, emissor, dormir } from './util.js';

const API = 'https://api.github.com', FICHEIRO = 'futurescockpit.json', FORJA = 'forja.local.v1';
// O ficheiro fica num ramo só dele. São muitas gravações por dia, e assim não se misturam com o histórico da Forja nem chocam com as
// gravações dela, que ficam no ramo principal.
const RAMO = 'futurescockpit';
const CADA = 10000, SOSSEGO = 800; // de quanto em quanto tempo se vê se há novidades; espera depois de uma alteração, para as juntar

export const mudouSync = emissor();
export let tentou = false; // já se viu, neste arranque, se havia uma ligação para usar
export const ligado = () => !!(local.sync.repo && local.sync.token);

let la = null; // o que se sabe que está no GitHub: { sha, etag, dados }
let ramo = RAMO, porMandar = true, mudancas = 0, lidaEm = 0, falhas = 0, tentarDepoisDe = 0;
let privado = false; // já se viu, nesta sessão, que o repositório é privado (ver conferirPrivado)
const esquecer = () => { la = null; ramo = RAMO; porMandar = true; lidaEm = 0; falhas = 0; tentarDepoisDe = 0; privado = false; };

export function ligacaoDaForja() {
  try {
    const s = JSON.parse(localStorage.getItem(FORJA))?.sync;
    return s?.provider === 'repo' && s.token && s.repo ? { repo: s.repo.trim(), token: s.token.trim() } : null;
  } catch { return null; }
}

// ---------- Falar com o GitHub ----------
const SEM_ACESSO = 'O token não tem acesso a esse repositório, ou o nome está errado.';
async function gh(caminho, { metodo = 'GET', corpo, etag, aSair } = {}) {
  const { repo, token } = local.sync, body = corpo && JSON.stringify(corpo);
  let r;
  try {
    r = await fetch(`${API}/repos/${repo}${caminho}`, {
      method: metodo, cache: 'no-store', body, keepalive: !!aSair && body.length < 60000, signal: AbortSignal.timeout?.(30000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-None-Match': etag } : {}) },
    });
  } catch { throw new Error('Não consegui chegar ao GitHub.'); }
  if (r.status === 304) return { igual: true };
  if (r.ok) return { j: await r.json(), etag: r.headers.get('etag') || '' };
  const motivo = r.status === 401 ? 'O token do GitHub não é válido ou já expirou.' : r.status === 404 ? SEM_ACESSO
    : r.status === 403 || r.status === 429 ? 'O GitHub recusou o pedido: o token não pode escrever nesse repositório, ou houve pedidos a mais.' : `O GitHub respondeu com o erro ${r.status}.`;
  throw Object.assign(new Error(motivo), { status: r.status });
}
// O ficheiro vai inteiro de cada vez. Com centenas de trades passados isso pesa nos dados do telemóvel: daí para cima segue comprimido (gzip),
// dez vezes mais pequeno. As versões até à 1.10.1 não o sabem ler assim, e por isso só se faz quando já é grande.
const GRANDE = 300000;
const passar = async (b, por) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(por)).arrayBuffer());
function para64(b) {
  if (typeof b === 'string') b = new TextEncoder().encode(b);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
async function de64(t) {
  let b = Uint8Array.from(atob(t.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  if (b[0] === 0x1f && b[1] === 0x8b) {
    if (!globalThis.DecompressionStream) throw new Error('Este browser é antigo demais para ler a tua conta. Atualiza-o.');
    b = await passar(b, new DecompressionStream('gzip'));
  }
  return new TextDecoder().decode(b);
}
const texto = (e) => JSON.stringify(completar(e));
const noRamo = () => (ramo ? `?ref=${ramo}` : '');

// Lê o ficheiro. Devolve true se lá estiver alguma coisa que ainda não se conhecia.
async function ler() {
  let r;
  try { r = await gh(`/contents/${FICHEIRO}${noRamo()}`, { etag: la?.etag }); } catch (e) {
    if (e.status !== 404) throw e;
    if (ramo) { await criarRamo(); return ler(); }
    la = { sha: null, etag: '', dados: null }; lidaEm = Date.now(); return false; // ainda não há ficheiro no ramo principal
  }
  lidaEm = Date.now();
  if (r.igual) return false;
  if (r.j.sha === la?.sha) { la.etag = r.etag; return false; } // é o que se mandou daqui
  // Acima de 1 MB, o GitHub manda o conteúdo por outro caminho
  const b64 = r.j.content || (await gh(`/git/blobs/${r.j.sha}`)).j.content;
  la = { sha: r.j.sha, etag: r.etag, dados: completar(JSON.parse(await de64(b64))) };
  return true;
}

// Uma vez por sessão, antes de mais nada: o que aqui se guarda (posições, saldos) não pode ir para um repositório público, e um que era
// privado pode ter deixado de o ser
async function conferirPrivado() {
  if (!privado && !(await gh('')).j.private) throw new Error('Esse repositório é público. A conta só se guarda num repositório privado.');
  privado = true;
}

// A primeira vez neste repositório: cria o ramo, só com este ficheiro. Se o token não o deixar criar, usa-se o ramo principal.
let criacoes = 0;
async function criarRamo() {
  if (++criacoes > 4) { criacoes = 0; throw new Error('O GitHub está a demorar a criar o ficheiro. Volto a tentar daqui a pouco.'); }
  // As versões da app até à 1.6 guardavam no ramo principal: aproveita-se o que lá estiver
  let antigo = null;
  try { antigo = JSON.parse(await de64((await gh(`/contents/${FICHEIRO}`)).j.content)); } catch (e) { if (e.status !== 404) throw e; }
  const conteudo = texto(antigo ? juntar(antigo, estado) : estado), mensagem = { message: 'Futures Cockpit' };
  try {
    let commit;
    try {
      const arvore = await gh('/git/trees', { metodo: 'POST', corpo: { tree: [{ path: FICHEIRO, mode: '100644', type: 'blob', content: conteudo }] } });
      commit = (await gh('/git/commits', { metodo: 'POST', corpo: { ...mensagem, tree: arvore.j.sha, parents: [] } })).j.sha;
    } catch (e) {
      if (e.status !== 409) throw e; // 409: o repositório está vazio e precisa de um primeiro ficheiro antes de ter ramos
      commit = (await gh(`/contents/${FICHEIRO}`, { metodo: 'PUT', corpo: { ...mensagem, content: para64(conteudo) } })).j.commit.sha;
    }
    await gh('/git/refs', { metodo: 'POST', corpo: { ref: `refs/heads/${RAMO}`, sha: commit } });
  } catch (e) {
    if (e.status === 422) return dormir(400); // outro dispositivo acabou de o criar
    if (e.status !== 403 && e.status !== 404) throw e;
    ramo = '';
  }
}

async function mandar(dados, conteudo, aSair) {
  if (conteudo.length > GRANDE && globalThis.CompressionStream) conteudo = await passar(conteudo, new CompressionStream('gzip'));
  const { j } = await gh(`/contents/${FICHEIRO}`, { metodo: 'PUT', aSair, corpo: { message: 'Futures Cockpit', content: para64(conteudo), ...(la.sha ? { sha: la.sha } : {}), ...(ramo ? { branch: ramo } : {}) } });
  la = { sha: j.content.sha, etag: '', dados };
}
async function volta() {
  await conferirPrivado();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    if (tentativa) await dormir(250 * tentativa);
    if (await ler()) { receber(la.dados); porMandar = true; }
    if (!porMandar && la.dados) return;
    const de = mudancas, dados = la.dados ? juntar(la.dados, estado) : completar(estado), quero = texto(dados);
    if (la.dados && quero === texto(la.dados)) { porMandar = false; return; }
    try { await mandar(dados, quero); if (mudancas === de) porMandar = false; return; } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e; // outro dispositivo gravou entretanto: lê outra vez e junta
      la.etag = '';
    }
  }
  throw new Error('Há vários dispositivos a gravar ao mesmo tempo. Volto a tentar já a seguir.');
}

// ---------- Quando sincroniza ----------
let aCorrer = null, outraVez = false;
export function sincronizar() {
  if (!ligado() || !navigator.onLine) return Promise.resolve();
  if (aCorrer) { outraVez = true; return aCorrer; }
  aCorrer = (async () => {
    try {
      await volta();
      Object.assign(local.sync, { ultima: Date.now(), erro: '' }); falhas = 0; criacoes = 0;
    } catch (e) {
      console.warn('sincronizar', e);
      if (e.status === 401 && trocarToken()) outraVez = true;
      else { local.sync.erro = e.message; tentarDepoisDe = Date.now() + Math.min(60000, CADA * 2 ** Math.min(5, falhas++)); }
    } finally {
      gravarLocal(); aCorrer = null; mudouSync.emitir();
      if (outraVez) { outraVez = false; depois(); }
    }
  })();
  return aCorrer;
}
const depois = adiar(sincronizar, SOSSEGO);

// Garante que se conhece o que os outros dispositivos fizeram até agora. Espera no máximo 'limite' ms: se o GitHub não responder, a
// app continua com o que tem.
export async function confirmarSync(limite = 4000) {
  if (!ligado() || (Date.now() - lidaEm < 1500 && !aCorrer)) return;
  await Promise.race([sincronizar(), dormir(limite)]);
}

// Ao sair da app, o que ainda não seguiu vai já, sem esperar pela resposta
function aSair() {
  if (!ligado() || !porMandar || !la?.dados || aCorrer) return;
  const dados = juntar(la.dados, estado), quero = texto(dados);
  if (quero !== texto(la.dados)) mandar(dados, quero, true).catch(() => { /* fica guardado aqui e segue da próxima vez */ });
}

export function iniciarSync(aviso = () => {}) {
  mudou.ouvir((origem) => { if (origem === 'sync') return; mudancas++; porMandar = true; if (ligado()) depois(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (porMandar) sincronizar(); return; } // em segundo plano, o telemóvel pode parar o temporizador
    tentarDepoisDe = 0; sincronizar();
  });
  addEventListener('online', () => { tentarDepoisDe = 0; sincronizar(); });
  addEventListener('pagehide', aSair);
  setInterval(() => { if (!document.hidden && Date.now() >= tentarDepoisDe) sincronizar(); }, CADA);
  const f = !ligado() && !local.sync.desligada && ligacaoDaForja();
  const primeira = f ? ligarSync(f.repo, f.token, 'forja').then(() => aviso('Esta conta passou a ser a mesma em todos os teus dispositivos.', 'bom')).catch((e) => console.warn('ligação da Forja', e)) : sincronizar();
  return primeira.finally(() => { tentou = true; mudouSync.emitir(); });
}

// ---------- Ligar e desligar ----------
export async function ligarSync(repo, token, de = 'token') {
  const antes = { ...local.sync };
  repo = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Escreve o repositório como utilizador/nome.');
  if (aCorrer) await aCorrer;
  local.sync = { ...antes, repo, token: token.trim(), ultima: 0, erro: '', de, desligada: false };
  esquecer();
  await sincronizar();
  if (local.sync.erro || !local.sync.ultima) {
    const e = local.sync.erro || 'Sem internet. Tenta outra vez quando houver rede.';
    local.sync = antes; esquecer(); gravarLocal(); mudouSync.emitir();
    throw new Error(e);
  }
  porLigacao('sync', local.sync);
}
// Desligada por ti, a app não volta a ligar-se sozinha pela Forja
export function desligarSync() { porLigacao('sync', { ...local.sync, repo: '', token: '', ultima: 0, erro: '', de: '', desligada: true }); esquecer(); mudouSync.emitir(); }
// Ligou-se ou desligou-se noutra janela deste browser
mudouLigacao.ouvir(async (qual) => { if (qual !== 'sync') return; if (aCorrer) await aCorrer; esquecer(); mudouSync.emitir(); sincronizar(); });
// O token expirou, mas na Forja já puseste outro
function trocarToken() {
  const f = local.sync.de === 'forja' && ligacaoDaForja();
  if (!f || f.token === local.sync.token) return false;
  porLigacao('sync', { ...local.sync, ...f }); esquecer();
  return true;
}

// ---------- Ligar outro dispositivo ----------
// A ligação leva o repositório e o token depois do #: essa parte do endereço nunca sai do browser. Se houver um servidor onde os outros dispositivos
// cheguem, leva também o endereço e a senha dele, e é assim que o bot passa a ver-se em todos. No outro dispositivo, a app tira-a logo do endereço (ver main.js).
export const ligacaoParaOutro = (s) => `${location.origin}${location.pathname}#ligar=${local.sync.repo}:${local.sync.token}${s ? `&servidor=${s.url}&senha=${s.chave}` : ''}`;
export function lerLigacao(t) {
  const m = String(t || '').trim().match(/(?:#ligar=|^)([\w.-]+\/[\w.-]+):([\w-]{20,})(?:&servidor=(https:\/\/[\w.:-]+)&senha=([\w-]{16,}))?$/);
  return m ? { repo: m[1], token: m[2], servidor: m[3] ? { url: m[3], chave: m[4] } : null } : null;
}
