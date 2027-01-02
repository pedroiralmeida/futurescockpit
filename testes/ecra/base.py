# Provas no ecrã: abrem a app num Chrome a sério, com os preços verdadeiros, e mexem nela como uma pessoa.
#
#   pip install playwright && playwright install chromium
#   python3 testes/ecra/posicoes.py                 no PC e no telemóvel, contra os ficheiros desta pasta
#   python3 testes/ecra/posicoes.py tel             só no telemóvel (ou pc)
#   python3 testes/ecra/posicoes.py https://...     contra a app publicada
#   MOTOR=webkit python3 testes/ecra/posicoes.py    no motor do Safari (ou firefox). Precisa de playwright install webkit. As que arrastam com o
#                                                   dedo, ou que leem o que se copiou, só dão no Chrome
#
# As fotografias ficam em FOTOS (por omissão, uma pasta temporária). Sai com erro se alguma prova falhar.
import asyncio, functools, http.server, json, os, re, shutil, sys, tempfile, threading
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FOTOS = os.environ.get('FOTOS') or os.path.join(tempfile.gettempdir(), 'futurescockpit')
os.makedirs(FOTOS, exist_ok=True)
_args = sys.argv[1:]
URL = next((a for a in _args if a.startswith('http')), None)
QUAIS = [a for a in _args if a in ('pc', 'tel')] or ['pc', 'tel']
ESTADO, LOCAL = 'futurescockpit.estado.v1', 'futurescockpit.local.v1'
# O que as bolsas respondem quando um pedido não passa (sítio onde se corre a prova, limite de pedidos): não é culpa da app
REDE = ('fapi', 'bybit', 'bitstamp', 'Okx', 'Failed to fetch', 'ERR_FAILED', 'ERR_TUNNEL', '429', '451', '403', 'closed before', 'Ping received', 'Failed to load resource', 'Service Worker', 'blocked by CORS', 'WebSocket connection to', 'willReadFrequently')

falhas = []
def ok(nome, bem, extra=''):
    if not bem: falhas.append(nome)
    print(('  ok      ' if bem else '  FALHOU  ') + nome, '' if bem else '-> ' + str(extra)[:700], flush=True)
    return bem

def servir(pasta=RAIZ):
    class S(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(S, directory=pasta))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f'http://localhost:{s.server_address[1]}/'

def numero(t):  # "49 199,5 $" -> 49199.5
    t = re.sub(r'[^\d,.\-−]', '', t or '').replace('−', '-').replace('.', '').replace(',', '.')
    return float(t) if re.search(r'\d', t) else None
def junto(t): return ' '.join((t or '').split()).replace('\u202f', ' ').replace('\xa0', ' ')

async def com_grafico(c):
    """Põe o gráfico da app à mão em __g, para se saber o sítio exato de cada vela"""
    async def troca(r):
        x = await r.fetch(); t = await x.text(); m = 'const pegas = new Pegas(grafico);'; assert m in t
        await r.fulfill(response=x, body=t.replace(m, m + 'globalThis.__g = grafico;'))
    await c.route('**/js/main.js*', troca)

# O que se vê mesmo, e está fora das regras do visual (CLAUDE.md): a sair do ecrã pela direita, ou pequeno demais para um dedo
MEDIDAS = """movel => {
  const visto = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width && r.height && s.visibility === 'visible' && +s.opacity > .05 && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth; };
  const desliza = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
  const nome = (e) => (e.getAttribute('aria-label') || e.innerText || e.title || e.className || e.tagName).toString().trim().split('\\n')[0].slice(0, 30);
  const m = { largo: document.documentElement.scrollWidth - innerWidth, fora: [], pequenos: [] };
  for (const e of document.querySelectorAll('body *')) { if (!visto(e)) continue; const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1 && !desliza(e)) m.fora.push(`${nome(e)} (+${Math.round(r.right - innerWidth)})`); }
  // Conta onde o dedo acerta, e não o que se vê: um botão pequeno pode ter uma margem à volta, e uma caixa de escolher tem o nome dela. As ligações no meio de um texto ficam de fora
  const acerta = (e, x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t) || t.closest('label')?.control === e); };
  // Por trás de uma barra que fica sempre à vista, ou fora da parte do ecrã que desliza, está só por deslizar
  const preso = (t, e, v) => { for (let p = t; p && !p.contains(e); p = p.parentElement) if (/sticky|fixed/.test(getComputedStyle(p).position)) return true;
    for (let p = e.parentElement; p; p = p.parentElement) { const r = p.getBoundingClientRect(); if (/auto|scroll/.test(getComputedStyle(p).overflowY) && (v < r.top + 1 || v > r.bottom - 1)) return true; } return false; };
  if (movel) for (const e of document.querySelectorAll('button, a[href], select, input:not([type=hidden])')) {
    if (!visto(e) || getComputedStyle(e).display === 'inline' || e.closest('.pega-caixa')) continue; // as etiquetas do gráfico encostam-se umas às outras quando os preços são quase iguais
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (!acerta(e, x, y)) continue; // está por baixo de outra coisa
    let alto = 1; for (const s of [-1, 1]) for (let d = 1; d <= 40; d++) { const v = y + s * d; if (v < 0 || v >= innerHeight || preso(document.elementFromPoint(x, v), e, v)) { alto += Math.max(0, 24 - d); break; } if (!acerta(e, x, v)) break; alto++; }
    if (alto < 39) m.pequenos.push(`${nome(e)} (${alto})`);
  }
  return m; }"""

class Ecra:
    """Uma janela com a app aberta."""
    def __init__(self, nome): self.nome, self.movel, self.erros = nome, nome == 'tel', []
    async def abrir(self, p, url, ecra='grafico', moeda='BTC', tf='15m', local=None, estado=None, antes=None, largura=None, altura=None, esperar=True):
        """local e estado: o que já está guardado no browser quando a app abre (ver js/loja.js). antes(contexto): para pôr pedidos a fingir."""
        chrome = shutil.which('google-chrome') or shutil.which('chromium') or None
        px = os.environ.get('HTTPS_PROXY')
        motor = os.environ.get('MOTOR', 'chromium')
        self.b = await (p.chromium.launch(executable_path=chrome, args=['--no-sandbox'], proxy={'server': px, 'bypass': 'localhost,127.0.0.1'} if px else None) if motor == 'chromium' else getattr(p, motor).launch())
        w, h = (largura or (393 if self.movel else 1440)), (altura or (852 if self.movel else 900))
        self.c = await self.b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if self.movel else 1, **({} if motor == 'firefox' else {'is_mobile': self.movel}), has_touch=self.movel, locale='pt-PT', timezone_id='Europe/Lisbon', service_workers='block')
        self.pg = await self.c.new_page(); self.url = url
        self.pg.on('console', lambda m: self.erros.append(f'{m.type}: {m.text[:300]}') if m.type in ('error', 'warning') else None)
        self.pg.on('pageerror', lambda e: self.erros.append(f'ERRO {str(e)[:600]}'))
        l = {'moeda': moeda, 'tf': tf, 'ecra': ecra, 'semBarra': True, 'sync': {'calado': True}, **(local or {})}
        await self.c.add_init_script(f"if (!localStorage['{LOCAL}']) localStorage['{LOCAL}'] = {json.dumps(json.dumps(l))};")
        if estado: await self.c.add_init_script(f"if (!localStorage['{ESTADO}']) localStorage['{ESTADO}'] = {json.dumps(json.dumps({'v': 1, **estado}))};")
        if antes: await antes(self.c)
        await self.pg.goto(url, timeout=60000)
        if esperar: await self.pronto()
        return self
    async def pronto(self):
        """Espera pelas velas e pelo preço"""
        for _ in range(120):
            if await self.pg.evaluate("!!document.querySelector('#t-preco') && /\\d/.test(document.querySelector('#t-preco').textContent) && !!document.querySelector('#tela canvas')"): break
            await self.pg.wait_for_timeout(300)
        await self.pg.wait_for_timeout(3000)
    async def px(self): return numero(await self.pg.inner_text('#t-preco'))
    async def esperar(self, ms): await self.pg.wait_for_timeout(ms)
    async def ate(self, js, quer=bool, segundos=14):
        """Espera até a expressão dar o que se quer, e devolve o último valor"""
        v = None
        for _ in range(segundos * 4):
            v = await self.pg.evaluate(js)
            if quer(v): return v
            await self.pg.wait_for_timeout(250)
        return v
    async def toque(self, sel, ms=300):
        l = self.pg.locator(sel).first
        await (l.tap() if self.movel else l.click()); await self.pg.wait_for_timeout(ms)
    async def fechar_ja(self, vezes=5):
        """Carrega em "Fechar … a mercado". Com muitas provas de seguida, a corretora pode recusar o livro de ordens: a app diz para tentar outra vez, e tenta-se."""
        for _ in range(vezes):
            await self.toque('#caixa .d-fim .cta', 0)
            r = await self.ate("(() => { const c = document.querySelector('#caixa'); return !c.open ? 'feito' : c.querySelector('.d-fim .cta').disabled ? '' : c.querySelector('.o-erro')?.textContent; })()", segundos=20)
            if 'não respondeu' not in (r or ''): return r
            await self.pg.wait_for_timeout(5000)
        return r
    async def ir(self, sitio, ms=500):
        """Muda de ecrã, pelos botões que se veem. No computador as posições já estão à vista em Negociar. No telemóvel, Em alta está dentro de Moedas e
        Resultados dentro de Posições: carrega-se em baixo e, se for preciso, em cima."""
        toca = lambda sel: self.pg.evaluate("s => { const b = document.querySelector(s); b?.click(); return !!b; }", sel)
        onde = {'quentes': ('quentes', '#alta .q-abas nav button:nth-child(1)'), 'alta': ('quentes', '#quentes .q-abas nav button:nth-child(2)'), 'resultados': ('posicoes', '#posicoes [data-a=resultados]')}
        if await self.pg.evaluate('innerWidth >= 1080'): await toca(f'#abas [data-ir={sitio}]') or await toca('#abas [data-ir=grafico]')
        elif sitio not in onde: await toca(f'#barra [data-ir={sitio}]') or await toca('#abas [data-ir=grafico]')
        elif await self.pg.evaluate('document.body.dataset.ecra') != sitio:
            await toca(f'#barra [data-ir={onde[sitio][0]}]')
            for _ in range(40):
                if await self.pg.evaluate('document.body.dataset.ecra') == sitio or await toca(onde[sitio][1]): break
                await self.pg.wait_for_timeout(200)
        await self.pg.wait_for_timeout(ms)
    async def txt(self, sel):
        l = self.pg.locator(sel).first
        return junto(await l.inner_text()) if await l.count() else ''
    async def medidas(self): return await self.pg.evaluate(MEDIDAS, self.movel)  # { largo, fora, pequenos }
    async def foto(self, nome): await self.pg.screenshot(path=os.path.join(FOTOS, f'{nome}-{self.nome}.png'))
    async def caixa(self, sel):
        b = await self.pg.locator(sel).first.bounding_box(); return b['x'], b['y'], b['width'], b['height']
    async def arrastar(self, x, y, dy, dx=0, largar=True, espera=0):
        """Arrasta com o rato ou com o dedo. Com largar=False fica agarrado (e devolve quem o larga)."""
        if self.movel:
            cdp = await self.c.new_cdp_session(self.pg)
            f = lambda t, a, b: cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [] if t == 'touchEnd' else [{'x': a, 'y': b}]})
            await f('touchStart', x, y); await self.pg.wait_for_timeout(espera)
            for i in range(1, 9): await f('touchMove', x + dx * i / 8, y + dy * i / 8); await self.pg.wait_for_timeout(18)
            async def fim(): await f('touchEnd', 0, 0); await self.pg.wait_for_timeout(450)
        else:
            await self.pg.mouse.move(x, y); await self.pg.mouse.down(); await self.pg.mouse.move(x + dx, y + dy, steps=8)
            async def fim(): await self.pg.mouse.up(); await self.pg.wait_for_timeout(450)
        await self.pg.wait_for_timeout(120)
        if not largar: return fim
        await fim()
    async def estado(self): return await self.pg.evaluate(f"JSON.parse(localStorage['{ESTADO}'] || '{{}}')")
    async def semear(self, muda):
        """Escreve o que fica guardado e volta a abrir a app. 'muda' recebe o estado e o preço atual."""
        px, s = await self.px(), await self.estado()
        s = {'v': 1, **s}; s.setdefault('sim', {'saldos': {'kraken': 1000, 'bitstamp': 1000, 'hyperliquid': 1000}, 'posicoes': {}, 'ordens': {}, 'visto': 0})
        muda(s, px)
        # sem isto, ao sair da página a app voltava a gravar o que tinha
        await self.pg.evaluate(f"t => {{ Storage.prototype.setItem.call(localStorage, '{ESTADO}', t); }}", json.dumps(s))
        await self.pg.reload(); await self.pronto()
        return px
    def maus(self): return [e for e in self.erros if not any(x in e for x in REDE)]
    async def fechar(self):
        ok(f'{self.nome}: sem erros na consola', not self.maus(), self.maus()[:5]); await self.b.close()

def posicao(i, moeda, lado, corretora, alav, valor, entrada, agora, stop=None, alvo=None, horas=3):
    q = valor / entrada
    return {'id': i, 'moeda': moeda, 'lado': lado, 'corretora': corretora, 'alav': alav, 'qtd': q, 'entrada': entrada, 'margem': valor / alav, 'stop': stop, 'alvo': alvo, 'aberta': agora - horas * 3600000, 'estado': 'aberta',
            'comissoes': valor * 0.0004, 'realizado': 0, 'eventos': [{'t': agora - horas * 3600000, 'tipo': 'abrir', 'qtd': q, 'preco': entrada, 'comissao': valor * 0.0004}], 'upd': agora}

def correr(prova):
    """prova(ecra, p, url) corre uma vez no PC e outra no telemóvel"""
    async def tudo():
        url = URL or servir()
        async with async_playwright() as p:
            for q in QUAIS:
                print(f'--- {"computador" if q == "pc" else "telemóvel"} ---', flush=True)
                await prova(Ecra(q), p, url)
        print(f'{len(falhas)} falhas' if falhas else 'tudo certo'); sys.exit(1 if falhas else 0)
    asyncio.run(tudo())
