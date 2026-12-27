# A app passa sozinha à versão nova, mesmo aberta. Se estiver uma ordem a meio, avisa em vez de recarregar. Uma vez só, no computador.
import asyncio, functools, http.server, os, re, shutil, ssl, subprocess, tempfile, threading
from playwright.async_api import async_playwright
from base import RAIZ, FOTOS, falhas, ok, LOCAL

PASTA = os.path.join(tempfile.mkdtemp(), 'futurescockpit')
def por(v):
    """Publica uma cópia da app com outro número de versão"""
    shutil.rmtree(PASTA, ignore_errors=True); shutil.copytree(RAIZ, PASTA, ignore=shutil.ignore_patterns('.git', 'servidor', 'testes', 'node_modules'))
    for f, a in (('js/main.js', "const VERSAO = '"), ('sw.js', "const VERSAO = 'futurescockpit-v")):
        p = os.path.join(PASTA, f); s = open(p).read(); s = re.sub(re.escape(a) + r'[\d.]+', a + v, s, count=1); open(p, 'w').write(s)

class S(http.server.SimpleHTTPRequestHandler):
    def end_headers(self): self.send_header('Cache-Control', 'max-age=600'); super().end_headers() # como no GitHub Pages
    def log_message(self, *a): pass

async def tudo():
    por('9.0.0'); srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(S, directory=os.path.dirname(PASTA))); url = f'https://localhost:{srv.server_address[1]}/futurescockpit/'
    # A app só se guarda no dispositivo por https: um certificado feito agora, que só serve para isto
    chave, cert = [os.path.join(tempfile.mkdtemp(), x) for x in ('chave.pem', 'cert.pem')]; subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', chave, '-out', cert, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], check=True, capture_output=True)
    s = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); s.load_cert_chain(cert, chave); srv.socket = s.wrap_socket(srv.socket, server_side=True); threading.Thread(target=srv.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY'); b = await p.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'), args=['--no-sandbox', '--ignore-certificate-errors'], proxy={'server': px, 'bypass': 'localhost,127.0.0.1'} if px else None)
        c = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='pt-PT', ignore_https_errors=True); await c.add_init_script(f"if (!localStorage['{LOCAL}']) localStorage['{LOCAL}'] = '{{\"semBarra\":true,\"sync\":{{\"calado\":true}}}}';"); cargas, erros = [], []
        def nova():
            async def f(): pg = await c.new_page(); pg.on('domcontentloaded', lambda *_: cargas.append(1)); pg.on('pageerror', lambda e: erros.append(str(e)[:300])); await pg.goto(url); return pg
            return f()
        async def ate(f, s=25):
            for _ in range(s * 4):
                try:
                    if await f(): return True
                except Exception: pass # a página está a recarregar
                await asyncio.sleep(.25)
            return False
        pg = await nova(); await pg.evaluate('navigator.serviceWorker.ready.then(() => 1)'); await pg.wait_for_timeout(3000)
        correr = lambda: pg.evaluate("[...document.querySelectorAll('#conta h3')].map(x => x.textContent.match(/^Versão ([\\d.]+)/)?.[1]).find(Boolean) || ''")
        conta = lambda: pg.evaluate("document.querySelector('#abrir-conta').click()")
        async def versao(v): return await pg.evaluate("document.readyState") == 'complete' and re.search(r"const VERSAO = '([^']+)", await pg.evaluate("fetch('js/main.js').then(r => r.text())"))[1] == v
        async def voltar_a_janela(): await pg.evaluate("(() => { const r = Date.now; Date.now = () => r() + 70000; dispatchEvent(new Event('focus')); })()") # passou mais de um minuto
        ok('a primeira vez abre sem recarregar', len(cargas) == 1 and await versao('9.0.0'), cargas); await conta(); await pg.wait_for_timeout(500); ok('Conta mostra a versão', await correr() == '9.0.0', await correr()); await pg.screenshot(path=os.path.join(FOTOS, 'atualizar.png'))
        await pg.click('#conta button:has-text("Atualizar")'); await pg.wait_for_timeout(1500); ok('sem versão nova, diz que está em dia, e não recarrega', 'mais recente, a 9.0.0' in await pg.inner_text('#avisos') and len(cargas) == 1, await pg.inner_text('#avisos')); await conta()
        por('9.0.1'); await voltar_a_janela(); ok('ao voltar à janela passa sozinha à versão nova', await ate(lambda: versao('9.0.1')) and len(cargas) == 2, cargas); await pg.wait_for_timeout(2500); await conta(); await pg.wait_for_timeout(400); ok('  e é mesmo o código novo que está a correr', await correr() == '9.0.1', await correr()); await conta()
        n = len(cargas); await pg.fill('#ordem input[aria-label="Valor da posição"]', '250'); await pg.evaluate('document.activeElement.blur()'); por('9.0.2'); await voltar_a_janela(); v = await ate(lambda: pg.locator('.nova-versao').is_visible())
        ok('com uma ordem a meio, avisa e não recarrega', v and len(cargas) == n and await pg.input_value('#ordem input[aria-label="Valor da posição"]') == '250', cargas); await pg.click('.nova-versao button'); ok('  e o botão do aviso atualiza', await ate(lambda: versao('9.0.2')) and len(cargas) == n + 1, cargas); await pg.wait_for_timeout(2500)
        n = len(cargas); por('9.0.3'); await conta(); await pg.wait_for_timeout(400); await pg.click('#conta button:has-text("Atualizar")'); v = await ate(lambda: versao('9.0.3')); await pg.wait_for_timeout(3000); ok('pelo botão em Conta, a recarregar uma vez só', v and len(cargas) == n + 1, (cargas, n))
        await pg.close(); por('9.0.4'); cargas.clear(); pg = await nova(); ok('ao abrir a app, troca sozinha em segundos', await ate(lambda: versao('9.0.4')), cargas); await pg.wait_for_timeout(2500)
        srv.shutdown(); srv.server_close(); await conta(); await pg.wait_for_timeout(400); await pg.click('#conta button:has-text("Atualizar")'); await pg.wait_for_timeout(2500); t = await pg.inner_text('#avisos'); ok('sem rede, diz que não conseguiu procurar', 'Não consegui procurar' in t, t)
        ok('sem erros', not erros, erros); await b.close()
    shutil.rmtree(os.path.dirname(PASTA), ignore_errors=True); print(f'{len(falhas)} falhas' if falhas else 'tudo certo'); raise SystemExit(1 if falhas else 0)
asyncio.run(tudo())
