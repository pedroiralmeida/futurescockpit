"""Os pares de funding, contra três corretoras a fingir com um relógio que anda depressa: o que abre, de que lado, o que conta e quando fecha; e meses ao acaso
com respostas que faltam e a máquina a ir abaixo, em que as contas têm de bater certo com o que se cobrou mesmo.
  python testes/teste_pares.py [semente] [sessões]"""
import asyncio
import json
import logging
import random
import re
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent)]
import pares as P
from aster import HORA_MS
from corretoras import Erro
from pares import Pares, Precos

KR, BS, HL, TK = "kraken", "bitstamp", "hyperliquid", "token"
DIA = 24 * HORA_MS
maus, feitas = [], 0


def ver(nome, certo, *mais):
    global feitas
    feitas += 1
    if not certo:
        maus.append(nome)
        print("FALHOU:", nome, *[str(x)[:500] for x in mais])


def perto(a, b, e=1e-9):
    return abs(a - b) <= e * max(1, abs(a), abs(b))


class Morreu(BaseException):
    """A máquina foi abaixo neste instante"""


class Mundo:
    """As três corretoras. taxa[c, m]: o que lá se cobra em cada oito horas; preco[c, m]; e o que não responde (fora)."""

    def __init__(self, dia=20800):
        self.t, self.taxa, self.preco, self.fora, self.falta, self.livre = dia * 86400 + 600.0, {}, {}, set(), 0.0, 1e9
        self.historia = {}  # (corretora, moeda): [(quando, taxa)] do que se cobrou mesmo
        self.sorte = random.Random(0)

    def agora(self):
        return self.t

    def cobrar(self, ate=None):
        """Põe na história as cobranças até agora: de hora a hora, menos na Bitstamp, que é de oito em oito"""
        for (c, m) in {(c, m) for m in Pares.moedas() for c in P.TAXAS if m in P.MERCADOS[c]} | {(KR, m) for m in P.ACOES}:
            v, cada = self.historia.setdefault((c, m), []), 8 if c == BS else 1
            h = v[-1][0] // HORA_MS + cada if v else (int(self.t // 3600) - 200) // 8 * 8
            while h * 3600 <= self.t:
                v.append((h * HORA_MS + (13 if c == HL else 0), self.taxa.get((c, m), 0.0) * cada / 8))
                h += cada

    def calada(self, c):
        return c in self.fora or self.sorte.random() < self.falta

    async def livro(self, c, m):
        if self.calada(c):
            raise Erro(f"{c} não respondeu")
        p = self.preco.get((c, m), self.preco.get(m, 100.0))
        return {"compras": [(p * 0.9999, self.livre / 2), (p * 0.999, self.livre / 2)], "vendas": [(p * 1.0001, self.livre / 2), (p * 1.001, self.livre / 2)]}

    async def funding(self, c, m, de):
        if self.calada(c):
            raise Erro(f"{c} não respondeu")
        self.cobrar()
        return [(t, x) for t, x in self.historia.get((c, m), []) if t > de]


async def dias(w, b, n):
    """Passa n dias, com uma volta uns minutos depois de cada cobrança"""
    for _ in range(round(n * 3)):
        w.t = (int(w.t // 28800) + 1) * 28800 + 360.0
        await b.volta()


def novo(w):
    b = Pares(tempfile.mkdtemp(), w, agora=w.agora)
    b.mudar({"ligado": True})
    return b


async def regras():
    ver("as moedas são as grandes, e estão em duas corretoras ou mais", {"BTC", "ETH", "LINK"} <= set(Pares.moedas()) <= set(P.MERCADOS[BS]), Pares.moedas())
    w = Mundo()
    w.taxa = {(BS, "LINK"): 0.0004, (KR, "LINK"): -0.00001, (HL, "LINK"): 0.0001, (BS, "ETH"): 0.0001, (KR, "ETH"): 0.0, (HL, "SOL"): 0.00025, (KR, "SOL"): 0.0001, (BS, "SOL"): 0.0001}
    b = Pares(tempfile.mkdtemp(), w, agora=w.agora)
    await b.volta()
    ver("desligado não faz nada", not b.d["pares"] and not b.d["ronda"])
    b.mudar({"ligado": True})
    await b.volta()
    x = b.abertos()
    ver("abre a que tem diferença que chegue, do lado certo: compra onde se paga menos e vende onde se paga mais", [(y["moeda"], y["compra"], y["venda"]) for y in x] == [("LINK", KR, BS)], x)
    x = x[0]
    ver("as duas pernas têm a mesma quantidade, 9 % da conta cada uma, e pagam as comissões e a derrapagem", perto(x["valor"], 1000 / 11, 1e-3) and perto(x["preco"]["compra"], 100.01) and perto(x["preco"]["venda"], 99.99)
        and perto(x["comissao"], x["qtd"] * (100.01 * 0.0005 + 99.99 * 0.00015)) and perto(x["ganho"], -x["comissao"] - x["qtd"] * 0.02), x)
    ver("por dia, a diferença que se viu", perto(x["por_dia"], 0.00041 * 3, 1e-2), x["por_dia"])
    b2 = novo(w)
    b2.d["capital"] = 550.0
    await b2.volta()
    ver("o tamanho segue o dinheiro que há", perto(b2.abertos()[0]["valor"], 50, 1e-3))
    ver("sem alavancagem: cinco pares, com as duas pernas pagas por inteiro, cabem na conta", 2 * P.LUGARES * P.POR_PERNA < 1)
    # O preço anda nas duas: não muda o ganho. O funding conta-se uma vez, dos dois lados
    antes = x["ganho"]
    w.preco["LINK"] = 120.0
    w.t += 700
    await b.volta()
    ver("o preço subir 20 % nas duas não dá nem tira", perto(x["ganho"], antes, 1e-6) and x["agora"]["venda"] == 120, (x["ganho"], antes))
    w.preco["LINK"] = 100.0
    await dias(w, b, 2)
    q = x["qtd"] * 100
    ver("dois dias de funding: recebe na Bitstamp e também na Kraken, onde a taxa é negativa", perto(x["funding"]["venda"], q * 0.0004 * 6) and perto(x["funding"]["compra"], q * 0.00001 * 6, 1e-6), (x["funding"], q))
    await b.volta()
    ver("outra volta à mesma hora não conta duas vezes", perto(x["funding"]["venda"], q * 0.0004 * 6))
    # A diferença acaba: fecha na ronda em que a soma dos sete dias passa para o outro lado
    w.taxa[BS, "LINK"] = -0.0008
    await dias(w, b, 2)
    ver("ainda não: nos sete dias ainda se ganha", x["estado"] == "aberto")
    await dias(w, b, 1)
    ver("quando a diferença de sete dias acaba, fecha", x["estado"] == "fechado" and x["porque"] == "acabou" and perto(x["agora"]["compra"], 99.99) and perto(x["agora"]["venda"], 100.01), x)
    ver("e o total é a soma dos ganhos", perto(b.total(), 1000 + x["ganho"] + sum(y["ganho"] for y in b.abertos())))
    r = b.resumo()
    ver("o resumo", r["contas"]["fechados"] == 1 and r["fechados"][0]["moeda"] == "LINK" and r["total"] == b.total() and r["proxima"] > w.t * 1000 and json.dumps(r))


async def cuidados():
    taxa = {(BS, "LINK"): 0.0004, (KR, "LINK"): 0.0, (HL, "LINK"): 0.0}
    w = Mundo(); w.taxa = dict(taxa); w.preco = {(BS, "LINK"): 101.5, "LINK": 100.0}
    b = novo(w); await b.volta()
    ver("preços a mais de 1 % um do outro: não abre", not b.d["pares"])
    w.preco = {"LINK": 100.0}; w.livre = 0.5; await dias(w, b, 1 / 3)
    ver("sem ordens que cheguem do outro lado: não abre", not b.d["pares"])
    w.livre = 1e9; w.fora = {BS}; await dias(w, b, 1 / 3)
    ver("sem a Bitstamp a responder, não há diferença que se veja", not b.d["pares"])
    w.fora = set(); await dias(w, b, 1 / 3); x = b.abertos()[0]
    ver("volta a responder: abre", x["moeda"] == "LINK")
    # Falta uma resposta: tenta outra vez dali a cinco minutos, e o funding em falta conta-se depois
    w.fora = {KR}; await dias(w, b, 1 / 3); ver("com uma calada, diz que falta", "Vou tentando" in b.erro and b.d["ronda"] < b.ultima(), b.erro)
    w.fora = set(); w.t += 100; await b.volta(); ver("ainda não é altura de insistir", b.erro)
    w.t += 220; await b.volta(); ver("à segunda conta tudo", not b.erro and perto(x["funding"]["venda"], x["qtd"] * 100 * 0.0004), (b.erro, x["funding"]))
    w.fora = {KR}; await dias(w, b, 1); w.fora = set(); await dias(w, b, 1 / 3)
    ver("um dia sem a ver: no fim está tudo contado", perto(x["funding"]["venda"], x["qtd"] * 100 * 0.0004 * 5), x["funding"])
    # O preço cai para um terço e volta (10 de outubro de 2025): sem alavancagem ninguém é liquidado, e o par não dá por nada
    limpo = lambda: x["ganho"] - sum(x["funding"].values())
    antes = limpo(); w.preco["LINK"] = 35.0; await dias(w, b, 1 / 3); baixo = limpo(); w.preco["LINK"] = 100.0; await dias(w, b, 1 / 3)
    ver("cai 65 % e volta: continua aberto, sem ganhar nem perder com o preço", x["estado"] == "aberto" and perto(baixo, antes, 1e-6) and perto(limpo(), antes, 1e-6), (antes, baixo, limpo()))
    # Sobe 50 % a meio das oito horas: a perna vendida fica sem margem, e não se espera pela ronda
    w.preco["LINK"] = 149.0; await dias(w, b, 1 / 3); ver("sobe 49 %: continua", x["estado"] == "aberto")
    w.cobrar(); w.taxa[KR, "LINK"] = -0.00008; ronda, f = b.d["ronda"], x["funding"]["compra"]
    w.t += 3 * 3600; w.preco["LINK"] = 151.0; w.fora = {BS}; await b.volta(); ver("sobe 51 % com uma calada: não se pode fechar, espera", x["estado"] == "aberto")
    w.fora = set(); w.t += 700; await b.volta()
    ver("sobe 51 %: fecha logo, com o funding contado até essa hora", x["estado"] == "fechado" and x["porque"] == "subiu" and b.d["ronda"] == ronda and x["contado"] == int(w.t * 1000) and perto(x["funding"]["compra"] - f, 3 * 0.00001 * x["qtd"] * 151, 1e-6), (x.get("porque"), x["funding"]["compra"] - f, 3 * 0.00001 * x["qtd"] * 151))
    ver("e fica escrito", Pares(b.k.f.parent, w, agora=w.agora).d["pares"][0]["porque"] == "subiu")
    w.taxa[KR, "LINK"] = 0.0; await dias(w, b, 1 / 3); y = b.abertos()[0]; ver("e abre outra vez na ronda seguinte, ao preço novo", y["moeda"] == "LINK" and perto(y["preco"]["compra"], 151 * 1.0001), y["preco"])
    await dias(w, b, 89); ver("ao fim de 89 dias ainda lá está", y["estado"] == "aberto"); await dias(w, b, 1.4); ver("aos 90 dias fecha", y["estado"] == "fechado" and y["porque"] == "prazo", y.get("porque"))
    z = b.abertos()[0]; w.fora = {BS}
    for _ in range(3 * 3):
        w.t = (int(w.t // 28800) + 1) * 28800 + 360.0
        for _ in range(8):
            await b.volta(); w.t += 301
    ver("dois dias sem ver uma corretora: dá-se por fechado", z["estado"] == "fechado" and z["porque"] == "calada" and not b.abertos(), z.get("porque"))
    # Desligar: não abre mais, mas acompanha e fecha
    w = Mundo(); w.taxa = dict(taxa); b = novo(w); await b.volta(); x = b.abertos()[0]; b.mudar({"ligado": False}); w.taxa[BS, "ETH"] = 0.0009; await dias(w, b, 7)
    ver("desligado: não abre a ETH, e o que está aberto continua a contar", len(b.d["pares"]) == 1 and x["estado"] == "aberto" and perto(x["funding"]["venda"], x["qtd"] * 100 * 0.0004 * 21), x["funding"])
    w.taxa[BS, "LINK"] = -0.002; await dias(w, b, 7); ver("e fecha quando a diferença acaba", x["estado"] == "fechado" and not b.abertos()); r, w.taxa[BS, "LINK"] = b.d["ronda"], 0.0; w.cobrar(); await dias(w, b, 8); ver("desligado e sem nada aberto, nem pergunta", b.d["ronda"] == r)
    b.mudar({"ligado": True}); await b.volta(); ver("ligar outra vez vê logo", [y["moeda"] for y in b.abertos()] == ["ETH"], b.abertos())
    await b.recomecar(300); ver("recomeçar limpa tudo e fica ligado", b.d["ligado"] and not b.d["pares"] and b.total() == 300)
    # Ligar a meio das oito horas, desligar e ligar outra vez: não se conta o que se cobrou antes de abrir
    w = Mundo(); w.t += 3.5 * 3600; w.taxa = {(BS, "LINK"): 0.0004, (KR, "LINK"): -0.00008}; b = novo(w); await b.volta(); x = b.abertos()[0]; w.t += 700; b.mudar({"ligado": False}); b.mudar({"ligado": True}); await b.volta(); await dias(w, b, 1 / 3)
    ver("ligado a meio, desligado e ligado: só conta desde que abriu", perto(x["funding"]["compra"], 5 * 0.00001 * x["qtd"] * 100, 1e-6), (x["funding"], 5 * 0.00001 * x["qtd"] * 100))
    # Lugares, e as maiores primeiro
    w = Mundo(); quais = [m for m in Pares.moedas() if m in P.MERCADOS[KR]][:9]; w.taxa = {(BS, m): 0.0003 + 0.0001 * i for i, m in enumerate(quais)}; b = novo(w); await b.volta()
    ver("no máximo cinco, e são as de maior diferença", {x["moeda"] for x in b.abertos()} == set(quais[-5:]) and len({x["moeda"] for x in b.abertos()}) == 5, [x["moeda"] for x in b.abertos()])
    c = Pares(b.k.f.parent, w, agora=w.agora); ver("a máquina volta: está tudo no ficheiro", json.dumps(c.d) == json.dumps(b.d)); await dias(w, c, 1); ver("e continua", all(x["funding"]["venda"] > 0 for x in c.abertos()))


async def acoes():
    """O token comprado e o futuro vendido, os dois na Kraken"""
    w = Mundo(); w.taxa = {(KR, "NVDA"): 0.0002, (KR, "SPY"): 0.00004, (BS, "LINK"): 0.0009, (KR, "LINK"): 0.0}; b = novo(w); await b.volta()
    x, y = b.abertos()
    ver("a ação vai à frente, mesmo quando a moeda paga mais", (x["moeda"], x["compra"], x["venda"]) == ("NVDA", TK, KR) and y["moeda"] == "LINK", b.abertos())
    ver("a SPY paga menos de 5 % por ano: não abre", "SPY" not in {z["moeda"] for z in b.abertos()})
    ver("19 % da conta, e só o futuro paga comissão", perto(x["valor"], 190, 1e-3) and perto(x["comissao"], x["qtd"] * 99.99 * 0.0005) and perto(x["por_dia"], 0.0006, 2e-2), x)
    await dias(w, b, 2)
    ver("recebe o funding do futuro, e o token não paga nenhum", perto(x["funding"]["venda"], x["qtd"] * 100 * 0.0002 * 6) and x["funding"]["compra"] == 0, x["funding"])
    limpo = lambda: x["ganho"] - sum(x["funding"].values())
    antes = limpo()
    for p in (35.0, 100.0, 195.0):
        w.preco["NVDA"] = p; await dias(w, b, 1 / 3)
        ver(f"o preço vai a {p:.0f}: não ganha nem perde com isso, e não fecha", x["estado"] == "aberto" and perto(limpo(), antes, 1e-6), (limpo(), antes))
    # A ação divide-se por dez, e a Kraken acerta primeiro o futuro
    w.preco[KR, "NVDA"] = 19.5; g = x["ganho"]; await dias(w, b, 1 / 3); w.t += 700; await b.volta()
    ver("só um dos lados se dividiu: não se acredita, e espera", x["estado"] == "aberto" and x["ganho"] == g, (x["ganho"], g))
    w.preco[KR, "NVDA"] = 195.0; await dias(w, b, 1 / 3); ver("quando os dois batem certo, conta o que ficou por contar", perto(x["funding"]["venda"] - 6 * 0.0002 * x["qtd"] * 100, 0.0002 * x["qtd"] * (35 + 100 + 195 + 2 * 195), 1e-6), x["funding"])
    w.t += 3600; w.preco["NVDA"] = 201.0; w.preco.pop((KR, "NVDA")); await b.volta(); ver("duplicou: fecha", x["estado"] == "fechado" and x["porque"] == "subiu", x.get("porque"))
    await dias(w, b, 1 / 3); x = next(z for z in b.abertos() if z["moeda"] == "NVDA"); ver("e abre outra vez, ao preço novo", perto(x["preco"]["venda"], 201 * 0.9999))
    await dias(w, b, 120); ver("ao fim de quatro meses ainda lá está: não tem prazo", x["estado"] == "aberto" and next(z for z in b.d["pares"] if z["moeda"] == "LINK")["porque"] == "prazo")
    w.cobrar(); w.taxa[KR, "NVDA"] = -0.0002; await dias(w, b, 6.8); ver("deixou de pagar há menos de sete dias: a soma dos catorze ainda é boa", x["estado"] == "aberto"); await dias(w, b, 0.7); ver("e quando a soma acaba, fecha", x["estado"] == "fechado" and x["porque"] == "acabou", x.get("porque"))
    # Lugares: as cinco que mais pagam, e as moedas só no que sobrar
    w = Mundo(); w.taxa = {(KR, m): 0.0001 + 0.00001 * i for i, m in enumerate(P.ACOES)} | {(BS, "LINK"): 0.002}; b = novo(w); await b.volta()
    ver("com todas as ações a pagar, ficam as cinco que pagam mais", {z["moeda"] for z in b.abertos()} == set(P.ACOES[-5:]), [z["moeda"] for z in b.abertos()])
    ver("e cabem todas no dinheiro que há", sum(z["valor"] for z in b.abertos()) < b.total())
    w = Mundo(); w.fora = {TK}; w.taxa = {(KR, "NVDA"): 0.0002, (BS, "LINK"): 0.0009}; b = novo(w); await b.volta(); ver("sem o livro do token, não abre a ação; a moeda sim", [z["moeda"] for z in b.abertos()] == ["LINK"], b.abertos())


async def juros():
    """Quando os futuros das ações perdem e os dólares da conta não cobrem a perda, a Kraken cobra juros à hora sobre o que falta"""
    w, cinco = Mundo(), P.ACOES[:5]; w.taxa = {(KR, m): 0.0002 for m in cinco}; b = novo(w); await b.volta(); await dias(w, b, 1)
    ver("95 % da conta em ações, com o preço parado: os dólares que sobram chegam, e não há juros", len(b.abertos()) == 5 and b.descoberto() == 0 and not any(x.get("juros") for x in b.abertos()))
    w.preco = dict(zip(cinco, (150.0, 150.0, 60.0, 60.0, 100.0))); w.t += 700; await b.volta(); w.t += 3600; await b.volta()
    ver("umas sobem e outras descem: o que umas ganham cobre a perda das outras", b.descoberto() == 0 and not any(x.get("juros") for x in b.abertos()))
    w.preco = dict.fromkeys(cinco, 150.0); w.t += 700; await b.volta(); falta, antes = sum(x["qtd"] * 150 for x in b.abertos()) - b.total(), b.total()
    ver("sobem todas 50 %: faltam dólares, e ainda não passou tempo nenhum", 400 < falta < 450 and perto(b.descoberto(), falta) and not any(x.get("juros") for x in b.abertos()), falta)
    w.t += 7200; await b.volta()
    ver("duas horas assim: 0,0025 % por hora sobre o que falta, repartido por elas", perto(sum(x["juros"] for x in b.abertos()), falta * 0.00005, 1e-6) and all(perto(x["juros"], falta * 0.00001, 1e-3) for x in b.abertos()) and perto(b.total(), antes - falta * 0.00005, 1e-9), [x["juros"] for x in b.abertos()])
    x = b.abertos()[0]; c, f = x["comissao"], b.descoberto(); w.preco[x["moeda"]] = 201.0; w.t += 700; await b.volta(); perda = x["qtd"] * (201 - x["preco"]["venda"])
    ver("fecha a perder: trocar tokens por dólares para pagar a perda custa 0,5 %", x["estado"] == "fechado" and perda < f and perto(x["comissao"] - c, x["qtd"] * 201 * 1.0001 * 0.0005 + 0.005 * perda), (x["comissao"] - c, perda, f))
    ver("e o ganho traz tudo descontado", perto(x["ganho"], x["qtd"] * (x["agora"]["compra"] - x["preco"]["compra"] + x["preco"]["venda"] - x["agora"]["venda"]) + x["funding"]["venda"] - x["comissao"] - x["juros"]), x)
    v = json.loads(json.dumps(b.d)); [y.pop("juros", 0) for y in v["pares"]]; v.pop("juros"); b.k.d = v; w.t += 700; await b.volta(); w.t += 700; await b.volta(); ver("um ficheiro de antes de haver juros continua a servir", any(y["juros"] > 0 for y in b.abertos()))


class Resposta:
    status = 200

    def __init__(self, j):
        self.j = j

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def json(self, content_type=None):
        return self.j


class Rede:
    """As respostas tal como as três as dão"""

    def __init__(self):
        self.pedidos, self.nulos = [], 1

    def get(self, url, params=None):
        self.pedidos.append((url, params))
        if "Depth" in url:
            return Resposta({"error": [], "result": {"NVDAxUSD": {"asks": [["136.91", "10.0", 1], ["136.95", "3", 2]], "bids": [["136.88", "4", 1], ["136.80", "9", 2]]}}} if params["pair"] == "NVDAxUSD" and params["asset_class"] == "tokenized_asset"
                            else {"error": ["EQuery:Unknown asset pair"]})
        if "historical-funding" in url:
            return Resposta({"rates": [{"timestamp": f"2026-12-30T{h:02d}:00:00Z", "fundingRate": 9, "relativeFundingRate": h / 1e6} for h in range(24)]})
        if "orderbook" in url:
            return Resposta({"orderBook": {"bids": [[1, 5], [7.79, 3], [7.8, 2]], "asks": [[9, 1], [7.81, 4]]}})
        if "funding_rate_history" in url:
            return Resposta({"funding_rate_history": [{"funding_rate": "0.000309", "timestamp": "1798646400"}, {"funding_rate": "0.000194", "timestamp": "1798617600"}]})
        return Resposta({"bids": [["7.811", "204.1"], ["7.810", "14.2"]], "asks": [["7.812", "3.5"], ["7.814", "1"]]})

    def post(self, url, json=None):
        self.pedidos.append((url, json))
        if self.nulos:
            self.nulos -= 1
            return Resposta(None)
        if json["type"] == "l2Book":
            return Resposta({"levels": [[{"px": "7.81", "sz": "20", "n": 1}], [{"px": "7.82", "sz": "30", "n": 1}]]})
        a = json["startTime"] // HORA_MS + 1
        return Resposta([{"time": h * HORA_MS + 13, "fundingRate": "0.0000125"} for h in range(a, min(a + 500, 499640))])


async def leitura():
    r = Rede()
    p, de = Precos(r), 1798617600_000
    k, s, h = [await p.funding(c, "LINK", de) for c in (KR, BS, HL)]
    ver("o funding da Kraken: só o que falta, e a taxa relativa", len(k) == 15 and k[0][0] == de + HORA_MS and perto(k[-1][1], 23e-6), k[:2])
    ver("o da Bitstamp, por ordem", s == [(1798646400_000, 0.000309)], s)
    ver("o da Hyperliquid: um 'null' é para repetir, e não é nada cobrado", len(h) == 499639 - de // HORA_MS and h[0][1] == 0.0000125 and r.nulos == 0, h[:2])
    ver("o da Hyperliquid passa das 500 de cada pedido", len(await p.funding(HL, "LINK", (499640 - 1300) * HORA_MS)) == 1299)
    l = [await p.livro(c, "LINK") for c in (KR, BS, HL)]
    ver("os livros: a melhor primeiro", [(x["compras"][0], x["vendas"][0]) for x in l] == [((7.8, 2.0), (7.81, 4.0)), ((7.811, 204.1), (7.812, 3.5)), ((7.81, 20.0), (7.82, 30.0))], l)
    l2 = await p.livro(TK, "NVDA"); ver("o livro do token, à vista na Kraken", l2["compras"][0] == (136.88, 4.0) and l2["vendas"] == [(136.91, 10.0), (136.95, 3.0)] and await p.funding(TK, "NVDA", 0) == [], l2)
    try:
        await p.livro(TK, "TSLA"); ver("um token que a Kraken não conhece é um erro", False)
    except Erro as e:
        ver("um token que a Kraken não conhece é um erro", "TSLAxUSD" in str(e), e)
    await p.funding(KR, "NVDA", de); await p.livro(KR, "NVDA"); ver("e o futuro dela tem o nome certo", [q["symbol"] for u, q in r.pedidos[-2:]] == ["PF_NVDAXUSD"] * 2, r.pedidos[-2:])
    ver("gastar um livro", perto(P.executar(l[0]["compras"], 5), (7.8 * 2 + 7.79 * 3) / 5) and P.executar(l[1]["vendas"], 5) is None)
    js = (Path(__file__).resolve().parents[2] / "js" / "corretoras.js").read_text("utf-8")
    ver("as comissões são as mesmas da app", all(perto(float(re.search(rf"{c}: {{.*?taker: ([\d.]+)", js)[1]), x) for c, x in P.TAXAS.items()))


async def ao_acaso(semente):
    s = random.Random(semente); w = Mundo(); w.sorte, w.falta = random.Random(semente + 1), s.choice((0, 0.02, 0.1)); moedas = Pares.moedas() + list(P.ACOES); b, pasta, mortes = novo(w), None, 0
    pasta = b.k.f.parent
    for _ in range(3 * 75):
        w.cobrar()  # o que se cobrou até aqui foi com as taxas de antes
        for m in s.sample(moedas, 2):
            for c in P.TAXAS:
                w.taxa[c, m] = s.gauss(0.00005, 0.0004) if s.random() < 0.6 else 0.0001
        w.fora = {s.choice((KR, BS, HL))} if s.random() < 0.06 else set()
        w.t = (int(w.t // 28800) + 1) * 28800 + 360.0
        for _ in range(s.choice((1, 1, 2, 3))):
            if s.random() < 0.05:
                def morre():
                    raise Morreu
                b.k.gravar = morre
            try:
                await b.volta()
            except Morreu:
                mortes += 1
                b = Pares(pasta, w, agora=w.agora)
            w.t += s.choice((61, 301, 700))
    nome = f"ao acaso {semente}"
    for x in b.d["pares"]:
        for q, sinal in (("compra", -1), ("venda", 1)):
            certo = sinal * sum(t for quando, t in w.historia.get((x[q], x["moeda"]), []) if x["t"] < quando <= x["contado"]) * x["qtd"] * 100
            ver(f"{nome}: o funding é o que se cobrou", perto(x["funding"][q], certo, 1e-7), x["moeda"], q, x["funding"][q], certo)
        ver(f"{nome}: o ganho bate certo", perto(x["ganho"], x["qtd"] * ((x["agora"]["compra"] - x["preco"]["compra"]) + (x["preco"]["venda"] - x["agora"]["venda"])) + sum(x["funding"].values()) - x["comissao"]))
    ab = b.abertos()
    ver(f"{nome}: nunca mais de cinco, nem a mesma moeda duas vezes", len(ab) <= 5 and len({x["moeda"] for x in ab}) == len(ab))
    return len(b.d["pares"]), mortes


async def principal():
    await regras()
    await cuidados()
    await acoes()
    await juros()
    await leitura()
    de, n = (int(x) for x in (sys.argv[1:3] + ["1", "25"][len(sys.argv) - 1:]))
    somas = [await ao_acaso(i) for i in range(de, de + n)]
    print(f"{sum(x for x, _ in somas)} pares ao acaso, com {sum(x for _, x in somas)} quedas da máquina")


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)

    async def ja(_):
        pass
    P.asyncio = type("Rapido", (), {"__getattr__": lambda s, k: getattr(asyncio, k), "sleep": staticmethod(ja)})()
    asyncio.run(principal())
    print(f"{feitas - len(maus)} de {feitas} certas" + (f", {len(maus)} falharam" if maus else ""))
    sys.exit(1 if maus else 0)
