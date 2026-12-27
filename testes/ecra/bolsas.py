# A Binance (futuros) e a Bybit recusam pedidos de alguns países, e as provas correm muitas vezes num servidor que está num deles.
# Aqui respondem umas a fingir, no mesmo formato: as velas e os preços são os da Binance à vista, e o open interest o dos ficheiros
# diários da Binance. O da Bybit é inventado a partir desse.
import asyncio, csv, io, json, math, os, time, urllib.parse as U, urllib.request, zipfile

P = {'5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '12h': 43200, '1d': 86400, '5min': 300, '15min': 900, '30min': 1800}
CAB = {'access-control-allow-origin': '*', 'content-type': 'application/json'}
VISTA = 'https://data-api.binance.vision/api/v3'

def _ler(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'futurescockpit'}), timeout=30) as r: return r.read()

class Bolsas:
    def __init__(self, binance=True, bybit=True, desde=None):
        self.ligadas = {'binance': binance, 'bybit': bybit}; self.pedidos, self.erros, self.dias = [], [], {}
        self.desde = desde or {}  # símbolo -> instante em que passou a existir na Bybit
    async def ligar(self, c):
        def calmo(f): # fechar a janela com pedidos a meio não é um erro da prova
            async def g(r):
                try: await f(r)
                except Exception as e:
                    if 'closed' not in str(e) and 'disposed' not in str(e): raise
            return g
        await c.route('https://fapi.binance.com/**', calmo(self.binance)); await c.route('https://api.bybit.com/**', calmo(self.bybit))
    async def dar(self, r, d, st=200): await r.fulfill(status=st, headers=CAB, body=json.dumps(d))

    # Open interest verdadeiro, dos ficheiros diários. Os dois últimos dias ainda não têm ficheiro: repete-se o último valor, a mexer pouco.
    def _dia(self, s, dia):
        if (s, dia) not in self.dias:
            try:
                z = zipfile.ZipFile(io.BytesIO(_ler(f'https://data.binance.vision/data/futures/um/daily/metrics/{s}/{s}-metrics-{dia}.zip')))
                self.dias[s, dia] = {int(time.mktime(time.strptime(l[0] + ' UTC', '%Y-%m-%d %H:%M:%S %Z')) - time.timezone): float(l[2]) for l in list(csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]))))[1:]}
            except Exception: self.dias[s, dia] = {}
        return self.dias[s, dia]
    async def oi(self, s, ts):
        dias = sorted({time.strftime('%Y-%m-%d', time.gmtime(t)) for t in ts}); f = asyncio.get_running_loop().run_in_executor
        m = {}
        for x in await asyncio.gather(*[f(None, self._dia, s, d) for d in dias + [time.strftime('%Y-%m-%d', time.gmtime(time.time() - 86400 * k)) for k in (2, 3)]]): m.update(x)
        if not m: return {}
        fim = max(m); u = m[fim]
        return {t: m.get(t) or (u * (1 + .002 * math.sin(t / 9000)) if t > fim else None) for t in ts}

    async def binance(self, r):
        u = U.urlparse(r.request.url); q = dict(U.parse_qsl(u.query)); self.pedidos.append(('binance', u.path, q)); agora = time.time()
        if not self.ligadas['binance']: return await self.dar(r, {'code': 0, 'msg': 'restricted location'}, 451)
        if u.path.endswith('exchangeInfo') or u.path.endswith('ticker/24hr'):
            if not hasattr(self, 'lista'):
                ts = json.loads(await asyncio.get_running_loop().run_in_executor(None, _ler, VISTA + '/ticker/24hr?type=FULL')); ha = {m for v in json.load(open(os.path.join(os.path.dirname(__file__), '../../dados/mercados.json')))['corretoras'].values() for m in v}
                self.lista = [t for t in ts if t['symbol'].endswith('USDT') and float(t['quoteVolume']) > 1e6 and t['symbol'][:-4] in ha]
            if u.path.endswith('exchangeInfo'): return await self.dar(r, {'symbols': [{'symbol': t['symbol'], 'baseAsset': t['symbol'][:-4], 'quoteAsset': 'USDT', 'contractType': 'PERPETUAL', 'status': 'TRADING', 'underlyingType': 'COIN', 'filters': [{'filterType': 'PRICE_FILTER', 'tickSize': f'{10 ** (math.floor(math.log10(float(t["lastPrice"]) or 1)) - 5):.12f}'}]} for t in self.lista]})
            return await self.dar(r, [{**t, 'quoteVolume': str(float(t['quoteVolume']) * 6)} for t in self.lista])
        if u.path.endswith('klines'):
            q2 = {**q, 'limit': str(min(1000, int(q.get('limit', 500))))}; x = await r.fetch(url=VISTA + '/klines?' + U.urlencode(q2)); return await r.fulfill(status=x.status, headers=CAB, body=await x.text())
        if u.path.endswith('openInterestHist'):
            p, a, b = P[q['period']], int(q['startTime']) / 1000, int(q['endTime']) / 1000
            if a < agora - 30 * 86400: self.erros.append('binance: mais de 30 dias'); return await self.dar(r, {'code': -1130}, 400)
            ts = [t for t in range(int(-(-a // p) * p), int(b) + 1, p) if t <= agora - 60][-int(q['limit']):]
            m = await self.oi(q['symbol'], ts); return await self.dar(r, [{'symbol': q['symbol'], 'sumOpenInterest': f'{m[t]:.8f}', 'sumOpenInterestValue': '1', 'timestamp': t * 1000} for t in ts if m.get(t)])
        if u.path.endswith('openInterest'): t = int(agora // 300 * 300); m = await self.oi(q['symbol'], [t]); return await self.dar(r, {'openInterest': f'{m.get(t) or 0:.3f}', 'symbol': q['symbol'], 'time': int(agora * 1000)})
        if u.path.endswith('premiumIndex'): return await self.dar(r, {'symbol': q.get('symbol'), 'markPrice': '0', 'lastFundingRate': '0.00006800', 'nextFundingTime': int(-(-agora // 28800) * 28800 * 1000), 'time': int(agora * 1000)})
        if u.path.endswith('fundingInfo'): return await self.dar(r, [])
        await self.dar(r, {'code': -1, 'msg': '?'}, 404)

    async def bybit(self, r):
        u = U.urlparse(r.request.url); q = dict(U.parse_qsl(u.query)); self.pedidos.append(('bybit', u.path, q)); agora = time.time(); s = q.get('symbol', '')
        if not self.ligadas['bybit']: return await self.dar(r, {}, 403)
        valor = lambda t, x: x * (.62 + .05 * math.sin(t / 700000))
        if u.path.endswith('tickers'):
            t = int(agora // 300 * 300); m = await self.oi(s, [t])
            if not m.get(t): return await self.dar(r, {'retCode': 10001, 'retMsg': 'params error: symbol invalid', 'result': {}})
            return await self.dar(r, {'retCode': 0, 'result': {'category': 'linear', 'list': [{'symbol': s, 'openInterest': f'{2 * valor(t, m[t]):.3f}', 'singleOpenInterest': f'{valor(t, m[t]):.3f}'}]}})
        if u.path.endswith('open-interest'):
            p, a, b = P[q['intervalTime']], int(q['startTime']) / 1000, int(q['endTime']) / 1000; ts = [t for t in range(int(-(-a // p) * p), int(b) + 1, p) if t <= agora - 30 and t >= self.desde.get(s, 0)]
            if len(ts) > 200: self.erros.append(f'bybit: {len(ts)} pontos'); ts = ts[-200:]
            m = await self.oi(s, ts) if ts else {}
            return await self.dar(r, {'retCode': 0, 'result': {'category': 'linear', 'symbol': s, 'list': [{'openInterest': f'{2 * valor(t, m[t]):.8f}', 'timestamp': str(t * 1000)} for t in reversed(ts) if m.get(t)]}})
        await self.dar(r, {'retCode': 10001, 'result': {}})
