# Open interest para trás dos 30 dias: vai-se buscar ao recuar no gráfico, sem mexer no que já lá está
from base import correr, ok, numero
from bolsas import Bolsas

LEG = "[...document.querySelectorAll('#tela .legenda.de-oi')].map(l => l.textContent)[0] || ''"

async def prova(e, p, url):
    b = Bolsas(); T = e.nome + ': '
    prefs = {'v': 1, 'prefs': {'aba': {'rsi': False, 'cvd': False, 'oi': True, 'liq': False, 'preco': True}, 'upd': 5}}
    async def antes(c):
        await b.ligar(c); await c.add_init_script(f"if (!localStorage['futurescockpit.estado.v1']) localStorage['futurescockpit.estado.v1'] = {__import__('json').dumps(__import__('json').dumps(prefs))};")
        vis = []; c.on('request', lambda r: vis.append(r.url) if 'data.binance.vision/data' in r.url else None); e.ficheiros = vis
    await e.abrir(p, url, ecra='indicadores', tf='4h', antes=antes); pg = e.pg
    t = await e.ate(LEG, lambda v: 'BTC' in v or '$' in v, 30); ok(T + 'open interest das três bolsas', '3 bolsas' in t or 'Binance + Bybit + Gate' in t, t)
    ok(T + 'sem recuar, só se pede o que está à vista', len(e.ficheiros) < 60, len(e.ficheiros)); await e.foto('oi-agora')
    x, y, w, h = await e.caixa('#tela')
    async def recuar(vezes):
        for _ in range(vezes):
            if e.movel: await e.arrastar(x + 40, y + h * .3, 0, dx=w - 90)
            else: await pg.mouse.move(x + w * .4, y + h * .3); await pg.mouse.wheel(-900, 0); await e.esperar(120)
    async def legenda_em(fx):
        if e.movel: return await pg.evaluate(LEG)
        await pg.mouse.move(x + w * fx, y + h * .3); await e.esperar(250); return await pg.evaluate(LEG)
    n = len(e.ficheiros); await recuar(14 if e.movel else 6); await e.esperar(6000); await e.foto('oi-recuado')
    ok(T + 'ao recuar, vai buscar os ficheiros desses dias', len(e.ficheiros) > n, (n, len(e.ficheiros)))
    if not e.movel:
        t = await legenda_em(.15); ok(T + 'há valores para lá dos 30 dias', numero(t.split('BTC')[0].replace('OI', '')) and 'sem dados' not in t, t)
        await recuar(22); t = await e.ate(LEG, lambda v: 'a carregar' not in v, 20); await e.esperar(5000); t = await legenda_em(.1); await e.foto('oi-muito-recuado')
        ok(T + 'para lá dos 180 dias da Gate, diz que é uma estimativa', '≈' in t and 'Gate por estimativa' in t, t)
    ok(T + 'os pedidos às bolsas estão dentro dos limites delas', not b.erros, b.erros[:3])
    await e.fechar()
correr(prova)
