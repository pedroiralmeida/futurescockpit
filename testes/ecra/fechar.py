# Fechar depressa: o livro de ordens da corretora já vem a caminho quando se carrega no botão, pede-se uma vez só, e é sempre o de agora.
import asyncio, time
from base import correr, ok, posicao
from praca import Praca, KRAKEN

CASOS = [('kraken', 'BTC'), ('hyperliquid', 'SOL'), ('bitstamp', 'ETH')]
async def prova(e, p, url):
    T, q = e.nome + ': ', Praca(); a = int(time.time() * 1000)
    if 'ETH' not in q.px: q.px['ETH'] = 3000
    est = {'sim': {'saldos': {'kraken': 3000, 'bitstamp': 3000, 'hyperliquid': 3000}, 'posicoes': {c: posicao(c, m, 'long', c, 3, 300, q.px[m] * .99, a) for c, m in CASOS}, 'ordens': {}, 'transf': {}, 'visto': a}}
    await e.abrir(p, url, moeda='BTC', estado=est, antes=q.ligar, esperar=False); await e.ate("document.querySelectorAll('#posicoes .p-fechar').length === 3", segundos=15); await e.ir('posicoes'); await e.esperar(2500)
    # O tempo conta-se dentro da página, do premir até ficar fechada
    await e.pg.evaluate("() => { addEventListener('pointerdown', () => { globalThis.__t0 = performance.now(); }, true); import('./js/loja.js').then((l) => l.mudou.ouvir(() => { for (const x of Object.values(l.estado.sim.posicoes)) if (x.estado === 'fechada') (globalThis.__d ||= {})[x.id] ??= performance.now() - __t0; })); }")
    aberta = lambda c: e.pg.evaluate("(c) => import('./js/loja.js').then((l) => l.estado.sim.posicoes[c].estado === 'aberta')", c)
    # Quantas vezes se pediu o livro de uma moeda (a Hyperliquid responde em dois bocados: conta-se um)
    livros = lambda m: sum(1 for x in q.pedidos if f'order_book/{m.lower()}' in x[2] or ((x[4] or {}).get('type') == 'l2Book' and x[4]['coin'] == m and not x[4].get('nSigFigs')))
    segue = lambda: any(('book', KRAKEN['BTC']) in x['quer'] for x in q.kraken if x['aberta'])
    async def janela(m):
        n = await e.pg.evaluate("(m) => [...document.querySelectorAll('#posicoes .p-fechar')].findIndex((b) => { let x = b; while (x && !/\\b(BTC|SOL|ETH)\\b/.test(x.textContent)) x = x.parentElement; return x?.textContent.includes(m); })", m)
        await e.pg.locator('#posicoes .p-fechar').nth(n).click(); await e.esperar(700); return e.pg.locator('#caixa .d-fim .cta')
    async def premir(b, foge=False):
        k = await b.bounding_box(); x, y = k['x'] + k['width'] / 2, k['y'] + k['height'] / 2; await e.pg.mouse.move(x, y); await e.pg.mouse.down(); await e.esperar(110)
        if foge: await e.pg.mouse.move(x, y - 200)
        await e.pg.mouse.up()
    for c, m in CASOS:
        b = await janela(m); q.atraso = .6
        if c == 'kraken': ok(T + 'Kraken: com a janela aberta, o livro já vem em direto', segue())
        else:
            await premir(b, True); await e.esperar(1300); ok(f'{T}{c}: fugir com o dedo não fecha nada', await aberta(c)); q.px[m] *= 1.004; antes = livros(m)
        t = time.time(); await premir(b)
        while await aberta(c) and time.time() - t < 4: await e.esperar(20)
        d = await e.pg.evaluate("(c) => globalThis.__d?.[c]", c); ok(f'{T}{c}: fecha sem esperar outra vez pela bolsa', d and d < (400 if c == 'kraken' else 900), d)
        if c != 'kraken':
            s = await e.pg.evaluate("(c) => import('./js/loja.js').then((l) => l.estado.sim.posicoes[c].saida)", c); ok(f'{T}  com um pedido só, e ao preço de agora', livros(m) - antes == 1 and abs(s / q.px[m] - 1) < .001, (livros(m) - antes, s, q.px[m]))
        q.atraso = 0; await e.esperar(400)
    await e.esperar(2500); ok(T + 'depois de fechada, larga-se o livro da Kraken', not segue() or not e.movel)
    q.parar(); await e.fechar()
correr(prova)
