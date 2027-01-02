# A conta real de ponta a ponta: a app, o servidor verdadeiro (pasta servidor/) e, no lugar da Kraken e da Hyperliquid, as que fingem ser
# elas nos testes dele. Nenhum dinheiro se mexe. Precisa das bibliotecas do servidor: pip install -r servidor/requirements.txt
# Só corre contra os ficheiros desta pasta: de um site publicado, o Chrome não deixa falar com um servidor deste PC sem perguntar.
import os, sys, tempfile
from base import RAIZ, URL, correr, ok
if URL: print('só contra os ficheiros desta pasta'); sys.exit(0)
sys.path[:0] = [os.path.join(RAIZ, 'servidor'), os.path.join(RAIZ, 'servidor', 'testes')]
try:
    import corretoras as C, servidor as S
    from aiohttp.test_utils import TestServer
    from eth_account import Account
    from falsas import HyperliquidFalsa, KrakenFalsa
except ImportError as x: print(f'sem as bibliotecas do servidor ({x.name}), não se prova'); sys.exit(0)
SENHA = 'senha-de-teste'

async def prova(e, p, url):
    T = e.nome + ': '; dono, agente = Account.create(), Account.create(); k, h = KrakenFalsa(), HyperliquidFalsa(dono.address, agente.address)
    sk, sh = TestServer(k.app()), TestServer(h.app()); await sk.start_server(); await sh.start_server()
    C.Kraken.BASE = str(sk.make_url('')).rstrip('/'); C.Hyperliquid.BASE = C.Hyperliquid.BASE_TESTE = str(sh.make_url('')).rstrip('/')
    S.ORIGENS.append(url.rstrip('/')); d = S.Dados(tempfile.mkdtemp()); d.d['senha'] = S.resumo(SENHA); srv = TestServer(S.Servidor(d).app()); await srv.start_server(); casa = str(srv.make_url('')).rstrip('/')
    await e.abrir(p, url, moeda='SOL'); pg = e.pg; px = await e.px(); k.PX['PF_SOLUSD'] = h.PX['SOL'] = px # as corretoras a fingir com o preço que a app vê
    L, J, B = '#conta', '#caixa', '#ordem'; r = lambda m: f'{px * m:.2f}'.replace('.', ','); perto = lambda a, m: abs(a - px * m) < .02
    cta = lambda ms=900: e.toque(J + ' .d-fim .cta', ms); erro = lambda: e.txt(J + ' .o-erro')
    conta = lambda: e.toque('.ver-conta:visible' if e.movel else '#abrir-conta', 500)
    corretora = lambda n: e.toque(f'{L} .c-linha:has(b:text-is("{n}")) button', 500)

    # ---------- Ligar ----------
    await conta(); await e.toque(L + ' button:has-text("Já instalei")', 400); await pg.fill(J + ' input[aria-label="Endereço do servidor"]', casa); s = J + ' input[aria-label="Senha de acesso ao servidor"]'
    await pg.fill(s, 'outra-senha'); await cta(); await e.ate("document.querySelector('#caixa .o-erro')?.textContent"); ok(T + 'com a senha errada não liga, e diz porquê', 'senha' in await erro(), await erro())
    await pg.fill(s, SENHA); await cta(); t = await e.txt(L); ok(T + 'liga ao servidor, com as corretoras por ligar', 'Ligado a 127.0.0.1' in t and t.count('Por ligar') == 3, t)
    await corretora('Kraken'); await pg.fill(J + ' input >> nth=0', k.CHAVE); await pg.fill(J + ' input >> nth=1', 'mal copiado'); await cta(); ok(T + 'chave mal copiada: diz o que se passa', 'formato' in await erro(), await erro())
    await pg.fill(J + ' input >> nth=1', k.SEGREDO); await cta(1500)
    await corretora('Hyperliquid'); await e.foto('real-ligar'); await pg.fill(J + ' input >> nth=0', dono.address); await pg.fill(J + ' input >> nth=1', dono.key.hex()); await cta(1500); t = await erro()
    ok(T + 'a chave da própria carteira não serve: podia levantar dinheiro', 'levantar dinheiro' in t, t)
    await pg.fill(J + ' input >> nth=1', agente.key.hex()); await cta(1500); t = await e.txt(L); ok(T + 'as duas ligadas', t.count('Ligada, conta') == 2 and 'Ligada, conta de teste' in t, t)
    tudo = await pg.evaluate('JSON.stringify(localStorage)'); ok(T + 'as chaves das corretoras não ficam no browser', not any(x in tudo for x in (k.SEGREDO, k.CHAVE, agente.key.hex(), dono.key.hex())))
    await pg.fill(L + ' input[aria-label="Valor máximo de cada ordem"]', '1000'); await pg.keyboard.press('Tab'); await e.esperar(700); ok(T + 'o limite por ordem muda no servidor', d.d['limites']['ordem'] == 1000, d.d['limites'])
    await e.toque(L + ' [role=radio]:has-text("Real")', 500); t = await e.txt(J); ok(T + 'passar para a conta real pede confirmação', 'dinheiro verdadeiro' in t and 'Kraken' in t and 'Hyperliquid' in t, t); await cta(1500)
    await e.foto('real-conta')
    if not e.movel: await e.toque(L + ' button:text-is("Fechar")', 400)

    # ---------- Abrir ----------
    await e.ir('grafico', 700)
    if e.movel: await e.toque('#g-abrir .long', 500)
    grupo = lambda onde, q: f'{onde} .saidas >> nth={q}'
    await pg.fill(B + ' input[aria-label="Valor da posição"]', '200'); await pg.fill(B + ' input[aria-label="Preço do stop"]', r(.96)); await pg.fill(B + ' input[aria-label="Preço do alvo"]', r(1.03)); await e.toque(f'{grupo(B, 1)} >> button:has-text("50 %")')
    await e.ate("!document.querySelector('#ordem .cta').disabled"); await e.foto('real-bilhete'); await e.toque(B + ' .cta', 600); t = await e.txt(J); ok(T + 'a ordem verdadeira pede confirmação, com a corretora e o valor', 'SOL' in t and ('Kraken' in t or 'Hyperliquid' in t) and '200' in t and not k.pos and not h.pos, t)
    await cta(600); POS = "document.querySelectorAll('#posicoes .pos').length"; await e.ate(POS, lambda n: n == 1, 20); f, onde = (k, 'Kraken') if k.pos else (h, 'Hyperliquid'); q = lambda: abs(next(iter(f.pos.values()))['q']) if f.pos else 0; total = q()
    def postas():
        """O que está posto na corretora: [(tipo, preço, quantidade)], do preço mais baixo ao mais alto"""
        if f is k: v = [('limite' if o['orderType'] == 'lmt' else o['orderType'], o.get('stopPrice') or o.get('limitPrice'), o['unfilledSize']) for o in k.ordens.values()]
        else: v = [('limite' if not o['isTrigger'] else 'stop' if 'Stop' in o['orderType'] else 'take_profit', float(o['triggerPx'] if o['isTrigger'] else o['limitPx']), float(o['sz'])) for o in h.ordens.values()]
        return sorted(v, key=lambda o: o[1])
    v = postas(); ok(f'{T}abre na {onde}, com o stop e metade no alvo', perto(total * px, 200 / px) or abs(total * px - 200) < px * .02 and [x[0] for x in v] == ['stop', 'limite'] and perto(v[0][1], .96) and perto(v[1][1], 1.03) and abs(v[1][2] - total / 2) <= .01, (total, v))
    await e.ir('posicoes', 700); t = await e.txt('.pos'); ok(T + 'o cartão mostra a posição da corretora', onde in t and 'Alvo 50 %' in t and r(.96) in t, t); await e.foto('real-posicao')

    # ---------- Mudar o stop e juntar stops parciais ----------
    campo = lambda n: f'{J} input[aria-label="Preço do {n}"]'
    async def guardar():
        await e.toque(J + ' .d-fim .cta', 300); await e.ate("!document.querySelector('#caixa').open", segundos=25); await e.esperar(500)
    await e.toque('.p-saida >> nth=0', 500); await pg.fill(campo('stop'), r(.95)); await e.toque(f'{J} .a-juntar:visible >> nth=0') if await pg.locator(f'{grupo(J, 0)} >> .a-juntar:visible').count() else None
    await guardar(); v = postas(); ok(T + 'mudar o stop da posição muda-o na corretora, e o alvo parcial fica', [x[0] for x in v] == ['stop', 'limite'] and perto(v[0][1], .95), (v, await erro()))
    await e.toque('.p-saida >> nth=0', 500); await e.toque(f'{grupo(J, 0)} >> button:has-text("50 %")'); await pg.fill(campo('stop'), r(.98)); await e.toque(f'{J} .saidas >> nth=0 >> .a-juntar'); await pg.fill(campo('stop 2'), r(.94)); await e.foto('real-stops')
    await guardar(); v = postas(); ok(T + 'dois stops de metade, cada um na sua ordem', [x[0] for x in v] == ['stop', 'stop', 'limite'] and perto(v[0][1], .94) and perto(v[1][1], .98) and all(abs(x[2] - total / 2) <= .011 for x in v), (v, await erro()))
    t = await e.txt('.pos'); ok(T + 'e o cartão mostra-os', '2 parciais' in t and t.count('Stop 50 %') == 2, t); await e.foto('real-parciais')

    # ---------- O preço chega ao primeiro ----------
    s = next(iter(f.pos)); f.disparar(s, px * .979); await e.ate("document.querySelector('.pos').textContent.split('Stop').length - 1", lambda n: n == 2, 25); t = await e.txt('.pos'); v = postas()
    ok(T + 'quando um dispara, fecha só a parte dele e a app vê-o', abs(q() - total / 2) <= .011 and '1 parcial' in t, (q(), total, t, v))

    # ---------- Fechar ----------
    await e.toque('.p-fechar', 500); await e.toque(J + ' button:has-text("50 %")'); await e.toque(J + ' .d-fim .cta', 300); await e.ate("!document.querySelector('#caixa').open", segundos=25); ok(T + 'fechar metade a mercado', abs(q() - total / 4) <= .011, (q(), total))
    await e.toque('.p-fechar', 500); await e.toque(J + ' button:has-text("100 %")'); await e.toque(J + ' .d-fim .cta', 300); await e.ate(POS, lambda n: n == 0, 25); ok(T + 'fechar tudo: não fica posição nem ordem nenhuma na corretora', not f.pos and not f.ordens and await pg.evaluate(POS) == 0, (f.pos, f.ordens))

    # ---------- Uma ordem limite ----------
    await e.ir('grafico', 700)
    if e.movel: await e.toque('#g-abrir .short', 500)
    else: await e.toque(B + ' [role=radio]:has-text("Short")')
    await e.toque(B + ' button:has-text("Limite")'); await pg.fill(B + ' input[aria-label="Preço da ordem limite"]', r(1.02)); await pg.fill(B + ' input[aria-label="Valor da posição"]', '150'); await pg.fill(B + ' input[aria-label="Preço do stop"]', r(1.05))
    await e.ate("!document.querySelector('#ordem .cta').disabled"); await e.toque(B + ' .cta', 600); await cta(1500); f = k if k.ordens else h; v = postas(); ok(T + 'ordem limite posta na corretora', [x[0] for x in v] == ['limite'] + ['stop'] * (f is h) and perto(v[0][1], 1.02) and perto(v[-1][1], 1.05 if f is h else 1.02), v)  # na Hyperliquid, o stop vai agarrado a ela
    await e.ir('posicoes', 900); await e.foto('real-ordem'); x = '#posicoes button:has-text("Cancelar"):visible'
    if not await pg.locator(x).count(): await e.toque('#posicoes [role=tab]:has-text("Ordens"), #posicoes button:has-text("Ordens")', 500)
    await e.toque(x, 1500); ok(T + 'e cancela-se', not k.ordens and not h.ordens, (k.ordens, h.ordens))

    # ---------- Sem o servidor ----------
    await srv.close(); await conta(); await e.ate("/chegar ao servidor/.test(document.querySelector('#conta').textContent)", segundos=40); t = await e.txt(L); ok(T + 'se o servidor cair, a app diz', 'Não consegui chegar ao servidor' in t, t); await e.foto('real-sem-servidor')
    await sk.close(); await sh.close(); await e.fechar()
correr(prova)
