# Em alta: 50 moedas com market cap acima de 50 milhões, da que mais subiu em 5 dias para a que menos subiu, e o filtro das que se podem comprar.
# Os preços são os verdadeiros; os market caps são inventados, para se saber quais é que têm de ficar de fora.
import asyncio, json, time, urllib.parse as U
from base import correr, ok, numero, junto
from bolsas import Bolsas, CAB, VISTA, _ler

class Caps:
    """O CoinGecko e o CoinPaprika a fingir. De cinco em cinco moedas, uma só vale 40 milhões."""
    def __init__(self): self.cg, self.pa, self.pedidos = True, True, []
    async def ligar(self, c):
        ts = json.loads(await asyncio.get_running_loop().run_in_executor(None, _ler, VISTA + '/ticker/24hr?type=MINI')); ts = sorted((t for t in ts if t['symbol'].endswith('USDT') and float(t['quoteVolume']) > 1e6), key=lambda t: -float(t['quoteVolume']))
        self.lista = [(t['symbol'][:-4], float(t['lastPrice']), 40e6 if i % 5 == 4 else 9e9 - i * 1e7) for i, t in enumerate(ts)]; self.pequenas = {m for m, _, c in self.lista if c < 50e6}
        await c.route('https://api.coingecko.com/**', self.gecko); await c.route('https://api.coinpaprika.com/**', self.paprika)
    async def gecko(self, r):
        q = dict(U.parse_qsl(U.urlparse(r.request.url).query)); self.pedidos.append(('cg', q))
        if not self.cg: return await r.abort('failed')
        v = sorted(self.lista, key=lambda x: -x[2]); a = (int(q['page']) - 1) * int(q['per_page']); await r.fulfill(status=200, headers=CAB, body=json.dumps([{'symbol': m.lower(), 'current_price': p, 'market_cap': c} for m, p, c in v[a:a + int(q['per_page'])]]))
    async def paprika(self, r):
        self.pedidos.append(('pa', {}))
        if not self.pa: return await r.abort('failed')
        await r.fulfill(status=200, headers=CAB, body=json.dumps([{'symbol': m, 'quotes': {'USD': {'price': p, 'market_cap': c}}} for m, p, c in self.lista]))

NOMES = "[...document.querySelectorAll('#alta .q-moeda > b')].map(x => x.textContent)"
ONDE = "[...document.querySelectorAll('#alta .q-moeda > small')].map(x => x.textContent)"
CONTA = "document.querySelector('#alta .q-conta')?.textContent || ''"
PRONTA = lambda v: 'moeda' in v and not v.startswith('A ver')

async def prova(e, p, url):
    T = e.nome + ': '; b, c = Bolsas(), Caps()
    async def liga(x): await b.ligar(x); await c.ligar(x)
    await e.abrir(p, url, antes=liga); pg = e.pg; await e.ir('alta')
    t = await e.ate(CONTA, PRONTA, 90); nomes = await pg.evaluate(NOMES); ok(T + '50 moedas, todas acima dos 50 milhões', t == '50 moedas' and len(nomes) == 50 and not set(nomes) & c.pequenas, (t, len(nomes), set(nomes) & c.pequenas))
    v = [numero(x) for x in await pg.locator('#alta .a-sobe').all_text_contents()]; ok(T + 'da que mais subiu para a que menos subiu', v == sorted(v, reverse=True) and v[0] > 0, v[:8])
    # A subida confere-se com as velas da Binance
    h = (int(time.time()) // 3600 - 120) * 3600000; antes = float(json.loads(_ler(f'{VISTA}/klines?symbol={nomes[0]}USDT&interval=1h&startTime={h}&limit=1'))[0][1]); agora = float(json.loads(_ler(f'{VISTA}/ticker/price?symbol={nomes[0]}USDT'))['price'])
    ok(T + '  e a subida é a dos últimos 5 dias', abs((agora / antes - 1) * 100 - v[0]) < max(1.5, v[0] * .06), (nomes[0], v[0], (agora / antes - 1) * 100))
    n = await e.ate("[...document.querySelectorAll('#alta .a-desenho polyline')].filter(x => (x.getAttribute('points') || '').split(' ').length > 25).length", lambda x: x == 50, 40); ok(T + 'cada uma com o desenho dos 5 dias', n == 50, n)
    # Quanto mexe por dia: a média dos últimos 14 dias completos, e a branco a metade que mexe mais
    MEXE = "[...document.querySelectorAll('#alta .a-mexe b')].map(x => x.textContent)"; m = await e.ate(MEXE, lambda x: len(x) == 50 and '–' not in x, 40); k = [x for x in json.loads(_ler(f'{VISTA}/klines?symbol={nomes[0]}USDT&interval=1d&limit=15')) if x[6] < time.time() * 1000][-14:]; certo = sum((float(x[2]) - float(x[3])) / float(x[1]) for x in k) / len(k) * 100
    ok(T + 'cada uma diz quanto mexe por dia', all('%' in x for x in m) and abs(numero(m[0]) - certo) < .1, (nomes[0], m[0], certo)); w = [numero(x) for x in m]; muito = await pg.evaluate("[...document.querySelectorAll('#alta .a-mexe')].map(x => x.classList.contains('muito'))")
    ok(T + '  e a branco está a metade que mexe mais', 25 <= sum(muito) <= 27 and min(x for x, y in zip(w, muito) if y) >= max(x for x, y in zip(w, muito) if not y) - .1, (sum(muito), w))
    ok(T + 'cabe no ecrã', await pg.evaluate('document.documentElement.scrollWidth <= innerWidth')); await e.foto('alta')
    if not e.movel: await pg.set_viewport_size({'width': 1080, 'height': 800}); await e.esperar(400); ok(T + '  também numa janela de 1080', await pg.evaluate("(() => { const t = document.querySelector('#alta'); return t.scrollWidth <= t.clientWidth && document.documentElement.scrollWidth <= innerWidth; })()")); await e.foto('alta-1080'); await pg.set_viewport_size({'width': 1440, 'height': 900})
    # Só as que posso comprar
    onde = await pg.evaluate(ONDE); await pg.locator('#alta .q-filtro input').check(); t = await e.ate(CONTA, PRONTA, 60); await e.esperar(500); novos, onde2 = await pg.evaluate(NOMES), await pg.evaluate(ONDE)
    ok(T + 'o filtro dá outras 50, todas nas corretoras com dinheiro', len(novos) == 50 and novos != nomes and any(x.startswith('Só') for x in onde) and not any(x.startswith('Só') for x in onde2), (t, len(novos), onde2[:5])); await e.foto('alta-filtro')
    # Tocar numa abre-a no gráfico, e voltar traz a lista com o filtro como estava
    await pg.locator('#alta .q-linha').nth(3).click(); await e.esperar(1500); ok(T + 'tocar numa moeda abre o gráfico dela', await pg.evaluate("[document.body.dataset.ecra, document.querySelector('#t-moeda').textContent].join()") == f'grafico,{(await pg.evaluate("history.state.e")).get("moeda")}' and await pg.inner_text('#t-moeda') in novos, await pg.inner_text('#t-moeda'))
    await pg.reload(); await e.pronto(); await e.ir('alta'); await e.ate(CONTA, PRONTA, 30); k = len([x for x in c.pedidos if x[0] == 'cg']); ok(T + 'ao voltar a abrir a app, a lista está logo lá e o filtro ficou ligado', await pg.locator('#alta .q-linha').count() == 50 and await pg.is_checked('#alta .q-filtro input') and k <= 3, k)
    if e.movel:
        for larg in (360, 320):
            await pg.set_viewport_size({'width': larg, 'height': 700}); await e.esperar(400)
            x = await pg.evaluate("[...document.querySelectorAll('#barra button')].map(b => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), c = b.getBoundingClientRect(); return [b.innerText, Math.round(t.left - c.left), Math.round(c.right - t.right), Math.round(c.width)]; })")
            ok(T + f'os seis botões de baixo cabem a {larg} px', len(x) == 6 and all(a >= -1 and d >= -1 for _, a, d, _ in x) and await pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), x); await e.foto(f'alta-{larg}')
    await e.fechar()

    # O CoinGecko não responde: vale o CoinPaprika. Se nenhum responder, diz-se, e a lista aparece quando voltarem
    c = Caps(); c.cg = False; await e.abrir(p, url, ecra='alta', antes=liga, esperar=False); pg = e.pg; await e.ate(CONTA, PRONTA, 90); t = junto(await pg.inner_text('#alta .q-nota')); ok(T + 'sem o CoinGecko, vale o CoinPaprika', await pg.locator('#alta .q-linha').count() == 50 and 'CoinPaprika' in t, t); await e.b.close()
    c = Caps(); c.cg = c.pa = False; await e.abrir(p, url, ecra='alta', antes=liga, esperar=False); t = await e.ate("document.querySelector('#alta .vazio')?.innerText || ''", lambda x: 'CoinGecko' in x, 40); ok(T + 'sem nenhum dos dois, diz o que falta', 'não está a responder' in t, t); await e.foto('alta-sem-cap'); await e.b.close()
correr(prova)
