# Um histórico grande: com milhares de trades a app abre, desenha-se e gasta o mesmo, e a lista dos trades vai-se fazendo ao descer
import random, time
from base import correr, ok, posicao

N = 2500
def passado(agora):
    R, ps = random.Random(4), {}
    for i in range(N):
        m, px = R.choice([('BTC', 49000), ('ETH', 1600), ('SOL', 60)]); s = R.choice([1, -1]); e = px * R.uniform(.8, 1.2); x = e * (1 + R.gauss(0, .02)); q = 300 / e; t0 = agora - (N - i) * 5 * 3600000 - 600000; t1 = t0 + 3 * 3600000; k = f'h{i:04d}'
        ps[k] = {**posicao(k, m, 'long' if s > 0 else 'short', R.choice(['kraken', 'bitstamp', 'hyperliquid']), 3, 300, e, agora), 'qtd': 0, 'estado': 'fechada', 'aberta': t0, 'fechada': t1, 'saida': x, 'motivo': 'alvo', 'realizado': s * (x - e) * q, 'fundingFeito': True,
            'eventos': [{'t': t0, 'tipo': 'abrir', 'qtd': q, 'preco': e, 'comissao': .12, 'k': f'a{i}'}, {'t': t1, 'tipo': 'fecho', 'qtd': q, 'preco': x, 'comissao': .12, 'pnl': s * (x - e) * q, 'motivo': 'alvo', 'k': f'b{i}'}]}
    return ps

async def prova(e, p, url):
    agora = int(time.time() * 1000); T = e.nome + ': '; sol = posicao('a1', 'SOL', 'short', 'hyperliquid', 3, 300, 60, agora, stop=110, alvo=20)
    await e.abrir(p, url, estado={'sim': {'saldos': {'kraken': 9000, 'bitstamp': 9000, 'hyperliquid': 9000}, 'posicoes': {**passado(agora), 'a1': sol}, 'ordens': {}, 'visto': agora}}); pg = e.pg
    # Cada preço que chega não pode custar mais por haver muitos trades para trás
    ms = await pg.evaluate("""async () => { const C = await import('./js/conta.js'), T = await import('./js/contas.js'); T.total(); C.avaliar('hyperliquid', 'SOL', 60.1); const a = performance.now(); for (let i = 0; i < 300; i++) { C.posicoes(); C.avaliar('hyperliquid', 'SOL', 60 + i / 1e4); T.total(); } return (performance.now() - a) / 300; }""")
    ok(T + f'um preço custa menos de 1 ms, com {N} trades para trás', ms < 1, f'{ms:.2f} ms')
    await e.ir('resultados', 1500); L = '#resultados .r-lista'; conta = lambda: pg.locator(f'{L} button.fechada').count(); n = await conta()
    ok(T + 'os trades contam todos', (await e.txt('#resultados .r-nums dd')) == str(N), await e.txt('#resultados .r-nums dd')); ok(T + '  mas a lista começa só com os mais recentes', 40 <= n <= 200, n)
    descer = "() => { const l = document.querySelector('#resultados .r-lista'), q = [l, document.querySelector('#resultados')].find((x) => x.scrollHeight > x.clientHeight + 4 && getComputedStyle(x).overflowY !== 'visible'); q.scrollTop = q.scrollHeight; return [q.scrollTop, q.className || q.id]; }"
    for _ in range(4): onde = await pg.evaluate(descer); await e.esperar(400)
    m = await conta(); ok(T + '  e cresce ao descer', m >= n + 100, (n, m, onde))
    # Uma mudança a meio da leitura (o funding de uma posição, outro dispositivo) não pode mandar quem lê para o princípio
    antes = await pg.evaluate("Math.max(document.querySelector('#resultados .r-lista').scrollTop, document.querySelector('#resultados').scrollTop)"); await pg.evaluate("import('./js/loja.js').then((L) => { const p = L.estado.sim.posicoes.h0001; L.porRegisto('posicoes', { ...p, realizado: p.realizado + 1 }); L.gravar('funding'); })"); await e.esperar(500)
    depois = await pg.evaluate("Math.max(document.querySelector('#resultados .r-lista').scrollTop, document.querySelector('#resultados').scrollTop)"); ok(T + '  sem perder o sítio quando alguma coisa muda', abs(depois - antes) < 3 and await conta() >= m, (antes, depois, await conta()))
    # Escolher um trade antigo, que ainda não está na lista: aparece nela
    await pg.evaluate("document.querySelectorAll('#resultados button.fechada')[0].click()"); await e.esperar(600)
    ok(T + 'abrir um trade marca-o na lista', await pg.locator(f'{L} [aria-current=true]').count() == 1); await pg.evaluate("document.querySelector('[aria-label=\"Trade anterior\"]').click()"); await e.esperar(400); ok(T + '  e o anterior também', await pg.evaluate("[...document.querySelectorAll('#resultados button.fechada')].findIndex(x => x.getAttribute('aria-current'))") == 1)
    await e.foto('historico'); await e.fechar()

correr(prova)
