"""O bot com dinheiro a fingir, contra uma Aster a fingir com um relógio que anda depressa: a lista do dia, as compras, os alvos, os cortes, e tudo isto com
respostas que se perdem e a máquina a ir abaixo a meio.
  python testes/teste_bot.py [semente] [sessões]       SO=12 corre só essa sessão ao acaso e mostra o que aconteceu"""
import asyncio
import bisect
import hashlib
import hmac
import json
import logging
import math
import os
import random
import sys
import tempfile
import time
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer
from Crypto.Cipher import AES
from Crypto.Hash import SHA256
from Crypto.PublicKey import ECC
from Crypto.Signature import DSS

sys.path[:0] = [str(Path(__file__).resolve().parent.parent)]
import corretoras as C
import estrategia as E
import notificar as N
import servidor as S
from aster import HORA_MS, MIN, Aster, AsterAFingir, Caderno, separar
from bot import Bot, encostar
from corretoras import Erro, SemResposta
from desbloqueios import Desbloqueios
from retiradas import Retiradas
from teste_retiradas import Mundo as Retira

DIA = 24 * HORA_MS
maus, feitas = [], 0


def ver(nome, certo, *mais):
    global feitas
    feitas += 1
    if not certo:
        maus.append(nome)
        print("FALHOU:", nome, *[str(x)[:600] for x in mais])


class Rapido:
    """O asyncio de sempre, sem as esperas"""
    def __getattr__(self, k):
        return getattr(asyncio, k)

    @staticmethod
    async def sleep(_):
        await asyncio.sleep(0)


class Morreu(BaseException):
    """A máquina foi abaixo neste instante"""


class Relogio:
    def __init__(self, dia=20800, hora=8.02):
        self.t = (dia * 24 + hora) * 3600

    def __call__(self):
        return self.t

    def ate(self, dias=0, hora=8.02):
        """Avança para esta hora, daqui a tantos dias"""
        self.t = ((int(self.t // 86400) + dias) * 24 + hora) * 3600


class Praca(Aster):
    """Responde como a Aster, com preços que se escolhem: por(simbolo, preço) muda-o a partir de agora."""

    def __init__(self, relogio, simbolos, livro=1e6):
        super().__init__(None, relogio)
        self.px = {s: [(0, p)] for s, p in simbolos.items()}  # as mudanças de preço, por ordem: (quando em ms, preço)
        self.estado, self.taxa, self.livro_vale, self.falha = {s: "TRADING" for s in simbolos}, {}, livro, lambda rota: None
        self.atraso = 0  # segundos até o funding de uma hora aparecer

    def por(self, s, p, t=None):
        self.px[s].append((int(t if t is not None else self.agora() * 1000), p))

    def preco(self, s, t):
        return self.px[s][max(0, bisect.bisect_right(self.px[s], t, key=lambda x: x[0]) - 1)][1]

    async def pedir(self, rota, **p):
        self.falha(rota)
        agora, s = int(self.agora() * 1000), p.get("symbol")
        if s and s not in self.px:
            raise Erro("A Aster respondeu: Invalid symbol.")
        if rota == "exchangeInfo":
            return {"symbols": [{"symbol": x, "baseAsset": x[:-4], "quoteAsset": "USDT", "contractType": "PERPETUAL", "status": self.estado[x], "onboardDate": 0, "filters": [
                {"filterType": "PRICE_FILTER", "tickSize": "0.00001"}, {"filterType": "LOT_SIZE", "stepSize": "1", "minQty": "1", "maxQty": "10000000"}, {"filterType": "MIN_NOTIONAL", "notional": "5"}]} for x in self.px]}
        if rota == "depth":
            m = self.preco(s, agora)
            return {"asks": [[m * (1 + .001 * i), self.livro_vale / m] for i in range(1, 60)], "bids": [[m * (1 - .001 * i), self.livro_vale / m] for i in range(1, 60)]}
        if rota == "premiumIndex":
            return [{"symbol": x, "markPrice": self.preco(x, agora)} for x in self.px]
        if rota == "klines":
            passo = {"1m": MIN, "1h": HORA_MS}[p["interval"]]
            ini, out, ts = -(-p["startTime"] // passo) * passo, [], [x[0] for x in self.px[s]]
            while ini <= min(p["endTime"], agora) and len(out) < p["limit"]:
                o = self.preco(s, ini - 1)
                v = [o] + [x[1] for x in self.px[s][bisect.bisect_left(ts, ini):bisect.bisect_left(ts, ini + passo)] if x[0] <= agora]
                out.append([ini, o, max(v), min(v), v[-1], 1000, ini + passo - 1, 1000])
                ini += passo
            return out
        if rota == "fundingRate":
            de = -(-p["startTime"] // (8 * HORA_MS)) * 8 * HORA_MS
            return [{"fundingTime": t, "fundingRate": self.taxa[s]} for t in range(de, min(p["endTime"], agora - self.atraso * 1000) + 1, 8 * HORA_MS)] if self.taxa.get(s) else []
        raise AssertionError(rota)


class Listas:
    """No lugar da Estrategia: dá os sinais que se escreverem para cada dia"""

    def __init__(self):
        self.sinais, self.vivas, self.falha, self.subida = {}, 5, 0, {}  # subida: {moeda: (mínimo, máximo)} em que se medem os níveis

    async def lista(self, hora):
        if self.falha:
            self.falha -= 1
            raise Erro("A Binance não respondeu.")
        return {"hora": hora, "feita": 0, "fonte": "prova", "vistas": 90, "faltam": [], "familia": [], "pumps_30d": self.vivas,
                "sinais": [{"moeda": m, "t": hora * HORA_MS, "subida": .2, "vezes": 50, "volume": 1e6, "cap": 2e7, "pumps": 1 if f else 9, "fresca": f, **dict(zip(("baixo", "alto"), self.subida.get(m, ())))} for m, f in self.sinais.get(hora // 24, [])]}


class Casa:
    """Tudo o que é preciso para o bot andar: a praça, as listas, a pasta dos ficheiros, e um bot que se pode deitar abaixo e levantar"""

    def __init__(self, simbolos, **mais):
        self.r = Relogio()
        self.p, self.l, self.pasta, self.avisos = Praca(self.r, simbolos, **mais), Listas(), tempfile.mkdtemp(), []
        self.levantar()

    def levantar(self):
        self.c = AsterAFingir(self.p, self.pasta)
        self.b = Bot(self.pasta, self.c, self.l, agora=self.r, avisar=self.avisos.append)

    @property
    def dia(self):
        return int(self.r.t // 86400)

    async def dias(self, n, voltas=(8.02, 8.03, 13, 20)):
        for _ in range(n):
            self.r.ate(1, voltas[0])
            for h in voltas:
                self.r.ate(0, h)
                await self.b.volta()

    def bate_certo(self):
        """O dinheiro da corretora é o do princípio, mais o que cada aposta ganhou ou perdeu até agora"""
        ap, pos = self.b.d["apostas"], {p["moeda"]: p for p in self.c.c.d["posicoes"].values()}
        veio = sum(s["qtd"] * (s["preco"] - a["preco"]) - s["comissao"] for a in ap for s in a["saidas"]) + sum(a["funding"] - a["comissao"] for a in ap)
        dinheiro = math.isclose(self.c.c.d["dinheiro"], self.b.d["capital"] + veio, abs_tol=1e-6)
        mesmas = {a["moeda"] for a in self.b.abertas()} == set(pos)
        qtds = all(math.isclose(float(pos[a["moeda"]]["qtd"]), a["qtd"] - sum(s["qtd"] for s in a["saidas"]), rel_tol=1e-9) for a in self.b.abertas() if a["moeda"] in pos)
        return dinheiro and mesmas and qtds


# ------------------------------------------------------------------------------------------------ A lista do dia
def velas_de(n, fim, preco, volume=1000.0, balanco=0.0):
    """n velas de uma hora até à hora 'fim' (exclusive). balanco: quanto o preço anda para um lado e para o outro"""
    out, a = [], preco
    for h in range(fim - n, fim):
        b = preco * (1 + balanco * math.sin(h * 1.7))
        out.append([h * HORA_MS, a, max(a, b), min(a, b), b, volume])
        a = b
    return out


def contas_da_lista():
    hora = 20800 * 24 + 8
    ver("saltos: um por movimento, com meia hora de descanso", E.saltos([[0, 1, 1, 1, 1, 0]] * 10 + [[0, 1, 1.05, 1, 1.05, 0]] * 40 + [[0, 1, 1.09, 1.05, 1.09, 0]] * 5) == 2)
    ver("saltos: 2,9 % não chega", E.saltos([[0, 1, 1, 1, 1, 0]] * 10 + [[0, 1, 1.029, 1, 1.02, 0]] * 40) == 0)
    a, b = [math.sin(i) for i in range(720)], [math.sin(i) * 2 + 1 for i in range(720)]
    ver("correlação de duas iguais", math.isclose(E.correlacao(a, b), 1) and math.isclose(E.correlacao(a, [-x for x in b]), -1) and math.isnan(E.correlacao(a[:100], b[:100])))
    ver("variações: uma hora sem negócios fica com o preço de antes", E.variacoes({9: 1.0, 11: 2.0}, 13, 3) == [0.0, 1.0, 0.0])
    # Uma vela que explode ontem às 15h: conta. A mesma outra vez dois dias depois: não. Ao fim de cinco dias de sossego: volta a contar
    btc = {k[0] // HORA_MS: k[4] for k in velas_de(1000, hora, 100, balanco=.004)}

    def moeda(quando, subida=.12, vezes=40, oferta=2e7, premio=.001, dias=()):
        hs = velas_de(1000, hora, 1.0, balanco=0)
        for i, k in enumerate(hs):  # anda à toa, sem ligar à Bitcoin
            k[1], k[4] = 1 + .01 * math.sin(i * 2.9), 1 + .01 * math.sin(i * 2.9 + 1)
            if k[0] // HORA_MS in quando:
                k[1], k[4], k[5] = 1.0, 1 + subida, 1000.0 * vezes
            k[2], k[3] = max(k[1], k[4]), min(k[1], k[4])
        pre = [[h * HORA_MS, 0, 0, 0, premio, 0] for h in range(hora - 500, hora)]
        return E.Moeda("X", "XUSDT", 1, oferta, hs, pre, [[d * DIA, 1, 1.4 if d in dias else 1.1, .95, 1, 1e6] for d in range(20700, 20800)], btc)
    s = lambda m, h=hora: m.sinais(h - 24, h, 5e3)
    x = s(moeda([hora - 17]))
    ver("a subida em que se medem os níveis: do mínimo da semana antes ao máximo até às 8h", math.isclose(x[0]["alto"], 1.12) and .989 < x[0]["baixo"] < .991, x)
    ver("explosão de ontem", len(x) == 1 and x[0]["t"] == (hora - 16) * HORA_MS and math.isclose(x[0]["subida"], .12) and math.isclose(x[0]["vezes"], 40) and x[0]["fresca"], x)
    ver("subiu 9 %, ou com 25 vezes o volume: não é explosão", not s(moeda([hora - 17], .09)) and not s(moeda([hora - 17], .12, 25)))
    ver("com outra há dois dias não conta, e com outra há seis conta", not s(moeda([hora - 60, hora - 17])) and len(s(moeda([hora - 160, hora - 17]))) == 1)
    ver("cada uma que se salta recomeça os cinco dias", not s(moeda([hora - 200, hora - 100, hora - 17])))
    ver("uma vela que ainda não fechou não conta", not s(moeda([hora])))
    ver("grande de mais, ou com os futuros mais baratos do que o índice: fora", not s(moeda([hora - 17], oferta=5e8)) and not s(moeda([hora - 17], premio=-.001)))
    ver("fresca até quatro dias de +30 %, gasta com cinco", s(moeda([hora - 17], dias=range(20790, 20794)))[0]["fresca"] and not s(moeda([hora - 17], dias=range(20790, 20795)))[0]["fresca"])
    seguidora = moeda([hora - 17])
    seguidora.anda = {h: p / 100 for h, p in btc.items()}
    ver("a que segue a Bitcoin não é da família", not s(seguidora))
    f, sinais, vivas = E.Estrategia.responder([moeda([hora - 17]), moeda([], dias=[20795])], hora, 5e3)
    grande = E.Estrategia.responder([moeda([], oferta=5e8)], hora, 5e3)
    ver("uma moeda grande não vai para a lista de vigia", not grande[0])
    ver("a família e os sinais", len(f) == 2 and len(sinais) == 1 and vivas == 0 and f[0]["explodiu"] and not f[1]["explodiu"], f)
    ver("1000PEPE é PEPE, vezes mil", separar("1000PEPE") == ("PEPE", 1000) and separar("1MBABYDOGE") == ("BABYDOGE", 1000000) and separar("1INCH") == ("1INCH", 1) and separar("H") == ("H", 1))


class RedeBinance:
    """A Binance (ou a Aster) a responder ao que a lista do dia pergunta. moedas: {símbolo: (preço, o que tem de diferente)}"""

    def __init__(self, hora, moedas, alpha, vista=()):
        self.hora, self.moedas, self.alpha, self.vista, self.recusa, self.maus, self.corta, self.pedidos, self.versoes = hora, moedas, alpha, vista, False, set(), 0, [], set()

    def get(self, url, params=None):
        q, casa, rota = params or {}, url.split("/")[2], url.split("?")[0].rsplit("/", 1)[1]
        self.versoes.add((casa, rota, url.split("/")[4]))
        self.pedidos.append((casa, rota, q.get("pair") or q.get("symbol"), q.get("interval")))
        if casa == "data-api.binance.vision":
            # Uma que lá esteve e já não se negoceia, ou que só se negoceia em bitcoins, não conta como estando à vista
            return Resposta({"symbols": [{"baseAsset": m, "quoteAsset": "USDT", "status": "TRADING"} for m in self.vista] + [{"baseAsset": "F5", "quoteAsset": "USDT", "status": "BREAK"}, {"baseAsset": "F6", "quoteAsset": "BTC", "status": "TRADING"}]})
        if casa == "www.binance.com":
            return Resposta({"data": self.alpha})
        if self.recusa and casa == "fapi.binance.com":
            return Resposta({}, 451)
        if rota == "exchangeInfo":
            return Resposta({"symbols": [{"symbol": s, "baseAsset": s[:-4], "quoteAsset": "USDT", "contractType": "PERPETUAL", "status": "TRADING", "onboardDate": 0, **x} for s, (_, x) in self.moedas.items()]})
        if rota == "price":
            return Resposta([{"symbol": s, "price": str(px)} for s, (px, _) in self.moedas.items()])
        s, n, ate = q.get("pair") or q["symbol"], int(q["limit"]), int(q["endTime"])
        if s in self.maus:
            return Resposta({"code": -1121}, 400)
        passo = {"1h": HORA_MS, "1d": DIA, "1m": 60_000}[q["interval"]]
        v, semente, px = [], sum(map(ord, s)), self.moedas[s][0]
        ritmo, semente = (1.7, 0) if s in ("BTCUSDT", "SEGUEUSDT") else (2.9, semente)  # uma que anda ao lado da Bitcoin, e as outras à toa
        for t in range((ate // passo + 1 - n) * passo, ate, passo):
            h = t // HORA_MS
            a, b, vol = px * (1 + .01 * math.sin(h * ritmo + semente)), px * (1 + .01 * math.sin(h * ritmo + semente + 1)), 1e5
            if s == "F0USDT" and h == self.hora - 17 and passo == HORA_MS:  # explodiu ontem
                a, b, vol = px, px * 1.2, 1e7
            if rota == "premiumIndexKlines":
                a = b = .001
            v.append([t, str(a), str(max(a, b) * (1.0001 if passo < DIA else 1.06)), str(min(a, b)), str(b), "0", t + passo - 1, str(vol), 0, "0", "0", "0"])
        return Resposta(v[:len(v) - self.corta] if s == "BTCUSDT" else v)


class Resposta:
    def __init__(self, j, status=200):
        self.j, self.status = j, status

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def json(self, content_type=None):
        return self.j


async def lista_inteira():
    """Do que as bolsas respondem até à lista das 8h: quem entra na família, quem fica de fora, e o que falha"""
    hora, ritmo, E.Fonte.RITMO = 20800 * 24 + 8, E.Fonte.RITMO, 1e12
    no_alpha = lambda m, px, **x: {"symbol": m, "price": str(px), "circulatingSupply": "20000000", "offline": False, "count24h": "9000", **x}
    boas = {f"F{i}USDT": (1.0 + i / 10, {}) for i in range(11)}
    casos = {"NAVISTAUSDT": (1, {}), "SEMALPHAUSDT": (1, {}), "OUTRAUSDT": (1, {}), "NOVAUSDT": (1, {"onboardDate": hora * HORA_MS - 30 * DIA}), "FECHADAUSDT": (1, {"status": "SETTLING"}), "EMUSDCUSDT": (1, {"quoteAsset": "USDC"}), "TRIMESTREUSDT": (1, {"contractType": "CURRENT_QUARTER"}),
             "FORAUSDT": (1, {}), "FORAVIVAUSDT": (1, {}), "ACAOUSDT": (1, {}), "RWAUSDT": (1, {}), "1000MILUSDT": (2, {}), "DUASUSDT": (1, {}), "JAVELHAUSDT": (1, {"onboardDate": hora * HORA_MS - 31 * DIA}), "SEGUEUSDT": (1, {}), "BTCUSDT": (90000, {})}
    alpha = [*(no_alpha(s[:-4], px) for s, (px, _) in boas.items()), no_alpha("NAVISTA", 1), no_alpha("OUTRA", 3), no_alpha("NOVA", 1), no_alpha("FECHADA", 1), no_alpha("EMUSDC", 1), no_alpha("TRIMESTRE", 1), no_alpha("FORA", 1, offline=True, count24h="5"), no_alpha("FORAVIVA", 1, offline=True, count24h="500"),
             no_alpha("ACAO", 1, stockState=1), no_alpha("RWA", 1, rwaInfo={"x": 1}), no_alpha("MIL", .00201, circulatingSupply="9000000000"), no_alpha("DUAS", 1.3, circulatingSupply="1"), no_alpha("duas", 1.01), no_alpha("JAVELHA", 1), no_alpha("SEGUE", 1)]
    rede = RedeBinance(hora, {**boas, **casos}, alpha, ("NAVISTA", "BTC"))
    l = await E.Estrategia(rede).lista(hora); quais = {x["moeda"] for x in l["familia"]}
    ver("a família: sem mercado à vista, no Alpha com o mesmo preço, há 31 dias ou mais, a negociar, e sem seguir a Bitcoin", quais == {*(s[:-4] for s in boas), "FORAVIVA", "MIL", "DUAS", "JAVELHA"} and l["vistas"] == 16 and l["fonte"] == "Binance" and not l["faltam"], quais ^ {*(s[:-4] for s in boas), "FORAVIVA", "MIL", "DUAS", "JAVELHA"}, l["vistas"])
    mil, duas, f0 = (next(x for x in l["familia"] if x["moeda"] == m) for m in ("MIL", "DUAS", "F0"))
    ver("as que se vendem aos mil: preço e tamanho por uma moeda", .0019 < mil["preco"] < .0021 and 1.7e7 < mil["cap"] < 1.9e7, mil); ver("com duas fichas da mesma sigla, conta a do preço mais parecido", 1.9e7 < duas["cap"] < 2.1e7, duas)
    ver("quem explodiu ontem é o sinal, e mais ninguém", [(x["moeda"], x["fresca"]) for x in l["sinais"]] == [("F0", True)] and f0["explodiu"] == (hora - 16) * HORA_MS and math.isclose(l["sinais"][0]["subida"], .2), l["sinais"])
    ver("quanto mexe por dia, e a lista por ordem dos pontos", .06 < f0["mexe"] < .09 and [x["pontos"] for x in l["familia"]] == sorted((x["pontos"] for x in l["familia"]), reverse=True) and all(x["pontos"] == 4 + (x["cap"] < 5e7) + ((x["saltos"] or 0) >= 3) + ((x["saltos"] or 0) >= 8) + (x["mexe"] >= .1) for x in l["familia"]), f0)
    rede.maus = {"F3USDT"}; l = await E.Estrategia(rede).lista(hora); ver("uma moeda que não responde fica de fora, e diz-se qual", l["faltam"] == ["F3"] and len(l["familia"]) == 14, l["faltam"])

    async def falha(**x):
        r = RedeBinance(hora, rede.moedas, rede.alpha, rede.vista)
        for k, v in x.items():
            setattr(r, k, v)
        try:
            return await E.Estrategia(r).lista(hora), r
        except Erro as e:
            return str(e), r
    ver("com muitas a falhar não há lista", "Não consegui ler 2 das 16" in (await falha(maus={"F3USDT", "F4USDT"}))[0]); ver("nem sem a última vela da Bitcoin", "ainda não chegou" in (await falha(corta=1))[0])
    ver("nem com uma das listas da Binance cortada a meio", "Só encontrei 5 moedas" in (await falha(alpha=alpha[:5]))[0])
    l, r = await falha(recusa=True); ver("se a Binance não responder a esta máquina, usa-se a Aster, com o preço do índice", l["fonte"] == "Aster" and {x["moeda"] for x in l["familia"]} == quais and ("fapi.asterdex.com", "indexPriceKlines", "F0USDT", "1h") in r.pedidos and r.pedidos[0][0] == "fapi.binance.com", l if isinstance(l, str) else l["fonte"])
    ver("  a Binance pergunta-se na v1, menos os preços, e a Aster na v3", {v for c, x, v in r.versoes if c == "fapi.asterdex.com"} == {"v3"} and {v for c, x, v in rede.versoes if c == "fapi.binance.com" and x == "price"} == {"v2"} and {v for c, x, v in rede.versoes if c == "fapi.binance.com" and x != "price"} == {"v1"}, sorted(rede.versoes))
    # Devagar, para não tirar a vez a outros programas da mesma máquina: o peso de cada pedido é pelas velas que pede
    E.Fonte.RITMO = 100; f, t, fim = E.Fonte(None, "X", "", 0, ""), time.monotonic(), {}

    async def um(n):
        await f.vez(n); fim[n] = time.monotonic() - t
    await asyncio.gather(*(um(n) for n in (1500, 500, 100, 1))); ver("os pedidos da lista esperam uns pelos outros, conforme o peso de cada um", fim[1500] < .05 and .09 < fim[500] < .2 and .14 < fim[100] < .25 and .16 < fim[1] < .3, fim)
    E.Fonte.RITMO = ritmo


async def leituras():
    """As velas da Aster vêm às 1500 de cada vez, e um reforço na conta a fingir faz a média"""
    pedidos = []

    class As1500:
        def get(self, url, params):
            pedidos.append(int(params["startTime"]))
            return Resposta([[t, "1", "1", "1", "1", "0", 0, "5"] for t in range(int(params["startTime"]), int(params["endTime"]) + 1, MIN)][:int(params["limit"])])
    v = await Aster(As1500()).velas("AAAUSDT", "1m", 600 * MIN, 4600 * MIN); ver("quatro mil velas: pede-se outra vez a partir da última, sem falhas nem repetidas", [k[0] // MIN for k in v] == list(range(600, 4600)) and [p // MIN for p in pedidos] == [600, 2100, 3600], (len(v), pedidos))
    k = Casa({"AAAUSDT": 1.0}); ordem = {"moeda": "AAA", "lado": "long", "tipo": "mercado", "alav": 1, "valor": 100}; await k.c.regras("AAAUSDT"); await k.c.mercado_agora({**ordem, "pedido": "a"}); um = dict(k.c.c.d["posicoes"]["AAAUSDT"])
    k.p.por("AAAUSDT", 2.0); await k.c.mercado_agora({**ordem, "pedido": "b"}); p, a, b = k.c.c.d["posicoes"]["AAAUSDT"], float(um["qtd"]), await k.c.negocio("b")
    ver("um reforço: a entrada é a média pelo que se pagou, e a margem soma", math.isclose(p["entrada"], (a * um["entrada"] + b["qtd"] * b["preco"]) / (a + b["qtd"])) and math.isclose(float(p["qtd"]), a + b["qtd"]) and math.isclose(p["margem"], um["margem"] + b["qtd"] * b["preco"]) and 1.3 < p["entrada"] < 1.37, p)
    (await k.c.pub.regras())["AAAUSDT"]["aberto"] = False; antes = dict(k.c.c.d["posicoes"]["AAAUSDT"])
    try:
        foi = await k.c.mercado_agora({**ordem, "pedido": "c"})
    except Erro as e:
        foi = str(e)
    ver("um mercado em pausa não deixa comprar", "não tem este mercado aberto" in str(foi) and k.c.c.d["posicoes"]["AAAUSDT"] == antes, foi)


# ------------------------------------------------------------------------------------------------ O bot
async def percurso():
    ver("alvos encostados aos números redondos", [round(encostar(x), 6) for x in (.203, .2, .1995, .207, .25, 4.1, 9.99, 10.2)] == [.1994, .1994, .1994, .207, .25, 3.988, 9.97, 9.97], [encostar(x) for x in (.203, .2, .1995, .207, .25, 4.1, 9.99, 10.2)])
    k = Casa({"AAAUSDT": .05, "BBBUSDT": .11, "CCCUSDT": 1.3, "DDDUSDT": .009, "EEEUSDT": 2.0})
    d0 = k.dia
    k.l.sinais = {d0: [("AAA", True), ("BBB", False)], d0 + 1: [("AAA", True), ("CCC", True)], d0 + 2: [("DDD", True)]}
    await k.b.volta()
    ver("desligado não faz nada", not k.b.d["feita"] and not k.c.c.d["posicoes"])
    k.b.mudar({"ligado": True})
    await k.b.volta()
    a, b = k.b.abertas()
    ver("compra 2 % numa fresca e 1 % numa gasta", abs(a["valor"] - 20) < .1 and abs(b["valor"] - 10) < .2 and (a["moeda"], b["moeda"]) == ("AAA", "BBB"), a, b)
    ver("paga o preço do livro e a comissão", math.isclose(a["preco"], .05 * 1.001) and math.isclose(a["comissao"], a["valor"] * .0004))
    o = sorted(k.c.c.d["ordens"], key=lambda o: (o["moeda"], o["preco"]))
    ver("ficam logo postas metade a +200 % e metade a +500 %", [(x["moeda"], round(x["preco"], 5)) for x in o] == [("AAA", .14950), ("AAA", .29910), ("BBB", .33033), ("BBB", .66066)] or [(x["moeda"], x["preco"]) for x in o] == [("AAA", .15015), ("AAA", .2991), ("BBB", .33033), ("BBB", .66066)], o)
    ver("as duas ordens somam a posição", all(sum(float(x["qtd"]) for x in o if x["moeda"] == m) == q for m, q in (("AAA", a["qtd"]), ("BBB", b["qtd"]))), o)
    ver("não repete a lista no mesmo dia", k.b.d["plano"]["estado"] == "feito" and (await k.b.volta()) is None and len(k.b.abertas()) == 2)
    await k.dias(1)
    ver("a que já tem não se compra outra vez", [(x["moeda"], x["estado"]) for x in k.b.d["plano"]["compras"]] == [("AAA", "fora"), ("CCC", "feito")], k.b.d["plano"])
    # AAA triplica: sai metade
    k.r.ate(0, 21); k.p.por("AAAUSDT", .16); k.r.ate(0, 21.5); k.p.por("AAAUSDT", .12)
    k.r.ate(0, 22); await k.b.volta()
    a = next(x for x in k.b.abertas() if x["moeda"] == "AAA")
    ver("o alvo executa mesmo que o preço já tenha voltado", [x["feito"] for x in a["alvos"]] == [True, False] and len(a["saidas"]) == 1 and math.isclose(a["saidas"][0]["preco"], a["alvos"][0]["preco"], rel_tol=1e-4) and a["saidas"][0]["comissao"] == 0, a)
    ver("avisa", "AAA: vendi metade no alvo de +200 %." in k.avisos, k.avisos)
    ver("contas certas a meio", k.bate_certo())
    # BBB cai 55 %: só se corta às 8h
    k.p.por("BBBUSDT", .11 * .45); await k.b.volta()
    ver("antes das 8h não corta", len(k.b.abertas()) == 3)
    await k.dias(1)
    f = [x for x in k.b.d["apostas"] if x["estado"] == "fechada"]
    ver("às 8h corta a que está abaixo de -50 %", len(f) == 1 and f[0]["moeda"] == "BBB" and f[0]["saidas"][0]["porque"] == "corte" and -.57 < f[0]["ganho"] / f[0]["valor"] < -.54, f)
    ver("e as ordens dela saem", not any(o["moeda"] == "BBB" for o in k.c.c.d["ordens"]))
    # AAA a seis vezes, com o bot desligado há dias
    k.r.ate(1, 3); k.p.por("AAAUSDT", .5); k.r.ate(0, 4); k.p.por("AAAUSDT", .1)
    k.r.ate(4, 11); k.levantar(); await k.b.volta()
    a = next(x for x in k.b.d["apostas"] if x["moeda"] == "AAA")
    ver("depois de dias em baixo, vê nas velas que o segundo alvo executou", a["estado"] == "fechada" and len(a["saidas"]) == 2 and a["saidas"][1]["porque"] == "+500 %" and a["ganho"] / a["valor"] > 3.4, a)
    ver("contas certas depois de fechar", k.bate_certo())
    # O funding
    k.p.taxa["CCCUSDT"] = .001; k.c.c.d["posicoes"]["CCCUSDT"]["pago"] = int(k.r.t * 1000)
    c = next(x for x in k.b.abertas() if x["moeda"] == "CCC"); antes = c["funding"]
    await k.dias(2)
    ver("paga o funding", math.isclose(c["funding"] - antes, -c["qtd"] * 1.3 * .001 * 6, rel_tol=.2) and k.bate_certo(), c["funding"], antes)
    for atraso in (1, 6, 40, 200):  # o da hora só aparece uns segundos depois dela, e o bot passa por lá a qualquer instante
        k.p.atraso, n, fim = atraso, sum(m["tipo"] == "funding" for m in k.c.c.d["movimentos"]), k.r.t + 2 * 86400
        while k.r.t < fim:
            k.r.t += 47 if (k.r.t + 120) % 28800 < 900 else 400
            await k.b.volta()
        cobrou = [m["t"] for m in k.c.c.d["movimentos"] if m["tipo"] == "funding"][n:]
        ver(f"o funding que aparece {atraso} s depois da hora: cobra-se sempre, e uma vez só", len(cobrou) == len(set(cobrou)) == 6 and k.bate_certo(), cobrou)
    k.p.atraso = 0
    await k.dias(47, (8.02, 8.03))
    ver("aos 60 dias vende", all(x["saidas"][-1]["porque"] == "prazo" and 59.9 < (x["fim"] - x["t"]) / DIA < 60.1 for x in k.b.d["apostas"] if x["moeda"] in ("CCC", "DDD")) and not k.b.abertas(), k.b.d["apostas"][-2:])
    ver("contas certas no fim", k.bate_certo() and math.isclose(k.c.c.d["dinheiro"], 1000 + sum(x["ganho"] for x in k.b.d["apostas"])))
    r = k.b.resumo()
    ver("resumo", r["contas"]["fechadas"] == 4 and r["contas"]["ganhas"] == 1 and len(r["dias"]) > 55 and json.dumps(r))


async def niveis():
    """Os alvos nos níveis de Fibonacci"""
    k = Casa({"AAAUSDT": .0412, "BBBUSDT": .0412, "CCCUSDT": .0412, "DDDUSDT": .0412}); compra = .0412 * 1.001
    k.l.sinais = {k.dia: [(m, True) for m in ("AAA", "BBB", "CCC", "DDD")]}; k.l.subida = {"AAA": (.03, .042), "BBB": (.04, .042), "CCC": (.001, .5)}
    k.b.mudar({"ligado": True}); await k.b.volta()
    a = {x["moeda"]: x["alvos"] for x in k.b.abertas()}
    # AAA subiu de 0,030 a 0,042: +200 % são 0,1237, e o primeiro nível a partir daí é o 8, a 0,126. Vende meio por cento antes
    ver("o primeiro nível a partir de +200 %, meio por cento antes", math.isclose(a["AAA"][0]["preco"], (.03 + 8 * .012) * .995) and a["AAA"][0]["nome"] == "nível 8 (+204 %)", a["AAA"])
    ver("e o primeiro a partir de +500 %, muito para lá de 8", math.isclose(a["AAA"][1]["preco"], (.03 + 18.272 * .012) * .995) and a["AAA"][1]["nome"] == "nível 18,272 (+501 %)", a["AAA"])
    ver("numa subida pequena os níveis são muitos, e ficam perto de +200 % e +500 %", all(1 <= t["preco"] / (compra * v) < 1.02 for t, v in zip(a["BBB"], (3, 6))) and a["BBB"][0]["nome"].startswith("nível 4"), a["BBB"])
    ver("um nível longe de mais, ou sem se saber a subida: +200 % e +500 % certos", [t["nome"] for t in a["CCC"] + a["DDD"]] == ["+200 %", "+500 %"] * 2, a["CCC"], a["DDD"])
    ver("as vendas ficam postas a esses preços", len(k.c.c.d["ordens"]) == 8 and all(any(math.isclose(o["preco"], t["preco"], rel_tol=1e-3) for o in k.c.c.d["ordens"] if o["moeda"] == m) for m in a for t in a[m]))
    k.r.ate(0, 12); k.p.por("AAAUSDT", .126); k.r.ate(0, 13); await k.b.volta()
    ver("vende antes do nível, e diz qual era", any(x == "AAA: vendi metade no nível 8 (+204 %)." for x in k.avisos) and k.bate_certo(), k.avisos)
    k.b.mudar({"niveis": False}); k.l.subida = {m: (.03, .042) for m in ("AAA", "BBB")}; k.l.sinais = {k.dia + 1: [("BBB", True)]}; antes = [t["preco"] for t in a["BBB"]]
    k.b.largar(next(x["id"] for x in k.b.abertas() if x["moeda"] == "BBB")); k.r.t += 60; await k.b.volta(); await k.dias(1)
    ver("sem os níveis volta a +200 % e +500 %, só nas compras novas", [t["nome"] for t in k.b.abertas()[-1]["alvos"]] == ["+200 %", "+500 %"] and next(x for x in k.b.abertas() if x["moeda"] == "AAA")["alvos"][1]["nome"] == "nível 18,272 (+501 %)" and antes, k.b.abertas())


async def cuidados():
    # Quem confirma
    k = Casa({"AAAUSDT": 1.0, "BBBUSDT": 1.0, "CCCUSDT": 1.0})
    d0 = k.dia; k.l.sinais = {d0: [("AAA", True), ("BBB", True)], d0 + 1: [("CCC", True)]}
    k.b.mudar({"ligado": True, "confirmar": True}); await k.b.volta(); await k.b.volta()
    ver("à espera de confirmação não compra", k.b.d["plano"]["estado"] == "a espera" and not k.c.c.d["posicoes"] and any("Falta confirmares" in x for x in k.avisos), k.avisos)
    try:
        k.b.confirmar(1); ver("confirmar outra lista", False)
    except Erro:
        pass
    k.b.confirmar(k.b.d["plano"]["hora"], ["BBB"]); await k.b.volta()
    ver("compra só o que se confirmou", [a["moeda"] for a in k.b.abertas()] == ["AAA"] and k.b.d["plano"]["compras"][1]["erro"] == "Tiraste-a da lista.")
    await k.dias(1); await k.dias(1)
    ver("sem resposta até ao dia seguinte, não se compra", [a["moeda"] for a in k.b.abertas()] == ["AAA"] and any("ficou por confirmar" in n["texto"] for n in k.b.d["notas"]))
    # Com dinheiro verdadeiro há sempre alguém a confirmar, diga o ficheiro o que disser
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}
    k.c.a_fingir = False; k.b.mudar({"ligado": True, "confirmar": False}); await k.b.volta(); await k.b.volta()
    ver("com dinheiro verdadeiro pede sempre", k.b.pede and k.b.d["plano"]["estado"] == "a espera" and not k.c.c.d["posicoes"])
    k.b.mudar({"confirmar": False}); await k.b.volta()
    ver("e desligar a confirmação não a dispensa", k.b.d["plano"]["estado"] == "a espera" and not k.c.c.d["posicoes"])
    try:
        await k.b.recomecar(500); ver("não se recomeça uma conta verdadeira", False)
    except Erro:
        pass
    # O travão
    k = Casa({"AAAUSDT": 1.0, "BBBUSDT": 1.0}); d0 = k.dia; k.l.sinais = {d0: [("AAA", True)], d0 + 2: [("BBB", True)], d0 + 4: [("BBB", True)]}
    k.b.mudar({"ligado": True}); await k.b.volta(); await k.dias(1)
    k.c.c.d["dinheiro"] -= 300; await k.dias(1)
    ver("o travão: a conta caiu mais de um quarto", "25 %" in k.b.d["travado"] and not k.b.d["plano"]["compras"] and len(k.b.abertas()) == 1, k.b.d["travado"])
    k.b.mudar({"destravar": True}); await k.dias(2)
    ver("sem o travão volta a comprar", not k.b.d["travado"] and len(k.b.abertas()) == 2)
    k.l.vivas = 0; await k.dias(1)
    ver("o travão: um mês sem nenhuma dobrar", "Há um mês" in k.b.d["travado"])
    k.b.largar(k.b.abertas()[-1]["id"]); await k.b.volta(); k.b.mudar({"destravar": True}); k.l.sinais[k.dia + 1] = [("BBB", True)]; await k.dias(1)
    ver("  tirado pelo dono, não volta na lista seguinte, e compra mesmo", not k.b.d["travado"] and k.b.d["plano"]["compras"][0]["estado"] == "feito", (k.b.d["travado"], k.b.d["plano"]))
    await k.dias(1); calou = k.b.d["travado"]; k.l.vivas = 3; await k.dias(1); k.l.vivas = 0; await k.dias(1)
    ver("  e só se volta a armar depois de ter havido outra vez pumps", not calou and "Há um mês" in k.b.d["travado"], (calou, k.b.d["travado"]))
    # A lista que não se consegue fazer
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.l.falha = 4; k.b.mudar({"ligado": True}); disse = []
    for i in range(40):
        k.r.t += 30
        try:
            await k.b.volta()
        except Erro:
            pass
        disse.append(k.b.resumo()["erro"])
    ver("insiste até conseguir a lista, e avisa à terceira", len(k.b.abertas()) == 1 and sum("Ainda não consegui" in x for x in k.avisos) == 1)
    ver("  e enquanto não a tem, a app sabe porquê", set(disse) == {"Ainda não tenho a lista de hoje: A Binance não respondeu.", ""} and not disse[-1] and disse.index("") > 10 and "" not in disse[:disse.index("")], disse)
    k, vezes = Casa({"AAAUSDT": 1.0}), []

    async def estranha(hora):
        vezes.append(hora); raise TypeError("'NoneType' object is not iterable")
    k.l.lista = estranha; k.b.mudar({"ligado": True})
    for _ in range(240):
        k.r.t += 15
        try:
            await k.b.volta()
        except TypeError:
            pass
    ver("uma resposta que mudou de feitio também espera entre tentativas, e avisa", len(vezes) < 15 and sum("a resposta não veio" in x for x in k.avisos) == 1, (len(vezes), k.avisos))
    # Cortar não pode esperar pela Binance
    k = Casa({"AAAUSDT": 1.0, "BBBUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)], k.dia + 1: [("BBB", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    k.p.por("AAAUSDT", .4); k.l.falha = 9; k.r.ate(1, 8.001); feitas_ = []
    for i in range(300):
        k.r.t += 15
        try:
            await k.b.volta()
        except Erro:
            pass
        if not k.b.abertas() and not feitas_:
            feitas_.append(k.r.t % 86400 / 3600)
    f = [a for a in k.b.d["apostas"] if a["estado"] == "fechada"]
    ver("sem a lista, corta na mesma as que caíram de mais, minutos depois das 8h", len(f) == 1 and f[0]["saidas"][0]["porque"] == "corte" and 8 < feitas_[0] < 8.2, (feitas_, [n["texto"] for n in k.b.d["notas"]]))
    ver("  e compra quando ela vier, sem cortar outra vez", [(x["moeda"], x["estado"]) for x in k.b.d["plano"]["vendas"] + k.b.d["plano"]["compras"]] == [("AAA", "feito"), ("BBB", "feito")] and [a["moeda"] for a in k.b.abertas()] == ["BBB"] and len(k.b.d["dias"]) == 2 and k.bate_certo(), k.b.d["plano"])
    # Uma moeda que a Aster retira
    k = Casa({"AAAUSDT": 1.0, "BBBUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True), ("BBB", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    k.p.estado["AAAUSDT"] = "BREAK"; k.r.t += 700; await k.b.volta()
    ver("um mercado parado por um bocado não se dá por acabado", len(k.b.abertas()) == 2)
    k.p.estado["AAAUSDT"] = "SETTLING"; k.r.t += 700; await k.b.volta()
    a = k.b.d["apostas"][0]
    ver("a Aster retirou a moeda", a["estado"] == "fechada" and a["saidas"][0]["porque"] == "retirada" and k.bate_certo(), a)
    z = Casa({"AAAUSDT": 1.0}); z.l.sinais = {z.dia: [("AAA", True)]}; z.b.mudar({"ligado": True}); await z.b.volta(); z.p.por("AAAUSDT", .4); z.l.falha, boa, binance = 99, z.c.conta, z.l.lista; z.r.ate(1, 8.001)

    async def sem_aster():
        raise Erro("A Aster não respondeu.")

    async def as_duas(hora):  # à terceira tentativa, enquanto se espera pela Binance, a Aster também deixa de responder
        z.c.conta = sem_aster if z.b.falhas == 2 else boa
        return await binance(hora)
    z.l.lista = as_duas
    for _ in range(300):
        z.r.t += 15
        try:
            await z.b.volta()
        except Erro:
            pass
        z.c.conta = boa
    ver("  e se nesse instante também a Aster não responder, corta na tentativa a seguir", not z.b.abertas() and z.bate_certo(), [n["texto"] for n in z.b.d["notas"]])
    m = Casa({"1000AAAUSDT": 1.0, **{f"X{i}USDT": 1.0 for i in range(60)}}); m.l.sinais = {m.dia: [("AAA", True)]}; m.b.mudar({"ligado": True}); await m.b.volta(); a = m.b.abertas()[0]
    del m.p.px["1000AAAUSDT"]; m.r.t += 700; await m.b.volta()
    ver("  e tirou-a da lista, sendo uma das que se vendem aos mil: as contas continuam por uma moeda", a["estado"] == "fechada" and len(a["saidas"]) == 1 and abs(a["ganho"]) < .05 and m.bate_certo(), a)
    # Vender à mão, e tamanhos
    k.b.largar(k.b.abertas()[0]["id"]); k.r.t += 60; await k.b.volta()
    ver("vender já", not k.b.abertas() and k.b.d["apostas"][1]["saidas"][0]["porque"] == "à mão" and k.bate_certo())
    for mau in ({"fresca": .5}, {"gasta": True}, {"fresca": "2"}):
        try:
            k.b.mudar(mau); ver(f"tamanho recusado {mau}", False)
        except Erro:
            pass
    await k.b.recomecar(300); k.l.sinais[k.dia] = [("AAA", False), ("BBB", True)]; k.p.estado["AAAUSDT"] = "TRADING"; k.p._regras_t = None; k.p._regras = {}
    await k.b.volta()
    ver("recomeçar com 300 $: a aposta de 3 $ não chega ao mínimo, a de 6 $ vende-se toda no primeiro alvo se não se puder partir", k.b.d["plano"]["compras"][0]["estado"] == "fora" and len(k.b.abertas()) == 1 and abs(k.b.abertas()[0]["valor"] - 6) < 1.1 and k.bate_certo(), k.b.d["plano"])
    # Sem dinheiro livre
    k = Casa({f"M{i:02d}USDT": 1.0 for i in range(60)}); k.l.sinais = {k.dia: [(f"M{i:02d}", True) for i in range(60)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    ver("nunca passa do dinheiro que há", 950 < sum(a["valor"] for a in k.b.abertas()) <= 1000 and all(x["estado"] in ("feito", "fora") for x in k.b.d["plano"]["compras"]) and (await k.c.conta())["saldo"]["livre"] >= 0, len(k.b.abertas()))
    # Livro quase vazio
    k = Casa({"AAAUSDT": 1.0}, livro=.2); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True})
    for _ in range(20):
        await k.b.volta(); k.r.t += 61
    ver("num livro vazio compra o que houver, ou desiste e diz", (k.b.abertas() and k.b.abertas()[0]["valor"] < 20 and k.bate_certo()) or k.b.d["plano"]["compras"][0]["estado"] == "falhou", k.b.d["plano"])
    # A posição que desaparece sem ninguém a vender
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    k.c.c.d["posicoes"].clear(); k.c.c.d["ordens"].clear(); await k.b.volta(); k.r.t += 300; await k.b.volta()
    ver("uma leitura sem a posição não chega para a dar por fechada", len(k.b.abertas()) == 1)
    k.r.t += 400; await k.b.volta()
    ver("mas dez minutos sim", not k.b.abertas() and k.b.d["apostas"][0]["saidas"][0]["porque"] == "sumiu")
    # A Aster muda o passo das quantidades com a posição aberta: ao cortar, não pode ficar um resto
    k = Casa({"AAAUSDT": .5}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    p = k.c.c.d["posicoes"]["AAAUSDT"]; p["qtd"] = "39.4"; k.b.abertas()[0]["qtd"] = 39.4; k.p.por("AAAUSDT", .1); await k.dias(1)
    ver("cortar não deixa restos", not k.b.abertas() and not k.c.c.d["posicoes"] and k.b.d["apostas"][0]["saidas"][0]["qtd"] == 39.4, k.c.c.d["posicoes"], k.b.d["apostas"])
    # Uma ordem que desaparece da corretora
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    k.c.c.d["ordens"].pop(); await k.b.volta(); k.r.t += 40; await k.b.volta(); k.r.t += 40; await k.b.volta()
    ver("uma venda que desapareceu volta a pôr-se", len(k.c.c.d["ordens"]) == 2 and sum(float(o["qtd"]) for o in k.c.c.d["ordens"]) == k.b.abertas()[0]["qtd"], k.c.c.d["ordens"])
    # O preço passou o alvo antes de a ordem lá estar
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True})
    boa = k.c.limite_fecho

    async def sem_resposta(*a):
        raise Erro("A Aster respondeu: em manutenção.")
    k.c.limite_fecho = sem_resposta; await k.b.volta(); k.p.por("AAAUSDT", 3.5); k.c.limite_fecho = boa; k.r.t += 70; await k.b.volta(); await k.b.volta()
    a = k.b.d["apostas"][0]
    ver("vende logo a metade cujo alvo já passou", a["alvos"][0]["feito"] and a["saidas"][0]["porque"] == "+200 %" and a["saidas"][0]["preco"] > 3.4 and a["alvos"][1]["ordem"] and k.bate_certo(), a)
    await alvos_que_passaram(sem_resposta)
    # A compra entra, a resposta perde-se, e a máquina vai abaixo até ao fim do dia: o que se cobrou entretanto é dessa aposta
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.p.taxa["AAAUSDT"] = .001; k.b.mudar({"ligado": True}); compra = k.c.mercado_agora

    async def entra_e_morre(o):
        await compra(o); raise Morreu
    k.c.mercado_agora = entra_e_morre
    try:
        await k.b.volta()
    except Morreu:
        pass
    k.r.ate(0, 20); k.levantar(); await k.b.volta(); a = k.b.abertas()
    ver("uma compra que só se descobre horas depois traz o funding que já pagou, e fica logo com as vendas postas", len(a) == 1 and a[0]["funding"] < 0 and all(t["ordem"] for t in a[0]["alvos"]) and k.bate_certo(), (a, k.c.c.d["movimentos"]))
    # Semanas em baixo com muitas posições: são milhares de cobranças de funding de uma vez, e a venda de uma delas vem lá no meio
    m = [f"M{i:02d}" for i in range(30)]; k = Casa({f"{x}USDT": 1.0 for x in m}); k.l.sinais = {k.dia: [(x, True) for x in m]}; k.p.taxa = {f"{x}USDT": .0001 for x in m}; k.b.mudar({"ligado": True}); await k.b.volta()
    k.r.t += 7200; k.p.por("M00USDT", 7.0); k.r.t += 600; k.p.por("M00USDT", 1.0); k.r.t += 25 * 86400; k.levantar()
    for _ in range(15):
        await k.b.volta(); k.r.t += 61
    a = k.b.d["apostas"][0]; ver("depois de semanas em baixo, sabe na mesma o que se vendeu", a["moeda"] == "M00" and [s["porque"] for s in a["saidas"]] == ["+200 %", "+500 %"] and a["ganho"] > 60 and k.bate_certo(), a)
    ver("  e os movimentos já lidos não se acumulam no ficheiro", len(k.c.c.d["movimentos"]) <= k.c.GUARDA + 60, len(k.c.c.d["movimentos"]))
    # A máquina vai abaixo a meio das compras, e volta dias depois sem conseguir logo a lista
    k = Casa({"AAAUSDT": 1.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); boa = k.c.mercado_agora; k.c.mercado_agora = sem_resposta; await k.b.volta(); k.r.ate(3, 10); k.levantar(); k.l.falha = 1
    for _ in range(3):
        try:
            await k.b.volta()
        except Erro:
            pass
        k.r.t += 15
    ver("o que ficou por comprar há dias já não se compra", not k.b.d["apostas"], k.b.d["plano"])


async def alvos_que_passaram(sem_resposta):
    """O preço passa um alvo sem a ordem dele estar posta, e a venda a mercado corre mal. No fim, as vendas que faltam têm de estar postas, e cada alvo só vende a parte dele"""
    async def com(antes, estrago, depois=lambda k: None, preco=3.5):
        k = Casa({"AAAUSDT": .01}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); boa = k.c.limite_fecho
        if antes:
            k.c.limite_fecho = sem_resposta
        await k.b.volta(); k.c.limite_fecho = boa; k.r.t += 61; k.p.por("AAAUSDT", .01 * preco); estrago(k); k.r.t += 61
        for i in range(9):
            try:
                await k.b.volta()
            except Morreu:
                k.levantar()
            if i == 1:
                depois(k)
            k.r.t += 61
        a = k.b.d["apostas"][0]; vendido = {n: round(sum(s["qtd"] for s in a["saidas"] if s["porque"] == n)) for n in ("+200 %", "+500 %")}
        return k, a, vendido, sum(float(o["qtd"]) for o in k.c.c.d["ordens"])
    guardada = {}

    def nao_vende(k):
        guardada["f"], k.c.reduzir = k.c.reduzir, sem_resposta

    def volta_a_vender(k):
        k.c.reduzir = guardada["f"]

    async def morre(*_):
        raise Morreu

    async def vende_e_perde(*x):
        await guardada["f"](*x); volta_a_vender(guardada["k"]); raise SemResposta("A Aster não respondeu.")

    async def vende_e_morre(*x):
        await guardada["f"](*x); raise Morreu
    for nome, *caso in (("a venda é recusada", nao_vende, volta_a_vender), ("a máquina vai abaixo antes de ela seguir", lambda k: setattr(k.c, "fechar", morre)),
                        ("ela entra, mas a resposta perde-se", lambda k: (nao_vende(k), guardada.update(k=k), setattr(k.c, "reduzir", vende_e_perde))), ("ela entra, e a máquina vai abaixo logo a seguir", lambda k: (nao_vende(k), setattr(k.c, "reduzir", vende_e_morre))),
                        ("só há quem compre uma parte", lambda k: setattr(k.p, "livro_vale", .5), lambda k: setattr(k.p, "livro_vale", 1e6))):
        k, a, vendido, postas = await com(True, *caso)
        ver(f"o preço já passou o alvo, e {nome}: vende-se essa metade, e só ela", vendido == {"+200 %": 999, "+500 %": 0} and postas == 999 and [t["feito"] for t in a["alvos"]] == [True, False] and k.bate_certo(), (vendido, postas, a["alvos"]))
    k, a, vendido, postas = await com(False, lambda k: k.c.c.d["ordens"].pop(0), preco=7)
    ver("a ordem do primeiro alvo desaparece, e o preço passa os dois: não fica nada por vender", a["estado"] == "fechada" and sum(vendido.values()) == 1998 and k.bate_certo(), (vendido, a["alvos"]))


async def juntos():
    """Os pumps, os desbloqueios e as retiradas na mesma conta e ao mesmo tempo"""
    k = Casa({"AAAUSDT": 1.0, "BBBUSDT": 1.0, "CCCUSDT": 1.0}); w = Retira(); w.agora = k.r; w.tem_["aster"] = {"XPL", "HEI", "BBB"}; w.preco = {"BTC": 80000.0, "XPL": 1.0, "HEI": 1.0, "BBB": 1.0}
    k.l.sinais = {k.dia: [("AAA", True)], k.dia + 1: [("BBB", True), ("XPL", True), ("CCC", True)]}; k.p.px["XPLUSDT"], k.p.estado["XPLUSDT"] = [(0, 1.0)], "TRADING"
    r, d = Retiradas(k.pasta, w, w, k.b, agora=k.r), Desbloqueios(k.pasta, w, k.b, [(k.dia + 7, "XPL", 0.5), (k.dia + 7, "AAA", 0.5)], agora=k.r); k.b.juntar(r, d)

    async def volta():
        for x in (k.b, r, d):
            await x.volta()
    await volta(); ver("com o bot desligado, nenhum dos três faz nada", not k.b.abertas() and not r.d["vistos"] and not d.d["vendas"])
    k.b.mudar({"ligado": True}); await volta(); s = k.b.resumo()["conta"]; x = d.abertas()[0]
    ver("ligado, compra o pump e vende o do desbloqueio, na mesma conta", [a["moeda"] for a in k.b.abertas()] == ["AAA"] and [y["moeda"] for y in d.abertas()] == ["XPL"] and math.isclose(s["preso"], k.b.abertas()[0]["valor"] + x["valor"] + x["btc"]["qtd"] * x["btc"]["preco"]) and math.isclose(s["livre"], k.c.c.d["dinheiro"] - s["preso"]), s)
    ver("a que o bot tem comprada não se vende a descoberto", [(x["moeda"], x["fora"]) for x in d.d["anuncios"]] == [("XPL", ""), ("AAA", "o bot tem-na comprada")], d.d["anuncios"])
    ver("o total é o dinheiro, mais o que está aberto nos dois", math.isclose(s["total"], k.c.c.d["dinheiro"] + s["aberto"]) and math.isclose(s["aberto"], x["ganho"] + k.b.abertas()[0]["qtd"] * (1 - 1.001)), s)
    k.r.ate(1, 5); w.t = k.r.t; await volta(); w.anuncia("Binance Will Delist BBB, HEI on 2026-12-30", ha=60); k.r.t += 40; await volta(); k.r.t += 600; await volta(); ver("e vende as que a Binance retira", [y["moeda"] for y in r.abertas()] == ["BBB", "HEI"], r.d)
    w.preco["XPL"] = 0.5; k.r.ate(0, 8.02); await volta(); p = k.b.d["plano"]["compras"]
    ver("um pump numa moeda que está vendida a descoberto não se compra; os outros sim", [(y["moeda"], y["estado"], y["erro"]) for y in p] == [("BBB", "fora", "Está vendida a descoberto."), ("XPL", "fora", "Está vendida a descoberto."), ("CCC", "feito", "")], p)
    k.r.ate(0, 12.02); await volta(); s = k.b.saldo(); total = s["total"]; ver("o que eles ganham conta para o tamanho das apostas", total > 1020 and not r.abertas() and s["livre"] < total, s)
    k.l.sinais[k.dia + 1] = [("BBB", True)]; await k.dias(1); a = k.b.abertas()[-1]; ver("e a moeda fica outra vez livre para o bot, quando se compra de volta", a["moeda"] == "BBB" and abs(a["valor"] / (total * .02) - 1) < .06, a)
    ver("o diário tem o que fizeram os três", all(any(y in n["texto"] for n in k.b.d["notas"]) for y in ("Comprei 20", "Vendi a descoberto a XPL", "A Binance vai retirar a BBB e a HEI", "Comprei de volta a HEI")), [n["texto"] for n in k.b.d["notas"]])
    k.b.largar(x["id"]); await volta(); logo = x["estado"]; k.r.t += 40; w.t = k.r.t; await volta(); ver("fechar já serve para qualquer uma; à hora certa, espera meio minuto pelo funding", logo == "aberta" and x["porque"] == "à mão" and k.b.abertas())
    k.c.c.d["dinheiro"] -= 400; await k.dias(1); ver("o travão da conta pára os três", k.b.d["travado"].startswith("A conta caiu") and not k.b.anda and "Não abro mais nada" in k.b.d["notas"][-2]["texto"], k.b.d["notas"][-2:])
    k.b.mudar({"destravar": True}); k.l.vivas = 0; await k.dias(1); ver("o de não haver pumps só pára as compras deles", "Há um mês" in k.b.d["travado"] and k.b.anda and any("Não compro mais nenhuma destas" in n["texto"] for n in k.b.d["notas"][-3:]), k.b.d["notas"][-3:])
    await k.b.recomecar(700); s = k.b.saldo(); ver("recomeçar limpa os três", s == {"total": 700, "livre": 700, "preso": 0, "aberto": 0} and not r.d["vendas"] and not d.d["vendas"], s)
    # A comprar com o dinheiro que os outros já têm preso
    k = Casa({"AAAUSDT": 1.0}); r = Retiradas(k.pasta, None, None, k.b, agora=k.r); k.b.juntar(r); r.d["vendas"].append({"id": "x", "moeda": "ZZZ", "estado": "aberta", "valor": 985.0, "ganho": 0.0}); k.l.sinais = {k.dia: [("AAA", True)]}; k.b.mudar({"ligado": True}); await k.b.volta()
    ver("só compra com o que está livre", len(k.b.abertas()) == 1 and 13.5 < k.b.abertas()[0]["valor"] < 15 and k.b.saldo()["livre"] >= 0, k.b.d["plano"])


async def juntos_ao_acaso(semente):
    """Três meses com os três na mesma conta, com as mesmas moedas, respostas que faltam e a máquina a ir abaixo ao gravar qualquer um dos ficheiros"""
    g = random.Random(semente); moedas = [f"C{i}" for i in range(10)]; k = Casa({f"{m}USDT": g.uniform(.01, 9) for m in moedas}); w = Retira(); w.sorte, w.falta = random.Random(semente + 1), g.choice([0, .05, .2])
    w.preco = {"BTC": 80000.0}; w.tem_["aster"] = {m for m in moedas if g.random() < .8}; w.tem_["kraken"] = {m for m in moedas if g.random() < .5}; mal, morre, calmo, quedas, tudo = g.choice([0, .05]), g.choice([0, .01, .04]), [False], 0, {}
    datas = sorted({(k.dia + g.randint(4, 85), g.choice(moedas), .3) for _ in range(25)}); gravar = Caderno.gravar; nome = f"os três ao acaso {semente}"

    def falha(rota):
        if not calmo[0] and g.random() < mal:
            raise Erro("A Aster respondeu com o erro 503.")

    def gravar_ou_morrer(self):
        x = g.random()
        if calmo[0] or x > morre:
            return gravar(self)
        if x < morre / 2:
            gravar(self)
        raise Morreu

    def levantar():
        while True:
            try:
                k.levantar(); tudo.update(r=Retiradas(k.pasta, w, w, k.b, agora=k.r), d=Desbloqueios(k.pasta, w, k.b, datas, agora=k.r)); k.b.juntar(tudo["r"], tudo["d"])
                return
            except Morreu:
                pass
    k.p.falha = falha; levantar(); k.b.d["ligado"], k.b.d["desde"] = True, 1; k.b.k.gravar(); Caderno.gravar = gravar_ou_morrer
    try:
        for _ in range(85):
            if g.random() < .35:
                k.l.sinais[k.dia + 1] = [(m, g.random() < .6) for m in g.sample(moedas, g.choice([1, 2, 3]))]
            k.r.ate(1, 0.2)
            for h in sorted([8.02, 8.05, *(g.uniform(.3, 23.9) for _ in range(9))]):
                k.r.ate(0, h); w.t = k.r.t
                if h != 8.02:
                    m = g.choice(moedas); k.p.por(m + "USDT", k.p.preco(m + "USDT", k.r.t * 1000) * math.exp(g.gauss(0, .15) + (g.random() < .06) * g.choice([1.3, 2.1, -.8])))
                    w.preco["BTC"] *= math.exp(g.gauss(0, .01))
                    if g.random() < .06:
                        w.anuncia(f"Binance Will Delist {', '.join(g.sample(moedas, g.randint(1, 3)))} on 2026-12-30", ha=g.choice([60, 700]))
                for m in moedas:
                    w.preco[m] = k.p.preco(m + "USDT", k.r.t * 1000)
                for passo in range(3):
                    for x in ("b", "r", "d"):
                        antes = len(k.b.abertas()) + len(tudo["r"].abertas()) + len(tudo["d"].abertas())
                        try:
                            await (k.b if x == "b" else tudo[x]).volta()
                        except Morreu:
                            quedas += 1; levantar()
                        except (Erro, asyncio.TimeoutError):
                            pass
                        abertas = [a["moeda"] for a in (*k.b.abertas(), *tudo["r"].abertas(), *tudo["d"].abertas())]; s = k.b.saldo(); tem = s["total"] - s["aberto"]
                        ver(f"{nome}: nenhuma moeda tem duas posições", len(abertas) == len(set(abertas)), abertas)
                        ver(f"{nome}: quando se abre alguma, o dinheiro chegava", len(abertas) <= antes or s["preso"] <= tem + 1e-6, s)
                    k.r.t += 40 if passo else 600; w.t = k.r.t
        calmo[0], w.falta = True, 0.0; levantar(); k.r.ate(12, 8.02)
        for _ in range(40):
            k.r.t += 61; w.t = k.r.t
            for x in (k.b, tudo["r"], tudo["d"]):
                await x.volta()
        s, fechados = k.b.saldo(), sum(x["ganho"] for x in (*k.b.d["apostas"], *tudo["r"].d["vendas"], *tudo["d"].d["vendas"]) if x["estado"] == "fechada")
        meio = sum(sum(y["qtd"] * (y["preco"] - a["preco"]) - y["comissao"] for y in a["saidas"]) + a["funding"] - a["comissao"] for a in k.b.abertas())
        ver(f"{nome}: o dinheiro da conta é o do princípio, mais o que se ganhou em cada posição", k.bate_certo() and math.isclose(s["total"] - s["aberto"], 1000 + fechados + meio, abs_tol=1e-6) and not tudo["r"].abertas(), s, fechados, meio)
        ids = [x["id"] for x in (*tudo["r"].d["vendas"], *tudo["d"].d["vendas"])]; ver(f"{nome}: cada venda uma vez só", len(ids) == len(set(ids)), ids)
        return len(k.b.d["apostas"]), len(ids), quedas
    finally:
        Caderno.gravar = gravar


async def ao_acaso(semente, falar=False):
    """Meses inventados, com tudo a falhar. No fim, sem falhas: as contas batem, cada sinal foi comprado uma vez, e cada aposta aberta tem as vendas postas."""
    g = random.Random(semente)
    moedas = [f"C{i}" for i in range(8)]
    k = Casa({f"{m}USDT": g.uniform(.002, 9) for m in moedas})
    corretora, mal, morre = AsterAFingir, g.choice([0, .02, .1]), g.choice([0, .01, .05])
    calmo = [False]

    def falha(rota):
        if not calmo[0] and g.random() < mal:
            raise g.choice([asyncio.TimeoutError(), Erro("A Aster respondeu com o erro 503.")])
    k.p.falha, k.p.atraso = falha, g.choice([0, 5, 90])
    k.p.taxa = {f"{m}USDT": g.gauss(0, .001) for m in moedas}
    gravar = Caderno.gravar

    def gravar_ou_morrer(self):
        x = g.random()
        if calmo[0] or x > morre:
            return gravar(self)
        if x < morre / 2:
            gravar(self)
        raise Morreu
    perdidas = {}

    def perder(nome):
        """A resposta perde-se, umas vezes antes de a ordem chegar lá e outras depois"""
        certo = getattr(corretora, nome)

        async def f(self, *a):
            x = g.random()
            if not calmo[0] and x < mal / 2:
                raise SemResposta("A Aster não respondeu.")
            r = await certo(self, *a)
            if not calmo[0] and x < mal:
                raise SemResposta("A Aster não respondeu.")
            return r
        perdidas[nome] = certo
        setattr(corretora, nome, f)
    for nome in ("mercado_agora", "reduzir", "limite_fecho"):
        perder(nome)
    Caderno.gravar = gravar_ou_morrer
    quedas = 0

    async def volta():
        nonlocal quedas
        try:
            await k.b.volta()
        except Morreu:
            quedas += 1
            while True:
                try:
                    k.levantar()
                    break
                except Morreu:
                    pass
        except (Erro, asyncio.TimeoutError):
            pass
    try:
        while True:
            try:
                k.b.mudar({"ligado": True}); break
            except Morreu:
                k.levantar()
        for _ in range(g.randint(20, 75)):
            k.l.sinais[k.dia] = [(m, g.random() < .6) for m in g.sample(moedas, g.choice([0, 0, 1, 1, 2, 3]))]
            for h in sorted(g.uniform(8.01, 32) for _ in range(g.randint(0, 14))):
                k.r.t = (k.dia * 24 + h) * 3600 if h < 24 else k.r.t
                m = g.choice(moedas) + "USDT"
                if g.random() < .5:
                    k.p.por(m, k.p.preco(m, k.r.t * 1000) * math.exp(g.gauss(0, .15) + (g.random() < .06) * g.choice([1.3, 2.1, -.8])))
                k.r.t += g.choice([1, 20, 65, 300])
                await volta()
            k.r.ate(1, 8.01) if k.r.t % 86400 / 3600 >= 8 else k.r.ate(0, 8.01)
            if g.random() < .15:
                k.r.ate(g.randint(1, 5), g.uniform(8.1, 23))  # dias em baixo
        calmo[0] = True
        for _ in range(12):
            k.r.t += 61
            await volta()
        comprados = [a["id"] for a in k.b.d["apostas"]]
        ordens_de_compra = [m["pedido"] for m in k.c.c.d["movimentos"] if m["tipo"] == "compra"]
        ver(f"sessão {semente}: nenhum sinal comprado duas vezes", len(comprados) == len(set(comprados)) and sorted(comprados) == sorted(ordens_de_compra) and max([sum(a["moeda"] == m for a in k.b.abertas()) for m in moedas]) <= 1, comprados)
        ver(f"sessão {semente}: as contas batem certo", k.bate_certo(), k.c.c.d, k.b.d["apostas"])
        ordens = {}
        for o in k.c.c.d["ordens"]:
            ordens.setdefault(o["moeda"], []).append(float(o["qtd"]))
        falta = {a["moeda"]: (a["qtd"] - sum(s["qtd"] for s in a["saidas"]), sorted(ordens.get(a["moeda"], []))) for a in k.b.abertas()}
        ver(f"sessão {semente}: cada aposta aberta tem as vendas postas, para o tamanho todo", all(math.isclose(q, sum(o)) for q, o in falta.values()) and set(ordens) <= set(falta), falta, ordens)
        ver(f"sessão {semente}: nada ficou a meio", k.b.d["plano"] is None or k.b.d["plano"]["estado"] in ("feito", "nada"), k.b.d["plano"])
        if falar:
            print("\n".join(n["texto"] for n in k.b.d["notas"]), f"\n{len(comprados)} apostas, {quedas} quedas, mal={mal} morre={morre}")
        return len(comprados), quedas
    finally:
        Caderno.gravar = gravar
        for nome, certo in perdidas.items():
            setattr(corretora, nome, certo)


# ------------------------------------------------------------------------------------------------ As rotas do servidor, e os avisos no telemóvel
class ServicoDeAvisos:
    """No lugar da Google: guarda o que lhe mandam"""
    def __init__(self):
        self.veio, self.estado = [], 201

    def post(self, url, data, headers):
        self.veio.append((url, data, headers))
        servico = self

        class Resposta:
            status = servico.estado

            async def text(self):
                return ""

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_):
                pass
        return Resposta()


def abrir(corpo, minha, segredo):
    """O que o browser faz a um aviso cifrado (RFC 8291)"""
    juntar = lambda chave, dados: hmac.new(chave, dados, hashlib.sha256).digest()
    sal, dela = corpo[:16], corpo[21:86]
    comum = int((N.ponto(dela).pointQ * minha.d).x).to_bytes(32, "big")
    prk = juntar(sal, juntar(juntar(segredo, comum), b"WebPush: info\x00" + N.publica(minha) + dela + b"\x01"))
    texto = AES.new(juntar(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16], AES.MODE_GCM, nonce=juntar(prk, b"Content-Encoding: nonce\x00\x01")[:12]).decrypt_and_verify(corpo[86:-16], corpo[-16:])
    return texto[:-1]


async def rotas():
    Desbloqueios.REFAZ = 10 ** 6  # as provas não vão à rede buscar os calendários: isso vê-se em teste_desbloqueios.py
    # O exemplo do apêndice A do RFC 8291, byte a byte
    minha = ECC.construct(curve="P-256", d=int.from_bytes(N.de_b64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"))
    r = N.cifrar(b"When I grow up, I want to be a watermelon", N.de_b64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"), N.de_b64("BTBZMqHH6r4Tts7J_aSIgg"), minha, N.de_b64("DGv6ra1nlYgDCS1FRnbzlw"))
    ver("os avisos vão cifrados como manda o RFC 8291", N.b64(r) == "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")

    pasta = tempfile.mkdtemp(); d = S.Dados(pasta); d.d["senha"] = S.resumo("senha-certa"); d.gravar(); s = S.Servidor(d)
    async with TestClient(TestServer(s.app())) as cli:
        async def p(metodo, rota, corpo=None, senha="senha-certa"):
            r = await cli.request(metodo, "/api/bot" + rota, json=corpo, headers={"Authorization": f"Bearer {senha}"})
            return r.status, await r.json()
        s.bot.c = AsterAFingir(Praca(time.time, {"AAAUSDT": 1.0}), pasta); s.bot.e = Listas(); s.bot.e.sinais[int(s.bot.horas() // 24)] = [("AAA", True)]
        ver("sem a senha não se chega ao bot", (await p("GET", "", senha="outra"))[0] == 401)
        e, j = await p("GET", "")
        ver("começa desligado, com mil dólares a fingir", e == 200 and not j["ligado"] and j["capital"] == 1000 and j["a_fingir"] and not j["pede"] and len(N.de_b64(j["chave"])) == 65, j)
        ver("a chave dos avisos não sai do servidor", "PRIVATE" not in json.dumps(j) and "vapid" not in j)
        ver("tamanho sem sentido", (await p("PUT", "", {"fresca": 5}))[0] == 400)
        await p("PUT", "", {"ligado": True})
        for _ in range(100):
            await asyncio.sleep(0.05)
            j = (await p("GET", ""))[1]
            if j["abertas"]:
                break
        ver("ligar pela app faz a lista e compra", len(j["abertas"]) == 1 and j["plano"]["compras"][0]["estado"] == "feito" and all(t["posta"] for t in j["abertas"][0]["alvos"]), j["plano"])
        ver("confirmar o que não está à espera", (await p("POST", "/confirmar", {"hora": j["plano"]["hora"]}))[0] == 400)
        # Os avisos
        dele, segredo, longe = ECC.generate(curve="P-256"), os.urandom(16), ServicoDeAvisos(); s.empurra.http = longe
        inscrito = lambda url, chave=None: {"endpoint": url, "keys": {"p256dh": chave or N.b64(N.publica(dele)), "auth": N.b64(segredo)}}
        for mau in ("http://fcm.googleapis.com/x", "https://exemplo.com/x", "https://fcm.googleapis.com.exemplo.com/x", "https://127.0.0.1/x"):
            ver(f"não escreve para {mau}", (await p("PUT", "/avisos", inscrito(mau)))[0] == 400 and not longe.veio)
        ver("uma chave estragada não passa", (await p("PUT", "/avisos", inscrito("https://fcm.googleapis.com/fcm/send/abc", "AAAA")))[0] == 400)
        e, j = await p("PUT", "/avisos", inscrito("https://fcm.googleapis.com/fcm/send/abc"))
        ver("inscrever um dispositivo, com um aviso de teste", e == 200 and j["inscritos"] == ["https://fcm.googleapis.com/fcm/send/abc"] and len(longe.veio) == 1, j)
        url, corpo, cab = longe.veio[0]
        ver("só o dispositivo o consegue ler", json.loads(abrir(corpo, dele, segredo))["texto"].startswith("Os avisos do bot") and b"avisos" not in corpo)
        partes = cab["Authorization"].removeprefix("vapid t=").split(", k=")
        cabeca, dados, assinatura = partes[0].split(".")
        DSS.new(N.ponto(N.de_b64(partes[1])).public_key(), "fips-186-3").verify(SHA256.new(f"{cabeca}.{dados}".encode()), N.de_b64(assinatura))
        ver("e vai assinado para aquele serviço", json.loads(N.de_b64(dados))["aud"] == "https://fcm.googleapis.com" and partes[1] == j["chave"])
        longe.estado = 410; await s.empurra.mandar("outro")
        ver("um dispositivo que já não quer avisos sai da lista", not s.bot.d["inscritos"])
        # As moedas que a Binance retira e as dos desbloqueios: ligadas com o bot, na mesma conta
        ver("as retiradas e os desbloqueios vêm ligados, com as datas lidas", all(j[x]["ligado"] and not j[x]["abertas"] for x in ("retiradas", "desbloqueios")) and len(s.outros["desbloqueios"].datas) > 10 and j["versao"] == S.VERSAO and "pares" not in j, (j["retiradas"], j["desbloqueios"]))
        s.bot.c.juntos = s.bot.juntos; ret, des = s.outros["retiradas"], s.outros["desbloqueios"]; ret.cedo = lambda: False  # esta prova anda com o relógio verdadeiro

        async def ate(qual):
            for _ in range(100):
                await asyncio.sleep(0.05)
                j = (await p("GET", ""))[1]
                if j[qual]["abertas"]:
                    break
            return j
        w = Retira(); w.t = time.time(); w.tem_["aster"] = {"HEI"}; w.anuncia("Binance Will Delist HEI on 2027-01-15", ha=660); ret.a = ret.s = w; ret.PASSO = 0.1; ret.PERGUNTA = 0; ret.acorda.set(); j = await ate("retiradas")
        ver("vende a que a Binance vai retirar", [(x["moeda"], x["onde"]) for x in j["retiradas"]["abertas"]] == [("HEI", "aster")] and not j["retiradas"]["erro"], j["retiradas"])
        w = Retira(); w.t = time.time(); w.tem_["aster"] = {"XPL"}; w.preco["BTC"] = 80000.0; des.s, des.datas, des.PASSO = w, [(int(w.t // 86400) + 7, "XPL", 0.63)], 0.1; des.acorda.set(); j = await ate("desbloqueios")
        ver("e a do desbloqueio, contra a Bitcoin", [(x["moeda"], x["onde"], round(x["btc"]["qtd"] * 80000)) for x in j["desbloqueios"]["abertas"]] == [("XPL", "aster", 50)] and not j["desbloqueios"]["erro"], j["desbloqueios"])
        ver("está tudo na mesma conta", 165 < j["conta"]["preso"] < 171 and 829 < j["conta"]["livre"] < 835 and 999 < j["conta"]["total"] < 1000, j["conta"])
        e, j = await p("POST", "/vender", {"id": j["retiradas"]["abertas"][0]["id"]}); await asyncio.sleep(0.4); j = (await p("GET", ""))[1]; ver("fechar já uma delas, pela app", e == 200 and not j["retiradas"]["abertas"] and j["retiradas"]["fechadas"][0]["porque"] == "à mão", j["retiradas"])
        ver("uma que não existe", (await p("POST", "/vender", {"id": "nada"}))[0] == 400)
        e, j = await p("PUT", "/retiradas", {"ligado": False}); ver("desligar só as retiradas", e == 200 and not j["retiradas"]["ligado"] and j["desbloqueios"]["ligado"] and j["ligado"])
        e, j = await p("POST", "/recomecar", {"capital": 500})
        ver("recomeçar", e == 200 and j["capital"] == 500 and not j["abertas"] and (await p("POST", "/recomecar", {"capital": 5}))[0] == 400, j)
        ver("limpa os três, e cada um fica como estava", not j["retiradas"]["fechadas"] and not j["desbloqueios"]["abertas"] and not j["retiradas"]["ligado"] and j["desbloqueios"]["ligado"], (j["retiradas"], j["desbloqueios"]))
        r = await cli.put("/api/bot/pares", json={"ligado": True}, headers={"Authorization": "Bearer senha-certa"}); ver("os pares de funding já não se podem ligar", r.status in (404, 405) and "pares" not in (await p("GET", ""))[1], r.status)
        r = await cli.get("/api/estado", headers={"Authorization": "Bearer senha-certa"}); ver("sem o Tailscale, não há endereço para os outros dispositivos", (await r.json())["endereco"] == ""); (Path(pasta) / "endereco").write_text("https://vps.exemplo.ts.net\n")
        r = await cli.get("/api/estado", headers={"Authorization": "Bearer senha-certa"}); ver("com ele, diz qual é", (await r.json())["endereco"] == "https://vps.exemplo.ts.net")
    # Um ficheiro estragado, das retiradas, dos desbloqueios ou do bot, não deixa o servidor em baixo. E o dos pares de funding, de um servidor antigo, já não interessa
    for f in ("retiradas.json", "retiradas.bak", "desbloqueios.json", "desbloqueios.bak", "pares.json"):
        (Path(pasta) / f).write_text("{isto não é json")
    async with TestClient(TestServer(S.Servidor(S.Dados(pasta)).app())) as cli:
        cab = {"Authorization": "Bearer senha-certa"}; x = await cli.get("/api/bot", headers=cab); j = await x.json()
        for k in ("retiradas", "desbloqueios"):
            y = await cli.put(f"/api/bot/{k}", json={"ligado": True}, headers=cab); ver(f"com o ficheiro {k}.json estragado, o bot continua e diz-se porquê", x.status == 200 and j["capital"] == 500 and f"{k}.json" in j[k]["avaria"] and y.status == 400, j.get(k))
    for f in ("bot.json", "bot.bak"):
        (Path(pasta) / f).write_text("{isto não é json")
    s = S.Servidor(S.Dados(pasta))
    async with TestClient(TestServer(s.app())) as cli:
        r = await cli.get("/api/estado", headers={"Authorization": "Bearer senha-certa"}); x = await cli.get("/api/bot", headers={"Authorization": "Bearer senha-certa"})
        ver("com o ficheiro do bot estragado, o resto do servidor continua", r.status == 200 and x.status == 400 and "bot.json" in (await x.json())["detail"], await x.text())


async def principal():
    if os.environ.get("SO"):
        AsterAFingir.GUARDA = 10 ** 9; await ao_acaso(int(os.environ["SO"]), True)
        return
    contas_da_lista()
    await lista_inteira()
    await leituras()
    await percurso()
    await niveis()
    await cuidados()
    await juntos()
    await rotas()
    de, n = (int(x) for x in (sys.argv[1:3] + ["1", "60"][len(sys.argv) - 1:]))
    AsterAFingir.GUARDA = 10 ** 9  # as sessões ao acaso conferem no fim as compras todas
    somas = [await ao_acaso(i) for i in range(de, de + n)]
    print(f"{sum(x for x, _ in somas)} apostas ao acaso, com {sum(x for _, x in somas)} quedas da máquina")
    somas = [await juntos_ao_acaso(i) for i in range(de, de + max(1, n // 3))]
    print(f"os três juntos: {sum(x[0] for x in somas)} apostas e {sum(x[1] for x in somas)} vendas ao acaso, com {sum(x[2] for x in somas)} quedas da máquina")


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    C.asyncio = Rapido()
    asyncio.run(principal())
    print(f"{feitas - len(maus)} de {feitas} certas" + (f", {len(maus)} falharam" if maus else ""))
    sys.exit(1 if maus else 0)
