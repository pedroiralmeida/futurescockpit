# Separar a app do Chrome: a ajuda que está em Conta, no Windows, e o comando que ela manda copiar. Uma vez só, no computador.
# O comando corre-se no PowerShell verdadeiro, se o houver (pwsh), com o que é do Windows a fingir: o registo, os atalhos e abrir ficheiros.
import json, os, re, shutil, subprocess, sys, tempfile
import base
from base import correr, ok
WINDOWS = '''(() => { const m = globalThis.matchMedia.bind(globalThis), ua = navigator.userAgent.replace(/\\([^)]*\\)/, '(Windows NT 10.0; Win64; x64)'); Object.defineProperty(navigator, 'userAgent', { get: () => ua });
  globalThis.matchMedia = (q) => (/display-mode/.test(q) ? { matches: /standalone/.test(q), addEventListener() {}, removeEventListener() {} } : m(q)); })()'''
A_FINGIR = r'''function New-Object { param($ComObject) $o = [pscustomobject]@{}; $o | Add-Member ScriptMethod CreateShortcut { param($f) $a = [pscustomobject]@{ Ficheiro = $f; TargetPath = ''; Arguments = ''; IconLocation = '' }; $a | Add-Member ScriptMethod Save { $global:feito = $this }; $a }; $o }
function Get-ItemProperty { param($Path, $ErrorAction) if ($Path -eq 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') { [pscustomobject]@{ '(default)' = 'C:\Program Files\Google\Chrome\Application\chrome.exe' } } }
function Invoke-WebRequest { param($Uri, $OutFile, [switch]$UseBasicParsing) $global:imagem = "$Uri > $OutFile" }
function Invoke-Item { param($p) $global:abriu = $p }
'''
base.QUAIS[:] = ['pc']

async def prova(e, p, url):
    T = 'janela: '
    async def antes(c): await c.add_init_script(WINDOWS)
    await e.abrir(p, url, antes=antes); pg = e.pg; conta = lambda: pg.evaluate("[...document.querySelectorAll('#conta h3')].map((x) => x.textContent)")
    await e.toque('button:text-is("Conta")', 600); ok(T + 'na app instalada no Windows, Conta tem a janela só da app', 'Janela só da app' in await conta(), await conta())
    await e.toque('#conta button:text-is("Separar")', 500); t = await e.txt('#caixa'); c = await pg.inner_text('#caixa pre'); await e.foto('janela')
    ok(T + 'diz porquê, os passos, e que a conta começa vazia', 'as tuas extensões podem ler' in t and 'Windows + R' in t and 'conta vazia' in t, t)
    ok(T + 'o comando não apaga nada além do ícone antigo da app, nem mexe em mais nada', re.findall(r'(?:Remove|Set|Stop|Start|Invoke|New)-\w+[^|;\n]*', c) and c.count('Remove-Item') == 1 and 'Remove-Item $icone' in c and 'Expression' not in c, c)
    if shutil.which('pwsh'):
        casa = os.path.join(tempfile.mkdtemp(), 'Nome Composto'); os.makedirs(os.path.join(casa, 'Desktop'))
        r = subprocess.run(['pwsh', '-NoProfile', '-NonInteractive', '-Command', '-'], input=A_FINGIR + c + '\n[pscustomobject]@{ feito = $feito; veio = $imagem; abriu = $abriu } | ConvertTo-Json -Depth 3\n', capture_output=True, text=True, env={**os.environ, 'HOME': casa, 'LOCALAPPDATA': casa, 'NO_COLOR': '1'}, timeout=90)
        m = re.search(r'\{.*\}', r.stdout, re.S); d = json.loads(m[0]) if m else {}; a = d.get('feito') or {}; pasta = casa + '\\FuturesCockpit'
        ok(T + 'o atalho abre o Chrome onde ele está, com uma pasta só da app e sem os botões', a.get('TargetPath') == r'C:\Program Files\Google\Chrome\Application\chrome.exe' and a.get('Arguments') == f'--user-data-dir="{pasta}" --no-first-run --no-default-browser-check --app={url}?janela', (a, r.stderr[:500]))
        ok(T + 'com o ícone da app, e abre-se logo', a.get('IconLocation') == pasta + '\\icon.ico' and d.get('veio') == f'{url}icons/icon.ico > {pasta}\\icon.ico' and a.get('Ficheiro') == os.path.join(casa, 'Desktop', 'Futures Cockpit.lnk') and d.get('abriu') == a.get('Ficheiro') and not r.stderr.strip(), (d, r.stderr[:500]))
    else: print('  sem PowerShell (pwsh), não se corre o comando')
    r = await pg.request.get(url + 'icons/icon.ico'); ok(T + 'o ícone existe', r.status == 200 and (await r.body())[:4] == b'\0\0\1\0', r.status)
    await pg.goto(url + '?janela'); await e.pronto(); await e.toque('button:text-is("Conta")', 600); ok(T + 'na janela separada já não o propõe, e o endereço fica limpo', 'Janela só da app' not in await conta() and 'janela' not in pg.url, (await conta(), pg.url))
    await e.fechar()

correr(prova)
