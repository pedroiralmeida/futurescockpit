"""Ganhar só com o funding, com dinheiro a fingir: a mesma moeda comprada numa corretora e vendida noutra.

O funding é a taxa que, de tempos a tempos, quem está do lado com mais gente paga a quem está do outro. Cada corretora tem a sua. Quando os compradores
pagam muito mais numa do que noutra, vende-se na primeira e compra-se na segunda: o que o preço tira a uma perna dá-o à outra, e fica a diferença do funding.

  abre     quando a diferença dos últimos sete dias entre duas corretoras passa de 0,4 %, e o preço é o mesmo nas duas.
  fecha    quando essa diferença acaba, ao fim de 90 dias, ou se o preço subir 50 %: aí a perna vendida já perdeu metade da margem.

Só entram as moedas que a Bitstamp tem em futuros, que são grandes: nas pequenas o preço afasta-se de uma corretora para a outra e come o ganho. Vê tudo
de oito em oito horas, depois de as três cobrarem. O dinheiro é à parte do das apostas nos pumps, e também é a fingir.

Não há alavancagem: cada perna tem de margem tudo o que vale. A 2x ganhava-se o dobro, até ao dia em que o preço cai para metade e volta: a 10 de outubro
de 2025 a XRP fê-lo numa hora, e a TAO e a DOGE caíram mais. A perna comprada era liquidada em baixo, e a vendida ficava sozinha na subida.

As regras foram escolhidas e provadas com o que as três cobraram de outubro de 2025 a dezembro de 2026. Mudar um número é mudar a estratégia.
"""
import asyncio
import logging
import time
from datetime import datetime
from pathlib import Path

from aster import HORA_MS, Caderno
from corretoras import MERCADOS, REDE, Erro

log = logging.getLogger("cockpit")
DIA_MS = 24 * HORA_MS
JANELA, ENTRA, PRAZO = 168, 0.004, 90  # horas de funding que se somam, a diferença que faz abrir, e o máximo de dias
PERTO, SUBIU = 0.01, 0.50  # quanto pode diferir o preço de uma corretora para a outra, e quanto pode subir desde a entrada
LUGARES, POR_PERNA = 5, 1 / 11  # pares ao mesmo tempo, e a parte da conta que vale cada perna: a 1x, com alguma folga
TAXAS = {"kraken": 0.0005, "bitstamp": 0.00015, "hyperliquid": 0.00045}  # ordens a mercado, no escalão de entrada (as mesmas de js/corretoras.js)
VAZIO = {"ligado": False, "desde": 0, "capital": 1000.0, "ronda": 0, "pares": []}


class Precos:
    """O que as três dizem a toda a gente, sem conta: os livros de ordens e o funding que já cobraram."""

    def __init__(self, http):
        self.http, self.vagas = http, asyncio.Semaphore(4)

    async def pedir(self, url, corpo=None, **p):
        """Só se leem dados: um pedido que falhe repete-se sem perigo."""
        for tentativa in range(4):
            try:
                async with self.vagas, (self.http.post(url, json=corpo) if corpo else self.http.get(url, params=p)) as r:
                    j = await r.json(content_type=None) if r.status == 200 else None
                    if j is not None:  # a Hyperliquid responde às vezes 'null' a uma pergunta certa: não quer dizer que não haja nada
                        return j
                    erro = Erro(f"{url.split('/')[2]} respondeu com o erro {r.status}." if r.status != 200 else f"{url.split('/')[2]} não disse nada.")
            except (*REDE, ValueError) as e:
                erro = e
            if tentativa < 3:
                await asyncio.sleep(1 + 3 * tentativa)
        raise erro

    async def livro(self, corretora, moeda):
        """{compras, vendas}: [(preço, quantidade)], a melhor primeiro, e tudo por uma moeda"""
        m = MERCADOS[corretora][moeda]
        if corretora == "kraken":
            j = (await self.pedir("https://futures.kraken.com/derivatives/api/v3/orderbook", symbol=m["s"]))["orderBook"]
            lados = j["bids"], j["asks"]
        elif corretora == "bitstamp":
            j = await self.pedir(f"https://www.bitstamp.net/api/v2/order_book/{m['s']}/")
            lados = j["bids"], j["asks"]
        else:
            j = (await self.pedir("https://api.hyperliquid.xyz/info", {"type": "l2Book", "coin": m["s"]}))["levels"]
            lados = ([(x["px"], x["sz"]) for x in lado] for lado in j)
        e = m.get("e", 1)
        compras, vendas = (sorted((float(p) / e, float(q) * e) for p, q in lado) for lado in lados)
        if not compras or not vendas:
            raise Erro(f"Não há ordens de {moeda}.")
        return {"compras": compras[::-1], "vendas": vendas}

    async def funding(self, corretora, moeda, de):
        """[(quando, taxa)] do que se cobrou depois do instante 'de'. Positiva: quem comprou paga a quem vendeu."""
        s = MERCADOS[corretora][moeda]["s"]
        if corretora == "kraken":  # dá sempre o ano inteiro
            j = (await self.pedir("https://futures.kraken.com/derivatives/api/v3/historical-funding-rates", symbol=s))["rates"]
            v = [(datetime.fromisoformat(x["timestamp"].replace("Z", "+00:00")).timestamp() * 1000, x["relativeFundingRate"]) for x in j]
        elif corretora == "bitstamp":  # três por dia: cem dão para um mês
            j = await self.pedir(f"https://www.bitstamp.net/api/v2/funding_rate_history/{s}/", limit="100")
            v = [(int(x["timestamp"]) * 1000, x["funding_rate"]) for x in j["funding_rate_history"]]
        else:  # quinhentas de cada vez, a partir das mais antigas
            v, a = [], de
            while True:
                j = await self.pedir("https://api.hyperliquid.xyz/info", {"type": "fundingHistory", "coin": s, "startTime": int(a)})
                v += [(x["time"], x["fundingRate"]) for x in j]
                if len(j) < 500:
                    break
                a = j[-1]["time"] + 1
        return sorted((int(t), float(x)) for t, x in v if t > de)


def soma(taxas, ate):
    """O que se cobrou nas últimas JANELA horas até 'ate' (em ms), por 1 de posição"""
    return sum(x for t, x in taxas if ate - JANELA * HORA_MS < t <= ate)


def executar(ordens, qtd):
    """O preço médio de comprar ou vender esta quantidade no livro, ou None se não houver ordens que cheguem"""
    falta, valor = qtd, 0.0
    for p, q in ordens:
        x = min(q, falta)
        valor, falta = valor + x * p, falta - x
        if falta <= qtd * 1e-9:
            return valor / qtd
    return None


def meio(livro):
    return (livro["compras"][0][0] + livro["vendas"][0][0]) / 2


class Pares:
    PASSO, MARCAR = 60, 600  # segundos entre voltas, e entre duas vezes que se veem os preços do que está aberto
    ATRASO = 300  # as corretoras levam uns minutos a dizer quanto cobraram
    INSISTE = 6  # vezes que se repete uma ronda a que faltou alguma resposta
    CALADA = 48  # horas sem conseguir ver um par, até o dar por fechado aos últimos preços

    def __init__(self, pasta, precos, agora=time.time):
        self.k = Caderno(Path(pasta) / "pares.json", VAZIO)
        self.p, self.agora = precos, agora
        self.trinco, self.acorda = asyncio.Lock(), asyncio.Event()
        self.erro, self.tentou, self.visto, self.espera, self.a_ver = "", 0, 0.0, 0.0, False

    @property
    def d(self):
        return self.k.d

    @staticmethod
    def moedas():
        return [m for m in MERCADOS["bitstamp"] if sum(m in MERCADOS[c] for c in TAXAS) > 1]

    def abertos(self):
        return [x for x in self.d["pares"] if x["estado"] == "aberto"]

    def total(self):
        return self.d["capital"] + sum(x["ganho"] for x in self.d["pares"])

    # ---------- As voltas ----------
    async def andar(self):
        while True:
            try:
                await self.volta()
            except (Erro, *REDE) as e:
                self.erro = str(e) or "Uma corretora não respondeu a tempo."
                log.warning("pares: %s", self.erro)
            except Exception:
                self.erro = "Houve um erro inesperado. Os detalhes estão no registo do servidor."
                log.exception("pares")
            self.acorda.clear()
            try:
                await asyncio.wait_for(self.acorda.wait(), self.PASSO)
            except asyncio.TimeoutError:
                pass

    def ultima(self):
        """A última hora de cobrança das três (0, 8 e 16 UTC) de que já se sabe tudo, em horas desde 1970"""
        return int((self.agora() - self.ATRASO) // 28800) * 8

    async def volta(self):
        d = self.d
        if not d["desde"] or not (d["ligado"] or self.abertos()):
            return
        async with self.trinco:
            if d["ronda"] < self.ultima():
                if self.agora() >= self.espera:
                    await self.ronda(self.ultima())
            elif self.abertos() and self.agora() - self.visto >= self.MARCAR:
                await self.marcar()

    async def tentar(self, pedido):
        """O que se pediu, ou None se a corretora não o der agora"""
        try:
            return await pedido
        except (*REDE, Erro, KeyError, TypeError, ValueError, IndexError) as e:
            log.info("pares: %s", e)
            return None

    async def livros(self, x):
        return await asyncio.gather(*(self.tentar(self.p.livro(x[q], x["moeda"])) for q in ("compra", "venda")))

    async def ronda(self, hora):
        """hora: a das cobranças que já se sabem. Conta o funding do que está aberto, fecha o que já não rende, e abre as maiores diferenças."""
        self.a_ver, d, ate = True, self.d, hora * HORA_MS + 60_000
        try:
            abertos, onde = self.abertos(), [(c, m) for m in self.moedas() for c in TAXAS if m in MERCADOS[c]]
            de = lambda c, m: min([ate - JANELA * HORA_MS, *(x["contado"] for x in abertos if x["moeda"] == m and c in (x["compra"], x["venda"]))])
            taxas = dict(zip(onde, await asyncio.gather(*(self.tentar(self.p.funding(c, m, de(c, m))) for c, m in onde))))
            faltou = False
            for x in abertos:
                tc, tv, (lc, lv) = taxas.get((x["compra"], x["moeda"])), taxas.get((x["venda"], x["moeda"])), await self.livros(x)
                if None in (tc, tv, lc, lv):
                    faltou = True
                    if ate - x["contado"] > self.CALADA * HORA_MS:
                        self.fechar(x, "calada")
                    continue
                self.ver(x, lc, lv)
                self.somar(x, tc, tv, ate)
                x["por_dia"] = (soma(tv, ate) - soma(tc, ate)) / 7
                porque = "acabou" if x["por_dia"] <= 0 else "prazo" if ate - x["t"] >= PRAZO * DIA_MS else "subiu" if self.subiu(x) else ""
                if porque:
                    self.fechar(x, porque, lc, lv)
                else:
                    self.contas(x)
            if d["ligado"]:
                await self.abrir(taxas, ate)
            self.erro = ""
            if faltou and self.tentou < self.INSISTE:
                self.tentou, self.espera = self.tentou + 1, self.agora() + 300
                self.erro = "Falta a resposta de uma corretora. Vou tentando."
            else:
                self.tentou, self.espera, d["ronda"] = 0, 0.0, hora
            self.visto = self.agora()
            self.k.gravar()
        finally:
            self.a_ver = False

    async def marcar(self):
        for x in self.abertos():
            lc, lv = await self.livros(x)
            if not lc or not lv:
                continue
            self.ver(x, lc, lv)
            if self.subiu(x):  # a perna vendida está a ficar sem margem: não se espera pela próxima ronda
                ate = int(self.agora() * 1000)
                tc, tv = await asyncio.gather(*(self.tentar(self.p.funding(x[q], x["moeda"], x["contado"])) for q in ("compra", "venda")))
                if tc is not None and tv is not None:
                    self.somar(x, tc, tv, ate)
                    self.fechar(x, "subiu", lc, lv)
                    self.k.gravar()
                    continue
            self.contas(x)
        self.visto = self.agora()

    # ---------- Abrir, ver e fechar ----------
    async def abrir(self, taxas, ate):
        tem, quais = {x["moeda"] for x in self.abertos()}, []
        for m in self.moedas():
            s = {c: soma(taxas[c, m], ate) for c in TAXAS if taxas.get((c, m))}
            if m not in tem and len(s) > 1:
                compra, venda = min(s, key=s.get), max(s, key=s.get)
                if s[venda] - s[compra] >= ENTRA:
                    quais.append((s[venda] - s[compra], m, compra, venda))
        for dif, m, compra, venda in sorted(quais, reverse=True):
            if len(self.abertos()) >= LUGARES:
                return
            x = {"moeda": m, "compra": compra, "venda": venda}
            lc, lv = await self.livros(x)
            if not lc or not lv or abs(meio(lc) / meio(lv) - 1) >= PERTO:
                continue
            qtd = self.total() * POR_PERNA / meio(lv)
            pc, pv = executar(lc["vendas"], qtd), executar(lv["compras"], qtd)
            if not pc or not pv:
                continue
            x.update(id=f"p{ate // HORA_MS}-{m}", t=int(self.agora() * 1000), contado=max(ate, int(self.agora() * 1000)), qtd=qtd, valor=qtd * pv, preco={"compra": pc, "venda": pv}, agora={"compra": meio(lc), "venda": meio(lv)},
                     comissao=qtd * (pc * TAXAS[compra] + pv * TAXAS[venda]), funding={"compra": 0.0, "venda": 0.0}, por_dia=dif / 7, estado="aberto")
            self.contas(x)
            self.d["pares"].append(x)
            log.info("pares: %s vendida na %s e comprada na %s, diferença de %.2f %% em sete dias", m, venda, compra, dif * 100)

    @staticmethod
    def ver(x, lc, lv):
        x["agora"] = {"compra": meio(lc), "venda": meio(lv)}

    @staticmethod
    def subiu(x):
        return x["agora"]["venda"] >= x["preco"]["venda"] * (1 + SUBIU)

    @staticmethod
    def somar(x, tc, tv, ate):
        """Junta o funding que cada perna pagou ou recebeu desde a última vez que se contou"""
        for q, ts, sinal in (("compra", tc, -1), ("venda", tv, 1)):
            x["funding"][q] += sinal * sum(t for quando, t in ts if x["contado"] < quando <= ate) * x["qtd"] * x["agora"][q]
        x["contado"] = max(x["contado"], ate)  # uma ronda repetida não volta atrás, ao que se cobrou antes de abrir

    @staticmethod
    def contas(x):
        """O ganho até agora: as duas pernas, o funding e as comissões"""
        p, a = x["preco"], x["agora"]
        x["ganho"] = x["qtd"] * ((a["compra"] - p["compra"]) + (p["venda"] - a["venda"])) + sum(x["funding"].values()) - x["comissao"]

    def fechar(self, x, porque, lc=None, lv=None):
        if lc and lv:  # vende a que comprou e compra a que vendeu, com o que está nos livros
            x["agora"] = {"compra": executar(lc["compras"], x["qtd"]) or x["agora"]["compra"], "venda": executar(lv["vendas"], x["qtd"]) or x["agora"]["venda"]}
        x["comissao"] += x["qtd"] * sum(x["agora"][q] * TAXAS[x[q]] for q in ("compra", "venda"))
        self.contas(x)
        x.update(estado="fechado", fim=int(self.agora() * 1000), porque=porque)
        log.info("pares: fechei %s (%s) com %+.2f $", x["moeda"], porque, x["ganho"])

    # ---------- O que a app pede ----------
    def mudar(self, j):
        if "ligado" in j and bool(j["ligado"]) != self.d["ligado"]:
            self.d["ligado"], self.d["desde"], self.espera = bool(j["ligado"]), self.d["desde"] or int(self.agora() * 1000), 0.0
            if self.d["ligado"]:  # vê já, sem esperar pelas próximas cobranças
                self.d["ronda"] = min(self.d["ronda"], self.ultima() - 8)
            self.k.gravar()
        self.acorda.set()

    async def recomecar(self, capital):
        async with self.trinco:
            ligado = self.d["ligado"]
            self.k.recomecar({"capital": float(capital), "ligado": ligado, "desde": int(self.agora() * 1000) if ligado else 0})
            self.erro, self.tentou, self.espera = "", 0, 0.0
        self.acorda.set()

    def resumo(self):
        d, fechados = self.d, [x for x in self.d["pares"] if x["estado"] == "fechado"]
        return {**{k: d[k] for k in ("ligado", "desde", "capital")}, "total": self.total(), "a_ver": self.a_ver or (d["ligado"] and not self.espera and d["ronda"] < self.ultima()), "erro": self.erro, "proxima": (self.ultima() + 8) * HORA_MS + self.ATRASO * 1000, "lugares": LUGARES,
                "abertos": sorted(self.abertos(), key=lambda x: -x["por_dia"]), "fechados": sorted(fechados, key=lambda x: -x["fim"])[:50],
                "contas": {"fechados": len(fechados), "ganhos": sum(x["ganho"] > 0 for x in fechados), "ganho": sum(x["ganho"] for x in fechados)}}
