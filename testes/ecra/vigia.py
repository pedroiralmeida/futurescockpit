# As posições abertas quando alguma coisa corre mal: preços errados, corretoras caladas ou em baixo, a app fechada, dois separadores ao mesmo
# tempo, o relógio do dispositivo errado. Os preços são de uma praça a fingir (praca.py), para a prova ser sempre a mesma.
import json, time
from base import correr, ok, numero, ESTADO, LOCAL
from praca import Praca
from abertura import com_posicao, agora, POS, ESTADO_DE

P = lambda i: f"JSON.parse(localStorage['{ESTADO}']).sim.posicoes['{i}']"
GANHO = lambda moeda: f"[...document.querySelectorAll('#posicoes .pos')].find(x => x.textContent.includes('{moeda}'))?.querySelector('.p-ganho').innerText.replace(/\\s+/g, ' ')"
ALARME = "(() => { const a = document.querySelector('#alarme'); return !a.hidden && a.innerText; })()"

async def prova(e, p, url):
    T = e.nome + ': '
    async def abrir(praca, estado=None, antes=None, visto=None, esperar=True):
        e.erros = []
        async def liga(c):
            await praca.ligar(c)
            if antes: await antes(c)
        s = estado or com_posicao(); v = visto or agora(); s['sim']['visto'] = v
        await e.abrir(p, url, moeda='SOL', estado=s, antes=liga, esperar=False, local={'visto': v}); await e.ate("document.documentElement.dataset.pronta === '1'")
        if e.movel: await e.ir('posicoes', 200)
        if esperar: await e.ate(GANHO('SOL') + "?.includes('$')", segundos=20)
    async def fim(praca): praca.parar(); await e.b.close()
    async def estado_de(i): return await e.pg.evaluate(P(i))
    erros = lambda: [x for x in e.erros if x.startswith('ERRO')]

    # ---------- Em direto ----------
    q = Praca(); await abrir(q); q.px['SOL'] = 97; await e.ate(GANHO('SOL') + "?.includes('−')"); a = await estado_de('p1'); q.px['SOL'] = 94.9; q.tique()
    v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada'); x = await estado_de('p1'); ok(T + 'o preço chega ao stop: a posição fecha uma vez, a mercado, e a outra fica', v == 'fechada' and a['estado'] == 'aberta' and x['motivo'] == 'stop' and len([y for y in x['eventos'] if y.get('pnl') is not None]) == 1 and 94.8 < x['saida'] < 94.95 and (await estado_de('p2'))['estado'] == 'aberta', x)
    t = await e.txt('#avisos'); ok(T + '  e diz-se logo', 'SOL: saiu no stop' in t, t); await fim(q)

    q = Praca(); await abrir(q); antes = await e.pg.evaluate(GANHO('SOL')); visto = []
    for mau in (10, 0, -5, 1000, 88, 1e-9):
        q.so[('kraken', 'SOL')] = mau; q.tique('SOL'); await e.esperar(120); visto.append(await e.pg.evaluate(GANHO('SOL'))); q.so.clear(); q.tique('SOL'); await e.esperar(150)
    x = await estado_de('p1'); ok(T + 'preços errados soltos (10 vezes menos, zero, negativo, 10 vezes mais): nada fecha, nem se vê um ganho que não existe', x['estado'] == 'aberta' and all(y == antes for y in visto) and not erros(), (visto, antes, x['estado']))
    q.so[('kraken', 'SOL')] = 10; await e.esperar(20000); t = await e.pg.evaluate(ALARME) or ''; x = await estado_de('p1'); ok(T + 'a Kraken insiste num preço 10 vezes mais baixo do que o das outras: não se mexe, e avisa', x['estado'] == 'aberta' and 'não bate certo' in t, (x['estado'], t)); await e.foto('preco-estranho')
    q.so.clear(); v = await e.ate(ALARME, lambda x: not x); q.px['SOL'] = 94.9; v2 = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada'); ok(T + '  volta ao normal, e o stop continua a funcionar', not v and v2 == 'fechada', (v, v2)); await fim(q)
    q = Praca(); await abrir(q); q.px['SOL'] = 60; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 20); x = await estado_de('p1'); perda = x['realizado'] - x['comissoes']; ok(T + 'uma queda de 40 % a sério, em todas as bolsas: sai, e a perda não passa da margem', v == 'fechada' and -201 < perda < -100, (v, perda)); await fim(q)

    # O preço da Hyperliquid vem em direto. Perguntar por ele trazia o das moedas todas: com uma posição lá, eram 65 MB por hora
    perguntas = lambda: sum(1 for x in q.pedidos if x[1] == 'hyperliquid' and (x[4] or {}).get('type') == 'metaAndAssetCtxs')
    for direto in (True, False):
        q = Praca(); q.sem_direto = not direto; await abrir(q); await e.esperar(5000); n = perguntas(); await e.esperar(13000); n = perguntas() - n; q.px['BTC'] = 53000; v = await e.ate(ESTADO_DE('p2'), lambda x: x == 'fechada', 20); x = await estado_de('p2')
        ok(T + ('Hyperliquid em direto: não se volta a perguntar pelo preço' if direto else '  sem a ligação em direto, pergunta-se de quatro em quatro segundos') + ', e o stop sai', (n <= 1 if direto else n >= 3) and v == 'fechada' and x['motivo'] == 'stop', (n, v, x.get('motivo'))); await fim(q)
    q = Praca(); await abrir(q); await e.esperar(4000); q.hiper[-1]['aberta'] = False; q.px['BTC'] = 53000; v = await e.ate(ESTADO_DE('p2'), lambda x: x == 'fechada', 25); ok(T + '  e se ela se calar a meio, volta a perguntar, e o stop sai', v == 'fechada', v); await fim(q)

    # ---------- Corretoras que falham ----------
    q = Praca(); await abrir(q); q.congelada = True; v = await e.ate(GANHO('SOL'), lambda x: 'preço de há' in (x or ''), 50); ok(T + 'a ligação da Kraken fica muda: a posição diz que o preço está parado', 'preço de há' in (v or ''), v); await e.foto('preco-parado')
    q.picos['SOL'] = [(time.time() + 1, 94.5, 100)]; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 100); x = await estado_de('p1'); ok(T + '  e o stop é visto pelas velas', v == 'fechada' and x['motivo'] == 'stop' and abs(x['saida'] - 95) < .1, (v, x.get('saida'))); n = len(q.kraken); q.congelada = False; ok(T + '  sem deixar de tentar ligar outra vez', n > 1, n); await fim(q)
    q = Praca(); await abrir(q); q.cortar(); await e.esperar(4000); q.px['SOL'] = 94.9; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25); ok(T + 'a ligação cai: volta sozinha em segundos, e o stop funciona', v == 'fechada', v); await fim(q)
    q = Praca(); q.sem_nova = True; await abrir(q); q.px['SOL'] = 94.9; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25); ok(T + 'a ligação nova da Kraken não abre: passa sozinha para a antiga', v == 'fechada' and any(not x['nova'] for x in q.kraken), v); await fim(q)
    q = Praca(); q.fora = {'hyperliquid'}; await abrir(q); await e.esperar(2500); q.px['SOL'] = 94.9; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 20); q.px['BTC'] = 53000; v2 = await e.ate(ESTADO_DE('p2'), lambda x: x == 'fechada', 100); ok(T + 'a Hyperliquid em baixo: o stop da Kraken funciona, e o da Hyperliquid vê-se pelas velas da Binance', v == 'fechada' and v2 == 'fechada', (v, v2)); await fim(q)
    q = Praca(); await abrir(q); q.sem_livro.add('kraken'); q.cortar(); await e.esperar(5000); await e.toque('#posicoes .pos:has(b:text-is("SOL")) .p-fechar', 400); await e.toque('#caixa .d-fim .cta', 0); v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25); x = await estado_de('p1'); ok(T + 'fechar sem livro de ordens: fecha ao último preço', v == 'fechada' and abs(x['saida'] - 99.95) < .1, (v, x.get('saida'), await e.txt('#caixa .o-erro'))); await fim(q)

    # ---------- A app fechada ----------
    for nome, pico, quer, motivo in (('tocou no stop e voltou', (-7200, 94.5, 100), 95, 'stop'), ('chegou ao alvo e voltou', (-7200, 100, 111), 110, 'alvo'), ('os dois na mesma vela: conta o pior', (-7200, 94, 111), 95, 'stop')):
        q = Praca(); a = time.time(); q.picos['SOL'] = [(a + pico[0], *pico[1:])]; await abrir(q, visto=agora() - 3 * 3600000 + 60000, esperar=False); v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25); x = await estado_de('p1')
        ok(f'{T}app fechada duas horas, e o preço {nome}', v == 'fechada' and x['motivo'] == motivo and abs(x['saida'] - quer) < .05 and abs(x['fechada'] / 1000 - a + 7200) < 1000, (v, x.get('motivo'), x.get('saida'))); await fim(q)
    q = Praca(); q.picos['SOL'] = [(time.time() - 5 * 3600, 90, 120)]; await abrir(q, visto=agora() - 6 * 3600000); await e.esperar(5000); x = await estado_de('p1'); ok(T + 'o que o preço fez antes de a posição abrir não conta', x['estado'] == 'aberta', x.get('motivo')); await fim(q)
    # O relógio do dispositivo uma hora atrasado: sem o acertar, meia hora antes de abrir parecia ser depois
    async def atrasado(c): await c.add_init_script("{ const r = Date.now, D = Date, falta = 3600000; Date.now = () => r() - falta; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(Date.now()); } }; Date.now = () => r() - falta; }")
    s = com_posicao(); s['sim']['posicoes']['p1'].update(aberta=agora() - 600000, upd=agora() - 600000); q = Praca(); q.picos['SOL'] = [(time.time() - 1800, 90, 100)]; await abrir(q, s, antes=atrasado, visto=agora() - 600000); await e.esperar(6000); x = await estado_de('p1'); d = await e.pg.evaluate(f"JSON.parse(localStorage['{LOCAL}']).desvio"); ok(T + 'relógio uma hora atrasado: a app dá por isso e não fecha nada por engano', x['estado'] == 'aberta' and d and abs(d - 3600000) < 5000, (x['estado'], d, await e.txt('#avisos')))
    q.px['SOL'] = 94.9; v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 20); x = await estado_de('p1'); ok(T + '  e as horas ficam certas', v == 'fechada' and abs(x['fechada'] - agora()) < 60000, x.get('fechada')); await fim(q)
    # Escondida: o browser quase a para, e ao voltar tem de se ver o que se passou
    q = Praca(); await abrir(q); q.congelada = True; q.fora = {'binance', 'vista', 'hyperliquid', 'bitstamp'}; await e.pg.evaluate("Object.defineProperty(document, 'hidden', { get: () => globalThis.__h, configurable: true }); globalThis.__h = true; document.dispatchEvent(new Event('visibilitychange'))"); a = time.time(); await e.esperar(32000); q.picos['SOL'] = [(a + 12, 100, 111)]; q.congelada = False; q.fora = set()
    await e.pg.evaluate("globalThis.__h = false; document.dispatchEvent(new Event('visibilitychange'))"); v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25); x = await estado_de('p1'); ok(T + 'telemóvel no bolso 30 segundos, e o preço passou pelo alvo: conta ao voltar', v == 'fechada' and x['motivo'] == 'alvo', (v, x.get('motivo'))); await fim(q)

    # ---------- Dois separadores ----------
    q = Praca(); await abrir(q); pg2 = await e.c.new_page(); await pg2.goto(url); await pg2.wait_for_timeout(5000); q.px['SOL'] = 94.9; await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 20); await e.esperar(2500); x = await estado_de('p1'); saldo = [numero(await y.evaluate("document.querySelector('#topo .modo b, .modo b').textContent")) for y in (e.pg, pg2)]
    ok(T + 'dois separadores a vigiar: a posição fecha uma vez só, e os dois mostram o mesmo saldo', len([y for y in x['eventos'] if y.get('pnl') is not None]) == 1 and abs(saldo[0] - saldo[1]) < .5, (x['eventos'], saldo))
    await pg2.evaluate("dispatchEvent(new Event('x'))"); await e.pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage['{ESTADO}']); s.sim.posicoes.p2.stop = 51000; s.sim.posicoes.p2.upd = Date.now() + 5; localStorage['{ESTADO}'] = JSON.stringify(s); }})()"); await e.esperar(800)
    t = await pg2.evaluate("document.querySelector('#posicoes .pos')?.innerText || ''"); ok(T + '  um stop mudado num aparece no outro', '51' in t.replace('\u202f', '').replace(' ', ''), t[:200]); await fim(q)

    # ---------- A corretora deixa de ter a moeda ----------
    async def sem_sol(c):
        async def f(r):
            x = await r.fetch(); j = json.loads(await x.text()); j['corretoras']['kraken'].pop('SOL', None); await r.fulfill(response=x, body=json.dumps(j))
        await c.route('**/dados/mercados.json*', f)
    q = Praca(); await abrir(q, antes=sem_sol, esperar=False); await e.esperar(5000); x = await estado_de('p1'); n = await e.pg.evaluate(POS); await e.toque('#posicoes .pos:has(b:text-is("SOL")) .p-fechar', 400); await e.toque('#caixa .d-fim .cta', 0); v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 25)
    ok(T + 'a Kraken deixou de ter a moeda: a posição não é liquidada, continua à vista e pode fechar-se', x['estado'] == 'aberta' and n == 2 and v == 'fechada', (x['estado'], n, v, await e.txt('#caixa .o-erro'))); await fim(q)

    # ---------- Enganos ao abrir ----------
    q = Praca(); await abrir(q); 
    if e.movel: await e.ir('grafico', 300); await e.toque('#g-abrir .long', 500)
    B = '#ordem .o-fim .cta'; await e.pg.fill('#ordem input[aria-label="Valor da posição"]', '300'); await e.toque('#ordem .abas button:has-text("Limite")', 300); await e.pg.fill('#ordem input[aria-label="Preço da ordem limite"]', '1000'); await e.esperar(400); t = await e.txt('#ordem .o-erro'); m = await e.pg.locator(B).is_disabled(); ok(T + 'uma ordem limite com um zero a mais: não deixa enviar, e diz porquê', m and 'abria já' in t, (m, t)); await e.foto('zero-a-mais')
    await e.pg.fill('#ordem input[aria-label="Preço da ordem limite"]', '100,5'); await e.esperar(400); await e.toque(B, 2500); s = await e.estado(); novas = [y for y in s['sim']['posicoes'].values() if y['id'] != 'p1' and y['moeda'] == 'SOL' and not y.get('anulada')]; r = await estado_de('p1'); entrou = novas[0]['entrada'] if novas else [y for y in r['eventos'] if y['tipo'] == 'reforço'][-1]['preco'] if len(r['eventos']) > 1 else None
    ok(T + 'uma ordem limite um pouco acima do preço: executa logo, ao preço do mercado e não ao que se escreveu', entrou and 99.9 < entrou < 100.1, entrou); await fim(q)
correr(prova)
