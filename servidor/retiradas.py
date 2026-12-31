"""Vender a descoberto as moedas que a Binance anuncia que vai retirar, com dinheiro a fingir.

Quando a Binance diz que vai deixar de ter uma moeda, nos futuros ou à vista, o preço cai logo, e continua a cair nas horas seguintes: quem a tem lá tem de sair.

  vende    dez minutos depois do anúncio, as que houver na Aster, na Hyperliquid ou na Kraken: 5 % da conta em cada uma, sem alavancagem.
  compra   seis horas depois, ou antes se o preço subir 50 %.

Os dez minutos são de propósito. Nos primeiros há moedas que disparam antes de cair (a LEVER, a ALPHA e a FLM, em 2025, subiram mais de 50 %): esperar tira pouco ao ganho, e o preço
sobe muito menos contra quem vendeu. Ao fim de uma hora já só sobra metade. O dinheiro é à parte do das apostas nos pumps, e também é a fingir.

A regra foi provada com os anúncios de outubro de 2024 a dezembro de 2026, minuto a minuto: 98 moedas em 40 dias, 10 % por moeda já com custos, e ganho em três de cada quatro; as mesmas
moedas noutros dias não davam nada. Com os preços da própria Aster e da própria Kraken foram 64 moedas e 8 %. Nos anúncios mais antigos, de 2022 a setembro de 2024 (39 moedas), não ganhou
nem perdeu: é uma coisa dos últimos dois anos, e pode acabar. Os anúncios da OKX e da KuCoin não têm este efeito, nem a etiqueta de vigia da Binance. Mudar um número é mudar a estratégia.
"""
import asyncio
import json
import logging
import re
import time
from pathlib import Path

from aster import HORA_MS, Caderno, separar
from corretoras import MERCADOS, REDE, Erro
from pares import executar, meio

log = logging.getLogger("cockpit")
PARTE, MAXIMO = 0.05, 10  # a parte da conta em cada moeda, e quantas ao mesmo tempo
ESPERA, TARDE = 10 * 60_000, 30 * 60_000  # quanto se espera depois de um anúncio, e até quando ele vale (em ms)
FICA, REPETE = 6 * HORA_MS, 240 * HORA_MS  # quanto tempo se fica vendido, e quanto passa até se poder vender outra vez a mesma moeda
SUBIU, LARGO = 0.50, 0.05  # a subida que faz fechar antes; e a partir de que distância entre a compra e a venda não se entra
ONDE = ("aster", "hyperliquid", "kraken")  # por esta ordem: na Aster estão quase todas
TAXAS = {"aster": 0.0004, "hyperliquid": 0.00045, "kraken": 0.0005}  # ordens a mercado, no escalão de entrada (as mesmas de js/corretoras.js)
NUNCA = {"BTC", "ETH", "BNB", "SOL", "XRP", "USDC", "USDT"}  # se aparecerem num anúncio destes, foi o texto que se leu mal
VAZIO = {"ligado": False, "desde": 0, "capital": 1000.0, "vistos": [], "espera": [], "anuncios": [], "vendas": []}


def quais(titulo, texto=""):
    """As moedas que este anúncio retira, ou None se não for dos que contam. Não contam os da margem, dos empréstimos, dos pares à vista de uma moeda que fica, dos futuros que se
    pagam em moedas (COIN-M) e dos de ações (TradFi). Nos futuros, os nomes podem vir só no texto."""
    if m := re.match(r"Binance Will Delist (.+?) on \d{4}-", titulo):
        nomes = re.findall(r"\b[A-Z0-9]{1,15}\b", m[1])
    elif titulo.startswith("Binance Futures Will Delist") and "TradFi" not in titulo and ("COIN-M" not in titulo or "USDⓈ-M" in titulo):
        nomes = re.findall(r"\b([A-Z0-9]{1,20})USDT\b", f"{titulo} {texto}")
    else:
        return None
    return [m for m in dict.fromkeys(separar(x)[0] for x in nomes) if m not in NUNCA]


class Anuncios:
    """O que a Binance anuncia a toda a gente, na página de retiradas dela"""
    BASE = "https://www.binance.com/bapi/composite/v1/public/cms/article"

    def __init__(self, http):
        self.http = http

    async def pedir(self, rota, **p):
        async with self.http.get(f"{self.BASE}/{rota}/query", params=p, headers={"User-Agent": "Mozilla/5.0"}) as r:
            j = await r.json(content_type=None) if r.status == 200 else None
        if not isinstance(j, dict) or not j.get("data"):
            raise Erro(f"A Binance não deu os anúncios (erro {r.status}).")
        return j["data"]

    async def lista(self):
        """[(código, título, quando)] dos últimos"""
        d = await self.pedir("list", type="1", catalogId="161", pageNo="1", pageSize="20")
        return [(x["code"], x["title"], int(x["releaseDate"])) for c in d["catalogs"] for x in c["articles"]]

    async def texto(self, codigo):
        """As palavras do anúncio. Vem como uma árvore, e cada bocado de texto é uma folha."""
        def folhas(n):
            if isinstance(n, dict):
                yield from ([n["text"]] if isinstance(n.get("text"), str) else [])
                n = list(n.values())
            for x in n if isinstance(n, list) else []:
                yield from folhas(x)
        corpo = (await self.pedir("detail", articleCode=codigo)).get("body") or ""
        try:
            return " ".join(folhas(json.loads(corpo)))
        except ValueError:
            return corpo


class Sitios:
    """Os livros e o funding das três corretoras, com os preços sempre por uma moeda"""

    def __init__(self, aster, precos):
        self.aster, self.precos = aster, precos

    async def na_aster(self, moeda):
        return next(((s, r["e"]) for s, r in (await self.aster.regras()).items() if r["moeda"] == moeda and r["aberto"]), None)

    async def tem(self, c, moeda):
        return bool(await self.na_aster(moeda)) if c == "aster" else moeda in MERCADOS[c]

    async def livro(self, c, moeda):
        if c != "aster":
            return await self.precos.livro(c, moeda)
        s, e = await self.na_aster(moeda) or (None, 1)
        if not s:
            raise Erro(f"A Aster já não tem a {moeda}.")
        l = {q: [(p / e, n * e) for p, n in v] for q, v in (await self.aster.livro(s)).items()}
        if not l["compras"] or not l["vendas"]:
            raise Erro(f"Não há ordens de {moeda}.")
        return l

    async def funding(self, c, moeda, de, ate):
        """[(quando, taxa)] do que se cobrou entre os dois instantes. Positiva: quem vendeu recebe."""
        if c == "aster":
            s = await self.na_aster(moeda)
            return [(t, x) for t, x in await self.aster.funding(s[0], de + 1, ate)] if s else []
        return [(t, x) for t, x in await self.precos.funding(c, moeda, de) if t <= ate]


class Retiradas:
    FICHEIRO = "retiradas.json"
    PASSO, PERGUNTA = 10, 30  # segundos entre voltas, e entre duas perguntas à Binance
    CALADA = 24  # horas sem conseguir ver o preço, depois da hora de fechar, até se dar por fechada ao último que se viu

    def __init__(self, pasta, anuncios, sitios, agora=time.time, avisar=None):
        self.k = Caderno(Path(pasta) / self.FICHEIRO, VAZIO)
        self.a, self.s, self.agora, self.avisar = anuncios, sitios, agora, avisar
        self.trinco, self.acorda, self.erro, self.perguntou = asyncio.Lock(), asyncio.Event(), "", 0.0

    @property
    def d(self):
        return self.k.d

    def ms(self):
        return int(self.agora() * 1000)

    def abertas(self):
        return [x for x in self.d["vendas"] if x["estado"] == "aberta"]

    def total(self):
        return self.d["capital"] + sum(x["ganho"] for x in self.d["vendas"])

    # ---------- As voltas ----------
    async def andar(self):
        while True:
            try:
                await self.volta()
            except (Erro, *REDE) as e:
                self.erro = str(e) or "Não houve resposta a tempo."
                log.warning("%s: %s", type(self).__name__.lower(), self.erro)
            except Exception:
                self.erro = "Houve um erro inesperado. Os detalhes estão no registo do servidor."
                log.exception("%s", type(self).__name__.lower())
            self.acorda.clear()
            try:
                await asyncio.wait_for(self.acorda.wait(), self.PASSO)
            except asyncio.TimeoutError:
                pass

    async def volta(self):
        if not self.d["desde"] or not (self.d["ligado"] or self.abertas()):
            return
        async with self.trinco:
            await self.acompanhar()  # primeiro o que já se viu: não depende de a Binance responder
            if self.d["ligado"]:
                await self.vender()
                if self.agora() - self.perguntou >= self.PERGUNTA:
                    self.perguntou = self.agora()
                    await self.ver_anuncios()
                    self.erro = ""

    async def ver_anuncios(self):
        d, novos, falta = self.d, [x for x in await self.a.lista() if x[0] not in self.d["vistos"]], False
        for codigo, titulo, quando in sorted(novos, key=lambda x: x[2]):
            moedas = quais(titulo)
            if moedas is not None and self.ms() - quando <= TARDE:
                texto = await self.tentar(self.a.texto(codigo)) if titulo.startswith("Binance Futures") else ""
                if texto is False:  # fica por ver, e tenta-se outra vez na próxima pergunta
                    falta = True
                    continue
                if (moedas := quais(titulo, texto)) and d["ligado"]:
                    d["espera"].append({"t": quando, "titulo": titulo, "moedas": moedas, "faltam": moedas, "vendidas": [], "fora": {}})
                    log.info("retiradas: %s: %s", titulo, moedas)
                    if self.avisar:
                        self.avisar(f"A Binance vai retirar {juntar(moedas)}.")
            d["vistos"] = [*d["vistos"][-199:], codigo]
        if novos:
            self.k.gravar()
        if falta:
            raise Erro("A Binance não deu o texto de um anúncio. Vou tentando.")

    async def tentar(self, pedido, falha=False):
        """O que se pediu, ou False se não o derem agora"""
        try:
            return await pedido
        except (*REDE, Erro, KeyError, TypeError, ValueError, IndexError) as e:
            log.info("%s: %s", type(self).__name__.lower(), e or type(e).__name__)
            return falha

    # ---------- Vender, acompanhar e comprar de volta ----------
    async def vender(self):
        """Os anúncios que já fizeram dez minutos. Uma moeda que ficou por vender porque uma corretora não respondeu tenta-se outra vez, até o anúncio deixar de valer."""
        for a in [a for a in self.d["espera"] if self.ms() - a["t"] >= ESPERA]:
            if self.ms() - a["t"] <= TARDE:
                a["faltam"] = await self.vender_estas(a)
            else:
                a["fora"].update(dict.fromkeys(a["faltam"], "não houve resposta a tempo"))
                a["faltam"] = []
            if not a["faltam"] and a in self.d["espera"]:
                self.d["espera"].remove(a)
                self.d["anuncios"] = [*self.d["anuncios"][-19:], a]
                log.info("retiradas: %s: vendi %s", a["titulo"], a["vendidas"] or "nada")
            self.k.gravar()

    async def vender_estas(self, a):
        """Vende cada moeda na primeira das três que a tenha com um livro que sirva. Devolve as que ficam para a próxima volta."""
        async def livro(c, m):
            return await self.s.livro(c, m) if await self.s.tem(c, m) else None
        livros = await asyncio.gather(*(self.tentar(livro(c, m)) for m in a["faltam"] for c in ONDE))
        if a not in self.d["espera"]:  # desligou-se enquanto elas respondiam
            return []
        tem, parte, faltam = {x["moeda"] for x in self.d["vendas"] if x["estado"] == "aberta" or self.ms() - x["t"] < REPETE}, self.total() * PARTE, []
        for i, m in enumerate(a["faltam"]):
            nela = livros[i * len(ONDE):][:len(ONDE)]
            if m in tem or len(self.abertas()) >= MAXIMO:
                a["fora"][m] = "já a tinha vendido há pouco" if m in tem else f"já havia {MAXIMO} vendidas"
                continue
            for c, l in zip(ONDE, nela):
                if not l or l["vendas"][0][0] / l["compras"][0][0] - 1 > LARGO:
                    continue
                qtd = parte / meio(l)
                px = executar(l["compras"], qtd)
                if not px or not executar(l["vendas"], qtd):
                    continue
                x = {"id": f"r{a['t'] // 60000}-{m}", "moeda": m, "onde": c, "t": self.ms(), "contado": self.ms(), "qtd": qtd, "valor": qtd * px, "preco": px, "agora": meio(l),
                     "comissao": qtd * px * TAXAS[c], "funding": 0.0, "estado": "aberta"}
                self.contas(x, executar(l["vendas"], qtd))
                self.d["vendas"].append(x)
                a["vendidas"].append(m)
                break
            else:
                if False in nela:
                    faltam.append(m)
                else:
                    a["fora"][m] = "não havia ordens que chegassem" if any(nela) else "não está em nenhuma das três"
        return faltam

    async def acompanhar(self):
        for x in self.abertas():
            l, agora = await self.tentar(self.s.livro(x["onde"], x["moeda"])), self.ms()
            px = l and executar(l["vendas"], x["qtd"])
            if px:
                x["agora"] = meio(l)
                self.contas(x, px)
            acabou = agora - x["t"] >= FICA
            if px and (acabou or px >= x["preco"] * (1 + SUBIU)):
                f = await self.tentar(self.s.funding(x["onde"], x["moeda"], x["contado"], agora))
                if f is False and agora - x["t"] < FICA + HORA_MS and not px >= x["preco"] * (1 + SUBIU):
                    continue  # o funding destas seis horas ainda pode vir: tenta-se durante uma hora
                x["funding"] += sum(t for _, t in f or []) * x["qtd"] * px
                x["contado"] = agora
                self.fechar(x, "horas" if acabou else "subiu", px)
            elif acabou and agora - x["t"] >= FICA + self.CALADA * HORA_MS:
                self.fechar(x, "calada", x["fecho"])

    @staticmethod
    def contas(x, px):
        """O ganho até agora, se se comprasse já de volta a este preço"""
        x["fecho"] = px
        x["ganho"] = x["qtd"] * (x["preco"] - px) + x["funding"] - x["comissao"]

    def fechar(self, x, porque, px):
        x["comissao"] += x["qtd"] * px * TAXAS[x["onde"]]
        self.contas(x, px)
        self.arrumar(x, porque)

    def arrumar(self, x, porque):
        x.update(estado="fechada", fim=self.ms(), porque=porque)
        self.k.gravar()
        log.info("%s: comprei de volta %s (%s) com %+.2f $", type(self).__name__.lower(), x["moeda"], porque, x["ganho"])
        if self.avisar:
            self.avisar(f"Comprei de volta a {x['moeda']}, a fingir: {x['ganho'] / x['valor'] * 100:+.1f} %.".replace("-", "−").replace(".", ",", 1))

    # ---------- O que a app pede ----------
    def mudar(self, j):
        if "ligado" in j and bool(j["ligado"]) != self.d["ligado"]:
            self.d["ligado"], self.d["desde"], self.d["espera"], self.perguntou = bool(j["ligado"]), self.d["desde"] or self.ms(), [], 0.0
            self.erro = ""
            self.k.gravar()
        self.acorda.set()

    async def recomecar(self, capital):
        async with self.trinco:
            ligado, vistos = self.d["ligado"], self.d["vistos"]
            self.k.recomecar({"capital": float(capital), "ligado": ligado, "desde": self.ms() if ligado else 0, "vistos": vistos})  # os anúncios já vistos não voltam a contar
            self.erro = ""
        self.acorda.set()

    def resumo(self):
        d, fechadas = self.d, [x for x in self.d["vendas"] if x["estado"] == "fechada"]
        return {**{k: d[k] for k in ("ligado", "desde", "capital")}, "total": self.total(), "erro": self.erro, "fica": FICA, "espera": [{**a, "as": a["t"] + ESPERA} for a in d["espera"]],
                "abertas": self.abertas(), "fechadas": sorted(fechadas, key=lambda x: -x["fim"])[:50], "anuncios": d["anuncios"][::-1][:5],
                "contas": {"fechadas": len(fechadas), "ganhas": sum(x["ganho"] > 0 for x in fechadas), "ganho": sum(x["ganho"] for x in fechadas)}}


def juntar(nomes):
    """a GUA, a LYN e a PNUT"""
    l = [f"a {x}" for x in nomes]
    return l[0] if len(l) == 1 else f"{', '.join(l[:-1])} e {l[-1]}"
