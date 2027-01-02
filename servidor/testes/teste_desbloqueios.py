"""As vendas antes dos grandes desbloqueios, contra três corretoras a fingir: quando abre e fecha, os dois lados e o funding deles, e meses ao acaso com respostas que
faltam e a máquina a ir abaixo, em que cada desbloqueio só conta uma vez.
  python testes/teste_desbloqueios.py [semente] [sessões]"""
import asyncio
import json
import logging
import random
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
import calendario
import desbloqueios as D
from aster import HORA_MS
from corretoras import Erro
from desbloqueios import DIA_MS, Desbloqueios, ler_datas
from retiradas import ONDE, TAXAS, Retiradas
from teste_retiradas import Morreu, Mundo, dono, perto

maus, feitas, HOJE = [], 0, 20802


def ver(nome, certo, *mais):
    global feitas
    feitas += 1
    if not certo:
        maus.append(nome)
        print("FALHOU:", nome, *[str(x)[:700] for x in mais])


def mundo(tem=None, hora=0.01, **preco):
    w = Mundo(); w.t = HOJE * 86400 + hora * 3600; w.preco = {"BTC": 80000.0, **preco}
    for c, m in (tem or {}).items():
        w.tem_[c] = set(m)
    return w


def novo(w, datas, liga=True, pasta=None):
    pasta = pasta or tempfile.mkdtemp()
    b = Desbloqueios(pasta, w, dono(w, pasta, liga), datas, agora=w.agora)
    b.bot.juntar(b)
    return b


async def passa(w, b, horas, passo=300):
    fim = w.t + horas * 3600
    while w.t < fim:
        w.t = min(w.t + passo, fim)
        await b.volta()


async def regras():
    w = mundo({"aster": {"XPL"}, "kraken": {"ONDO"}}, hora=-5, XPL=0.5, ONDO=1.0); datas = [(HOJE + 7, "XPL", 0.63), (HOJE + 8, "ONDO", 0.84), (HOJE + 9, "NADA", 0.2), (HOJE + 300, "XPL", 0.4)]
    b = novo(w, datas, liga=False); await b.volta(); ver("desligado não faz nada", not b.d["vendas"] and not b.d["vistos"] and not b.resumo()["proximos"])
    b.bot.mudar({"ligado": True}); w.ditos.clear(); await passa(w, b, 4.9); r = b.resumo(); ver("oito dias antes ainda não vende, e mostra as que há nos próximos dois meses", not b.d["vendas"] and [(x["moeda"], x["dia"]) for x in r["proximos"]] == [("XPL", HOJE + 7), ("ONDO", HOJE + 8)] and r["marcados"] == 4, r["proximos"])
    await passa(w, b, 0.2); x = b.abertas()[0] if b.abertas() else {}; ver("sete dias antes vende, às 00:00", [y["moeda"] for y in b.abertas()] == ["XPL"] and x["onde"] == "aster" and x["t"] - HOJE * DIA_MS <= 600_000, b.d)
    ver("5 % da conta em cada lado, a mercado, com as duas comissões", perto(x["qtd"], 100) and perto(x["preco"], 0.4995) and perto(x["btc"]["qtd"], 50 / 80000) and perto(x["btc"]["preco"], 80080) and perto(x["comissao"], (49.95 + 50.05) * 0.0004) and perto(x["ganho"], 100 * (0.4995 - 0.5005) + 50 / 80000 * (79920 - 80080) - x["comissao"]), x)
    s = b.bot.saldo(); ver("estão presos os dois lados, e o ganho conta na conta do bot", perto(s["preso"], 49.95 + 50.05) and perto(s["livre"], 1000 - s["preso"]) and perto(s["total"], 1000 + x["ganho"]), s)
    ver("avisa, com a parte que sai, e fica no diário do bot", w.ditos == ["Vendi a descoberto a XPL, contra a Bitcoin: daqui a 7 dias saem 63 % das que há."] and b.bot.d["notas"][-1]["texto"] == w.ditos[0], w.ditos); ver("e fica gravado", json.loads(b.k.f.read_text())["vendas"] == b.d["vendas"])
    w.preco.update(XPL=0.4, BTC=88000.0); await passa(w, b, 1); ver("o ganho é dos dois lados", perto(x["ganho"], 100 * (0.4995 - 0.4004) + 50 / 80000 * (87912 - 80080) - x["comissao"]), x)
    await passa(w, b, 24); ver("no dia seguinte é a vez da outra, na Kraken; a que não há em lado nenhum fica dita", [(y["moeda"], y["onde"]) for y in b.abertas()] == [("XPL", "aster"), ("ONDO", "kraken")], b.abertas())
    await passa(w, b, 24); ver("e não se insiste", b.d["anuncios"][-1]["moeda"] == "NADA" and b.d["anuncios"][-1]["fora"] == "não está em nenhuma das três" and len(b.d["vendas"]) == 2, b.d["anuncios"])
    w.t = (HOJE + 7) * 86400 - 600; w.preco.update(XPL=0.3, BTC=80000.0); await b.volta(); ver("até ao dia fica vendida", x["estado"] == "aberta"); antes = x["ganho"]; await passa(w, b, 0.25)
    ver("no dia, às 00:00, fecha os dois lados", x["estado"] == "fechada" and x["porque"] == "dia" and perto(x["fecho"], 0.3003) and perto(x["btc"]["fecho"], 79920) and x["fim"] - (HOJE + 7) * DIA_MS <= 600_000 and x["ganho"] < antes and "Comprei de volta a XPL: +39,5 %." in w.ditos, (x, w.ditos))
    r = b.resumo(); ver("o resumo", r["contas"]["fechadas"] == 1 and r["contas"]["ganhas"] == 1 and perto(b.bot.saldo()["total"], 1000 + sum(y["ganho"] for y in b.d["vendas"])) and r["antes"] == 7 and json.dumps(r), r)


async def cuidados():
    for faltam, vende in ((7, True), (5, True), (4, False)):
        w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + faltam, "XPL", 0.6)]); await b.volta(); ver(f"ligado a {faltam} dias: {'ainda' if vende else 'já não'} vende", bool(b.abertas()) is vende)
    w = mundo({"aster": {"XPL"}}, XPL=1.0); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); x = b.abertas()[0]; w.preco["XPL"] = 1.49; await passa(w, b, 0.2); ver("sobe 49 %: aguenta", x["estado"] == "aberta"); w.vazio["aster", "XPL"] = 0.8; await passa(w, b, 0.2); ver("e sem ninguém a vender por perto também: não foi a moeda que subiu", x["estado"] == "aberta"); w.vazio = {}; w.preco["XPL"] = 1.51; await passa(w, b, 0.1); ver("sobe 50 %: fecha os dois lados", x["porque"] == "subiu" and -0.54 < x["ganho"] / x["valor"] < -0.5, x)
    # O funding, dos dois lados e com o sinal certo
    w = mundo({"aster": {"XPL"}}, XPL=2.0); w.cobrado = {("aster", "XPL"): [(HOJE * DIA_MS + k * 8 * HORA_MS, 0.001) for k in range(-3, 30)], ("aster", "BTC"): [(HOJE * DIA_MS + k * 8 * HORA_MS, 0.0001) for k in range(-3, 30)]}; b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); await passa(w, b, 24 * 7 + 1, 1800); x = b.d["vendas"][0]
    n = sum(x["t"] < q <= x["contado"] for q, _ in w.cobrado["aster", "XPL"]); ver("quem vendeu a moeda recebe, e quem comprou a Bitcoin paga", x["estado"] == "fechada" and n == 21 and perto(x["funding"], n * (0.001 * x["qtd"] * 2.002 - 0.0001 * x["btc"]["qtd"] * 79920)), (n, x))
    # O que falha
    w = mundo({"aster": {"XPL"}, "kraken": {"XPL"}}); w.fora = {"aster"}; b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); ver("com a Aster calada, vai à Kraken", b.abertas()[0]["onde"] == "kraken")
    w = mundo({"aster": {"XPL"}}); w.fora = {"aster"}; b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await passa(w, b, 24); ver("calada e sem outra: não desiste", not b.d["vendas"] and not b.d["vistos"]); w.fora = set(); await passa(w, b, 0.1); ver("e vende quando ela volta", len(b.abertas()) == 1)
    w = mundo({"aster": {"XPL"}}); w.livre = 1e-6; b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); ver("sem ordens que cheguem: não vende, e diz porquê", not b.d["vendas"] and b.d["anuncios"][-1]["fora"] == "não havia ordens que chegassem", b.d["anuncios"])
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); x = b.abertas()[0]; w.fora = {"funding"}; w.t = (HOJE + 7) * 86400; await passa(w, b, 0.5); ver("no fim espera um bocado pelo funding", x["estado"] == "aberta"); await passa(w, b, 1); ver("mas não mais de uma hora", x["estado"] == "fechada")
    w = mundo({"aster": {"XPL"}}, XPL=1.0); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); x = b.abertas()[0]; w.preco["XPL"] = 0.8; await passa(w, b, 0.1); w.fora = {"aster"}; w.t = (HOJE + 7) * 86400; await passa(w, b, 23, 1800); ver("a corretora calada no dia: espera", x["estado"] == "aberta"); await passa(w, b, 2, 1800); ver("e ao fim de um dia dá-se por fechada ao último preço", x["porque"] == "calada" and perto(x["fecho"], 0.8008), x)
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6), (HOJE + 13, "XPL", 0.3)]); await b.volta(); await passa(w, b, 24 * 6.5, 1800); ver("a mesma moeda, com a primeira ainda aberta: não repete", len(b.d["vendas"]) == 1 and b.d["anuncios"][-1]["fora"] == "já está vendida", b.d["anuncios"])
    nomes = [f"M{i}" for i in range(13)]; w = mundo({"aster": nomes}); b = novo(w, [(HOJE + 7, m, 0.2) for m in nomes]); await b.volta(); ver("vende enquanto houver dinheiro livre: nove, e meia", 9 < b.bot.saldo()["preso"] / 100 <= 10 and len(b.abertas()) == 10 and b.bot.saldo()["livre"] >= 0 and b.d["anuncios"][-1]["fora"] == "já havia 10 vendidas", (len(b.abertas()), b.bot.saldo(), b.d["anuncios"][-1]))
    w = mundo({"aster": nomes}); b = novo(w, [(HOJE + 7, m, 0.2) for m in nomes[:3]]); b.bot.c.c.d["posicoes"]["GRANDEUSDT"] = {"moeda": "GRANDE", "qtd": "850", "entrada": 1.0, "alav": 1, "margem": 850.0, "desde": 0, "visto": 0, "ultimo": 1.0}; await b.volta()
    ver("com pouco dinheiro livre, uma inteira; o que sobra não chega para metade", [a["fora"] for a in b.d["anuncios"]] == ["", "não havia dinheiro livre", "não havia dinheiro livre"] and perto(b.bot.saldo()["preso"], 950), (b.d["anuncios"], b.bot.saldo()))
    w = mundo({"aster": {"XPL", "ONDO"}}); b = novo(w, [(HOJE + 7, "ONDO", 0.6), (HOJE + 7, "XPL", 0.6)]); b.bot.d["apostas"].append({"id": "b", "moeda": "XPL", "estado": "aberta"}); await b.volta(); ver("uma que o bot tem comprada não se vende a descoberto", [x["moeda"] for x in b.abertas()] == ["ONDO"] and b.d["anuncios"][-1]["fora"] == "o bot tem-na comprada", b.d["anuncios"])
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); o = Retiradas(b.k.f.parent, w, w, b.bot, agora=w.agora); b.bot.juntar(o); o.d["vendas"].append({"id": "r", "moeda": "XPL", "estado": "aberta", "valor": 50.0, "ganho": 3.0, "t": 0}); await b.volta(); ver("nem uma que já está vendida por sair da Binance", not b.d["vendas"] and b.d["anuncios"][-1]["fora"] == "já está vendida"); s = b.bot.saldo(); ver("e a conta soma os dois", s["preso"] == 50 and s["total"] == 1003 and s["livre"] == 950, s)
    w = mundo({"aster": {"XPL"}}, XPL=1.0); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); x = b.abertas()[0]; w.preco["XPL"] = 0.9; w.cobrado = {("aster", "XPL"): [(x["t"] + 1000, 0.01)]}; w.t += 60; b.bot.largar(x["id"]); await b.volta(); ver("fechar já na app: fecha os dois lados, com o funding contado", x["estado"] == "fechada" and x["porque"] == "à mão" and perto(x["funding"], 0.01 * x["qtd"] * 0.9009) and perto(x["fecho"], 0.9009), x)
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); x = b.abertas()[0]; w.fora = {"funding"}; b.bot.largar(x["id"]); await passa(w, b, 0.15, 60); ver("sem o funding, espera por ele", x["estado"] == "aberta"); await passa(w, b, 0.1, 60); ver("mas só dez minutos", x["porque"] == "à mão", x)
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); b.bot.mudar({"ligado": False}); w.t = (HOJE + 7) * 86400; await passa(w, b, 0.1); ver("com o bot desligado, fecha o que lá tinha no dia certo", not b.abertas() and len(b.d["vendas"]) == 1)
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); velho = w.livro

    async def demora(c, m):
        b.mudar({"ligado": False})
        return await velho(c, m)
    w.livro = demora; await b.volta(); ver("desligar enquanto a corretora responde: não vende", not b.d["vendas"] and not b.d["vistos"])
    w = mundo({"aster": {"XPL"}}); b = novo(w, [(HOJE + 7, "XPL", 0.6)]); await b.volta(); await b.bot.recomecar(300); await b.volta(); ver("recomeçar limpa tudo", b.bot.saldo()["total"] == 300 and not b.d["vendas"] and b.d["ligado"])
    ver("sem o ficheiro das datas, não há nada a fazer", ler_datas("/nao/existe.json") == (0, [])); feito, l = ler_datas(); ver("as datas do repositório, por ordem, e só as grandes", feito > 20000 and len(l) > 10 and l == sorted(l) and all(p >= 0.1 and isinstance(d, int) and m.isascii() for d, m, p in l), l[:3])


async def calendarios():
    """As datas que se vão buscar: que ficheiros se leem, o que conta, e o que acontece quando não vêm"""
    saida = lambda dia, q, **x: {"unlockType": "cliff", "timestamp": dia * 86400 + 60, "noOfTokens": [q], "category": "insiders", **x}
    def ficheiro(g, *eventos, ha=1000):
        return {"gecko_id": g, "metadata": {"events": list(eventos)}, "documentedData": {"data": [{"data": [{"timestamp": d * 86400, "unlocked": ha / 2} for d in range(HOJE - 400, HOJE + 300)]} for _ in range(2)]}}
    la = {"xpl": ficheiro("plasma", saida(HOJE + 10, 300), saida(HOJE + 10, 100), saida(HOJE + 20, 99), saida(HOJE + 30, 500, category="noncirculating"), saida(HOJE - 5, 900), saida(HOJE + 40, 200, unlockType="linear")),
          "cheems": ficheiro("cheems", saida(HOJE + 9, 250)), "sem-sigla": ficheiro("ninguem", saida(HOJE + 9, 500)), "fora-do-indice": ficheiro("gun", saida(HOJE + 12, 110)), "nova": {**ficheiro("bebe", saida(HOJE + 20, 900)), "documentedData": {"data": [{"data": [{"timestamp": (HOJE + 1) * 86400, "unlocked": 50}]}]}}, "parada": ficheiro("parada", saida(HOJE - 50, 900))}
    w, indice, pedidos = mundo(), [{"protocolSlug": n, "name": n, "events": la[n]["metadata"]["events"]} for n in ("xpl", "cheems", "nova", "parada")] + [{"name": "Sem Sigla", "events": la["sem-sigla"]["metadata"]["events"]}], []
    siglas = [{"id": i, "symbol": s} for i, s in (("plasma", "xpl"), ("cheems", "1000cheems"), ("gun", "GUN"), ("bebe", "bebe"), ("parada", "par"))]

    async def pedir(url, falta=()):
        pedidos.append(url.rsplit("/", 1)[1])
        if pedidos[-1] in falta:
            raise Erro("não respondeu")
        return {"list": siglas, "emissionsIndex": {"data": indice}, "emissionsProtocolsList": [*la]}.get(pedidos[-1]) or la[pedidos[-1]]
    certas = [(HOJE + 9, "CHEEMS", 0.25), (HOJE + 10, "XPL", 0.4), (HOJE + 12, "GUN", 0.11)]
    r = await calendario.ler(pedir, HOJE); ver("conta o que vai para o mercado de uma vez, a partir de 10 % do que já há, somando o do mesmo dia", r == certas, r); ver("e só se leem os ficheiros das que têm saídas marcadas, e os que o índice não traz", "parada" not in pedidos and {"xpl", "cheems", "sem-sigla", "fora-do-indice", "nova"} <= set(pedidos), pedidos)
    pasta = tempfile.mkdtemp(); velha = D.DATAS; D.DATAS = Path(pasta) / "que-veio.json"; D.DATAS.write_text(json.dumps({"feito": HOJE - 6, "datas": [[HOJE + d, "VELHA", 0.5] for d in (3, 30, 40, 50)]})); w.pedir = pedir

    async def deixa(b, horas):
        await passa(w, b, horas, 1800)
        if b.a_refazer:
            await b.a_refazer
    b = Desbloqueios(pasta, w, dono(w, pasta), agora=w.agora); b.bot.juntar(b); await deixa(b, 12); ver("com menos de uma semana, a lista que veio com o servidor serve", b.a_refazer is None and b.resumo()["feito"] == HOJE - 6 and len(b.datas) == 4)
    w.pedir = lambda url: pedir(url, ("cheems",)); await deixa(b, 14); ver("ao fim de uma semana vai buscar outra; se falhar, fica a de antes", b.a_refazer and len(b.datas) == 4 and not b.f.exists()); n = pedidos.count("emissionsIndex"); await deixa(b, 4); ver("e só volta a tentar seis horas depois", pedidos.count("emissionsIndex") == n)
    w.pedir = pedir; await deixa(b, 4); ver("quando vier, passa a valer, e diz-se de quando é", b.datas == certas and b.resumo()["feito"] == HOJE + 1, b.datas); ver("fica gravada, e é a que conta ao arrancar outra vez", Desbloqueios(pasta, w, b.bot, agora=w.agora).datas == certas)
    D.DATAS.write_text(json.dumps({"feito": HOJE + 2, "datas": [[HOJE + 30, "MAISNOVA", 0.5]]})); ver("a não ser que o servidor tenha trazido uma mais nova", Desbloqueios(pasta, w, b.bot, agora=w.agora).datas == [(HOJE + 30, "MAISNOVA", 0.5)])
    b.datas = [(HOJE + d, "X", 0.5) for d in range(20, 27)]; await b.refazer(); ver("se vierem menos de metade das que havia, ficam as de antes", len(b.datas) == 7, b.datas); b.f.write_text("estragado"); ver("com o ficheiro estragado, servem as que vieram com ele", Desbloqueios(pasta, w, b.bot, agora=w.agora).datas[0][1] == "MAISNOVA"); D.DATAS = velha


async def ao_acaso(semente, parado):
    """Três meses com desbloqueios, respostas que faltam e quedas da máquina. Com os preços parados, o funding tem de ser à justa o que se cobrou."""
    s, w = random.Random(semente), mundo(); w.sorte, w.falta = random.Random(semente + 1), s.choice((0, 0.05, 0.2)); nomes, mortes = [f"X{i}" for i in range(12)], 0
    for m in nomes + ["BTC"]:
        w.preco[m] = w.preco.get(m) or 10 ** s.uniform(-3, 2)
        for c in ONDE:
            if m == "BTC" or s.random() < 0.6:
                w.tem_[c].add(m); w.cobrado[c, m] = [(HOJE * DIA_MS + h * HORA_MS, s.gauss(0, 0.0005)) for h in range(0, 24 * 110, 8 if c == "aster" else 1)]
    datas = sorted({(HOJE + s.randint(3, 85), m, round(s.uniform(0.1, 1), 2)) for m in nomes for _ in range(2)}); b, outra = novo(w, datas), random.Random(semente + 2)
    for _ in range(24 * 95):
        w.t += 3600
        if not parado:
            for m in s.sample(nomes, 3) + ["BTC"]:
                w.preco[m] *= 1 + s.gauss(0, 0.03 if m != "BTC" else 0.004)
            w.esvazia(outra, nomes)
        if s.random() < 0.02:
            def morre():
                raise Morreu
            b.k.gravar = morre
        for _ in range(2):
            w.t += 1
            try:
                await b.volta()
            except Morreu:
                mortes += 1; b = novo(w, datas, pasta=b.k.f.parent)
            ver("nunca usa mais dinheiro do que há", b.bot.saldo()["preso"] <= 1000 + b.ganho("fechada") + 1e-6, b.bot.saldo())
    w.falta, w.vazio = 0.0, {}; b = novo(w, datas, pasta=b.k.f.parent); await passa(w, b, 30, 1800); nome = f"ao acaso {semente}"
    ver(f"{nome}: no fim não fica nada aberto, e o dinheiro bate certo", not b.abertas() and perto(b.bot.saldo()["livre"], 1000 + sum(x["ganho"] for x in b.d["vendas"])), b.abertas()); ids = [x["id"] for x in b.d["vendas"]]; ver(f"{nome}: cada desbloqueio conta uma vez", len(ids) == len(set(ids)) and all(i in {f"{m}-{d}" for d, m, _ in datas} for i in ids))
    for x in b.d["vendas"]:
        ver(f"{nome}: abre cinco a sete dias antes", D.MINIMO <= x["dia"] - x["t"] // DIA_MS <= D.ANTES, x)
        ver(f"{nome}: fecha no dia, ou porque subiu", x["porque"] == "subiu" and w.subiu(x) or x["porque"] == "dia" and 0 <= x["fim"] - x["dia"] * DIA_MS <= 6 * HORA_MS, x)
        ver(f"{nome}: o ganho bate certo", perto(x["ganho"], x["qtd"] * (x["preco"] - x["fecho"]) + x["btc"]["qtd"] * (x["btc"]["fecho"] - x["btc"]["preco"]) + x["funding"] - x["comissao"]) and perto(x["comissao"], (x["qtd"] * (x["preco"] + x["fecho"]) + x["btc"]["qtd"] * (x["btc"]["preco"] + x["btc"]["fecho"])) * TAXAS[x["onde"]]), x)
        if parado:
            soma = lambda m: sum(t for q, t in w.cobrado[x["onde"], m] if x["t"] < q <= x["contado"]); certo = soma(x["moeda"]) * x["qtd"] * x["fecho"] - soma("BTC") * x["btc"]["qtd"] * x["btc"]["fecho"]
            ver(f"{nome}: o funding é o que se cobrou", perto(x["funding"], certo, 1e-7) and (x["contado"] >= x["dia"] * DIA_MS or x["fim"] - x["dia"] * DIA_MS >= HORA_MS), x, certo)
    return len(ids), mortes


async def principal():
    await regras()
    await cuidados()
    await calendarios()
    de, n = (int(x) for x in (sys.argv[1:3] + ["1", "30"][len(sys.argv) - 1:]))
    somas = [await ao_acaso(i, i % 2) for i in range(de, de + n)]
    print(f"{sum(x for x, _ in somas)} desbloqueios ao acaso, com {sum(x for _, x in somas)} quedas da máquina")


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    asyncio.run(principal())
    print(f"{feitas - len(maus)} de {feitas} certas" + (f", {len(maus)} falharam" if maus else ""))
    sys.exit(1 if maus else 0)
