# Hot coins: 50 moedas, das que mais passam do normal para as que menos passam, e tocar numa abre o gráfico dela
from base import correr, ok, junto

async def prova(e, p, url):
    T = e.nome + ': '; await e.abrir(p, url, ecra='quentes', esperar=False); pg = e.pg
    t = await e.ate("document.querySelector('.q-conta')?.textContent || ''", lambda v: v.endswith(' moedas') and not v.startswith('A ver'), 120); n = await pg.locator('.q-linha').count()
    ok(T + '50 moedas', n == 50 and junto(t).startswith('50'), (t, n)); await e.foto('quentes')
    v = [float(x.replace('×', '').replace('\u202f', '').replace(',', '.')) for x in await pg.locator('.q-vezes b').all_text_contents()]; ok(T + 'da mais fora do normal para a menos', v == sorted(v, reverse=True) and v[0] > 1, v[:6])
    ok(T + 'cabe no ecrã', await pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    m = junto(await pg.locator('.q-linha').first.inner_text()).split()[1]; await pg.locator('.q-linha').first.click(); await e.esperar(2500)
    ok(T + 'tocar numa moeda abre o gráfico dela', await pg.evaluate("[document.body.dataset.ecra, document.querySelector('#t-moeda').textContent].join()") == f'grafico,{m}', (m, await pg.inner_text('#t-moeda')))
    await e.fechar()
correr(prova)
