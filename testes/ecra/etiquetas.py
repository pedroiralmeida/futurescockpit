# As etiquetas do stop, do alvo e dos alvos parciais de uma posição aberta, no gráfico: arrastar, anular e tirar
import time
from base import correr, ok, posicao, ESTADO

P = f"JSON.parse(localStorage['{ESTADO}']).sim.posicoes.a1"
O = f"Object.values(JSON.parse(localStorage['{ESTADO}']).sim.ordens).filter(o => o.estado === o.tipo).map(o => [o.preco, o.qtd])"

async def prova(e, p, url):
    await e.abrir(p, url); pg, T = e.pg, e.nome + ': '
    agora = int(time.time() * 1000)
    def por(s, px):
        a = posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 500, px * .998, agora, stop=round(px * .994), alvo=round(px * 1.008))
        s['sim'].update(posicoes={'a1': a}, visto=agora, ordens={'f1': {'id': 'f1', 'tipo': 'fecho', 'pid': 'a1', 'moeda': 'BTC', 'lado': 'long', 'corretora': 'hyperliquid', 'preco': round(px * 1.004), 'qtd': a['qtd'] / 2, 'estado': 'fecho', 'criada': agora, 'upd': agora}})
    await e.semear(por); await e.esperar(1500); await e.foto('etiquetas')
    et = lambda q: f'.pega.em-{q}:not([hidden])'
    ok(T + 'há uma etiqueta para o stop, uma para o alvo e uma para o alvo parcial', [await pg.locator(et(q)).count() for q in ('stop', 'alvo', 'fecho')] == [1, 1, 1], await pg.locator('.pega').all_inner_texts())
    ok(T + 'a do parcial diz que parte fecha', 'Alvo 50 %' in await e.txt(et('fecho')), await e.txt(et('fecho')))
    async def arrastar(q, dy, **k): x, y, w, h = await e.caixa(et(q) + ' .pega-corpo'); return await e.arrastar(x + w / 2, y + h / 2, dy, **k)
    for q, dy in (('stop', 18), ('alvo', -18)):
        a = await pg.evaluate(P); await arrastar(q, dy); d = await pg.evaluate(P); ok(f'{T}arrastar a do {q} muda-o', (d[q] < a[q]) == (dy > 0) and d[q] != a[q], (a[q], d[q]))
        await e.toque('#avisos .aviso button:has-text("Anular") >> nth=-1', 500); ok(f'{T}  e Anular repõe', (await pg.evaluate(P))[q] == a[q], (await pg.evaluate(P))[q])
    a = await pg.evaluate(O); await arrastar('fecho', -10); d = await pg.evaluate(O); ok(T + 'arrastar a do parcial muda o preço e mantém a quantidade', d[0][0] > a[0][0] and d[0][1] == a[0][1], (a, d))
    a = await pg.evaluate(P); await arrastar('stop', -260); ok(T + 'o stop não passa para o outro lado do preço', (await pg.evaluate(P))['stop'] == a['stop'], (await pg.evaluate(P))['stop'])
    n = await pg.evaluate('history.length'); a = await pg.evaluate(P); largar = await arrastar('stop', 24, largar=False); await pg.evaluate("document.querySelector('#abas [data-ir=quentes], #barra [data-ir=quentes]').click()"); await largar()
    ok(T + 'mudar de ecrã a meio de um arrasto não guarda nada', (await pg.evaluate(P))['stop'] == a['stop']); await e.ir('grafico', 1500)
    await e.toque(et('fecho') + ' .pega-tirar', 500); ok(T + 'o x tira o alvo parcial', not await pg.evaluate(O) and await pg.locator(et('fecho')).count() == 0)
    await e.toque(et('alvo') + ' .pega-tirar', 500); ok(T + 'e tira o alvo', (await pg.evaluate(P))['alvo'] is None, (await pg.evaluate(P))['alvo'])
    ok(T + 'arrastar não enche o histórico de voltar', await pg.evaluate('history.length') <= n + 2)
    await e.fechar()
correr(prova)
