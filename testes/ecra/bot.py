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
    from pares import Pares
    from desbloqueios import Desbloqueios
    from retiradas import Retiradas
    from teste_bot import Listas, Praca
    from teste_pares import Mundo
    from teste_retiradas import FUTUROS, Mundo as Retira
except ImportError as x: print(f'sem as bibliotecas do servidor ({x.name}), não se prova'); sys.exit(0)
SENHA = 'senha-de-teste'; Bot.PASSO = Pares.PASSO = Retiradas.PASSO = Desbloqueios.PASSO = 0.4; Retiradas.PERGUNTA = 0; AsterAFingir.VELHA = 0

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
    # ---------- Só com o funding ----------
    P = B + ' .b-bloco:has(h2:text-is("Só com o funding"))'; w = Mundo(); w.t = time.time(); w.taxa = {('kraken', 'NVDA'): .0002, ('bitstamp', 'LINK'): .0004, ('kraken', 'HYPE'): .0003, ('hyperliquid', 'HYPE'): -.0002}; w.preco = {'LINK': 7.8, 'HYPE': 68.9, 'NVDA': 136.9}; s.pares.p = w; t = await e.txt(P)
    ok(T + 'os pares de funding explicam-se, e estão desligados', 'ação em token na Kraken' in t and 'fica o funding' in t and 'A fingir' in t and '1 000 $ à parte' in t and not s.pares.d['desde'], t)
    await pg.evaluate("[...document.querySelectorAll('#bot h2')].find(x => x.textContent === 'Só com o funding').scrollIntoView()"); await e.toque(P + ' button:text-is("Ligar")', 400); await e.ate("document.querySelectorAll('#bot .b-bloco:nth-last-child(3) .fechada').length", lambda n: n == 3, 15); t = await e.txt(P); x = {y['moeda']: y for y in s.pares.abertos()}
    ok(T + 'ligados, abrem a ação e as duas diferenças que há, do lado certo', 'Pares abertos 3 de 5' in t and 'Token comprado e futuro vendido, na Kraken' in t and '+0,04 % por dia' in t and 'Comprada na Kraken, vendida na Bitstamp' in t and 'Comprada na Hyperliquid, vendida na Kraken' in t and '+0,12 % por dia' in t and '+0,15 % por dia' in t and x['HYPE']['compra'] == 'hyperliquid', t); await e.foto('bot-pares')
    await e.toque(P + ' .fechada:has-text("NVDA")', 500); t = await e.txt(J); ok(T + 'os detalhes de uma ação', 'NVDA, só com o funding' in t and '$ do token na Kraken, a 136,9' in t and '$ do futuro na Kraken, a 136,8' in t and 'Funding por dia' in t and 'Ver no gráfico' not in t and 'Juros' not in t, t); await e.foto('bot-acao'); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    linha = "[...document.querySelectorAll('#bot .fechada')].find(x => x.textContent.includes('NVDA')).textContent"; antes = await pg.evaluate(linha); x['NVDA']['juros'] = .25; s.pares.contas(x['NVDA']); await e.ate(f'{linha} !== {json.dumps(antes)}', segundos=20)
    await e.toque(P + ' .fechada:has-text("NVDA")', 500); t = await e.txt(J); ok(T + 'e os juros, quando os há', 'Juros da Kraken 0,250 $' in t, t); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    await e.toque(P + ' .fechada:has-text("LINK")', 500); t = await e.txt(J); ok(T + 'os detalhes de um par', 'LINK, só com o funding' in t and '90,90 $ na Kraken' in t and 'na Bitstamp, a 7,799' in t and 'Diferença por dia' in t and 'Comissões até agora' in t, t); await e.foto('bot-par'); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    w.taxa[('bitstamp', 'LINK')] = -.002; w.t += 86400 * 4; s.pares.agora = w.agora; await e.ate("[...document.querySelectorAll('#bot button')].some(x => x.textContent === 'Ver o par fechado')", segundos=25); await e.toque(P + ' button:has-text("Ver o par fechado")', 300); t = await e.txt(P)
    ok(T + 'quando a diferença acaba, fecha', 'Fechados com ganho' in t and 'Esconder os fechados' in t and [y['moeda'] for y in s.pares.d['pares'] if y['estado'] == 'fechado'] == ['LINK'], t); await e.toque(P + ' .fechada:has-text("LINK") >> nth=-1', 400); ok(T + 'e diz porquê', 'a diferença acabou' in await e.txt(J), await e.txt(J)); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    await e.toque(P + ' button:text-is("Desligar")', 700); t = await e.txt(P); ok(T + 'desligados, acompanham o que está aberto', not s.pares.d['ligado'] and 'não abre mais nenhum' in t and s.pares.abertos(), t)
    como = s.como_esta; s.como_esta = lambda: S.web.json_response({k: v for k, v in json.loads(como().text).items() if k != 'pares'}); await e.ate("/versão 1\\.8/.test(document.querySelector('#bot').textContent)", segundos=15); t = await e.txt(P); ok(T + 'com um servidor 1.5, diz como o atualizar', 'git pull' in t and 'versão 1.8' in t, t); s.como_esta = como
    # ---------- Moedas que a Binance retira ----------
    P = B + ' .b-bloco:has(h2:text-is("Moedas que a Binance retira"))'; r = s.retiradas; w = Retira(); w.t = time.time(); w.tem_ = {'aster': {'GUA', 'LYN'}, 'hyperliquid': set(), 'kraken': {'PNUT'}}; w.preco = {'GUA': .033, 'LYN': .014, 'PNUT': .05}; r.a = r.s = w; r.agora = w.agora; t = await e.txt(P)
    ok(T + 'explica-se, e está desligado', 'vende-a a descoberto' in t and 'seis horas depois' in t and '1 000 $ à parte' in t and '5 % em cada moeda' in t and 'nos de antes, não' in t and not r.d['desde'], t)
    ver = "[...document.querySelectorAll('#bot h2')].find(x => x.textContent.startsWith('Moedas que')).scrollIntoView()"; await pg.evaluate(ver); await e.toque(P + ' button:text-is("Ligar")', 700); t = await e.txt(P); ok(T + 'ligado, fica à espera do próximo', 'À espera do próximo anúncio' in t and 'Valor 1 000,00 $' in t and r.d['ligado'], t)
    w.anuncia(FUTUROS, 'GUAUSDT, LYNUSDT, PNUTUSDT and ZZZUSDT', ha=60); await e.ate(f"/Vende às/.test(document.querySelector('#bot').textContent)", segundos=25); t = await e.txt(P); ok(T + 'visto um anúncio, diz o que vai vender e quando', 'A Binance vai retirar a GUA, a LYN, a PNUT e a ZZZ. Vende às' in t and not r.d['vendas'], t); await pg.evaluate(ver); await e.foto('bot-retira')
    w.t += 600; await e.ate("[...document.querySelectorAll('#bot .fechada')].filter(x => x.textContent.includes('Vendida na')).length", lambda n: n == 3, 25); w.preco['GUA'] = .02; await e.ate("[...document.querySelectorAll('#bot .fechada')].some(x => /GUA\\+39 %/.test(x.textContent.replace(/\\s/g, ' ')))", segundos=25); t = await e.txt(P)
    ok(T + 'dez minutos depois vende as que há, e diz da que falta', 'GUA +39 % Vendida na Aster Compra às' in t and 'PNUT −0,3 % Vendida na Kraken' in t and 'ficou por vender a ZZZ (não está em nenhuma das três)' in t, t); await pg.evaluate(ver); await e.foto('bot-retiradas')
    await e.toque(P + ' .fechada:has-text("GUA")', 500); t = await e.txt(J); ok(T + 'os detalhes de uma', 'GUA, retirada pela Binance' in t and 'na Aster, a 0,032' in t and 'Compra de volta' in t and 'conta-se no fim' in t and '(+39,2 %)' in t, t); await e.foto('bot-retirada'); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    w.t += 6 * 3600; await e.ate("[...document.querySelectorAll('#bot button')].some(x => x.textContent === 'Ver as 3 vendas fechadas')", segundos=25); await e.toque(P + ' button:has-text("vendas fechadas")', 300); t = await e.txt(P); ok(T + 'seis horas depois compra de volta', 'Com ganho 1 de 3' in t and 'Esconder as fechadas' in t and not r.abertas() and '1 019,' in t, t)
    await e.toque(P + ' .fechada:has-text("GUA")', 500); t = await e.txt(J); ok(T + 'e diz porquê', 'Comprou de volta' in t and 'passaram seis horas' in t, t); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    await e.toque(P + ' button:text-is("Desligar")', 700); t = await e.txt(P); ok(T + 'desligar', 'Desligado.' in t and not r.d['ligado'], t)
    # ---------- Antes dos grandes desbloqueios ----------
    P = B + ' .b-bloco:has(h2:text-is("Antes dos grandes desbloqueios"))'; u = s.desbloqueios; w = Retira(); w.t = time.time(); hoje = int(w.t // 86400); w.tem_ = {'aster': {'XPL', 'DBR'}, 'hyperliquid': set(), 'kraken': set()}; w.preco = {'XPL': .5, 'DBR': .02, 'BTC': 80000.}; t = await e.txt(P)
    ok(T + 'explicam-se, e estão desligados', 'saem de uma vez muitas moedas novas' in t and 'o mesmo valor de Bitcoin' in t and '1 000 $ à parte' in t and '5 % em cada lado' in t and not u.d['desde'], t); u.s = w; u.agora = w.agora; u.datas = [(hoje + 7, 'XPL', .63), (hoje + 9, 'DBR', .26), (hoje + 30, 'NADA', .5)]
    ver = "[...document.querySelectorAll('#bot h2')].find(x => x.textContent.startsWith('Antes dos')).scrollIntoView()"; await pg.evaluate(ver); await e.toque(P + ' button:text-is("Ligar")', 400); linha = "[...document.querySelectorAll('#bot .fechada')].filter(x => x.textContent.includes('contra a Bitcoin'))"; await e.ate(linha + '.length', lambda n: n == 1, 25)
    w.preco.update(XPL=.4, BTC=88000.); await e.ate(linha + ".some(x => /XPL\\+30 %/.test(x.textContent.replace(/\\s/g, ' ')))", segundos=25); t = await e.txt(P); ok(T + 'a sete dias vende, contra a Bitcoin, e diz as que vêm a seguir', 'XPL +30 % Vendida na Aster, contra a Bitcoin Fecha a' in t and 'A seguir: DBR a' in t and 'saem 26 % das que há' in t and 'NADA' not in t, t); await pg.evaluate(ver); await e.foto('bot-desbloqueios')
    await e.toque(P + ' .fechada:has-text("XPL")', 500); t = await e.txt(J); ok(T + 'os detalhes de um desbloqueio', 'XPL, antes do desbloqueio' in t and '49,95 $ na Aster' in t and 'Comprou de Bitcoin 50,05 $' in t and 'saem 63 % das que há' in t and 'Funding, dos dois lados' in t, t); await e.foto('bot-desbloqueio'); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    w.t = (hoje + 7) * 86400 + 5; await e.ate("[...document.querySelectorAll('#bot button')].some(x => x.textContent === 'Ver a venda fechada')", segundos=25); await e.toque(P + ' button:text-is("Ver a venda fechada")', 300); t = await e.txt(P); ok(T + 'no dia fecha', 'Com ganho 1 de 1' in t and u.d['vendas'][0]['porque'] == 'dia', t); await e.toque(P + ' .fechada:has-text("XPL")', 400); t = await e.txt(J); ok(T + 'e diz porquê', 'chegou o dia' in t, t); await e.toque(J + ' .d-fim button:has-text("Fechar")', 300)
    await e.toque(P + ' button:text-is("Desligar")', 700); t = await e.txt(P); ok(T + 'desligar os desbloqueios', 'Desligado' in t and not u.d['ligado'], t)
    como = s.como_esta; sem = lambda *q: lambda: S.web.json_response({k: v for k, v in json.loads(como().text).items() if k not in q})
    s.como_esta = sem('desbloqueios', 'retiradas'); await e.ate("/versão 1\\.9/.test(document.querySelector('#bot').textContent)", segundos=15); t = await e.txt(B); ok(T + 'com um servidor 1.8, diz como o atualizar, com os comandos uma vez só', 'versão 2.0. No VPS' in t and 'versão 1.9: atualiza-se com os comandos de cima' in t and t.count('git pull') == 1, t)
    s.como_esta = sem('desbloqueios', 'retiradas', 'pares'); await e.ate("/versão 1\\.8/.test(document.querySelector('#bot').textContent)", segundos=15); t = await e.txt(B); ok(T + 'e com um 1.5 também', 'versão 1.8. No VPS' in t and t.count('comandos de cima') == 2 and t.count('git pull') == 1, t); await pg.evaluate(ver); await e.foto('bot-antigo'); s.como_esta = como; await e.ate("!/versão 1\\.8/.test(document.querySelector('#bot').textContent)", segundos=15)
    # ---------- O travão, recomeçar, desligar, e o servidor em baixo ----------
    s.bot.d['travado'] = 'A conta caiu mais de 25 % desde o máximo.'; await e.ate("!document.querySelector('.b-alarme').hidden", segundos=15); ok(T + 'o travão vê-se', 'O bot travou' in await e.txt('.b-alarme')); await e.foto('bot-travado')
    await e.toque('.b-alarme button', 400); await e.toque(J + ' .d-fim .cta', 700); ok(T + 'e tira-se', not s.bot.d['travado'])
    await e.toque(B + ' .c-linha button:has-text("Recomeçar")', 400); await pg.fill(J + ' input', '50'); await e.toque(J + ' .d-fim .perigo', 300); ok(T + 'recomeçar com pouco de mais não deixa', 'entre 100 $' in await e.txt(J + ' .o-erro')); listas.sinais.clear()
    await pg.fill(J + ' input', '2 500'); await e.toque(J + ' .d-fim .perigo', 1200); await e.ate("document.querySelector('#bot .sa-grande').textContent.startsWith('2')"); ok(T + 'recomeça com 2 500 $, sem apostas', s.bot.d['capital'] == 2500 and not s.bot.d['apostas'] and r.d['capital'] == 2500 and not r.d['vendas'] and u.d['capital'] == 2500 and '2 500,00 $' in await e.txt(B) and s.bot.d['confirmar'], await e.txt(B))
    await e.toque(B + ' .b-topo button', 400); await e.toque(J + ' .d-fim .perigo', 700); ok(T + 'desligar', not s.bot.d['ligado'] and 'Desligado' in await e.txt('.b-estado'), await e.txt('.b-estado'))
    ok(T + 'nada passa da largura do ecrã', await pg.evaluate("[...document.querySelectorAll('#bot *')].filter(x => x.offsetParent && x.getBoundingClientRect().right > innerWidth + 1).map(x => x.className).slice(0, 5).join()") == '')
    await srv.close(); await e.ate("/chegar ao servidor/.test(document.querySelector('.b-estado').textContent)", segundos=40); ok(T + 'com o servidor em baixo diz isso, e fica o que se sabia', 'Não consegui chegar ao servidor' in await e.txt('.b-estado') and '2 500,00 $' in await e.txt(B), await e.txt('.b-estado'))
    await e.fechar()
correr(prova)
