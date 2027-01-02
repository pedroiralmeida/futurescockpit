"""Servidor do Futures Cockpit: guarda as chaves das corretoras e envia as ordens que a app pede.

  python servidor.py --senha        cria (ou troca) a senha de acesso e mostra-a uma única vez
  python servidor.py                põe o servidor a correr em http://127.0.0.1:8787

Só responde a quem tiver a senha. Não tem nenhuma função para levantar dinheiro. Por ordem, recusa tudo o que passe do
limite definido na app, e a app não consegue subir esse limite acima do teto (--teto, em dólares).
"""
import argparse
import asyncio
import hashlib
import hmac
import json
import logging
import math
import os
import secrets
import sys
import time
from pathlib import Path

import aiohttp
from aiohttp import web

from aster import Aster, AsterAFingir
from bot import Bot
from corretoras import CORRETORAS, REDE, Erro, SemResposta, Sobrou, texto
from desbloqueios import Desbloqueios
from estrategia import Estrategia
from notificar import Avisos
from precos import Sitios
from retiradas import Anuncios, Retiradas

# 1.1: ordens limite que só fecham (rota /api/posicoes/fechar-limite). 1.2: stops parciais (/api/posicoes/stop-parcial). 1.3: não se perde o que
# estava a meio (uma resposta que não veio, o servidor que foi abaixo), e um stop por pôr volta a tentar-se até ficar. 1.4: o stop de uma ordem limite só
# vale depois de ela executar, e uma posição nova não fica com o stop nem com o alvo de outra que já fechou. 1.5: o bot, com dinheiro a fingir (/api/bot).
# 1.6 a 1.8: os pares de funding, que saíram na 2.2 (ver notas/so-com-o-funding.md). 1.9: vender, a fingir, as moedas que a Binance vai retirar
# (/api/bot/retiradas). 2.0: e as que vão ter um grande desbloqueio, contra a Bitcoin (/api/bot/desbloqueios). 2.1: nos desbloqueios só conta o que vai
# para o mercado. 2.2: as duas passam a ser do bot, na mesma conta, e o servidor diz o endereço dele para os outros dispositivos. 2.3: uma página de erro
# no lugar da resposta da Kraken ou da Bitstamp conta como resposta perdida, e o bot corta mesmo sem a lista. 2.4: o stop chega para a posição toda, venha
# ela de onde vier (na Hyperliquid ficava com o tamanho do dia em que se pôs), e cada corretora tem a sua volta. 2.5: refaz sozinho, todas as semanas, a
# lista dos desbloqueios, e um stop que se estava a mudar quando ele foi abaixo acaba-se ao voltar. 2.6: uma ordem limite sem stop não tira o de
# outra, nem o que o dono pôs no site da corretora. 2.7: nem um alvo recusado os tira, e o que falta pôr é da posição, e não de cada ordem.
# A app compara as versões como números: nada de 1.10, que ficava antes da 1.5
VERSAO = "2.7"
log = logging.getLogger("cockpit")
ORIGENS = os.environ.get("COCKPIT_ORIGENS", "https://pedroiralmeida.github.io,http://localhost:8123").split(",")


SO_FECHAM = ("fecho", "stop")  # ordens que só reduzem uma posição: as limite de fecho e os stops parciais


class Dados:
    """Ficheiro com a senha (só o resumo), as chaves, os limites e o que está a meio. Só o dono do processo o pode ler. A versão anterior fica ao
    lado: se a máquina se desligar a meio de uma gravação, é essa que serve."""

    def __init__(self, pasta):
        self.f = Path(pasta).expanduser() / "dados.json"
        self.f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.d = {"senha": "", "corretoras": {}, "limites": {"ordem": 50, "teto": 1000}, "espera": [], "feitos": {}, "avisos": [], "limpar": [], "stops": {}}
        lidos, havia = None, False
        for f in (self.f, self.antiga):
            if f.exists():
                havia = True
                try:
                    lidos = json.loads(f.read_text("utf-8"))
                    if isinstance(lidos, dict):
                        break
                except ValueError:
                    log.error("%s está estragado", f)
                lidos = None
        if havia and lidos is None:  # começar do zero apagava as chaves e os stops que faltava pôr
            raise SystemExit(f"Não consigo ler {self.f}. Se tens uma cópia, põe-na lá. Senão, apaga-o, cria a senha outra vez (python servidor.py --senha) e volta a ligar as corretoras na app.")
        self.d.update(lidos or {})

    @property
    def antiga(self):
        return self.f.with_suffix(".bak")

    def gravar(self):
        tmp = self.f.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            json.dump(self.d, f, indent=1)
            f.flush()
            os.fsync(f.fileno())
        if self.f.exists():
            os.replace(self.f, self.antiga)
        os.replace(tmp, self.f)


def resumo(senha):
    return hashlib.sha256(senha.encode()).hexdigest()


class Servidor:
    ESPERA = 30  # segundos
    DESISTE = 90  # segundos à espera de que apareça a posição de uma ordem a mercado de que não veio resposta
    DUVIDA = 14  # segundos à espera de saber que ordem limite fez crescer a posição, até se dar por certo que não foi nenhuma
    SUMIU = 20  # segundos seguidos sem ver um stop que lá estava, até se dizer que ele desapareceu
    ORFA = 10  # segundos seguidos sem posição até se cancelar uma ordem de fecho
    RONDA = 15  # de quantos em quantos segundos se vão ver as ordens de fecho, enquanto as houver

    def __init__(self, dados):
        self.dados, self.d = dados, dados.d
        self.ligadas, self.trincos, self.pedidos = {}, {i: asyncio.Lock() for i in CORRETORAS}, {}
        self.orfas, self.a_tirar = {}, {}  # ordens de fecho vistas sem posição (desde quando) e as que estão a ser canceladas
        # corretoras onde ir ver as ordens de fecho (no arranque, todas), desde quando não se vê lá nenhuma, e o último aviso
        self.com_fechos, self.vazia, self.avisos = set(CORRETORAS), {}, {}
        self.http, self.acorda = None, asyncio.Event()
        self.bot, self.empurra, self.bot_erro, self.por_dizer, self.a_dizer = None, None, "", [], None
        self.outros, self.outros_erro = {}, {}  # o que o bot faz além dos pumps: retiradas e desbloqueios

    async def arrancar(self, app):
        self.http = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15, connect=6))
        for i, cred in self.d["corretoras"].items():
            self.ligadas[i] = CORRETORAS[i](self.http, cred)
        for e in self.d["espera"]:  # estava a mudar-se este stop quando ele foi abaixo: podem lá estar o novo e o antigo
            if era := e.pop("a_meio", None):
                e.update(falhas=1, erro="o servidor recomeçou a meio.", era=0 if era is True else era, manda=True)  # o 2.5 não dizia o preço de entrada
            if e.get("tipo") != "mercado":  # até ao 2.6, o que faltava pôr ficava na ordem limite: volta-se a ver o que ela executou
                for k in ("falhas", "erro", "depois", "passou"):
                    e.pop(k, None)
        self.tarefas = [*(asyncio.create_task(self.vigiar(i)) for i in CORRETORAS), asyncio.create_task(self.rondar())]
        # O bot lê muito mais dados do que uma ordem, e pode esperar mais por eles: tem ligações só dele
        self.http_bot, pasta = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=40, connect=10)), self.dados.f.parent
        aster = Aster(self.http_bot)
        sitios = Sitios(self.http_bot, aster)
        try:
            self.bot = Bot(pasta, AsterAFingir(aster, pasta), Estrategia(self.http_bot), avisar=self.empurrar)
            self.empurra = Avisos(self.http_bot, self.bot.k)
        except Erro as e:  # um ficheiro do bot estragado não pode deixar as ordens verdadeiras sem servidor
            self.bot, self.bot_erro = None, str(e)
            log.error("bot: %s", e)
            return
        for nome, criar in (("retiradas", lambda: Retiradas(pasta, Anuncios(self.http_bot), sitios, self.bot)), ("desbloqueios", lambda: Desbloqueios(pasta, sitios, self.bot))):
            try:
                self.outros[nome] = criar()
                self.bot.juntar(self.outros[nome])
            except Erro as e:
                self.outros_erro[nome] = str(e)
                log.error("%s: %s", nome, e)
        self.tarefas += [asyncio.create_task(x.andar()) for x in (self.bot, *self.outros.values())]

    async def parar(self, app):
        for x in self.tarefas:
            x.cancel()
        await asyncio.gather(*self.tarefas, return_exceptions=True)
        await self.http.close()
        await self.http_bot.close()

    # ---------- Entrada: senha e origem ----------
    @web.middleware
    async def porteiro(self, req, handler):
        origem = req.headers.get("Origin", "")
        cab = {"Vary": "Origin", "Cache-Control": "no-store"}
        if origem in ORIGENS:
            cab.update({"Access-Control-Allow-Origin": origem, "Access-Control-Allow-Headers": "authorization, content-type",
                        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Max-Age": "600", "Access-Control-Allow-Private-Network": "true"})
        if req.method == "OPTIONS":
            return web.Response(status=204 if origem in ORIGENS else 403, headers=cab)
        if origem and origem not in ORIGENS:
            r = web.json_response({"detail": "Origem não autorizada."}, status=403)
        elif not self.d["senha"] or not hmac.compare_digest(resumo(req.headers.get("Authorization", "").removeprefix("Bearer ").strip()), self.d["senha"]):
            await asyncio.sleep(1)  # a senha tem 192 bits: basta atrasar quem tenta adivinhar
            r = web.json_response({"detail": "Senha errada."}, status=401)
        else:
            try:
                r = await handler(req)
            except Erro as e:
                r = web.json_response({"detail": str(e)}, status=400)
            except web.HTTPException as e:
                r = web.json_response({"detail": e.reason}, status=e.status)
            except REDE as e:
                log.warning("ligação: %r", e)
                r = web.json_response({"detail": "A corretora não respondeu a tempo. Vê em Posições como ficou antes de repetires."}, status=504)
            except Exception:
                log.exception("erro em %s", req.path)
                mexe = req.method == "POST" and req.path.startswith(("/api/ordens", "/api/posicoes"))  # a ordem pode ter entrado
                r = web.json_response({"detail": f"O servidor teve um erro inesperado. {'Vê em Posições como ficou antes de repetires.' if mexe else 'Os detalhes estão no registo dele.'}"}, status=500)
        r.headers.update(cab)
        return r

    # ---------- Ajudas ----------
    def qual(self, i):
        if not isinstance(i, str) or i not in self.ligadas:
            raise Erro("Essa corretora não está ligada no servidor.")
        return self.ligadas[i]

    @staticmethod
    async def corpo(req):
        try:
            j = await req.json()
        except ValueError as e:
            raise Erro("O pedido não vem em JSON.") from e
        if not isinstance(j, dict):
            raise Erro("O pedido não tem o formato certo.")
        return j

    @staticmethod
    def num(j, k, minimo=0.0, maximo=math.inf, opcional=False):
        x = j.get(k)
        if x is None and opcional:
            return None
        if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or not minimo < x <= maximo:
            raise Erro(f"O valor de '{k}' não é válido.")
        return float(x)

    async def uma_vez(self, pedido, fn):
        """O mesmo pedido, repetido por um toque a mais ou por uma ligação que falhou, só se executa uma vez. O que deu fica também no ficheiro: a
        app pode voltar a perguntar já depois de o servidor ter recomeçado."""
        if not isinstance(pedido, str) or not 6 <= len(pedido) <= 64:
            raise Erro("Falta a identificação do pedido.")
        if pedido not in self.pedidos:
            ja = self.d["feitos"].get(pedido)
            if ja:
                if ja.get("r") is not None:
                    return ja["r"]
                raise Erro(ja.get("erro") or "O servidor foi abaixo a meio deste pedido. Vê em Posições como ficou antes de o repetires.")
            while len(self.pedidos) > 500:
                self.pedidos.pop(next(iter(self.pedidos)))
            self.pedidos[pedido] = asyncio.ensure_future(self.anotado(pedido, fn))
        return await asyncio.shield(self.pedidos[pedido])

    async def anotado(self, pedido, fn):
        feitos = self.d["feitos"]
        while len(feitos) > 200:
            feitos.pop(next(iter(feitos)))
        feitos[pedido] = {"t": int(time.time())}
        self.dados.gravar()
        try:
            r = await fn()
            feitos[pedido]["r"] = r
            return r
        except Exception as e:
            feitos[pedido]["erro"] = str(e) if isinstance(e, Erro) else "A corretora não respondeu a tempo. Vê em Posições como ficou antes de repetires."
            raise
        finally:
            self.dados.gravar()

    def avisar(self, texto):
        """O que o servidor fez sozinho, para a app o mostrar quando se abrir."""
        log.warning(texto)
        self.d["avisos"] = [*self.d["avisos"][-19:], {"t": int(time.time() * 1000), "texto": texto}]
        self.dados.gravar()

    # ---------- Rotas ----------
    def endereco(self):
        """O do Tailscale, escrito pelo instalador, ou "". É o que serve aos outros dispositivos, quando a app do PC está ligada por localhost."""
        try:
            return (self.dados.f.parent / "endereco").read_text("utf-8").strip()
        except OSError:
            return ""

    async def estado(self, req):
        return web.json_response({"versao": VERSAO, "limites": self.d["limites"], "endereco": self.endereco(),
                                  "corretoras": {i: {"ligada": i in self.ligadas, "ambiente": self.d["corretoras"].get(i, {}).get("ambiente", "real")} for i in CORRETORAS}})

    async def ligar(self, req):
        i, j = req.match_info["id"], await self.corpo(req)
        if i not in CORRETORAS:
            raise Erro("Corretora desconhecida.")
        cred = {k: str(j[k]).strip() for k in ("chave", "segredo", "endereco", "ambiente") if j.get(k)}
        if cred.get("ambiente") not in ("teste", "real") or (cred["ambiente"] == "teste" and not CORRETORAS[i].teste):
            raise Erro("Esta corretora não tem contas de teste.")
        if any(len(v) > 500 for v in cred.values()) or not cred.get("segredo"):
            raise Erro("As chaves não têm o formato certo.")
        c = CORRETORAS[i](self.http, cred)
        await c.testar()
        # A mesma chave outra vez (de outro dispositivo, por exemplo) é a mesma conta: fica tudo como estava. Com outra, só ficam as das ordens que lá estão: pode não ser a mesma conta
        if self.d["corretoras"].get(i) != cred and any(e["corretora"] == i for e in self.d["espera"]):
            conta = await c.conta(); la = {o["id"] for o in conta["ordens"]}
            fora = [e for e in self.d["espera"] if e["corretora"] == i and e["id"] not in la]
            self.d["espera"] = [e for e in self.d["espera"] if e not in fora]
            for e in fora:  # já não está lá: pode ter executado enquanto a corretora esteve desligada, e aí o stop dela não chegou a ir
                p = next((p for p in conta["posicoes"] if (p["moeda"], p["lado"]) == (e["moeda"], e["lado"])), None)
                if p and (que := next((q for q in ("stop", "alvo") if e[q] and not p.get(q)), None)):
                    self.avisar(f"A ordem limite de {e['moeda']} que tinha o {que} a {texto(e[que])} já não está na {c.nome}. Se ela executou, a posição ficou sem ele: põe-no em Posições." if e["id"] else
                                f"O {que} de {e['moeda']} a {texto(e[que])} ainda não tinha entrado na {c.nome} quando a desligaste, e a posição está sem ele: põe-no em Posições.")
        self.ligadas[i], self.d["corretoras"][i] = c, cred
        self.com_fechos.add(i)  # pode já lá ter ordens de fecho de outra altura
        self.vazia.pop(i, None)
        self.dados.gravar()
        log.info("%s ligada (%s)", i, cred["ambiente"])
        return web.json_response({"ligada": True})

    async def desligar(self, req):
        i = req.match_info["id"]
        self.ligadas.pop(i, None)
        self.d["corretoras"].pop(i, None)
        # As ordens limite continuam lá: o stop delas guarda-se, para o caso de se estar só a trocar a chave (ver ligar)
        # E o que se estava a tentar pôr numa posição: ao ligar outra vez, diz-se que falta
        self.d["espera"] = [e for e in self.d["espera"] if e["corretora"] != i or e["id"] or e.get("falhas")]
        for e in self.d["espera"]:
            if e["corretora"] == i:  # uma que já executou em parte: o resto dela também precisa do stop, mas sem chave ninguém o está a tentar pôr
                for k in ("falhas", "erro", "depois", "passou"):
                    e.pop(k, None)
        self.com_fechos.discard(i)
        self.dados.gravar()
        log.info("%s desligada", i)
        return web.json_response({"ligada": False})

    async def limites(self, req):
        x = self.num(await self.corpo(req), "ordem")
        teto = self.d["limites"]["teto"]
        if x > teto:
            raise Erro(f"O teto deste servidor é {teto:g} $ por ordem. Só se sobe no próprio servidor.")
        self.d["limites"]["ordem"] = x
        self.dados.gravar()
        return web.json_response(self.d["limites"])

    async def conta(self, req):
        async def uma(i, c):
            try:
                return i, await c.conta(), ""
            except (Erro, *REDE) as e:
                return i, None, str(e) if isinstance(e, Erro) else "Não respondeu a tempo."
            except Exception:  # uma resposta que não se esperava de uma corretora não pode tapar as posições das outras
                log.exception("a ler a conta na %s", i)
                return i, None, "Deu uma resposta que não percebi. Os detalhes estão no registo do servidor."
        # falta: os stops e os alvos que ainda não se conseguiu pôr
        out = {"saldos": {}, "posicoes": [], "ordens": [], "erros": {}, "avisos": self.d["avisos"],
               "falta": [{**{k: e.get(k) for k in ("corretora", "moeda", "lado", "erro")}, **{k: (e.get("pede") or e)[k] for k in ("stop", "alvo")}} for e in self.d["espera"] if e.get("falhas")]}
        for i, c, erro in await asyncio.gather(*(uma(i, c) for i, c in self.ligadas.items())):
            if erro:
                out["erros"][i] = erro
                continue
            out["saldos"][i] = c["saldo"]
            self.ver_stops(i, c["posicoes"])
            out["posicoes"] += [{k: v for k, v in p.items() if k not in ("saidas", "qtd_mercado")} for p in c["posicoes"]]
            for o in c["ordens"]:
                if o.get("tipo") not in SO_FECHAM:
                    e = next((e for e in self.d["espera"] if e["id"] == o["id"]), {})
                    out["ordens"].append({**{k: v for k, v in o.items() if k != "pedido"}, "alav": o["alav"] or e.get("alav"), "stop": e.get("stop"), "alvo": e.get("alvo")})
            out["ordens"] += [{k: v for k, v in o.items() if k != "qtd_mercado" and v is not None} for o in self.fechos(i, c)]
        return web.json_response(out)

    def ver_stops(self, i, posicoes):
        """Um stop que lá estava e desapareceu, sem ter sido a app a tirá-lo, assinala-se na posição (perdeu: o preço dele)."""
        vistos, agora, mudou = self.d["stops"], time.time(), False
        for p in posicoes:
            k = f"{i}|{p['moeda']}|{p['lado']}"
            if p.get("stop"):
                mudou |= vistos.get(k, {}).get("px") != p["stop"]
                vistos[k] = {"px": p["stop"]}
            elif k in vistos and agora - vistos[k].setdefault("sem", agora) >= self.SUMIU:
                p["perdeu"] = vistos[k]["px"]
        for k in [k for k in vistos if k.startswith(f"{i}|") and k not in {f"{i}|{p['moeda']}|{p['lado']}" for p in posicoes}]:
            del vistos[k]
            mudou = True
        if mudou:
            self.dados.gravar()

    # ---------- Ordens que só fecham: as limite e os stops parciais ----------
    def fechos(self, i, conta):
        """Das ordens de fecho de uma corretora, devolve as que ainda têm posição. Uma que ficou sem ela (a posição saiu no stop
        ou no alvo, foi liquidada, ou fechada no site da corretora) não pode ficar à espera: mais tarde reduzia uma posição
        nova. Não se mostra à app, e cancela-se depois de a ver assim durante uns segundos seguidos, para uma leitura atrasada
        da corretora não deitar fora uma ordem boa. Aqui contam as ordens limite de fecho e os stops parciais; no stop e no alvo da posição
        toda ninguém mexe: se fosse a corretora a falhar, ela ficava sem eles. Esses saem quando se abre outra (ver tirar_sobras, em corretoras.py)."""
        abertas, agora = {(p["moeda"], p["lado"]) for p in conta["posicoes"]}, time.time()
        todas = [o for o in conta["ordens"] if o.get("tipo") in SO_FECHAM]
        # Solta: foi posta por aqui para só fechar e a corretora não a mostra assim. Não se espera: cancela-se já
        soltas = {(i, o["id"]): o for o in todas if o.get("solta")}
        orfas = {(i, o["id"]): o for o in todas if (o["moeda"], o["lado"]) not in abertas and (i, o["id"]) not in soltas}
        for k, o in list(soltas.items()) + list(orfas.items()):
            if (k in soltas or agora - self.orfas.setdefault(k, agora) >= self.ORFA) and k not in self.a_tirar:
                self.a_tirar[k] = asyncio.ensure_future(self.tirar(i, o))
        self.orfas = {k: t for k, t in self.orfas.items() if k[0] != i or k in orfas}  # voltou a ter posição: a contagem recomeça
        if todas:
            self.com_fechos.add(i)
            self.vazia.pop(i, None)
        elif agora - self.vazia.setdefault(i, agora) >= self.ESPERA:
            # Só se deixa de lá ir depois de uns segundos seguidos sem ver nenhuma: uma leitura pedida antes de a ordem
            # entrar pode chegar depois dela
            self.com_fechos.discard(i)
        return [o for o in todas if (i, o["id"]) not in orfas and (i, o["id"]) not in soltas]

    async def tirar(self, i, o):
        c = self.ligadas.get(i)
        try:
            if c:
                async with self.trincos[i]:
                    if o.get("solta"):
                        await c.cancelar(o["moeda"], o["id"])
                        log.warning("a %s não mostra como só de fecho a ordem de fecho de %s a %s: foi cancelada", i, o["moeda"], o["preco"])
                        return
                    p = await c.posicao(o["moeda"])  # confirma de fresco, já com o trinco, antes de cancelar
                    if not p or p["lado"] != o["lado"]:
                        await c.cancelar(o["moeda"], o["id"])
                        log.info("ordem de fecho sem posição cancelada: %s %s", i, o["moeda"])
        except (Erro, *REDE) as e:
            log.warning("a cancelar uma ordem de fecho de %s na %s: %s", o["moeda"], i, e)
        except Exception:
            log.exception("a cancelar uma ordem de fecho de %s na %s", o["moeda"], i)
        finally:
            self.a_tirar.pop((i, o["id"]), None)
            self.orfas.pop((i, o["id"]), None)  # se não deu, a contagem recomeça e tenta-se outra vez daí a pouco

    def dizer(self, i, texto):
        """Uma corretora em baixo não enche o registo com a mesma linha"""
        if self.avisos.get(i) != texto:
            log.warning(texto)
        self.avisos[i] = texto

    async def rondar(self):
        """Com a app fechada ninguém pede a conta. Enquanto houver ordens de fecho numa corretora, esta ronda vai vê-las de
        tempos a tempos, para as que ficarem sem posição serem canceladas na mesma. Sem ordens de fecho, não faz pedidos."""
        while True:
            await asyncio.sleep(self.RONDA)
            for i in list(self.com_fechos):
                if i not in self.ligadas:
                    self.com_fechos.discard(i)
                    continue
                try:
                    self.fechos(i, await self.ligadas[i].conta())
                    self.avisos.pop(i, None)
                except (Erro, *REDE) as e:
                    self.dizer(i, f"a ver as ordens de fecho na {i}: {e}")
                except Exception:
                    log.exception("a ver as ordens de fecho na %s", i)

    async def abrir(self, req):
        j = await self.corpo(req)
        c = self.qual(j.get("corretora"))
        o = {"moeda": str(j.get("moeda", "")), "lado": j.get("lado"), "tipo": j.get("tipo"), "valor": self.num(j, "valor"), "alav": int(self.num(j, "alav", 0.99, 100)),
             "stop": self.num(j, "stop", opcional=True), "alvo": self.num(j, "alvo", opcional=True), "preco": self.num(j, "preco", opcional=True), "visto": self.num(j, "visto", opcional=True), "pedido": str(j.get("pedido"))}
        if o["lado"] not in ("long", "short") or o["tipo"] not in ("mercado", "limite") or (o["tipo"] == "limite" and not o["preco"]):
            raise Erro("A ordem não está completa.")
        if o["valor"] > self.d["limites"]["ordem"] * 1.0001:
            raise Erro(f"O servidor só aceita ordens até {self.d['limites']['ordem']:g} $. Podes mudar isso em Conta.")

        guarda = None

        def registar(antes, tinha, quer=None, sobras=()):
            # Fica escrito antes de a ordem seguir. Se a resposta se perder, ou o servidor for abaixo, ainda se sabe que há um stop por pôr
            nonlocal guarda
            self.d["limpar"] = [x for x in self.d["limpar"] if x != [c.id, o["moeda"]]]
            if not antes and not quer:  # não há posição: um stop que ainda se esteja a tentar pôr é de outra, que já fechou
                self.d["espera"] = [e for e in self.d["espera"] if not (e.get("falhas") and e.get("tipo") == "mercado" and (e["corretora"], e["moeda"]) == (c.id, o["moeda"]))]
            if o["stop"] or o["alvo"] or any(tinha.values()) or quer:  # uma limite vigia-se sempre: quando executar, o stop que a posição já tiver tem de chegar para tudo
                # Um reforço fica com o stop e o alvo da posição. Escrevem-se já: se o preço chegar ao stop antigo antes de se pôr o novo, só fecha a parte antiga, e depois já não
                # havia onde ler qual era
                stop, alvo = [o[que] or (None if quer else tinha.get(que)) for que in ("stop", "alvo")]
                guarda = self.guardar(c.id, o["moeda"], o["lado"], stop, alvo, antes, o["tipo"], alav=o["alav"], sobras=list(sobras), **({"preco": o["preco"], "quer": quer, "pedido": o["pedido"], "tinha": tinha} if quer else {}))
            self.dados.gravar()

        async def fazer():
            async with self.trincos[c.id]:
                log.info("abrir %s %s %s %.2f$ %sx %s", c.id, o["moeda"], o["lado"], o["valor"], o["alav"], o["tipo"])
                await self.em_dia(c, o["moeda"])
                if o["tipo"] == "mercado":  # um reforço fica com o stop da posição, mesmo que ele ainda esteja por pôr
                    o["stop"], o["alvo"] = [o[que] or self.por_por(c.id, o["moeda"], o["lado"], que) for que in ("stop", "alvo")]
                try:
                    r = await c.abrir(o, registar)
                except SemResposta:
                    raise  # pode ainda entrar: fica-se a ver
                except Erro:
                    self.largar(guarda)
                    raise
                if o["tipo"] == "mercado":
                    # Cresceu por causa desta: as outras que lá estão à espera não têm nada a ver com isso
                    self.vista(c.id, o["moeda"], o["lado"], r["posicao"]["qtd"], bool(r.get("protegida")), guarda, tinha={que: (guarda or {}).get(que) for que in ("stop", "alvo")}, entrada=r["posicao"]["entrada"])
                if guarda and o["tipo"] == "limite":
                    guarda["id"] = r["ordem"]
                elif r.get("protegida"):
                    self.so_limites(c.id, o["moeda"])
                elif guarda:
                    guarda.update(falhas=1, erro=r.get("aviso", ""))
                self.dados.gravar()
                return {k: v for k, v in r.items() if k not in ("posicao", "antes", "protegida")}
        return web.json_response(await self.uma_vez(j.get("pedido"), fazer))

    def guardar(self, i, moeda, lado, stop, alvo, antes, tipo, **mais):
        """Um stop e um alvo que têm de ficar na corretora assim que a posição passar deste tamanho (antes). Só conta o último pedido para cada
        posição, menos nas ordens limite, que podem ser várias."""
        if tipo == "mercado":  # num reforço, o que ainda se está a tentar pôr só sai quando ele entrar
            self.d["espera"] = [e for e in self.d["espera"] if e.get("tipo") != "mercado" or (e["corretora"], e["moeda"]) != (i, moeda) or (antes and e.get("falhas"))]
        e = {"id": "", "corretora": i, "moeda": moeda, "lado": lado, "stop": stop, "alvo": alvo, "qtd": antes, "base": antes, "tipo": tipo, "sumiu": 0, "t": time.time(), **mais}
        self.d["espera"].append(e)
        self.acorda.set()
        return e

    def vista(self, i, moeda, lado, qtd, certa=False, menos=None, tinha=None, entrada=None):
        """O tamanho que a posição tem agora, para as ordens à espera (as limite, e as a mercado de que não veio resposta) saberem a partir de quando é que
        ela cresceu por causa delas. certa: já tem o stop e o alvo que se quer (ou já não há posição), e o que se estivesse a tentar pôr por causa delas
        deixa de interessar. menos: a ordem que a fez ficar assim. tinha: o stop e o alvo com que ficou, se mudaram."""
        for e in self.d["espera"]:
            mercado = e.get("tipo") == "mercado"
            if (e["corretora"], e["moeda"], e["lado"]) == (i, moeda, lado) and e is not menos and not (mercado and e.get("falhas")):
                e["qtd"] = e["base"] = qtd
                if entrada:
                    e["entrada"] = entrada
                if tinha and not mercado:
                    e["tinha"] = tinha
                for k in ("duvida", "falhas", "erro", "depois", "passou") if certa else ("duvida",):
                    e.pop(k, None)

    def so_limites(self, i, moeda):
        """A posição já tem o stop e o alvo que se quer, ou já não existe: das ordens a mercado não fica nada por fazer."""
        self.d["espera"] = [e for e in self.d["espera"] if e.get("tipo") != "mercado" or (e["corretora"], e["moeda"]) != (i, moeda)]

    def por_por(self, i, moeda, lado, que):
        """O stop (ou o alvo) que se pediu para esta posição e ainda não se conseguiu pôr. Não conta o de uma que da última vez já lá não estava: fechou, e a que se abre agora é outra"""
        return next(((e.get("pede") or e)[que] for e in reversed(self.d["espera"]) if e.get("falhas") and not e.get("sem") and (e["corretora"], e["moeda"], e["lado"]) == (i, moeda, lado)), None)

    async def em_dia(self, c, moeda):
        """Antes de mexer numa posição, trata-se do que estiver por tratar nela: uma ordem limite que acabou de executar, por exemplo. Senão, o que se vai
        fazer agora escondia que ela tinha crescido."""
        if any((e["corretora"], e["moeda"]) == (c.id, moeda) for e in self.d["espera"]):
            try:
                await self.tratar(c)
            except (Erro, *REDE) as e:
                log.warning("a pôr %s em dia na %s: %s", moeda, c.id, e)

    def largar(self, e):
        if e in self.d["espera"]:
            self.d["espera"].remove(e)
            self.dados.gravar()

    async def fechar(self, req):
        j = await self.corpo(req)
        c, moeda, fracao = self.qual(j.get("corretora")), str(j.get("moeda", "")), self.num(j, "fracao", 0, 1)

        async def fazer():
            async with self.trincos[c.id]:
                log.info("fechar %s %s %.0f%%", c.id, moeda, fracao * 100)
                if fracao < 0.999:  # para fechar tudo não se perde tempo com isso
                    await self.em_dia(c, moeda)
                r = await c.fechar(moeda, fracao)
                self.vista(c.id, moeda, r.pop("lado"), r["resta"], not r["resta"])  # se uma ordem limite executar já a seguir, sabe-se que cresceu
                if not r["resta"]:  # o stop que ainda se estava a tentar pôr já não tem posição
                    self.so_limites(c.id, moeda)
                falta = r.pop("arrumar", None)
                if falta:
                    log.warning("a arrumar os stops de %s na %s: %s", moeda, c.id, falta)
                    if not r["resta"]:
                        self.d["limpar"].append([c.id, moeda])
                        self.dados.gravar()
                        self.acorda.set()
                return r
        return web.json_response(await self.uma_vez(j.get("pedido"), fazer))

    async def fechar_limite(self, req):
        """Ordem limite que só fecha. É uma rota à parte da de fechar a mercado de propósito: um servidor de uma versão anterior
        que recebesse o preço na outra rota não o conhecia e fechava a mercado."""
        return await self.fechar_parte(req, "fechar_limite", "fechar a limite")

    async def stop_parcial(self, req):
        """Um stop que só fecha uma parte da posição."""
        return await self.fechar_parte(req, "stop_parcial", "stop parcial")

    async def fechar_parte(self, req, como, nome):
        j = await self.corpo(req)
        c, moeda = self.qual(j.get("corretora")), str(j.get("moeda", ""))
        fracao, preco, pedido = self.num(j, "fracao", 0, 1), self.num(j, "preco"), j.get("pedido")

        async def fazer():
            async with self.trincos[c.id]:
                log.info("%s %s %s %.0f%% a %s", nome, c.id, moeda, fracao * 100, preco)
                # A ronda passa a ir ver esta corretora, e já antes do pedido: a ordem pode entrar mesmo que a resposta se perca
                self.com_fechos.add(c.id)
                self.vazia.pop(c.id, None)
                return await getattr(c, como)(moeda, fracao, preco, str(pedido))
        return web.json_response(await self.uma_vez(pedido, fazer))

    async def ajustar(self, req):
        j = await self.corpo(req)
        c, moeda = self.qual(j.get("corretora")), str(j.get("moeda", ""))
        stop, alvo = (self.num(j, k, opcional=True) if k in j else ... for k in ("stop", "alvo"))
        async with self.trincos[c.id]:
            log.info("ajustar %s %s stop=%s alvo=%s", c.id, moeda, stop, alvo)
            await self.em_dia(c, moeda)
            p = await c.posicao(moeda)
            if not p:
                raise Erro("Essa posição já não está aberta.")
            if stop is None:
                self.d["stops"].pop(f"{c.id}|{moeda}|{p['lado']}", None)  # foi a app a tirá-lo
            # No que não se mexe fica o que ainda se está a tentar pôr, que é o mais recente, ou o que lá está
            stop, alvo = [(self.por_por(c.id, moeda, p["lado"], que) or p.get(que)) if x is ... else x for que, x in (("stop", stop), ("alvo", alvo))]
            # O que se pede agora é que vale: o que estivesse por pôr de um pedido anterior já não interessa
            antigos = [e for e in self.d["espera"] if e.get("tipo") == "mercado" and (e["corretora"], e["moeda"]) == (c.id, moeda)]
            self.d["espera"] = [e for e in self.d["espera"] if e not in antigos]
            # Fica escrito antes de se mexer: se o servidor for abaixo entre pôr o novo e tirar o antigo, ao voltar acaba (ver arrancar)
            meio = self.guardar(c.id, moeda, p["lado"], stop, alvo, 0, "mercado", a_meio=p["entrada"], manda=True)  # manda: o que aqui não tem preço é para tirar
            self.dados.gravar()
            try:
                await c.proteger(moeda, stop, alvo, p)
            except (SemResposta, Sobrou, *REDE) as x:
                sobrou = isinstance(x, Sobrou)
                if not stop and not alvo and not sobrou:
                    self.largar(meio)
                    raise
                del meio["a_meio"]
                meio.update(falhas=1, erro=str(x) if sobrou else "não respondeu a tempo.")
                self.dados.gravar()
                raise Erro(f"A {c.nome} ainda não tirou o que lá estava antes. O servidor vai continuar a tentar." if sobrou else f"A {c.nome} não respondeu. O servidor vai continuar a tentar pôr o stop e o alvo que pediste.")
            except Erro:
                self.d["espera"] += antigos  # recusado: o que se estava a tentar pôr antes continua a tentar-se. Antes de gravar, para também ficar no ficheiro
                self.largar(meio)
                raise
            self.largar(meio)
            self.vista(c.id, moeda, p["lado"], p["qtd"], True, tinha={"stop": stop, "alvo": alvo}, entrada=p["entrada"])
            self.dados.gravar()
        return web.json_response({"feito": True})

    async def cancelar(self, req):
        j = await self.corpo(req)
        c = self.qual(j.get("corretora"))
        async with self.trincos[c.id]:
            log.info("cancelar %s %s", c.id, j.get("id"))
            await c.cancelar(str(j.get("moeda", "")), str(j.get("id", "")))
            for e in self.d["espera"]:
                if e["corretora"] == c.id and e["id"] == str(j.get("id")):
                    e["cancelada"] = True
        # O pedido à espera sai sozinho daí a pouco (ver tratar): se a ordem já tinha executado em parte, ainda faz falta
        return web.json_response({"feito": True})

    # ---------- Stops por pôr ----------
    async def vigiar(self, i):
        """Na Kraken e na Bitstamp não se pode mandar o stop agarrado à ordem: põe-se depois de ela executar, mesmo que seja só em parte. Na
        Hyperliquid vai agarrado à ordem limite, mas só se ativa quando ela executa toda: até lá, põe-se um na posição. O que ainda não ficou
        está em 'espera', no ficheiro, e tenta-se de poucos em poucos segundos até ficar. Cada corretora tem a sua volta: uma que não responda não atrasa
        os stops das outras."""
        while True:
            if not any(e["corretora"] == i for e in self.d["espera"]) and not any(x[0] == i for x in self.d["limpar"]):
                self.acorda.clear()
                await self.acorda.wait()
                continue
            await asyncio.sleep(CORRETORAS[i].RITMO)
            if i in self.ligadas:
                try:
                    async with self.trincos[i]:
                        await self.tratar(self.ligadas[i])
                    self.avisos.pop(i, None)
                except (Erro, *REDE) as e:
                    self.dizer(i, f"à espera de ordens na {i}: {e}")
                except Exception:
                    log.exception("à espera de ordens na %s", i)

    async def tratar(self, c):
        conta, agora, mudou = await c.conta(), time.time(), False
        abertas = {o["id"]: o for o in conta["ordens"] if o.get("tipo") not in SO_FECHAM}
        minhas = [e for e in self.d["espera"] if e["corretora"] == c.id]
        for e in minhas:
            # O servidor foi abaixo sem chegar a saber que número deram à ordem: reconhece-se pela identificação que se lhe deu
            o = not e["id"] and e.get("pedido") and next((o for o in abertas.values() if o.get("pedido") == c.identificar(e["pedido"])), None)
            if o:
                e["id"], mudou = o["id"], True
        for e in [e for e in minhas if e.get("era")]:
            p = next((p for p in conta["posicoes"] if (p["moeda"], p["lado"]) == (e["moeda"], e["lado"])), None)
            if p and abs(p["entrada"] / e.pop("era") - 1) > 1e-6:
                # O servidor foi abaixo a meio de mudar este stop, e a posição de agora já não é a mesma: pô-lo nesta podia fechá-la
                self.d["espera"].remove(e)
                minhas.remove(e)
                self.avisar(f"O servidor foi abaixo quando estavas a mudar o stop ou o alvo de {e['moeda']} na {c.nome}, e a posição entretanto mudou. Vê em Posições se estão como queres.")
        falhou = None
        for moeda, lado in dict.fromkeys((e["moeda"], e["lado"]) for e in minhas):
            p = next((p for p in conta["posicoes"] if p["moeda"] == moeda and p["lado"] == lado), None)
            es, sobras = [e for e in minhas if (e["moeda"], e["lado"]) == (moeda, lado)], conta["sobras"].get(moeda, [])
            for e in es if not p else []:  # o que há sem posição é de uma que já fechou: não é para a que esta ordem abrir
                if e.get("tipo") != "mercado" and e.get("sobras", []) != sobras:
                    e["sobras"], mudou = sobras, True
            try:
                mudou |= await self.proteger_o_que_entrou(c, es, p, abertas, agora)
            except (Erro, *REDE) as x:  # esta não se conseguiu pôr nem fechar: as outras não ficam à espera dela
                falhou = falhou or x
        for e in [e for e in self.d["espera"] if e["corretora"] == c.id]:
            mercado = e.get("tipo") == "mercado"
            if e.get("falhas") and any((p["moeda"], p["lado"]) == (e["moeda"], e["lado"]) for p in conta["posicoes"]):
                e.pop("sem", None)
                continue  # enquanto a posição lá estiver sem o stop, não se desiste
            if mercado:
                # A posição que já se viu e deixou de lá estar fechou: o stop dela não é para a que vier a seguir. A de uma ordem sem resposta ainda pode aparecer
                if agora > (e.setdefault("sem", agora) + self.ORFA if e.get("falhas") else e["t"] + self.DESISTE):
                    self.d["espera"].remove(e)
                    mudou = True
                continue
            for k in ("falhas", "erro", "depois", "passou"):  # a posição que esta tinha aberto já fechou: não falta stop nenhum, e o da que vier a seguir não é este
                mudou |= e.pop(k, None) is not None
            # A ordem pode desaparecer da lista uns segundos antes de a posição aparecer (e a Bitstamp demora até 10 segundos
            # a mostrar uma ordem nova): só se deixa de vigiar depois de 30 segundos seguidos sem a ver
            if e["id"] in abertas:
                e["sumiu"] = 0
            elif not e["sumiu"]:
                e["sumiu"] = agora
            elif agora - e["sumiu"] > self.ESPERA:
                self.d["espera"].remove(e)
                mudou = True
        # Os stops que ficaram para trás de uma posição que já se fechou: só se tiram se entretanto não se abriu lá mais nada
        for x in [x for x in self.d["limpar"] if x[0] == c.id]:
            if not any(p["moeda"] == x[1] for p in conta["posicoes"]) and not any(o["moeda"] == x[1] and o.get("tipo") not in SO_FECHAM for o in conta["ordens"]):
                await c.limpar(x[1])
            self.d["limpar"].remove(x)
            mudou = True
        if mudou:
            self.dados.gravar()
        if falhou:
            raise falhou

    async def proteger_o_que_entrou(self, c, es, p, abertas, agora):
        """Se a posição cresceu, põe-lhe o stop e o alvo da ordem que a fez crescer. es: o que se está a ver nesta moeda e neste lado. Devolve se mudou
        alguma coisa que se tenha de guardar."""
        tem = p["qtd"] if p else 0

        def quer(e, que):
            """O stop (ou o alvo) com que a posição fica quando esta ordem executar: o dela ou, se não o trouxer, o que a posição já tinha. Uma ordem limite que esteja para lá do
            stop antigo só executa depois de ele ter fechado tudo: abre uma posição nova, que não fica com nada da outra."""
            antes = (e.get("tinha") or {}) if e["qtd"] else {}  # o que se guardou só vale enquanto essa posição lá está
            return e[que] or (antes.get(que) if not antes.get("stop") or (1 if e["lado"] == "long" else -1) * (e["preco"] - antes["stop"]) > 0 else None)
        falta = lambda e: bool(p) and bool((quer(e, "stop") and (not p.get("stop") or p.get("cobre", 1) < 0.999)) or (quer(e, "alvo") and not p.get("alvo")))

        def cresceu(e):
            if not p or tem > e["qtd"] * 1.000001:
                return tem - e["qtd"] if p else 0
            if virou and e.get("tipo") != "mercado" and levou(e):
                return total  # executou, e o preço de entrada mudou por isso: não cresceu porque outra parte fechou logo a seguir
            # Também pode ter encolhido: numa queda, a que havia sai no stop dela e, logo a seguir, esta ordem executa. Aí, vê-se se a ordem já não
            # está à espera e se à posição de agora falta o stop.
            outra = e.get("tipo") != "mercado" and falta(e) and e["id"] not in abertas and not e.get("cancelada") and abs(tem - e.get("base", e["qtd"])) > tem * 1e-6
            return tem if outra else 0
        mudou, limites = False, [e for e in es if e.get("tipo") != "mercado"]
        for e in limites:
            o = abertas.get(e["id"])
            if o and agora - e.get("palpite", agora) > c.ATRASO:  # adivinhou-se que esta tinha executado, e a lista já teve tempo de o mostrar: o que ela ainda tem por executar volta a contar
                e["feito"] = max(0, (e.get("quer") or 0) - o["valor"] / o["preco"])
                del e["palpite"]
        for e in limites:
            if e["id"] in abertas and not e.get("apareceu"):
                e["apareceu"] = mudou = True  # já se viu na lista: quando deixar de lá estar, executou ou foi cancelada

        def levou(e):  # o que a lista das ordens mostra que esta executou, desde a última vez que se viu
            o = abertas.get(e["id"])
            antes = e.get("resta") or (e.get("quer") if o or e.get("apareceu") else 0) or 0
            return 0 if e.get("cancelada") and not o else max(0, min(antes - (o["valor"] / o["preco"] if o else 0), (e.get("quer") or math.inf) - e.get("feito", 0)))
        sairam = [(e["preco"], x) for e in limites if (x := levou(e))]
        total, virou = sum(x for _, x in sairam), bool(p and p["entrada"]) and any("entrada" in e and abs(e["entrada"] / p["entrada"] - 1) > 1e-6 for e in limites)
        if virou and total > tem * 0.99999 and abs(p["entrada"] * total / sum(px * x for px, x in sairam) - 1) < 1e-4:
            # O preço de entrada mudou, e é o destas ordens: a posição que lá estava fechou (no stop, no alvo ou no site) antes de elas executarem, e esta é outra. O tamanho pode ser o mesmo
            for e in limites:
                e["qtd"] = e["base"] = 0
        mais = [e for e in limites if cresceu(e)]
        quanto = max(map(cresceu, mais), default=0)
        toda = quanto > tem * 0.999  # já se tinha visto que não havia posição: esta é outra
        de_mercado = [e for e in es if e.get("tipo") == "mercado" and (toda if e.get("falhas") else cresceu(e))]
        if de_mercado and quanto and sum(map(levou, mais)) > quanto * 0.98 and self.quem_executou(mais, quanto, abertas, False, c.ATRASO)[0]:
            # Uma ordem a mercado de que não veio resposta pode ter entrado ou não. Se foi uma ordem limite que executou, o stop é o dela: a outra
            # só conta se a posição ainda crescer mais. E o que se estava a tentar pôr na posição que já fechou não é para esta
            for e in de_mercado:
                if e.get("falhas"):
                    self.d["espera"].remove(e)
                    es.remove(e)
                e["qtd"], mudou = tem, True
        # Se já se tentou e falhou, a ordem entrou de certeza: insiste-se, mesmo que a posição entretanto tenha encolhido
        por = next((e for e in reversed(es) if e.get("tipo") == "mercado" and p and (cresceu(e) or e.get("falhas"))), None)
        # Enquanto se insiste, pode ter executado outra: o que ela traz também conta. Onde a lista vem atrasada, só as que já lá se viram: as outras podem ainda estar à espera
        contam = [e for e in mais if e.get("apareceu")] if por and c.ATRASO else mais
        quem, levam, foram = self.quem_executou(contam, quanto, abertas, c.ATRASO and not por and any(map(falta, mais)), c.ATRASO) if contam else (None, [], [])
        if por and (not quem or not por.get("falhas")):
            quem = por
        elif not quem:
            # Não foi nenhuma destas (abriu-se no site da corretora), ou a lista das ordens foi lida um instante antes de ela executar
            for e in mais:
                if agora - e.setdefault("duvida", agora) > self.DUVIDA:
                    e["qtd"] = e["base"] = tem
                    del e["duvida"]
                    mudou = True
        if quem:
            if por and not foram and agora < por.get("depois", 0):
                return mudou
            mudou = True

            def saiu(e):
                """Na Hyperliquid o stop vai agarrado à ordem: se outra executou para lá dele, o que esta levou já fechou"""
                return c.id == "hyperliquid" and e["stop"] and (1 if e["lado"] == "long" else -1) * (foram[-1]["preco"] - e["stop"]) < 0

            def traz(que):
                # Podem ter executado várias ordens limite desde a última vez: vale o da última que o traga. Uma que não o traz não o tira à posição, nem ao que ainda se estava a tentar pôr
                trazem = [e for e in foram if e[que] and not saiu(e)]
                delas, antes = self.repartir(trazem, quanto)[-1][0][que] if trazem else None, por[que] if por else None
                return delas or antes if not por or por.get("falhas") else antes or delas  # a mercado e sem resposta: conta primeiro o dela
            trouxe = {que: traz(que) for que in ("stop", "alvo")}

            def fica(que):
                if trouxe[que] or (por or {}).get("manda"):
                    return trouxe[que]
                if quem["qtd"]:
                    return p.get(que) or next((x for e in (quem, *foram) if (x := quer(e, que))), None)  # num reforço fica o que a posição já tinha
                # Numa posição nova, o que já lá estava é de outra que fechou, e sai. O que não estava pô-lo alguém no site da corretora, e fica
                la, velhos = p.get(que), [x for x in (*quem.get("sobras", []), (quem.get("tinha") or {}).get(que)) if x]
                return la if la and all(abs(la / x - 1) > 0.0005 for x in velhos) else None
            stop, alvo = fica("stop"), fica("alvo")
            pede = {"stop": stop, "alvo": alvo}

            def contar(certa):  # o que cada uma executou fica contado, tenha o stop entrado ou não
                for e, leva in levam:
                    e["feito"] = e.get("feito", 0) + leva
                    if c.ATRASO and e["id"] in abertas:
                        e["palpite"] = agora
                self.vista(c.id, quem["moeda"], quem["lado"], tem, certa, tinha=pede, entrada=p["entrada"])
                for e in limites:
                    if o := abertas.get(e["id"]):
                        e["resta"] = o["valor"] / o["preco"]

            def ficou(que):
                # Se já se tentou, ou se o stop acompanha o tamanho da posição, só se põe o que falta: o que lá está não se troca por outro igual
                la = [s for s in p["saidas"] if s["que"] == que]
                if not pede[que]:
                    return not la
                # Também o alvo tem de chegar para tudo: num reforço, o que lá está ainda tem o tamanho antigo. Sem tamanho (na Hyperliquid) é a posição toda
                return len(la) == 1 and ((por or {}).get("falhas") or c.id == "hyperliquid") and p.get(que) and abs(p[que] / pede[que] - 1) < 0.0005 and (la[0].get("qtd") or p["qtd_mercado"]) > p["qtd_mercado"] * 0.999
            so = [que for que in ("stop", "alvo") if not ficou(que)]
            try:
                await c.proteger(quem["moeda"], stop, alvo, p, so)
            except (Erro, *REDE) as x:
                if not por:
                    por = {**{k: quem.get(k) for k in ("corretora", "moeda", "lado", "qtd", "preco", "tinha")}, "id": "", "base": 0, "tipo": "mercado", "sumiu": 0, "t": agora, "sobras": quem.get("sobras", [])}
                    self.d["espera"].append(por)
                # pede: é isto que se continua a tentar pôr, e é isto que a app diz que falta. O que a posição já tinha só vai aí: se alguém o mudar no site da corretora, vale o de lá
                por.update(trouxe, pede=pede, falhas=por.get("falhas", 0) + 1, erro=str(x) or "não respondeu a tempo.")
                por["depois"] = agora + min(5, por["falhas"])  # uma posição sem stop não pode ficar muito tempo à espera
                contar(False)
                self.dados.gravar()
                if await self.passou(c, por, stop, alvo):
                    self.d["espera"].remove(por)
                return True
            log.info("stop e alvo postos em %s %s", c.id, quem["moeda"])
            if por and por.get("falhas", 0) > 1:
                self.avisar(f"O stop e o alvo de {quem['moeda']} já estão na {c.nome}. Tinham falhado à primeira.")
            contar(True)
            if por:  # e as que vinham antes dela
                fora = es[:es.index(por) + 1]
                self.d["espera"] = [e for e in self.d["espera"] if e.get("tipo") != "mercado" or e not in fora]
        for e in es:
            if tem < e["qtd"]:
                e["qtd"], mudou = tem, True
        for e in limites:
            o = abertas.get(e["id"])
            if p and e["qtd"] >= tem * 0.999999 and e.get("tinha") != (tinha := pede if quem else {k: p.get(k) for k in ("stop", "alvo")}):
                e["tinha"], mudou = tinha, True  # é o que a posição fica a ter quando esta ordem executar, mesmo que o stop antigo saia nesse instante
            if e["qtd"] >= tem * 0.999999 and e.get("entrada") != (entrada := p["entrada"] if p else 0):
                e["entrada"], mudou = entrada, True
            if o and e["qtd"] >= tem * 0.999999 and e.get("resta") != o["valor"] / o["preco"]:
                e["resta"], mudou = o["valor"] / o["preco"], True
        return mudou

    @staticmethod
    def repartir(es, cresceu, pode=lambda e: (e.get("quer") or math.inf) - e.get("feito", 0)):
        """Quanto é que cada uma destas ordens limite levou do que a posição cresceu: [(ordem, quantidade)], pela ordem por que o preço as encontra, primeiro as que estão mais perto dele"""
        levam = []
        for e in sorted(es, key=lambda e: (-1 if e["lado"] == "long" else 1) * (e.get("preco") or 0)):
            leva = min(cresceu - sum(x for _, x in levam), pode(e))
            if leva > cresceu * 1e-6:
                levam.append((e, leva))
        return levam

    def quem_executou(self, es, cresceu, abertas, adivinhar, atraso=0):
        """De que ordem limite veio o que a posição cresceu. Devolve a última que executou e que traz stop ou alvo, porque é o dela que passa a valer, quanto levou cada uma, e todas as que
        executaram. adivinhar: a lista das ordens pode vir atrasada, e há uma posição sem stop: em vez de esperar pela certeza, conta a mais próxima. (None, [], []) se não foi
        nenhuma, ou se ainda não se sabe."""
        def executou(e):
            o = abertas.get(e["id"])
            if not o:
                return True if e.get("resta") or e.get("apareceu") or not e["id"] else None  # nunca se viu na lista: ou executou logo, ou ainda não apareceu
            antes = e.get("resta") or e.get("quer")
            return o["valor"] / o["preco"] < antes * (0.999999 if e.get("resta") else 0.98) if antes else None

        def falta(e):
            return (e.get("quer") or math.inf) - e.get("feito", 0)

        def pode(e):  # de uma que só executou em parte, a lista diz quanto foi: o resto do que a posição cresceu é de outras
            o = abertas.get(e["id"])
            return min(falta(e), (e.get("resta") or e.get("quer")) - o["valor"] / o["preco"]) if o and executou(e) else falta(e)
        vivas = [e for e in es if e.get("feito", 0) < (e.get("quer") or math.inf) * 0.98]
        certas, canceladas = ([e for e in vivas if executou(e) is not False and bool(e.get("cancelada")) == x] for x in (False, True))
        levam, foram = [], []
        # Primeiro as que ainda lá estavam da última vez que se viu. O que elas não explicam só pode ser das outras que desapareceram e, por fim, das que nunca se viram na lista
        for grupo in ([e for e in certas if executou(e) and not e.get("sumiu")], [e for e in certas if executou(e)], certas):
            # Onde a lista vem atrasada, uma que ainda lá está pode ter executado mais do que ela diz: as que nunca se viram só contam se nem assim chegar
            resto = cresceu - sum(falta(e) if atraso and grupo is certas else x for e, x in levam)
            if resto > cresceu * 1e-6:
                outras = [e for e in grupo if e not in foram]
                mais = self.repartir(outras, resto, pode)
                levam, foram = levam + mais, foram + [e for e in outras if executou(e) or any(e is x for x, _ in mais)]
        if not levam:  # uma cancelada só conta se não houver mais nenhuma
            levam = self.repartir(canceladas, cresceu) or self.repartir(vivas if adivinhar else [], cresceu)
            if not levam and (outra := [e for e in es if e.get("palpite") and executou(e)]):  # tinha-se adivinhado que esta já executara, e afinal foi agora
                for e in outra:
                    e["feito"] = 0
                levam = self.repartir(outra, cresceu)
            foram = [e for e, _ in levam]
        if not levam:
            return None, [], []
        foram = sorted(foram, key=lambda e: (-1 if e["lado"] == "long" else 1) * (e.get("preco") or 0))
        trazem = self.repartir([e for e in foram if e["stop"] or e["alvo"]], cresceu)
        return (trazem or levam)[-1][0], levam, foram

    async def passou(self, c, e, stop, alvo):
        """Não se conseguiu pôr o stop (ou o alvo). Se foi por o preço já estar para lá dele, a posição já devia ter saído: fecha-se a mercado.
        Confirma-se duas vezes, com uns segundos pelo meio, para não se fechar por um preço errado."""
        s = 1 if e["lado"] == "long" else -1
        px = await c.preco_agora(e["moeda"], "short" if e["lado"] == "long" else "long")
        que = "stop" if stop and s * (px - stop) <= 0 else "alvo" if alvo and s * (px - alvo) >= 0 else ""
        e["passou"] = e.get("passou", 0) + 1 if que and px else 0
        if e["passou"] < 2:
            return False
        if (await c.fechar(e["moeda"], 1))["resta"]:
            return False  # só houve quem levasse uma parte: o resto continua sem stop, e tenta-se outra vez daí a pouco
        self.avisar(f"O preço de {e['moeda']} na {c.nome} já tinha passado o {que} quando o ia pôr. Fechei a posição a mercado.")
        return True

    # ---------- O bot ----------
    def o_bot(self):
        if not self.bot:
            raise Erro(f"O bot não arrancou. {self.bot_erro}")
        return self.bot

    def empurrar(self, texto):
        """Manda um aviso do bot para os dispositivos que os querem. Espera-se uns segundos: as compras do dia seguem todas num aviso só."""
        self.por_dizer.append(texto)
        if not self.a_dizer or self.a_dizer.done():
            self.a_dizer = asyncio.create_task(self.dizer_tudo())

    async def dizer_tudo(self):
        while self.por_dizer:
            await asyncio.sleep(6)
            textos, self.por_dizer = self.por_dizer, []
            await self.empurra.mandar("\n".join(textos))

    def como_esta(self):
        return web.json_response({**self.o_bot().resumo(), "chave": self.empurra.publica, "inscritos": [x["endpoint"] for x in self.bot.d["inscritos"]],
                                  "versao": VERSAO, **{k: self.outros[k].resumo() if k in self.outros else {"avaria": self.outros_erro.get(k, "")} for k in ("retiradas", "desbloqueios")}})

    async def ver_bot(self, req):
        return self.como_esta()

    async def mudar_bot(self, req):
        self.o_bot().mudar(await self.corpo(req))
        return self.como_esta()

    async def confirmar_bot(self, req):
        j = await self.corpo(req)
        sem = j.get("sem") or []
        if not isinstance(sem, list):
            raise Erro("O pedido não tem o formato certo.")
        self.o_bot().confirmar(j.get("hora"), [str(x) for x in sem])
        return self.como_esta()

    async def vender_bot(self, req):
        self.o_bot().largar((await self.corpo(req)).get("id"))
        return self.como_esta()

    async def recomecar_bot(self, req):
        await self.o_bot().recomecar(self.num(await self.corpo(req), "capital", 99.99, 1e6))
        return self.como_esta()

    async def mudar_outro(self, req):
        """Ligar e desligar as retiradas ou os desbloqueios"""
        j, nome = await self.corpo(req), req.path.rsplit("/", 1)[1]
        self.o_bot()
        if nome not in self.outros:
            raise Erro(self.outros_erro[nome])
        self.outros[nome].mudar(j)
        return self.como_esta()

    async def avisos_bot(self, req):
        """Este browser quer receber os avisos, ou deixou de querer (sair)."""
        j = await self.corpo(req)
        self.o_bot()
        if j.get("sair"):
            self.empurra.sair(str(j["sair"]))
        else:
            self.empurra.inscrever(j)
            await self.empurra.mandar("Os avisos do bot estão ligados neste dispositivo.")
        return self.como_esta()

    def app(self):
        a = web.Application(middlewares=[self.porteiro], client_max_size=20000)
        a.add_routes([web.get("/api/estado", self.estado), web.get("/api/conta", self.conta), web.put("/api/limites", self.limites),
                      web.put("/api/corretoras/{id}", self.ligar), web.delete("/api/corretoras/{id}", self.desligar),
                      web.post("/api/ordens", self.abrir), web.post("/api/ordens/cancelar", self.cancelar),
                      web.post("/api/posicoes/fechar", self.fechar), web.post("/api/posicoes/fechar-limite", self.fechar_limite), web.post("/api/posicoes/stop-parcial", self.stop_parcial), web.post("/api/posicoes/ajustar", self.ajustar),
                      web.get("/api/bot", self.ver_bot), web.put("/api/bot", self.mudar_bot), web.post("/api/bot/confirmar", self.confirmar_bot), web.post("/api/bot/vender", self.vender_bot),
                      web.post("/api/bot/recomecar", self.recomecar_bot), web.put("/api/bot/avisos", self.avisos_bot),
                      web.put("/api/bot/retiradas", self.mudar_outro), web.put("/api/bot/desbloqueios", self.mudar_outro),
                      web.route("OPTIONS", "/{tudo:.*}", self.estado)])
        a.on_startup.append(self.arrancar)
        a.on_cleanup.append(self.parar)
        return a


def principal():
    p = argparse.ArgumentParser(description="Servidor do Futures Cockpit")
    p.add_argument("--senha", action="store_true", help="cria uma senha de acesso nova e mostra-a")
    p.add_argument("--teto", type=float, help="valor máximo, em dólares, a que o limite por ordem pode chegar")
    p.add_argument("--dados", default=os.environ.get("COCKPIT_DADOS", "~/.futurescockpit"), help="pasta onde ficam as chaves")
    p.add_argument("--porta", type=int, default=int(os.environ.get("COCKPIT_PORTA", "8787")))
    a = p.parse_args()
    dados = Dados(a.dados)
    if a.teto:
        dados.d["limites"].update(teto=a.teto, ordem=min(a.teto, dados.d["limites"]["ordem"]))
        dados.gravar()
        print(f"Teto por ordem: {a.teto:g} $")
    if a.senha:
        senha = secrets.token_urlsafe(24)
        dados.d["senha"] = resumo(senha)
        dados.gravar()
        print(f"Senha de acesso (guarda-a, não volta a aparecer):\n\n  {senha}\n")
    if a.senha or a.teto:
        return
    if not dados.d["senha"]:
        sys.exit("Falta criar a senha: python servidor.py --senha")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    # Só escuta neste computador. Para lhe chegar de fora com HTTPS usa-se o Tailscale (ver LEIA-ME.md)
    web.run_app(Servidor(dados).app(), host="127.0.0.1", port=a.porta, access_log=None, print=lambda *_: log.info("a correr em http://127.0.0.1:%d", a.porta))


if __name__ == "__main__":
    principal()
