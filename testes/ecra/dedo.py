# No telemóvel, tudo o que se toca tem pelo menos 40 px de altura, e nada sai do ecrã pela direita. Mede-se onde o dedo acerta, e não só o que se vê.
import base
from base import *
from bolsas import Bolsas
from time import time
base.REDE += ('Failed to fetch',)  # uma bolsa que não responde a esta máquina não conta para isto

def semear(s, px):
    t = int(time() * 1000); ps = [posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 500, px * .99, t, stop=px * .96, alvo=px * 1.04), posicao('a2', 'BTC', 'short', 'kraken', 5, 300, px * .995, t, stop=px * 1.03)]
    fim = {**posicao('h1', 'BTC', 'long', 'kraken', 3, 400, px * .97, t, horas=9), 'estado': 'fechada', 'qtd': 0, 'saida': px * .985, 'fechada': t - 6 * 3600000, 'motivo': 'fechada por ti', 'realizado': 6}
    s['sim']['posicoes'] = {p['id']: p for p in [*ps, fim]}

async def prova(e, p, url):
    if not e.movel: return
    async def mede(onde):
        m = await e.medidas(); ok(f'{T}{onde}: o dedo acerta em tudo', not m['pequenos'], m['pequenos']); ok(f'{T}{onde}: cabe na largura', m['largo'] <= 0 and not m['fora'], (m['largo'], m['fora'][:6]))
    for larg in (393, 360):
        T = f'{e.nome} a {larg} px: '; await e.abrir(p, url, antes=Bolsas().ligar, largura=larg, altura=780); await e.semear(semear)
        for s in ('grafico', 'indicadores', 'quentes', 'alta', 'posicoes', 'resultados', 'bot', 'saldos'): await e.ir(s, 2000); await mede(s)
        await e.toque('.ver-conta:visible', 700); await mede('conta'); await e.pg.go_back(); await e.esperar(400)
        await e.ir('posicoes'); await e.toque('#posicoes .p-fechar', 700); await mede('fechar uma posição'); await e.pg.go_back(); await e.esperar(400)
        await e.ir('grafico'); await e.toque('#g-abrir .long', 900); await mede('abrir a mercado'); await e.pg.locator('#ordem .abas button', has_text='Limite').tap(); await e.esperar(400); await mede('abrir com ordem limite'); await e.foto(f'dedo-{larg}'); await e.fechar()
correr(prova)
