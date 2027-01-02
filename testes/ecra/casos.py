# Números do ecrã que não batiam com a conta, e a janela "Stop e alvo" aberta enquanto o preço mexe (ver também testes/casos.test.mjs).
#   python3 testes/ecra/casos.py [pc|tel]
import time
from base import ESTADO, correr, junto, numero, ok, posicao
from praca import Praca
POS = f"JSON.parse(localStorage['{ESTADO}']).sim"

async def prova(e, p, url):
    T = e.nome + ': '
    async def abre(posicoes, ordens=None, px=None):
        q, a = Praca(), int(time.time() * 1000); q.px.update(px or {})
        async def liga(c): await q.ligar(c)
        await e.abrir(p, url, moeda='SOL', antes=liga, esperar=False, estado={'sim': {'saldos': {'kraken': 9000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': posicoes(a), 'ordens': ordens(a) if ordens else {}, 'transf': {}, 'visto': a}})
        await e.ate("/\\d/.test(document.querySelector('#t-preco').textContent)"); await e.esperar(1500); return q
    async def fim(q): q.parar(); await e.b.close()

    # ---------- Uma ordem limite para lá do stop da posição que já há ----------
    q = await abre(lambda a: {'p1': posicao('p1', 'SOL', 'long', 'kraken', 3, 1000, 100, a, stop=95)}); pg = e.pg
    if e.movel: await e.toque('#g-abrir .long', 600)
    await e.toque('#ordem button:has-text("Limite")')
    async def ver(px):
        await pg.fill('#ordem input[aria-label="Valor da posição"]', '500'); await pg.evaluate("(x) => { const r = document.querySelector('#ordem input[type=range]'); r.value = x; r.dispatchEvent(new Event('input')); }", 10); await pg.fill('#ordem input[aria-label="Preço da ordem limite"]', str(px))
        await e.ate("[...document.querySelectorAll('#ordem .corretora .c-custo')].some(x => x.textContent.includes('$'))"); await e.esperar(500); return await e.txt('#ordem dl.contas')
    t = await ver(97); ok(T + 'antes do stop é um reforço, e vale o stop que lá está', 'Se bater no stop que já tens (95,00)' in t and numero(t.split('já tens (95,00)')[1].split('$')[0]) < 0, t)
    t = await ver(94); ok(T + 'para lá do stop, quando entrar já não há stop nenhum, e o bilhete di-lo', 'que já tens' not in t and 'Sem stop, podes perder até 50,00' in t, t); await e.foto('bilhete-para-la-do-stop'); await fim(q)

    # ---------- O alvo de metade executa com a janela aberta ----------
    def com_margem(a): x = posicao('p1', 'SOL', 'long', 'kraken', 2, 1000, 100, a, stop=90, alvo=120); x['eventos'][0]['margem'] = 500; return {'p1': x}
    q = await abre(com_margem, lambda a: {'a1': {'id': 'a1', 'tipo': 'fecho', 'pid': 'p1', 'moeda': 'SOL', 'lado': 'long', 'corretora': 'kraken', 'preco': 104, 'qtd': 5, 'estado': 'fecho', 'criada': a - 1000, 'upd': a - 1000}}, {'SOL': 103}); pg = e.pg
    if e.movel: await e.ir('posicoes', 800)
    await e.toque('.pos .p-saidas button', 600); q.px['SOL'] = 104.2; n = await e.ate(f"{POS}.posicoes.p1.eventos.length", lambda v: v == 2, 15); q.px['SOL'] = 103; await e.esperar(2000)
    await pg.fill('#caixa input[aria-label="Preço do stop"]', '99'); await e.toque('#caixa .d-fim .cta', 900); s = await pg.evaluate(f"(() => {{ const s = {POS}; return [s.posicoes.p1.stop, Object.values(s.ordens).map(o => o.estado)]; }})()")
    ok(T + 'ao guardar só o stop, o alvo que já executou não volta', n == 2 and s == [99, ['feita']], (n, s)); await fim(q)

    # ---------- O que se diz e o que a conta mudou ----------
    q = await abre(lambda a: {}); pg = e.pg
    conta = lambda js: pg.evaluate("async () => { const C = await import('./js/conta.js'), livro = (m) => ({ compras: [[m, 1e9]], vendas: [[m, 1e9]] }); " + js + " }")
    abrir = lambda px, c='kraken', v=1000, al=5: f"C.abrirMercado({{ moeda: 'SOL', lado: 'long', corretora: '{c}', valor: {v}, alav: {al}, stop: null, alvo: null }}, livro({px}));"
    s0 = await conta("const s = C.saldo('kraken'); " + abrir(100) + " return s;"); q.px['SOL'] = 100.09; await e.esperar(2500)
    if e.movel: await e.ir('posicoes', 800)
    await e.toque('.pos .p-fechar', 600); await e.toque('#caixa .d-fim .cta', 0); dito = junto(await e.ate("[...document.querySelectorAll('#avisos .aviso')].map(x => x.textContent).find(x => x.includes('fechaste')) || ''"))
    mudou = await conta("return C.saldo('kraken');") - s0; diz = numero(','.join(dito.split(',')[-2:]).split()[-2]) if dito else None; ok(T + 'o aviso de um fecho diz o que a conta ganhou ou perdeu, com as duas comissões', diz is not None and abs(diz - mudou) < .02, (dito, mudou))
    await conta(abrir(91) + " return 1;"); await e.esperar(2500); antes = await e.txt('.pos .p-ganho'); await conta("C.fechar(C.posicoes()[0].id, 0.75, livro(100.09)); return 1;"); await e.esperar(2500); depois = await e.txt('.pos .p-ganho')
    parte = lambda t: numero(t.split('$')[1].split('%')[0]); ok(T + 'fechar uma parte não muda a percentagem do que se ganhou', abs(parte(antes) - parte(depois)) < 2, (antes, depois)); await conta("C.fechar(C.posicoes()[0].id, 1, livro(100.09)); return 1;")
    pagou = await conta(abrir(100, 'hyperliquid', 5000, 10) + " C.avaliar('hyperliquid', 'SOL', 80); return C.comissoesDe('hyperliquid');"); await e.ir('resultados', 1500); await e.toque('#resultados .r-lista button:has-text("liquidado")', 1500); t = await e.txt('#resultados')
    ok(T + 'as comissões de uma posição liquidada são as que ela pagou, e não a margem que se perdeu', 'Comissões:' in t and abs(numero(t.split('Comissões:')[1].split('$')[0]) - pagou) < .02, (t[-600:], pagou)); ok(T + 'sem erros na consola', not e.maus(), e.maus()); await fim(q)
correr(prova)
