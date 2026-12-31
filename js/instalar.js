// Instalar a app no dispositivo. O Chrome e o Edge avisam quando a página pode ser instalada, e deixam um botão nosso abrir a
// janela deles. Quando esse aviso não chega, mostra-se o caminho pelo menu do browser.
import { el, aviso, emissor, separada, solta, JANELA } from './util.js';
import { local, gravarLocal } from './loja.js';

export const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const mudouInstalar = emissor();
let convite = null; // o aviso do browser: cada um só serve uma vez

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); convite = e;
  if (local.instalada) { local.instalada = false; gravarLocal(); } // o browser só convida quando ela não está instalada
  mudouInstalar.emitir();
});
addEventListener('appinstalled', () => {
  convite = null; local.instalada = true; gravarLocal();
  aviso(solta() ? 'Instalada. A janela dela já se pode afixar na barra de tarefas.' : 'Futures Cockpit instalada. Abre-a pelo ícone.', 'bom'); mudouInstalar.emitir();
  try { sessionStorage.removeItem(JANELA); } catch { /* nada a fazer */ } // o Chrome passa esta janela para a da app instalada
});

export async function instalar(caixa) {
  if (!convite) return passos(caixa);
  const c = convite; convite = null;
  try {
    await c.prompt();
    if ((await c.userChoice).outcome === 'accepted') aviso('A instalar. O ícone aparece daqui a uns segundos.', 'bom');
  } catch (e) { console.warn('instalar', e); passos(caixa); }
  mudouInstalar.emitir();
}

function passos(caixa) {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua), android = /Android/.test(ua);
  const lista = ios ? ['Abre esta página no Safari.', 'Toca em Partilhar, o quadrado com a seta para cima.', 'Escolhe “Adicionar ao ecrã principal”.']
    : android ? ['Abre esta página no Chrome. Se a abriste dentro de outra app, toca em ⋮ e em “Abrir no Chrome”.', 'No Chrome, toca em ⋮, em cima à direita, e em “Instalar app” ou “Adicionar ao ecrã principal”.', 'Se aparecerem duas opções, escolhe “Instalar”. “Criar atalho” só põe um link.']
      : ['Abre esta página no Chrome ou no Edge.', 'Carrega no ícone de instalar, à direita na barra do endereço.'];
  // O aviso do browser pode chegar com esta caixa já aberta: aparece logo o botão direto
  const ja = el('button.cta', { hidden: true, onclick: () => { caixa.fechar(); instalar(caixa); } }, 'Instalar agora');
  const largar = mudouInstalar.ouvir(() => { ja.hidden = !convite; });
  const copiar = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname); aviso('Link copiado.', 'bom'); } catch { aviso('Não deu para copiar o link.', 'erro'); } return false; };
  caixa.abrir(ios || android ? 'Instalar no telemóvel' : 'Instalar no computador', [el('ol.passos', {}, ...lista.map((t) => el('li', {}, t))), ja], [['Copiar o link', copiar, 'simples'], ['Fechar']])
    .addEventListener('close', largar, { once: true });
}

// A app é uma página: a janela de uma app instalada é do Chrome onde se instalou, e as extensões dele leem o que cá está. Uma página não muda isso. Instalada num
// Chrome com uma pasta de dados só dela (--user-data-dir), não há extensões nem senhas de ninguém. São dois passos: um comando abre uma janela com essa pasta
// (?janela), e é lá dentro que se instala. Sem o segundo, ela não tem ícone próprio: ao afixá-la na barra de tarefas, o Windows punha lá o Chrome.
const pedido = new URLSearchParams(location.search);
try {
  if (pedido.has('janela')) sessionStorage.setItem(JANELA, '1');
  if (solta()) localStorage.setItem(JANELA, '1');
} catch { /* fica sem saber: só volta a mostrar a ajuda */ }
if (pedido.has('janela') || pedido.has('atalho')) history.replaceState(history.state, '', location.pathname + location.hash); // "atalho" é dos antigos, com os dados do Chrome
export const porSeparar = () => /Windows/.test(navigator.userAgent) && instalada() && !separada();
export const porInstalar = () => (instalada() ? solta() && !!convite : true);
export function separar(caixa) {
  const edge = /Edg\//.test(navigator.userAgent), nome = edge ? 'Edge' : 'Chrome';
  const comando = `${edge ? 'msedge' : 'chrome'} --user-data-dir="%LOCALAPPDATA%\\FuturesCockpit" --no-first-run --no-default-browser-check --app=${location.origin}${location.pathname}?janela`;
  caixa.abrir(`Separar a app do ${nome}`, [
    el('p.s', {}, `A app é uma página, e esta janela é do teu ${nome}: as tuas extensões podem ler o que aqui está. Instalada à parte, fica com dados só dela e sem extensões.`),
    el('ol.passos', {}, el('li', {}, 'Carrega em Copiar.'), el('li', {}, 'Tecla Windows + R, cola, e carrega em Enter.'), el('li', {}, 'Na janela que se abre, carrega em Instalar.')),
    el('p.s', {}, 'Começa com uma conta vazia: para teres lá a mesma, liga-a como outro dispositivo, em “A mesma conta em todo o lado”. Depois podes desinstalar esta, no menu ⋮.'),
    el('div.b-comandos', {}, el('pre', {}, comando)),
  ], [['Fechar'], ['Copiar', async () => { try { await navigator.clipboard.writeText(comando); aviso('Copiado. Agora Windows + R, e cola.', 'bom'); } catch { aviso('Copia tu o que está na caixa.'); } return false; }]]);
}

// Na janela aberta pelo comando, instalar é o que falta: propõe-se logo. Quem não quiser não volta a ver isto, e tem o botão em Conta.
export function lembrarInstalar(caixa) {
  const ver = () => {
    if (!solta() || !convite || local.semBarra || document.querySelector('dialog[open]')) return;
    caixa.abrir('Falta instalar a app', [el('p.s', {}, 'Fica com um ícone só dela, que podes afixar na barra de tarefas. A conta e as ligações que tens nesta janela continuam.')],
      [['Agora não', () => { local.semBarra = true; gravarLocal(); }, 'simples'], ['Instalar', () => { instalar(caixa); }]]);
  };
  mudouInstalar.ouvir(ver); ver();
}

// Barra no topo, no telemóvel, enquanto a app estiver aberta no browser. Fechada uma vez, não volta: fica o botão em Conta.
export function barraInstalar(raiz, caixa) {
  const icone = el('img', { src: 'icons/icon-192.png', alt: '' }); icone.width = icone.height = 36;
  raiz.append(icone, el('span', {}, el('b', {}, 'Instala a app'), el('small', {}, 'Ícone próprio, ecrã inteiro')),
    el('button.i-sim', { onclick: () => instalar(caixa) }, 'Instalar'),
    el('button.i-nao', { 'aria-label': 'Agora não', title: 'Agora não', onclick: () => { local.semBarra = true; gravarLocal(); ver(); } }, '×'));
  if (instalada() && !local.instalada) { local.instalada = true; gravarLocal(); }
  const ver = () => { raiz.hidden = instalada() || !!local.instalada || !!local.semBarra; };
  mudouInstalar.ouvir(ver); ver();
}
