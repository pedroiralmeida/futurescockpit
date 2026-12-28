# A app passa sozinha à versão nova, mesmo aberta. Se estiver uma ordem a meio, avisa em vez de recarregar. Se a versão nova não abrir, volta à
# anterior. Uma vez só, no computador.
import asyncio, functools, http.server, json, os, re, shutil, ssl, subprocess, tempfile, threading, time
from playwright.async_api import async_playwright
from base import RAIZ, FOTOS, falhas, ok, posicao, ESTADO, LOCAL

PASTA = os.path.join(tempfile.mkdtemp(), 'futurescockpit')
def por(v, muda=lambda: None):
    """Publica uma cópia da app com outro número de versão. muda() mexe nos ficheiros já publicados."""
    shutil.rmtree(PASTA, ignore_errors=True); shutil.copytree(RAIZ, PASTA, ignore=shutil.ignore_patterns('.git', 'servidor', 'testes', 'node_modules'))
    for f, a in (('js/main.js', "const VERSAO = '"), ('sw.js', "const VERSAO = 'futurescockpit-v")):
        p = os.path.join(PASTA, f); s = open(p).read(); s = re.sub(re.escape(a) + r'[\d.]+', a + v, s, count=1); open(p, 'w').write(s)
    muda()
def trocar(f, de, para):
    p = os.path.join(PASTA, f); s = open(p).read(); assert de in s, (f, de); open(p, 'w').write(s.replace(de, para, 1))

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
        # com localStorage.lento, a app demora mais a dar-se por perdida: dá tempo a que a correção entre primeiro
        await c.add_init_script("(() => { const f = window.setTimeout; window.setTimeout = (g, ms, ...a) => f(g, ms === 4000 && localStorage.lento ? 14000 : ms, ...a); })()")
        def nova():
            async def f(): pg = await c.new_page(); pg.on('domcontentloaded', lambda *_: cargas.append(1)); pg.on('pageerror', lambda e: erros.append(str(e)[:300])); await pg.goto(url); return pg
            return f()
        async def ate(f, s=25, cada=.25):
            for _ in range(int(s / cada)):
                try:
                    if await f(): return True
                except Exception: pass # a página está a recarregar
                await asyncio.sleep(cada)
            return False
        pg = await nova(); await pg.evaluate('navigator.serviceWorker.ready.then(() => 1)'); await pg.wait_for_timeout(3000)
        correr = lambda: pg.evaluate("[...document.querySelectorAll('#conta h3')].map(x => x.textContent.match(/^Versão ([\\d.]+)/)?.[1]).find(Boolean) || ''")
        conta = lambda: pg.evaluate("document.querySelector('#abrir-conta').click()")
        async def versao(v): return await pg.evaluate("document.readyState") == 'complete' and re.search(r"const VERSAO = '([^']+)", await pg.evaluate("fetch('js/main.js').then(r => r.text())"))[1] == v
        async def recarregou(k): # espera que recarregue, e confirma que foi uma vez só
            async def ja(): return len(cargas) >= k
            await ate(ja); await pg.wait_for_timeout(2500); return len(cargas) == k
        # Perguntar sem parar não deixa sossegar o service worker antigo, e o Chrome só passa ao novo quando ele para
        async def chega(v): return await ate(lambda: versao(v), 60, 2)
        async def voltar_a_janela(): await pg.evaluate("(() => { const r = Date.now; Date.now = () => r() + 70000; dispatchEvent(new Event('focus')); })()") # passou mais de um minuto
        ok('a primeira vez abre sem recarregar', len(cargas) == 1 and await versao('9.0.0'), cargas); await conta(); await pg.wait_for_timeout(500); ok('Conta mostra a versão', await correr() == '9.0.0', await correr()); await pg.screenshot(path=os.path.join(FOTOS, 'atualizar.png'))
        await pg.click('#conta button:has-text("Atualizar")'); await ate(lambda: pg.evaluate("/mais recente/.test(document.querySelector('#avisos').textContent)"), 10); ok('sem versão nova, diz que está em dia, e não recarrega', 'mais recente, a 9.0.0' in await pg.inner_text('#avisos') and len(cargas) == 1, await pg.inner_text('#avisos')); await conta()
        por('9.0.1'); await voltar_a_janela(); ok('ao voltar à janela passa sozinha à versão nova', await chega('9.0.1') and await recarregou(2), cargas); await conta(); await pg.wait_for_timeout(400); ok('  e é mesmo o código novo que está a correr', await correr() == '9.0.1', await correr()); await conta()
        n = len(cargas); await pg.fill('#ordem input[aria-label="Valor da posição"]', '250'); await pg.evaluate('document.activeElement.blur()'); por('9.0.2'); await voltar_a_janela(); v = await ate(lambda: pg.locator('.nova-versao').is_visible())
        ok('com uma ordem a meio, avisa e não recarrega', v and len(cargas) == n and await pg.input_value('#ordem input[aria-label="Valor da posição"]') == '250', cargas); await pg.click('.nova-versao button'); ok('  e o botão do aviso atualiza', await chega('9.0.2') and await recarregou(n + 1), cargas)
        n = len(cargas); por('9.0.3'); await conta(); await pg.wait_for_timeout(400); await pg.click('#conta button:has-text("Atualizar")'); v = await chega('9.0.3'); ok('pelo botão em Conta, a recarregar uma vez só', v and await recarregou(n + 1), (cargas, n))
        await pg.close(); por('9.0.4'); cargas.clear(); pg = await nova(); ok('ao abrir a app, troca sozinha em segundos', await chega('9.0.4'), cargas); await pg.wait_for_timeout(2500)
        # ---------- Uma versão que não abre ----------
        a = int(time.time() * 1000); await pg.evaluate("t => localStorage.setItem(t[0], t[1])", [ESTADO, json.dumps({'v': 1, 'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': {'p1': posicao('p1', 'BTC', 'long', 'kraken', 3, 300, 50000, a, stop=20000)}, 'ordens': {}, 'visto': a}})])
        await pg.reload(); await pg.wait_for_timeout(7000); n = len(cargas); erros.clear(); viva = lambda: pg.evaluate("document.documentElement.dataset.pronta === '1' && document.querySelectorAll('#posicoes .pos').length === 1")
        # Quem vem de uma versão que ainda não tomava nota da última que abriu também tem para onde voltar
        estraga = lambda: trocar('js/pegas.js', "from './util.js'", "from './util.js'; import { naoExiste } from './util.js'"); await pg.evaluate("caches.delete('futurescockpit-notas')"); por('9.0.5', estraga); await voltar_a_janela(); await pg.wait_for_timeout(16000)
        w = await viva() and await versao('9.0.4'); ok('uma versão nova que não abre, vinda de uma sem notas: volta à anterior', w and len(cargas) - n <= 4, (await versao('9.0.4'), len(cargas) - n)); por('9.0.6'); await voltar_a_janela(); await chega('9.0.6'); await ate(viva); await pg.wait_for_timeout(7000); n = len(cargas); erros.clear()
        por('9.1.0', lambda: trocar('js/pegas.js', "from './util.js'", "from './util.js'; import { naoExiste } from './util.js'")); await voltar_a_janela(); v = await ate(lambda: pg.evaluate("performance.now() < 9000 && document.documentElement.dataset.pronta === '1' && !!sessionStorage['fc.versao'] || false"), 5); await pg.wait_for_timeout(14000)
        w = await viva() and await versao('9.0.6'); ok('uma versão nova que não abre: volta sozinha à anterior, com as posições à vista', w and len(cargas) - n <= 4, (await versao('9.0.6'), len(cargas) - n, await pg.evaluate("document.body.innerText.slice(0, 300)")))
        n = len(cargas); await voltar_a_janela(); await pg.wait_for_timeout(5000); await pg.reload(); await pg.wait_for_timeout(4000); ok('  e fica nela, sem andar para a frente e para trás', await viva() and await versao('9.0.6') and len(cargas) - n == 1, len(cargas) - n); erros.clear()
        por('9.1.1'); await voltar_a_janela(); ok('  até sair uma que abra', await chega('9.1.1') and await ate(viva)); await pg.wait_for_timeout(4500)
        # A correção chega enquanto a página estragada ainda está a falhar: a culpa não é dela, e não se pode ficar preso na anterior
        await pg.evaluate("localStorage.lento = '1'"); por('9.1.15', lambda: trocar('js/pegas.js', "from './util.js'", "from './util.js'; import { naoExiste } from './util.js'")); await voltar_a_janela()
        v = await ate(lambda: pg.evaluate("sessionStorage['fc.arranque'] === '1' && document.readyState === 'complete' && performance.now() < 5000"), 45, .1); por('9.1.16'); await pg.evaluate("navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => 1)")
        ok('a correção entra com a outra ainda a falhar: fica-se com ela', v and await chega('9.1.16') and await ate(viva) and await versao('9.1.16'), (v, await pg.evaluate("caches.open('futurescockpit-notas').then((c) => c.match('notas')).then((r) => r.text())"))); await pg.evaluate("localStorage.removeItem('lento')"); await pg.wait_for_timeout(4500); erros.clear()
        # Recuou-se de uma versão que afinal abre (o dispositivo estava muito lento, por exemplo): o botão em Conta dá-lhe outra oportunidade
        por('9.1.17'); await voltar_a_janela(); await chega('9.1.17'); await ate(viva); await pg.evaluate("caches.open('futurescockpit-notas').then((c) => c.put('notas', new Response(JSON.stringify({ boa: 'futurescockpit-v9.1.16', recuou: 'futurescockpit-v9.1.17' }))))")
        for w in c.service_workers: await w.evaluate("notas = null")
        await pg.reload(); await ate(viva); a1 = await versao('9.1.16'); await pg.wait_for_timeout(3500); await conta(); await pg.wait_for_timeout(400); await pg.click('#conta button:has-text("Atualizar")'); ok('o botão Atualizar dá outra oportunidade à versão de que se recuou', a1 and await chega('9.1.17') and await ate(viva), a1); await pg.wait_for_timeout(4500)
        # Meia publicação: o sw.js já é o novo, mas o main.js ainda é o antigo
        velho = open(os.path.join(PASTA, 'js/main.js')).read(); por('9.1.20', lambda: open(os.path.join(PASTA, 'js/main.js'), 'w').write(velho)); await voltar_a_janela(); await pg.wait_for_timeout(4000); ok('uma publicação a meio não se instala', await versao('9.1.17') and await viva())
        por('9.1.20'); await voltar_a_janela(); ok('  e quando fica inteira, entra', await chega('9.1.20') and await ate(viva)); await pg.wait_for_timeout(4500)
        # A Forja, no mesmo site, apaga as caches todas quando se atualiza
        await pg.evaluate("caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))"); await pg.reload(); ok('sem nada guardado, abre na mesma', await ate(viva)); await pg.wait_for_timeout(4000); n = await pg.evaluate("caches.open('futurescockpit-v9.1.20').then((c) => c.keys()).then((k) => k.length)"); ok('  e volta a guardar tudo', n > 40, n); ok('sem erros depois disto', not erros, erros)
        srv.shutdown(); srv.server_close(); await conta(); await pg.wait_for_timeout(400); await pg.click('#conta button:has-text("Atualizar")'); await pg.wait_for_timeout(2500); t = await pg.inner_text('#avisos'); ok('sem rede, diz que não conseguiu procurar', 'Não consegui procurar' in t, t)
        ok('sem erros', not erros, erros); await b.close()
    shutil.rmtree(os.path.dirname(PASTA), ignore_errors=True); print(f'{len(falhas)} falhas' if falhas else 'tudo certo'); raise SystemExit(1 if falhas else 0)
asyncio.run(tudo())
