# Stops e alvos parciais: no bilhete, na janela de uma posição, no gráfico e nas ordens
import re
from base import correr, ok, ESTADO

# O que está posto na posição aberta: [stop, alvo, quantidade, [[tipo, preço, parte da posição], ...] do preço mais baixo ao mais alto]
POSTO = f"""(() => {{ const s = JSON.parse(localStorage['{ESTADO}']).sim, p = Object.values(s.posicoes).find(x => x.estado === 'aberta');
  return p && {{ stop: p.stop, alvo: p.alvo, qtd: p.qtd, partes: Object.values(s.ordens).filter(o => o.pid === p.id && o.estado === o.tipo).map(o => [o.tipo, o.preco, +(o.qtd / p.qtd).toFixed(4)]).sort((a, b) => a[1] - b[1]) }}; }})()"""

async def prova(e, p, url):
    await e.abrir(p, url); pg, T = e.pg, e.nome + ': '
    px = await e.px(); r = lambda m: str(round(px * m)); posto = lambda: pg.evaluate(POSTO)
    grupo = lambda onde, k: f'{onde} .saidas >> nth={k}'  # 0: stops, 1: alvos
    async def janela(q='stop'): await e.ir('posicoes'); await e.toque(f'.p-saida >> nth={0 if q == "stop" else 1}')
    async def guardar(): await e.toque('#caixa .d-fim .cta', 600)
    # 1. No bilhete: dois alvos de metade e um stop
    if e.movel: await e.toque('#g-abrir .long', 500)
    B = '#ordem'; juntar = f'{B} .a-juntar:visible'
    ok(T + 'o botão de juntar outro só aparece quando a parte é menor do que 100 %', not await pg.locator(juntar).count())
    await pg.fill(B + ' input[aria-label="Valor da posição"]', '900'); await pg.fill(B + ' input[aria-label="Preço do stop"]', r(.97)); await pg.fill(B + ' input[aria-label="Preço do alvo"]', r(1.02))
    await e.toque(f'{grupo(B, 1)} >> button:has-text("50 %")'); ok(T + 'com 50 %, dá para juntar outro alvo', await pg.locator(juntar).count() == 1)
    await e.toque(juntar); await pg.fill(B + ' input[aria-label="Preço do alvo 2"]', r(1.04)); dois = f'{grupo(B, 1)} >> .saida >> nth=1'
    ok(T + 'o segundo já vem com o que falta', '50' in await e.txt(f'{dois} >> button[aria-checked=true]') and not await pg.locator(juntar).count())
    await e.toque(f'{dois} >> button:has-text("75 %")'); t = await e.txt(B + ' .o-erro'); ok(T + '50 % + 75 % não deixa abrir', '125 %' in t and await pg.locator(B + ' .cta').is_disabled(), t)
    await e.toque(f'{dois} >> button:has-text("50 %")'); await e.ate("!document.querySelector('#ordem .cta').disabled"); t = await e.txt(B + ' .contas'); ok(T + 'as contas somam os dois alvos', 'aos alvos todos' in t and 'bater no stop' in t, t)
    await e.foto('parciais-bilhete'); await e.toque(B + ' .cta'); await e.ate(f'!!{POSTO}'); s = await posto()
    ok(T + 'abre com um stop para tudo e dois alvos de metade', abs(s['stop'] - px * .97) < 2 and s['alvo'] is None and [x[0] for x in s['partes']] == ['fecho'] * 2 and [x[2] for x in s['partes']] == [.5, .5], s)
    await e.ir('posicoes'); t = await e.txt('.pos'); ok(T + 'o cartão mostra-os', '2 parciais' in t and t.count('Alvo 50 %') == 2, t)
    # 2. Na janela: partir o stop em dois, com uma percentagem à escolha
    C = '#caixa'; campo = lambda n: f'{C} input[aria-label="Preço do {n}"]'
    await janela(); ok(T + 'a janela abre com o que está posto', [await pg.input_value(campo(n)) for n in ('stop', 'alvo 1', 'alvo 2')] == [r(.97), r(1.02), r(1.04)])
    ok(T + 'não há preços sugeridos', not re.search(r'Na entrada|Tirar|\b[125]\s%|\b10\s%', await pg.inner_text(C)), await pg.inner_text(C))
    await pg.fill(f'{C} input[aria-label="Outra percentagem"] >> nth=0', '30'); await e.toque(f'{C} .a-juntar:visible'); await pg.fill(campo('stop 2'), r(.95)); await e.foto('parciais-janela'); await guardar(); s = await posto()
    ok(T + 'um stop de 30 % e outro com os 70 % que faltam', s['stop'] is None and [x[2] for x in s['partes'] if x[0] == 'stop'] == [.7, .3], s)
    # 3. Escolher o preço no gráfico: volta-se à janela com o resto como estava
    await janela('alvo'); await pg.fill(campo('stop 1'), r(.965)); await e.toque(f'{grupo(C, 1)} >> .saida >> nth=1 >> .mira', 700)
    x, y, w, h = await e.caixa('#tela'); await (pg.touchscreen.tap(x + w * .4, y + h * .12) if e.movel else pg.mouse.click(x + w * .4, y + h * .12)); await e.esperar(700)
    v = await pg.input_value(campo('alvo 2')) if await pg.locator(C + '[open]').count() else ''; ok(T + 'escolher no gráfico', v not in ('', r(1.04)) and await pg.input_value(campo('stop 1')) == r(.965), v)
    await pg.fill(campo('alvo 2'), r(1.03)); await guardar(); s = await posto(); ok(T + 'e guarda tudo de uma vez', [x[1] for x in s['partes']] == [float(r(m)) for m in (.95, .965, 1.02, 1.03)], s)
    # 4. O que não serve não muda nada
    await janela(); await pg.fill(campo('stop 1'), r(1.01)); await guardar(); t = await e.txt(C + ' .o-erro'); ok(T + 'stop do lado errado: diz porquê e não mexe em nada', 'abaixo do preço' in t and await posto() == s, t)
    # 5. Tirar um e deixar o outro a 100 %
    await e.toque(f'{grupo(C, 0)} >> .saida-tirar'); await e.toque(f'{grupo(C, 0)} >> button:has-text("100 %")'); await pg.fill(campo('stop'), r(.96)); await guardar(); s = await posto()
    ok(T + 'tirar um stop e pôr o outro a fechar tudo', s['stop'] == float(r(.96)) and [x[0] for x in s['partes']] == ['fecho'] * 2, s)
    # 6. No gráfico: perto do preço, para as etiquetas ficarem à vista
    await janela('alvo'); await pg.fill(campo('alvo 1'), r(1.003)); await pg.fill(campo('alvo 2'), r(1.006)); await guardar(); await e.ir('grafico', 1200); await e.foto('parciais-grafico')
    et = '.pega.em-fecho:not([hidden])'; n = await pg.locator(et).count(); ok(T + 'uma etiqueta por alvo parcial, com a parte de cada um', n == 2 and '50' in await e.txt(et), n)
    a = await posto(); x, y, w, h = await e.caixa(et + ' .pega-corpo'); await e.arrastar(x + w / 2, y + h / 2, -14); d = await posto()
    ok(T + 'arrastar uma muda só essa, e mantém a parte', sum(i[1] != j[1] for i, j in zip(a['partes'], d['partes'])) == 1 and [i[2] for i in d['partes']] == [.5, .5], (a, d))
    await e.toque(et + ' .pega-tirar', 500); ok(T + 'o x da etiqueta tira-a', len((await posto())['partes']) == 1, await posto())
    # 7. Fechar metade a mercado: os parciais continuam a ser a mesma parte do que há
    await janela('alvo')
    for _ in range(await pg.locator(f'{grupo(C, 1)} >> .saida').count()): await pg.locator(f'{grupo(C, 1)} >> .saida-tirar:visible').first.click()
    ok(T + 'tirar o último deixa o campo vazio', await pg.input_value(campo('alvo')) == '')
    await pg.fill(campo('alvo'), r(1.02)); await e.toque(f'{grupo(C, 1)} >> button:has-text("50 %")'); await e.toque(f'{C} .a-juntar:visible'); await pg.fill(campo('alvo 2'), r(1.04)); await guardar()
    q = (await posto())['qtd']; await e.toque('.p-fechar'); await e.toque(f'{C} .seg >> nth=1 >> button:has-text("50 %")'); await e.toque(f'{C} .d-fim .cta'); await e.ate(f'{POSTO}.qtd', lambda v: v < q * .9); s = await posto()
    ok(T + 'fechar metade: os dois alvos continuam a 50 % cada um', abs(s['qtd'] - q / 2) < 1e-6 and [x[2] for x in s['partes']] == [.5, .5], s)
    # 8. Uma ordem limite leva os parciais consigo
    await e.ir('grafico')
    if e.movel: await e.toque('#g-abrir .long', 500)
    await e.toque(B + ' button:has-text("Limite")'); await pg.fill(B + ' input[aria-label="Preço da ordem limite"]', r(.98)); await pg.fill(B + ' input[aria-label="Valor da posição"]', '300'); await pg.fill(B + ' input[aria-label="Preço do alvo"]', r(1.01)); await e.toque(f'{grupo(B, 1)} >> button:has-text("25 %")')
    await e.ate("!document.querySelector('#ordem .cta').disabled"); await e.toque(B + ' .cta', 900); os = [o for o in (await e.estado())['sim']['ordens'].values() if o['estado'] == 'pendente']
    ok(T + 'a ordem limite leva o alvo parcial consigo', len(os) == 1 and os[0]['alvo'] is None and os[0]['partes'][0]['parte'] == .25, os)
    await e.fechar()
correr(prova)
