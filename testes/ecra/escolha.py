# O bilhete escolhe a corretora: a mais barata com saldo, com menos alavancagem se for preciso, e diz porquê quando nenhuma serve
import time
from base import correr, ok
from praca import Praca

SIM = "JSON.parse(localStorage['futurescockpit.estado.v1']).sim"
async def prova(e, p, url):
    q = Praca(); await e.abrir(p, url, antes=q.ligar); pg, T = e.pg, e.nome + ': '; agora = int(time.time() * 1000)
    def por(saldos):
        # Uma ordem à espera na Hyperliquid prende lá quase todo o dinheiro
        def f(s, px):
            s['sim'].update(saldos={**saldos, 'upd': agora}, posicoes={}, ordens={'o1': {'id': 'o1', 'moeda': 'ETH', 'lado': 'long', 'tipo': 'limite', 'corretora': 'hyperliquid', 'valor': 2900, 'alav': 3, 'preco': 100, 'estado': 'pendente', 'criada': agora, 'upd': agora}}, visto=agora)
        return f
    async def preencher(valor):
        if e.movel: await e.toque('#g-abrir .long', 500)
        await e.toque('#ordem button:has-text("Limite")'); await pg.fill('#ordem input[aria-label="Preço da ordem limite"]', str(round(await e.px() * .99))); await pg.fill('#ordem input[aria-label="Valor da posição"]', str(valor))
        await pg.evaluate("() => { const r = document.querySelector('#ordem input[type=range]'); r.value = 11; r.dispatchEvent(new Event('input')); }")
        await e.ate("[...document.querySelectorAll('#ordem .corretora .c-custo')].filter(x => x.textContent.includes('$')).length >= 3", segundos=25); await e.esperar(400)
    # 11x: a Bitstamp e a Kraken vão só até 10x, e na Hyperliquid não há dinheiro livre
    await e.semear(por({'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000})); await preencher(2000); await e.foto('escolha-menos')
    t = await e.txt('#ordem .corretoras'); ok(T + 'nas que não chegam a 11x, diz com quanto vão', t.count('a 10x, o máximo dela') == 2 and 'só tens' in t, t)
    t = await e.txt('#ordem .o-razao'); ok(T + 'escolhe a mais barata com saldo e diz o que muda', '10x, o máximo dela: reserva 200,00 $ de margem em vez de 181,82 $' in t, t)
    ok(T + 'a alavancagem que conta está à vista', '11x, mas 10x na Bitstamp' in await e.txt('#ordem .alav'), await e.txt('#ordem .alav'))
    ok(T + 'dá para enviar', not await pg.locator('#ordem .cta').is_disabled() and not await e.txt('#ordem .o-erro'), await e.txt('#ordem .o-fim'))
    await e.toque('#ordem .cta', 800); o = await e.ate(f"Object.values({SIM}.ordens).find(o => o.moeda === 'BTC') || null")
    ok(T + 'a ordem vai para a Bitstamp, a 10x, com o mesmo tamanho', o and o['corretora'] == 'bitstamp' and o['alav'] == 10 and o['valor'] == 2000, o)
    # Sem dinheiro que chegue em nenhuma: diz quanto falta e onde há
    await e.semear(por({'kraken': 60, 'bitstamp': 80, 'hyperliquid': 1000})); await preencher(2000); await e.foto('escolha-nenhuma')
    t = await e.txt('#ordem .o-erro'); ok(T + 'sem saldo em nenhuma, diz quanto é preciso e quanto há', 'São precisos 18' in t and '80,00 $ na Bitstamp' in t and '60,00 $ na Kraken' in t, t)
    ok(T + 'e não propõe passar dinheiro que não há', 'Passar dinheiro' not in await e.txt('#ordem .o-fim') and await pg.locator('#ordem .cta').is_disabled(), await e.txt('#ordem .o-fim'))
    q.parar(); await e.fechar()
correr(prova)
