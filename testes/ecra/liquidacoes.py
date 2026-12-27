# As liquidações que se veem em direto ficam guardadas no browser: ao reabrir a app continuam lá, e o gráfico de um trade tem-nas
# As bolsas são a fingir: mandam uma liquidação por segundo.
import asyncio, json, time
from base import correr, ok, junto, posicao

LEG = lambda onde: f"(() => {{ const l = document.querySelector('{onde} .legenda.de-liq'); return l && !l.hidden ? l.textContent : ''; }})()"
BD = """async () => { const bd = await new Promise((ok, mal) => { const r = indexedDB.open('futurescockpit', 1); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); }); if (![...bd.objectStoreNames].includes('liquidacoes')) return [];
  const v = await new Promise(ok => { const r = bd.transaction('liquidacoes').objectStore('liquidacoes').getAll(); r.onsuccess = () => ok(r.result); }); bd.close();
  return v.map(x => [x.moeda, x.bolsa, Object.values(x.minutos).reduce((s, m) => s + m[0] + m[1], 0), x.bocados.reduce((s, b) => s + b[1] - b[0], 0) / 1000]); }"""

async def prova(e, p, url):
    T = e.nome + ': '; agora = int(time.time() * 1000); mandadas = []; calar = [False]
    async def binance(ws):
        if 'forceOrder' not in ws.url: return
        ss = [x.split('@')[0].upper() for x in ws.url.split('streams=')[1].split('/') if x.endswith('@forceOrder')]; s = next(x for x in ss if x in ('BTCUSDT', 'SOLUSDT'))
        async def mandar():
            while True:
                try:
                    t = int(time.time() * 1000); ws.send(json.dumps({'stream': 'x', 'data': {'e': 'markPriceUpdate', 's': s, 'p': '1'}}))
                    if not calar[0]: ws.send(json.dumps({'stream': 'x', 'data': {'e': 'forceOrder', 'o': {'s': s, 'S': 'SELL', 'q': '2', 'p': '500', 'ap': '500', 'z': '2', 'T': t}}})); mandadas.append((s, t))
                except Exception: return
                await asyncio.sleep(1)
        asyncio.get_running_loop().create_task(mandar())
    async def antes(c): await c.route_web_socket('wss://fstream.binance.com/**', binance)
    sol = posicao('a1', 'SOL', 'long', 'hyperliquid', 3, 300, 60, agora, horas=1)
    prefs = {'aba': {'preco': True, 'rsi': False, 'cvd': False, 'oi': False, 'liq': True}, 'upd': 5}
    await e.abrir(p, url, ecra='indicadores', tf='1m', antes=antes, estado={'prefs': prefs, 'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': {'a1': sol}, 'ordens': {}, 'visto': agora}}); pg = e.pg
    t = junto(await e.ate(LEG('#tela'), lambda v: 'longs' in v and '1000' in v.replace('\u202f', '') or 'mil' in v, 20)); ok(T + 'as liquidações em direto aparecem', 'longs' in t, t); await e.esperar(8000)
    # Esconder a app grava logo o que falta
    await pg.evaluate("() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"); await e.esperar(700); v = {(m, b): (q, s) for m, b, q, s in await pg.evaluate(BD)}
    ok(T + 'ficam gravadas as da moeda à vista, com o tempo em que se esteve a ouvir', v.get(('BTC', 'binance'), (0, 0))[0] >= 8000 and v[('BTC', 'binance')][1] >= 8, v); ok(T + 'e as da moeda de uma posição aberta, mesmo com outra no gráfico', v.get(('SOL', 'binance'), (0, 0))[0] >= 5000, v)
    # Reabrir, com a Binance calada: o que se tinha visto continua no painel
    antes_ = sum(1000 for s, _ in mandadas if s == 'BTCUSDT'); calar[0] = True; await pg.reload(); await e.pronto(); await e.esperar(2500)
    soma = await pg.evaluate("import('./js/liq-gravadas.js').then(m => m.lerGravadas('BTC', ['binance'], Date.now() - 3600e3, Date.now())).then(x => x.minutos.reduce((s, m) => s + m.longs, 0))"); ok(T + 'ao reabrir a app, o que se tinha visto continua lá', soma >= 8000 and soma <= antes_ + 1000, (soma, antes_)); await e.foto('liq-reaberta')
    # Fechar a posição de SOL: o gráfico do trade traz as da Binance que se viram
    await e.ir('posicoes'); await e.toque('.p-fechar', 600); await e.fechar_ja(); await e.esperar(1500); await e.ir('resultados', 1000); await pg.locator('button.fechada').first.click(); t = junto(await e.ate(LEG('.t-tela'), lambda v: 'Binance' in v or 'sem dados' in v, 25)); await e.esperar(1500); await e.foto('liq-trade')
    v = await pg.evaluate("""async () => { const { Liquidacoes } = await import('./js/liquidacoes.js'), l = new Liquidacoes('SOL'), n = Math.floor(Date.now() / 60000) * 60; await l.historia(n - 3600, 60, n + 60);
      return [l.bolsas, l.gravadas.minutos.filter(m => m.bolsa === 'binance').reduce((s, m) => s + m.longs, 0)]; }"""); quantas = sum(1000 for s, _ in mandadas if s == 'SOLUSDT')
    ok(T + 'o gráfico do trade conta com as da Binance que se viram na altura', 'binance' in v[0] and 5000 <= v[1] <= quantas + 1000, (v, quantas, t))
    await e.fechar()
correr(prova)
