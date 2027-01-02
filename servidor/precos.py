"""Os livros de ordens e o funding já cobrado na Aster, na Hyperliquid e na Kraken: o que elas dizem a toda a gente, sem conta. É com isto que o bot vende a descoberto, a
fingir (retiradas.py e desbloqueios.py). Os preços e as quantidades são sempre por uma moeda.
"""
import asyncio
from datetime import datetime

from corretoras import MERCADOS, REDE, Erro


class Sitios:
    def __init__(self, http, aster):
        self.http, self.aster, self.vagas = http, aster, asyncio.Semaphore(4)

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

    async def na_aster(self, moeda):
        return next(((s, r["e"]) for s, r in (await self.aster.regras()).items() if r["moeda"] == moeda and r["aberto"]), None)

    async def tem(self, c, moeda):
        return bool(await self.na_aster(moeda)) if c == "aster" else moeda in MERCADOS[c]

    async def livro(self, c, moeda):
        """{compras, vendas}: [(preço, quantidade)], a melhor primeiro"""
        if c == "aster":
            s, e = await self.na_aster(moeda) or (None, 1)
            if not s:
                raise Erro(f"A Aster já não tem a {moeda}.")
            l = await self.aster.livro(s)
            lados = l["compras"], l["vendas"]
        else:
            s, e = MERCADOS[c][moeda]["s"], MERCADOS[c][moeda].get("e", 1)
            if c == "kraken":
                j = (await self.pedir("https://futures.kraken.com/derivatives/api/v3/orderbook", symbol=s))["orderBook"]
                lados = j["bids"], j["asks"]
            else:
                j = (await self.pedir("https://api.hyperliquid.xyz/info", {"type": "l2Book", "coin": s}))["levels"]
                lados = ([(x["px"], x["sz"]) for x in lado] for lado in j)
        compras, vendas = (sorted((float(p) / e, float(q) * e) for p, q in lado) for lado in lados)
        if not compras or not vendas:
            raise Erro(f"Não há ordens de {moeda}.")
        return {"compras": compras[::-1], "vendas": vendas}

    async def funding(self, c, moeda, de, ate):
        """[(quando, taxa)] do que se cobrou depois de 'de' e até 'ate' (em ms). Positiva: quem comprou paga a quem vendeu."""
        if c == "aster":
            s = await self.na_aster(moeda)
            return [(t, x) for t, x in await self.aster.funding(s[0], de + 1, ate)] if s else []
        s, v = MERCADOS[c][moeda]["s"], []
        if c == "kraken":  # dá sempre o ano inteiro
            j = (await self.pedir("https://futures.kraken.com/derivatives/api/v3/historical-funding-rates", symbol=s))["rates"]
            v = [(datetime.fromisoformat(x["timestamp"].replace("Z", "+00:00")).timestamp() * 1000, x["relativeFundingRate"]) for x in j]
        else:  # quinhentas de cada vez, a partir das mais antigas
            a = de
            while True:
                j = await self.pedir("https://api.hyperliquid.xyz/info", {"type": "fundingHistory", "coin": s, "startTime": int(a)})
                v += [(x["time"], x["fundingRate"]) for x in j]
                if len(j) < 500:
                    break
                a = j[-1]["time"] + 1
        return sorted((int(t), float(x)) for t, x in v if de < t <= ate)


def executar(ordens, qtd):
    """O preço médio de comprar ou vender esta quantidade no livro, ou None se não houver ordens que cheguem"""
    falta, valor = qtd, 0.0
    for p, q in ordens:
        x = min(q, falta)
        valor, falta = valor + x * p, falta - x
        if falta <= qtd * 1e-9:
            return valor / qtd
    return None


def subiu(livro, entrada, quanto):
    """A moeda subiu mesmo? Vê-se pelo que já há quem ofereça por ela, e não pelo que custa comprá-la: num livro com pouca gente, quem vende às vezes sai todo por uns minutos, e comprar
    custa mais 80 % sem ela ter subido. Aconteceu na Kraken, à DENT e à TRU, a 17 de abril de 2026."""
    return bool(livro) and livro["compras"][0][0] >= entrada * (1 + quanto)


def meio(livro):
    return (livro["compras"][0][0] + livro["vendas"][0][0]) / 2
