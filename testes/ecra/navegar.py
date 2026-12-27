# Voltar atrás: o botão do telemóvel e a seta do topo desfazem cada passo dentro da app, pela ordem inversa
import time
from base import correr, ok, posicao

VER = """() => ({ ecra: document.body.dataset.ecra, moeda: document.querySelector('#t-moeda').textContent, n: history.state?.n,
  aberto: [...['ordem-aberta', 'trade-aberto', 'inteiro', 'conta-aberta'].filter(c => document.body.classList.contains(c)), document.querySelector('#troca').open && 'troca', document.querySelector('#caixa').open && 'caixa'].filter(Boolean).join(' ') })"""

async def prova(e, p, url):
    agora = int(time.time() * 1000); T = e.nome + ': '
    ps = {x['id']: x for x in (posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 500, 49000, agora), posicao('a2', 'SOL', 'short', 'bitstamp', 5, 300, 60, agora))}
    fim = {**posicao('h1', 'ETH', 'long', 'kraken', 3, 400, 1580, agora, horas=9), 'estado': 'fechada', 'qtd': 0, 'saida': 1600, 'fechada': agora - 6 * 3600000, 'motivo': 'fechada por ti'}
    fim['eventos'] = fim['eventos'] + [{'t': fim['fechada'], 'tipo': 'fechar', 'qtd': 400 / 1580, 'preco': 1600, 'comissao': .2, 'pnl': 5}]
    await e.abrir(p, url, estado={'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': {**ps, 'h1': fim}, 'ordens': {}, 'visto': agora}}); pg = e.pg
    async def ver(ecra=None, moeda=None, aberto=None, n=None):
        """Espera um pouco até estar tudo como se diz, e devolve o que lá está se não ficar"""
        for _ in range(16):
            v = await pg.evaluate(VER)
            if all(q is None or v[k] == q for k, q in (('ecra', ecra), ('moeda', moeda), ('aberto', aberto), ('n', n))): return True, v
            await e.esperar(200)
        return False, v
    async def fica(nome, **k): bem, v = await ver(**k); ok(T + nome, bem, v)
    async def voltar(): await (pg.evaluate('history.back()') if e.movel else pg.click('#topo .voltar')); await e.esperar(350)
    await (tel if e.movel else pc)(e, pg, T, ver, fica, voltar); await e.fechar()

async def tel(e, pg, T, ver, fica, voltar):
    await fica('arranca no gráfico, sem nada para trás', ecra='grafico', n=0)
    for q in ('indicadores', 'posicoes', 'resultados'): await e.ir(q)
    for q, n in (('posicoes', 2), ('indicadores', 1), ('grafico', 0)): await voltar(); await fica(f'volta a {q}', ecra=q, n=n)
    await e.ir('posicoes'); await pg.locator('#posicoes .p-moeda:has-text("SOL"), #posicoes .pos:has-text("SOL") b').first.tap(); await fica('tocar no nome da moeda de uma posição abre o gráfico dela', ecra='grafico', moeda='SOL', n=2)
    await voltar(); await fica('e voltar leva às posições', ecra='posicoes', n=1); await voltar(); await fica('e depois ao gráfico como estava', ecra='grafico', moeda='BTC', n=0)
    await e.toque('#g-abrir .long'); await fica('o bilhete conta como um passo', aberto='ordem-aberta', n=1); await voltar(); await fica('voltar fecha-o', aberto='', ecra='grafico', n=0)
    await e.toque('#g-abrir .short'); await pg.touchscreen.tap(196, 30); await fica('fechá-lo tocando fora não deixa um passo a mais', aberto='', n=0)
    await e.toque('#escolher-moeda'); await fica('a lista das moedas abre por cima', aberto='troca', n=1); await pg.fill('#troca input[type=search]', 'ETH'); await e.esperar(700); await pg.locator('#troca .m-abrir').first.tap()
    await fica('escolher ETH', moeda='ETH', aberto='', n=1); await voltar(); await fica('voltar repõe BTC, sem abrir a lista', moeda='BTC', aberto='', n=0)
    await e.ir('indicadores'); await e.toque('.legenda.de-rsi .l-roda'); await fica('a janela de ajustar', aberto='caixa', n=2); await voltar(); await fica('voltar fecha a janela', ecra='indicadores', aberto='', n=1)
    await e.toque('#g-cheio'); await fica('ecrã inteiro', aberto='inteiro', n=2); await voltar(); await fica('voltar sai dele', ecra='indicadores', aberto='', n=1)
    for i in range(7): await e.ir('grafico' if i % 2 == 0 else 'indicadores', 250)
    bem, v = await ver(ecra='grafico'); ok(T + 'andar de um lado para o outro não enche o histórico', bem and v['n'] <= 2, v)
    await e.ir('resultados', 700); await pg.locator('button.fechada').first.tap(); await fica('um trade passado abre por cima', aberto='trade-aberto'); await voltar(); await fica('voltar fecha-o', ecra='resultados', aberto='')
    await e.ir('grafico'); n = (await ver())[1]['n']; await e.toque('#g-abrir .long'); await pg.locator('#ordem button.mira').nth(1).tap(); await fica('escolher um preço no gráfico esconde o bilhete', aberto='', n=n + 2)
    await voltar(); await fica('voltar traz o bilhete outra vez', aberto='ordem-aberta', n=n + 1); await voltar(); await fica('e voltar fecha-o', aberto='', n=n)
    await e.toque('.ver-conta:visible'); await fica('a conta abre no telemóvel pelo ícone do topo', ecra='conta'); await pg.reload(); await e.pronto(); await fica('recarregar mantém o ecrã', ecra='conta'); await voltar(); await fica('e voltar continua a funcionar', ecra='grafico')

async def pc(e, pg, T, ver, fica, voltar):
    seta = pg.locator('#topo .voltar'); ok(T + 'a seta está no topo, apagada enquanto não há nada para trás', await seta.is_visible() and await seta.is_disabled())
    await e.ir('quentes'); await e.ir('resultados'); ok(T + 'depois de mudar de aba acende', not await seta.is_disabled())
    await voltar(); await fica('volta uma aba', ecra='quentes'); await voltar(); await fica('e outra', ecra='grafico', n=0); ok(T + 'e apaga-se', await seta.is_disabled())
    await pg.fill('#moedas input[type=search]', 'ETH'); await e.esperar(700); await pg.locator('#moedas .m-abrir').first.click(); await fica('escolher ETH na lista', moeda='ETH', n=1); await voltar(); await fica('voltar repõe BTC', moeda='BTC', n=0)
    await pg.click('.pos:has-text("SOL") .p-moeda, .pos:has-text("SOL") b'); await fica('clicar no nome da moeda de uma posição abre o gráfico dela', moeda='SOL', n=1); await voltar(); await fica('e voltar', moeda='BTC', n=0)
    await pg.click('#abrir-conta'); await fica('a conta abre de lado', aberto='conta-aberta', n=1); await voltar(); await fica('voltar fecha-a', aberto='', n=0)
    await e.ir('saldos'); await pg.reload(); await e.pronto(); await fica('recarregar mantém a aba', ecra='saldos'); await voltar(); await fica('e voltar continua a funcionar', ecra='grafico')
correr(prova)
