// Versões novas da app. O browser só as procura quando se abre uma página, e uma janela que ficasse aberta o dia todo no computador
// parava na versão antiga. Por isso a app procura-as também quando se volta a ela e de dez em dez minutos, e troca sozinha se não se
// estiver a meio de nada. A meio de alguma coisa, aparece um aviso com o botão para atualizar.
import { $, el } from './util.js';

const CADA = 600000, sw = location.protocol === 'https:' ? navigator.serviceWorker : undefined;
let reg = null, ha = false, aMeio = () => false, ultima = 0, minha = '';
export let vista = 0; // quando se procurou pela última vez, com resposta

const recarregar = () => location.reload();
function tentar() {
  if (!ha) return;
  if (!aMeio()) return recarregar();
  if ($('.nova-versao')) return;
  $('#avisos')?.append(el('div.aviso.nova-versao', { role: 'status' }, 'Há uma versão nova da app.', el('button', { type: 'button', onclick: recarregar }, 'Atualizar')));
}

// O service worker é que tem os ficheiros guardados: pergunta-se-lhe de que versão são. Se já não forem os desta página, falta recarregar.
const perguntar = (o) => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(String(e.data)); setTimeout(ok, 2000, ''); sw.controller.postMessage(o, [c.port2]); });
async function comparar() {
  if (!sw?.controller || ha) return;
  const la = await perguntar('versao');
  if (!la || la === minha) return;
  // Só se recarrega uma vez por cada versão: se não resolver, não se fica a recarregar para sempre
  try { if (sessionStorage.getItem('fc.versao') === la) return; sessionStorage.setItem('fc.versao', la); } catch { return; }
  ha = true; tentar();
}

// Procura agora. Devolve 'nova', 'igual', 'erro' (sem rede) ou 'sem' (este browser não guarda a app, basta recarregar).
// aMao: foi quem usa a app que carregou no botão. Se a mais nova não tinha aberto e se está na anterior, experimenta-se outra vez.
export async function procurar(aMao = false) {
  if (!reg) return 'sem';
  ultima = Date.now();
  try { await reg.update(); } catch { return 'erro'; }
  vista = Date.now();
  const w = reg.installing || reg.waiting;
  if (!w) return ha || (aMao && sw.controller && (await perguntar('insistir')) === 'sim') ? 'nova' : 'igual';
  // Está a guardar os ficheiros novos. Já guardados, o browser às vezes demora a passar para eles, se o service worker antigo ainda estiver ocupado: ao
  // recarregar, passa.
  await new Promise((ok) => { const ver = () => { if (['activated', 'redundant'].includes(w.state)) ok(); else if (w.state === 'installed') setTimeout(ok, 5000); }; w.addEventListener('statechange', ver); setTimeout(ok, 60000); ver(); });
  return ['installed', 'activating', 'activated'].includes(w.state) ? 'nova' : 'erro';
}

// Esta versão abriu e já está a vigiar as posições: se a próxima não abrir, é a esta que se volta (ver sw.js)
export const abriu = () => { sw?.ready.then((r) => r.active?.postMessage(`abriu ${minha}`)); };

export function iniciarAtualizacoes(versao, ocupado) {
  aMeio = ocupado; minha = `futurescockpit-v${versao}`;
  if (!sw) return;
  let tinha = !!sw.controller; // na primeira vez que se abre a app não há versão antiga para trocar
  sw.addEventListener('controllerchange', () => { if (!tinha) { tinha = true; return; } ha = true; tentar(); });
  sw.register('sw.js').then((r) => { reg = r; vista = Date.now(); }).catch((e) => console.warn(e));
  sw.ready.then((r) => { r.active?.postMessage('conferir'); comparar(); });
  const voltar = () => { if (document.hidden) return; tentar(); if (Date.now() - ultima > 60000) procurar().then(comparar); };
  document.addEventListener('visibilitychange', voltar); addEventListener('focus', voltar);
  setInterval(() => procurar().then(comparar), CADA);
  setInterval(tentar, 15000); // já se acabou o que se estava a fazer?
}
