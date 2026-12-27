# O ecrã das posições: o cartão, fechar a mercado e a limite, o separador das ordens
import time
from base import correr, ok, posicao, numero, junto

async def prova(e, p, url):
    await e.abrir(p, url, ecra='grafico'); pg = e.pg
    agora = int(time.time() * 1000)
    def por(s, px):
        s['sim']['posicoes'] = {'a1': posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 500, px * 0.995, agora, stop=round(px * 0.97), alvo=round(px * 1.04), horas=5), 'a2': posicao('a2', 'SOL', 'short', 'bitstamp', 5, 300, 500, agora, horas=2)}
        s['sim']['posicoes']['a2']['entrada'] = 60; s['sim']['posicoes']['a2']['qtd'] = 5; s['sim']['posicoes']['a2']['margem'] = 60
        s['sim']['ordens'] = {'o1': {'id': 'o1', 'moeda': 'ETH', 'lado': 'long', 'corretora': 'kraken', 'preco': 1000, 'valor': 400, 'alav': 3, 'stop': None, 'alvo': None, 'estado': 'pendente', 'criada': agora - 3600000, 'upd': agora, 'razao': ''}}
        s['sim']['visto'] = agora
    px = await e.semear(por); await e.ir('posicoes', 2500); await e.foto('posicoes')
    B, S, T = '.pos:has(.p-cab b:text-is("BTC"))', '.pos:has(.p-cab b:text-is("SOL"))', e.nome + ': '
    r = lambda m: str(round(px * m)); cta = '#caixa .d-fim .cta'; preco = '#caixa input[aria-label="Preço da ordem"]'
    aberta = lambda: pg.locator('#caixa[open]').count()
    ok(T + 'um cartão por posição', await pg.locator('.pos').count() == 2, await pg.locator('.pos').count())
    t = await e.txt(B + ' .p-saidas'); ok(T + 'o stop e o alvo estão à vista', junto(t).count(' ') and numero(t.split('Alvo')[0]) == round(px * 0.97) and numero(t.split('Alvo')[1]) == round(px * 1.04), t)
    t = await e.txt(S + ' .p-saidas'); ok(T + 'sem stop e sem alvo, diz-se', 'sem stop' in t and 'sem alvo' in t, t)
    # Um stop que não se percebe não tira o que lá está
    antes = (await e.estado())['sim']['posicoes']['a1']['stop']; await e.toque(B + ' .p-saidas button >> nth=0'); await pg.fill('#caixa input[aria-label="Preço do stop"]', '4,,9'); await e.toque(cta, 400)
    ok(T + 'um stop que não se percebe: diz, e o que lá estava fica', 'Não percebo "4,,9"' in await e.txt('#caixa .o-erro') and (await e.estado())['sim']['posicoes']['a1']['stop'] == antes, await e.txt('#caixa .o-erro')); await e.toque('#caixa .d-fim button >> nth=0', 400)
    # Fechar a limite
    await e.toque(B + ' .p-fechar'); ok(T + 'janela de fechar', await e.txt('#caixa h2') == 'Fechar BTC long' and await e.txt(cta) == 'Fechar tudo a mercado', await e.txt('#caixa'))
    await e.toque('#caixa button:has-text("A limite")'); await e.toque('#caixa .seg >> nth=1 >> button:has-text("50 %")')
    ok(T + 'a limite só se pede o preço, sem percentagens à escolha', await pg.locator('#caixa .fichas').count() == 0 and await e.txt(cta) == 'Pôr ordem', await e.txt('#caixa'))
    await e.toque(cta); ok(T + 'sem preço, diz o que falta', 'Escreve o preço' in await e.txt('#caixa .o-erro'))
    await pg.fill(preco, r(0.9)); await e.toque(cta); ok(T + 'do lado errado do preço, recusa', 'acima do atual' in await e.txt('#caixa .o-erro'), await e.txt('#caixa .o-erro'))
    await pg.fill(preco, r(1.02)); await e.foto('fechar-a-limite'); t = await e.txt('#caixa small.s'); ok(T + 'diz quanto dá, já com as comissões', 'com as comissões' in t and '+' in t, t)
    await e.toque(cta, 600); t = await e.txt(B + ' .p-fechos'); ok(T + 'a ordem aparece no cartão como alvo de 50 %', not await aberta() and 'Alvo 50 %' in t, t)
    await e.toque(B + ' .p-fechar'); await e.toque('#caixa button:has-text("A limite")'); await e.toque('#caixa .seg >> nth=1 >> button:has-text("75 %")'); await pg.fill(preco, r(1.05)); await e.toque(cta)
    ok(T + 'mais do que a posição, recusa', 'só dá para pôr mais' in await e.txt('#caixa .o-erro'), await e.txt('#caixa .o-erro'))
    await e.toque('#caixa .seg >> nth=1 >> button:has-text("50 %")'); await e.toque(cta, 600); ok(T + 'duas ordens de fecho', await pg.locator(B + ' .p-fecho').count() == 2)
    # Ordens
    await e.toque('.p-topo button >> nth=1'); await e.foto('ordens'); t = await e.txt('#posicoes .fechadas'); ok(T + 'separador Ordens: as de entrada e as que fecham', t.count('Alvo parcial') == 2 and 'ETH' in t, t)
    await e.toque('.p-topo button >> nth=0'); await e.toque(B + ' .p-fecho >> nth=1 >> .icone', 500); ok(T + 'o x do cartão tira a ordem', await pg.locator(B + ' .p-fecho').count() == 1)
    # Fechar a mercado
    q = await e.txt(B + ' .p-nums'); await e.toque(B + ' .p-fechar'); await e.toque('#caixa .seg >> nth=1 >> button:has-text("25 %")'); ok(T + 'o botão diz a parte', await e.txt(cta) == 'Fechar 25 % a mercado', await e.txt(cta)); await e.fechar_ja()
    d = await e.ate(f"Object.values(JSON.parse(localStorage['futurescockpit.estado.v1']).sim.posicoes.a1.eventos).length", lambda v: v == 2); ok(T + 'fecha 25 % a mercado', d == 2 and q != await e.txt(B + ' .p-nums'), (d, await e.txt('#caixa .o-erro')))
    await e.toque(B + ' .p-fechar'); await e.toque(cta); n = await e.ate("document.querySelectorAll('.pos').length", lambda v: v == 1); ok(T + 'fecha o resto: fica um cartão', n == 1, n)
    os = [o for o in (await e.estado())['sim']['ordens'].values() if o['estado'] == 'fecho']; ok(T + 'as ordens de fecho dela saem com ela', not os, os)
    await e.fechar()
correr(prova)
