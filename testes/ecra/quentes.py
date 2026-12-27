# Hot coins: 50 moedas, das que mais passam do normal para as que menos passam, o filtro das que se podem comprar, e tocar numa abre o gráfico dela
from base import correr, ok, junto

async def prova(e, p, url):
    T = e.nome + ': '; await e.abrir(p, url, ecra='quentes', esperar=False); pg = e.pg
    t = await e.ate("document.querySelector('.q-conta')?.textContent || ''", lambda v: v.endswith(' moedas') and not v.startswith('A ver'), 120); n = await pg.locator('.q-linha').count()
    ok(T + '50 moedas', n == 50 and junto(t).startswith('50'), (t, n)); await e.foto('quentes')
    v = [float(x.replace('×', '').replace('\u202f', '').replace(',', '.')) for x in await pg.locator('.q-vezes b').all_text_contents()]; ok(T + 'da mais fora do normal para a menos', v == sorted(v, reverse=True) and v[0] > 1, v[:6])
    ok(T + 'cabe no ecrã', await pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    # Só as que posso comprar: outras 50, todas em corretoras com dinheiro
    ONDE = "[...document.querySelectorAll('#quentes .q-moeda > small')].map(x => x.textContent)"; CONTA = "document.querySelector('#quentes .q-conta').textContent"; PRONTA = lambda x: x.endswith((' moedas', ' moeda')) and not x.startswith('A ver')
    antes = await pg.evaluate(ONDE); await pg.locator('#quentes .q-filtro input').check(); t = await e.ate(CONTA, PRONTA, 120); depois = await pg.evaluate(ONDE)
    ok(T + 'com o filtro são outras 50, e todas se podem comprar', len(depois) == 50 and any(x.startswith('Só') for x in antes) and not any(x.startswith('Só') for x in depois), (t, len(depois), depois[:5])); await e.foto('quentes-filtro')
    v = [float(x.replace('×', '').replace('\u202f', '').replace(',', '.')) for x in await pg.locator('.q-vezes b').all_text_contents()]; ok(T + '  por ordem', v == sorted(v, reverse=True), v[:6])
    m = junto(await pg.locator('.q-linha').first.inner_text()).split()[1]; await pg.locator('.q-linha').first.click(); await e.esperar(2500)
    ok(T + 'tocar numa moeda abre o gráfico dela', await pg.evaluate("[document.body.dataset.ecra, document.querySelector('#t-moeda').textContent].join()") == f'grafico,{m}', (m, await pg.inner_text('#t-moeda')))
    await e.fechar()
    # O filtro segue o dinheiro: só na Bitstamp são poucas; sem dinheiro nenhum, diz-se e leva-se aos saldos
    so = lambda k, b, h: {'sim': {'saldos': {'kraken': k, 'bitstamp': b, 'hyperliquid': h}, 'posicoes': {}, 'ordens': {}, 'visto': 0}}; L = {'comprar': {'quentes': True}}
    await e.abrir(p, url, ecra='quentes', esperar=False, estado=so(0, 500, 0), local=L); pg = e.pg; await e.ate(f"document.querySelector('#quentes .q-conta') ? {CONTA} : ''", PRONTA, 120); x = await pg.evaluate(ONDE); ok(T + 'com dinheiro só na Bitstamp, só as dela', 5 < len(x) < 30 and all('Bitstamp' in y or 'corretoras' in y for y in x), x); await e.b.close()
    await e.abrir(p, url, ecra='quentes', esperar=False, estado=so(0, 0, 0.4), local=L); pg = e.pg; t = await e.ate("document.querySelector('#quentes .vazio')?.innerText || ''", lambda y: 'dinheiro' in y, 30); ok(T + 'sem dinheiro livre, diz isso', 'Não tens dinheiro livre' in t and await pg.locator('#quentes .q-linha').count() == 0, t); await e.foto('quentes-sem-dinheiro')
    await pg.click('#quentes .vazio button'); await e.esperar(800); ok(T + '  e o botão leva aos saldos', await pg.evaluate('document.body.dataset.ecra') == 'saldos'); await e.b.close()
correr(prova)
