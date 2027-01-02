"""As corretoras que o servidor sabe usar: Kraken (futuros), Bitstamp (perpétuos) e Hyperliquid.

Todas fazem o mesmo, com os mesmos nomes:
  conta()                     saldos, posições e ordens
  abrir(ordem, registar)      a mercado ou limite, com margem isolada
  proteger(moeda, stop, alvo) põe ou troca o stop e o alvo, que ficam guardados na corretora
  fechar(moeda, fracao)       fecha uma parte ou tudo, a mercado
  fechar_limite(moeda, fracao, preco, pedido)   põe uma ordem limite que só fecha (reduce-only)
  cancelar(moeda, id)

Uma resposta que se perde não quer dizer que a ordem não entrou. Quando isso acontece vai-se ver à corretora o que ficou, e só se diz que não se
sabe (SemResposta) se nem assim se conseguir saber.

Não há aqui nenhuma função para levantar ou transferir dinheiro, e não deve haver.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import re
import time
import uuid
from datetime import datetime, timezone
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import aiohttp

MERCADOS = json.loads((Path(__file__).resolve().parent.parent / "dados" / "mercados.json").read_text("utf-8"))["corretoras"]


class Erro(Exception):
    """Erro que se pode mostrar tal e qual a quem usa a app."""


class Sobrou(Erro):
    """O stop (ou o alvo) novo ficou, mas o antigo ainda lá está: enquanto não sair, a posição pode fechar onde já não se quer."""


class SemResposta(Erro):
    """Não se sabe se a ordem chegou a entrar: a ligação falhou depois de ela ter seguido."""


REDE = (aiohttp.ClientError, asyncio.TimeoutError)


def acertar(x, passo, arredondar=ROUND_HALF_UP):
    """Arredonda x para um múltiplo de passo, sem os erros das contas com vírgula flutuante."""
    x, passo = Decimal(str(x)), Decimal(str(passo))
    return (x / passo).to_integral_value(arredondar) * passo


def texto(x):
    """Número em texto simples: 0.00001 e não 1E-05."""
    t = f"{Decimal(str(x)):f}"
    return t.rstrip("0").rstrip(".") if "." in t else t


def numero(x, falta=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return falta


DATA = re.compile(r"(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d+))?\s*(Z|[+-]\d\d:?\d\d)?$")


def instante(x):
    """Data em texto (2026-12-26T21:05:00.123Z, ou com um espaço e sem fuso, que conta como UTC) para milissegundos. None se não der."""
    m = DATA.match(str(x).strip())
    try:
        t = datetime(*map(int, m.groups()[:6]), tzinfo=timezone.utc).timestamp()
    except (AttributeError, ValueError):
        return None
    fuso = m[8] if m[8] not in (None, "Z") else "+00:00"
    t -= (1 if fuso[0] == "+" else -1) * (int(fuso[1:3]) * 3600 + int(fuso[-2:]) * 60)
    return int(t) * 1000 + int((m[7] or "0").ljust(3, "0")[:3])


def fecho(corretora, oid, moeda, lado, preco, qtd, e=1, criada=None):
    """Uma ordem limite que só fecha, como vai na lista de ordens. lado é o da POSIÇÃO que ela fecha; qtd e preco vêm nas unidades
    do mercado e saem em moedas (e = quantas moedas vale uma unidade do mercado)."""
    return {"id": str(oid), "tipo": "fecho", "corretora": corretora, "moeda": moeda, "lado": lado, "preco": preco / e, "qtd": qtd * e, "qtd_mercado": qtd, "criada": criada}


# Um stop parcial fecha só uma parte da posição e pode haver vários. Para a corretora é uma ordem igual ao stop da posição toda: o que os
# distingue é o princípio da identificação que se lhes dá ao pô-los. Sem isso, mudar o stop da posição levava os parciais atrás.
MARCA, MARCA_HL = "fcp-", "0xfc57097a"  # a Hyperliquid só aceita 16 bytes em hexadecimal


class Corretora:
    id = nome = ""
    teste = False  # há contas de teste?
    ATRASO = 0  # segundos de atraso com que vem a lista das ordens
    RITMO = 2  # de quantos em quantos segundos se vê o que lá está à espera (ver vigiar, em servidor.py)
    DESVIO = 0.01  # até quanto é que o preço pode ter fugido do que se estava a ver, e o pior que se aceita numa ordem a mercado

    def __init__(self, http, cred):
        self.http, self.cred = http, cred
        self.mercados = MERCADOS.get(self.id, {})
        self.moedas = {m["s"]: moeda for moeda, m in self.mercados.items()}
        self._regras, self._regras_t = {}, 0.0
        self.por_ver = {}  # ordens de fecho postas por aqui que a corretora ainda não mostrou como "só reduz" (id -> quando)

    async def ler(self, r):
        """O que veio na resposta. Um erro 5xx, ou uma página no lugar dos dados, costuma vir de quem está à frente da corretora: não diz se o pedido entrou."""
        try:
            j = await r.json(content_type=None)
        except ValueError:
            j = None
        if r.status == 403 and j is None:
            raise SemResposta(self.a_porta())
        if r.status >= 500 or j is None:
            raise SemResposta(f"A {self.nome} respondeu com o erro {r.status}." if r.status >= 400 else f"A {self.nome} deu uma resposta que não se percebe.")
        return j

    def a_porta(self):
        """Uma página com o erro 403 é de quem está à frente da corretora: o pedido nem lhe chegou. A Bitstamp faz isto a alguns servidores alugados, e a de teste não."""
        return f"A {self.nome} não aceita ligações desta máquina (erro 403). Acontece com alguns servidores alugados, por causa do endereço deles na internet."

    def mercado(self, moeda):
        m = self.mercados.get(moeda)
        if not m:
            raise Erro(f"{moeda} não existe na {self.nome}.")
        return m

    async def regras(self, simbolo):
        """Passo do preço, passo da quantidade e mínimos, lidos da corretora (guardados uma hora)."""
        if time.time() - self._regras_t > 3600 or simbolo not in self._regras:
            self._regras, self._regras_t = await self._ler_regras(), time.time()
        if simbolo not in self._regras:
            raise Erro(f"A {self.nome} não tem este mercado aberto neste momento.")
        return self._regras[simbolo]

    @staticmethod
    def sobras(saidas, posicoes):
        """Os preços dos stops e dos alvos que há de moedas em que já não há posição"""
        ha = {p["moeda"] for p in posicoes}
        return {moeda: [s["preco"] for s in x] for moeda, x in saidas.items() if moeda not in ha}

    async def posicao(self, moeda):
        return next((p for p in (await self.conta())["posicoes"] if p["moeda"] == moeda), None)

    async def mudou_posicao(self, moeda, antes, voltas=8):
        """Depois de uma ordem, espera que a corretora mostre a posição já mudada. Devolve se mudou, e a posição de agora. A ordem já seguiu:
        uma leitura que falhe não pode deitar tudo abaixo, volta-se a ler."""
        p, leu, ate = None, False, time.time() + 25
        for i in range(voltas):
            if time.time() > ate:
                break
            try:
                p, leu = await self.posicao(moeda), True
                if abs((p["qtd"] if p else 0) - antes) > 1e-12:
                    return True, p
            except (Erro, *REDE):
                pass
            await asyncio.sleep(0.25 + i * 0.1)
        if not leu:
            raise SemResposta(f"A {self.nome} deixou de responder depois de a ordem seguir. Vê em Posições como ela ficou antes de a repetires.")
        return False, p

    async def quantidade(self, ordem, ref):
        """Quantas unidades do mercado correspondem ao valor pedido, sempre arredondado para baixo."""
        r = await self.regras(self.mercado(ordem["moeda"])["s"])
        q = acertar(ordem["valor"] / ref, r["lote"], ROUND_DOWN)
        minimo = max(Decimal(str(r.get("min_qtd", 0))), Decimal(str(r["lote"])))
        if q < minimo or float(q) * ref < r.get("min_valor", 0) * 0.999:
            pede = max(float(minimo) * ref, r.get("min_valor", 0))
            raise Erro(f"O mínimo de {ordem['moeda']} na {self.nome} é cerca de {pede:.2f} $.")
        return q

    async def preco_agora(self, moeda, lado):
        """O preço a que uma ordem deste lado executava agora, por 1 moeda."""
        m = self.mercado(moeda)
        return await self._preco(m["s"], lado) / m.get("e", 1)

    async def conferir_preco(self, o):
        """O preço ainda é o que se estava a ver na app? E uma ordem limite não foi escrita com um zero a mais?"""
        px, s = await self.preco_agora(o["moeda"], o["lado"]), 1 if o["lado"] == "long" else -1
        if not px:
            raise Erro(f"A {self.nome} não deu o preço atual de {o['moeda']}. Tenta outra vez.")
        agora = texto(float(f"{px:.6g}"))
        if o["tipo"] == "mercado" and o.get("visto") and abs(px / o["visto"] - 1) > self.DESVIO:
            raise Erro(f"O preço já não é o que estavas a ver: agora está em {agora}. Se ainda quiseres abrir, carrega outra vez.")
        if o["tipo"] == "limite" and s * (o["preco"] / px - 1) > self.DESVIO:
            raise Erro(f"Com esse preço a ordem executava já, a mercado: o preço está em {agora}. Muda o preço da ordem, ou abre a mercado.")

    async def abrir(self, o, registar=lambda antes, tinha, quer=None, sobras=(): None):
        """registar chama-se mesmo antes de a ordem seguir, com o tamanho da posição que já havia e o stop e o alvo que ela tinha: é com isso que o
        servidor sabe, se alguma coisa falhar a meio, que há um stop por pôr. quer: quantas moedas leva uma ordem limite. sobras: o que lá ficou de uma posição que já fechou."""
        conta = await self.conta()
        ja = next((p for p in conta["posicoes"] if p["moeda"] == o["moeda"]), None)
        if ja and ja["lado"] != o["lado"]:
            raise Erro(f"Já tens um {ja['lado']} em {o['moeda']} na {self.nome}. Fecha-o antes de abrir um {o['lado']}.")
        await self.conferir_preco(o)
        if not ja:
            await self.tirar_sobras(o["moeda"], conta)
        if not ja:
            await self.alavancagem(o["moeda"], o["alav"])
        elif o["alav"] != round(ja["alav"]):
            o = {**o, "alav": ja["alav"]}  # reforço: fica com a alavancagem que a posição já tem
        # Num reforço, o stop e o alvo que lá estavam têm o tamanho da posição antiga: também se trocam
        antes, tinha, perdida = ja["qtd"] if ja else 0, {k: ja.get(k) for k in ("stop", "alvo")} if ja else {}, False
        sobras = conta["sobras"].get(o["moeda"], [])
        if o["tipo"] == "limite":
            e = self.mercado(o["moeda"]).get("e", 1)
            registar(antes, tinha, float(await self.quantidade(o, o["preco"] * e)) * e, sobras)
            try:
                r = {"ordem": await self.limite(o), "antes": antes}
                if o.get("recusou"):
                    r["aviso"] = f"A ordem ficou posta, mas sem o stop ou o alvo que ia com ela. {o['recusou']} O servidor põe-no assim que ela executar."
                return r
            except (SemResposta, *REDE):
                return {"ordem": await self.procurar(o, antes), "antes": antes}
        registar(antes, tinha, sobras=sobras)
        try:
            await self.mercado_agora(o)
        except (SemResposta, *REDE):
            perdida = True  # pode ter entrado: vê-se pela posição
        mudou, p = await self.mudou_posicao(o["moeda"], antes, 12 if perdida else 8)
        if not mudou or not p:
            raise SemResposta(f"A {self.nome} {'não respondeu' if perdida else 'aceitou a ordem'}, mas a posição não aparece. Vê em Posições antes de repetires." + (" Se ela ainda entrar, ponho-lhe o stop e o alvo." if o.get("stop") or o.get("alvo") else ""))
        saida = {"entrada": p["entrada"], "posicao": p, "antes": antes}
        if o.get("stop") or o.get("alvo") or any(tinha.values()) or p["saidas"]:
            for tentativa in range(2):
                try:
                    # Num reforço fica o que a posição já tinha. Numa posição nova, o que lá estiver é de outra que já fechou, e sai
                    # O que já lá não está também conta: o preço pode ter chegado ao stop antigo, que só fechou a parte que havia
                    await self.proteger(o["moeda"], *(o.get(que) or (ja and (p.get(que) or ja.get(que))) for que in ("stop", "alvo")), p)
                    saida["protegida"] = True
                    break
                except (Erro, *REDE) as e:
                    if tentativa:
                        saida["aviso"] = f"A posição abriu, mas o stop ou o alvo ainda não ficou {'certo ' if isinstance(e, Sobrou) else ''}na {self.nome}: {str(e) or 'não respondeu a tempo.'} O servidor vai continuar a tentar."
                    await asyncio.sleep(0.8)
                    try:  # o que já tiver ficado não se põe outra vez
                        p = await self.posicao(o["moeda"]) or p
                    except (Erro, *REDE):
                        pass
        return saida

    async def tirar_sobras(self, moeda, conta):
        """Sem posição, um stop ou um alvo que ainda lá esteja é de uma que já fechou (saiu no stop, e ficou o alvo). Se não se tirasse antes de abrir
        outra, passava a ser dela. Na Hyperliquid, com uma ordem à espera, não se mexe: o stop dela vai agarrado, e as sobras ela própria as tira."""
        ha = conta["sobras"].get(moeda) or any(x["moeda"] == moeda and x.get("tipo") in ("fecho", "stop") for x in conta["ordens"])
        if ha and not (self.id == "hyperliquid" and any(x["moeda"] == moeda and x.get("tipo") not in ("fecho", "stop") for x in conta["ordens"])):
            try:
                await self.limpar(moeda)
            except (Erro, *REDE):
                pass  # tenta-se outra vez ao pôr o stop da nova

    async def procurar(self, o, antes):
        """Uma ordem limite de que não veio resposta: vê se ela ficou lá, pela identificação que se lhe deu."""
        for i in range(6):
            await asyncio.sleep(1 + i * 0.5)
            try:
                conta = await self.conta()
            except (Erro, *REDE):
                continue
            x = next((x for x in conta["ordens"] if x.get("pedido") == self.identificar(o["pedido"])), None)
            if x:
                return x["id"]
            p = next((p for p in conta["posicoes"] if p["moeda"] == o["moeda"] and p["lado"] == o["lado"]), None)
            if p and p["qtd"] > antes * 1.000001:  # executou logo
                return ""
        raise SemResposta(f"A {self.nome} não respondeu, e a ordem não aparece na lista dela. Vê em Posições antes de a repetires.")

    @staticmethod
    def identificar(pedido):
        """Como a corretora mostra a identificação que se deu a uma ordem"""
        return pedido

    async def fechar(self, moeda, fracao):
        """Fecha uma parte ou tudo. As ordens só reduzem, por isso repetir a de fechar tudo nunca abre uma posição ao contrário: insiste-se até
        não sobrar nada."""
        p = await self.posicao(moeda)
        if not p:
            raise Erro("Essa posição já não está aberta.")
        r, tinha = await self.regras(self.mercado(moeda)["s"]), p["qtd"]
        tudo = fracao >= 0.999
        q = Decimal(str(p["qtd_mercado"])) if tudo else acertar(p["qtd_mercado"] * fracao * (1 + 1e-12), r["lote"], ROUND_DOWN)  # 0,28999999999999998 são 0,29
        if q <= 0:
            raise Erro("Essa parte é mais pequena do que o mínimo da corretora. Fecha uma parte maior.")
        depois = p
        for tentativa in range(4 if tudo else 1):
            voltas, erro = 8, None
            try:
                await self.reduzir(moeda, depois, q)
            except (SemResposta, *REDE) as e:
                voltas, erro = 12, e  # pode ter entrado
            except Erro:
                if not tentativa:
                    raise
                voltas = 2
            mudou, x = await self.mudou_posicao(moeda, depois["qtd"], voltas)
            if not x or x["lado"] != p["lado"]:
                depois = None
                break
            if not tudo and not mudou:
                raise SemResposta(f"A {self.nome} {'não respondeu' if erro else 'aceitou a ordem'}, mas a posição está na mesma. Vê em Posições antes de repetires.")
            depois, q = x, Decimal(str(x["qtd_mercado"]))
        saida = {"lado": p["lado"], "resta": depois["qtd"] if depois else 0, "fechou": 1 - (depois["qtd"] if depois else 0) / tinha}
        # Daqui para a frente a ordem de fechar já está feita: o que falhar arruma-se depois, e não pode parecer que não fechou
        try:
            if not depois:
                await self.limpar(moeda)  # sem posição, um stop esquecido podia mais tarde mexer numa posição nova
            elif p.get("stop") or p.get("alvo"):
                await self.proteger(moeda, p.get("stop"), p.get("alvo"), depois)
        except (Erro, *REDE) as e:
            saida["arrumar"] = str(e) or "não respondeu a tempo"
        return saida

    async def _parte(self, moeda, fracao, preco, tipo):
        """O que é preciso para pôr uma ordem que só fecha (reduce-only) uma parte da posição de agora: a posição, a quantidade e o preço, já nas
        unidades do mercado, e o preço atual. Juntas, as ordens do mesmo tipo nunca passam do tamanho da posição."""
        conta = await self.conta()
        p = next((p for p in conta["posicoes"] if p["moeda"] == moeda), None)
        if not p:
            raise Erro("Essa posição já não está aberta.")
        m = self.mercado(moeda)
        r, e = await self.regras(m["s"]), m.get("e", 1)
        total = Decimal(str(p["qtd_mercado"]))
        postas = sum((Decimal(str(o["qtd_mercado"])) for o in conta["ordens"] if o.get("tipo") == tipo and o["moeda"] == moeda and o["lado"] == p["lado"]), Decimal(0))
        tudo = fracao >= 0.999
        q = total if tudo else acertar(p["qtd_mercado"] * fracao * (1 + 1e-12), r["lote"], ROUND_DOWN)
        if q <= 0 or (not tudo and q < Decimal(str(r.get("min_qtd", 0)))):  # a posição toda vai sempre: quem decide é a corretora
            raise Erro("Essa parte é mais pequena do que o mínimo da corretora. Fecha uma parte maior.")
        if postas + q > total:
            resta, quais = max(0, int((total - postas) / total * 100)), "ordens para fechar" if tipo == "fecho" else "stops parciais para"  # por baixo, para o que se diz aqui caber de certeza
            raise Erro(f"Já tens {quais} {100 - resta} % desta posição: só dá para pôr mais {resta} %." if resta else f"Já tens {quais} esta posição toda. Cancela uma dessas ordens primeiro.")
        px = self.preco_certo(preco * e, r)
        if float(px) <= 0:
            raise Erro("Esse preço não é válido neste mercado.")
        ref = await self._preco_fecho(m["s"], p["lado"])
        if not ref:
            raise Erro(f"A {self.nome} não deu o preço atual de {moeda}. Tenta outra vez.")
        return p, q, px, ref, texto(float(f"{ref / e:.6g}")), {o["id"] for o in conta["ordens"]}

    async def _pos_parte(self, moeda, p, q, px, tipo, antes, por):
        """Põe uma ordem que só fecha uma parte e devolve o número dela. Se a resposta se perder, vai ver se ela ficou lá: um "não sei" a quem
        acabou de pôr um stop não serve de nada."""
        try:
            return str(await por)
        except (SemResposta, *REDE):
            pass
        for i in range(6):
            await asyncio.sleep(1 + i * 0.5)
            try:
                ordens = (await self.conta())["ordens"]
            except (Erro, *REDE):
                continue
            x = next((o for o in ordens if o.get("tipo") == tipo and o["moeda"] == moeda and o["lado"] == p["lado"] and o["id"] not in antes and abs(o["qtd_mercado"] - float(q)) <= float(q) * 1e-6
                      and abs(o["preco"] * self.mercado(moeda).get("e", 1) / float(px) - 1) < 1e-6), None)
            if x:
                return x["id"]
        raise SemResposta(f"A {self.nome} não respondeu, e a ordem não aparece na lista dela. Vê em Posições antes de a repetires.")

    async def fechar_limite(self, moeda, fracao, preco, pedido):
        """Põe uma ordem limite que só fecha, do lado contrário ao da posição. O preço tem de ficar para lá do preço atual (acima num
        long, abaixo num short): do lado de cá executava-se logo, como uma ordem a mercado."""
        p, q, px, ref, agora, antes = await self._parte(moeda, fracao, preco, "fecho")
        longo = p["lado"] == "long"
        if float(px) <= ref if longo else float(px) >= ref:
            raise Erro(f"Para fechar um {p['lado']} a limite, o preço tem de ficar {'acima' if longo else 'abaixo'} do atual ({agora}). "
                       f"{'Abaixo' if longo else 'Acima'} disso a ordem fechava logo: usa “A mercado”.")
        oid = await self._pos_parte(moeda, p, q, px, "fecho", antes, self.limite_fecho(moeda, p, q, px, pedido))
        self.por_ver = {k: t for k, t in self.por_ver.items() if time.time() - t < 600}
        self.por_ver[str(oid)] = time.time()
        return {"ordem": oid}

    async def stop_parcial(self, moeda, fracao, preco, pedido):
        """Põe um stop que só fecha uma parte da posição, a mercado, quando o preço mark lá chegar."""
        p, q, px, ref, agora, antes = await self._parte(moeda, fracao, preco, "stop")
        longo = p["lado"] == "long"
        if float(px) >= ref if longo else float(px) <= ref:
            raise Erro(f"O stop de um {p['lado']} tem de ficar {'abaixo' if longo else 'acima'} do preço atual ({agora}). {'Acima' if longo else 'Abaixo'} disso disparava logo.")
        return {"ordem": await self._pos_parte(moeda, p, q, px, "stop", antes, self.por_stop(moeda, p, q, px, pedido))}

    def fecho_lido(self, oid, reduz, *resto, tipo="fecho"):
        """Uma ordem de fecho (limite ou stop parcial) lida da corretora. reduz é o que a corretora diz dela. Se foi posta por aqui para só
        fechar e a corretora não a mostra assim, vai assinalada como solta e o servidor cancela-a: sem essa marca, depois de a posição
        fechar abria uma ao contrário."""
        x = {**fecho(self.id, oid, *resto), "tipo": tipo}
        if reduz:
            self.por_ver.pop(str(oid), None)
        else:
            x["solta"] = True
        return x

    @staticmethod
    def preco_certo(px, regras):
        """O preço, já nas unidades do mercado, acertado ao passo dele."""
        return acertar(px, regras["passo"])

    async def proteger(self, moeda, stop, alvo, p, so=("stop", "alvo")):
        """Põe ou troca o stop e o alvo. Primeiro entra o novo e só depois sai o antigo, para a posição nunca ficar sem ele. Se um não entrar, o
        antigo fica onde estava, e o outro põe-se na mesma. so: mexer só num deles."""
        erro = sobrou = None
        for que, px in (("stop", stop), ("alvo", alvo)):
            if que not in so:
                continue
            try:
                if px:
                    await self.por_saida(moeda, que, px, p)
            except (Erro, *REDE) as e:
                erro = erro or e
                continue
            for s in p["saidas"]:
                if s["que"] == que:
                    try:
                        await self.cancelar(moeda, s["id"])
                    except (Erro, *REDE) as e:
                        sobrou = sobrou or e
        if erro:
            raise erro
        if sobrou:
            raise Sobrou(f"o que lá estava antes ainda não saiu ({sobrou or 'não respondeu a tempo'}).")

    async def _preco_fecho(self, simbolo, lado):
        """O melhor preço do lado onde a ordem de fecho ia executar já: as compras para fechar um long, as vendas para um short."""
        return await self._preco(simbolo, "short" if lado == "long" else "long")


# ------------------------------------------------------------------------------------------------ Kraken
class Kraken(Corretora):
    id, nome = "kraken", "Kraken"
    BASE = "https://futures.kraken.com"
    MOTIVOS = {
        "insufficientAvailableFunds": "não tens margem livre que chegue.", "marketSuspended": "o mercado está suspenso.",
        "marketInactive": "o mercado está fechado.", "invalidSize": "a quantidade não é válida.", "invalidPrice": "o preço não é válido.",
        "outsidePriceCollar": "o preço está demasiado longe do mercado.", "iocWouldNotExecute": "não havia ordens do outro lado a um preço aceitável.",
        "wouldNotReducePosition": "não há posição para reduzir.", "maxPositionViolation": "passa a posição máxima deste mercado.",
        "wouldCauseLiquidation": "ia causar uma liquidação.", "tooManySmallOrders": "tens demasiadas ordens pequenas abertas.",
        "fixedLeverageTooHigh": "a alavancagem é demasiado alta para este mercado.", "marketIsPostOnly": "o mercado só aceita ordens limite neste momento.",
    }
    ERROS = {"authenticationError": "A chave ou o segredo não estão certos.", "nonceBelowThreshold": "A Kraken recusou a chave. Cria uma nova só para esta app.",
             "apiLimitExceeded": "Demasiados pedidos seguidos. Espera um bocadinho.", "accountInactive": "A conta de futuros não está ativa.",
             "requiredArgumentMissing": "Falta um dado na ordem.", "permissionDenied": "Esta chave não tem permissão para negociar."}
    NAO_SABE = ("Server Error", "unknownError")  # falhou lá dentro: a ordem pode ter entrado

    def assinar(self, rota, dados):
        """Dados + rota, SHA-256, e depois HMAC-SHA512 com o segredo (que vem em base64)."""
        resumo = hashlib.sha256((dados + "/api/v3/" + rota).encode()).digest()
        return base64.b64encode(hmac.new(base64.b64decode(self.cred["segredo"]), resumo, hashlib.sha512).digest()).decode()

    async def _pedir(self, metodo, rota, privado=True, **params):
        dados = urlencode({k: v for k, v in params.items() if v is not None})
        url = f"{self.BASE}/derivatives/api/v3/{rota}" + (f"?{dados}" if dados else "")
        cab = {"Accept": "application/json"}
        if privado:
            try:
                cab.update(APIKey=self.cred["chave"], Authent=self.assinar(rota, dados))
            except ValueError as e:
                raise Erro("O segredo não tem o formato de uma chave da Kraken.") from e
        async with self.http.request(metodo, url, headers=cab) as r:
            j = await self.ler(r)
        if not isinstance(j, dict) or j.get("result") != "success":
            j = j if isinstance(j, dict) else {}
            e = j.get("error") or next(iter(j.get("errors") or [{}]), {}).get("message") or f"erro {r.status}"
            raise (SemResposta if e in self.NAO_SABE else Erro)(self.ERROS.get(e, f"A Kraken respondeu: {e}."))
        return j

    async def _ler_regras(self):
        j = await self._pedir("GET", "instruments", privado=False)
        return {i["symbol"]: {"passo": i["tickSize"], "lote": Decimal(1).scaleb(-int(i.get("contractValueTradePrecision", 0)))}
                for i in j["instruments"] if i.get("tradeable")}

    async def testar(self):
        await self._pedir("GET", "accounts")

    async def conta(self):
        contas, pos, ords = await asyncio.gather(self._pedir("GET", "accounts"), self._pedir("GET", "openpositions"), self._pedir("GET", "openorders"))
        flex = contas["accounts"].get("flex") or {}
        saidas, ordens = {}, []
        for o in ords["openOrders"]:
            moeda = self.moedas.get(o["symbol"].upper())
            if not moeda:
                continue
            e = self.mercados[moeda].get("e", 1)
            if o.get("stopPrice") and str(o.get("cliOrdId") or o.get("cli_ord_id") or "").startswith(MARCA):  # a documentação diz cliOrdId, mas há respostas com o outro nome
                ordens.append(self.fecho_lido(o["order_id"], o.get("reduceOnly"), moeda, "long" if o["side"] == "sell" else "short", o["stopPrice"], numero(o.get("unfilledSize")), e, instante(o.get("receivedTime")), tipo="stop"))
            elif o.get("reduceOnly") and o.get("stopPrice"):
                saidas.setdefault(moeda, []).append({"id": o["order_id"], "que": "alvo" if o["orderType"] == "take_profit" else "stop", "lado": "long" if o["side"] == "sell" else "short", "preco": o["stopPrice"] / e, "qtd": numero(o.get("unfilledSize"))})
            elif o.get("limitPrice") and (o.get("reduceOnly") or o["order_id"] in self.por_ver):  # limite que só fecha: uma venda fecha um long
                ordens.append(self.fecho_lido(o["order_id"], o.get("reduceOnly"), moeda, "long" if o["side"] == "sell" else "short", o["limitPrice"], numero(o.get("unfilledSize")), e, instante(o.get("receivedTime"))))
            elif o.get("limitPrice"):
                falta = numero(o.get("unfilledSize"))
                ordens.append({"id": o["order_id"], "corretora": self.id, "moeda": moeda, "lado": "long" if o["side"] == "buy" else "short",
                               "preco": o["limitPrice"] / e, "valor": falta * o["limitPrice"], "alav": None, "pedido": o.get("cliOrdId") or o.get("cli_ord_id")})
        posicoes = []
        for p in pos["openPositions"]:
            moeda, q = self.moedas.get(p["symbol"].upper()), numero(p["size"])
            if not moeda or not q:
                continue
            e, alav = self.mercados[moeda].get("e", 1), numero(p.get("maxFixedLeverage") or p.get("crossMaxLeverage"), 0) or float(self.mercados[moeda]["lev"])
            posicoes.append(self._pos(moeda, p["side"], q, p["price"], e, alav, q * p["price"] / alav, saidas.get(moeda, [])))
        return {"saldo": {"total": numero(flex.get("portfolioValue")), "livre": max(0.0, numero(flex.get("availableMargin")))}, "posicoes": posicoes, "ordens": ordens, "sobras": self.sobras(saidas, posicoes)}

    def _pos(self, moeda, lado, q, px, e, alav, margem, saidas, **extra):
        # As do outro lado são de uma posição contrária que já fechou: saem quando se puser o stop ou o alvo desta, mas não são dela
        dela = [s for s in saidas if s.get("lado", lado) == lado]

        def ultimo(que):
            return next((s["preco"] for s in reversed(dela) if s["que"] == que), None)
        # Que parte da posição é que o stop fecha: se ela cresceu por fora da app, o stop que lá estava não chega para tudo
        stops = [s.get("qtd") for s in dela if s["que"] == "stop"]
        if stops and None not in stops:
            extra["cobre"] = min(1.0, sum(stops) / q)
        return {"id": f"{self.id}:{moeda}", "corretora": self.id, "moeda": moeda, "lado": lado, "qtd": q * e, "qtd_mercado": q, "entrada": px / e,
                "alav": alav, "margem": margem, "stop": ultimo("stop"), "alvo": ultimo("alvo"), "saidas": saidas, **extra}

    async def alavancagem(self, moeda, alav):
        await self._pedir("PUT", "leveragepreferences", symbol=self.mercado(moeda)["s"], maxLeverage=int(alav))

    async def _ordem(self, **p):
        j = (await self._pedir("POST", "sendorder", **p))["sendStatus"]
        if j["status"] not in ("placed", "filled", "partiallyFilled"):
            raise Erro(f"A Kraken recusou a ordem: {self.MOTIVOS.get(j['status'], j['status'] + '.')}")
        return j

    async def _preco(self, simbolo, lado):
        t = (await self._pedir("GET", f"tickers/{simbolo}", privado=False))["ticker"]
        return numero(t.get("ask" if lado == "long" else "bid")) or numero(t["markPrice"])

    async def mercado_agora(self, o):
        s = self.mercado(o["moeda"])["s"]
        q = await self.quantidade(o, await self._preco(s, o["lado"]))
        # 'mkt' executa-se já e nunca aceita um preço mais de 1% pior
        await self._ordem(orderType="mkt", symbol=s, side="buy" if o["lado"] == "long" else "sell", size=texto(q), cliOrdId=o["pedido"])

    async def limite(self, o):
        m = self.mercado(o["moeda"])
        r, e = await self.regras(m["s"]), m.get("e", 1)
        px = acertar(o["preco"] * e, r["passo"])
        q = await self.quantidade(o, float(px))
        j = await self._ordem(orderType="lmt", symbol=m["s"], side="buy" if o["lado"] == "long" else "sell", size=texto(q), limitPrice=texto(px), cliOrdId=o["pedido"])
        return j["order_id"]

    async def reduzir(self, moeda, p, q):
        await self._ordem(orderType="mkt", symbol=self.mercado(moeda)["s"], side="sell" if p["lado"] == "long" else "buy", size=texto(q), reduceOnly="true", cliOrdId=str(uuid.uuid4()))

    async def limite_fecho(self, moeda, p, q, px, pedido):
        j = await self._ordem(orderType="lmt", symbol=self.mercado(moeda)["s"], side="sell" if p["lado"] == "long" else "buy", size=texto(q), limitPrice=texto(px), reduceOnly="true", cliOrdId=pedido)
        return j["order_id"]

    async def por_stop(self, moeda, p, q, px, pedido):
        j = await self._ordem(orderType="stp", symbol=self.mercado(moeda)["s"], side="sell" if p["lado"] == "long" else "buy", size=texto(q), stopPrice=texto(px), triggerSignal="mark", reduceOnly="true", cliOrdId=MARCA + pedido)
        return j["order_id"]

    async def por_saida(self, moeda, que, px, p):
        m = self.mercado(moeda)
        r, e = await self.regras(m["s"]), m.get("e", 1)
        await self._ordem(orderType="stp" if que == "stop" else "take_profit", symbol=m["s"], side="sell" if p["lado"] == "long" else "buy", size=texto(p["qtd_mercado"]),
                          stopPrice=texto(acertar(px * e, r["passo"])), triggerSignal="mark", reduceOnly="true", cliOrdId=str(uuid.uuid4()))

    async def limpar(self, moeda):
        """Sem posição, tira tudo o que só servia para a fechar: o stop, o alvo e as ordens limite de fecho."""
        s = self.mercado(moeda)["s"]
        for o in (await self._pedir("GET", "openorders"))["openOrders"]:
            if o["symbol"].upper() == s and o.get("reduceOnly"):
                await self.cancelar(moeda, o["order_id"])

    async def cancelar(self, moeda, oid):
        j = await self._pedir("POST", "cancelorder", order_id=oid)
        if j["cancelStatus"]["status"] not in ("cancelled", "notFound", "filled"):
            raise Erro(f"A Kraken não cancelou a ordem: {j['cancelStatus']['status']}.")


# ------------------------------------------------------------------------------------------------ Bitstamp
class Bitstamp(Corretora):
    id, nome, teste = "bitstamp", "Bitstamp", True
    BASE, BASE_TESTE = "https://www.bitstamp.net", "https://sandbox.bitstamp.net"
    ATRASO = 12  # a lista de ordens da Bitstamp vem com até 10 segundos de atraso
    NAO_SABE = ("500.001", "500.002", "500.003", "500.013", "500.016")  # vêm com o estado 400, mas falhou lá dentro ou não teve confirmação a tempo: a ordem pode ter entrado

    def __init__(self, http, cred):
        super().__init__(http, cred)
        self.novas, self.mortas = {}, {}  # o que se pôs e tirou há pouco, para corrigir essa lista

    @property
    def base(self):
        return self.BASE_TESTE if self.cred.get("ambiente") == "teste" else self.BASE

    def assinar(self, metodo, url, tipo, corpo, nonce, t):
        u = urlsplit(url)
        msg = f"BITSTAMP {self.cred['chave']}{metodo}{u.netloc}{u.path}{'?' + u.query if u.query else ''}{tipo}{nonce}{t}v2{corpo}"
        return hmac.new(self.cred["segredo"].encode(), msg.encode(), hashlib.sha256).hexdigest()

    async def _pedir(self, metodo, rota, privado=True, corpo=None, em_json=False):
        url = f"{self.base}/api/v2/{rota}"
        dados = "" if not corpo else json.dumps(corpo) if em_json else urlencode(corpo)
        tipo = "" if not dados else "application/json" if em_json else "application/x-www-form-urlencoded"
        cab = {}
        if privado:
            nonce, t = str(uuid.uuid4()), str(int(time.time() * 1000))
            cab = {"X-Auth": f"BITSTAMP {self.cred['chave']}", "X-Auth-Signature": self.assinar(metodo, url, tipo, dados, nonce, t),
                   "X-Auth-Nonce": nonce, "X-Auth-Timestamp": t, "X-Auth-Version": "v2"}
        if tipo:
            cab["Content-Type"] = tipo
        # sem corpo não pode ir o cabeçalho Content-Type, senão a assinatura não bate certo
        async with self.http.request(metodo, url, headers=cab, data=dados or None, skip_auto_headers=() if tipo else ("Content-Type",)) as r:
            j = await self.ler(r)
        if r.status >= 400 or (isinstance(j, dict) and (j.get("status") == "error" or j.get("error"))):
            raise (SemResposta if isinstance(j, dict) and j.get("response_code") in self.NAO_SABE else Erro)(self._motivo(j, r.status))
        return j

    @staticmethod
    def _motivo(j, estado):
        j = j if isinstance(j, dict) else {}
        if str(j.get("code", "")).startswith("API00"):
            return "A Bitstamp não aceitou a chave. Confirma a chave, o segredo, se a chave está ativa e se a hora do computador do servidor está certa."
        m = j.get("reason") or j.get("error") or j.get("message") or j.get("detail") or j.get("response_explanation") or f"erro {estado}"
        while isinstance(m, (dict, list)):
            m = next(iter(m.values() if isinstance(m, dict) else m), "")
        return f"A Bitstamp respondeu: {m}"

    async def _ler_regras(self):
        out = {}
        for m in await self._pedir("GET", "markets/", privado=False):
            # Numa paragem, trading pode continuar "Enabled" para se porem ordens limite: é matching que diz que nada executa, e os stops são recusados (desde 9/11/2026)
            if m.get("market_type") != "PERPETUAL" or m.get("trading") != "Enabled" or m.get("matching", "Enabled") != "Enabled":
                continue
            passo = Decimal(str(m["tick_size"])) if m.get("tick_size") else Decimal(1).scaleb(-int(m["counter_decimals"]))
            out[m["market_symbol"]] = {"passo": passo, "lote": Decimal(1).scaleb(-int(m["base_decimals"])), "min_qtd": m.get("minimum_order_amount") or 0,
                                       "min_valor": numero(m.get("minimum_order_value")), "nome": m["name"]}
        return out

    async def testar(self):
        await self._pedir("GET", "margin_info/")

    def _simbolo(self, nome):
        return nome.replace("/", "").lower()  # BTC/USD-PERP -> btcusd-perp

    async def conta(self):
        info, pos, ords = await asyncio.gather(self._pedir("GET", "margin_info/"), self._pedir("GET", "open_positions/"), self._pedir("POST", "open_orders/"))
        saidas, ordens, limite = {}, [], time.time() - self.ATRASO
        self.novas = {k: v for k, v in self.novas.items() if v["t"] > limite}
        self.mortas = {k: v for k, v in self.mortas.items() if v > limite}
        for o in ords:
            moeda = self.moedas.get(self._simbolo(o.get("market", "")))
            if not moeda or str(o["id"]) in self.mortas:
                continue
            if o.get("stop_price") and str(o.get("client_order_id") or "").startswith(MARCA):
                ordens.append(self.fecho_lido(o["id"], o.get("reduce_only"), moeda, "long" if str(o["type"]) == "1" else "short", numero(o["stop_price"]), numero(o["amount"]), 1, instante(o.get("datetime")), tipo="stop"))
            elif o.get("reduce_only") and o.get("stop_price"):
                que = "alvo" if "TAKE_PROFIT" in o.get("subtype", "") else "stop"
                saidas.setdefault(moeda, []).append({"id": str(o["id"]), "que": que, "lado": "long" if str(o["type"]) == "1" else "short", "preco": numero(o["stop_price"]), "qtd": numero(o.get("amount"))})
            elif o.get("reduce_only") or str(o["id"]) in self.por_ver:  # limite que só fecha: uma venda (tipo 1) fecha um long
                ordens.append(self.fecho_lido(o["id"], o.get("reduce_only"), moeda, "long" if str(o["type"]) == "1" else "short", numero(o["price"]), numero(o["amount"]), 1, instante(o.get("datetime"))))
            else:
                ordens.append({"id": str(o["id"]), "corretora": self.id, "moeda": moeda, "lado": "long" if str(o["type"]) == "0" else "short",
                               "preco": numero(o["price"]), "valor": numero(o["amount"]) * numero(o["price"]), "alav": numero(o.get("leverage")) or None, "pedido": o.get("client_order_id")})
        vistas = {str(o["id"]) for o in ords}
        for oid, n in self.novas.items():
            if oid in vistas or oid in self.mortas:
                continue
            if n["que"] in ("fecho", "parcial"):
                ordens.append({**fecho(self.id, oid, n["moeda"], n["lado"], n["preco"], n["qtd"], 1, int(n["t"] * 1000)), "tipo": "fecho" if n["que"] == "fecho" else "stop"})
            else:
                saidas.setdefault(n["moeda"], []).append({"id": oid, "que": n["que"], "lado": n["lado"], "preco": n["preco"], "qtd": n["qtd"]})
        posicoes = []
        for p in pos:
            moeda, q = self.moedas.get(self._simbolo(p["market"])), abs(numero(p["size"]))
            if not moeda or not q:
                continue
            liq = numero(p.get("estimated_liquidation_price"))
            posicoes.append(Kraken._pos(self, moeda, p["side"].lower(), q, numero(p["entry_price"]), 1, numero(p["leverage"]) or 1.0,
                                        numero(p.get("collateral_reserved") or p.get("initial_margin")), saidas.get(moeda, []),
                                        liq=liq or None, marca=numero(p.get("mark_price")) or None))
        return {"saldo": {"total": numero(info.get("account_margin")), "livre": max(0.0, numero(info.get("account_margin_available")))}, "posicoes": posicoes, "ordens": ordens, "sobras": self.sobras(saidas, posicoes)}

    async def alavancagem(self, moeda, alav):
        r = await self.regras(self.mercado(moeda)["s"])
        await self._pedir("POST", "leverage_settings/", corpo={"margin_mode": "ISOLATED", "market": r["nome"], "leverage": str(alav)}, em_json=True)

    async def _ordem(self, lado, simbolo, tipo, **p):
        lado = "buy" if lado == "long" else "sell"
        j = await self._pedir("POST", f"{lado}/{'market/' if tipo == 'mercado' else ''}{simbolo}/", corpo={"margin_mode": "ISOLATED", **{k: v for k, v in p.items() if v is not None}})
        return str(j["id"])

    async def _preco(self, simbolo, lado):
        t = await self._pedir("GET", f"ticker/{simbolo}/", privado=False)
        return numero(t.get("ask" if lado == "long" else "bid")) or numero(t["last"])

    async def mercado_agora(self, o):
        s = self.mercado(o["moeda"])["s"]
        q = await self.quantidade(o, await self._preco(s, o["lado"]))
        await self._ordem(o["lado"], s, "mercado", amount=texto(q), leverage=texto(o["alav"]), client_order_id=o["pedido"])

    async def limite(self, o):
        s = self.mercado(o["moeda"])["s"]
        px = acertar(o["preco"], (await self.regras(s))["passo"])
        return await self._ordem(o["lado"], s, "limite", amount=texto(await self.quantidade(o, float(px))), price=texto(px), leverage=texto(o["alav"]), client_order_id=o["pedido"])

    async def reduzir(self, moeda, p, q):
        await self._ordem("short" if p["lado"] == "long" else "long", self.mercado(moeda)["s"], "mercado", amount=texto(q), leverage=texto(p["alav"]), reduce_only="true", client_order_id=str(uuid.uuid4()))

    async def limite_fecho(self, moeda, p, q, px, pedido):
        j = await self._pedir("POST", f"{'sell' if p['lado'] == 'long' else 'buy'}/{self.mercado(moeda)['s']}/", corpo={
            "margin_mode": "ISOLATED", "amount": texto(q), "price": texto(px), "leverage": texto(p["alav"]), "reduce_only": "true", "client_order_id": pedido})
        oid = str(j["id"])
        if str(j.get("reduce_only", True)).lower() in ("false", "0"):  # se a resposta disser que a ordem não ficou a só reduzir, não fica
            await self.cancelar(moeda, oid)
            raise Erro("A Bitstamp não pôs a ordem a só fechar, por isso cancelei-a. Fecha a mercado, ou põe a ordem no site dela.")
        self.novas[oid] = {"moeda": moeda, "que": "fecho", "lado": p["lado"], "preco": float(px), "qtd": float(q), "t": time.time()}
        return oid

    async def por_stop(self, moeda, p, q, px, pedido):
        oid = await self._ordem("short" if p["lado"] == "long" else "long", self.mercado(moeda)["s"], "mercado", subtype="STOP_LOSS", amount=texto(q), leverage=texto(p["alav"]),
                                stop_price=texto(px), trigger="MARK_PRICE", reduce_only="true", client_order_id=MARCA + pedido)
        self.novas[oid] = {"moeda": moeda, "que": "parcial", "lado": p["lado"], "preco": float(px), "qtd": float(q), "t": time.time()}
        return oid

    async def por_saida(self, moeda, que, px, p):
        s = self.mercado(moeda)["s"]
        px = acertar(px, (await self.regras(s))["passo"])
        oid = await self._ordem("short" if p["lado"] == "long" else "long", s, "mercado", subtype="STOP_LOSS" if que == "stop" else "TAKE_PROFIT", amount=texto(p["qtd_mercado"]), leverage=texto(p["alav"]),
                                stop_price=texto(px), trigger="MARK_PRICE", reduce_only="true", client_order_id=str(uuid.uuid4()))
        self.novas[oid] = {"moeda": moeda, "que": que, "lado": p["lado"], "preco": float(px), "qtd": float(p["qtd_mercado"]), "t": time.time()}

    async def limpar(self, moeda):
        """Sem posição, tira tudo o que só servia para a fechar: o stop, o alvo e as ordens limite de fecho."""
        ids = {str(o["id"]) for o in await self._pedir("POST", f"open_orders/{self.mercado(moeda)['s']}/") if o.get("reduce_only")}
        for oid in (ids | {k for k, v in self.novas.items() if v["moeda"] == moeda}) - set(self.mortas):
            await self.cancelar(moeda, oid)

    async def cancelar(self, moeda, oid):
        try:
            await self._pedir("POST", "cancel_order/", corpo={"id": oid})
        except Erro as e:
            if "not found" not in str(e).lower():  # já executada ou já cancelada
                raise
        self.mortas[str(oid)] = time.time()


# ------------------------------------------------------------------------------------------------ Hyperliquid
class Hyperliquid(Corretora):
    """Usa a biblioteca oficial da Hyperliquid para assinar. A chave é a de uma API wallet: negoceia, mas não levanta dinheiro."""
    id, nome, teste = "hyperliquid", "Hyperliquid", True
    BASE, BASE_TESTE = "https://api.hyperliquid.xyz", "https://api.hyperliquid-testnet.xyz"
    RITMO = 5  # só deixa gastar 1200 por minuto, a contar tudo, e ler a conta gasta 24: a app aberta também a lê, e os fechos têm de caber

    def __init__(self, http, cred):
        super().__init__(http, cred)
        self._ex, self._modo, self._modo_t = None, "", 0.0

    @property
    def base(self):
        return self.BASE_TESTE if self.cred.get("ambiente") == "teste" else self.BASE

    async def ex(self):
        if not self._ex:
            def criar():
                from eth_account import Account
                from hyperliquid.exchange import Exchange
                try:
                    carteira = Account.from_key(self.cred["segredo"])
                except Exception as e:
                    raise Erro("A chave da API wallet não tem o formato certo.") from e
                if carteira.address.lower() == self.cred["endereco"].lower():
                    raise Erro("Essa é a chave da tua carteira, que pode levantar dinheiro. Cria uma API wallet e usa a chave dela.")
                return Exchange(carteira, self.base, account_address=self.cred["endereco"], spot_meta={"universe": [], "tokens": []}, timeout=15)
            self._ex = await asyncio.to_thread(criar)
        return self._ex

    async def info(self, **corpo):
        async with self.http.post(f"{self.base}/info", json=corpo) as r:
            if r.status == 429:
                raise Erro("A Hyperliquid pediu para esperar um bocadinho: demasiados pedidos.")
            if r.status >= 400:
                raise Erro(self.a_porta() if r.status == 403 else f"A Hyperliquid respondeu com o erro {r.status}.")
            try:
                return await r.json(content_type=None)
            except ValueError as e:  # uma página no lugar dos dados
                raise Erro("A Hyperliquid deu uma resposta que não se percebe.") from e

    @staticmethod
    def ver(j):
        """A resposta diz 'ok' mesmo quando uma das ordens falhou: é preciso ver uma a uma."""
        if j.get("status") not in ("ok", "err"):  # a biblioteca dela devolve só {"error": ...} se vier uma página no lugar da resposta
            raise SemResposta("A Hyperliquid deu uma resposta que não se percebe.")
        if j["status"] != "ok":
            m = str(j.get("response"))
            if "does not exist" in m:
                m = "não conhece esta API wallet. Confirma que a aprovaste e que o endereço é o da tua carteira."
            raise Erro(f"A Hyperliquid respondeu: {m}")
        dados = (j.get("response") or {}).get("data") or {}
        estados = dados.get("statuses") or []
        for s in estados:
            if isinstance(s, dict) and s.get("error"):
                erro = Erro(f"A Hyperliquid recusou a ordem: {s['error']}")
                erro.estados = estados
                raise erro
        return estados

    async def _ler_regras(self):
        m = await self.info(type="meta")
        return {u["name"]: {"lote": Decimal(1).scaleb(-u["szDecimals"]), "casas": 6 - u["szDecimals"], "min_valor": 10} for u in m["universe"] if not u.get("isDelisted")}

    @staticmethod
    def preco_valido(px, casas):
        """Cinco algarismos, no máximo, e um limite de casas decimais. Os inteiros são sempre aceites."""
        return float(round(px)) if px >= 100000 else round(float(f"{px:.5g}"), casas)

    async def testar(self):
        if not str(self.cred.get("endereco", "")).startswith("0x") or len(self.cred["endereco"]) != 42:
            raise Erro("O endereço da carteira começa por 0x e tem 42 caracteres.")
        ex = await self.ex()
        agentes = await self.info(type="extraAgents", user=self.cred["endereco"])
        conhecidos = [a.get("address", "").lower() for a in agentes or []]
        papel = await self.info(type="userRole", user=ex.wallet.address)
        dono = ((papel or {}).get("data") or {}).get("user", "")
        if ex.wallet.address.lower() not in conhecidos and dono.lower() != self.cred["endereco"].lower():
            raise Erro("Esta API wallet não está aprovada por essa carteira. Aprova-a na Hyperliquid e tenta outra vez.")

    async def conta(self):
        u = self.cred["endereco"]
        if not self._modo or time.time() - self._modo_t > 600:  # só muda no site dela, e perguntá-lo de cada vez era quase metade do gasto
            self._modo, self._modo_t = await self.info(type="userAbstraction", user=u), time.time()
        modo = self._modo
        est, vista, abertas = await asyncio.gather(self.info(type="clearinghouseState", user=u), self.info(type="spotClearinghouseState", user=u), self.info(type="frontendOpenOrders", user=u))
        total, livre = numero(est["marginSummary"]["accountValue"]), numero(est.get("withdrawable"))
        if modo in ("unifiedAccount", "portfolioMargin"):
            # Conta unificada: o dinheiro está do lado da conta à vista
            usdc = next((b for b in vista.get("balances", []) if b.get("coin") == "USDC"), {})
            total = numero(usdc.get("total")) + sum(numero(p["position"]["unrealizedPnl"]) for p in est["assetPositions"])
            livre = numero(usdc.get("total")) - numero(usdc.get("hold"))
        saidas, ordens = {}, []
        for o in abertas:
            moeda = self.moedas.get(o["coin"])
            if not moeda:
                continue
            e = self.mercados[moeda].get("e", 1)
            if o.get("isTrigger") and str(o.get("cloid") or "").startswith(MARCA_HL):
                ordens.append(self.fecho_lido(o["oid"], o.get("reduceOnly"), moeda, "long" if o["side"] == "A" else "short", numero(o["triggerPx"]), numero(o["sz"]), e, int(numero(o.get("timestamp"))) or None, tipo="stop"))
            elif o.get("isTrigger"):
                saidas.setdefault(moeda, []).append({"id": str(o["oid"]), "que": "alvo" if "Take Profit" in o.get("orderType", "") else "stop", "lado": "long" if o["side"] == "A" else "short", "preco": numero(o["triggerPx"]) / e, "qtd": numero(o.get("sz")) or None})
            elif o.get("reduceOnly") or str(o["oid"]) in self.por_ver:  # limite que só fecha: uma venda (lado A) fecha um long
                ordens.append(self.fecho_lido(o["oid"], o.get("reduceOnly"), moeda, "long" if o["side"] == "A" else "short", numero(o["limitPx"]), numero(o["sz"]), e, int(numero(o.get("timestamp"))) or None))
            else:
                ordens.append({"id": str(o["oid"]), "corretora": self.id, "moeda": moeda, "lado": "long" if o["side"] == "B" else "short",
                               "preco": numero(o["limitPx"]) / e, "valor": numero(o["sz"]) * numero(o["limitPx"]), "alav": None, "pedido": o.get("cloid")})
        posicoes = []
        for x in est["assetPositions"]:
            p = x["position"]
            moeda, q = self.moedas.get(p["coin"]), numero(p["szi"])
            if not moeda or not q:
                continue
            e = self.mercados[moeda].get("e", 1)
            posicoes.append(Kraken._pos(self, moeda, "long" if q > 0 else "short", abs(q), numero(p["entryPx"]), e, float(p["leverage"]["value"]), numero(p["marginUsed"]),
                                        saidas.get(moeda, []), liq=numero(p.get("liquidationPx")) / e or None, marca=numero(p["positionValue"]) / abs(q) / e))
        return {"saldo": {"total": total, "livre": max(0.0, livre)}, "posicoes": posicoes, "ordens": ordens, "sobras": self.sobras(saidas, posicoes)}

    async def _fazer(self, nome, *a, **k):
        ex = await self.ex()
        try:
            return self.ver(await asyncio.to_thread(getattr(ex, nome), *a, **k))
        except Erro:
            raise
        except Exception as e:
            if 400 <= getattr(e, "status_code", 0) < 500:  # respondeu, e a dizer que não
                raise Erro(f"A Hyperliquid recusou o pedido: erro {e.status_code}.") from e
            raise SemResposta(f"A ligação à Hyperliquid falhou: {type(e).__name__}. Vê em Posições se a ordem entrou antes de repetires.") from e

    async def alavancagem(self, moeda, alav):
        await self._fazer("update_leverage", int(alav), self.mercado(moeda)["s"], False)

    async def _preco(self, simbolo, lado=""):
        return numero((await self.info(type="allMids"))[simbolo])

    @staticmethod
    def identificar(pedido):
        return "0x" + hashlib.sha256(pedido.encode()).hexdigest()[:32]

    async def _preco_fecho(self, simbolo, lado):
        return await self._preco(simbolo)  # aqui só há o preço do meio, que serve para os dois lados

    def preco_certo(self, px, regras):
        return self.preco_valido(float(px), regras["casas"])

    async def mercado_agora(self, o):
        s = self.mercado(o["moeda"])["s"]
        r, px, compra = await self.regras(s), await self._preco(s), o["lado"] == "long"
        q = await self.quantidade(o, px)
        pior = self.preco_valido(px * (1 + self.DESVIO if compra else 1 - self.DESVIO), r["casas"])
        await self._fazer("order", s, compra, float(q), pior, {"limit": {"tif": "Ioc"}})

    def _saida(self, s, lado, q, que, px, casas):
        px = self.preco_valido(px, casas)
        compra = lado == "short"
        return {"coin": s, "is_buy": compra, "sz": q, "reduce_only": True, "order_type": {"trigger": {"triggerPx": px, "isMarket": True, "tpsl": que}},
                "limit_px": self.preco_valido(px * (1.1 if compra else 0.9), casas)}

    async def limite(self, o):
        m = self.mercado(o["moeda"])
        s, e = m["s"], m.get("e", 1)
        r = await self.regras(s)
        px = self.preco_valido(o["preco"] * e, r["casas"])
        from hyperliquid.utils.types import Cloid
        q = float(await self.quantidade(o, px))
        ordens = [{"coin": s, "is_buy": o["lado"] == "long", "sz": q, "limit_px": px, "reduce_only": False, "order_type": {"limit": {"tif": "Gtc"}}, "cloid": Cloid.from_str(self.identificar(o["pedido"]))}]
        # Aqui o stop e o alvo vão agarrados à ordem: a própria Hyperliquid ativa-os quando ela executar
        ordens += [self._saida(s, o["lado"], q, que, o[k] * e, r["casas"]) for que, k in (("tp", "alvo"), ("sl", "stop")) if o.get(k)]
        try:
            est = await self._fazer("bulk_orders", ordens, None, "normalTpsl" if len(ordens) > 1 else "na")
        except Erro as erro:
            # Pode ter recusado só o stop que ia agarrado, e a ordem ter ficado lá. Dizer que não entrou era deixá-la à espera sem ninguém saber
            est = getattr(erro, "estados", None) or [{}]
            if not isinstance(est[0], dict) or not (est[0].get("resting") or est[0].get("filled")):
                raise
            o["recusou"] = str(erro)
        x = est[0] if est and isinstance(est[0], dict) else {}
        return str((x.get("resting") or x.get("filled") or {}).get("oid", ""))

    async def reduzir(self, moeda, p, q):
        s = self.mercado(moeda)["s"]
        r, px, compra = await self.regras(s), await self._preco(s), p["lado"] == "short"
        await self._fazer("order", s, compra, float(q), self.preco_valido(px * (1 + self.DESVIO if compra else 1 - self.DESVIO), r["casas"]), {"limit": {"tif": "Ioc"}}, True)

    async def limite_fecho(self, moeda, p, q, px, pedido):
        est = await self._fazer("order", self.mercado(moeda)["s"], p["lado"] == "short", float(q), px, {"limit": {"tif": "Gtc"}}, True)
        x = est[0] if est and isinstance(est[0], dict) else {}
        oid = (x.get("resting") or x.get("filled") or {}).get("oid")
        if not oid:
            raise Erro("A Hyperliquid aceitou a ordem mas não disse qual é. Vê no site dela se a ordem entrou antes de repetires.")
        return str(oid)

    async def por_stop(self, moeda, p, q, px, pedido):
        from hyperliquid.utils.types import Cloid
        o = self._saida(self.mercado(moeda)["s"], p["lado"], float(q), "sl", px, (await self.regras(self.mercado(moeda)["s"]))["casas"])
        cloid = Cloid.from_str(MARCA_HL + hashlib.sha256(pedido.encode()).hexdigest()[:24])
        est = await self._fazer("order", o["coin"], o["is_buy"], o["sz"], o["limit_px"], o["order_type"], True, cloid)
        x = est[0] if est and isinstance(est[0], dict) else {}
        # Um gatilho à espera responde só "waitingForTrigger", sem o número da ordem: procura-se na lista pela identificação que se lhe deu
        oid = (x.get("resting") or x.get("filled") or {}).get("oid")
        for i in range(0 if oid else 5):
            try:
                oid = next((a["oid"] for a in await self.info(type="frontendOpenOrders", user=self.cred["endereco"]) if a.get("cloid") == cloid.to_raw()), None)
            except (Erro, *REDE):
                pass  # o stop já entrou: não conseguir ler a lista não é um não
            if oid:
                break
            await asyncio.sleep(0.3 + i * 0.2)
        if not oid:
            raise SemResposta("A Hyperliquid aceitou o stop mas não o mostra. Vê no site dela se ele entrou antes de repetires.")
        return str(oid)

    async def por_saida(self, moeda, que, px, p):
        m = self.mercado(moeda)
        r = await self.regras(m["s"])
        # Agarrada à posição e com tamanho 0: fecha o que houver quando disparar. Com um tamanho marcado ficava sempre com esse, e o que a posição crescesse não tinha stop
        await self._fazer("bulk_orders", [self._saida(m["s"], p["lado"], 0, "sl" if que == "stop" else "tp", px * m.get("e", 1), r["casas"])], None, "positionTpsl")

    async def limpar(self, moeda):
        s = self.mercado(moeda)["s"]
        for o in await self.info(type="frontendOpenOrders", user=self.cred["endereco"]):
            if o["coin"] == s and (o.get("isTrigger") or o.get("reduceOnly")):  # o stop, o alvo e as ordens limite de fecho
                await self.cancelar(moeda, o["oid"])

    async def cancelar(self, moeda, oid):
        try:
            await self._fazer("cancel", self.mercado(moeda)["s"], int(oid))
        except Erro as e:
            if "never placed, already canceled, or filled" not in str(e):
                raise


CORRETORAS = {c.id: c for c in (Kraken, Bitstamp, Hyperliquid)}
