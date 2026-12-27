# A conta real quando alguma coisa corre mal, vista na app: a corretora recusa o stop, deixa de responder, só fecha uma parte; o servidor vai
# abaixo a meio de uma ordem. O servidor é o verdadeiro e as corretoras são as que fingem ser elas nos testes dele (ver real.py).
import os, sys, tempfile
from base import RAIZ, URL, LOCAL, correr, ok
if URL: print('só contra os ficheiros desta pasta'); sys.exit(0)
sys.path[:0] = [os.path.join(RAIZ, 'servidor'), os.path.join(RAIZ, 'servidor', 'testes')]
try:
    import corretoras as C, servidor as S
    from aiohttp.test_utils import TestServer
    from falsas import KrakenFalsa
except ImportError as x: print(f'sem as bibliotecas do servidor ({x.name}), não se prova'); sys.exit(0)
from praca import Praca
SENHA = 'senha-de-teste'; S.Servidor.SUMIU = 2

async def prova(e, p, url):
    T = e.nome + ': '; k, q = KrakenFalsa(), Praca(); sk = TestServer(k.app()); await sk.start_server(); C.Kraken.BASE = str(sk.make_url('')).rstrip('/')
    S.ORIGENS.append(url.rstrip('/')); d = S.Dados(tempfile.mkdtemp()); d.d.update(senha=S.resumo(SENHA), corretoras={'kraken': {'chave': k.CHAVE, 'segredo': k.SEGREDO, 'ambiente': 'real'}}, limites={'ordem': 1000, 'teto': 1000}); d.gravar()
    srv = TestServer(S.Servidor(d).app()); await srv.start_server(); porta = srv.port; casa = f'http://127.0.0.1:{porta}'
    await e.abrir(p, url, moeda='SOL', antes=q.ligar, esperar=False, local={'modo': 'real', 'servidor': {'url': casa, 'chave': SENHA}}, estado={'prefs': {'ativas': ['kraken']}}); pg = e.pg
    J, B = '#caixa', '#ordem'; cta = lambda ms=300: e.toque(J + ' .d-fim .cta', ms); ALARME = "(() => { const a = document.querySelector('#alarme'); return a.hidden ? '' : a.innerText; })()"; POS = "document.querySelectorAll('#posicoes .pos').length"
    qtd = lambda: abs(k.pos['PF_SOLUSD']['q']) if k.pos else 0; stops = lambda: sorted(o['stopPrice'] for o in k.ordens.values() if o['orderType'] == 'stop')
    async def abrir(valor='300', stop='95'):
        await e.ir('grafico', 500)
        if e.movel: await e.toque('#g-abrir .long', 500)
        await pg.fill(B + ' input[aria-label="Valor da posição"]', valor); await pg.fill(B + ' input[aria-label="Preço do stop"]', stop); await e.ate("!document.querySelector('#ordem .cta').disabled", segundos=25); await e.toque(B + ' .cta', 500); await cta()
    async def fechar(quanto='100 %'):
        await e.ir('posicoes', 400); await e.toque('.p-fechar', 400); await e.toque(f'{J} button:has-text("{quanto}")'); await cta()
    await e.ate("/\\d/.test(document.querySelector('#t-preco')?.textContent)", segundos=30)

    k.falhar_stop = 6; await abrir(); t = await e.ate(ALARME, lambda x: 'sem o stop' in x, 25); ok(T + 'a Kraken recusa o stop: a app diz que a posição está sem ele, e que o servidor está a tentar', 'SOL na Kraken está sem o stop (95' in t and qtd() > 2.9, (t, qtd())); await e.foto('real-sem-stop')
    if await pg.evaluate("document.querySelector('#caixa').open"): await e.toque(J + ' .d-fim button', 400)
    v = await e.ate("document.querySelector('#caixa').open && document.querySelector('#caixa').innerText", segundos=50); ok(T + '  quando fica, o aviso sai e diz-se o que o servidor fez', 'já estão na Kraken' in (v or '') and stops() == [95] and not await e.ate(ALARME, lambda x: not x), (v, stops())); await e.toque(J + ' .d-fim button', 400)
    k.ordens.clear(); t = await e.ate(ALARME, bool, 25); ok(T + 'o stop desaparece da corretora: a app diz', 'já não está lá' in t, t)
    await e.ir('posicoes', 400); await e.toque('.p-saida >> nth=0', 500); await pg.fill(J + ' input[aria-label="Preço do stop"]', '96'); await cta(); await e.ate("!document.querySelector('#caixa').open", segundos=20); t = await e.ate(ALARME, lambda x: not x, 15); ok(T + '  pondo outro, o aviso sai', stops() == [96] and not t, (stops(), t))
    k.executar('PF_SOLUSD', True, 3, 100, False); t = await e.ate(ALARME, bool, 20); ok(T + 'a posição cresceu no site da corretora: o stop já não chega para tudo, e diz-se', 'só fecha 50' in t, t)
    k.em_baixo = True; t = await e.ate(ALARME, lambda x: 'não consegue falar' in x, 25); n = await pg.evaluate(POS); ok(T + 'a Kraken deixa de responder: a posição continua à vista, com o aviso e o site dela', n == 1 and 'Kraken' in t and await pg.locator('#alarme a').count() == 1, (n, t)); await e.foto('real-corretora-calada'); k.em_baixo = False
    k.parcial = 0.5; await fechar(); t = await e.ate("document.querySelector('#caixa .o-erro')?.textContent", segundos=40); ok(T + 'fechar tudo, e só há quem compre uma parte: diz quanto fechou', 'só fechou 9' in (t or '') and 0 < qtd() < 1, (t, qtd())); k.parcial = 1; await cta(); await e.ate(POS, lambda n: n == 0, 25); ok(T + '  e à segunda fecha o resto', not k.pos and not k.ordens, (k.pos, k.ordens))
    if await pg.evaluate("document.querySelector('#caixa').open"): await e.toque(J + ' .d-fim button', 400)

    # O servidor vai abaixo depois de mandar a ordem e antes de responder à app
    pedidos = lambda: sum(1 for x in k.registo if x[1] == 'sendorder' and x[2].get('orderType') == 'mkt'); antes = pedidos()
    corta = [True]
    async def f(r):
        if corta[0]: x = await r.fetch(); corta[0] = False; await r.abort('connectionreset') # a ordem chegou lá, a resposta não
        else: await r.continue_()
    await e.c.route(f'{casa}/api/ordens', f); await abrir('200', '94'); await e.ate(POS, lambda n: n == 1, 40); await e.esperar(1500); ok(T + 'a resposta perde-se no caminho: a app volta a perguntar, e a ordem não vai duas vezes', pedidos() - antes == 1 and abs(qtd() - 2) < .05 and stops() == [94] and not corta[0], (pedidos() - antes, qtd(), stops()))
    await srv.close(); t = await e.ate(ALARME, lambda x: 'servidor' in x, 30); ok(T + 'servidor em baixo: diz que os stops continuam na corretora, e onde se pode fechar', 'continuam lá' in t and await pg.locator('#alarme a[href*=kraken]').count() == 1 and await pg.evaluate(POS) == 1, t); await e.foto('real-servidor-em-baixo')
    await fechar(); await e.esperar(4000); a = await pg.evaluate("document.querySelector('#caixa').open"); srv = TestServer(S.Servidor(S.Dados(d.f.parent)).app(), port=porta); await srv.start_server(); await e.ate(POS, lambda n: n == 0, 40); ok(T + 'carrega-se em fechar com o servidor em baixo: insiste, e fecha quando ele volta', a and not k.pos and not k.ordens, (a, k.pos))
    ok(T + '  o aviso sai sozinho', not await e.ate(ALARME, lambda x: not x, 20)); await srv.close(); await sk.close(); q.parar(); ok(T + 'sem erros', not [x for x in e.erros if x.startswith('ERRO')], [x for x in e.erros if x.startswith('ERRO')][:3]); await e.b.close()
correr(prova)
