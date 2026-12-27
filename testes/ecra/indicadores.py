# A aba Indicadores: só o que se escolhe, o RSI por cima do CVD, os ajustes de cada um, maximizar um painel, ecrã inteiro e trocar de moeda
from base import correr, ok, junto

PAINEIS = "[...document.querySelectorAll('#tela .legenda')].filter(l => !l.hidden).map(l => [l.className.split('de-')[1], Math.round(l.getBoundingClientRect().top)]).sort((a, b) => a[1] - b[1])"
MAX = "[...document.querySelectorAll('#tela .maximizar')].filter(b => !b.hidden).length"
AJUSTAR = {'rsi': ('Período', 'Divergências', 'Bullish'), 'cvd': (), 'oi': ('Binance', 'Dólares'), 'liq': ('Binance',)}

async def prova(e, p, url):
    T = e.nome + ': '; await e.abrir(p, url, ecra='indicadores'); pg = e.pg; await e.esperar(2500)
    quais = lambda: pg.evaluate(PAINEIS)
    async def ligar(q, sim=True):
        b = pg.locator(f'#g-ver button[data-q={q}]')
        if (await b.get_attribute('aria-pressed') == 'true') != sim: await (b.tap() if e.movel else b.click()); await e.esperar(700)
    # Só o que se escolhe
    for q in ('rsi', 'cvd', 'oi', 'liq'): await ligar(q)
    await ligar('preco', False); v = [x[0] for x in await quais()]; ok(T + 'sem o gráfico ficam só os indicadores, com o RSI por cima do CVD', v == ['rsi', 'cvd', 'oi', 'liq'], v); await e.foto('ind-sem-velas')
    await ligar('oi', False); await ligar('liq', False); v = [x[0] for x in await quais()]; ok(T + 'desligar um tira-o', v == ['rsi', 'cvd'], v)
    for q in ('preco', 'oi', 'liq'): await ligar(q)
    v = [x[0] for x in await quais()]; ok(T + 'com tudo ligado, cinco painéis', v == ['preco', 'rsi', 'cvd', 'oi', 'liq'], v); await e.esperar(2500); await e.foto('ind-tudo')
    ok(T + 'o RSI de origem é o 14', 'RSI 14' in junto(await pg.inner_text('#tela .legenda.de-rsi')), await pg.inner_text('#tela .legenda.de-rsi'))
    # A roda dentada de cada um abre só os ajustes dele
    for q, tem in AJUSTAR.items():
        await e.toque(f'#tela .legenda.de-{q} .l-roda', 450); t = await e.txt('#caixa'); ok(f'{T}a roda do {q} abre os ajustes dele', await pg.locator('#caixa[open]').count() == 1 and all(x in t for x in tem), t[:300])
        if q == 'rsi':
            d = await pg.evaluate("Object.fromEntries([...document.querySelectorAll('#caixa input')].map(i => [i.getAttribute('aria-label') || i.closest('label')?.textContent.trim(), i.type === 'checkbox' ? i.checked : i.value]))")
            ok(T + '  com os valores do "RSI Divergence Indicator": 5 velas de cada lado, 5 a 60 entre pivots, bull e bear ligadas, escondidas desligadas', [d.get('À esquerda'), d.get('À direita')] == ['5', '5'] and {'5', '60'} <= set(map(str, d.values())) and sorted(map(str, d.values())).count('True') == 2, d); await e.foto('ind-ajustar-rsi')
            await pg.fill('#caixa input[aria-label="Período"]', '21'); await e.toque('#caixa .d-fim .cta', 600); ok(T + '  mudar o período muda o gráfico', 'RSI 21' in junto(await pg.inner_text('#tela .legenda.de-rsi')), await pg.inner_text('#tela .legenda.de-rsi'))
        else: await e.toque('#caixa .d-fim .simples', 400)
    # Maximizar
    a0 = await quais(); ok(T + 'um botão de maximizar em cada painel', await pg.evaluate(MAX) == 5, await pg.evaluate(MAX))
    for i, q in ((1, 'rsi'), (2, 'cvd'), (3, 'oi'), (4, 'liq'), (0, 'preco')):
        await e.toque(f'#tela .maximizar >> nth={i}', 600); v = [x[0] for x in await quais()]; ok(f'{T}maximizar: {q}', v == [q] and await pg.evaluate(MAX) == 1, v)
        if q == 'rsi': await e.foto('ind-max')
        await e.toque(f'#tela .maximizar >> nth={i}', 600)
    a1 = await quais(); ok(T + 'e ao voltar cada um tem a altura que tinha', [x[0] for x in a0] == [x[0] for x in a1] and all(abs(x[1] - y[1]) <= 2 for x, y in zip(a0, a1)), (a0, a1))
    if not e.movel:
        x, y, w, h = await e.caixa('#tela .legenda.de-cvd'); await pg.mouse.dblclick(700, y + 45); await e.esperar(600); ok(T + 'o duplo clique também maximiza', [x[0] for x in await quais()] == ['cvd']); await pg.keyboard.press('Escape'); await e.esperar(600); ok(T + 'e o Esc desfaz', len(await quais()) == 5)
    # Ecrã inteiro, e trocar de moeda sem sair da aba
    await e.toque('#g-cheio', 900); ok(T + 'ecrã inteiro: só fica o gráfico', await pg.evaluate("document.body.classList.contains('inteiro') && !document.querySelector('#topo').offsetParent && !document.querySelector('#barra').offsetParent")); await e.foto('ind-inteiro'); await e.toque('#g-cheio', 900)
    await e.toque('#g-moeda', 600); await pg.fill('#troca input[type=search]', 'SOL'); await e.esperar(700); await pg.locator('#troca .m-abrir').first.click(); await e.esperar(3500)
    ok(T + 'trocar de moeda mantém a aba', await pg.evaluate("[document.body.dataset.ecra, document.querySelector('#g-moeda b').textContent].join()") == 'indicadores,SOL')
    await e.ir('grafico', 900); ok(T + 'na aba Gráfico só há velas', [x[0] for x in await quais()] == ['preco'], await quais())
    await e.fechar()
correr(prova)
