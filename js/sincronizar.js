// Mantém o telemóvel e o PC iguais, com um ficheiro num repositório privado teu do GitHub (como na Forja).
// Vai lá o que está em `estado`: posições simuladas, favoritas e preferências. As ligações às corretoras não vão.
import { estado, local, gravarLocal, receber, juntar, completar, mudou } from './loja.js';
import { adiar, emissor } from './util.js';

const FICHEIRO = 'futurescockpit.json', FORJA = 'forja.local.v1';
export const mudouSync = emissor();
let aCorrer = null, outraVez = false;

export const ligado = () => !!(local.sync.repo && local.sync.token);

// A Forja está no mesmo site, por isso o browser deixa ler a ligação que lá fizeste. Só se usa se carregares no botão.
export function ligacaoDaForja() {
  try {
    const s = JSON.parse(localStorage.getItem(FORJA))?.sync;
    return s?.provider === 'repo' && s.token && s.repo ? { repo: s.repo, token: s.token } : null;
  } catch { return null; }
}

async function gh(metodo, corpo) {
  const { repo, token } = local.sync;
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/${FICHEIRO}`, {
    method: metodo, cache: 'no-store', body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (r.status === 404 && metodo === 'GET') return null;
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error('O token do GitHub não é válido ou já expirou.');
  if (r.status === 404 || r.status === 403) throw new Error('O token não tem acesso a esse repositório, ou o nome está errado.');
  throw Object.assign(new Error(`O GitHub respondeu com o erro ${r.status}.`), { status: r.status });
}
const para64 = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)).replace(/[\s\S]/g, (c) => c));
const de64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const texto = (e) => JSON.stringify(completar(e), null, 1);

async function volta() {
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const f = await gh('GET');
    const la = f ? JSON.parse(de64(f.content)) : null;
    if (la) receber(la);
    const quero = texto(la ? juntar(la, estado) : estado);
    if (la && texto(la) === quero) return;
    try { await gh('PUT', { message: 'FuturesCockpit', content: para64(quero), ...(f ? { sha: f.sha } : {}) }); return; } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e; // outro dispositivo gravou entretanto: lê outra vez e junta
    }
  }
}
export async function sincronizar() {
  if (!ligado() || !navigator.onLine) return;
  if (aCorrer) { outraVez = true; return aCorrer; }
  aCorrer = (async () => {
    try { await volta(); Object.assign(local.sync, { ultima: Date.now(), erro: '' }); } catch (e) { local.sync.erro = e.message; } finally {
      gravarLocal(); aCorrer = null; mudouSync.emitir();
      if (outraVez) { outraVez = false; setTimeout(sincronizar, 1500); }
    }
  })();
  return aCorrer;
}
export async function ligarSync(repo, token) {
  const antes = { ...local.sync };
  local.sync = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), token: token.trim(), ultima: 0, erro: '' };
  if (!/^[\w.-]+\/[\w.-]+$/.test(local.sync.repo)) { local.sync = antes; throw new Error('Escreve o repositório como utilizador/nome.'); }
  await sincronizar();
  if (local.sync.erro) { const e = local.sync.erro; local.sync = antes; gravarLocal(); mudouSync.emitir(); throw new Error(e); }
}
export function desligarSync() { local.sync = { repo: '', token: '', ultima: 0, erro: '' }; gravarLocal(); mudouSync.emitir(); }

const depois = adiar(sincronizar, 5000);
export function iniciarSync() {
  mudou.ouvir((origem) => { if (origem !== 'sync' && ligado()) depois(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => { if (!document.hidden) sincronizar(); }, 60000);
  sincronizar();
}
