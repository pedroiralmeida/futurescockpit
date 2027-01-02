# Uma praça a fingir: todas as bolsas que a app usa, com o preço que a prova quiser e com as avarias que ela pedir.
# Serve para provar o que acontece às posições quando alguma coisa corre mal, sem depender das bolsas verdadeiras nem de sorte.
import asyncio, json, math, os, re, time, urllib.parse as U
try:
    from playwright._impl import _network
except ImportError:  # a partir do Playwright 1.66 tem outro nome
    from playwright._impl import network as _network

# O Playwright engasga-se quando a página fecha uma ligação sem dizer o código, e o erro rebenta no pedido seguinte da prova
for _n in ('_channel_close_page', '_channel_close_server'):
    if _f := getattr(_network.WebSocketRoute, _n, None): setattr(_network.WebSocketRoute, _n, lambda self, e, _f=_f: _f(self, {'code': None, 'reason': None, 'wasClean': True, **e}))

CAB = {'access-control-allow-origin': '*', 'content-type': 'application/json'}
S = {'1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '12h': 43200, '1d': 86400, '1w': 604800}
SITIOS = {'fapi.binance.com': 'binance', 'fstream.binance.com': 'binance', 'data-api.binance.vision': 'vista', 'data-stream.binance.vision': 'vista', 'api.hyperliquid.xyz': 'hyperliquid', 'www.bitstamp.net': 'bitstamp',
          'futures.kraken.com': 'kraken', 'uws.kraken.com': 'kraken', 'www.okx.com': 'okx', 'fapi.asterdex.com': 'aster', 'mainnet.zklighter.elliot.ai': 'lighter', 'api.github.com': 'github'}
KRAKEN = {'BTC': 'PF_XBTUSD', 'SOL': 'PF_SOLUSD', 'DOGE': 'PF_DOGEUSD', 'ETH': 'PF_ETHUSD'}

class Praca:
    def __init__(self, **px):
        self.px = {'BTC': 50000.0, 'ETH': 2000.0, 'SOL': 100.0, 'DOGE': .05, **px}
        self.so = {}          # (sítio, moeda) -> preço só desse sítio
        self.picos = {}       # moeda (ou (sítio, moeda)) -> [(instante em segundos, mínimo, máximo)]: o que as velas mostram do passado
        self.fora, self.lixo, self.calados = set(), set(), set()   # não se chega lá; respondem disparates; não respondem nunca
        self.atraso = 0                                            # quantos segundos demora cada resposta
        self.congelada = False                                     # a ligação em direto da Kraken fica aberta e deixa de mandar
        self.sem_direto = False                                    # a ligação em direto da Hyperliquid não abre: os preços dela só vêm a quem pergunta
        self.sem_nova = False                                      # a ligação nova da Kraken não abre: fica só a antiga
        self.sem_livro, self.pedidos, self.kraken, self.hiper, self.fluxos = set(), [], [], [], []
        self.github = None    # função(rota, método, corpo) -> (estado, resposta), se a prova quiser sincronizar
    async def ligar(self, c):
        await c.route(re.compile(r'^https?://(?!localhost|127\.0\.0\.1)'), self.http)
        await c.route_web_socket(re.compile(r'.*'), self.ws)
        self.tarefa = asyncio.create_task(self.pulsar())
    def parar(self): self.tarefa.cancel()
    def preco(self, sitio, moeda): return self.so.get((sitio, moeda), self.px.get(moeda))
    def morto(self, s): return 'tudo' in self.fora or s in self.fora

    def vela(self, sitio, moeda, t, s):
        p = self.preco(sitio, moeda); o = h = l = c = p; h *= 1.0003; l *= .9997
        for te, lo, hi in self.picos.get((sitio, moeda), self.picos.get(moeda, [])):
            if t <= te < t + s: l = min(l, lo); h = max(h, hi)
        return o, h, l, c
    def velas(self, sitio, moeda, tf, ini, fim, limite=1000):
        s = S[tf]; a = math.ceil(ini / s) * s if ini else int(fim // s - limite + 1) * s
        ts = range(int(a), int(fim) + 1, s)[:limite] if ini else range(int(a), int(fim) + 1, s)[-limite:]
        return [(t, *self.vela(sitio, moeda, t, s)) for t in ts]
    def livro(self, sitio, moeda, passo=.0001, q=20000):
        p = self.preco(sitio, moeda); return [[p * (1 - passo * (i + 1)), q / (p or 1)] for i in range(20)], [[p * (1 + passo * (i + 1)), q / (p or 1)] for i in range(20)]

    async def http(self, r):
        u = U.urlparse(r.request.url); s = SITIOS.get(u.hostname, u.hostname); q = dict(U.parse_qsl(u.query)); corpo = r.request.post_data_json if r.request.method != 'GET' and r.request.post_data else None
        self.pedidos.append((time.time(), s, u.path, q, corpo))
        try:
            if s.endswith('.github.io'): return await r.fallback() # a app publicada: o que falha aqui são as bolsas, e não ela
            if self.morto(s): return await r.abort('connectionfailed')
            if s in self.calados: return
            if self.atraso: await asyncio.sleep(self.atraso)
            if s in self.lixo: return await r.fulfill(status=200, headers=CAB, body='<html>Em manutenção</html>')
            f = getattr(self, 'de_' + re.sub(r'\W', '_', s), None); d = f(u.path, q, corpo) if f else None
            if s == 'github' and self.github: st, d = self.github(u.path, r.request.method, corpo); return await r.fulfill(status=st, headers=CAB, body=json.dumps(d))
            if d is None: return await r.fulfill(status=404, headers=CAB, body='{}')
            await r.fulfill(status=200, headers=CAB, body=json.dumps(d))
        except Exception as e:
            if 'closed' not in str(e): print('praça:', s, u.path, repr(e)[:200], flush=True)

    def _klines(self, sitio, q):
        m = q['symbol'].replace('USDT', ''); agora = time.time()
        if m not in self.px: return None
        v = self.velas(sitio, m, q['interval'], int(q.get('startTime', 0)) / 1000, min(agora, int(q.get('endTime', agora * 1000)) / 1000), int(q.get('limit', 500)))
        return [[t * 1000, *(f'{x:.10g}' for x in (o, h, l, c)), '10', (t + S[q['interval']]) * 1000 - 1, '1000', 5, '5', '500', '0'] for t, o, h, l, c in v]
    def de_binance(self, rota, q, corpo):
        if rota.endswith('exchangeInfo'): return {'symbols': [{'symbol': m + 'USDT', 'baseAsset': m, 'quoteAsset': 'USDT', 'contractType': 'PERPETUAL', 'status': 'TRADING', 'underlyingType': 'COIN', 'filters': [{'filterType': 'PRICE_FILTER', 'tickSize': '0.01' if p > 1 else '0.00001'}]} for m, p in self.px.items()]}
        if rota.endswith('ticker/24hr'): return [{'symbol': m + 'USDT', 'lastPrice': str(self.preco('binance', m)), 'priceChangePercent': '1.5', 'quoteVolume': '1000000000'} for m in self.px]
        if rota.endswith('klines'): return self._klines('binance', q)
        if rota.endswith('premiumIndex'): return {'symbol': q.get('symbol'), 'lastFundingRate': '0.0001', 'nextFundingTime': int((time.time() // 28800 + 1) * 28800000)}
        return []
    def de_vista(self, rota, q, corpo):
        if rota.endswith('klines'): return self._klines('vista', q)
        if rota.endswith('/time'): return {'serverTime': int(time.time() * 1000)}
        t = [{'symbol': m + 'USDT', 'lastPrice': str(self.preco('vista', m)), 'openPrice': str(p), 'priceChangePercent': '1.5', 'quoteVolume': '500000000', 'closeTime': int(time.time() * 1000)} for m, p in self.px.items()]
        return next((x for x in t if x['symbol'] == q['symbol']), None) if 'symbol' in q else t
    def de_hyperliquid(self, rota, q, c):
        c = c or {}; t = c.get('type')
        if t == 'metaAndAssetCtxs': return [{'universe': [{'name': m, 'szDecimals': 2} for m in self.px]}, [{'markPx': str(self.preco('hyperliquid', m)), 'prevDayPx': str(p), 'dayNtlVlm': '9000000', 'funding': '0.0000125', 'oraclePx': str(p)} for m, p in self.px.items()]]
        if t == 'l2Book':
            if 'hyperliquid' in self.sem_livro: return None
            a, b = self.livro('hyperliquid', c['coin']); return {'time': int(time.time() * 1000), 'levels': [[{'px': str(p), 'sz': str(x)} for p, x in l] for l in (a, b)]}
        if t == 'candleSnapshot':
            x = c['req']; return [{'t': t * 1000, 'o': str(o), 'h': str(h), 'l': str(l), 'c': str(cc), 'v': '5'} for t, o, h, l, cc in self.velas('hyperliquid', x['coin'], x['interval'], x['startTime'] / 1000, x['endTime'] / 1000, 5000)]
        if t == 'fundingHistory': return []
        return {}
    def de_bitstamp(self, rota, q, c):
        s = rota.rstrip('/').split('/')[-1]; m = s.split('usd')[0].upper()
        if m not in self.px: return None
        if '/ticker/' in rota: return {'timestamp': str(int(time.time())), 'mark_price': str(self.preco('bitstamp', m)), 'last': str(self.preco('bitstamp', m)), 'bid': '1', 'ask': '1'}
        if '/order_book/' in rota: a, b = self.livro('bitstamp', m); return None if 'bitstamp' in self.sem_livro else {'bids': [[str(p), str(x)] for p, x in a], 'asks': [[str(p), str(x)] for p, x in b]}
        if '/ohlc/' in rota:
            tf = next(k for k, v in S.items() if v == int(q['step'])); v = self.velas('bitstamp', m, tf, int(q.get('start', 0)), int(q.get('end', time.time())), int(q.get('limit', 1000)))
            return {'data': {'ohlc': [{'timestamp': str(t), 'open': str(o), 'high': str(h), 'low': str(l), 'close': str(cc), 'volume': '1'} for t, o, h, l, cc in v]}}

    # ---------- Ligações em direto ----------
    async def ws(self, w):
        s = SITIOS.get(U.urlparse(w.url).hostname, w.url)
        if self.morto(s) or s in self.lixo: return await w.close(code=1011)
        if s == 'kraken':
            nova = 'uws.' in w.url
            if nova and self.sem_nova: return await w.close(code=1011)
            x = {'w': w, 'quer': {('heartbeat', '')} if nova else set(), 'aberta': True, 'nova': nova}; self.kraken.append(x); w.on_close(lambda *_: x.update(aberta=False))
            def chegou(m):
                j = json.loads(m); q = j.get('params') or {}; canal = q.get('channel') or j.get('feed'); assert not nova or q['asset_class'] == 'derivatives'
                for p in q.get('symbol') or j.get('product_ids') or ['']:
                    if (j.get('method') or j.get('event')) == 'subscribe': x['quer'].add((canal, p)); self._kraken(x, canal, p)
                    else: x['quer'].discard((canal, p))
            w.on_message(chegou)
        elif s == 'hyperliquid':
            if self.sem_direto: return await w.close(code=1011)
            y = {'w': w, 'quer': set(), 'aberta': True}; self.hiper.append(y); w.on_close(lambda *_: y.update(aberta=False))
            def disse(m):
                j = json.loads(m); p = (j.get('subscription') or {}).get('coin')
                if j['method'] == 'subscribe': y['quer'].add(p); self._hiper(y, p)
                elif j['method'] == 'unsubscribe': y['quer'].discard(p)
                elif s not in self.calados and not self.morto(s): self._mandar(w, {'channel': 'pong'})
            w.on_message(disse)
        elif 'kline' in w.url and s in ('binance', 'vista'): self.fluxos.append((s, w)); w.on_close(lambda *_: None)
    def _mandar(self, w, d):
        try: w.send(json.dumps(d))
        except Exception: pass
    def _kraken(self, x, feed, p):
        if self.congelada or not x['aberta'] or self.morto('kraken'): return
        nova, m = x['nova'], next((m for m, s in KRAKEN.items() if s == p), None); h = int(time.time() // 3600 + 1) * 3600
        mandar = lambda tipo, d: self._mandar(x['w'], {'channel': feed, 'type': tipo, 'data': [{'symbol': p, **d}]})
        if feed == 'heartbeat': return self._mandar(x['w'], {'channel': 'heartbeat'} if nova else {'feed': 'heartbeat', 'time': int(time.time() * 1000)})
        if not m or m not in self.px: return
        if feed == 'ticker':
            px = self.preco('kraken', m)
            if nova: mandar('update', {'mark': px, 'relative_funding_rate': .00001, 'next_funding_rate_time': time.strftime('%Y-%m-%dT%H:%M:%S.000000000Z', time.gmtime(h))})
            else: self._mandar(x['w'], {'feed': 'ticker', 'product_id': p, 'markPrice': px, 'relative_funding_rate': .00001, 'next_funding_rate_time': h * 1000, 'time': int(time.time() * 1000)})
        elif 'kraken' not in self.sem_livro:
            a, b = [[{'price': p, 'qty': q} for p, q in l] for l in self.livro('kraken', m)]
            if nova: mandar('snapshot', {'bids': a, 'asks': b})
            else: self._mandar(x['w'], {'feed': 'book_snapshot', 'product_id': p, 'bids': a, 'asks': b})
    def _hiper(self, x, m):
        if x['aberta'] and m in self.px and 'hyperliquid' not in self.calados and not self.morto('hyperliquid'): self._mandar(x['w'], {'channel': 'activeAssetCtx', 'data': {'coin': m, 'ctx': {'markPx': str(self.preco('hyperliquid', m)), 'funding': '0.0000125'}}})
    def tique(self, moeda=None):
        """Manda já os preços de agora a quem está ligado"""
        for x in self.kraken:
            for feed, p in sorted(x['quer']): # o livro antes do preço mark, como numa bolsa a sério
                if not moeda or p in ('', KRAKEN[moeda]): self._kraken(x, feed, p)
        for x in self.hiper:
            for m in sorted(x['quer']):
                if not moeda or m == moeda: self._hiper(x, m)
        for s, w in self.fluxos:
            if self.morto(s): continue
            m, tf = re.search(r'/(\w+)usdt@kline_(\w+)', w.url).groups(); m = m.upper()
            if m not in self.px: continue
            t = int(time.time() // S[tf]) * S[tf]; o, h, l, c = self.vela(s, m, t, S[tf]); self._mandar(w, {'e': 'kline', 'k': {'t': t * 1000, 'o': str(o), 'h': str(h), 'l': str(l), 'c': str(c), 'v': '10', 'V': '5', 'x': False}})
    def cortar(self):
        """Fecha as ligações da Kraken que houver"""
        for x in self.kraken:
            if x['aberta']: x['aberta'] = False; asyncio.ensure_future(x['w'].close(code=1011))
    async def pulsar(self):
        while True:
            self.tique(); await asyncio.sleep(1)
