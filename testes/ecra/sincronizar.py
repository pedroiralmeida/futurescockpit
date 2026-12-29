# A mesma conta em todo o lado: um browser, a app do PC e o telemóvel ao mesmo tempo, com um GitHub a fingir pelo meio.
# Corre uma vez só (mete os três). O código QR só se confere se houver opencv-python e zxing-cpp.
import asyncio, base64, gzip, hashlib, json, os, re
from playwright.async_api import async_playwright
import base
from base import Ecra, FOTOS, URL, falhas, ok, servir

TOKEN, REPO = 'github_pat_TESTE' + '0' * 60, 'alguem/dados'
bs = lambda t: t if isinstance(t, bytes) else t.encode() # o que está guardado, em bytes
sha = lambda t: hashlib.sha1(bs(t)).hexdigest()
CAB = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'ETag'}

class GitHub:
    """O que a app usa da API do GitHub: ler e gravar um ficheiro num ramo, e criar esse ramo"""
    def __init__(self): self.ramos, self.trees, self.commits, self.log = {'main': {'forja-dados.json': '{"forja":1}'}}, {}, {}, []; self.publico = self.cai = self.grande = False
    async def __call__(self, rota):
        r = rota.request; u, m = r.url.split('api.github.com')[1], r.method
        async def da(st, j=None, h={}): await rota.fulfill(status=st, headers={**CAB, **h}, json=j if j is not None else {})
        if m == 'OPTIONS': return await rota.fulfill(status=204, headers=CAB)
        if self.cai: return await rota.abort()
        if r.headers.get('authorization') != 'Bearer ' + TOKEN: return await da(401)
        if not u.startswith('/repos/' + REPO): return await da(404)
        c, corpo = u[len('/repos/' + REPO):], r.post_data_json if r.post_data else None; self.log.append((m, c.split('?')[0]))
        if c == '': return await da(200, {'private': not self.publico, 'default_branch': 'main'})
        if c == '/git/trees': s = sha(json.dumps(corpo)); self.trees[s] = corpo['tree'][0]['content']; return await da(201, {'sha': s})
        if c == '/git/commits': s = sha('c' + corpo['tree']); self.commits[s] = self.trees[corpo['tree']]; return await da(201, {'sha': s})
        if c == '/git/refs':
            n = corpo['ref'].replace('refs/heads/', '')
            if n in self.ramos: return await da(422, {'message': 'Reference already exists'})
            self.ramos[n] = {'futurescockpit.json': self.commits[corpo['sha']]}; return await da(201, {'ref': corpo['ref']})
        if c.startswith('/git/blobs/'):
            t = next((t for f in self.ramos.values() for t in f.values() if sha(t) == c.split('/')[-1]), None)
            return await (da(200, {'content': base64.b64encode(bs(t)).decode(), 'encoding': 'base64'}) if t else da(404))
        x = re.match(r'/contents/([^?]+)(?:\?ref=(\w+))?$', c); f, ref = x[1], x[2] or (corpo or {}).get('branch') or 'main'
        if ref not in self.ramos: return await da(404, {'message': 'No commit found for the ref'})
        R = self.ramos[ref]
        if m == 'GET':
            if f not in R: return await da(404)
            t = R[f]; e = f'"{sha(t)}"'
            if r.headers.get('if-none-match') == e: return await rota.fulfill(status=304, headers={**CAB, 'etag': e})
            return await da(200, {'sha': sha(t), 'size': len(t), 'encoding': 'none' if self.grande else 'base64', 'content': '' if self.grande else base64.encodebytes(bs(t)).decode()}, {'etag': e})
        if f in R and corpo.get('sha') != sha(R[f]): return await da(409, {'message': 'does not match'})
        R[f] = base64.b64decode(corpo['content']); await da(200, {'content': {'sha': sha(R[f])}, 'commit': {'sha': 'x'}})

EST = "JSON.parse(localStorage['futurescockpit.estado.v1'] || '{}')"; SYNC = "JSON.parse(localStorage['futurescockpit.local.v1']).sync"
ABERTAS = f"Object.values({EST}.sim?.posicoes || {{}}).filter(x => x.estado === 'aberta').map(x => [x.id, x.moeda, +x.qtd.toFixed(6), x.stop, x.eventos.length])"
ORDENS = f"Object.values({EST}.sim?.ordens || {{}}).filter(x => ['pendente', 'fecho'].includes(x.estado)).length"

async def tudo():
    url = URL or servir(); gh = GitHub(); forja = {'sync': {'provider': 'repo', 'repo': REPO, 'token': TOKEN, 'path': 'forja-dados.json'}}
    async with async_playwright() as p:
        A, B, C = Ecra('pc'), Ecra('pc'), Ecra('tel') # A: um browser sem nada ligado. B e C: já têm a Forja ligada, no PC e no telemóvel
        async def sem(c): await c.route('https://api.github.com/**', gh)
        async def com(c): await sem(c); await c.grant_permissions(['clipboard-read', 'clipboard-write']); await c.add_init_script(f"if (!localStorage['forja.local.v1']) localStorage['forja.local.v1'] = {json.dumps(json.dumps(forja))};")
        nada = {'sync': {'repo': '', 'token': '', 'calado': False}}
        await A.abrir(p, url, antes=sem, local=nada); a = A.pg
        ok('sem ligação, avisa que a conta só existe neste browser', 'só existe neste browser' in await A.txt('.p-nota'), await A.txt('.p-nota'))
        px = await A.px(); await a.fill('#ordem input[aria-label="Valor da posição"]', '500'); await a.fill('#ordem input[aria-label="Preço do stop"]', str(round(px * .95))); await A.ate("!document.querySelector('#ordem .cta').disabled", segundos=20); await A.toque('#ordem .cta')
        pa = await A.ate(ABERTAS); ok('abre uma posição no browser', pa and len(pa) == 1, pa)
        for m in (1.02, 1.04):
            await A.toque('.p-fechar'); await A.toque('#caixa button:has-text("A limite")'); await A.toque('#caixa .seg button:has-text("50 %")'); await a.fill('#caixa input[aria-label="Preço da ordem"]', str(round(px * m))); await A.toque('#caixa .d-fim .cta', 500)
        ok('com duas ordens de fecho', await a.evaluate(ORDENS) == 2); ok('e nada foi para o GitHub', not gh.log, gh.log)
        await asyncio.gather(B.abrir(p, url, antes=com, local=nada), C.abrir(p, url, antes=com, local=nada)); b, c = B.pg, C.pg
        ok('os que têm a Forja ligada ligam-se sozinhos', [await x.evaluate(SYNC + '.de') for x in (b, c)] == ['forja'] * 2, await b.evaluate(SYNC)); ok('sem tocar no ficheiro da Forja, num ramo à parte', gh.ramos['main'] == {'forja-dados.json': '{"forja":1}'} and list(gh.ramos.get('futurescockpit', {})) == ['futurescockpit.json'], list(gh.ramos))
        # Ligar o browser com a ligação que a app dá
        await B.toque('#abrir-conta'); await B.toque('#conta button:has-text("Ligar outro dispositivo")', 900); await B.foto('ligar-outro'); quer = f'{url}#ligar={REPO}:{TOKEN}'
        try:
            import cv2, zxingcpp; r = zxingcpp.read_barcodes(cv2.imread(os.path.join(FOTOS, 'ligar-outro-pc.png'))); ok('o código QR dá a ligação certa', [x.text for x in r] == [quer], [x.text for x in r])
        except ImportError: print('  (sem opencv-python e zxing-cpp: o código QR não se confere)')
        await B.toque('#caixa button:has-text("Copiar ligação")'); l = await b.evaluate('navigator.clipboard.readText()'); ok('copiar a ligação', l == quer, l); await B.toque('#caixa button:has-text("Fechar")'); await b.evaluate("document.querySelector('#abrir-conta').click()")
        await a.evaluate('l => { location.href = l; }', l); await A.esperar(700); t = await A.txt('#caixa'); ok('abri-la pergunta antes de ligar, e a chave sai logo do endereço', REPO in t and 'mesma conta' in t and TOKEN not in a.url, (t, a.url)); await A.toque('#caixa .d-fim .cta')
        async def todos(js, quer, quem=None, s=20): return await asyncio.gather(*[x.ate(js, quer, s) for x in quem or (A, B, C)])
        v = await todos(ABERTAS, lambda v: len(v) == 1, (B, C)); ok('a posição do browser aparece na app do PC e no telemóvel', all(x and x[0][:4] == pa[0][:4] for x in v), (pa, v)); ok('com as duas ordens', [await x.evaluate(ORDENS) for x in (b, c)] == [2, 2]); ok('o aviso sai do browser', not await a.locator('.p-nota').is_visible())
        # Mudanças de um lado chegam aos outros
        await C.ir('posicoes'); s = round(px * .93); await C.toque('.p-saida', 400); await c.fill('#caixa input[aria-label="Preço do stop"]', str(s)); await C.toque('#caixa .d-fim .cta'); v = await todos(ABERTAS, lambda v: v and v[0][3] == s, (A, B)); ok('o stop mudado no telemóvel chega aos outros dois', all(x[0][3] == s for x in v), (s, v)); await C.foto('sync-tel')
        await B.toque('#ordem button:has-text("Limite")'); await b.fill('#ordem input[aria-label="Preço da ordem limite"]', str(round(px * 1.004))); await b.fill('#ordem input[aria-label="Valor da posição"]', '300'); await B.ate("!document.querySelector('#ordem .cta').disabled", segundos=20); await B.toque('#ordem .cta')
        antes = pa[0][2]; await todos(ABERTAS, lambda v: v and v[0][2] > antes * 1.3, s=30); await B.esperar(12000); v = [await x.evaluate(ABERTAS) for x in (a, b, c)]; ok('uma ordem que os três veem executar conta uma vez só', all(len(x) == 1 and x[0][4] == 2 for x in v) and v[0] == v[1] == v[2], v)
        await asyncio.gather(a.evaluate("document.querySelector('#moedas .m-estrela, #moedas button[aria-pressed]')?.click()"), c.evaluate("document.querySelector('.p-fecho .icone').click()"))
        v = await todos(ORDENS, lambda v: v == 1); ok('dois a mudar coisas ao mesmo tempo: a ordem cancelada sai dos três', v == [1] * 3, v); f = await a.evaluate(EST + '.prefs.favoritas.join()'); v = await todos(EST + '.prefs.favoritas.join()', lambda v: v == f); ok('  e as favoritas ficam iguais', len(set(v)) == 1, v)
        # Uma transferência e uma wallet também passam
        await A.ir('saldos', 900); await a.locator('#saldos select[aria-label="De"]').select_option('kraken'); await a.fill('#saldos input[aria-label="Quanto passar"]', '50'); await A.toque('#saldos .sa-form .cta'); v = await todos(f"Object.keys({EST}.sim?.transf || {{}}).length", lambda v: v == 1); ok('uma transferência feita num chega aos outros', v == [1] * 3, v); await A.ir('grafico')
        # Sem GitHub, continua a funcionar e recupera
        gh.cai = True; await B.toque('.p-saida', 400); await b.fill('#caixa input[aria-label="Preço do stop"]', str(s - 10)); await B.toque('#caixa .d-fim .cta', 1500); gh.cai = False; v = await todos(ABERTAS, lambda v: v and v[0][3] == s - 10, (A, C), 45); ok('com o GitHub em baixo guarda aqui, e manda quando ele volta', all(x[0][3] == s - 10 for x in v), v)
        gh.grande = True; await a.reload(); await A.pronto(); ok('um ficheiro acima de 1 MB lê-se por outro caminho', await a.evaluate(SYNC + '.erro') == '' and any(x[1].startswith('/git/blobs') for x in gh.log)); gh.grande = False
        # Muitos trades passados: o ficheiro segue comprimido, e os três ficam com tudo na mesma
        o = lambda: gh.ramos['futurescockpit']['futurescockpit.json']; TRADES = f"Object.keys({EST}.sim?.posicoes || {{}}).length"; antes = await a.evaluate(TRADES); ok('com poucos trades, o ficheiro é texto simples', o()[:1] == b'{')
        await a.evaluate(f"""() => {{ const e = {EST}, t0 = Date.now() - 90 * 864e5; for (let i = 0; i < 700; i++) {{ const t = t0 + i * 36e5; e.sim.posicoes['v' + i] = {{ id: 'v' + i, moeda: 'SOL', lado: i % 2 ? 'long' : 'short', corretora: 'kraken', alav: 5, qtd: 1, entrada: 100 + i % 9, margem: 20, stop: null, alvo: null, aberta: t, fechada: t + 18e5, saida: 101, motivo: 'manual', estado: 'fechada', comissoes: .1, realizado: 1, funding: [], eventos: [{{ t, tipo: 'abrir', qtd: 1, preco: 100, comissao: .05, margem: 20, k: 'a' + i }}, {{ t: t + 18e5, tipo: 'fechar', qtd: 1, preco: 101, comissao: .05, k: 'b' + i }}], razao: '', mm: .05, upd: t + 18e5 }}; }} localStorage['futurescockpit.estado.v1'] = JSON.stringify(e); }}""")
        await a.reload(); await A.pronto(); v = await todos(TRADES, lambda v: v == antes + 700, s=40); ok('com 700 trades passados, os três ficam iguais', v == [antes + 700] * 3, v)
        ok('  e o ficheiro segue comprimido', o()[:2] == b'\x1f\x8b' and len(o()) < 80000, (o()[:2], len(o()))); v = json.loads(gzip.decompress(o())); ok('  com tudo lá dentro', len(v['sim']['posicoes']) == antes + 700)
        await B.toque('.p-saida', 400); await b.fill('#caixa input[aria-label="Preço do stop"]', str(s - 20)); await B.toque('#caixa .d-fim .cta'); v = await todos(ABERTAS, lambda v: v and v[0][3] == s - 20, (A, C), 30); ok('  e uma mudança continua a chegar aos outros', all(x and x[0][3] == s - 20 for x in v), v)
        # Desligar, e o que se recusa
        await C.ir('conta') if await c.locator('#barra [data-ir=conta]').count() else await C.toque('.ver-conta:visible'); await c.evaluate("[...document.querySelectorAll('#conta button')].find(b => b.textContent === 'Desligar').click()"); await c.reload(); await C.pronto(); ok('desligado por ti, não se volta a ligar sozinho', await c.evaluate(SYNC + '.token') == '', await c.evaluate(SYNC))
        await c.evaluate("location.hash = '#ligar=mau/repo:' + 'x'.repeat(40)"); await C.esperar(600); await C.toque('#caixa .d-fim .cta', 1000); ok('uma chave errada: diz porquê e fica como estava', 'token' in await C.txt('#caixa') + await C.txt('#avisos') and await c.evaluate(SYNC + '.token') == '')
        gh.publico = True; await c.reload(); await C.pronto(); await c.evaluate(f"location.hash = '#ligar={REPO}:{TOKEN}'"); await C.esperar(600); await C.toque('#caixa .d-fim .cta', 1000); ok('num repositório público recusa', 'públic' in await C.txt('#caixa') + await C.txt('#avisos'), await C.txt('#caixa') + await C.txt('#avisos'))
        base.REDE += ('409', '404', '401', '422', 'sincronizar')
        # A app aberta no telemóvel, e o código lido com a câmara abre noutra janela do mesmo browser: as duas ficam ligadas, e a app não apaga a ligação
        gh.publico = False; await C.fechar(); D = Ecra('tel'); await D.abrir(p, url, antes=sem, local=nada); d = D.pg; await D.ir('posicoes'); await D.toque('.p-nota button:has-text("Ter a mesma em todo o lado")'); aberta = 'Ter aqui a mesma conta' in await D.txt('#caixa')
        o2 = await d.context.new_page(); await o2.goto(f'{url}#ligar={REPO}:{TOKEN}'); await o2.wait_for_function("document.querySelector('#caixa')?.open", timeout=20000); await o2.click('#caixa .d-fim .cta'); v = await D.ate(SYNC + '.repo', lambda v: v == REPO); await d.bring_to_front(); await D.esperar(800)
        ok('ligada noutra janela do mesmo browser, a app que já estava aberta fica ligada', aberta and v == REPO and not await d.locator('.p-nota').is_visible() and not await d.evaluate("document.querySelector('#caixa').open") and await d.evaluate(TRADES) > 700, (aberta, v))
        await D.ir('grafico'); await d.evaluate("[...document.querySelectorAll('#tempos button, .tempos button')].find(b => b.textContent.trim() === '1h')?.click()"); await D.esperar(700); await o2.close(); await d.reload(); await D.pronto(); ok('  e continua ligada depois de se mexer nela e de a reabrir', await d.evaluate(SYNC + '.repo') == REPO, await d.evaluate(SYNC))
        o2 = await d.context.new_page(); await o2.goto(url); await o2.wait_for_function("document.documentElement.dataset.pronta === '1'"); await o2.wait_for_timeout(1500); await o2.evaluate("(document.querySelector('.ver-conta').click(), [...document.querySelectorAll('#conta button')].find(b => b.textContent === 'Desligar').click())"); v = await D.ate("(() => { const n = document.querySelector('.p-nota'); return " + SYNC + ".repo + '|' + (n ? n.textContent : ''); })()", lambda v: v.startswith('|') and 'só existe' in v); ok('  desligar numa desliga as duas', bool(v) and v.startswith('|') and 'só existe' in v, v); await o2.close()
        for x in (A, B, D): await x.fechar()
    print(f'{len(falhas)} falhas' if falhas else 'tudo certo'); raise SystemExit(1 if falhas else 0)
asyncio.run(tudo())
