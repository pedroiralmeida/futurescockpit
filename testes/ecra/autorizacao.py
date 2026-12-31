# A autorização que o Chrome pede antes de deixar um site falar com este aparelho (localhost) ou com a rede dele (Tailscale).
# A pergunta em si é do Chrome e só uma pessoa lhe responde: aqui finge-se a resposta, e prova-se o que a app faz enquanto espera e depois. Tem de se abrir no
# endereço publicado, com os ficheiros desta pasta: a uma app servida em localhost o Chrome não pergunta nada.
import asyncio, mimetypes, os
from base import RAIZ, URL, correr, ok
CASA = 'https://pedroiralmeida.github.io/futurescockpit/'
FINGIR = '''(() => { const q = Permissions.prototype.query, l = Object.assign(new EventTarget(), { state: 'prompt' }); globalThis.__nomes = [];
  Permissions.prototype.query = function (d) { if (!/-network/.test(d.name)) return q.call(this, d); __nomes.push(d.name); return Promise.resolve(l); };
  globalThis.__responder = (s) => { l.state = s; l.dispatchEvent(new Event('change')); }; })()'''
INFO = {'versao': '1.5', 'limites': {'ordem': 50, 'teto': 1000}, 'corretoras': {k: {'ligada': False, 'ambiente': 'real'} for k in ('kraken', 'bitstamp', 'hyperliquid')}}

async def prova(e, p, url):
    T, J, como = e.nome + ': ', '#caixa', {'v': 'calado'}
    async def ficheiro(r):
        f = os.path.join(RAIZ, r.request.url.split('?')[0][len(CASA):] or 'index.html')
        await (r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'text/javascript') if os.path.isfile(f) else r.fulfill(status=404))
    async def servidor(r):
        cab = {'Access-Control-Allow-Origin': CASA[:CASA.index('/', 8)], 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE'}
        if r.request.method == 'OPTIONS': return await r.fulfill(status=204, headers=cab)
        while como['v'] == 'calado': await asyncio.sleep(.1)
        try: await (r.abort() if como['v'] == 'cai' else r.fulfill(json=INFO, headers=cab) if r.request.url.endswith('/estado') else r.fulfill(status=400, json={'detail': 'Só há o estado.'}, headers=cab))
        except Exception: pass # a app já tinha desistido
    async def antes(c):
        if not URL: await c.route(CASA + '**', ficheiro)
        await c.route('http://localhost:8787/**', servidor); await c.route('https://vps.rede.ts.net/**', servidor); await c.route('https://servidor.example/**', servidor); await c.add_init_script(FINGIR)
    await e.abrir(p, CASA, antes=antes); pg = e.pg; erro = J + ' .o-erro'

    # ---------- O título da janela: enquanto ele muda, o Chrome não aceita cliques nos pedidos dele ----------
    r = await pg.evaluate("""async () => { const v = { titulo: 0, preco: 0 }, ver = (q, alvo) => { const o = new MutationObserver((m) => { v[q] += m.length; }); o.observe(alvo, { childList: true, characterData: true, subtree: true }); return o; };
      const os = [ver('titulo', document.querySelector('title')), ver('preco', document.querySelector('#t-preco'))]; for (let i = 0; i < 80 && v.preco < 5; i++) await new Promise((f) => setTimeout(f, 500)); os.forEach((o) => o.disconnect()); return { ...v, fica: document.title }; }""")
    ok(T + 'com a app à vista, o título não muda com o preço', r['preco'] >= 5 and r['titulo'] == 0 and r['fica'] == 'BTC | Futures Cockpit', r)
    await pg.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))"); t = await pg.title(); ok(T + 'fora da vista traz o preço', any(x.isdigit() for x in t), t)
    await pg.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))"); t = await pg.title(); ok(T + 'e ao voltar fica quieto outra vez', t == 'BTC | Futures Cockpit', t)

    await e.ir('bot', 700); await e.toque('#bot button:has-text("Já instalei")', 500)
    async def tentar(estado, faz, casa='http://localhost:8787', ms=900):
        como['v'] = faz; await pg.evaluate('s => __responder(s)', estado)
        if not await pg.evaluate("!!document.querySelector('#caixa[open]')"): await e.toque('#conta button:has-text("Já instalei")', 400)
        await pg.fill(J + ' input[aria-label="Endereço do servidor"]', casa); await pg.fill(J + ' input[aria-label="Senha de acesso ao servidor"]', 'senha'); await e.toque(J + ' .d-fim .cta', ms)
        return await e.txt(erro)

    # ---------- Com a pergunta no ecrã ----------
    t = await tentar('prompt', 'calado'); ok(T + 'avisa que o Chrome vai perguntar', 'O Chrome vai pedir-te autorização' in t, t); await e.foto('autorizacao')
    mexe = asyncio.create_task(pg.evaluate("async () => { const t = Date.now(), s = await import('./js/servidor.js'); try { await s.mudarLimites({ ordem: 10 }); return 'passou'; } catch (x) { return [Math.round((Date.now() - t) / 1000), x.message]; } }"))
    await e.esperar(24000); t = await e.txt(erro); ok(T + 'passados 24 segundos ainda espera pela resposta', 'O Chrome vai pedir-te autorização' in t and await pg.locator(J + ' .d-fim .cta').is_disabled(), t)
    r = await mexe; ok(T + 'mas um pedido que muda alguma coisa desiste a tempo', isinstance(r, list) and 18 <= r[0] <= 23, r)
    como['v'] = 'responde'; await pg.evaluate("__responder('granted')"); a = await e.ate("document.querySelector('#avisos')?.innerText || ''", lambda v: 'ligado' in v, 5)
    ok(T + 'e ao permitir liga-se logo, sem carregar outra vez', 'Servidor ligado' in a and not await pg.evaluate("!!document.querySelector('#caixa[open]')"), a)
    ok(T + 'nunca pergunta pelo nome antigo da autorização, que deita abaixo Chromes velhos', set(await pg.evaluate('__nomes')) == {'loopback-network'}, await pg.evaluate('__nomes'))

    # ---------- Sem autorização, e com o servidor mesmo em baixo ----------
    await e.toque('#conta button:has-text("Desligar do servidor")', 500)
    if await pg.evaluate("!!document.querySelector('#caixa[open]')"): await e.toque(J + ' .d-fim button:last-child', 500)
    t = await tentar('prompt', 'cai'); ok(T + 'pergunta fechada sem resposta: diz que falta a autorização', 'Falta a autorização do Chrome' in t and '"Apps no dispositivo"' in t, t)
    t = await tentar('denied', 'cai'); ok(T + 'bloqueada: diz onde se permite', 'está a bloquear' in t and '"Apps no dispositivo"' in t and ('definições do Chrome' if e.movel else 'à esquerda do endereço') in t, t); await e.foto('autorizacao-bloqueada')
    t = await tentar('granted', 'cai'); ok(T + 'com autorização e sem servidor: lembra a janela do SSH', 'Não consegui chegar ao servidor' in t and 'SSH' in t, t)
    t = await tentar('denied', 'cai', 'https://vps.rede.ts.net'); ok(T + 'pelo Tailscale a autorização é a da rede local', 'está a bloquear' in t and '"Rede local"' in t, t)
    t = await tentar('granted', 'cai', 'https://vps.rede.ts.net'); ok(T + 'e sem servidor lembra o Tailscale', 'Tailscale está ligado' in t, t)
    t = await tentar('prompt', 'cai', 'https://servidor.example'); ok(T + 'num endereço da internet não há autorização nenhuma', 'Confirma o endereço' in t, t)
    e.erros = [x for x in e.erros if 'loopback' not in x and 'local network' not in x.lower()]
    await e.fechar()

correr(prova)
