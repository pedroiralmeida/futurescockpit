"""O bot da estratégia dos pumps. Todos os dias às 08:00 UTC faz a lista (ver estrategia.py), prepara as compras e as vendas, executa-as e acompanha o que
está aberto.

  compra   as moedas da família que explodiram desde a véspera: 2 % da conta, ou 1 % nas que já deram muitos pumps. Sem alavancagem.
  vende    metade a +200 % e metade a +500 %, em ordens que ficam logo postas na corretora; e, às 8h, o que estiver abaixo de -50 % ou já tiver 60 dias.
           Em vez de +200 % e +500 % certos, pode ser no primeiro nível de Fibonacci a partir de cada um (ver 'alvos_de').

Ao mesmo tempo, e na mesma conta, vende a descoberto antes dos grandes desbloqueios (desbloqueios.py) e as moedas que a Binance vai retirar (retiradas.py). Cada um tem as regras dele,
e o ficheiro dele. O que têm em comum está aqui: o dinheiro ('saldo'), as moedas que já têm uma posição ('ocupada'), o travão, e o ligar e desligar ('anda').

Com dinheiro a fingir anda sozinho. Com dinheiro verdadeiro não: a lista de cada dia espera sempre que alguém a confirme na app (ver 'pede').

O que está a meio fica escrito antes de cada ordem seguir. Se a resposta se perder, ou a máquina for abaixo, vai-se ver à corretora se ela entrou, e nunca
se manda a mesma duas vezes.
"""
import asyncio
import logging
import math
import time
from decimal import ROUND_DOWN
from pathlib import Path

from aster import HORA_MS, Caderno
from corretoras import REDE, Erro, SemResposta, acertar

log = logging.getLogger("cockpit")
DIA_MS = 24 * HORA_MS
VAZIO = {"ligado": False, "confirmar": False, "desde": 0, "capital": 1000.0, "fresca": 0.02, "gasta": 0.01, "niveis": True, "feita": 0, "lista": None, "plano": None, "a_mao": [], "apostas": [],
         "dias": [], "mov": 0, "maximo": 0.0, "travado": "", "mesmo_assim": False, "notas": [], "vapid": "", "inscritos": []}
FICAM = ("ligado", "confirmar", "fresca", "gasta", "niveis", "vapid", "inscritos")  # o que não se perde ao recomeçar
CAIU = "A conta caiu"  # o princípio da razão do travão que pára tudo, e não só os pumps
PORQUES = {"corte": "corte a −50 %", "prazo": "fez 60 dias", "retirada": "a Aster retirou a moeda", "sumiu": "a posição desapareceu"}
# Níveis de Fibonacci onde há quem venda. Vão muito para lá de 8: medido numa subida pequena, +200 % já anda pelo nível 5 e +500 % pelo 10
NIVEIS = sorted({1.272, 1.414, 1.618, 2, 2.272, 2.414, 2.618, 3, 3.272, 3.414, 3.618, 4, 4.236, 4.272, 4.414, 4.618, 4.764, 6.854, 11.09, 17.944, 29.034} | {round(n + f, 3) for n in range(5, 200) for f in (0, 0.272, 0.414, 0.618, 0.764)})


def encostar(px):
    """Há muitas vendas postas em números redondos (0,2, 0,5, 4) e o preço costuma virar mesmo antes deles. Um alvo que calhe junto a um, ou até 3 % acima,
    passa para 0,3 % antes."""
    casa = 10 ** math.floor(math.log10(px))
    for n in range(10, 0, -1):
        if -0.003 <= px / (n * casa) - 1 <= 0.03:
            return n * casa * 0.997
    return px


def em_pct(x):
    return f"{x * 100:+.0f} %".replace("-", "−")


class Bot:
    HORA = 8
    ALVOS = ((3.0, 0.5, "+200 %"), (6.0, 0.5, "+500 %"))  # vezes o preço da compra, e a parte que se vende
    ANTES, LONGE = 0.005, 1.2  # vende-se meio por cento antes do nível, para ir à frente de quem lá vende; e um nível 20 % mais longe já não serve
    CORTE, PRAZO = 0.5, 59.9  # em dias: uma compra das 8h01 faz 60 dias um minuto depois da lista
    MAXIMO, MINIMO = 1000.0, 5.5  # por aposta, em dólares: mais do que isso já mexe no preço destas moedas, e menos de 5 a Aster não aceita
    TRAVAO = 0.25
    PASSO = 15  # segundos entre voltas
    INSISTE = 12  # vezes que se tenta uma compra que a corretora recusa, de minuto a minuto
    SUMIU = 30  # segundos sem ver uma ordem que lá devia estar, até se pôr outra
    PERDIDA = 600  # segundos sem ver uma posição que ninguém vendeu, até se dar por fechada

    def __init__(self, pasta, corretora, estrategia, agora=time.time, avisar=None):
        self.k = Caderno(Path(pasta) / "bot.json", VAZIO)
        self.c, self.e, self.agora, self.avisar = corretora, estrategia, agora, avisar
        self.trinco, self.acorda = asyncio.Lock(), asyncio.Event()
        self.conta, self.erro, self.falhas, self.espera, self.a_ver, self.juntos = None, "", 0, 0.0, False, []
        self.cortou = 0  # o dia em que já se cortou sem a lista
        self.sem_lista = ""  # porque é que a lista de hoje ainda não está feita: entre duas tentativas passam minutos, e a app tem de o dizer

    @property
    def d(self):
        return self.k.d

    @property
    def a_fingir(self):
        return bool(getattr(self.c, "a_fingir", False))

    @property
    def pede(self):
        """Só a conta a fingir pode andar sem ninguém. Com dinheiro verdadeiro, cada compra e cada venda a mercado é uma decisão de uma pessoa: a lista do
        dia fica à espera de quem a confirme, diga o ficheiro o que disser."""
        return bool(self.d["confirmar"]) or not self.a_fingir

    # ---------- O que os outros dois precisam dele ----------
    def juntar(self, *outros):
        self.juntos = self.c.juntos = [*self.juntos, *outros]

    @property
    def anda(self):
        """Eles só abrem com o bot ligado, com dinheiro a fingir, e se a conta não tiver caído de mais. O outro travão, o de não haver pumps, não é com eles."""
        return self.d["ligado"] and self.a_fingir and not self.d["travado"].startswith(CAIU)

    def saldo(self):
        return self.c.saldo()

    def vendidas(self):
        return {x["moeda"] for j in self.juntos for x in j.abertas()}

    def ocupada(self, moeda):
        """Porque é que não se pode vender esta a descoberto, ou "". Numa conta verdadeira, as duas posições anulavam-se."""
        a_comprar = (self.d["plano"] or {"compras": []})["compras"]
        if any(a["moeda"] == moeda for a in self.abertas()) or any(x["moeda"] == moeda and x["estado"] == "a enviar" for x in a_comprar):
            return "o bot tem-na comprada"
        return "já está vendida" if moeda in self.vendidas() else ""

    def disse(self, texto, empurra=True):
        self.nota(texto, "curta", empurra)
        self.k.gravar()

    # ----------
    def ms(self):
        return int(self.agora() * 1000)

    def horas(self):
        """As últimas 08:00 UTC que já passaram, em horas desde 1970"""
        h = int(self.agora() // 3600)
        return h // 24 * 24 + self.HORA - (24 if h % 24 < self.HORA else 0)

    def abertas(self):
        return [a for a in self.d["apostas"] if a["estado"] == "aberta"]

    def nota(self, texto, tipo="", empurra=False):
        log.info("bot: %s", texto)
        self.d["notas"] = [*self.d["notas"][-199:], {"t": self.ms(), "texto": texto, "tipo": tipo}]
        if empurra and self.avisar:
            self.avisar(texto)

    # ---------- As voltas ----------
    async def andar(self):
        while True:
            try:
                await self.volta()
                self.erro = ""
            except (Erro, *REDE) as e:
                self.erro = str(e) if isinstance(e, Erro) else "A Aster não respondeu a tempo."
                log.warning("bot: %s", self.erro)
            except Exception:
                self.erro = "O bot teve um erro inesperado. Os detalhes estão no registo do servidor."
                log.exception("bot")
            self.acorda.clear()
            try:
                await asyncio.wait_for(self.acorda.wait(), self.PASSO)
            except asyncio.TimeoutError:
                pass

    async def volta(self):
        if not self.d["desde"]:
            return  # ainda ninguém o ligou
        async with self.trinco:
            await self.acompanhar()
            for x in list(self.d["a_mao"]):
                await self.vender(x)
            self.d["a_mao"] = [x for x in self.d["a_mao"] if x["estado"] != "feito"]
        if not self.d["ligado"]:
            return  # parado, não compra nem corta. Os alvos já postos continuam na corretora
        hora = self.horas()
        if self.d["feita"] < hora and self.agora() >= self.espera:
            await self.fazer_plano(hora)
        async with self.trinco:
            await self.executar()

    # ---------- A lista e o plano do dia ----------
    async def fazer_plano(self, hora):
        self.a_ver = True
        try:
            lista = await self.e.lista(hora)
        except Exception as e:  # também os erros que não se esperavam: se a Binance mudar uma resposta, não se lhe pode pedir a lista toda de quinze em quinze segundos
            self.falhas += 1
            self.espera = self.agora() + min(600, 60 * self.falhas)
            porque = (str(e) or "não houve resposta.") if isinstance(e, (Erro, *REDE)) else "a resposta não veio como eu a sei ler."
            self.sem_lista = f"Ainda não tenho a lista de hoje: {porque}"
            if self.falhas == 3:
                self.nota(f"Ainda não consegui fazer a lista de hoje: {porque} Vou continuar a tentar.", "erro", True)
            if self.falhas >= 3 and self.cortou != hora:
                async with self.trinco:  # cortar não depende da Binance: não fica à espera dela. Se também a Aster não responder agora, fica para a tentativa seguinte
                    await self.planear(hora, None)
                self.cortou = hora
            raise
        finally:
            self.a_ver = False
        self.falhas, self.sem_lista, lista["feita"] = 0, "", self.ms()
        async with self.trinco:
            await self.planear(hora, lista)

    async def planear(self, hora, lista):
        """O plano do dia. Sem a lista (None) vê-se só o travão e o que há para vender; as compras fazem-se quando ela vier."""
        antes, d = self.d["plano"], self.d
        await self.arrumar_plano(hora)
        conta = await self.c.conta()
        total, posicoes = conta["saldo"]["total"], {p["moeda"]: p for p in conta["posicoes"]}
        d["maximo"] = max(d["maximo"], total)
        if lista and lista["pumps_30d"]:
            d["mesmo_assim"] = False
        if not d["travado"]:
            if total < d["maximo"] * (1 - self.TRAVAO):
                d["travado"] = f"{CAIU} mais de {self.TRAVAO * 100:.0f} % desde o máximo."
            elif lista and not lista["pumps_30d"] and not d["mesmo_assim"]:
                d["travado"] = "Há um mês que nenhuma moeda da família dobra em três dias: o padrão pode ter acabado."
            if d["travado"]:
                self.nota(f"Travão. {d['travado']} Não {'abro mais nada' if d['travado'].startswith(CAIU) else 'compro mais nenhuma destas'} até o tirares.", "aviso", True)
        vendas, compras, tem, vendidas = [], [], {a["moeda"] for a in self.abertas()}, self.vendidas()
        for a in self.abertas():
            a.pop("sai", None)
            p = posicoes.get(a["moeda"])
            porque = "" if not p else "corte" if p["marca"] <= a["preco"] * self.CORTE else "prazo" if hora * HORA_MS - a["t"] >= self.PRAZO * DIA_MS else ""
            if porque:
                vendas.append({"id": a["id"], "moeda": a["moeda"], "porque": porque, "valor": round(p["qtd"] * p["marca"], 2), "estado": "por fazer", "erro": "", "tentativas": 0})
        for s in [] if d["travado"] or not lista else lista["sinais"]:
            valor = min(self.MAXIMO, total * d["fresca" if s["fresca"] else "gasta"])
            x = {"id": f"b{hora}-{s['moeda']}", "moeda": s["moeda"], "valor": round(valor, 2), "sinal": s, "estado": "por fazer", "erro": "", "tentativas": 0}
            if s["moeda"] in tem or s["moeda"] in vendidas:
                x.update(estado="fora", erro="Já a tens." if s["moeda"] in tem else "Está vendida a descoberto.")
            elif valor < self.MINIMO:
                x.update(estado="fora", erro="A aposta fica abaixo dos 5 $, o mínimo da Aster.")
            compras.append(x)
        ha = [x for x in vendas + compras if x["estado"] == "por fazer"]
        if lista or ha:
            feitas = [x for x in antes["vendas"] if x["estado"] == "feito"] if antes and antes["hora"] == hora else []  # as que já se fizeram hoje, antes de haver lista
            d["plano"] = {"hora": hora, "t": self.ms(), "estado": "nada" if not ha else "a espera" if self.pede else "a executar", "vendas": feitas + vendas, "compras": compras}
            faz = [f"{que} {', '.join(x['moeda'] for x in xs if x in ha)}" for que, xs in (("comprar", compras), ("vender", vendas)) if any(x in ha for x in xs)]
            self.nota(f"{'Lista do dia' if lista else 'Mesmo sem a lista'}: {' e '.join(faz) or 'nada para fazer'}.{' Falta confirmares.' if ha and self.pede else ''}", "lista", bool(ha) and self.pede)
        if lista:
            d["lista"], d["feita"] = lista, hora
            d["dias"] = [*d["dias"][-799:], {"hora": hora, "total": round(total, 4), "abertas": len(tem)}]
        self.k.gravar()

    async def arrumar_plano(self, hora):
        """O plano de ontem dá lugar ao de hoje. Uma compra que ficou a meio pode ter entrado: vê-se antes de o deitar fora."""
        p = self.d["plano"]
        if not p:
            return
        if p["estado"] == "a espera" and p["hora"] < hora:
            p["estado"] = "passou"
            self.nota("A lista de ontem ficou por confirmar: não se fez nada.", "aviso")
        for x in p["compras"]:
            if x["estado"] == "a enviar":
                n = await self.c.negocio(x["id"])
                if n:
                    self.comprada(x, n)
                else:
                    x["estado"] = "falhou"
                    self.nota(f"A compra de {x['moeda']} ficou sem resposta e não a encontro na Aster.", "erro", True)

    def confirmar(self, hora, sem=()):
        """Alguém viu a lista e disse que sim. 'sem': as moedas que tirou dela."""
        p = self.d["plano"]
        if not p or p["hora"] != hora or p["estado"] != "a espera":
            raise Erro("Essa lista já não está à espera. Vê a de hoje.")
        for x in p["vendas"] + p["compras"]:
            if x["moeda"] in sem and x["estado"] == "por fazer":
                x.update(estado="fora", erro="Tiraste-a da lista.")
        p["estado"] = "a executar"
        self.k.gravar()
        self.acorda.set()

    # ---------- Executar ----------
    async def executar(self):
        p = self.d["plano"]
        if not p or p["estado"] != "a executar":
            return
        # Depois de a máquina estar dias em baixo, e enquanto não há a lista de hoje, o que faltava comprar já não vale: o sinal é de outro dia
        compras = p["compras"] if p["hora"] == self.horas() else []
        falta = [x for x in p["vendas"] + compras if x["estado"] in ("por fazer", "a enviar")]
        for x in falta:  # primeiro as vendas, que libertam dinheiro
            await (self.vender(x) if x in p["vendas"] else self.comprar(x))
        if not any(x["estado"] in ("por fazer", "a enviar") for x in falta):
            p["estado"] = "feito"
            self.k.gravar()

    def adiar(self, x, e, desiste=False):
        x["tentativas"] += 1
        x.update(erro=str(e) or "Não respondeu a tempo.", depois=self.agora() + 60)
        if desiste and x["tentativas"] >= self.INSISTE:
            x["estado"] = "falhou"
            self.nota(f"Não consegui comprar {x['moeda']}: {x['erro']}", "erro", True)
        self.k.gravar()

    async def comprar(self, x):
        if x.get("depois", 0) > self.agora():
            return
        n = await self.c.negocio(x["id"]) if x["estado"] == "a enviar" else None  # ficou a meio: pode já ter entrado
        if not n:
            conta = await self.c.conta()
            if any(p["moeda"] == x["moeda"] for p in conta["posicoes"]):
                if x["estado"] == "a enviar":  # entrou, mas ainda não se vê a que preço
                    return self.adiar(x, "A posição já aparece, mas falta a confirmação da compra.")
                x.update(estado="fora", erro="Já há uma posição nesta moeda.")
                return self.k.gravar()
            if x["moeda"] in self.vendidas():
                x.update(estado="fora", erro="Está vendida a descoberto.")
                return self.k.gravar()
            livre = conta["saldo"]["livre"] * 0.995
            if livre < max(x["valor"] / 2, self.MINIMO):
                x.update(estado="fora", erro="Não havia dinheiro livre que chegasse.")
                return self.k.gravar()
            x["estado"] = "a enviar"
            self.k.gravar()
            try:
                await self.c.abrir({"moeda": x["moeda"], "lado": "long", "tipo": "mercado", "valor": min(x["valor"], livre), "alav": 1, "stop": None, "alvo": None, "pedido": x["id"]})
                n = await self.c.negocio(x["id"])
            except (SemResposta, *REDE) as e:
                return self.adiar(x, e)  # continua "a enviar": na volta seguinte vê-se se entrou
            except Erro as e:
                x["estado"] = "por fazer"
                return self.adiar(x, e, True)
            if not n:
                return self.adiar(x, "A Aster aceitou a compra, mas ela ainda não aparece.")
        await self.por_alvos(self.comprada(x, n))

    def comprada(self, x, n):
        s, valor = x["sinal"], n["qtd"] * n["preco"]
        a = {"id": x["id"], "moeda": x["moeda"], "t": n["t"], "preco": n["preco"], "qtd": n["qtd"], "valor": valor, "comissao": n["comissao"], "funding": 0.0, "fresca": s["fresca"], "sinal": s,
             "alvos": [{"preco": px, "parte": q, "nome": nome, "pedido": f"{x['id']}-{k}", "ordem": "", "feito": False} for k, (px, q, nome) in enumerate(self.alvos_de(n["preco"], s))],
             "saidas": [], "estado": "aberta", "agora": n["preco"], "maximo": n["preco"]}
        self.d["apostas"].append(a)
        x.update(estado="feito", valor=round(valor, 2), erro="")
        self.nota(f"Comprei {valor:.2f} $ de {x['moeda']}.".replace(".", ",", 1), "compra", not self.pede)
        self.k.gravar()
        return a

    def alvos_de(self, compra, s):
        """[preço, parte, nome] de cada venda. Com os níveis de Fibonacci, é o primeiro a partir de +200 % e o primeiro a partir de +500 %, medidos na subida que
        levou à compra. Em 15 meses de apostas deu o mesmo que +200 % e +500 % certos, ou um bocadinho mais."""
        baixo, alto, out = s.get("baixo") or 0, s.get("alto") or 0, []
        for vezes, parte, nome in self.ALVOS:
            px = compra * vezes
            if self.d["niveis"] and alto > baixo * 1.02 > 0:
                n, x = next(((n, x) for n in NIVEIS if (x := (baixo + n * (alto - baixo)) * (1 - self.ANTES)) >= px), (0, math.inf))
                if x <= px * self.LONGE:
                    px, nome = x, f"nível {n:g} ({em_pct(x / compra - 1)})".replace(".", ",")
            out.append((encostar(px), parte, nome))
        return out

    async def vender(self, x):
        if x.get("depois", 0) > self.agora():
            return
        a = next((a for a in self.abertas() if a["id"] == x["id"]), None)
        if a:
            a["sai"], x["estado"] = x["porque"], "a enviar"
            self.k.gravar()
            try:
                r = await self.c.fechar(a["moeda"], 1)
                if r["resta"]:
                    raise SemResposta("Não havia ordens que chegassem para vender tudo.")
            except (Erro, *REDE) as e:
                if any(p["moeda"] == a["moeda"] for p in (await self.c.conta())["posicoes"]):
                    return self.adiar(x, e)  # uma venda não se larga: tenta-se de minuto a minuto até sair
            await self.acompanhar()
        x.update(estado="feito", erro="")
        self.k.gravar()

    async def por_alvos(self, a):
        """As vendas de cada aposta têm de estar postas na corretora. Se uma faltar, põe-se."""
        faltam = [t for t in a["alvos"] if not t["feito"] and not t["ordem"]]
        if not faltam or a.get("depois", 0) > self.agora():
            return
        for t in faltam:
            conta = await self.c.conta()
            p, postas = next((p for p in conta["posicoes"] if p["moeda"] == a["moeda"]), None), [o for o in conta["ordens"] if o["moeda"] == a["moeda"] and o.get("tipo") == "fecho"]
            if not p:
                return
            la = next((o for o in postas if o.get("pedido") == self.c.identificar(t["pedido"])), None)  # já lá está: foi a resposta que se perdeu
            # O último dos que faltam leva tudo o que ainda não tem uma venda posta: os arredondamentos, e o que outro antes dele não chegou a vender
            ultimo, solta = t is faltam[-1], p["qtd"] - sum(o["qtd"] for o in postas)
            fracao = min(1.0, (solta if ultimo else min(solta, a["qtd"] * t["parte"] - self.vendeu(a, t))) / p["qtd"] * (1 + 1e-9))
            try:
                if la:
                    t["ordem"] = la["id"]
                elif p["marca"] >= t["preco"]:  # o preço passou o alvo enquanto a ordem não estava posta: vende-se já
                    lote = (await self.c.regras(self.c.mercado(a["moeda"])["s"]))["lote"]
                    leva = float(acertar(p["qtd_mercado"] * fracao, lote, ROUND_DOWN)) / p["qtd_mercado"] * p["qtd"]
                    # 'ja' é quanto este alvo tem de ter vendido para ficar feito. Sabe-se aqui, ou pelos movimentos da conta, se a resposta se perder (ver 'aplicar')
                    a["sai"], t["ja"] = t["nome"], self.vendeu(a, t) + leva
                    self.k.gravar()
                    if (await self.c.fechar(a["moeda"], fracao))["fechou"] * p["qtd"] < leva * (1 - 1e-6):
                        raise SemResposta("Não havia ordens que chegassem para vender tudo.")
                    t["feito"] = True
                else:
                    t["ordem"] = (await self.c.fechar_limite(a["moeda"], fracao, t["preco"], t["pedido"]))["ordem"]
            except (Erro, *REDE) as e:
                if not ultimo and "mais pequena do que o mínimo" in str(e):  # uma aposta tão pequena que não se parte ao meio: vende-se toda no primeiro alvo
                    a["alvos"], t["parte"] = [t], 1.0
                else:
                    a["depois"] = self.agora() + 60
                log.warning("bot: a pôr o alvo de %s: %s", a["moeda"], e)
                self.k.gravar()
                return
            self.k.gravar()

    # ---------- Acompanhar ----------
    async def acompanhar(self):
        conta, d, mudou = await self.c.conta(), self.d, False
        for m in await self.c.movimentos(d["mov"]):  # leem-se depois da conta: o que já saiu dela está aqui de certeza
            x = m["tipo"] == "compra" and next((x for x in (d["plano"] or {"compras": []})["compras"] if x["estado"] == "a enviar" and self.c.identificar(x["id"]) == m["pedido"]), None)
            if x:  # entrou, e foi a resposta que se perdeu. Passa já a ser uma aposta, para o que vier a seguir (o funding, uma venda) ser contado nela
                self.comprada(x, await self.c.negocio(x["id"]))
            self.aplicar(m)
            d["mov"], mudou = m["n"], True
        posicoes, la, agora = {p["moeda"]: p for p in conta["posicoes"]}, {o["id"] for o in conta["ordens"]}, self.agora()
        for a in self.abertas():
            p = posicoes.get(a["moeda"])
            if p:
                a["agora"], a["maximo"] = p["marca"], max(a["maximo"], p["marca"])
                a.pop("sem", None)
                # Uma ordem que já não está lá nem executou (tirou-a a corretora, ou alguém no site dela) volta a pôr-se
                for t in a["alvos"]:
                    if not t["ordem"] or t["feito"] or t["ordem"] in la:
                        t.pop("sem", None)
                    elif agora - t.setdefault("sem", agora) >= self.SUMIU:
                        t["ordem"] = ""
                await self.por_alvos(a)
            elif agora - a.setdefault("sem", agora) >= self.PERDIDA:
                falta = a["qtd"] - sum(s["qtd"] for s in a["saidas"])
                a["saidas"].append({"t": self.ms(), "porque": "sumiu", "preco": a["agora"], "qtd": falta, "comissao": 0.0})
                self.nota(f"A posição de {a['moeda']} já não está na Aster, e não fui eu que a vendi. Dei-a por fechada.", "aviso", True)
                self.arrumar(a)
                mudou = True
        self.conta = {**conta["saldo"], "t": self.ms()}
        if mudou:
            self.k.gravar()

    def aplicar(self, m):
        a = next((a for a in reversed(self.d["apostas"]) if a["moeda"] == m["moeda"] and a["estado"] == "aberta"), None)
        if not a or m["tipo"] == "compra":
            return
        if m["tipo"] == "funding":
            a["funding"] += m["ganho"]
            return
        t = next((t for t in a["alvos"] if (self.c.identificar(t["pedido"]) == m["pedido"] if m.get("pedido") else t.get("ja") and t["nome"] == a.get("sai"))), None)
        porque = t["nome"] if t else "retirada" if m.get("pedido") == "retirada" else a.get("sai") or "à mão"
        a["saidas"].append({"t": m["t"], "porque": porque, "preco": m["preco"], "qtd": m["qtd"], "comissao": m["comissao"]})
        if t and (m.get("pedido") or self.vendeu(a, t) >= t["ja"] * (1 - 1e-6)):
            t["feito"] = True
        tudo, parte = sum(s["qtd"] for s in a["saidas"]) >= a["qtd"] * (1 - 1e-6), m["qtd"] / a["qtd"]
        quanto = "tudo" if parte > 0.999 else "o resto" if tudo else "metade" if 0.44 < parte < 0.56 else f"{parte * 100:.0f} %"
        como = f"no alvo de {porque}" if porque.startswith("+") else f"no {porque}" if porque.startswith("nível") else f"a {em_pct(m['preco'] / a['preco'] - 1)} ({PORQUES.get(porque, porque)})"
        self.nota(f"{a['moeda']}: vendi {quanto} {como}.", "alvo" if t else "venda", True)
        if tudo:
            self.arrumar(a)

    @staticmethod
    def vendeu(a, t):
        """Quanto já se vendeu neste alvo"""
        return sum(s["qtd"] for s in a["saidas"] if s["porque"] == t["nome"])

    @staticmethod
    def arrumar(a):
        a["estado"], a["fim"] = "fechada", max(s["t"] for s in a["saidas"])
        a["ganho"] = sum(s["qtd"] * s["preco"] - s["comissao"] for s in a["saidas"]) + a["funding"] - a["comissao"] - a["valor"]

    # ---------- O que a app pede ----------
    def mudar(self, j):
        d = self.d
        novos = {k: j[k] for k in ("fresca", "gasta") if k in j}
        if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not 0.002 <= x <= 0.1 for x in novos.values()):
            raise Erro("Cada aposta tem de ficar entre 0,2 % e 10 % da conta.")
        d.update({k: float(x) for k, x in novos.items()})
        if "niveis" in j:  # vale para as próximas compras: as vendas já postas ficam onde estão
            d["niveis"] = bool(j["niveis"])
        if "confirmar" in j:
            d["confirmar"] = bool(j["confirmar"])
            if not self.pede and d["plano"] and d["plano"]["estado"] == "a espera":
                d["plano"]["estado"] = "a executar"
        if j.get("destravar") and d["travado"]:
            # O de não haver pumps não pode voltar logo na lista seguinte, senão tirá-lo não servia de nada: só depois de ter havido outra vez algum
            d["mesmo_assim"] = d["mesmo_assim"] or not d["travado"].startswith(CAIU)
            d["travado"], d["maximo"] = "", 0.0
            self.nota("Tiraste o travão: volto a comprar a partir da próxima lista.", "aviso")
        if "ligado" in j and bool(j["ligado"]) != d["ligado"]:
            d["ligado"], d["desde"], self.espera = bool(j["ligado"]), d["desde"] or self.ms(), 0.0
            self.nota("Ligado." if d["ligado"] else "Desligado: não compro nem corto. As vendas já postas continuam.", "aviso")
        self.k.gravar()
        for x in (self, *self.juntos):
            x.acorda.set()

    def largar(self, id):
        """Fechar já uma posição, porque alguém o pediu na app."""
        if any([x.largar(id) for x in self.juntos]):
            return
        a = next((a for a in self.abertas() if a["id"] == id), None)
        if not a:
            raise Erro("Essa posição já não está aberta.")
        if not any(x["id"] == id for x in self.d["a_mao"]):
            self.d["a_mao"].append({"id": id, "moeda": a["moeda"], "porque": "à mão", "estado": "por fazer", "erro": "", "tentativas": 0})
            self.k.gravar()
        self.acorda.set()

    async def recomecar(self, capital):
        """Só na conta a fingir: volta tudo ao princípio, com outro dinheiro."""
        if not self.a_fingir:
            raise Erro("Uma conta verdadeira não se pode recomeçar.")
        async with self.trinco:
            self.c.recomecar(capital)
            for x in self.juntos:
                await x.recomecar()
            ficam = {k: self.d[k] for k in FICAM}
            self.k.recomecar({**ficam, "capital": float(capital), "mov": self.c.c.d["n"], "desde": self.ms() if ficam["ligado"] else 0})
            self.conta, self.espera, self.falhas, self.erro, self.sem_lista = None, 0.0, 0, "", ""
        self.acorda.set()

    def resumo(self):
        d, l, fechadas = self.d, self.d["lista"], [a for a in self.d["apostas"] if a["estado"] == "fechada"]
        a_sair = {x["id"] for x in d["a_mao"]}
        conta = {**self.conta, **(self.saldo() if self.a_fingir else {})} if self.conta else None

        def curta(a):
            return {**{k: a.get(k) for k in ("id", "moeda", "t", "preco", "qtd", "valor", "comissao", "funding", "fresca", "saidas", "estado", "agora", "maximo", "fim", "ganho")}, "a_sair": a["id"] in a_sair,
                    "alvos": [{"preco": t["preco"], "parte": t["parte"], "nome": t["nome"], "feito": t["feito"], "posta": bool(t["ordem"])} for t in a["alvos"]]}
        return {**{k: d[k] for k in ("ligado", "confirmar", "desde", "capital", "fresca", "gasta", "niveis", "travado", "plano")}, "a_fingir": self.a_fingir, "pede": self.pede, "corretora": self.c.id,
                "agora": self.ms(), "proxima": (self.horas() + 24) * HORA_MS, "a_ver": self.a_ver, "erro": self.erro or self.sem_lista, "conta": conta, "lista": l, "abertas": [curta(a) for a in reversed(self.abertas())],
                "fechadas": [curta(a) for a in sorted(fechadas, key=lambda a: -a["fim"])[:100]], "dias": d["dias"], "notas": d["notas"][:-61:-1],
                "contas": {"fechadas": len(fechadas), "ganhas": sum(a["ganho"] > 0 for a in fechadas), "ganho": sum(a["ganho"] for a in fechadas), "media": sum(a["ganho"] / a["valor"] for a in fechadas) / len(fechadas) if fechadas else None}}
