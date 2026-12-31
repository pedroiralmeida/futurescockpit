"""As vendas das moedas que a Binance vai retirar, contra uma Binance e três corretoras a fingir: que anúncios contam, quanto espera, onde vende, quando compra de volta, e sessões
ao acaso com respostas que faltam e a máquina a ir abaixo, em que cada moeda só se pode vender uma vez.
  python testes/teste_retiradas.py [semente] [sessões]"""
import asyncio
import json
import logging
import random
import re
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent)]
import retiradas as P
from aster import HORA_MS
from corretoras import Erro
from retiradas import Anuncios, Retiradas, Sitios, quais

maus, feitas = [], 0
FUTUROS, VISTA = "Binance Futures Will Delist Multiple USDⓈ-M Perpetual Contracts", "Binance Will Delist HEI, MOVR on 2026-12-15"


def ver(nome, certo, *mais):
    global feitas
    feitas += 1
    if not certo:
        maus.append(nome)
        print("FALHOU:", nome, *[str(x)[:600] for x in mais])


def perto(a, b, e=1e-9):
    return abs(a - b) <= e * max(1, abs(a), abs(b))


class Morreu(BaseException):
    """A máquina foi abaixo neste instante"""


class Mundo:
    """A página da Binance e as três corretoras. tem[c]: as moedas que lá há; preco[m]; e o que não responde (fora)."""

    def __init__(self):
        self.t, self.artigos, self.textos, self.tem_, self.preco, self.largo, self.fora, self.falta = 1797333000.0, [], {}, {c: set() for c in P.ONDE}, {}, {}, set(), 0.0
        self.cobrado, self.sorte, self.livre, self.ditos = {}, random.Random(0), 1e9, []

    def agora(self):
        return self.t

    def anuncia(self, titulo, texto="", ha=60):
        self.artigos.insert(0, (f"a{len(self.artigos)}", titulo, int((self.t - ha) * 1000)))
        self.textos[self.artigos[0][0]] = texto

    def cala(self, c):
        if c in self.fora or self.sorte.random() < self.falta:
            raise Erro(f"{c} não respondeu")

    async def lista(self):
        self.cala("binance")
        return self.artigos[:20]

    async def texto(self, codigo):
        self.cala("texto")
        return self.textos[codigo]

    async def tem(self, c, m):
        return m in self.tem_[c]

    async def livro(self, c, m):
        self.cala(c)
        p, l = self.preco.get(m, 100.0), self.largo.get((c, m), 0.001)
        return {"compras": [(p * (1 - l), self.livre / 2), (p * (1 - 2 * l), self.livre / 2)], "vendas": [(p * (1 + l), self.livre / 2), (p * (1 + 2 * l), self.livre / 2)]}

    async def funding(self, c, m, de, ate):
        self.cala("funding")
        return [(t, x) for t, x in self.cobrado.get((c, m), []) if de < t <= ate]


def novo(w, liga=True):
    b = Retiradas(tempfile.mkdtemp(), w, w, agora=w.agora, avisar=w.ditos.append)
    if liga:
        b.mudar({"ligado": True})
    return b


async def passa(w, b, s, passo=30):
    """Passa s segundos, com uma volta de trinta em trinta"""
    fim = w.t + s
    while w.t < fim:
        w.t = min(w.t + passo, fim)
        try:
            await b.volta()
        except Erro as e:
            b.erro = str(e)


def titulos():
    ver("do mercado à vista", quais("Binance Will Delist GLMR, GNS, HEI, MOVR on 2026-12-15") == ["GLMR", "GNS", "HEI", "MOVR"])
    ver("uma só, com nome curto", quais("Binance Will Delist S on 2026-12-16") == ["S"])
    ver("dos futuros, com os nomes no título", quais("Binance Futures Will Delist PTBUSDT and MITOUSDT USDⓈ-M Perpetual Contracts (2026-10-23)") == ["PTB", "MITO"])
    ver("dos futuros, com os nomes no texto, e o multiplicador fora", quais(FUTUROS, "will close all positions on 1000000BOBUSDT, GUAUSDT and GUAUSDT (not IPUSDC)") == ["BOB", "GUA"], quais(FUTUROS, "1000000BOBUSDT, GUAUSDT"))
    ver("dos futuros das duas maneiras: só os que se pagam em dólares", quais("Binance Futures Will Delist Multiple USDⓈ-M and COIN-M Perpetual Contracts (2026-04-08 & 2026-04-09)", "ALPHAUSDT, and COIN-M BSWUSD Perpetual") == ["ALPHA"])
    ver("se o texto falar da Bitcoin, não é ela", quais(FUTUROS, "such as BTCUSDT: LYNUSDT") == ["LYN"])
    for t in ("Binance Margin Will Delist INIT on 2026-12-22", "Binance Margin And Loans Will Delist GLMR, PORTO on 2026-12-08", "Notice of Removal of Spot Trading Pairs - 2026-12-19", "Binance Loans Will Delist Collateral Assets: REQ and TUSD on 2027-01-06",
              "Binance Alpha Will Remove PTB, AA on 2026-11-04", "Binance Futures Will Delist COIN-M BTCUSD Quarterly 1225", "Binance Futures Will Delist USDⓈ-M FLEXUSDT TradFi Perpetual Contract (2026-12-29)", "Binance Will Extend the Monitoring Tag to Include ACT on 2026-06-18"):
        ver(f"não conta: {t}", quais(t) is None, quais(t))


async def regras():
    w = Mundo(); w.tem_["aster"] = {"GUA", "LYN"}; w.tem_["kraken"] = {"PNUT", "LYN"}; w.anuncia("Binance Will Delist OLD on 2026-01-01", ha=86400 * 30)
    b = novo(w, liga=False); w.anuncia(FUTUROS, "GUAUSDT"); await b.volta(); ver("desligado não faz nada", not b.d["vendas"] and not b.d["vistos"])
    w.artigos.pop(0); b.mudar({"ligado": True}); await b.volta(); ver("ao ligar, os antigos ficam vistos e não se vende nada", b.d["vistos"] == ["a0"] and not b.d["vendas"] and not b.d["anuncios"], b.d)
    w.t += 40; w.anuncia(FUTUROS, "on GUAUSDT, LYNUSDT, PNUTUSDT and ZZZUSDT Perpetual Contracts", ha=70); await b.volta(); r = b.resumo()
    ver("vê o anúncio, avisa, e espera pelos dez minutos", not b.d["vendas"] and w.ditos == ["A Binance vai retirar a GUA, a LYN, a PNUT e a ZZZ."] and r["espera"][0]["as"] == w.artigos[0][2] + 600_000 and r["espera"][0]["moedas"] == ["GUA", "LYN", "PNUT", "ZZZ"], (w.ditos, r["espera"]))
    await passa(w, b, 520); ver("antes disso não vende", not b.d["vendas"]); await passa(w, b, 30); a = {x["moeda"]: x for x in b.abertas()}
    ver("vende as que há, na primeira das três que as tenha", {m: x["onde"] for m, x in a.items()} == {"GUA": "aster", "LYN": "aster", "PNUT": "kraken"}, a)
    x = a["GUA"]
    ver("5 % da conta em cada uma, ao preço de quem está a comprar, com a comissão", perto(x["qtd"], 0.5) and perto(x["preco"], 99.9) and perto(x["comissao"], 0.5 * 99.9 * 0.0004) and perto(x["ganho"], 0.5 * (99.9 - 100.1) - x["comissao"]), x)
    n = b.d["anuncios"][-1]; ver("e fica dito o que se fez, com a que não há em lado nenhum", n["moedas"] == ["GUA", "LYN", "PNUT", "ZZZ"] and n["vendidas"] == ["GUA", "LYN", "PNUT"] and n["fora"] == {"ZZZ": "não está em nenhuma das três"} and n["titulo"] == FUTUROS and not b.d["espera"] and x["t"] - n["t"] == 620_000, n)
    ver("e está tudo no ficheiro", json.loads(b.k.f.read_text())["vendas"] == b.d["vendas"])
    await passa(w, b, 600); ver("as perguntas seguintes não vendem outra vez", len(b.d["vendas"]) == 3)
    w.preco = {"GUA": 40.0, "LYN": 110.0}; await passa(w, b, 60); ver("o ganho segue o preço a que se comprava de volta", perto(x["ganho"], 0.5 * (99.9 - 40 * 1.001) - x["comissao"]) and a["LYN"]["ganho"] < 0, x)
    w.cobrado["aster", "GUA"] = [(x["t"] - 1000, 0.5), (x["t"] + HORA_MS, 0.001), (x["t"] + 4 * HORA_MS, -0.003), (x["t"] + 7 * HORA_MS, 0.5)]
    await passa(w, b, 6 * 3600 - 700); ver("antes das seis horas continua vendida", x["estado"] == "aberta"); await passa(w, b, 180)
    f, c = -0.002 * 0.5 * 40.04, 0.5 * (99.9 + 40.04) * 0.0004
    ver("às seis horas compra de volta, com o funding que se cobrou entretanto", x["estado"] == "fechada" and x["porque"] == "horas" and perto(x["funding"], f) and perto(x["comissao"], c) and perto(x["ganho"], 0.5 * (99.9 - 40.04) + f - c) and x["fim"] - x["t"] < 6.1 * HORA_MS, x)
    ver("avisa de cada uma", len(w.ditos) == 4 and any("GUA, a fingir: +59,8 %" in t for t in w.ditos) and any("LYN, a fingir: −10,3 %" in t for t in w.ditos), w.ditos)
    r = b.resumo(); ver("o resumo", not r["abertas"] and r["contas"]["fechadas"] == 3 and r["contas"]["ganhas"] == 1 and perto(r["total"], 1000 + r["contas"]["ganho"]) and r["anuncios"][0]["titulo"] == FUTUROS and json.dumps(r))
    w.t += 86400; w.anuncia("Binance Will Delist GUA, HEI on 2026-12-20", ha=600); w.tem_["hyperliquid"].add("HEI"); await b.volta(); await passa(w, b, 30); ver("a mesma moeda dias depois não se vende outra vez; as outras sim", [(y["moeda"], y["onde"]) for y in b.abertas()] == [("HEI", "hyperliquid")] and b.d["anuncios"][-1]["fora"] == {"GUA": "já a tinha vendido há pouco"}, b.abertas())
    ver("o tamanho segue o dinheiro que há", perto(b.abertas()[0]["qtd"] * 100, r["total"] * 0.05), b.abertas())


async def cuidados():
    async def com(moedas, titulo=VISTA, texto="", ha=600, **mais):
        """Um mundo com estas moedas na Aster, e um anúncio que já fez os dez minutos"""
        w = Mundo(); w.tem_["aster"] = set(moedas)
        for k, v in mais.items():
            getattr(w, k).update(v) if isinstance(v, dict) else setattr(w, k, v)
        b = novo(w); w.anuncia(titulo, texto, ha=ha); await passa(w, b, 60)
        return w, b
    w, b = await com({"HEI", "MOVR"}, ha=31 * 60); ver("um anúncio com mais de meia hora já não serve", not b.d["vendas"] and b.d["vistos"] and not b.d["espera"])
    w, b = await com({"HEI"}, ha=60); w.fora = {"aster"}; await passa(w, b, 31 * 60); ver("a corretora calada até o anúncio deixar de valer: não vende, e diz o que era", not b.d["vendas"] and not b.d["espera"] and b.d["anuncios"][-1]["vendidas"] == [] and b.d["anuncios"][-1]["fora"]["HEI"] == "não houve resposta a tempo", b.d)
    w, b = await com({"HEI"}, ha=60); w.fora = {"aster"}; await passa(w, b, 15 * 60); ver("calada à hora de vender: continua à espera", b.d["espera"][0]["faltam"] == ["HEI"]); w.fora = set(); await passa(w, b, 30); ver("e vende quando ela volta", [x["moeda"] for x in b.abertas()] == ["HEI"] and not b.d["espera"] and b.d["anuncios"][-1]["vendidas"] == ["HEI"])
    w, b = await com({"HEI"}); x = b.abertas()[0]; w.preco["HEI"] = 149.0; await passa(w, b, 60); ver("sobe 49 %: aguenta", x["estado"] == "aberta")
    w.preco["HEI"] = 151.0; await passa(w, b, 30); ver("sobe 50 %: compra logo de volta", x["estado"] == "fechada" and x["porque"] == "subiu" and -0.53 < x["ganho"] / x["valor"] < -0.5, x)
    # Livros que não servem
    w, b = await com({"HEI"}, tem_={"kraken": {"HEI"}}, largo={("aster", "HEI"): 0.03}); ver("com o livro da Aster muito aberto, vai à seguinte", b.abertas()[0]["onde"] == "kraken", b.abertas())
    w, b = await com({"HEI"}, livre=0.1); ver("sem ordens que cheguem: não vende, e não insiste", not b.d["vendas"] and not b.d["espera"] and b.d["anuncios"][-1]["fora"] == {"HEI": "não havia ordens que chegassem", "MOVR": "não está em nenhuma das três"}, b.d)
    w, b = await com({"HEI"}, tem_={"hyperliquid": {"HEI"}}, fora={"aster"}); ver("com a Aster calada, vai à Hyperliquid", b.abertas()[0]["onde"] == "hyperliquid")
    # A Binance que falha
    w = Mundo(); w.tem_["aster"] = {"GUA", "HEI"}; w.fora = {"texto"}; b = novo(w); w.anuncia(FUTUROS, "GUAUSDT", ha=600); w.anuncia(VISTA, ha=600); await passa(w, b, 60)
    ver("sem o texto de um anúncio: diz que falta, e não perde os outros", "Vou tentando" in b.erro and [x["moeda"] for x in b.abertas()] == ["HEI"] and b.d["vistos"] == ["a1"], (b.erro, b.d["vistos"]))
    w.fora = set(); await passa(w, b, 60); ver("quando o texto vem, vende", {x["moeda"] for x in b.abertas()} == {"HEI", "GUA"} and not b.erro, b.erro)
    w.fora = {"binance"}; await passa(w, b, 60); ver("com a Binance calada diz isso, e acompanha o que está aberto", "não respondeu" in b.erro and len(b.abertas()) == 2); w.preco["GUA"] = 50.0; await passa(w, b, 30); ver("com o preço de agora", next(x for x in b.abertas() if x["moeda"] == "GUA")["agora"] == 50)
    w, b = await com({"HEI"}, ha=60); w.fora = {"binance"}; await passa(w, b, 600); ver("com a Binance calada, vende o que já tinha visto", [x["moeda"] for x in b.abertas()] == ["HEI"])
    # A corretora calada à hora de fechar, e o funding que não vem
    w, b = await com({"HEI"}); x = b.abertas()[0]; w.fora = {"aster"}; await passa(w, b, 8 * 3600, 300); ver("calada à hora de fechar: espera", x["estado"] == "aberta"); w.fora = set(); w.preco["HEI"] = 80.0; await passa(w, b, 60)
    ver("e fecha quando ela volta, ao preço de então", x["estado"] == "fechada" and x["porque"] == "horas" and perto(x["fecho"], 80.08), x)
    w, b = await com({"HEI"}); x = b.abertas()[0]; w.preco["HEI"] = 90.0; await passa(w, b, 60); w.fora = {"aster"}; await passa(w, b, 29.5 * 3600, 600); ver("um dia calada: ainda espera", x["estado"] == "aberta"); await passa(w, b, 3600, 600); ver("e depois dá-se por fechada ao último preço que se viu", x["porque"] == "calada" and perto(x["fecho"], 90.09), x)
    w, b = await com({"HEI"}); x = b.abertas()[0]; w.fora = {"funding"}; await passa(w, b, 6.5 * 3600, 60); ver("sem o funding, espera um bocado por ele", x["estado"] == "aberta"); await passa(w, b, 3600, 60); ver("mas não mais de uma hora", x["estado"] == "fechada" and x["funding"] == 0)
    # Desligar, o máximo, e a máquina que vai abaixo
    w, b = await com({"HEI", "MOVR"}, "Binance Will Delist HEI on 2026-12-15"); w.anuncia("Binance Will Delist MOVR on 2026-12-15"); await passa(w, b, 60); ver("um anúncio à espera", len(b.d["espera"]) == 1)
    b.mudar({"ligado": False}); ver("desligar deita-o fora", not b.d["espera"]); await passa(w, b, 900); ver("desligado: não vende mais", [x["moeda"] for x in b.d["vendas"]] == ["HEI"]); await passa(w, b, 6 * 3600, 60); ver("mas compra de volta o que lá tinha", not b.abertas())
    w, b = await com({"HEI"}, ha=60); velho = w.livro

    async def demora(c, m):
        b.mudar({"ligado": False})
        return await velho(c, m)
    w.livro = demora; await passa(w, b, 600); ver("desligar enquanto a corretora responde: não vende", not b.d["vendas"] and not b.d["espera"] and not b.erro, (b.d, b.erro))
    nomes = [f"M{i}" for i in range(13)]; w, b = await com(nomes, f"Binance Will Delist {', '.join(nomes)} on 2026-12-15"); ver("no máximo dez ao mesmo tempo, com metade do dinheiro", len(b.abertas()) == 10 and perto(sum(x["qtd"] * 100 for x in b.abertas()), 500))
    w, b = await com({"HEI", "MOVR"}, ha=510); ver("prova: ainda à espera", b.d["espera"] and not b.d["vendas"]); w.t += 60; antes = b.k.gravar

    def morre():
        raise Morreu
    b.k.gravar = morre
    try:
        await b.volta(); ver("a prova da máquina que vai abaixo", False)
    except Morreu:
        pass
    b.k.gravar = antes; w.t += 60; b = Retiradas(b.k.f.parent, w, w, agora=w.agora, avisar=w.ditos.append); await b.volta(); ver("vai abaixo antes de gravar: ao voltar vende, e uma vez só", len(b.d["vendas"]) == 2, b.d["vendas"])
    b = Retiradas(b.k.f.parent, w, w, agora=w.agora); w.t += 60; await b.volta(); ver("vai abaixo depois: ao voltar já lá estão", len(b.d["vendas"]) == 2 and len(b.abertas()) == 2)
    await b.recomecar(300); w.t += 40; await b.volta(); ver("recomeçar limpa tudo, fica ligado, e não volta aos anúncios já vistos", b.d["ligado"] and not b.d["vendas"] and b.total() == 300, b.d)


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
    """As respostas da Binance, tal como ela as dá"""

    def get(self, url, params=None, headers=None):
        if "/list/" in url:
            return Resposta({"code": "000000", "data": {"catalogs": [{"catalogId": 161, "articles": [{"id": 1, "code": "abc", "title": FUTUROS, "type": 1, "releaseDate": 1797333291164}]}]}})
        if params["articleCode"] == "mau":
            return Resposta({"code": "000002", "data": None})
        no = lambda t: {"node": "element", "tag": "p", "attr": {"style": ["color:", "rgb(0,"]}, "child": [{"node": "text", "text": t}]}
        return Resposta({"data": {"title": FUTUROS, "body": json.dumps({"node": "root", "child": [no("Fellow Binancians,"), no("GUAUSDT"), {"node": "element", "tag": "ul", "child": [no("LYNUSDT"), no("\nPNUTUSDT")]}]})}})


class AsterFalsa:
    async def regras(self):
        return {"1000CATUSDT": {"moeda": "CAT", "e": 1000, "aberto": True}, "HEIUSDT": {"moeda": "HEI", "e": 1, "aberto": False}}

    async def livro(self, s):
        return {"compras": [(5.0, 40.0)], "vendas": [(5.01, 40.0)]} if s == "1000CATUSDT" else {"compras": [], "vendas": []}

    async def funding(self, s, de, ate):
        return [(de, 0.001), (ate, 0.002)]


async def leitura():
    a = Anuncios(Rede()); ver("a lista de anúncios", await a.lista() == [("abc", FUTUROS, 1797333291164)], await a.lista()); t = await a.texto("abc"); ver("o texto, tirado da árvore dele", quais(FUTUROS, t) == ["GUA", "LYN", "PNUT"], t)
    try:
        await a.texto("mau"); ver("uma resposta vazia é um erro", False)
    except Erro as e:
        ver("uma resposta vazia é um erro", "não deu os anúncios" in str(e), e)

    class Outras:
        async def livro(self, c, m):
            return (c, m)

        async def funding(self, c, m, de):
            return [(de + 1, 0.1), (de + 99, 0.2)]
    s = Sitios(AsterFalsa(), Outras()); l = await s.livro("aster", "CAT"); ver("na Aster, os preços são por uma moeda", perto(l["compras"][0][0], 0.005) and l["compras"][0][1] == 40000 and await s.tem("aster", "CAT"), l)
    ver("um mercado que a Aster já fechou não conta", not await s.tem("aster", "HEI") and await s.funding("aster", "HEI", 0, 9) == [])
    ver("as outras, pelos nomes de sempre", await s.tem("kraken", "BTC") and not await s.tem("kraken", "NADA") and await s.livro("kraken", "BTC") == ("kraken", "BTC") and await s.funding("hyperliquid", "BTC", 10, 50) == [(11, 0.1)])
    js = (Path(__file__).resolve().parents[2] / "js" / "corretoras.js").read_text("utf-8"); ver("as comissões são as mesmas da app", all(perto(float(re.search(rf"{c}: {{.*?taker: ([\d.]+)", js)[1]), x) for c, x in P.TAXAS.items()))


async def ao_acaso(semente):
    """Duas semanas com anúncios, preços, respostas que faltam e quedas da máquina, tudo à sorte"""
    s, w = random.Random(semente), Mundo(); w.sorte, w.falta = random.Random(semente + 1), s.choice((0, 0.05, 0.2)); nomes = [f"X{i}" for i in range(40)]; mortes = 0
    for m in nomes:
        w.preco[m] = 10 ** s.uniform(-3, 2)
        for c in P.ONDE:
            if s.random() < 0.5:
                w.tem_[c].add(m); w.cobrado[c, m] = [(int((w.t + 3600 * h) * 1000), s.gauss(0, 0.001)) for h in range(24 * 16)]
    b, quando = novo(w), {}
    for _ in range(24 * 14 * 6):
        w.t += 507
        for m in s.sample(nomes, 8):
            w.preco[m] *= 1 + s.gauss(0, 0.05)
        if s.random() < 0.01:
            l = s.sample(nomes, s.randint(1, 4)); w.anuncia(*((f"Binance Will Delist {', '.join(l)} on 2026-12-30",) if s.random() < 0.5 else (FUTUROS, " ".join(f"{m}USDT" for m in l))), ha=s.choice((5, 60, 300)))
            for m in l:
                quando.setdefault(m, []).append(w.artigos[0][2])
        if s.random() < 0.02:
            def morre():
                raise Morreu
            b.k.gravar = morre
        for _ in range(3):
            w.t += 31
            try:
                await b.volta()
            except Morreu:
                mortes += 1; b = Retiradas(b.k.f.parent, w, w, agora=w.agora)
            except Erro:
                pass
    w.falta = 0.0; b = Retiradas(b.k.f.parent, w, w, agora=w.agora); await passa(w, b, 8 * 3600, 300); nome = f"ao acaso {semente}"
    ver(f"{nome}: no fim não fica nada aberto", not b.abertas(), b.abertas())
    for x in b.d["vendas"]:
        ver(f"{nome}: cada venda tem o seu anúncio, dez a trinta minutos antes", any(P.ESPERA <= x["t"] - q <= P.TARDE for q in quando[x["moeda"]]), x)
        certo = sum(t for q, t in w.cobrado[x["onde"], x["moeda"]] if x["t"] < q <= x["contado"]) * x["qtd"] * x["fecho"]
        ver(f"{nome}: o ganho bate certo", (perto(x["funding"], certo, 1e-7) or x["funding"] == 0) and perto(x["ganho"], x["qtd"] * (x["preco"] - x["fecho"]) + x["funding"] - x["comissao"]) and perto(x["comissao"], x["qtd"] * (x["preco"] + x["fecho"]) * P.TAXAS[x["onde"]]), x, certo)
        ver(f"{nome}: fica seis horas, ou sai porque subiu", x["porque"] == "subiu" and x["fecho"] >= 1.5 * x["preco"] or x["porque"] == "horas" and x["fim"] - x["t"] >= P.FICA, x)
        ver(f"{nome}: a mesma moeda não se repete em dez dias", not any(y is not x and y["moeda"] == x["moeda"] and abs(y["t"] - x["t"]) < P.REPETE for y in b.d["vendas"]))
    return len(b.d["vendas"]), mortes


async def principal():
    titulos()
    await regras()
    await cuidados()
    await leitura()
    de, n = (int(x) for x in (sys.argv[1:3] + ["1", "25"][len(sys.argv) - 1:]))
    somas = [await ao_acaso(i) for i in range(de, de + n)]
    print(f"{sum(x for x, _ in somas)} vendas ao acaso, com {sum(x for _, x in somas)} quedas da máquina")


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    asyncio.run(principal())
    print(f"{feitas - len(maus)} de {feitas} certas" + (f", {len(maus)} falharam" if maus else ""))
    sys.exit(1 if maus else 0)
