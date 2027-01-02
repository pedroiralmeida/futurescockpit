"""O bot também vende as moedas a descoberto antes dos grandes desbloqueios. Só com dinheiro a fingir.

Muitas moedas têm datas marcadas em que saem de uma vez as da equipa, dos investidores ou dos prémios. Nos dias antes, o preço costuma cair mais do que o das outras.

  vende    sete dias antes, a descoberto, as moedas em que vão sair pelo menos 10 % das que já há, na primeira das três corretoras (Aster, Hyperliquid, Kraken) que as tenha: 5 % da conta
           em cada uma. Na mesma corretora compra o mesmo valor de Bitcoin: assim só conta o que a moeda cair a mais do que o mercado.
  fecha    as duas coisas no próprio dia, às 00:00 UTC, ou antes se a moeda subir 50 %.

As datas estão em dados/desbloqueios.json (ferramentas/desbloqueios.py refaz a lista). A conta é a mesma das apostas nos pumps, como nas retiradas (ver retiradas.py).

A regra foi provada com 118 desbloqueios de 58 moedas, de novembro de 2022 a dezembro de 2026: 6 % por caso, já com custos e funding, ganho em sete de cada dez, e positivo em todos os
anos. As mesmas moedas noutros dias quase não davam nada, com desbloqueios mais pequenos dá menos, e depois do dia já não há nada a ganhar. Medir o tamanho de outras maneiras dá o mesmo.
Sem a Bitcoin perdia-se quando tudo subia. Mudar um número é mudar a estratégia.
"""
import asyncio
import json
import logging
from pathlib import Path

from aster import HORA_MS
from precos import executar, meio
from retiradas import ESPERA, LARGO, MAXIMO, ONDE, SUBIU, TAXAS, Retiradas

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

    def __init__(self, pasta, sitios, bot, datas=None, **mais):
        super().__init__(pasta, None, sitios, bot, **mais)
        self.datas, self.onde, self.visto = ler_datas() if datas is None else datas, {}, 0

    async def volta(self):
        if not (self.anda() or self.abertas()):
            self.erro = ""
            return
        async with self.trinco:
            await self.acompanhar()
            if self.anda():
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
            fora = self.bot.ocupada(moeda) or (f"já havia {MAXIMO} vendidas" if len(self.abertas()) >= MAXIMO else await self.abrir(nome, dia, moeda, parte))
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
        falhou, havia = False, False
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
            # Daqui para baixo não se espera por ninguém: o dinheiro que se vê livre é o que se usa
            if not self.anda():  # desligou-se enquanto elas respondiam
                return None
            valor, ocupada = self.tamanho(self.bot.saldo()["total"], 2), self.bot.ocupada(moeda)
            if ocupada or not valor:
                return ocupada or "não havia dinheiro livre"
            q, qb = valor / meio(l), valor / meio(b)
            px, pb, volta, volta_b = executar(l["compras"], q), executar(b["vendas"], qb), executar(l["vendas"], q), executar(b["compras"], qb)
            if not (px and pb and volta and volta_b):
                continue
            x = {"id": nome, "moeda": moeda, "onde": c, "dia": dia, "parte": parte, "t": self.ms(), "contado": self.ms(), "qtd": q, "valor": q * px, "preco": px, "agora": meio(l),
                 "btc": {"qtd": qb, "preco": pb, "agora": meio(b)}, "comissao": (q * px + qb * pb) * TAXAS[c], "funding": 0.0, "estado": "aberta"}
            self.acertar(x, volta, volta_b)
            self.d["vendas"].append(x)
            self.bot.disse(f"Vendi a descoberto a {moeda}, contra a Bitcoin: daqui a {dia - self.ms() // DIA_MS} dias saem {parte * 100:.0f} % das que há.")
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
            subiu, a_mao = px >= x["preco"] * (1 + SUBIU), x.get("a_sair")
            if (acabou or a_mao) and not subiu and self.cedo():
                continue
            contou = agora - x["contado"] < CONTAR and not (acabou or subiu or a_mao) or await self.contar(x, agora, px, pb)
            self.acertar(x, px, pb)
            # O funding que falta ainda pode vir: tenta-se durante uma hora, ou dez minutos se foi pedido na app
            if subiu or (acabou or a_mao) and (contou or agora >= (a_mao + ESPERA if a_mao else x["dia"] * DIA_MS + HORA_MS)):
                self.acabar(x, "subiu" if subiu else "à mão" if a_mao else "dia", px, pb)

    async def contar(self, x, agora, px, pb):
        """O funding dos dois lados, a partir do último que se contou em cada um: o que aparecer atrasado conta-se na vez seguinte. Quem vendeu recebe a taxa, e quem comprou paga-a."""
        de = x.get("pago") or [x["contado"]] * 2
        fm, fb = await asyncio.gather(*(self.tentar(self.s.funding(x["onde"], m, t, agora)) for m, t in zip((x["moeda"], "BTC"), de)))
        if fm is False or fb is False:
            return False
        x["funding"] += sum(t for _, t in fm) * x["qtd"] * px - sum(t for _, t in fb) * x["btc"]["qtd"] * pb
        x["pago"], x["contado"] = [max([d, *(q for q, _ in f)]) for d, f in zip(de, (fm, fb))], agora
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
