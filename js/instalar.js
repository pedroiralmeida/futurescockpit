// Instalar a app no dispositivo. O Chrome e o Edge avisam quando a página pode ser instalada, e deixam um botão nosso abrir a
// janela deles. Quando esse aviso não chega, mostra-se o caminho pelo menu do browser.
import { el, aviso, emissor } from './util.js';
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
  aviso('Futures Cockpit instalada. Abre-a pelo ícone.', 'bom'); mudouInstalar.emitir();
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

// No Windows, a janela da app instalada traz no topo botões do Chrome (zoom, extensões, três pontos) que uma página não pode esconder.
// Uma janela aberta com a opção --app não os tem, com os mesmos dados. Essa opção só se dá num atalho, e o atalho cria-se à mão.
export const porAtalho = () => { try { return sessionStorage.getItem('fc.atalho') === '1'; } catch { return false; } };
if (new URLSearchParams(location.search).has('atalho')) {
  try { sessionStorage.setItem('fc.atalho', '1'); } catch { /* fica sem saber: só volta a mostrar a ajuda */ }
  history.replaceState(history.state, '', location.pathname + location.hash);
}
export const temBotoes = () => /Windows/.test(navigator.userAgent) && instalada() && !porAtalho();
export function tirarBotoes(caixa) {
  const edge = /Edg\//.test(navigator.userAgent), programa = edge ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const atalho = `"${programa}" --app=${location.origin}${location.pathname}?atalho`;
  const i = el('input', { type: 'text', readonly: true, value: atalho, 'aria-label': 'O que se cola no atalho', onfocus: () => i.select() });
  caixa.abrir('Janela só com a app', [
    el('p.s', {}, `São botões do ${edge ? 'Edge' : 'Chrome'}, e uma página não os consegue esconder. Aberta por um atalho destes, a janela não os tem. A conta é a mesma.`),
    el('ol.passos', {}, el('li', {}, 'Carrega em Copiar.'), el('li', {}, 'No ambiente de trabalho: botão direito, Novo, Atalho. Cola no campo e carrega em Seguinte.'), el('li', {}, 'Dá-lhe o nome Futures Cockpit e abre a app sempre por ele.')),
    el('div.campo', {}, el('div.entrada', {}, i)),
  ], [['Fechar'], ['Copiar', async () => { try { await navigator.clipboard.writeText(atalho); aviso('Copiado. Agora cola-o no atalho novo.', 'bom'); } catch { i.focus(); aviso('Copia tu o que está no campo.'); } return false; }]]);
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
