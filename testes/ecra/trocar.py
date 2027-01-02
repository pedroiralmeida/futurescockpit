# Trocar de moeda e de tempo: as velas que se viram há pouco aparecem logo, as de outra moeda apagam-se enquanto as novas não chegam, e um
# preço antigo nunca passa por ser o de agora. As bolsas são a fingir, para se escolher quanto demoram.
import asyncio
from base import correr, ok, numero, com_grafico
from praca import Praca

VER = "({ tf: __g.tf, moeda: __g.moeda, n: __g.velas.length, u: __g.velas.at(-1)?.c, aEspera: document.querySelector('#tela').classList.contains('a-espera'), aCarregar: __g.aCarregar, preco: document.querySelector('#t-preco').textContent })"
async def prova(e, p, url):
    T, q = e.nome + ': ', Praca()
    async def liga(c): await com_grafico(c); await q.ligar(c)
    await e.abrir(p, url, moeda='SOL', antes=liga, esperar=False); await e.ate("globalThis.__g?.velas.length && !__g.aCarregar", segundos=15); ver = lambda: e.pg.evaluate(VER)
    async def tempo(x): await e.pg.evaluate("(t) => document.querySelector(`#tempos [data-tf=\"${t}\"]`).click()", x)
    async def moeda(x):
        onde = '#troca' if e.movel else '#moedas'
        if e.movel: await e.toque('#escolher-moeda', 200)
        await e.pg.fill(f'{onde} input[type=search]', x); await e.ate(f"document.querySelector('{onde} .m-abrir b')?.textContent === '{x}'"); await e.pg.evaluate(f"document.querySelector('{onde} .m-abrir').click()")
    await tempo('1h'); await e.ate("__g.tf === '1h' && __g.velas.length > 100 && !__g.aCarregar"); q.atraso = 2.5
    # Voltar a um tempo de há pouco
    await tempo('15m'); await e.esperar(60); v = await ver(); ok(T + 'voltar a um tempo de há pouco: as velas estão lá logo, antes de a bolsa responder', v['tf'] == '15m' and v['n'] > 100 and v['aCarregar'], v)
    await e.esperar(700); v = await ver(); ok(T + '  se a bolsa demorar, apagam-se', v['aEspera'] and v['aCarregar'], v); await e.foto('trocar-espera')
    q.px['SOL'] = 104; await e.ate('!__g.aCarregar', segundos=8); v = await ver(); ok(T + '  e acendem-se com as novas', not v['aEspera'] and abs(v['u'] - 104) < 1.5, v)
    # Um tempo que ainda não se viu
    await tempo('4h'); await e.esperar(60); v = await ver(); ok(T + 'um tempo que ainda não se viu: não se inventam velas', v['tf'] == '4h' and v['n'] == 0 and v['aEspera'], v); await e.ate('!__g.aCarregar', segundos=8)
    # Outra moeda, com as velas mais antigas da anterior ainda a caminho
    await e.pg.evaluate('void __g.maisAntigas()'); await moeda('BTC'); await e.esperar(300); v = await ver(); ok(T + 'outra moeda: as velas da anterior não contam, e apagam-se', v['moeda'] == 'BTC' and v['n'] == 0 and v['aEspera'], v); await e.ate('!__g.aCarregar', segundos=8); v = await ver(); ok(T + '  e chegam as dela', v['n'] > 100 and v['u'] > 10000, v)
    # Voltar à primeira, com o preço muito diferente: o que se guardou é só desenho
    q.px['SOL'] = 111; await moeda('SOL'); await e.esperar(400); v = await ver(); ok(T + 'voltar à moeda de antes: as velas dela estão lá logo', v['moeda'] == 'SOL' and v['n'] > 100 and v['aCarregar'], v)
    ok(T + '  mas o preço não se tira delas', numero(v['preco']) is None or abs(numero(v['preco']) - 104) > 1, v); await e.ate('!__g.aCarregar', segundos=8); await e.esperar(600); v = await ver(); ok(T + '  o de agora vem com as novas', abs(numero(v['preco']) - 111) < 2, v)
    # A bolsa cai a meio
    q.atraso = 0; await tempo('1h'); await e.ate('!__g.aCarregar', segundos=8); q.fora |= {'binance', 'vista'}; await tempo('15m'); await e.esperar(900); v = await ver(); t = await e.txt('#g-aviso'); ok(T + 'a bolsa caiu: diz-se, e as velas antigas não contam', v['n'] == 0 and v['aEspera'] and 'Não consegui' in t, (v, t))
    q.fora.clear(); await e.ate('__g.velas.length && !__g.aCarregar', segundos=20); v = await ver(); ok(T + '  e quando volta, tudo se acende', v['n'] > 100 and not v['aEspera'], v)
    # O pedido sai logo ao carregar, e não se faz duas vezes
    def pedidos(tf): return sum(1 for x in q.pedidos if x[1] == 'binance' and x[2].endswith('klines') and x[3].get('interval') == tf and x[3].get('limit') == '1000')
    b = e.pg.locator('#tempos [data-tf="5m"]'); antes = pedidos('5m'); await b.scroll_into_view_if_needed(); k = await b.bounding_box(); x, y = k['x'] + k['width'] / 2, k['y'] + k['height'] / 2
    if e.movel: await e.pg.evaluate("([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 }))", [x, y])
    else: await e.pg.mouse.move(x, y); await e.pg.mouse.down()
    await e.esperar(250); m = pedidos('5m') - antes; (await b.tap()) if e.movel else (await e.pg.mouse.up()); await e.ate("__g.tf === '5m' && __g.velas.length && !__g.aCarregar", segundos=8); d = pedidos('5m') - antes
    ok(T + 'o pedido sai mal se carrega no botão, e não se repete', (m, d) == (1, 1), (m, d)); ok(T + 'guardam-se as das últimas oito', await e.pg.evaluate('__g.vistas.size') <= 8)
    # Abrir outra vez: o gráfico da última moeda não espera pela lista das moedas todas
    await tempo('15m'); await e.ate("__g.tf === '15m' && !__g.aCarregar"); lenta = [4]
    async def devagar(r): await asyncio.sleep(lenta[0]); await r.fallback()
    await e.c.route('**/fapi/v1/ticker/24hr*', devagar); await e.pg.reload(); v = await e.ate('globalThis.__g?.velas.length > 100 && !__g.aCarregar', segundos=3); await e.esperar(150); t = await e.pg.evaluate("import('./js/mercado.js').then((m) => [document.querySelector('#t-preco').textContent, !!m.moedas.get('SOL')?.futuros, __g.fonte, m.fonteDe('SOL').fonte])")
    ok(T + 'ao abrir, as velas e o preço chegam antes da lista de moedas', v and abs(numero(t[0]) - 111) < 2 and t[1:] == [False, 'futuros', 'futuros'], (v, t)); n = pedidos('15m'); await e.ate("import('./js/mercado.js').then((m) => !!m.moedas.get('SOL')?.futuros)", segundos=8); await e.esperar(1200); ok(T + '  e quando ela chega, não se pedem outra vez', pedidos('15m') == n, (n, pedidos('15m')))
    q.parar(); maus = [x for x in e.erros if x.startswith('ERRO') or 'TypeError: Cannot' in x]; ok(T + 'sem erros', not maus, maus); await e.b.close()
    for nome, moeda_, fonte, quer in (('deixou de existir', 'NADA', {'futuros': {'s': 'NADAUSDT', 'e': 1, 'passo': .01}}, 'Não há dados'), ('passou a vir de outra bolsa', 'SOL', {'hyperliquid': {'s': 'SOL', 'e': 1}}, '')):
        q = Praca(); await e.abrir(p, url, moeda=moeda_, antes=liga, esperar=False, local={'fonte': {'moeda': moeda_, **fonte}})
        v = await e.ate("document.querySelector('#g-aviso').textContent" if quer else "globalThis.__g?.fonte === 'futuros' && __g.velas.length", lambda x: quer in x if quer else x, 12); ok(f'{T}a moeda da última vez {nome}: a app dá por isso', bool(v) and quer in str(v), v); q.parar(); await e.b.close()
correr(prova)
