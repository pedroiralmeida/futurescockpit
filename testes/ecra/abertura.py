# A app tem de abrir sempre, mostrar as posições e deixar fechá-las, mesmo com alguma coisa avariada: sem rede, com uma bolsa em baixo ou a
# responder disparates, com o que está guardado no browser estragado, ou com ficheiros da app que não chegam.
import json, time
from base import correr, ok, posicao, ESTADO, LOCAL
from praca import Praca

agora = lambda: int(time.time() * 1000)
def com_posicao(**x):
    """Um long de SOL na Kraken e um short de BTC na Hyperliquid, abertos há 3 horas"""
    a = agora(); ps = [posicao('p1', 'SOL', 'long', 'kraken', 5, 1000, 100, a, stop=95, alvo=110), posicao('p2', 'BTC', 'short', 'hyperliquid', 5, 1000, 50000, a, stop=52500)]
    for x in ps: x['upd'] = x['aberta'] # não se mexeu nelas desde que abriram: as velas daí para a frente contam
    return {'sim': {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': {p['id']: p for p in ps}, 'ordens': {}, 'transf': {}, 'visto': a}, **x}
POS = "document.querySelectorAll('#posicoes .pos').length"
ESTADO_DE = lambda i: f"JSON.parse(localStorage['{ESTADO}']).sim.posicoes['{i}'].estado"

async def prova(e, p, url):
    T = e.nome + ': '
    async def abrir(praca, estado=None, antes=None, **k):
        """Uma janela nova, já nas posições. Devolve quando elas lá estão, ou ao fim de uns segundos"""
        e.erros = []
        async def liga(c):
            await praca.ligar(c)
            if antes: await antes(c)
        await e.abrir(p, url, moeda='SOL', estado=com_posicao() if estado is None else estado, antes=liga, esperar=False, local={'visto': agora(), **k.get('local', {})}); await e.ate(POS, segundos=8)
        if e.movel: await e.ir('posicoes', 200)
        return e.pg
    async def fim(praca): praca.parar(); await e.b.close()
    async def fecha(i='p1', moeda='SOL', segundos=30):
        """Fecha a posição pelo botão, como uma pessoa. Devolve o estado em que ela ficou"""
        await e.toque(f'#posicoes .pos:has(b:text-is("{moeda}")) .p-fechar', 400); await e.toque('#caixa .d-fim .cta', 0); await e.ate("!document.querySelector('#caixa').open", segundos=segundos); return await e.pg.evaluate(ESTADO_DE(i))
    erros = lambda: [x for x in e.erros if x.startswith('ERRO')]

    # ---------- Rede ----------
    q = Praca(); q.fora = {'tudo'}; await abrir(q); n = await e.pg.evaluate(POS); t = await e.txt('#posicoes'); ok(T + 'sem rede nenhuma: abre e mostra as posições', n == 2 and 'SOL' in t and not erros(), (n, t, erros())); await e.foto('sem-rede')
    q.fora = set(); await e.pg.evaluate("dispatchEvent(new Event('online'))"); v = await e.ate("document.querySelector('#posicoes .p-ganho b:not([hidden])')?.textContent", segundos=25); ok(T + 'quando a rede volta, os números aparecem sozinhos', bool(v), await e.txt('#posicoes')); await fim(q)
    for s in ('binance', 'hyperliquid', 'kraken', 'vista'):
        for como in ('fora', 'lixo', 'calados'):
            q = Praca(); getattr(q, como).add(s); await abrir(q); outra = 'BTC' if s == 'kraken' else 'SOL'
            v = await e.ate(f"[...document.querySelectorAll('#posicoes .pos')].find(x => x.textContent.includes('{outra}'))?.querySelector('.p-ganho b:not([hidden])')?.textContent", segundos=20); r = await fecha('p2' if outra == 'BTC' else 'p1', outra)
            ok(f'{T}{s} {"em baixo" if como == "fora" else "a responder disparates" if como == "lixo" else "sem responder"}: vê-se o ganho da outra posição e fecha-se', bool(v) and r == 'fechada' and not erros(), (v, r, erros(), await e.txt('#caixa .o-erro'))); await fim(q)

    # ---------- O que está guardado no browser ----------
    async def estragar(c, valor): await c.add_init_script(f"if (!sessionStorage.semeado) {{ sessionStorage.semeado = 1; localStorage['{ESTADO}'] = {json.dumps(valor)}; }}")
    for nome, valor in (('cortado a meio', json.dumps(com_posicao())[:300]), ('vazio', ''), ('um número', '7'), ('uma lista', '[]'), ('partes trocadas', json.dumps({'v': 1, 'sim': {'posicoes': [], 'ordens': 5, 'saldos': None}, 'prefs': 3, 'desenhos': 'x'}))):
        q = Praca(); await abrir(q, antes=lambda c, valor=valor: estragar(c, valor)); v = await e.ate("/\\d/.test(document.querySelector('#t-preco').textContent)", segundos=15); ok(f'{T}estado {nome}: a app abre na mesma', v and not erros(), erros()); await fim(q)
    a = com_posicao(); boas = a['sim']['posicoes']; a['sim']['posicoes'] = {'nula': None, 'txt': 'abc', 'meia': {'id': 'meia', 'estado': 'aberta'}, 'nan': {**boas['p1'], 'id': 'nan', 'qtd': None}, 'nova': {**boas['p1'], 'id': 'nova', 'corretora': 'corretora-nova'}, **boas}; a['sim']['ordens'] = {'x': None, 'y': {'id': 'y', 'estado': 'pendente'}}
    q = Praca(); await abrir(q, a); v = await e.ate("document.querySelector('#posicoes .p-ganho b:not([hidden])')?.textContent", segundos=15); t = await e.txt('#posicoes'); q.px['SOL'] = 94; f = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 15)
    ok(T + 'registos estragados no meio: as posições boas aparecem e o stop delas funciona', bool(v) and 'SOL' in t and 'BTC' in t and f == 'fechada' and not erros(), (v, t, f, erros())); await fim(q)
    # Sem lugar para guardar: a app avisa, em vez de perder a posição calada
    q = Praca(); await abrir(q, antes=lambda c: c.add_init_script(f"const s = Storage.prototype.setItem; let cheio = false; globalThis.encher = (x) => (cheio = x); Storage.prototype.setItem = function (k, v) {{ if (cheio) throw new DOMException('cheio', 'QuotaExceededError'); return s.call(this, k, v); }};"))
    await e.ate("document.querySelector('#posicoes .p-ganho b:not([hidden])')?.textContent"); await e.pg.evaluate('encher(true)'); await e.toque('#posicoes .pos:has(b:text-is("SOL")) .p-fechar', 400); await e.toque('#caixa .d-fim .cta', 0); await e.ate("!document.querySelector('#caixa').open", segundos=20)
    v = await e.ate("/guardar/i.test(document.body.innerText) && document.querySelector('.alarme')?.innerText", segundos=6); ok(T + 'sem espaço para guardar: diz logo', bool(v), await e.txt('#avisos')); await e.foto('sem-espaco')
    await e.pg.evaluate('encher(false)'); v = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 40); ok(T + '  e guarda assim que puder', v == 'fechada', v); await fim(q)
    for nome, s in (('o browser não deixa guardar nada', "Object.defineProperty(globalThis, 'localStorage', { get() { throw new DOMException('negado', 'SecurityError'); } });"), ('sem base de dados do browser', "Object.defineProperty(globalThis, 'indexedDB', { get() { throw new DOMException('negado', 'SecurityError'); } });")):
        q = Praca(); await abrir(q, antes=lambda c, s=s: c.add_init_script(s)); v = await e.ate("/\\d/.test(document.querySelector('#t-preco').textContent)", segundos=15); ok(f'{T}{nome}: a app abre na mesma', v and not erros(), erros()); await fim(q)
    # O que estava guardado estraga-se e, nesse arranque, a base de dados do browser não responde à primeira (acontece). O que se guardar a seguir não pode escrever por cima da
    # cópia que lá está: é a única que ainda tem as posições.
    bd = """{ const abre = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, v) { const que = sessionStorage.avaria; if (!que || n !== 'futurescockpit-copia' || globalThis.jaAbriu) return abre.call(this, n, v); globalThis.jaAbriu = 1; if (que === 'muda') return {};
      const r = {}; setTimeout(() => { const x = abre.call(this, n, v); x.onupgradeneeded = (e) => r.onupgradeneeded?.(e); x.onsuccess = (e) => { r.result = x.result; r.onsuccess?.(e); }; x.onerror = (e) => { r.error = x.error; r.onerror?.(e); }; }, 4000); return r; }; }"""
    muda = lambda n: e.pg.evaluate(f"import('./js/loja.js').then((m) => m.mudarPrefs({{ alav: {n} }}))")
    for como, nome, antes_de, depois_de in (('muda', 'não responde à primeira', 10500, 3500), ('lenta', 'demora quatro segundos', 1200, 5000)):
        q = Praca(); await abrir(q, antes=lambda c: c.add_init_script(bd)); await e.ate(POS, lambda n: n == 2); await muda(3); await e.esperar(3000)
        await e.pg.evaluate(f"(a) => {{ localStorage.setItem('{ESTADO}', '{{\"v\":1,\"sim\":{{\"posi'); sessionStorage.avaria = a; }}", como); await e.pg.reload(); await e.ate("document.documentElement.dataset.pronta === '1'"); await e.esperar(antes_de); await muda(4); await e.esperar(depois_de)
        await e.pg.evaluate('delete sessionStorage.avaria'); await e.pg.reload(); n = await e.ate(POS, lambda n: n == 2, 12); ok(f'{T}o que estava guardado estragou-se, e a cópia {nome}: as posições voltam', n == 2, n); await fim(q)

    # ---------- Ficheiros da app que não chegam ----------
    async def falhar(c, que, vezes):
        n = [0]
        async def f(r):
            n[0] += 1
            await (r.abort('connectionfailed') if n[0] <= vezes else r.continue_())
        await c.route(f'**/{que}*', f)
    q = Praca(); await abrir(q, antes=lambda c: falhar(c, 'dados/mercados.json', 2)); v = await e.ate("document.querySelector('#posicoes .p-ganho b:not([hidden])')?.textContent", segundos=25); q.px['SOL'] = 94; f = await e.ate(ESTADO_DE('p1'), lambda x: x == 'fechada', 15)
    ok(T + 'a lista de mercados falha duas vezes: a app insiste, e os stops ficam a ser vigiados', bool(v) and f == 'fechada' and not erros(), (v, f, erros())); await fim(q)
    for que in ('js/grafico.js', 'js/main.js', 'js/vendor/lightweight-charts.mjs', 'js/conta.js'):
        q = Praca(); await abrir(q, antes=lambda c, que=que: falhar(c, que, 999)); t = await e.ate("(() => { const a = document.querySelector('#avaria'); return a && !a.hidden && a.innerText; })()", segundos=25) or ''
        ok(f'{T}{que} não chega: diz que não abriu, mostra as posições que há e como resolver', 'SOL' in t and 'BTC' in t and 'Tentar outra vez' in t, t or 'nada no ecrã')
        if que == 'js/grafico.js': await e.foto('avaria')
        await fim(q)
    q = Praca(); await abrir(q, antes=lambda c: falhar(c, 'js/grafico.js', 1)); v = await e.ate(POS, lambda n: n == 2, 30); ok(T + 'um ficheiro que só falha à primeira: a app volta a tentar sozinha', v == 2, v); await fim(q)
if __name__ == '__main__': correr(prova)
