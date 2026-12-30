# As abas do telemóvel: têm de estar sempre à vista, com folga entre os nomes, e dar para todos os ecrãs.
from base import *

BARRA = "(() => { const r = document.querySelector('#barra').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; })()"
VISIVEL = lambda b: b[0] < b[2] - 40 and b[1] <= b[2] + 1
# De cada botão, o princípio e o fim do nome
NOMES = "[...document.querySelectorAll('#barra button')].map(b => { const r = document.createRange(); r.selectNodeContents([...b.childNodes].find(n => n.nodeType === 3)); const t = r.getBoundingClientRect(); return [b.innerText.trim().split('\\n')[0], t.left, t.right]; })"
ATUAL = "[document.body.dataset.ecra, document.querySelector('#t-titulo').textContent, [...document.querySelectorAll('#barra [aria-current]')].map(b => b.innerText.trim().split('\\n')[0]).join()].join('|')"

# Ao abrir a app instalada, o Chrome do Android conta às vezes com a barra de endereço que ela não tem: 100dvh (e 100vh) dá mais 56 px do que se vê
async def chrome_enganado(c):
    async def css(r):
        x = await r.fetch(); t = await x.text()
        await r.fulfill(response=x, body=re.sub(r'(\d+)(dvh|lvh|vh)\b', lambda m: f'calc({m[1]} * (1svh + .56px))', t))
    await c.route('**/css/app.css*', css)

async def prova(e, p, url):
    T = e.nome + ': '
    if not e.movel:
        await e.abrir(p, url); pg = e.pg; x = await pg.evaluate("[...document.querySelectorAll('#abas button')].map(b => b.textContent)"); ok(T + 'no PC, cada ecrã continua com a sua aba em cima', x == ['Negociar', 'Indicadores', 'Hot coins', 'Em alta', 'Bot', 'Saldos', 'Resultados'], x)
        await e.ir('alta', 1500); ok(T + '  e nas listas não aparece a escolha do telemóvel', not await pg.locator('#alta .q-abas nav').is_visible()); await e.ir('quentes', 1500); ok(T + '  as Hot coins com 24 horas e última hora', junto(await pg.inner_text('#quentes .q-modo')) == '24 horas Última hora', await pg.inner_text('#quentes .q-modo')); await e.foto('abas-quentes')
        await e.ir('resultados'); ok(T + '  nem nos Resultados', not await pg.locator('#resultados > .p-topo').is_visible()); await e.fechar(); return

    await e.abrir(p, url, antes=chrome_enganado, largura=384, altura=745); pg = e.pg; b = await pg.evaluate(BARRA); ok(T + 'com o Chrome a dar mais 56 px do que se vê, as abas continuam à vista', VISIVEL(b), b); await e.foto('abas-chrome')
    # Em todos os ecrãs, e com o telemóvel deitado
    for w, h in ((384, 745), (745, 384)):
        await pg.set_viewport_size({'width': w, 'height': h}); await e.esperar(400); maus = []
        for s in ('grafico', 'indicadores', 'quentes', 'alta', 'posicoes', 'resultados', 'bot', 'saldos'):
            await e.ir(s, 300); b = await pg.evaluate(BARRA)
            if not VISIVEL(b) or await pg.evaluate('document.body.dataset.ecra') != s: maus.append((s, b, await pg.evaluate('document.body.dataset.ecra')))
        await e.toque('.ver-conta:visible', 400); b = await pg.evaluate(BARRA); maus += [] if VISIVEL(b) else [('conta', b)]; ok(T + f'as abas estão à vista em todos os ecrãs a {w} × {h}', not maus, maus)
    # Com folga: os nomes nunca ficam colados
    for larg, folga in ((412, 18), (384, 15), (360, 11), (320, 4)):
        await pg.set_viewport_size({'width': larg, 'height': 745}); await e.esperar(300); x = await pg.evaluate(NOMES); entre = [round(b[1] - a[2]) for a, b in zip(x, x[1:])]
        ok(T + f'a {larg} px, seis abas com pelo menos {folga} px entre os nomes', [n for n, _, _ in x] == ['Gráfico', 'Indicadores', 'Moedas', 'Posições', 'Bot', 'Saldos'] and min(entre) >= folga and x[0][1] >= 0 and x[-1][2] <= larg, (entre, x))
    await pg.set_viewport_size({'width': 384, 'height': 745})

    # Moedas: as duas listas, e volta-se à que se estava a ver
    await e.ir('grafico'); await e.toque('#barra [data-ir=quentes]', 1500); t = await pg.evaluate(ATUAL); ok(T + 'Moedas abre uma das listas', t.split('|')[1:] == ['Moedas', 'Moedas'], t)
    await e.ir('quentes'); await pg.locator('#quentes .q-abas nav button', has_text='Em alta').click(); await e.esperar(1500); t = await pg.evaluate(ATUAL); ok(T + '  em cima passa-se para Em alta', t == 'alta|Moedas|Moedas' and await pg.locator('#alta .q-abas nav [aria-current]').inner_text() == 'Em alta', t); await e.foto('abas-alta')
    await e.toque('#barra [data-ir=saldos]'); await e.toque('#barra [data-ir=quentes]', 800); t = await pg.evaluate(ATUAL); ok(T + '  e ao voltar às Moedas está onde ficou', t.startswith('alta|'), t)
    await pg.reload(); await e.pronto(); await e.toque('#barra [data-ir=grafico]'); await e.toque('#barra [data-ir=quentes]', 800); t = await pg.evaluate(ATUAL); ok(T + '  também depois de fechar a app', t.startswith('alta|'), t)
    await pg.locator('#alta .q-abas nav button', has_text='Hot coins').click(); await e.esperar(800); await pg.locator('#quentes .q-modo button').nth(1).click(); await e.esperar(300); x = await pg.evaluate("[...document.querySelectorAll('#quentes .q-modo button')].map(b => b.innerText + b.getAttribute('aria-checked'))"); ok(T + '  as Hot coins mudam entre 24 horas e a última hora', x == ['24 hfalse', '1 htrue'], x); await e.foto('abas-hot')
    # Posições: abertas, ordens e resultados na mesma linha
    await e.toque('#barra [data-ir=posicoes]'); x = junto(await pg.inner_text('#posicoes .p-topo .abas')); ok(T + 'Posições tem as abertas, as ordens e os resultados', x == 'Abertas Ordens Resultados', x)
    await pg.locator('#posicoes [data-a=resultados]').click(); await e.esperar(500); t = await pg.evaluate(ATUAL); ok(T + '  os Resultados abrem lá dentro', t == 'resultados|Posições|Posições' and await pg.locator('#resultados [data-a=resultados]').get_attribute('aria-checked') == 'true', t); await e.foto('abas-resultados')
    await pg.locator('#resultados [data-a=ordens]').click(); await e.esperar(400); ok(T + '  e daí volta-se às ordens', await pg.evaluate('document.body.dataset.ecra') == 'posicoes' and await pg.locator('#posicoes [data-a=ordens]').get_attribute('aria-checked') == 'true')
    await pg.go_back(); await e.esperar(400); await pg.go_back(); await e.esperar(400); t = await pg.evaluate('document.body.dataset.ecra'); ok(T + 'o botão de voltar desfaz estes passos', t == 'posicoes', t)
    await pg.locator('#posicoes [data-a=resultados]').click(); await e.esperar(300); await e.toque('#barra [data-ir=posicoes]'); ok(T + 'carregar em Posições leva sempre às posições', await pg.evaluate('document.body.dataset.ecra') == 'posicoes')
    await e.fechar()
correr(prova)
