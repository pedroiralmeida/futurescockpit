# Resultados: o gráfico de um trade fechado, com o RSI, o open interest e as liquidações dessa altura
import json, time, urllib.request
from base import correr, ok, numero, junto
from bolsas import Bolsas, VISTA

H = 3600e3
def fechado(i, abriu, durou, lado='long'):
    """Um trade de BTC com os preços que a Binance teve mesmo a essas horas"""
    v = json.load(urllib.request.urlopen(f'{VISTA}/klines?symbol=BTCUSDT&interval=1m&startTime={int(abriu)}&limit=1')); a = float(v[0][1])
    v = json.load(urllib.request.urlopen(f'{VISTA}/klines?symbol=BTCUSDT&interval=1m&startTime={int(abriu + durou)}&limit=1')); b = float(v[0][1])
    q = 1000 / a; pnl = (b - a) * q * (1 if lado == 'long' else -1); f = int(abriu + durou)
    return {'id': i, 'moeda': 'BTC', 'lado': lado, 'corretora': 'kraken', 'alav': 3, 'qtd': 0, 'entrada': a, 'saida': b, 'margem': 333, 'aberta': int(abriu), 'fechada': f, 'estado': 'fechada', 'motivo': 'fechada por ti', 'comissoes': 1, 'realizado': pnl,
            'eventos': [{'t': int(abriu), 'tipo': 'abrir', 'qtd': q, 'preco': a, 'comissao': .5}, {'t': f, 'tipo': 'fechar', 'qtd': q, 'preco': b, 'comissao': .5, 'pnl': pnl}], 'upd': f}

async def prova(e, p, url):
    b = Bolsas(); T = e.nome + ': '; agora = time.time() * 1000
    ps = {x['id']: x for x in [fechado('hoje', agora - 5 * H, 2 * H), fechado('curto', agora - 27 * H, .3 * H), fechado('antigo', agora - 75 * 24 * H, 70 * H), fechado('velho', agora - 250 * 24 * H, 4 * H)]}
    # Na aba Indicadores está tudo desligado: o gráfico de um trade não depende disso
    s = {'prefs': {'aba': {'preco': True, 'rsi': False, 'cvd': True, 'oi': False, 'liq': False}, 'upd': 5}, 'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': ps, 'ordens': {}, 'visto': int(agora)}}
    await e.abrir(p, url, estado=s, antes=b.ligar); pg = e.pg; await e.ir('resultados', 1200)
    semOkx = []; pg.on('response', lambda r: semOkx.append(r.status) if 'okx.com' in r.url and r.status >= 400 else None); pg.on('requestfailed', lambda r: semOkx.append(r.failure) if 'okx.com' in r.url else None)
    leg = lambda q: f"(() => {{ const l = document.querySelector('.t-tela .legenda.de-{q}'); return l && !l.hidden ? l.textContent : ''; }})()"
    async def ver(i):
        if e.movel and await pg.evaluate("document.body.classList.contains('trade-aberto')"): await e.toque('.r-trade .t-cab .simples', 500)
        await pg.locator(f'button.fechada[data-id={i}]').click(); await e.esperar(700)
        oi = junto(await e.ate(leg('oi'), lambda v: 'BTC' in v or 'sem dados' in v, 40)); liq = junto(await e.ate(leg('liq'), lambda v: '$' in v or 'sem dados' in v or 'guardou' in v, 40))
        await e.esperar(700); await e.foto('trade-' + i); return junto(await pg.evaluate(leg('rsi'))), oi, liq, await pg.evaluate(leg('cvd'))
    r, oi, liq, cvd = await ver('hoje')
    liq = junto(await e.ate(leg('liq'), lambda v: 'OKX' in v, 20)) # a OKX dá-as aos poucos
    ok(T + 'por baixo das velas: RSI, open interest e liquidações, sem CVD', numero(r.replace('RSI 14', '')) and 'OI' in oi and 'Liq' in liq and not cvd, (r, oi, liq, cvd))
    ok(T + 'open interest das três bolsas', 'Binance + Bybit + Gate' in oi or '3 bolsas' in oi, oi); ok(T + 'liquidações da OKX e da Gate, as que as guardam', 'Gate' in liq and ('OKX' in liq or semOkx and 'só Gate' in liq), (liq, semOkx)) # a OKX às vezes recusa quem corre as provas: aí a app tem de dizer que falta
    # A soma das barras é a que a Gate e a OKX dizem: não pode vir tudo a zero num dia de BTC
    r, oi, liq, _ = await ver('curto'); ok(T + 'velas de 1 minuto', 'BTC' in oi and 'só Gate' in liq, (oi, liq))
    n = len(b.pedidos); r, oi, liq, _ = await ver('antigo')
    ok(T + 'um trade de há 75 dias também tem open interest', 'Binance + Bybit + Gate' in oi or '3 bolsas' in oi, oi); ok(T + '  e liquidações', 'só Gate' in liq and '$' in liq, liq)
    r, oi, liq, _ = await ver('velho'); ok(T + 'para lá dos 180 dias da Gate: open interest das outras duas, e diz que não há liquidações', 'Binance + Bybit' in oi and 'Gate' not in oi and 'sem dados' in liq, (oi, liq))
    # Um indicador a ocupar o gráfico todo, e o botão de voltar a desfazer
    ps = await pg.evaluate("[...document.querySelectorAll('.t-tela .maximizar')].filter(x => !x.hidden).length"); ok(T + 'cada painel tem o botão de maximizar', ps == 4, ps)
    await pg.locator('.t-tela .maximizar:not([hidden])').nth(2).click(); await e.esperar(700); await e.foto('trade-max'); ok(T + 'maximizado, só se vê esse', not await pg.evaluate(leg('rsi')) and 'OI' in await pg.evaluate(leg('oi')), await pg.evaluate(leg('oi')))
    await pg.go_back(); await e.esperar(900); ok(T + 'voltar repõe os painéis todos, no mesmo trade', bool(await pg.evaluate(leg('rsi'))) and bool(await pg.evaluate(leg('liq'))) and await pg.evaluate('document.body.dataset.ecra') == 'resultados', await pg.evaluate(leg('rsi')))
    ok(T + 'os pedidos às bolsas estão dentro dos limites delas', not b.erros, b.erros[:3])
    await e.fechar()
correr(prova)
