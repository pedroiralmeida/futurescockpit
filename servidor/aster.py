"""A Aster: os dados públicos dela, e uma conta a fingir feita com eles.

A conta a fingir faz o mesmo que uma verdadeira, menos mexer em dinheiro. Tem os mesmos mínimos e passos, compra e vende no livro de ordens que lá está
nesse instante, paga as comissões e o funding, e as ordens limite ficam à espera de que o preço lá chegue. O que ela sabe está num ficheiro só dela, e
quem a usa só lhe fala pelos nomes que as outras corretoras também têm (ver corretoras.py): o bot não sabe que é a fingir.
"""
import asyncio
import json
import os
import re
import time
from decimal import ROUND_DOWN, Decimal
from pathlib import Path

from corretoras import REDE, Corretora, Erro, acertar, fecho, numero

MIN, HORA_MS = 60_000, 3_600_000


class Caderno:
    """Um ficheiro que só este utilizador lê, gravado de maneira a nunca ficar a meio. A versão anterior fica ao lado (.bak)."""

    def __init__(self, ficheiro, vazio):
        self.f, self.d, self.vazio = Path(ficheiro).expanduser(), None, vazio
        vazio = json.loads(json.dumps(vazio))
        self.f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        havia = False
        for f in (self.f, self.f.with_suffix(".bak")):
            if self.d is None and f.exists():
                havia = True
                try:
                    lido = json.loads(f.read_text("utf-8"))
                    self.d = {**vazio, **lido} if isinstance(lido, dict) else None
                except ValueError:
                    pass
        if self.d is None and havia:  # começar do zero apagava as posições
            raise Erro(f"Não consigo ler {self.f.name}. Põe lá uma cópia boa, ou apaga-o para recomeçar.")
        self.d = self.d or vazio

    def recomecar(self, novo):
        self.d = {**json.loads(json.dumps(self.vazio)), **novo}
        self.gravar()

    def gravar(self):
        tmp = self.f.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            json.dump(self.d, f, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        if self.f.exists():
            os.replace(self.f, self.f.with_suffix(".bak"))
        os.replace(tmp, self.f)


class Aster:
    """O que a Aster diz a toda a gente, sem conta."""
    BASE = "https://fapi.asterdex.com/fapi/v3"  # a v1 saiu da documentação dela a 2 de novembro de 2026. As respostas são iguais

    def __init__(self, http, agora=time.time):
        self.http, self.agora = http, agora
        self._regras, self._regras_t = {}, None

    async def pedir(self, rota, **p):
        """Só se leem dados: um pedido que falhe repete-se sem perigo."""
        for tentativa in range(3):
            try:
                async with self.http.get(f"{self.BASE}/{rota}", params={k: str(v) for k, v in p.items() if v is not None}) as r:
                    if r.status not in (418, 429) and r.status < 500:
                        j = await r.json(content_type=None)
                        if r.status >= 400:
                            raise Erro(f"A Aster respondeu: {j.get('msg') if isinstance(j, dict) else r.status}")
                        return j
                    erro = Erro("A Aster pediu para esperar: demasiados pedidos." if r.status < 500 else f"A Aster respondeu com o erro {r.status}.")
            except REDE as e:
                erro = e
            except ValueError:  # uma página no lugar dos dados
                erro = Erro("A Aster deu uma resposta que não se percebe.")
            if tentativa < 2:
                await asyncio.sleep(1 + 3 * tentativa)
        raise erro

    async def regras(self):
        """Por símbolo: a moeda, se está aberto, desde quando existe, os passos e os mínimos. Guardam-se dez minutos."""
        if not self._regras or self.agora() - self._regras_t > 600:
            out = {}
            for s in (await self.pedir("exchangeInfo"))["symbols"]:
                f = {x["filterType"]: x for x in s["filters"]}
                if s.get("quoteAsset") != "USDT" or s.get("contractType") != "PERPETUAL" or "PRICE_FILTER" not in f:
                    continue
                moeda, e = separar(s["baseAsset"])
                lotes = [x for x in (f.get("LOT_SIZE"), f.get("MARKET_LOT_SIZE")) if x]
                out[s["symbol"]] = {"moeda": moeda, "e": e, "aberto": s["status"] == "TRADING", "acabou": s["status"] not in ("TRADING", "PENDING_TRADING", "BREAK", "HALT", "AUCTION_MATCH"), "desde": s.get("onboardDate") or 0, "passo": Decimal(f["PRICE_FILTER"]["tickSize"]),
                                    "lote": max(Decimal(x["stepSize"]) for x in lotes), "min_qtd": max(numero(x["minQty"]) for x in lotes), "max_qtd": min(numero(x["maxQty"]) for x in lotes),
                                    "min_valor": numero((f.get("MIN_NOTIONAL") or {}).get("notional"), 5.0)}
            self._regras, self._regras_t = out, self.agora()
        return self._regras

    async def livro(self, simbolo):
        j = await self.pedir("depth", symbol=simbolo, limit=100)
        return {q: [(float(p), float(n)) for p, n in j[k]] for q, k in (("compras", "bids"), ("vendas", "asks"))}

    async def marcas(self):
        """O preço de referência de cada mercado"""
        return {x["symbol"]: float(x["markPrice"]) for x in await self.pedir("premiumIndex")}

    async def velas(self, simbolo, intervalo, de, ate):
        """[início em ms, abertura, máximo, mínimo, fecho, volume em $], por ordem. A última pode ainda estar a meio."""
        passo, out = {"1m": MIN, "1h": HORA_MS, "1d": 24 * HORA_MS}[intervalo], []
        while de < ate:
            v = await self.pedir("klines", symbol=simbolo, interval=intervalo, startTime=int(de), endTime=int(ate) - 1, limit=1500)
            out += [[k[0], *map(float, k[1:5]), float(k[7])] for k in v]
            if len(v) < 1500:
                break
            de = v[-1][0] + passo
        return out

    async def funding(self, simbolo, de, ate):
        """[quando, taxa] do que já se cobrou. Positiva: quem está long paga."""
        return [(x["fundingTime"], float(x["fundingRate"])) for x in await self.pedir("fundingRate", symbol=simbolo, startTime=int(de), endTime=int(ate), limit=1000)]


def separar(base):
    """1000PEPE -> (PEPE, 1000): dentro da app os preços são sempre por uma moeda."""
    m = re.match(r"(1000000|100000|10000|1000|1M)(?=[A-Z])", base)
    return (base[m.end():], {"1M": 1_000_000}.get(m[1]) or int(m[1])) if m else (base, 1)


def vale(simbolo):
    """Quantas moedas vale uma unidade deste mercado. Lê-se no nome: a Aster pode tirar da lista um mercado onde ainda há uma posição, e aí já não há onde o perguntar."""
    return separar(simbolo.removesuffix("USDT"))[1]


class AsterAFingir(Corretora):
    id, nome = "aster", "Aster"
    a_fingir = True
    TAXAS = {"taker": 0.0004, "maker": 0.0}  # há mercados que pagam mais: ver tk, em dados/mercados.json
    PIOR = 0.03  # uma ordem a mercado não anda no livro mais do que isto
    VELHA = 45  # de quantos em quantos segundos se vai ver às velas se o preço chegou às ordens
    GUARDA = 1500  # dos movimentos já lidos, quantos ficam no ficheiro

    def __init__(self, publica, pasta, capital=1000.0):
        super().__init__(publica.http, {})
        self.pub, self.agora = publica, publica.agora
        self.c = Caderno(Path(pasta) / "aster-a-fingir.json", {"dinheiro": float(capital), "posicoes": {}, "ordens": [], "movimentos": [], "n": 0})
        self.tk = {m["s"]: m["tk"] for m in self.mercados.values() if m.get("tk")}
        self.alav, self._visto, self._marcas, self._marcas_t = 1, 0.0, {}, 0.0
        self.trinco, self.vagas = asyncio.Lock(), asyncio.Semaphore(6)
        self.juntos = []  # as vendas a descoberto do bot (retiradas.py e desbloqueios.py), que usam este mesmo dinheiro

    def saldo(self):
        """O valor da conta e o que está livre, aos últimos preços que se viram. O que as vendas a descoberto têm preso não está livre, e o que ganham conta."""
        pos = self.c.d["posicoes"]
        preso = sum(p["margem"] for p in pos.values()) + sum(x.preso() for x in self.juntos)
        aberto = sum(float(p["qtd"]) * ((self._marcas.get(s) or p["ultimo"]) - p["entrada"]) for s, p in pos.items()) + sum(x.ganho("aberta") for x in self.juntos)
        tem = self.c.d["dinheiro"] + sum(x.ganho("fechada") for x in self.juntos)
        return {"total": tem + aberto, "livre": max(0.0, tem - preso), "preso": preso, "aberto": aberto}

    def recomecar(self, capital):
        self.c.d = {"dinheiro": float(capital), "posicoes": {}, "ordens": [], "movimentos": [], "n": self.c.d["n"]}
        self.c.gravar()

    # ---------- O que as outras corretoras também têm ----------
    async def preparar(self):
        """Os mercados que há mudam: leem-se da corretora, e não do ficheiro que vem com a app."""
        r = await self.pub.regras()
        if r is not self._regras:
            self._regras, self.mercados = r, {x["moeda"]: {"s": s, "e": x["e"]} for s, x in r.items()}
            self.moedas = {m["s"]: moeda for moeda, m in self.mercados.items()}

    async def regras(self, simbolo):
        await self.preparar()
        r = self._regras.get(simbolo)
        if not r or not r["aberto"]:
            raise Erro(f"A {self.nome} não tem este mercado aberto neste momento.")
        return r

    async def conta(self):
        await self.preparar()
        await self.em_dia()
        d, marcas, pos = self.c.d, await self.marcas(), []
        for s, p in d["posicoes"].items():
            q, px, moeda, e = float(p["qtd"]), marcas.get(s) or p["ultimo"], p["moeda"], vale(s)
            pos.append({"id": f"{self.id}:{moeda}", "corretora": self.id, "moeda": moeda, "lado": "long", "qtd": q * e, "qtd_mercado": q, "entrada": p["entrada"] / e, "alav": p["alav"],
                        "margem": p["margem"], "stop": None, "alvo": None, "saidas": [], "marca": px / e, "ganho": q * (px - p["entrada"])})
        return {"saldo": self.saldo(), "posicoes": pos,
                "ordens": [{**fecho(self.id, o["id"], o["moeda"], "long", o["preco"], float(o["qtd"]), o["e"], o["criada"]), "pedido": o["pedido"]} for o in d["ordens"]], "sobras": {}}

    async def movimentos(self, depois=0):
        """O que mexeu na conta: compras, vendas e funding, por ordem. 'depois': o número do último que já se conhece. Só se deitam fora os que já se leram: depois de
        a máquina estar semanas em baixo são milhares de uma vez, e as vendas perdiam-se no meio do funding."""
        l = self.c.d["movimentos"]
        del l[:max(0, sum(m["n"] <= depois for m in l) - self.GUARDA)]
        return [m for m in l if m["n"] > depois]

    async def negocio(self, pedido):
        """O que se comprou ou vendeu com esta identificação, ou None: é assim que se sabe se uma ordem sem resposta chegou a entrar."""
        ms = [m for m in self.c.d["movimentos"] if m.get("pedido") == pedido]
        if not ms:
            return None
        q = sum(m["qtd"] for m in ms)
        return {"moeda": ms[0]["moeda"], "t": ms[0]["t"], "qtd": q, "preco": sum(m["qtd"] * m["preco"] for m in ms) / q, "comissao": sum(m["comissao"] for m in ms)}

    async def alavancagem(self, moeda, alav):
        self.alav = alav

    async def _preco(self, simbolo, lado):
        l = (await self.pub.livro(simbolo))["vendas" if lado == "long" else "compras"]
        return l[0][0] if l else 0.0

    async def mercado_agora(self, o):
        s = self.mercado(o["moeda"])["s"]
        async with self.trinco:
            livro, r = (await self.pub.livro(s))["vendas"], await self.regras(s)
            if not livro:
                raise Erro(f"Não há quem venda {o['moeda']} na {self.nome} neste momento.")
            pedida = min(await self.quantidade(o, livro[0][0]), Decimal(str(r["max_qtd"])))
            q, custo = self.andar(livro, pedida, livro[0][0] * (1 + self.PIOR), r["lote"], comprar=True)
            alav = self.alav
            taxa = custo * self.tk.get(s, self.TAXAS["taker"])
            if q <= 0 or custo < r["min_valor"] * 0.5:
                raise Erro(f"Não há ordens que cheguem do outro lado em {o['moeda']}.")
            if custo / alav + taxa > self.saldo()["livre"] + 1e-9:
                raise Erro("Não há dinheiro livre que chegue.")
            t, p = self.ms(), self.c.d["posicoes"].get(s)
            if p:
                tinha = Decimal(p["qtd"])
                p.update(entrada=(float(tinha) * p["entrada"] + custo) / float(tinha + q), qtd=str(tinha + q), margem=p["margem"] + custo / alav)
            else:
                self.c.d["posicoes"][s] = {"moeda": o["moeda"], "qtd": str(q), "entrada": custo / float(q), "alav": alav, "margem": custo / alav, "desde": t, "visto": t, "pago": t, "ultimo": livro[0][0]}
            self.c.d["dinheiro"] -= taxa
            self.anotar("compra", s, o["moeda"], t, float(q), custo / float(q), taxa, 0.0, o["pedido"])
            self.c.gravar()

    async def reduzir(self, moeda, _, q):
        s = self.mercado(moeda)["s"]
        async with self.trinco:
            p, r = self.c.d["posicoes"].get(s), await self.regras(s)
            if not p:
                raise Erro("Não há posição para reduzir.")
            livro = (await self.pub.livro(s))["compras"]
            if not livro:
                raise Erro(f"Não há quem compre {moeda} na {self.nome} neste momento.")
            q, recebido = self.andar(livro, min(q, Decimal(p["qtd"])), livro[0][0] * (1 - self.PIOR), r["lote"], comprar=False)
            if q <= 0:
                raise Erro(f"Não há ordens que cheguem do outro lado em {moeda}.")
            self.saiu(s, q, recebido / float(q), self.tk.get(s, self.TAXAS["taker"]), self.ms(), None)
            self.c.gravar()

    async def limite_fecho(self, moeda, p, q, px, pedido):
        """Uma venda à espera, que só fecha."""
        async with self.trinco:
            if any(o["pedido"] == pedido for o in self.c.d["ordens"]):  # a Aster também não aceita duas com o mesmo nome. A mercado, aceita
                raise Erro("A Aster já tem uma ordem com esta identificação.")
            self.c.d["n"] += 1
            m = self.mercado(moeda)
            self.c.d["ordens"].append({"id": str(self.c.d["n"]), "s": m["s"], "moeda": moeda, "e": m["e"], "qtd": str(q), "preco": float(px), "pedido": pedido, "criada": self.ms()})
            self.c.gravar()
            return str(self.c.d["n"])

    async def cancelar(self, moeda, oid):
        self.c.d["ordens"] = [o for o in self.c.d["ordens"] if o["id"] != str(oid)]
        self.c.gravar()

    async def limpar(self, moeda):
        self.c.d["ordens"] = [o for o in self.c.d["ordens"] if o["moeda"] != moeda]
        self.c.gravar()

    # ---------- Por dentro ----------
    def ms(self):
        return int(self.agora() * 1000)

    @staticmethod
    def andar(livro, q, pior, lote, comprar):
        """Vai levando as ordens do livro, da melhor para a pior. Devolve quanto se executou e o valor total."""
        falta, valor = float(q), 0.0
        for px, n in livro:
            if falta <= 0 or (px > pior if comprar else px < pior):
                break
            leva = min(n, falta)
            valor += leva * px
            falta -= leva
        if falta <= float(q) * 1e-12:  # levou tudo o que se pediu: não se arredonda, senão uma posição podia deixar um resto
            return q, valor
        feito = acertar(max(0.0, float(q) - max(0.0, falta)) * (1 + 1e-12), lote, ROUND_DOWN)
        bruto = float(q) - max(0.0, falta)
        return feito, valor * float(feito) / bruto if bruto > 0 else 0.0

    def anotar(self, tipo, s, moeda, t, qtd, preco, comissao, ganho, pedido=None):
        e = vale(s)
        self.c.d["n"] += 1
        self.c.d["movimentos"].append({"n": self.c.d["n"], "t": t, "tipo": tipo, "moeda": moeda, "qtd": qtd * e, "preco": preco / e, "comissao": comissao, "ganho": ganho, "pedido": pedido})

    def saiu(self, s, q, px, taxa, t, pedido):
        """Uma venda executada: mexe na posição e no dinheiro. A última leva com ela as ordens que ainda lá estivessem."""
        p = self.c.d["posicoes"][s]
        tinha = Decimal(p["qtd"])
        q = min(Decimal(str(q)), tinha)
        ganho, comissao = float(q) * (px - p["entrada"]), float(q) * px * taxa
        self.c.d["dinheiro"] += ganho - comissao
        p["margem"] *= float((tinha - q) / tinha)
        p["qtd"] = str(tinha - q)
        self.anotar("venda", s, p["moeda"], t, float(q), px, comissao, ganho, pedido)
        if tinha - q <= 0:
            del self.c.d["posicoes"][s]
            self.c.d["ordens"] = [o for o in self.c.d["ordens"] if o["s"] != s]

    async def marcas(self):
        if self.agora() - self._marcas_t > 4:
            self._marcas, self._marcas_t = await self.pub.marcas(), self.agora()
        return self._marcas

    async def em_dia(self, ja=False):
        """O que aconteceu desde a última vez que se olhou, mesmo que tenha sido há dias: funding cobrado, ordens a que o preço chegou, mercados que fecharam."""
        if not self.c.d["posicoes"] or (not ja and self.agora() - self._visto < self.VELHA):
            return
        async with self.trinco:
            quais, antes, regras = list(self.c.d["posicoes"]), self.c.d["n"], await self.pub.regras()
            lidas = await asyncio.gather(*(self.passado(s, regras) for s in quais), return_exceptions=True)
            erros = [x for x in lidas if isinstance(x, BaseException)]  # uma moeda que falhe não pára as outras: recupera-se na volta seguinte
            for s, x in zip(quais, lidas):
                if not isinstance(x, BaseException):
                    self.acertar_posicao(s, *x)
            if self.c.d["n"] != antes:
                self.c.gravar()
            self._visto = self.agora()
            if erros and (len(erros) == len(quais) or not isinstance(erros[0], (Erro, *REDE))):
                raise erros[0]

    async def passado(self, s, regras):
        """O que se passou nesta moeda desde a última vez que se viu: [(vela, quanto ela dura)], o funding cobrado, e se o mercado já acabou"""
        p, agora = self.c.d["posicoes"][s], self.ms()
        acabou = regras[s]["acabou"] if s in regras else len(regras) > 50
        de = p["visto"] - p["visto"] % MIN
        # Para trás de um dia bastam as velas de uma hora: as ordens são todas de venda, e a ordem por que o preço as encontra é a mesma
        corte = max(de, agora - 24 * HORA_MS)
        corte -= corte % HORA_MS if corte > de else 0
        async with self.vagas:
            try:
                velas = [(k, HORA_MS) for k in await self.pub.velas(s, "1h", de - de % HORA_MS, corte)] if corte > de else []
                velas += [(k, MIN) for k in await self.pub.velas(s, "1m", max(de, corte), agora)]
                # O funding só aparece uns segundos depois da hora (1 a 6, medidos a 2/1/2027). Por isso pergunta-se mais do que uma vez, e sempre a partir do último que se
                # cobrou: a partir da última vez que se olhou, um que ainda não lá estivesse nunca mais se cobrava
                ha = agora % HORA_MS < 10 * MIN or agora // HORA_MS > p["visto"] // HORA_MS
                cobrado = await self.pub.funding(s, p.get("pago", p["visto"]) + 1, agora) if ha else []
            except Erro:
                if not acabou:
                    raise
                velas = cobrado = []
        return velas, cobrado, acabou, agora

    def acertar_posicao(self, s, velas, cobrado, acabou, agora):
        p = self.c.d["posicoes"][s]
        p.setdefault("pago", p["visto"])  # uma posição de um servidor anterior ao 2.3
        for (t, o, h, _, c, _), dura in velas:
            while cobrado and cobrado[0][0] < t + dura:
                quando, taxa = cobrado.pop(0)
                self.pagar(s, p, quando, taxa, o)
            for x in sorted((x for x in self.c.d["ordens"] if x["s"] == s and x["criada"] <= t), key=lambda x: x["preco"]):
                # O preço tem de passar da ordem: se só lhe toca, na fila da Aster podia não chegar a nossa vez
                if h > x["preco"]:
                    self.c.d["ordens"].remove(x)
                    self.saiu(s, Decimal(x["qtd"]), max(x["preco"], o), self.TAXAS["maker"], min(t + dura - 1, agora), x["pedido"])
            p["ultimo"] = c
            if s not in self.c.d["posicoes"]:
                return
        for quando, taxa in cobrado:
            self.pagar(s, p, quando, taxa, p["ultimo"])
        if velas:
            p["visto"] = max(p["visto"], min(agora, velas[-1][0][0]))
        if acabou:  # a Aster tirou a moeda, e nesse caso fecha as posições ao último preço
            self.saiu(s, Decimal(p["qtd"]), p["ultimo"], 0.0, agora, "retirada")

    def pagar(self, s, p, quando, taxa, px):
        valor = -taxa * float(p["qtd"]) * px
        self.c.d["dinheiro"] += valor
        p["pago"] = max(p["pago"], quando)
        self.anotar("funding", s, p["moeda"], quando, float(p["qtd"]), px, 0.0, valor)
