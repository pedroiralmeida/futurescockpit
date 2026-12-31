"""Vender as moedas antes dos grandes desbloqueios, com dinheiro a fingir.

Muitas moedas têm datas marcadas em que saem de uma vez as da equipa, dos investidores ou dos prémios. Nos dias antes, o preço costuma cair mais do que o das outras.

  vende    sete dias antes, a descoberto, as moedas em que vão sair pelo menos 10 % das que já há, na primeira das três corretoras (Aster, Hyperliquid, Kraken) que as tenha: 5 % da conta
           em cada uma. Na mesma corretora compra o mesmo valor de Bitcoin: assim só conta o que a moeda cair a mais do que o mercado.
  fecha    as duas coisas no próprio dia, às 00:00 UTC, ou antes se a moeda subir 50 %.

As datas estão em dados/desbloqueios.json (ferramentas/desbloqueios.py refaz a lista). O dinheiro é à parte do das apostas nos pumps.

A regra foi provada com 118 desbloqueios de 58 moedas, de novembro de 2022 a dezembro de 2026: 6 % por caso, já com custos e funding, ganho em sete de cada dez, e positivo em todos os
anos. As mesmas moedas noutros dias quase não davam nada, com desbloqueios mais pequenos dá menos, e depois do dia já não há nada a ganhar. Medir o tamanho de outras maneiras dá o mesmo.
Sem a Bitcoin perdia-se quando tudo subia. Mudar um número é mudar a estratégia.
"""
import asyncio
import json
import logging
from pathlib import Path

from aster import HORA_MS
from pares import executar, meio
from retiradas import LARGO, MAXIMO, ONDE, PARTE, SUBIU, TAXAS, Retiradas

log = logging.getLogger("cockpit")
DIA_MS = 24 * HORA_MS
ANTES, MINIMO = 7, 5  # quantos dias antes se vende; e se o servidor esteve em baixo, até quantos ainda vale a pena
CONTAR, VER = 4 * HORA_MS, 60 * 60_000  # de quanto em quanto tempo se conta o funding, e se vê onde há as próximas (em ms)
LONGE = 60  # até quantos dias à frente se mostram
DATAS = Path(__file__).resolve().parent.parent / "dados" / "desbloqueios.json"


def ler_datas(f=DATAS):
    """[(dia, moeda, parte)], por ordem; sem o ficheiro, nada"""
    try:
        return [tuple(x) for x in json.loads(Path(f).read_text("utf-8"))["datas"]]
    except (OSError, ValueError, KeyError) as e:
        log.error("desbloqueios: não consigo ler as datas (%s)", e)
        return []


class Desbloqueios(Retiradas):
    FICHEIRO, PASSO = "desbloqueios.json", 60

    def __init__(self, pasta, sitios, datas=None, **mais):
        super().__init__(pasta, None, sitios, **mais)
        self.datas, self.onde, self.visto = ler_datas() if datas is None else datas, {}, 0

    async def volta(self):
        if not self.d["desde"] or not (self.d["ligado"] or self.abertas()):
            return
        async with self.trinco:
            await self.acompanhar()
            if self.d["ligado"]:
                await self.ver_onde()
                await self.vender()
            self.erro = ""

    async def ver_onde(self):
        """Em que corretoras há as próximas moedas"""
        if self.ms() - self.visto < VER:
            return
        hoje = self.ms() // DIA_MS
        for m in {m for d, m, _ in self.datas if hoje <= d <= hoje + LONGE}:
            ha = [(c, await self.tentar(self.s.tem(c, m), None)) for c in ONDE]
            if not any(x is None for _, x in ha):
                self.onde[m] = [c for c, x in ha if x]
        self.visto = self.ms()

    async def vender(self):
        hoje, mudou = self.ms() // DIA_MS, False
        for dia, moeda, parte in self.datas:
            nome = f"{moeda}-{dia}"
            if nome in self.d["vistos"] or not MINIMO <= dia - hoje <= ANTES:
                continue
            fora = "já a tinha vendida" if any(x["moeda"] == moeda for x in self.abertas()) else f"já havia {MAXIMO} vendidas" if len(self.abertas()) >= MAXIMO else await self.abrir(nome, dia, moeda, parte)
            if fora is None:  # uma corretora não respondeu: tenta-se outra vez na próxima volta, enquanto faltarem dias que cheguem
                continue
            mudou = True
            self.d["vistos"] = [*self.d["vistos"][-199:], nome]
            self.d["anuncios"] = [*self.d["anuncios"][-19:], {"t": self.ms(), "dia": dia, "moeda": moeda, "parte": parte, "fora": fora}]
            log.info("desbloqueios: %s: %s", nome, fora or "vendida")
            self.k.gravar()
        return mudou

    async def abrir(self, nome, dia, moeda, parte):
        """Vende a moeda e compra a Bitcoin. Devolve porque não deu, "" se deu, ou None se é para tentar outra vez."""
        falhou, havia, valor = False, False, self.total() * PARTE
        for c in ONDE:
            tem = await self.tentar(self.s.tem(c, moeda), None)
            if not tem:
                falhou = falhou or tem is None
                continue
            havia, (l, b) = True, await asyncio.gather(*(self.tentar(self.s.livro(c, m)) for m in (moeda, "BTC")))
            if not l or not b:
                falhou = True
                continue
            if l["vendas"][0][0] / l["compras"][0][0] - 1 > LARGO:
                continue
            q, qb = valor / meio(l), valor / meio(b)
            px, pb, volta, volta_b = executar(l["compras"], q), executar(b["vendas"], qb), executar(l["vendas"], q), executar(b["compras"], qb)
            if not (px and pb and volta and volta_b):
                continue
            if not self.d["ligado"]:  # desligou-se enquanto elas respondiam
                return None
            x = {"id": nome, "moeda": moeda, "onde": c, "dia": dia, "parte": parte, "t": self.ms(), "contado": self.ms(), "qtd": q, "valor": q * px, "preco": px, "agora": meio(l),
                 "btc": {"qtd": qb, "preco": pb, "agora": meio(b)}, "comissao": (q * px + qb * pb) * TAXAS[c], "funding": 0.0, "estado": "aberta"}
            self.acertar(x, volta, volta_b)
            self.d["vendas"].append(x)
            if self.avisar:
                self.avisar(f"Vendi a {moeda}, a fingir: daqui a {dia - self.ms() // DIA_MS} dias saem {parte * 100:.0f} % das que há.")
            return ""
        return None if falhou else "não havia ordens que chegassem" if havia else "não está em nenhuma das três"

    async def acompanhar(self):
        for x in self.abertas():
            l, b = await asyncio.gather(*(self.tentar(self.s.livro(x["onde"], m)) for m in (x["moeda"], "BTC")))
            agora, px, pb = self.ms(), l and executar(l["vendas"], x["qtd"]), b and executar(b["compras"], x["btc"]["qtd"])
            acabou = agora >= x["dia"] * DIA_MS
            if not px or not pb:
                if acabou and agora - x["dia"] * DIA_MS >= self.CALADA * HORA_MS:
                    self.acabar(x, "calada", x["fecho"], x["btc"]["fecho"])
                continue
            x["agora"], x["btc"]["agora"] = meio(l), meio(b)
            subiu = px >= x["preco"] * (1 + SUBIU)
            contou = agora - x["contado"] < CONTAR and not (acabou or subiu) or await self.contar(x, agora, px, pb)
            self.acertar(x, px, pb)
            if subiu or acabou and (contou or agora - x["dia"] * DIA_MS >= HORA_MS):  # o funding ainda pode vir: tenta-se durante uma hora
                self.acabar(x, "subiu" if subiu else "dia", px, pb)

    async def contar(self, x, agora, px, pb):
        """O funding desde a última vez, dos dois lados. Quem vendeu recebe a taxa, e quem comprou paga-a."""
        fm, fb = await asyncio.gather(*(self.tentar(self.s.funding(x["onde"], m, x["contado"], agora)) for m in (x["moeda"], "BTC")))
        if fm is False or fb is False:
            return False
        x["funding"] += sum(t for _, t in fm) * x["qtd"] * px - sum(t for _, t in fb) * x["btc"]["qtd"] * pb
        x["contado"] = agora
        self.k.gravar()
        return True

    @staticmethod
    def acertar(x, px, pb):
        """O ganho até agora, se se fechassem já os dois lados a estes preços"""
        x["fecho"], x["btc"]["fecho"] = px, pb
        x["ganho"] = x["qtd"] * (x["preco"] - px) + x["btc"]["qtd"] * (pb - x["btc"]["preco"]) + x["funding"] - x["comissao"]

    def acabar(self, x, porque, px, pb):
        x["comissao"] += (x["qtd"] * px + x["btc"]["qtd"] * pb) * TAXAS[x["onde"]]
        self.acertar(x, px, pb)
        self.arrumar(x, porque)

    def resumo(self):
        hoje, fora = self.ms() // DIA_MS, {f"{a['moeda']}-{a['dia']}": a["fora"] for a in self.d["anuncios"]}
        r = super().resumo()
        return {**{k: v for k, v in r.items() if k not in ("espera", "anuncios", "fica")}, "antes": ANTES, "marcados": len([1 for d, *_ in self.datas if d >= hoje]),
                "proximos": [{"dia": d, "moeda": m, "parte": p, "fora": fora.get(f"{m}-{d}", "")} for d, m, p in self.datas if hoje < d <= hoje + LONGE and self.onde.get(m) and not any(x["id"] == f"{m}-{d}" for x in self.abertas())][:5]}
