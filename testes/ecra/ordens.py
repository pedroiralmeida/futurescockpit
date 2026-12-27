# Ordens à espera: escrever um preço pequeno, pô-la, vê-la na lista, e o que acontece quando o preço lá chega (ou já lá passou)
import time
from base import correr, ok, posicao

SIM = "JSON.parse(localStorage['futurescockpit.estado.v1']).sim"
async def prova(e, p, url):
    T = e.nome + ': '; agora = int(time.time() * 1000)
    # Uma posição com um alvo parcial que o preço já passou, e uma ordem numa moeda que não é a que está aberta
    ps = {'a1': posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 500, 20000, agora)}; q = ps['a1']['qtd']
    os = {'f1': {'id': 'f1', 'tipo': 'fecho', 'pid': 'a1', 'moeda': 'BTC', 'lado': 'long', 'corretora': 'hyperliquid', 'preco': 20500, 'qtd': q / 2, 'estado': 'fecho', 'criada': agora - 60000, 'upd': agora},
          'o1': {'id': 'o1', 'moeda': 'SOL', 'lado': 'long', 'tipo': 'limite', 'corretora': 'hyperliquid', 'preco': 1, 'valor': 200, 'alav': 3, 'stop': None, 'alvo': None, 'estado': 'pendente', 'criada': agora, 'upd': agora}}
    await e.abrir(p, url, moeda='DOGE', estado={'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': ps, 'ordens': os, 'visto': agora}}); pg = e.pg
    x = await e.ate(f"(s => s.ordens.f1.estado === 'feita' && s.posicoes.a1)({SIM})"); ok(T + 'uma ordem de fecho que o preço já passou executa logo, ao preço dela, e fecha a parte certa', x and abs(x['qtd'] - q / 2) < 1e-9 and x['eventos'][-1]['preco'] == 20500, x)
    # Escrever devagar, com preços a chegar pelo meio: o campo não pode ser mudado por baixo de quem escreve
    I = '#ordem input[aria-label="Preço da ordem limite"]'
    if e.movel: await e.toque('#g-abrir .long', 500)
    await e.toque('#ordem button:has-text("Limite")', 500); ok(T + 'ao escolher Limite sugere o preço atual', bool(await pg.input_value(I)))
    for escrito in ('0,03601', '0.09601', '0,00000712'):
        await pg.click(I); await pg.keyboard.press('Control+A'); await pg.keyboard.press('Delete'); await e.esperar(1200); vazio = await pg.input_value(I)
        await pg.keyboard.type(escrito, delay=300); await e.esperar(1200); v = await pg.input_value(I); ok(f'{T}escrever {escrito}, devagar', vazio == '' and v == escrito, (vazio, v))
    await pg.fill(I, '0,03601'); await pg.fill('#ordem input[aria-label="Valor da posição"]', '100'); await e.ate("!document.querySelector('#ordem .cta').disabled", segundos=20); await e.toque('#ordem .cta', 1000)
    v = await pg.evaluate(f"Object.values({SIM}.ordens).filter(x => x.moeda === 'DOGE').map(x => x.preco)"); ok(T + 'a ordem fica ao preço escrito', v == [0.03601], v)
    if e.movel and await pg.locator('body.ordem-aberta').count(): await e.toque('.o-topo button', 500)
    await e.ir('posicoes'); await e.toque('.p-topo button >> nth=1', 400); await e.foto('ordens'); t = await e.txt('#posicoes'); ok(T + 'as duas aparecem em Ordens', 'DOGE' in t and 'SOL' in t, t)
    await pg.locator('.f-moeda:has-text("SOL")').click(); await e.esperar(2000); ok(T + 'tocar no nome da moeda abre o gráfico dela', await pg.inner_text('#t-moeda') == 'SOL' and await pg.locator('#tela').is_visible(), await pg.inner_text('#t-moeda'))
    await e.fechar()
correr(prova)
