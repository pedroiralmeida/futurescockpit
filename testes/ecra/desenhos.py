# As três ferramentas do gráfico: a Fibonacci (cada ponta fica na wick mais perto do rato), o VWAP High e Low e o perfil de volume
import json, math, random
from base import correr, ok, com_grafico, junto

random.seed(7)
# As pontas das velas à vista: [x, y, preço, instante]
PONTAS = """() => { const g = __g, ts = g.chart.timeScale(), r = ts.getVisibleLogicalRange(), h = g.chart.panes()[0].getHeight(), o = [];
  g.velas.forEach((v, i) => { if (i < r.from || i > r.to) return; const x = ts.logicalToCoordinate(i); for (const q of ['h', 'l']) { const y = g.series.preco.priceToCoordinate(v[q]); if (y >= 0 && y <= h) o.push([x, y, v[q], v.t]); } }); return { o, h, w: ts.width() }; }"""
DE = "t => Object.values(JSON.parse(localStorage['futurescockpit.estado.v1'] || '{}').desenhos || {}).filter(d => d.tipo === t && !d.apagado).at(-1) || null"
ORIGEM = [0, .114, .236, .382, .5, .58, .618, .66, .75, .786, .886, 1]

async def prova(e, p, url):
    await e.abrir(p, url, antes=com_grafico); pg, T = e.pg, e.nome + ': '; perto = 10 if e.movel else 4
    X, Y, _, _ = await e.caixa('#tela'); leg = await pg.locator('#tela .legenda:not([hidden])').count()
    ok(T + 'no Gráfico há as três ferramentas e nenhum indicador', await pg.evaluate("[...document.querySelectorAll('#g-desenhar .ferr')].map(b => b.title).join()") == 'Retração de Fibonacci,VWAP ancorado,Perfil de volume ancorado' and leg == 1, leg)
    async def toque(x, y): await (pg.touchscreen.tap(X + x, Y + y) if e.movel else pg.mouse.click(X + x, Y + y)); await e.esperar(500)
    ferr = lambda t: e.toque(f'.ferr[data-tipo={t}]', 350)
    def certa(P, x, y, pt):
        """A ponta ficou na wick mais perto do sítio onde se largou (ou numa que está mesmo ao lado dela)?"""
        d = sorted((math.hypot(a[0] - x, a[1] - y), a) for a in P['o']); m = d[0][1]; a = next((a for a in P['o'] if a[2] == pt['p'] and a[3] == pt['t']), None)
        return a is not None and (a == m or math.hypot(a[0] - m[0], a[1] - m[1]) <= perto + .1 or math.hypot(a[0] - x, a[1] - y) - d[0][0] < .6), (x, y, pt, m, a)

    # ---------- Fibonacci ----------
    await ferr('fib'); P = await pg.evaluate(PONTAS); a, b = (P['w'] * .3, P['h'] * .75), (P['w'] * .7, P['h'] * .3); await toque(*a); await toque(*b)
    d = await pg.evaluate(DE, 'fib')
    for q, (x, y) in (('a', a), ('b', b)): bem, v = certa(P, x, y, d[q]); ok(f'{T}Fibonacci: a ponta {q} fica na wick mais perto', bem, v)
    maus, n, k = [], 0, 0
    while n < 25 and k < 200:
        k += 1
        P, d = await pg.evaluate(PONTAS), await pg.evaluate(DE, 'fib'); q, o = ('a', 'b') if k % 2 else ('b', 'a')
        de, outra = [next((a[:2] for a in P['o'] if a[2] == d[z]['p'] and a[3] == d[z]['t']), None) for z in (q, o)]
        if not de: maus.append(('a ponta saiu das wicks', d)); break
        if outra and math.dist(de, outra) < 30: await e.toque('#g-faixa .lixo', 500); await ferr('fib'); await toque(*a); await toque(*b); continue # ficaram juntas: já não se sabia qual delas se agarrava
        if k % 3 == 0: x, y = random.uniform(10, P['w'] - 10), random.uniform(60, P['h'] - 10) # um sítio qualquer, mesmo no vazio
        else: w = random.choice([a for a in P['o'] if a[1] > 60 and 5 < a[0] < P['w'] - 5]); x, y = w[0] + random.uniform(-3, 3), w[1] + random.uniform(-3, 3) # ao pé de uma wick
        if math.dist((x, y), de) < 15 or (outra and math.dist((x, y), outra) < 70): continue
        await e.arrastar(X + de[0], Y + de[1], y - de[1], dx=x - de[0]); d2 = await pg.evaluate(DE, 'fib'); bem, v = certa(P, x, y, d2[q]); n += 1
        if not bem and v[3][2] != d2[o]['p']: maus.append(v)
    ok(f'{T}Fibonacci: em {n} arrastos, a ponta fica sempre na wick mais perto', n >= 25 and not maus, maus[:2]); await e.foto('desenho-fib')
    b = await e.txt('#g-faixa'); bs = await pg.locator('#g-faixa button').evaluate_all('v => v.map(x => x.title || x.textContent)'); ok(T + 'a barra tem o caixote do lixo e os níveis, e não tem "Fechar"', 'Apagar' in bs and 'Níveis da Fibonacci' in bs and 'Fechar' not in junto(b) + ' '.join(bs), bs)
    niveis = '#g-faixa button[aria-label="Níveis da Fibonacci"]'
    async def ler(): return await pg.evaluate("[...document.querySelectorAll('#caixa .nivel')].map(x => [parseFloat(x.querySelector('label').textContent.trim().replace(',', '.')), x.querySelector('input[type=checkbox]').checked])")
    await e.toque(niveis, 500); v = await ler(); ok(T + 'os doze níveis de origem ligados, por ordem crescente', [x for x, on in v if on] == ORIGEM and [x for x, _ in v] == sorted(x for x, _ in v), v); await e.foto('desenho-niveis')
    await pg.fill('#caixa input[aria-label="Nível novo"]', '0,702'); await pg.keyboard.press('Enter'); await e.esperar(300); await pg.locator('#caixa .nivel:has-text("0,382") input[type=checkbox]').click(); await e.toque('#caixa .d-fim .cta', 600)
    await e.toque(niveis, 500); v = dict(await ler()); ok(T + 'juntar um nível e tirar outro', v.get(.702) is True and v.get(.382) is False and list(v) == sorted(v), v); await e.toque('#caixa .d-fim .simples', 400)
    await e.toque('#g-faixa .lixo', 500); ok(T + 'o caixote do lixo apaga a retração', await pg.evaluate(DE, 'fib') is None)

    # ---------- VWAP ----------
    cores = """() => { const n = {}; for (const c of document.querySelectorAll('#tela canvas')) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) { const k = [d[i], d[i + 1], d[i + 2]].join(); n[k] = (n[k] || 0) + 1; } } return n; }"""
    await ferr('vwap'); P = await pg.evaluate(PONTAS); await toque(P['w'] * .35, P['h'] * .5); d = await pg.evaluate(DE, 'vwap')
    r = pg.locator('#g-faixa [role=radio]'); ok(T + 'VWAP: só High ou Low', await r.all_inner_texts() == ['High', 'Low'] and d, (await r.all_inner_texts(), d)); alta = await pg.evaluate(cores)
    await (r.nth(1).tap() if e.movel else r.nth(1).click()); await e.esperar(500); baixa = await pg.evaluate(cores); await e.foto('desenho-vwap')
    muito = lambda c, cor: sum(q for k, q in c.items() if all(abs(int(x) - y) <= 6 for x, y in zip(k.split(','), cor)))
    laranja, verde = [[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in await pg.evaluate("import('./js/desenhos.js').then(m => [m.VWAP.h.cor, m.VWAP.l.cor])")]
    ok(T + 'a High em laranja-escuro', muito(alta, laranja) > 100 and muito(alta, laranja) > 5 * muito(baixa, laranja), (laranja, muito(alta, laranja), muito(baixa, laranja))); ok(T + 'a Low em verde-escuro', muito(baixa, verde) > 100 and muito(baixa, verde) > 5 * muito(alta, verde), (verde, muito(baixa, verde), muito(alta, verde)))
    await e.toque('#g-faixa .lixo', 500)

    # ---------- Perfil de volume ----------
    await ferr('perfil'); await toque(P['w'] * .35, P['h'] * .5); await e.esperar(2500); await e.foto('desenho-perfil'); await e.toque('#g-faixa button[aria-label="Ajustar o perfil de volume"]', 500)
    t = await e.txt('#caixa'); ok(T + 'perfil: POC, VAH e VAL ligam-se e desligam-se', all(x in t for x in ('POC', 'VAH', 'VAL')) and await pg.locator('#caixa input[type=checkbox]').count() >= 3, t); await e.toque('#caixa .d-fim .simples', 400)
    await e.toque('#g-faixa .lixo', 500); ok(T + 'e apaga-se', await pg.evaluate(DE, 'perfil') is None)
    await e.fechar()
correr(prova)
