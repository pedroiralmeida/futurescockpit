# Saldos: o que há em cada conta, passar dinheiro de uma para outra, juntar uma wallet, e usar outra corretora por causa de uma moeda
import json, time
from base import correr, ok, numero, posicao

SIM = "JSON.parse(localStorage['futurescockpit.estado.v1']).sim"
ENDERECO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'

async def prova(e, p, url):
    await e.abrir(p, url); pg, T = e.pg, e.nome + ': '
    agora = int(time.time() * 1000)
    def por(s, px):
        s['sim']['posicoes'] = {'a1': posicao('a1', 'BTC', 'long', 'hyperliquid', 3, 900, px * .995, agora, stop=round(px * .97), alvo=round(px * 1.04))}; s['sim']['visto'] = agora
    await e.semear(por)
    async def topo(): return next((t.replace('\u202f', ' ').replace('\xa0', ' ') for t in await pg.evaluate("[...document.querySelectorAll('.modo')].filter(x => x.offsetParent).map(x => x.querySelector('b').textContent)")), '')
    saldo = lambda nome: pg.evaluate("n => { const l = [...document.querySelectorAll('#saldos .sa-linha')].find(x => x.querySelector('.sa-nome b')?.textContent === n); return l ? l.querySelector('.sa-saldo b').textContent : ''; }", nome)
    form = lambda q: pg.locator(f'#saldos .sa-form select[aria-label="{q}"]')
    Q = '#saldos input[aria-label="Quanto passar"]'
    await e.ir('saldos', 1200)
    await e.ate("/\\d/.test(document.querySelector('#saldos .sa-grande')?.textContent || '')")
    tot = numero(await e.txt('#saldos .sa-grande')); cada = [numero(await saldo(n)) for n in ('Kraken', 'Bitstamp', 'Hyperliquid')]
    ok(T + 'uma linha por corretora em uso', cada[0] == 1000 and cada[1] == 1000 and abs(cada[2] - 999.64) < 0.02, cada)
    aberto = numero(await pg.evaluate("document.querySelectorAll('#saldos .sa-nums dd')[2].textContent"))
    ok(T + 'o total é a soma das contas mais o que está em aberto', abs(tot - sum(cada) - aberto) < 0.6, (tot, cada, aberto))
    ok(T + 'livre e em margem', numero(await pg.evaluate("document.querySelectorAll('#saldos .sa-nums dd')[1].textContent")) == 300, await e.txt('#saldos .sa-nums'))

    # Passar 250 da Kraken para a Hyperliquid
    await form('De').select_option('kraken'); await form('Para').select_option('hyperliquid'); await pg.fill(Q, '250'); await e.esperar(300)
    t = await e.txt('#saldos .sa-form .contas'); ok(T + 'antes de passar, diz quanto chega, a comissão e a rede', '249,00 USDC' in t and '1,00 $' in t and 'Arbitrum One' in t, t)
    await e.toque('#saldos .sa-form .cta', 500)
    ok(T + 'o dinheiro muda de sítio, menos a comissão', numero(await saldo('Kraken')) == 750 and abs(numero(await saldo('Hyperliquid')) - 1248.64) < 0.02, (await saldo('Kraken'), await saldo('Hyperliquid')))
    ok(T + 'fica na lista das transferências', 'Kraken para Hyperliquid' in await e.txt('#saldos .sa-hist') and '249,00 USDC' in await e.txt('#saldos .sa-hist') and 'null' not in await e.txt('#saldos .sa-hist'), await e.txt('#saldos .sa-hist'))
    await e.foto('saldos')
    await pg.fill(Q, '5000'); await e.esperar(200); ok(T + 'mais do que há não deixa', 'Só tens 750,00 $ livres na Kraken' in await e.txt('#saldos .sa-form .o-erro') and await pg.locator('#saldos .sa-form .cta').is_disabled(), await e.txt('#saldos .sa-form .o-erro'))
    await e.toque('#saldos .sa-virar'); ok(T + 'o botão do meio troca o sentido', [await form('De').input_value(), await form('Para').input_value()] == ['hyperliquid', 'kraken'])
    await form('De').select_option('kraken'); ok(T + 'escolher a mesma conta nos dois lados também troca', [await form('De').input_value(), await form('Para').input_value()] == ['kraken', 'hyperliquid'])
    await form('De').select_option('bitstamp'); await e.toque('#saldos .sa-form .fichas button:last-child'); ok(T + '100 % é tudo o que está livre', await pg.input_value(Q) == '1000', await pg.input_value(Q))
    await pg.fill(Q, '')

    # Uma wallet
    async def janela(nome, end, usdt=''):
        await pg.fill('dialog[open] input[aria-label="Nome"]', nome); await pg.fill('dialog[open] input[aria-label^="Endereço"]', end); await pg.fill('dialog[open] input[aria-label="USDT simulados"]', usdt)
        await e.toque('dialog[open] button:has-text("Juntar"), dialog[open] button:has-text("Guardar")', 700)
    await e.toque('#saldos .sa-juntar', 500); await janela('Rabby', ENDERECO.replace('5aAe', '5aAE')); ok(T + 'um endereço com uma letra trocada é recusado', 'não está certo' in await e.txt('dialog[open] .o-erro'), await e.txt('dialog[open]'))
    await janela('Rabby', ENDERECO, '200'); ok(T + 'a wallet aparece, com o que tem', numero(await saldo('Rabby')) == 200 and '200,00 USDT' in await e.txt('#saldos .sa-linha:last-of-type'), await e.txt('#saldos .sa-lista'))
    w = await pg.evaluate("[...document.querySelectorAll('#saldos select')[0].options].at(-1).value"); await form('De').select_option(w); await e.esperar(300)
    ok(T + 'para uma corretora só se passa USDC, e avisa que a wallet só tem USDT', await pg.locator('#saldos .sa-form .seg').is_hidden() and 'USDC' in await e.txt('#saldos .sa-form .fim') and 'tens USDT' in await e.txt('#saldos .sa-form .o-erro'), await e.txt('#saldos .sa-form'))
    await e.toque(f'#saldos .sa-linha:has-text("Rabby") .icone', 500); await pg.fill('dialog[open] input[aria-label="Nome"]', 'Fria'); await e.toque('dialog[open] button:has-text("Guardar")', 700); ok(T + 'mudar o nome', numero(await saldo('Fria')) == 200, await e.txt('#saldos .sa-lista'))
    await e.foto('saldos-wallet')

    # Escolher as corretoras
    await e.toque('#saldos .sa-titulo button', 500); await e.foto('saldos-mudar')
    n = await pg.locator('#saldos .sa-lista input[type=checkbox]').count(); ok(T + 'as seis corretoras, com os saldos por escrever', n == 6 and await pg.input_value('#saldos input[aria-label="Saldo na Kraken"]') == '750', n)
    await pg.locator('#saldos .c-linha:has-text("Aster") input[type=checkbox]').click(); await e.esperar(300); ok(T + 'são no máximo três', 'no máximo 3' in await e.txt('#avisos'), await e.txt('#avisos'))
    await pg.locator('#saldos .c-linha:has-text("Hyperliquid") input[type=checkbox]').click(); await e.esperar(300); ok(T + 'com uma posição aberta não dá para a tirar', 'tens BTC aberto' in await e.txt('#avisos'), await e.txt('#avisos'))
    await e.toque('#saldos .sa-titulo button', 400)

    # SKYAI só existe na Aster: o bilhete resolve isso
    await e.ir('grafico', 500); await e.toque('#escolher-moeda', 500) if e.movel else None
    lista = '#troca' if e.movel else '#moedas'
    await pg.fill(f'{lista} input[type=search]', 'SKYAI'); await e.esperar(900); await pg.locator(f'{lista} [data-moeda=SKYAI], {lista} button:has-text("SKYAI")').first.click(); await e.pronto()
    if e.movel: await e.toque('#g-abrir .long', 700)
    ok(T + 'SKYAI: diz em que corretora existe', 'Existe na Aster' in await e.txt('#ordem .o-erro') and 'Usar a Aster' in await e.txt('#ordem .o-fim'), await e.txt('#ordem .o-fim'))
    await e.toque('#ordem .o-fim .simples', 600); await e.foto('usar-aster')
    ok(T + 'pergunta que corretora sai, e a que tem uma posição não pode', await pg.locator('dialog[open] input[type=radio]').count() == 3 and await pg.locator('dialog[open] label:has-text("Hyperliquid") input').is_disabled(), await e.txt('dialog[open]'))
    ok(T + '  sugere a que tem menos moedas', await pg.locator('dialog[open] label:has-text("Bitstamp") input').is_checked(), await e.txt('dialog[open]'))
    await e.toque('dialog[open] button:has-text("Trocar")', 900)
    sim = await pg.evaluate(SIM); ok(T + 'o dinheiro da que sai passa para a nova', any(t['de'] == 'bitstamp' and t['para'] == 'aster' and t['valor'] == 1000 for t in sim['transf'].values()), sim['transf'])
    await pg.fill('#ordem input[aria-label="Valor da posição"]', '300'); await e.ate("!document.querySelector('#ordem .cta').disabled", segundos=25)
    ok(T + 'o custo na Aster é calculado', '$' in await e.txt('#ordem .corretoras') and 'Aster' in await e.txt('#ordem .corretoras'), await e.txt('#ordem .corretoras')); await e.foto('skyai-bilhete')
    await e.toque('#ordem .cta', 1500)
    x = await e.ate(f"Object.values({SIM}.posicoes).find(p => p.moeda === 'SKYAI') || null"); ok(T + 'abre SKYAI na Aster, com a comissão dela', x and x['corretora'] == 'aster' and abs(x['comissoes'] / (x['qtd'] * x['entrada']) - 0.0004) < 1e-6, x)
    await e.ir('posicoes', 900); await e.foto('skyai-posicao')
    await e.toque('.pos:has-text("SKYAI") .p-fechar', 700); await e.toque('#caixa .d-fim .cta', 1500)
    x = await e.ate(f"Object.values({SIM}.posicoes).find(p => p.moeda === 'SKYAI' && p.estado === 'fechada') || null"); ok(T + 'e fecha', bool(x), x)

    # Falta dinheiro na corretora: um toque leva à transferência já preenchida
    await e.ir('grafico', 500)
    if e.movel: await e.toque('#g-abrir .long', 700)
    await pg.fill('#ordem input[aria-label="Valor da posição"]', '4000'); await e.ate("/Passar dinheiro/.test(document.querySelector('#ordem .o-fim').textContent)", segundos=20)
    ok(T + 'se só falta dinheiro lá, oferece passá-lo', 'Passar dinheiro para a Aster' in await e.txt('#ordem .o-fim'), await e.txt('#ordem .o-fim'))
    await e.toque('#ordem .o-fim .simples', 1200); q = await pg.input_value(Q)
    ok(T + 'e abre a transferência preenchida', await pg.evaluate('document.body.dataset.ecra') == 'saldos' and await form('Para').input_value() == 'aster' and await form('De').input_value() != 'aster' and 300 < numero(q) < 400, (await form('De').input_value(), await form('Para').input_value(), q))
    await e.foto('saldos-pedido')
    largura = await pg.evaluate('[innerWidth, document.documentElement.scrollWidth]'); ok(T + 'nada sai para fora do ecrã', largura[1] <= largura[0], largura)
    ok(T + 'o total do topo é o da aba', (await topo()) == await e.txt('#saldos .sa-grande'), (await topo(), await e.txt('#saldos .sa-grande')))
    await e.fechar()
    await real(type(e)(e.nome), p, url)

async def real(e, p, url):
    """A conta real, contra um servidor a fingir: a app não manda dinheiro, mostra os passos. As wallets leem-se das redes (também a fingir)."""
    T = e.nome + ' (conta real): '; J = {'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
    async def servidor(r):
        c = {'versao': '1.1', 'limites': {'ordem': 1000, 'alav': 10}, 'corretoras': {i: {'ligada': i != 'bitstamp', 'ambiente': 'real'} for i in ('kraken', 'bitstamp', 'hyperliquid')}} if r.request.url.endswith('/estado') else {'saldos': {'kraken': {'total': 500, 'livre': 500}, 'hyperliquid': {'total': 300, 'livre': 200}}, 'posicoes': [], 'ordens': [], 'erros': {}}
        await r.fulfill(status=200, headers=J, body=json.dumps(c))
    async def no(r): # USDC na Arbitrum: 120. USDT na Ethereum: 50. O resto: zero.
        if r.request.method == 'OPTIONS': return await r.fulfill(status=204, headers=J)
        para = r.request.post_data_json['params'][0]['to'].lower(); q = {'0xaf88d065e77c8cc2239327c5edb3a432268e5831': 120, '0xdac17f958d2ee523a2206206994597c13d831ec7': 50}.get(para, 0)
        await r.fulfill(status=200, headers=J, body=json.dumps({'jsonrpc': '2.0', 'id': 1, 'result': '0x' + format(q * 10 ** 6, '064x')}))
    async def antes(c):
        await c.route('https://servidor.teste/**', servidor)
        for x in ('arb1.arbitrum.io', '*.publicnode.com', 'mainnet.base.org', 'bsc-dataseed.bnbchain.org'): await c.route(f'https://{x}/**', no)
        await c.grant_permissions(['clipboard-read', 'clipboard-write'])
        s = {'v': 1, 'wallets': {'w-1': {'id': 'w-1', 'nome': 'Rabby', 'endereco': ENDERECO, 'criada': 1, 'upd': 1}}}
        await c.add_init_script(f"if (!localStorage['futurescockpit.estado.v1']) localStorage['futurescockpit.estado.v1'] = {json.dumps(json.dumps(s))};")
    await e.abrir(p, url, antes=antes, local={'modo': 'real', 'servidor': {'url': 'https://servidor.teste', 'chave': 'x'}}); pg = e.pg
    await e.ir('saldos', 1500); await e.ate("/170,00/.test(document.querySelector('#saldos .sa-lista').textContent)", segundos=20)
    t = await e.txt('#saldos .sa-lista'); ok(T + 'só as corretoras ligadas, e a wallet com o que tem nas redes', '500,00' in t and '300,00' in t and '170,00' in t and '120,00 USDC + 50,00 USDT' in t and 'Bitstamp' not in t, t)
    form = lambda q: pg.locator(f'#saldos .sa-form select[aria-label="{q}"]'); Q = '#saldos input[aria-label="Quanto passar"]'
    await form('De').select_option('w-1'); await form('Para').select_option('kraken'); await e.esperar(300); ok(T + 'da wallet só conta o que está na Arbitrum', '120,00 $ livres' in await e.txt('#saldos .sa-form'), await e.txt('#saldos .sa-form'))
    await form('De').select_option('kraken'); await form('Para').select_option('hyperliquid'); await pg.fill(Q, '100'); await e.esperar(300)
    ok(T + 'o botão mostra os passos, não manda dinheiro', await e.txt('#saldos .sa-form .cta') == 'Ver os passos'); await e.toque('#saldos .sa-form .cta', 600); await e.foto('saldos-passos')
    t = await e.txt('dialog[open]'); ok(T + 'para a Hyperliquid, o dinheiro passa pela wallet e só depois entra', 'wallet com que lá entras' in t and 'carrega em Deposit' in t and '99,00 USDC' in t, t)
    c = 'dialog[open] .entrada:has(input[aria-label="Endereço de destino"]) button'; await e.toque(c, 400); ok(T + 'sem endereço, não deixa copiar', 'Falta o endereço' in await e.txt('dialog[open] .o-erro'), await e.txt('dialog[open] .o-erro'))
    await pg.fill('dialog[open] input[aria-label="Endereço de destino"]', ENDERECO.lower()); await e.toque(c, 500); ok(T + 'com ele certo, copia', await pg.evaluate('navigator.clipboard.readText()') == ENDERECO, await e.txt('dialog[open] .o-erro'))
    await e.toque('dialog[open] .d-fim button', 500); await e.toque('#saldos .sa-form .cta', 600); ok(T + 'e fica guardado para a próxima', await pg.input_value('dialog[open] input[aria-label="Endereço de destino"]') == ENDERECO)
    ok(T + 'nada foi mandado', not Object_keys(await e.estado())); await e.fechar()

def Object_keys(s): return list((s.get('sim') or {}).get('transf') or {})
correr(prova)
