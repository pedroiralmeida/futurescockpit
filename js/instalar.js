// Instalar a app no dispositivo. O Chrome e o Edge avisam quando a página pode ser instalada, e deixam um botão nosso abrir a
// janela deles. Quando esse aviso não chega, mostra-se o caminho pelo menu do browser.
import { el, aviso, emissor, separada, JANELA } from './util.js';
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

// A app é uma página: a janela de uma app instalada é do Chrome, com os botões dele no topo, e as extensões dele leem o que cá está. Uma página não muda isso.
// Aberta com uma pasta de dados só dela (--user-data-dir) não tem extensões nem senhas do Chrome, e com --app não tem os botões. Estas opções só se dão num
// atalho, e quem o cria é o PowerShell, que sabe onde está o programa e a pasta de cada um.
const pedido = new URLSearchParams(location.search);
if (pedido.has('janela') || pedido.has('atalho')) { // "atalho" é dos que se criaram até à 1.11.3, que ainda usam os dados do Chrome
  try { if (pedido.has('janela')) sessionStorage.setItem(JANELA, '1'); } catch { /* fica sem saber: só volta a mostrar a ajuda */ }
  history.replaceState(history.state, '', location.pathname + location.hash);
}
export const porSeparar = () => /Windows/.test(navigator.userAgent) && instalada() && !separada();
const comando = (programa) => `$pasta = "$env:LOCALAPPDATA\\FuturesCockpit"; $app = "${location.origin}${location.pathname}"
$browser = "HKCU:", "HKLM:" | ForEach-Object { (Get-ItemProperty "$_\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${programa}" -ErrorAction SilentlyContinue)."(default)" } | Where-Object { $_ } | Select-Object -First 1
New-Item $pasta -ItemType Directory -Force | Out-Null
Invoke-WebRequest "$($app)icons/icon.ico" -OutFile "$pasta\\icon.ico" -UseBasicParsing
$icone = Join-Path ([Environment]::GetFolderPath("Desktop")) "Futures Cockpit.lnk"
Remove-Item $icone -ErrorAction SilentlyContinue
$atalho = (New-Object -ComObject WScript.Shell).CreateShortcut("$icone")
$atalho.TargetPath = "$browser"
$atalho.Arguments = "--user-data-dir=""$pasta"" --no-first-run --no-default-browser-check --app=$($app)?janela"
$atalho.IconLocation = "$pasta\\icon.ico"
$atalho.Save(); Invoke-Item $icone`;
export function separar(caixa) {
  const edge = /Edg\//.test(navigator.userAgent), nome = edge ? 'Edge' : 'Chrome', texto = comando(edge ? 'msedge.exe' : 'chrome.exe');
  caixa.abrir(`Separar a app do ${nome}`, [
    el('p.s', {}, `A app é uma página, e esta janela é do teu ${nome}: tem os botões dele, e as tuas extensões podem ler o que aqui está. Com um atalho próprio, fica numa janela só dela, sem botões nem extensões.`),
    el('ol.passos', {}, el('li', {}, 'Carrega em Copiar.'), el('li', {}, 'Tecla Windows + R, escreve powershell e carrega em Enter.'), el('li', {}, 'Cola lá, carrega em Enter, e a janela nova abre-se.')),
    el('p.s', {}, 'O ícone fica no ambiente de trabalho, no lugar do que lá estiver com este nome. A janela nova começa com uma conta vazia: para teres lá a mesma, liga-a como outro dispositivo, em “A mesma conta em todo o lado”.'),
    el('div.b-comandos.curto', { tabindex: '0', 'aria-label': 'O que se cola no PowerShell' }, el('pre', {}, texto)),
  ], [['Fechar'], ['Copiar', async () => { try { await navigator.clipboard.writeText(texto); aviso('Copiado. Agora cola-o no PowerShell.', 'bom'); } catch { aviso('Copia tu o que está na caixa.'); } return false; }]]);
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
