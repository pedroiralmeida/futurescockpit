# Aba Bot: a app, o servidor verdadeiro (pasta servidor/) e, no lugar da Aster e da lista do dia, as que fingem ser elas nos testes do bot.
# Precisa das bibliotecas do servidor, e só corre contra os ficheiros desta pasta (ver real.py).
import json, os, sys, tempfile, time
from base import RAIZ, URL, correr, junto, numero, ok
if URL: print('só contra os ficheiros desta pasta'); sys.exit(0)
sys.path[:0] = [os.path.join(RAIZ, 'servidor'), os.path.join(RAIZ, 'servidor', 'testes')]
try:
    import servidor as S
    from aiohttp.test_utils import TestServer
    from aster import AsterAFingir
    from bot import Bot
    from teste_bot import Listas, Praca
except ImportError as x: print(f'sem as bibliotecas do servidor ({x.name}), não se prova'); sys.exit(0)
SENHA = 'senha-de-teste'; Bot.PASSO = 0.4; AsterAFingir.VELHA = 0

async def prova(e, p, url):
    T = e.nome + ': '; B, J = '#bot', '#caixa'; S.VERSAO = '1.4'
    S.ORIGENS.append(url.rstrip('/')); d = S.Dados(tempfile.mkdtemp()); d.d['senha'] = S.resumo(SENHA); s = S.Servidor(d); srv = TestServer(s.app()); await srv.start_server(); casa = str(srv.make_url('')).rstrip('/')
    praca, listas = Praca(time.time, {'CLOUSDT': .5, 'FHEUSDT': .02, 'MAGMAUSDT': 1.3, 'HOMEUSDT': .11}), Listas(); s.bot.c, s.bot.e = AsterAFingir(praca, d.f.parent), listas; hora = lambda: s.bot.horas()
    listas.sinais[hora() // 24] = [('CLO', True), ('FHE', False)]; listas.subida = {'CLO': (.3, .52)}; feita = listas.lista
    async def com_familia(h):
        l = await feita(h); l['familia'] = [{'moeda': m, 'simbolo': m + 'USDT', 'preco': 1, 'cap': 2.1e7, 'cor': .1, 'premio': .001, 'mexe': .2, 'pumps': i, 'fresca': i < 5, 'explodiu': None, 'saltos': 9, 'pontos': 8 - i % 5} for i, m in enumerate(('CLO', 'FHE', 'MAGMA', 'HOME', *(f'M{n}' for n in range(9))))]; return l
    listas.lista = com_familia
    # ---------- Antes de haver servidor, e com um antigo ----------
    await e.abrir(p, url); pg = e.pg; await e.ir('bot', 900); t = await e.txt(B)
    ok(T + 'sem servidor explica o que fazer, com os comandos', 'O bot corre no teu servidor' in t and 'instalar.sh' in t and 'dinheiro é a fingir' in t, t); await e.foto('bot-sem')
    await e.toque(B + ' .cta', 600); ok(T + 'e leva às ligações', 'Ligar às corretoras' in await e.txt('#conta'), await e.txt('#conta'))
    await e.toque('#conta button:has-text("Já instalei")', 400); await pg.fill(J + ' input[aria-label="Endereço do servidor"]', casa); await pg.fill(J + ' input[aria-label="Senha de acesso ao servidor"]', SENHA); await e.toque(J + ' .d-fim .cta', 900)
    if not e.movel: await e.toque('#conta button:text-is("Fechar")', 400)
    await e.ir('bot', 900); t = await e.txt(B); ok(T + 'com um servidor antigo, diz como o atualizar', 'precisa de ser atualizado' in t and '1.4' in t and 'git pull' in t, t)
    S.VERSAO = '1.5'; await e.toque(B + ' button:has-text("Já atualizei")', 900); t = await e.txt(B)
    ok(T + 'aparece a conta do bot, por ligar', '1 000,00 $' in t and 'Ainda não o ligaste' in t, t)
    # ---------- Ligar ----------
    await e.toque(B + ' .b-topo button', 500); t = await e.txt(J); ok(T + 'antes de ligar, diz o que ele vai fazer', 'nível de Fibonacci a partir de +200 %' in t and '2 %' in t and '60 dias' in t and not s.bot.d['desde'], t); await e.foto('bot-ligar')
    await e.toque(J + ' .d-fim .cta', 600); await e.ate("document.querySelectorAll('.b-aposta').length", lambda n: n == 2, 20); t = await e.txt(B)
    ok(T + 'compra as duas, 2 % e 1 %', 'Apostas abertas (2)' in t and t.count('Comprou') == 2 and [round(a['valor'], 1) for a in s.bot.abertas()] in ([20, 10], [20.0, 10.0], [19.5, 10.0]) and len(s.bot.c.c.d['ordens']) == 4, (t, [a['valor'] for a in s.bot.abertas()]))
    v = await pg.evaluate("[...document.querySelectorAll('.b-ponto')].map(x => parseFloat(x.style.left))"); ok(T + 'a régua põe o preço em cima da compra', all(abs(x - 27.9) < .3 for x in v), v)
    ok(T + 'a lista de vigia mostra dez, e o resto a pedido', await pg.locator('.b-vigia').count() == 10 and 'Ver as 13' in t, t); await e.toque(B + ' button:has-text("Ver as 13")'); ok(T + 'todas', await pg.locator('.b-vigia').count() == 13); await e.foto('bot')
    # ---------- O preço triplica ----------
    for o in s.bot.c.c.d['ordens']: o['criada'] -= 120000 # uma ordem só conta a partir do minuto seguinte: aqui não se espera por ele
    praca.por('CLOUSDT', 1.62); await e.ate("document.querySelector('#bot').textContent.includes('metade vendida')", segundos=25); t = await e.txt('.b-aposta'); ok(T + 'no nível de Fibonacci vende metade, e a que mais sobe fica em cima', t.startswith('CLO') and 'metade vendida' in t and '+224 %' in t, t)
    await e.toque('.b-aposta >> nth=0', 500); t = await e.txt(J); ok(T + 'os detalhes de uma aposta', 'Vendeu metade, nível 5,618 +205 %' in t and 'Vende metade no nível 12,414 (+503 %)' in t and 'Chegou a' in t and 'Corta às' in t, t); await e.foto('bot-aposta')
    await e.toque(J + ' button:has-text("Vender já")', 500); t = await e.txt(J); ok(T + 'vender já pede confirmação', 'A estratégia não o faria' in t, t); await e.toque(J + ' .d-fim .perigo', 500)
    await e.ate("document.querySelectorAll('.b-aposta').length", lambda n: n == 1, 25); await e.ate("!!document.querySelector('#bot .fechada')"); t = await e.txt(B + ' .fechada'); g = s.bot.d['apostas'][0]
    ok(T + 'e passa para as fechadas, com o ganho', t.startswith('CLO') and 'Nível 5,618 e à mão' in t and g['estado'] == 'fechada' and abs(numero(t.split('%')[0].split('+')[1]) - g['ganho'] / g['valor'] * 100) < 1, (t, g['ganho'] / g['valor']))
    # ---------- Ajustes ----------
    c = B + ' input[aria-label^="Tamanho de cada"]'; await pg.fill(c, '3'); await pg.keyboard.press('Tab'); await e.esperar(500); ok(T + 'mudar o tamanho das apostas', s.bot.d['fresca'] == .03 and await pg.input_value(c) == '3', s.bot.d['fresca'])
    await pg.fill(c, '40'); await pg.keyboard.press('Tab'); await e.esperar(500); ok(T + 'um tamanho sem sentido não passa', s.bot.d['fresca'] == .03 and await pg.input_value(c) == '3' and 'entre 0,2 % e 10 %' in await e.txt('#avisos'))
    await e.toque(B + ' .seg button:has-text("Fixo")', 600); ok(T + 'vender a +200 % e +500 % certos', s.bot.d['niveis'] is False and await pg.get_attribute(B + ' .seg button:has-text("Fixo")', 'aria-checked') == 'true', s.bot.d['niveis']); await e.toque(B + ' .seg button:has-text("Fibonacci")', 600)
    await pg.locator(B + ' .b-pedir input').click(); await e.esperar(600); ok(T + 'pedir confirmação', s.bot.d['confirmar'] is True)
    listas.sinais[hora() // 24] = [('MAGMA', True), ('HOME', True)]; s.bot.d['feita'] = 0; await e.ate("!!document.querySelector('.b-hoje input')", segundos=25); t = await e.txt(B)
    ok(T + 'a lista fica à espera, e nada se compra', 'falta confirmares' in t and 'Confirmar 2 ordens' in t and len(s.bot.abertas()) == 1, t); await pg.locator('.b-hoje:has-text("HOME") input').click(); await e.esperar(300)
    await pg.evaluate("document.querySelector('#bot .b-esq').scrollTop = 0; document.querySelector('#bot').scrollTop = 0"); await e.foto('bot-confirmar'); await e.toque(B + ' .cta:has-text("Confirmar 1 ordem")', 500)
    await e.ate("[...document.querySelectorAll('.b-aposta b')].some(x => x.textContent === 'MAGMA')", segundos=25); t = await e.txt('.b-hoje >> nth=1'); ok(T + 'compra só a que ficou com o visto', sorted(a['moeda'] for a in s.bot.abertas()) == ['FHE', 'MAGMA'] and 'Tiraste-a da lista' in t, (t, [a['moeda'] for a in s.bot.abertas()]))
    # ---------- O travão, recomeçar, desligar, e o servidor em baixo ----------
    s.bot.d['travado'] = 'A conta caiu mais de 25 % desde o máximo.'; await e.ate("!document.querySelector('.b-alarme').hidden", segundos=15); ok(T + 'o travão vê-se', 'O bot travou' in await e.txt('.b-alarme')); await e.foto('bot-travado')
    await e.toque('.b-alarme button', 400); await e.toque(J + ' .d-fim .cta', 700); ok(T + 'e tira-se', not s.bot.d['travado'])
    await e.toque(B + ' .c-linha button:has-text("Recomeçar")', 400); await pg.fill(J + ' input', '50'); await e.toque(J + ' .d-fim .perigo', 300); ok(T + 'recomeçar com pouco de mais não deixa', 'entre 100 $' in await e.txt(J + ' .o-erro')); listas.sinais.clear()
    await pg.fill(J + ' input', '2 500'); await e.toque(J + ' .d-fim .perigo', 1200); await e.ate("document.querySelector('#bot .sa-grande').textContent.startsWith('2')"); ok(T + 'recomeça com 2 500 $, sem apostas', s.bot.d['capital'] == 2500 and not s.bot.d['apostas'] and '2 500,00 $' in await e.txt(B) and s.bot.d['confirmar'], await e.txt(B))
    await e.toque(B + ' .b-topo button', 400); await e.toque(J + ' .d-fim .perigo', 700); ok(T + 'desligar', not s.bot.d['ligado'] and 'Desligado' in await e.txt('.b-estado'), await e.txt('.b-estado'))
    ok(T + 'nada passa da largura do ecrã', await pg.evaluate("[...document.querySelectorAll('#bot *')].filter(x => x.offsetParent && x.getBoundingClientRect().right > innerWidth + 1).map(x => x.className).slice(0, 5).join()") == '')
    await srv.close(); await e.ate("/chegar ao servidor/.test(document.querySelector('.b-estado').textContent)", segundos=40); ok(T + 'com o servidor em baixo diz isso, e fica o que se sabia', 'Não consegui chegar ao servidor' in await e.txt('.b-estado') and '2 500,00 $' in await e.txt(B), await e.txt('.b-estado'))
    await e.fechar()
correr(prova)
