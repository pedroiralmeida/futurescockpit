# O bilhete: escrever e arrastar no gráfico o preço da ordem, o stop e o alvo, e abrir a posição com eles
from base import correr, ok, numero, ESTADO

CAMPOS = [f'#ordem input[aria-label="{x}"]' for x in ('Preço da ordem limite', 'Preço do stop', 'Preço do alvo')]
ABERTA = f"Object.values(JSON.parse(localStorage['{ESTADO}'] || '{{}}').sim?.posicoes || {{}}).find(x => x.estado === 'aberta')"

async def prova(e, p, url):
    await e.abrir(p, url, tf='1h'); pg, T = e.pg, e.nome + ': ' # em velas de 15 minutos, numa noite parada, o stop fica fora do que se vê
    px = await e.px(); v = lambda: ler(pg); O, S, A = CAMPOS
    if e.movel: await e.toque('#g-abrir .long', 500)
    ok(T + 'o stop e o alvo vêm vazios', [await pg.input_value(x) for x in (S, A)] == ['', ''])
    ok(T + 'não há preços sugeridos para eles, só a parte que fecham', '×' not in await e.txt('#ordem .linha-2') and await pg.locator('#ordem .linha-2 button[role=radio]').all_inner_texts() == ['25\u202f%', '50\u202f%', '75\u202f%', '100\u202f%'] * 2)
    await e.toque('#ordem button:has-text("Limite")')
    # Um preço começado por zeros tem de se poder escrever: 0,09601
    await pg.fill(O, ''); await pg.locator(O).press_sequentially('0,09601', delay=20); ok(T + 'escrever um preço abaixo de 0,1', await pg.input_value(O) == '0,09601', await pg.input_value(O))
    # Um engano a escrever não pode passar por outra coisa: nem o preço da ordem pelo de agora, nem o stop por não haver stop
    V, cta, erro = '#ordem input[aria-label="Valor da posição"]', '#ordem .cta', '#ordem .o-fim .o-erro'; await pg.fill(V, '300'); await pg.fill(O, '50,,1'); await pg.locator(V).focus(); await e.esperar(2500)
    ok(T + 'preço da ordem que não se percebe: diz, não o troca e não deixa seguir', await pg.input_value(O) == '50,,1' and 'Não percebo "50,,1"' in await pg.inner_text(erro) and await pg.is_disabled(cta), (await pg.input_value(O), await pg.inner_text(erro)))
    await pg.fill(O, str(round(px * .998))); await e.ate(f"!document.querySelector('{cta}').disabled"); await pg.fill(S, '4x'); ok(T + '  num stop também', 'Não percebo "4x" no stop' in await pg.inner_text(erro) and await pg.is_disabled(cta), await pg.inner_text(erro))
    mil = f'{round(px * .994):,}'.replace(',', '.'); await pg.fill(S, mil); await e.esperar(400); t = await pg.inner_text('#ordem dl.contas'); ok(T + '  e um stop escrito com o ponto dos milhares é mesmo esse', await pg.is_enabled(cta) and -5 < numero(t.split('Se bater no stop')[1].split('$')[0]) < 0, (mil, t, await pg.inner_text(erro)))
    await pg.fill(O, str(round(px * .998))); await pg.fill(S, str(round(px * .994))); await pg.fill(A, str(round(px * 1.004))); await e.esperar(500)
    if e.movel: await e.toque('.o-topo button', 600)
    ok(T + 'três etiquetas no gráfico', await pg.locator('.pega:not([hidden])').count() == 3, await pg.locator('.pega').all_inner_texts())
    async def linha(q, dy, fx=.8, **k):
        """Arrasta a linha (e não a etiqueta): agarra-a à altura da etiqueta, mais à direita"""
        x, w, y = await pg.evaluate("q => { const e = [...document.querySelectorAll('.pega.em-' + q)].find(x => !x.hidden).getBoundingClientRect(), g = document.querySelector('#tela').getBoundingClientRect(); return [g.left, g.width, e.top]; }", q)
        return await e.arrastar(x + w * (fx - .2), y, dy, **k)
    async def etiqueta(q, dy): x, y, w, h = await e.caixa(f'.pega.em-{q}:not([hidden]) .pega-corpo'); await e.arrastar(x + w / 2, y + h / 2, dy)
    for q, k, dy in (('stop', 1, 25), ('alvo', 2, -25), ('ordem', 0, 14 if e.movel else 8)):
        a = await v(); largar = await linha(q, dy, largar=False); meio = await v(); await largar(); d = await v()
        ok(f'{T}arrastar a linha ({q}) muda o campo, já durante o arrasto', meio[k] != a[k] and d[k] == meio[k] and all(d[j] == a[j] for j in range(3) if j != k), (a, meio, d))
        ok(f'{T}  e no sentido certo', (numero(d[k]) < numero(a[k])) == (dy > 0), (a, d))
        a = d; await etiqueta(q, -dy); d = await v(); ok(f'{T}  pela etiqueta também', d[k] != a[k], (a, d))
    a = await v(); s, t = [await pg.evaluate("q => [...document.querySelectorAll('.pega.em-' + q)].find(x => !x.hidden).getBoundingClientRect().top", q) for q in ('stop', 'alvo')]
    await linha('stop', t - s - 20); ok(T + 'stop do lado errado do preço: recusa, diz porquê e volta ao que era', await v() == a and 'stop tem de ficar' in await pg.inner_text('#avisos'), (a, await v()))
    if not e.movel:
        largar = await linha('stop', 30, largar=False); await pg.keyboard.press('Escape'); await largar(); ok(T + 'Esc a meio repõe', await v() == a, (a, await v()))
    await e.toque('.pega.em-alvo .pega-tirar'); ok(T + 'o x da etiqueta limpa o alvo', (await v())[2] == '' and await pg.locator('.pega.em-alvo').count() == 0, await v())
    # Abrir com o stop que se arrastou
    if e.movel: await e.toque('#g-abrir .long', 500)
    await e.toque('#ordem button:has-text("A mercado")'); await pg.fill('#ordem input[aria-label="Valor da posição"]', '300'); await e.ate("!document.querySelector('#ordem .cta').disabled")
    s = numero((await v())[1]); await e.toque('#ordem .cta'); x = await e.ate(f"({ABERTA}) || null"); ok(T + 'a posição abre com esse stop', x and abs(x['stop'] - s) <= 1, (s, x))
    ok(T + 'o bilhete fica limpo, só com as etiquetas da posição', (await v())[1] == '' and await pg.locator('.pega:not([hidden])').count() == 2, await pg.locator('.pega').all_inner_texts())
    await linha('stop', 20); d = (await pg.evaluate(ABERTA))['stop']
    if e.movel: ok(T + 'a linha de uma posição aberta não apanha o dedo de quem anda no gráfico', d == x['stop'], (x['stop'], d))
    else: ok(T + 'a linha do stop de uma posição aberta também se arrasta', d < x['stop'], (x['stop'], d))
    await e.foto('bilhete'); await e.fechar()

async def ler(pg): return [await pg.input_value(x) for x in CAMPOS]
correr(prova)
