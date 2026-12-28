# Reforçar uma posição: o bilhete fala da posição inteira que fica, e não só da ordem. As bolsas são a fingir, para se saber as contas ao certo.
import json, time
from base import correr, ok, numero, posicao, ESTADO
from praca import Praca

async def prova(e, p, url):
    T, q, a = e.nome + ': ', Praca(), int(time.time() * 1000)
    est = {'sim': {'saldos': {'kraken': 9000, 'bitstamp': 9000, 'hyperliquid': 9000}, 'posicoes': {'p1': posicao('p1', 'SOL', 'long', 'kraken', 3, 1000, 100, a, stop=85)}, 'ordens': {}, 'transf': {}, 'visto': a}}
    async def liga(c): await q.ligar(c)
    await e.abrir(p, url, moeda='SOL', antes=liga, estado=est, esperar=False); await e.ate("/\\d/.test(document.querySelector('#t-preco').textContent)"); pg = e.pg
    if e.movel: await e.toque('#g-abrir .long', 600)
    async def preencher(valor, alav, stop=''):
        await pg.fill('#ordem input[aria-label="Valor da posição"]', str(valor)); await pg.evaluate("(x) => { const r = document.querySelector('#ordem input[type=range]'); r.value = x; r.dispatchEvent(new Event('input')); }", alav); await pg.fill('#ordem input[aria-label="Preço do stop"]', str(stop))
        await e.ate("[...document.querySelectorAll('#ordem .corretora .c-custo')].filter(x => x.textContent.includes('$')).length >= 2"); await e.esperar(400); t = await e.txt('#ordem .o-contas, #ordem dl'); return t, await e.txt('#ordem .o-erro')
    t, m = await preencher(500, 10); await e.foto('reforco')
    # 1000 $ a 3x com 500 $ a 10x: 383,33 $ de margem para 1500 $, a liquidação a 100 × (1 − 0,2556) / (1 − mm)
    ok(T + 'reforça na corretora onde já está, e diz a liquidação da posição toda', 'Liquidação da posição toda' in t and not m, (t, m)); liq = numero(t.split('Liquidação da posição toda')[1].split('(')[0])
    ok(T + '  sem stop novo, vale o que já lá está', 'Se bater no stop que já tens (85,00)' in t and 'podes perder até' not in t, t)
    await e.toque('#ordem .cta', 1200); await e.ate(f"JSON.parse(localStorage['{ESTADO}']).sim.posicoes.p1.eventos.length === 2"); v = await pg.evaluate("import('./js/conta.js').then((C) => { const p = C.posicoes()[0]; return [C.precoLiquidacao(p), p.stop, C.posicoes().length]; })"); ok(T + '  e é essa que fica', liq and abs(v[0] - liq) < .02 and v[1:] == [85, 1], (liq, v))
    if e.movel and not await pg.locator('#ordem').is_visible(): await e.ir('grafico', 400); await e.toque('#g-abrir .long', 600)
    t, m = await preencher(9000, 10); ok(T + 'um reforço que põe a liquidação antes do stop que já há: não deixa, e diz porquê', 'antes do stop que ela tem (85,00)' in m and await pg.locator('#ordem .cta').is_disabled(), (m, t))
    t, m = await preencher(9000, 10, 97); ok(T + '  com um stop novo mais perto, já deixa', not m and not await pg.locator('#ordem .cta').is_disabled() and 'Se bater no stop' in t, (m, t))
    q.parar(); ok(T + 'sem erros', not [x for x in e.erros if x.startswith('ERRO')], e.erros[:3]); await e.b.close()
correr(prova)
