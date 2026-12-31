# Pôr o telemóvel igual ao PC com um código só: a conta e o bot. O servidor é o verdadeiro (pasta servidor/), o GitHub é a fingir, e a câmara do telemóvel também.
# Corre uma vez só (mete os dois). O código QR só se confere se houver opencv-python e zxing-cpp.
import asyncio, json, os, sys, tempfile
from playwright.async_api import async_playwright
import base
from base import Ecra, FOTOS, RAIZ, URL, falhas, ok, servir
from github import GitHub, REPO, TOKEN
if URL: print('só contra os ficheiros desta pasta'); sys.exit(0)
sys.path[:0] = [os.path.join(RAIZ, 'servidor'), os.path.join(RAIZ, 'servidor', 'testes')]
try:
    import servidor as S
    from aiohttp.test_utils import TestServer
except ImportError as x: print(f'sem as bibliotecas do servidor ({x.name}), não se prova'); sys.exit(0)

SENHA, FORA = 'senha-de-teste-0123456789abcdefg', 'https://vps.exemplo.ts.net'
LOCAL = "JSON.parse(localStorage['futurescockpit.local.v1'])"; J = '#caixa'
# A câmara dá uma imagem qualquer, e quem lê códigos lê o que a prova lhe puser à frente
CAMARA = """globalThis.__a_ver = 0; navigator.mediaDevices.getUserMedia = async (q) => { globalThis.__pediu = q; if (globalThis.__sem_camara) throw Object.assign(new Error('não'), { name: 'NotAllowedError' });
  const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d'); let n = 0; const t = setInterval(() => { g.fillStyle = `hsl(${n++ * 7} 40% 40%)`; g.fillRect(0, 0, 320, 320); }, 60);
  const f = c.captureStream(15), x = f.getTracks()[0], parar = x.stop.bind(x); globalThis.__a_ver++; x.stop = () => { clearInterval(t); globalThis.__a_ver--; parar(); }; return f; };
globalThis.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect(v) { if (v.readyState < 2) throw new Error('sem imagem'); return globalThis.__codigo ? [{ rawValue: globalThis.__codigo }] : []; } };"""

async def tudo():
    url = servir(); S.ORIGENS.append(url.rstrip('/')); d = S.Dados(tempfile.mkdtemp()); d.d['senha'] = S.resumo(SENHA); s = S.Servidor(d); srv = TestServer(s.app()); await srv.start_server(); casa = str(srv.make_url('')).rstrip('/'); gh = GitHub(); fora = {'chega': True}
    async def tailscale(r):
        if not fora['chega']: return await r.abort()
        await r.fulfill(response=await r.fetch(url=r.request.url.replace(FORA, casa)))
    async def com(c, *scripts):
        await c.route('https://api.github.com/**', gh); await c.route(FORA + '/**', tailscale); await c.grant_permissions(['clipboard-read', 'clipboard-write'])
        for x in scripts: await c.add_init_script(x)
    async with async_playwright() as p:
        A = Ecra('pc'); await A.abrir(p, url, antes=com, local={'sync': {'repo': REPO, 'token': TOKEN, 'calado': False}, 'servidor': {'url': casa, 'chave': SENHA}}); a = A.pg; ligacao = f'{url}#ligar={REPO}:{TOKEN}'
        # ---------- No PC, ainda sem o Tailscale no servidor ----------
        await A.ate("document.querySelector('#conta')?.textContent.includes('Sincronizado')"); await A.toque('#abrir-conta', 500); await A.ate("document.querySelector('#conta').innerText.includes('Ligado a')"); await A.toque('#conta button:has-text("Ligar outro dispositivo")', 900); t = await A.txt(J)
        ok('por localhost, e sem o Tailscale, diz porque é que o bot não vai, e o que correr', 'O bot não vai neste código' in t and 'instalar.sh --telemovel' in t and await a.input_value(J + ' input[aria-label="Ligação"]') == ligacao, t); await A.foto('telemovel-sem')
        await A.toque(J + ' button:text-is("Fechar")'); (d.f.parent / 'endereco').write_text(FORA + '\n')
        await A.toque('#conta button:has-text("Ligar outro dispositivo")', 1200); t, quer = await A.txt(J), f'{ligacao}&servidor={FORA}&senha={SENHA}'; ok('corrido o instalador, e sem reabrir a app, o código leva a conta e o bot', 'Leva a conta toda e o bot' in t and 'e ao teu servidor: não a mandes a ninguém' in t and await a.input_value(J + ' input[aria-label="Ligação"]') == quer, t); await A.foto('telemovel-codigo')
        try:
            import cv2, zxingcpp; x = zxingcpp.read_barcodes(cv2.imread(os.path.join(FOTOS, 'telemovel-codigo-pc.png'))); ok('e lê-se bem', [y.text for y in x] == [quer], [y.text for y in x])
        except ImportError: print('  (sem opencv-python e zxing-cpp: o código QR não se confere)')
        await A.toque(J + ' button:has-text("Copiar ligação")'); l = await a.evaluate('navigator.clipboard.readText()'); ok('copiar a ligação', l == quer, l); await A.toque(J + ' button:text-is("Fechar")')
        t = await A.txt('#conta'); ok('e o PC pode deixar a janela do ssh', 'Sem a janela do ssh com o Tailscale neste PC, chega-se lá por vps.exemplo.ts.net' in t, t); await a.evaluate("[...document.querySelectorAll('#conta .c-linha')].find(x => x.textContent.includes('Sem a janela')).scrollIntoView({ block: 'center' })"); await A.foto('telemovel-conta')
        # ---------- No telemóvel, sem nada ----------
        nada = {'sync': {'repo': '', 'token': '', 'calado': False}}; C = Ecra('tel'); await C.abrir(p, url, antes=lambda c: com(c, CAMARA), local=nada); c = C.pg; await C.ir('bot', 700); await C.toque('#bot button:text-is("Ler o código")', 900); t = await C.txt(J)
        ok('o telemóvel abre a câmara dentro da app', 'Aponta para o código' in t and await c.evaluate("__pediu.video.facingMode === 'environment' && document.querySelector('#caixa video').videoWidth === 320 && __a_ver === 1"), t); await C.foto('telemovel-camara')
        await c.evaluate("__codigo = 'https://exemplo.pt/ementa'"); await C.ate("document.querySelector('#caixa .o-erro').textContent.includes('não é o de')"); ok('um código de outra coisa não serve, e diz-se', 'não é o de “Ligar outro dispositivo”' in await C.txt(J + ' .o-erro'))
        await c.evaluate('l => { __codigo = l; }', quer); await C.ate("!document.querySelector('#caixa').open && !document.querySelector('#bot .b-topo')?.closest('[hidden]') && !!document.querySelector('#bot .sa-grande')?.textContent", segundos=30); t = await C.txt('#bot'); v = await c.evaluate(f"({{ s: {LOCAL}.sync, v: {LOCAL}.servidor, cam: __a_ver }})")
        ok('lido o código, fica com a conta e com o bot, sem escrever nada', 'Conta do bot, a fingir' in t and v['s']['repo'] == REPO and v['v']['url'] == FORA and v['v']['chave'] == SENHA, (t[:300], v)); ok('e a câmara desliga-se', v['cam'] == 0, v['cam']); await C.foto('telemovel-bot')
        await C.toque('#bot .b-topo button', 500); await C.toque(J + ' .d-fim .cta', 900); await A.ir('bot', 900); await A.ate("document.querySelector('#bot .b-topo button')?.textContent === 'Desligar'", segundos=15); ok('ligar o bot no telemóvel vê-se no PC', s.bot.d['ligado'] and 'Ligado' in await A.txt('#bot .b-estado') or 'A fazer' in await A.txt('#bot .b-estado'), await A.txt('#bot .b-estado'))
        # ---------- Outro telemóvel, já com a conta (pela Forja) e com o Tailscale desligado ----------
        await C.fechar(); forja = json.dumps(json.dumps({'sync': {'provider': 'repo', 'repo': REPO, 'token': TOKEN, 'path': 'forja-dados.json'}})); fora['chega'] = False
        D = Ecra('tel'); await D.abrir(p, url, antes=lambda c: com(c, CAMARA, f"if (!localStorage['forja.local.v1']) localStorage['forja.local.v1'] = {forja};"), local=nada); g = D.pg; await D.ate(LOCAL + '.sync.ultima > 0'); await g.evaluate('l => { __codigo = l; }', quer); await D.ir('bot', 700); await D.toque('#bot button:text-is("Ler o código")', 900)
        a_dizer = await D.ate("document.querySelector('#avisos')?.innerText || ''", lambda v: 'Falta o bot' in v, 30); v = await g.evaluate(LOCAL); ok('já com a conta, só lhe falta o bot; sem o Tailscale, diz isso, e a ligação fica guardada', 'Tailscale está ligado' in (a_dizer or '') and v['sync']['de'] == 'forja' and v['servidor']['url'] == FORA, (a_dizer, v['sync'].get('de'), v['servidor'])); t = await D.txt('#bot'); ok('a aba também o diz', 'Não consigo falar com o teu servidor' in t and 'Tailscale' in t, t); await D.foto('telemovel-sem-tailscale')
        fora['chega'] = True; ok('e assim que ele se liga, o bot aparece sozinho', await D.ate("(document.querySelector('#bot')?.innerText || '').includes('Conta do bot')", segundos=30), await D.txt('#bot'))
        await D.toque('#bot .b-topo button', 100); await D.toque(J + ' .d-fim button:first-child', 300)
        # ---------- Sem maneira de ler códigos, e sem deixar usar a câmara ----------
        await D.fechar(); E = Ecra('tel'); await E.abrir(p, url, antes=lambda c: com(c, 'delete globalThis.BarcodeDetector;'), local=nada); h = E.pg; await E.ir('bot', 700); await E.toque('#bot button:text-is("Ler o código")', 700); t = await E.txt(J); ok('um browser que não lê códigos pede a ligação', 'Ter aqui a mesma conta' in t and 'cola-a aqui' in t, t)
        await h.fill(J + ' input', quer); await E.toque(J + ' .d-fim .cta', 900); ok('e colada faz o mesmo', await E.ate("(document.querySelector('#bot')?.innerText || '').includes('Conta do bot')", segundos=30) and await h.evaluate(LOCAL + '.sync.repo') == REPO, await E.txt(J)); await E.fechar()
        F = Ecra('tel'); await F.abrir(p, url, antes=lambda c: com(c, CAMARA + 'globalThis.__sem_camara = true;'), local=nada); await F.ir('bot', 700); await F.toque('#bot button:text-is("Ler o código")', 900); t = await F.txt(J); ok('sem deixar usar a câmara, diz o que fazer', 'Falta deixares a app usar a câmara' in t, t); await F.toque(J + ' button:text-is("Colar a ligação")', 600); t = await F.txt(J); ok('e dali passa-se a colar', 'Ter aqui a mesma conta' in t, t)
        await F.toque(J + ' .d-fim button:text-is("Cancelar")', 300); await F.pg.evaluate("l => { location.hash = l.split('#')[1]; }", quer); await F.esperar(700); t = await F.txt(J); ok('aberta pelo endereço, pergunta antes, e diz que servidor é', 'repositório privado ' + REPO in t and 'passam a usar o servidor vps.exemplo.ts.net' in t and SENHA not in F.pg.url, (t, F.pg.url)); await F.toque(J + ' .d-fim .cta', 900); ok('e liga os dois', await F.ate("(document.querySelector('#bot')?.innerText || '').includes('Conta do bot')", segundos=30)); await F.fechar()
        # ---------- O PC deixa de precisar da janela do ssh ----------
        await A.ir('grafico', 300); await A.toque('#abrir-conta', 500); await A.toque('#conta .c-linha:has-text("Sem a janela do ssh") button', 1200); v = await a.evaluate(LOCAL + '.servidor'); t = await A.txt('#conta'); ok('o PC passa a chegar lá pelo Tailscale, sem escrever nada', v['url'] == FORA and v['chave'] == SENHA and 'Ligado a vps.exemplo.ts.net' in t and 'Sem a janela do ssh' not in t, (v, t[:400]))
        base.REDE += ('ERR_FAILED', 'net::'); ok('sem erros na consola', not A.maus(), A.maus()); await A.fechar()
    await srv.close(); print(f'{len(falhas)} falhas' if falhas else 'tudo certo'); raise SystemExit(1 if falhas else 0)
asyncio.run(tudo())
