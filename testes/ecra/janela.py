# Separar a app do Chrome, no Windows: a ajuda que está em Conta, o comando que ela manda colar, e a instalação dentro da janela que esse comando abre.
# Só no computador. O convite para instalar é do Chrome, e aqui é a fingir.
import base
from base import correr, ok
WINDOWS = '''(() => { const m = globalThis.matchMedia.bind(globalThis), ua = navigator.userAgent.replace(/\\([^)]*\\)/, '(Windows NT 10.0; Win64; x64)'); Object.defineProperty(navigator, 'userAgent', { get: () => ua });
  globalThis.matchMedia = (q) => (/display-mode/.test(q) ? { matches: /standalone/.test(q), addEventListener() {}, removeEventListener() {} } : m(q)); globalThis.__pediu = 0;
  globalThis.__convidar = () => dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { __pediu++; }, userChoice: Promise.resolve({ outcome: 'accepted' }) })); })()'''
base.QUAIS[:] = ['pc']

async def prova(e, p, url):
    T, J = 'janela: ', '#caixa'
    async def antes(c): await c.add_init_script(WINDOWS)
    await e.abrir(p, url, antes=antes, local={'semBarra': False}); pg = e.pg; aberta = lambda: pg.evaluate("!!document.querySelector('#caixa[open]')")
    async def conta():
        await e.toque('button:text-is("Conta")', 600); r = await pg.evaluate("[...document.querySelectorAll('#conta h3')].map((x) => x.textContent)"); return r
    async def ir(fim='', convite=True):
        await pg.goto(url + fim); await e.pronto(); await e.esperar(500)
        if convite: await pg.evaluate('__convidar()'); await e.esperar(400)

    # ---------- A app instalada no Chrome de todos os dias ----------
    c = await conta(); ok(T + 'na app instalada, Conta tem a janela só da app', 'Janela só da app' in c and 'Instalar a app' not in c, c)
    await e.toque('#conta button:text-is("Separar")', 500); t = await e.txt(J); c = await pg.inner_text(J + ' pre'); await e.foto('janela')
    ok(T + 'diz porquê, os passos, e que a conta começa vazia', all(x in t for x in ('as tuas extensões podem ler', 'Windows + R', 'carrega em Instalar', 'conta vazia')), t)
    ok(T + 'o comando abre o Chrome com uma pasta só da app', c == f'chrome --user-data-dir="%LOCALAPPDATA%\\FuturesCockpit" --no-first-run --no-default-browser-check --app={url}?janela', c)
    ok(T + 'e cabe na caixa do Windows + R, que leva 259 letras', len(c.replace(url, 'https://pedroiralmeida.github.io/futurescockpit/')) < 259, len(c))

    # ---------- A janela que o comando abre ----------
    await ir('?janela'); t = await e.txt(J) if await aberta() else ''; await e.foto('janela-instalar')
    ok(T + 'na janela nova, a app propõe logo instalar-se', 'Falta instalar a app' in t and 'barra de tarefas' in t and 'janela' not in pg.url, (t, pg.url))
    await e.toque(J + ' .d-fim button:text-is("Instalar")', 500); ok(T + 'e o botão abre o pedido do Chrome', await pg.evaluate('__pediu') == 1 and not await aberta(), await pg.evaluate('__pediu'))
    await pg.evaluate("dispatchEvent(new Event('appinstalled'))"); a = await e.txt('#avisos'); ok(T + 'instalada, diz que já se pode afixar', 'já se pode afixar' in a, a)
    await ir(convite=False); c = await conta(); ok(T + 'aberta pelo ícone, já não propõe separar nem instalar', 'Janela só da app' not in c and 'Instalar a app' not in c and not await aberta(), c)

    # ---------- Quem não quer instalar ----------
    await ir('?janela'); await e.toque(J + ' .d-fim button:text-is("Agora não")', 400); await ir('?janela'); ok(T + 'depois de "Agora não", não volta a perguntar', not await aberta())
    c = await conta(); t = await e.txt('#conta'); ok(T + 'mas fica em Conta', 'Instalar a app' in c and 'A conta é a mesma' in t and 'Janela só da app' not in c, c)
    # Uma janela aberta com a 1.11.4 só tem a marca desta sessão
    await pg.evaluate("localStorage.removeItem('fc.janela'); sessionStorage.setItem('fc.janela', '1')"); await ir(convite=False); await pg.evaluate("sessionStorage.removeItem('fc.janela')"); await ir(convite=False); c = await conta()
    ok(T + 'uma janela separada com a versão anterior também fica a sabê-lo', 'Janela só da app' not in c, c)
    await e.fechar()

correr(prova)
