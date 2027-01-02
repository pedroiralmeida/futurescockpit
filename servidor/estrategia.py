"""A lista das 8h (08:00 UTC): que moedas são da família dos pumps e quais explodiram desde a véspera.

A família são quatro perguntas, respondidas com o que se sabia no fim do dia anterior (meia-noite UTC):
  1. não tem mercado à vista na Binance                   2. está no Binance Alpha
  3. mexe sem seguir a Bitcoin (correlação abaixo de 0,3 em 30 dias)   4. os futuros andam mais caros do que o índice (média de 7 dias)
Mais quatro dizem quão perto anda do pump, e só servem para ordenar a lista de vigia:
  5. mexe 10 % por dia ou mais     6 e 7. deu 3, ou 8, saltos de 3 % em cinco minutos no último dia     8. vale menos de 50 milhões

Explosão é uma vela de uma hora que sobe 10 % ou mais, com 30 vezes o volume habitual. Conta a primeira ao fim de cinco dias sem nenhuma.

As contas são funções simples, sem rede, para se poderem provar. Só se leem dados públicos: nada disto precisa de conta em lado nenhum.
"""
import asyncio
import logging
import math
import time
from statistics import median

from aster import HORA_MS, separar
from corretoras import REDE, Erro

log = logging.getLogger("cockpit")
DIA_MS = 24 * HORA_MS
CAP_MIN, CAP_MAX, DIAS_MIN = 3e6, 2e8, 31
SUBIDA, VEZES, SOSSEGO = 0.10, 30, 120  # horas de sossego antes de uma explosão contar
GASTA = 4  # com mais dias de +30 % do que isto em 90, já deu pumps a mais


# ------------------------------------------------------------------------------------------------ Contas
def correlacao(a, b):
    """De duas listas do mesmo tamanho. Os pares em que falta um não contam. NaN se forem poucos."""
    p = [(x, y) for x, y in zip(a, b) if x is not None and y is not None]
    n = len(p)
    if n < 360:
        return math.nan
    mx, my = sum(x for x, _ in p) / n, sum(y for _, y in p) / n
    xy, xx, yy = sum((x - mx) * (y - my) for x, y in p), sum((x - mx) ** 2 for x, _ in p), sum((y - my) ** 2 for _, y in p)
    return xy / math.sqrt(xx * yy) if xx > 0 and yy > 0 else math.nan


def variacoes(fechos, ate, n=720):
    """As variações de hora a hora das n horas que acabam em 'ate' (exclusive). fechos: {hora: preço}. Uma hora sem negócios fica com o preço de antes."""
    out, antes = [], None
    for h in range(ate - n - 1, ate):
        agora = fechos.get(h, antes)
        if h >= ate - n:
            out.append(agora / antes - 1 if antes and agora else None)
        antes = agora
    return out


def saltos(velas):
    """Quantas vezes num dia o preço subiu 3 % em cinco minutos ou menos. Depois de um salto, passa-se meia hora à frente."""
    h, l, i, n = [k[2] for k in velas], [k[3] for k in velas], 5, 0
    while i < len(h):
        if h[i] >= min(l[i - 5:i]) * 1.03:
            n += 1
            i = max(range(i, min(i + 5, len(h))), key=lambda k: h[k]) + 30
        else:
            i += 1
    return n


def explosoes(velas, de, minimo):
    """As velas de uma hora que explodiram, a partir da hora 'de': [(hora, subida, vezes o volume habitual, volume em $)]. minimo: o volume que tem de ter."""
    out = []
    for i, (t, o, _, _, c, v) in enumerate(velas):
        h = t // HORA_MS
        if h < de or c / o - 1 < SUBIDA or v < minimo:
            continue
        antes = [k[5] for k in velas[:i] if h - 168 <= k[0] // HORA_MS]
        if len(antes) < 120:
            continue
        m = median(antes + [0.0] * max(0, 168 - len(antes)) if len(velas[:i]) >= 168 else antes)  # uma hora sem vela é uma hora sem negócios
        if v >= VEZES * m:
            out.append((h, c / o - 1, v / m if m > 0 else 9999.0, v))
    return out


def pumps(dias, ate, n=90):
    """Em quantos dos últimos n dias, até ao dia 'ate' inclusive, o preço chegou a subir 30 %"""
    return sum(1 for t, o, h, *_ in dias if ate - n < t // DIA_MS <= ate and h / o - 1 >= 0.3)


def mexe(dias, ate, n=14):
    v = [(h - l) / o for t, o, h, l, *_ in dias if ate - n < t // DIA_MS <= ate]
    return sum(v) / len(v) if v else 0.0


def premio(velas, dia):
    """Média de sete dias, até ao dia dado inclusive, de quanto os futuros andam acima do índice"""
    dias = {}
    for k in velas:
        d = k[0] // DIA_MS
        if dia - 6 <= d <= dia:
            dias.setdefault(d, []).append(k[4])
    return sum(sum(v) / len(v) for v in dias.values()) / len(dias) if dias else math.nan


class Moeda:
    """O que se leu de uma moeda, e as respostas dela em cada dia."""

    def __init__(self, moeda, simbolo, e, oferta, horas, premios, dias, btc, indice=None):
        self.moeda, self.simbolo, self.e, self.oferta, self.horas, self.premios, self.dias, self.btc = moeda, simbolo, e, oferta, horas, premios, dias, btc
        self.fechos = {k[0] // HORA_MS: k[4] for k in horas}
        self.anda = {k[0] // HORA_MS: k[4] for k in indice} if indice else self.fechos

    def preco(self, dia):
        """O último do dia"""
        fim = (dia + 1) * 24
        return next((self.fechos[h] for h in range(fim - 1, fim - 49, -1) if h in self.fechos), None)

    def dia(self, dia):
        """As perguntas 3 e 4, e o tamanho da moeda, no fim desse dia"""
        fim, px = (dia + 1) * 24, self.preco(dia)
        cor = correlacao(variacoes(self.anda, fim), variacoes(self.btc, fim))
        pre = premio(self.premios, dia)
        return {"cor": cor, "premio": pre, "cap": px / self.e * self.oferta if px else math.nan, "familia": cor < 0.3 and pre > 0}

    def sinais(self, de, ate, minimo):
        """As explosões que contam, entre as horas 'de' e 'ate' (a vela tem de já ter fechado). Olha-se dez dias para trás por causa do sossego."""
        ultima, out, visto = None, [], {}
        for h, subida, vezes, volume in explosoes(self.horas, de - 240, minimo):
            if h >= ate:
                break
            d = visto.setdefault(h // 24 - 1, self.dia(h // 24 - 1))
            if not d["familia"] or not CAP_MIN <= d["cap"] <= CAP_MAX:
                continue
            sossegada = ultima is None or h - ultima > SOSSEGO
            ultima = h
            if sossegada and h >= de:
                n = pumps(self.dias, h // 24 - 1)
                # A subida que levou ao sinal, do mínimo da semana antes ao máximo até à hora da lista: é nela que se medem os níveis de Fibonacci
                perto = [k for k in self.horas if h - 168 <= k[0] // HORA_MS < ate]
                base = min((k for k in perto if k[0] // HORA_MS <= h), key=lambda k: k[3])
                out.append({"baixo": base[3] / self.e, "alto": max(k[2] for k in perto if k[0] >= base[0]) / self.e, "moeda": self.moeda, "t": (h + 1) * HORA_MS, "subida": subida, "vezes": vezes, "volume": volume, "cap": d["cap"], "pumps": n, "fresca": n <= GASTA})
        return out


# ------------------------------------------------------------------------------------------------ Dados
class Fonte:
    """Futuros da Binance ou da Aster: a segunda copiou a maneira de responder da primeira."""
    RITMO = 15  # peso por segundo. A Binance aceita 2400 por minuto de cada endereço, e nesta máquina pode haver outros programas a precisar dele

    def __init__(self, http, nome, base, minimo, indice):
        self.http, self.nome, self.base, self.minimo, self.indice, self.vagas, self.livre = http, nome, base, minimo, indice, asyncio.Semaphore(6), 0.0

    async def vez(self, n):
        """Espera pela sua vez. n: quantas velas se pedem, que é por elas que se conta o peso."""
        agora, peso = time.monotonic(), 10 if n > 1000 else 5 if n >= 500 else 2 if n >= 100 else 1
        self.livre = max(self.livre, agora) + peso / self.RITMO
        await asyncio.sleep(self.livre - agora - peso / self.RITMO)

    async def pedir(self, rota, **p):
        # A Aster tirou a v1 da documentação a 2 de novembro de 2026, e a Binance pede que o preço de todas se leia na v2. O resto dela continua na v1
        erro, versao = None, "v3" if self.nome == "Aster" else "v2" if rota == "ticker/price" else "v1"
        for tentativa in range(4):
            await self.vez(p.get("limit", 1))
            try:
                async with self.vagas, self.http.get(f"{self.base}/fapi/{versao}/{rota}", params={k: str(v) for k, v in p.items()}) as r:
                    if r.status == 200:
                        return await r.json(content_type=None)
                    if r.status in (403, 451):
                        raise Recusa(f"A {self.nome} não responde a esta máquina.")
                    if r.status == 400:
                        raise Erro(f"A {self.nome} não conhece {p.get('symbol') or rota}.")
                    erro = Erro(f"A {self.nome} respondeu com o erro {r.status}.")
                    espera = 20 if r.status in (418, 429) else 2
            except REDE as e:
                erro, espera = e, 2
            except ValueError:  # uma página no lugar dos dados
                erro, espera = Erro(f"A {self.nome} deu uma resposta que não se percebe."), 2
            await asyncio.sleep(espera * (tentativa + 1))
        raise erro

    async def velas(self, rota, simbolo, intervalo, n, ate):
        qual = "pair" if rota == "indexPriceKlines" else "symbol"
        return [[k[0], *map(float, k[1:5]), float(k[7])] for k in await self.pedir(rota, **{qual: simbolo}, interval=intervalo, limit=n, endTime=ate - 1)]

    async def precos(self, simbolo, intervalo, n, ate):
        """Velas em que o preço anda sempre. Na Aster há moedas em que passam horas sem um negócio, e o último preço ficava parado: aí usa-se o do índice."""
        return await self.velas("indexPriceKlines" if self.indice else "klines", simbolo, intervalo, n, ate)


class Recusa(Erro):
    """A Binance não responde a máquinas de alguns países."""


class Estrategia:
    # Primeiro a Binance, que é onde a regra foi testada. Se ela não responder a esta máquina, serve a Aster: o volume lá é cem vezes menor
    FONTES = (("Binance", "https://fapi.binance.com", 5e5, False), ("Aster", "https://fapi.asterdex.com", 5e3, True))
    VISTA = "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false"
    ALPHA = "https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list"

    def __init__(self, http):
        self.http = http

    async def ler(self, url):
        for tentativa in range(3):
            try:
                async with self.http.get(url) as r:
                    if r.status == 200:
                        return await r.json(content_type=None)
                    erro = Erro(f"A Binance respondeu com o erro {r.status}.")
            except REDE as e:
                erro = e
            except ValueError:
                erro = Erro("A Binance deu uma resposta que não se percebe.")
            await asyncio.sleep(3 * (tentativa + 1))
        raise erro

    async def lista(self, hora):
        """hora: as 8h UTC de que se quer a lista, em horas desde 1970. Leva uns dois minutos."""
        for fonte in self.FONTES:
            try:
                return await self.com(Fonte(self.http, *fonte), hora)
            except Recusa as e:
                log.info("%s Vou usar a seguinte.", e)
        raise Erro("Nem a Binance nem a Aster respondem a esta máquina.")

    async def com(self, f, hora):
        fim, ate = hora // 24 * 24, hora * HORA_MS
        mercados = await f.pedir("exchangeInfo")
        vista, alpha, precos = await asyncio.gather(self.ler(self.VISTA), self.ler(self.ALPHA), f.pedir("ticker/price"))
        precos = {x["symbol"]: float(x["price"]) for x in precos}
        a_vista = {x["baseAsset"].upper() for x in vista["symbols"] if x["quoteAsset"] == "USDT" and x["status"] == "TRADING"}
        fichas = {}
        for x in alpha["data"]:
            # Fora do ar mas ainda com negócios, a moeda continua lá: só deixou de aparecer no ecrã da Binance
            if (not x.get("offline") or float(x.get("count24h") or 0) >= 100) and not x.get("fullyDelisted") and not x.get("rwaInfo") and not x.get("stockState"):
                fichas.setdefault(x["symbol"].upper(), []).append(x)
        quais = []
        for x in mercados["symbols"]:
            if x.get("contractType") != "PERPETUAL" or x.get("quoteAsset") != "USDT" or x.get("status") != "TRADING" or ate - x.get("onboardDate", 0) < DIAS_MIN * DIA_MS:
                continue
            moeda, e = separar(x["baseAsset"].upper())
            if moeda in a_vista or x["baseAsset"].upper() in a_vista or not precos.get(x["symbol"]):
                continue
            # A mesma sigla pode ser outra moeda: a do Alpha tem de ter um preço parecido
            px = precos[x["symbol"]] / e
            ficha = min((a for a in fichas.get(moeda, []) if float(a.get("price") or 0) > 0), key=lambda a: abs(math.log(float(a["price"]) / px)), default=None)
            if ficha and abs(math.log(float(ficha["price"]) / px)) < 0.35:
                quais.append((moeda, x["symbol"], e, float(ficha.get("circulatingSupply") or 0)))
        if len(quais) < 10:  # são perto de cem: menos do que isto é uma das listas que veio cortada
            raise Erro(f"Só encontrei {len(quais)} moedas que podiam ser da família. Alguma das listas da Binance veio incompleta.")
        btc = {k[0] // HORA_MS: k[4] for k in await f.precos("BTCUSDT", "1h", 1000, ate)}
        if hora - 1 not in btc:
            raise Erro("A última vela ainda não chegou.")

        async def uma(moeda, simbolo, e, oferta):
            horas, premios, dias, *indice = await asyncio.gather(f.velas("klines", simbolo, "1h", 1000, ate), f.velas("premiumIndexKlines", simbolo, "1h", 499, ate),
                                                                 f.velas("klines", simbolo, "1d", 99, fim * HORA_MS), *([f.precos(simbolo, "1h", 1000, ate)] if f.indice else []))
            return Moeda(moeda, simbolo, e, oferta, horas, premios, dias, btc, *indice)
        lidas = await asyncio.gather(*(uma(*q) for q in quais), return_exceptions=True)
        faltam = [q[0] for q, m in zip(quais, lidas) if isinstance(m, BaseException)]
        recusa = next((m for m in lidas if isinstance(m, Recusa)), None)
        if recusa or len(faltam) > len(quais) * 0.1:
            raise recusa or Erro(f"Não consegui ler {len(faltam)} das {len(quais)} moedas.")
        # São umas centenas de milhar de contas: noutra linha, para o servidor não deixar de responder enquanto isso
        familia, sinais, vivas = await asyncio.to_thread(self.responder, [m for m in lidas if isinstance(m, Moeda)], hora, f.minimo)

        async def pontos(x):
            try:
                x["saltos"] = saltos(await f.precos(x["simbolo"], "1m", 1440, fim * HORA_MS))
            except (Erro, *REDE):
                x["saltos"] = None
            s = x["saltos"] or 0
            x["pontos"] = 4 + (x["mexe"] >= 0.1) + (s >= 3) + (s >= 8) + (x["cap"] < 5e7)
        await asyncio.gather(*(pontos(x) for x in familia))
        familia.sort(key=lambda x: (-x["pontos"], not x["fresca"], -(x["saltos"] or 0)))
        return {"hora": hora, "feita": 0, "fonte": f.nome, "vistas": len(quais), "faltam": faltam, "familia": familia, "sinais": sorted(sinais, key=lambda x: -x["vezes"]), "pumps_30d": vivas}

    @staticmethod
    def responder(lidas, hora, minimo):
        familia, sinais, vivas, dia = [], [], 0, hora // 24 - 1
        for m in lidas:
            d = m.dia(dia)
            sinais += m.sinais(hora - 24, hora, minimo)
            if not d["familia"] or not d["cap"] >= CAP_MIN:
                continue
            # Há um mês que alguma dobra em três dias? Se não, o padrão pode ter acabado
            vivas += any(k[2] >= 2 * min(x[3] for x in m.dias[max(0, i - 2):i + 1]) for i, k in enumerate(m.dias) if k[0] // DIA_MS > dia - 30)
            if d["cap"] > CAP_MAX:  # grande de mais para o bot a comprar: conta para se ver se o padrão ainda existe, e mais nada
                continue
            ex, n = explosoes(m.horas, hora - 24 * 30, minimo), pumps(m.dias, dia)
            familia.append({"moeda": m.moeda, "simbolo": m.simbolo, "preco": (m.preco(dia) or 0) / m.e, "cap": d["cap"], "cor": d["cor"], "premio": d["premio"], "mexe": mexe(m.dias, dia), "pumps": n,
                            "fresca": n <= GASTA, "explodiu": (ex[-1][0] + 1) * HORA_MS if ex else None})
        return familia, sinais, vivas
