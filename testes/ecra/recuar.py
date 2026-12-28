# Andar muito para trás no gráfico e voltar: a última vela continua certa, os indicadores não mudam, e as velas antigas não ficam a pesar.
from base import correr, ok, com_grafico
from praca import Praca

FIM = "(() => { const g = __g, s = g.series, v = g.velas, d = (x) => { const a = x.data(); return a.slice(-5).map((y) => [y.time, +(y.value ?? y.close).toFixed(6)]); }; return { n: v.length, noGrafico: s.preco.data().length, u: v.at(-1).c, uGrafico: s.preco.data().at(-1).close, rsi: d(s.rsi), cvd: d(s.cvd), seguidas: v.every((x, i) => !i || x.t - v[i - 1].t === 60) }; })()"
async def prova(e, p, url):
    T, q = e.nome + ': ', Praca()
    async def liga(c): await com_grafico(c); await q.ligar(c)
    await e.abrir(p, url, moeda='SOL', tf='1m', antes=liga, esperar=False, estado={'prefs': {'aba': {'preco': True, 'rsi': True, 'cvd': True, 'oi': False, 'liq': False}}}); await e.ate("globalThis.__g?.velas.length && !__g.aCarregar", segundos=15); await e.ir('indicadores', 1200)
    recuar = lambda: e.pg.evaluate("__g.chart.timeScale().setVisibleLogicalRange({ from: -20, to: 80 })")
    a = await e.pg.evaluate(FIM)
    for _ in range(9): await recuar(); await e.esperar(450)
    b = await e.pg.evaluate(FIM); ok(T + 'andar para trás carrega mais velas, sem falhas', b['n'] > 5000 and b['seguidas'] and b['noGrafico'] == b['n'], b['n'])
    q.px['SOL'] = 103; q.tique('SOL'); await e.esperar(150); c = await e.pg.evaluate(FIM); await e.esperar(1300); d = await e.pg.evaluate(FIM); ok(T + 'a olhar para trás, o preço novo conta logo e desenha-se em menos de dois segundos', c['u'] == 103 and d['uGrafico'] == 103, (c['u'], c['uGrafico'], d['uGrafico']))
    vista = await e.pg.evaluate("__g.chart.timeScale().getVisibleLogicalRange()"); ok(T + '  sem mexer no sítio para onde se olha', abs(vista['to'] - vista['from'] - 100) < 1 and vista['from'] < 1100, vista)
    # De volta
    await e.pg.evaluate("__g.aoPresente()"); await e.esperar(1500); f = await e.pg.evaluate(FIM); g = await e.ate(FIM, lambda x: x['n'] < 3000, 10); ok(T + 'de volta ao presente, largam-se as velas antigas', g and 1400 < g['n'] < 3000 and g['noGrafico'] == g['n'] and g['seguidas'], (f['n'], g and g['n']))
    ok(T + '  e o RSI e o CVD continuam iguais', all(len(set(dict(f[k][:-1])) & set(dict(g[k][:-1]))) >= 2 and all(abs(x - dict(g[k])[t]) < 1e-4 for t, x in f[k][:-1] if t in dict(g[k][:-1])) for k in ('rsi', 'cvd')), (f['rsi'], g['rsi'], f['cvd'], g['cvd']))
    v = await e.pg.evaluate("(() => { const r = __g.chart.timeScale().getVisibleLogicalRange(); return [r.to - __g.velas.length, r.to - r.from]; })()"); ok(T + '  a olhar para a última vela', -3 < v[0] < 12 and v[1] > 30, v)
    q.px['SOL'] = 104; q.tique('SOL'); await e.esperar(200); h = await e.pg.evaluate(FIM); ok(T + '  e cada preço volta a desenhar-se logo', h['uGrafico'] == 104, h['uGrafico'])
    for _ in range(3): await recuar(); await e.esperar(450)
    i = await e.pg.evaluate(FIM); ok(T + 'andar outra vez para trás volta a carregá-las', i['n'] > g['n'] + 1000 and i['seguidas'], (g['n'], i['n']))
    q.parar(); ok(T + 'sem erros', not [x for x in e.erros if x.startswith('ERRO')], e.erros[:3]); await e.b.close()
correr(prova)
