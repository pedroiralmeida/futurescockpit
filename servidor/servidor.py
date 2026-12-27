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

from corretoras import CORRETORAS, Erro

VERSAO = "1.2"  # 1.1: ordens limite que só fecham (rota /api/posicoes/fechar-limite). 1.2: stops parciais (/api/posicoes/stop-parcial)
log = logging.getLogger("cockpit")
ORIGENS = os.environ.get("COCKPIT_ORIGENS", "https://pedroiralmeida.github.io,http://localhost:8123").split(",")


SO_FECHAM = ("fecho", "stop")  # ordens que só reduzem uma posição: as limite de fecho e os stops parciais


class Dados:
    """Ficheiro com a senha (só o resumo), as chaves e os limites. Só o dono do processo o pode ler."""

    def __init__(self, pasta):
        self.f = Path(pasta).expanduser() / "dados.json"
        self.f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.d = {"senha": "", "corretoras": {}, "limites": {"ordem": 50, "teto": 1000}, "espera": []}
        if self.f.exists():
            self.d.update(json.loads(self.f.read_text("utf-8")))

    def gravar(self):
        tmp = self.f.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            json.dump(self.d, f, indent=1)
        os.replace(tmp, self.f)


def resumo(senha):
    return hashlib.sha256(senha.encode()).hexdigest()


class Servidor:
    ESPERA = 30  # segundos
    ORFA = 10  # segundos seguidos sem posição até se cancelar uma ordem de fecho
    RONDA = 15  # de quantos em quantos segundos se vão ver as ordens de fecho, enquanto as houver

    def __init__(self, dados):
        self.dados, self.d = dados, dados.d
        self.ligadas, self.trincos, self.pedidos = {}, {i: asyncio.Lock() for i in CORRETORAS}, {}
        self.orfas, self.a_tirar = {}, {}  # ordens de fecho vistas sem posição (desde quando) e as que estão a ser canceladas
        # corretoras onde ir ver as ordens de fecho (no arranque, todas), desde quando não se vê lá nenhuma, e o último aviso
        self.com_fechos, self.vazia, self.avisos = set(CORRETORAS), {}, {}
        self.http, self.acorda = None, asyncio.Event()

    async def arrancar(self, app):
        self.http = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20))
        for i, cred in self.d["corretoras"].items():
            self.ligadas[i] = CORRETORAS[i](self.http, cred)
        self.tarefa, self.ronda = asyncio.create_task(self.vigiar()), asyncio.create_task(self.rondar())

    async def parar(self, app):
        self.tarefa.cancel()
        self.ronda.cancel()
        await self.http.close()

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
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                log.warning("ligação: %r", e)
                r = web.json_response({"detail": "A corretora não respondeu a tempo. Vê no site dela se a ordem entrou antes de repetires."}, status=504)
            except Exception:
                log.exception("erro em %s", req.path)
                r = web.json_response({"detail": "O servidor teve um erro inesperado. Os detalhes estão no registo dele."}, status=500)
        r.headers.update(cab)
        return r

    # ---------- Ajudas ----------
    def qual(self, i):
        if i not in self.ligadas:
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
        """O mesmo pedido, repetido por um toque a mais ou por uma ligação que falhou, só se executa uma vez."""
        if not isinstance(pedido, str) or not 6 <= len(pedido) <= 64:
            raise Erro("Falta a identificação do pedido.")
        if pedido not in self.pedidos:
            while len(self.pedidos) > 500:
                self.pedidos.pop(next(iter(self.pedidos)))
            self.pedidos[pedido] = asyncio.ensure_future(fn())
        return await asyncio.shield(self.pedidos[pedido])

    # ---------- Rotas ----------
    async def estado(self, req):
        return web.json_response({"versao": VERSAO, "limites": self.d["limites"],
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
        self.d["espera"] = [e for e in self.d["espera"] if e["corretora"] != i]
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
            except (Erro, aiohttp.ClientError, asyncio.TimeoutError) as e:
                return i, None, str(e) if isinstance(e, Erro) else "Não respondeu a tempo."
        out = {"saldos": {}, "posicoes": [], "ordens": [], "erros": {}}
        for i, c, erro in await asyncio.gather(*(uma(i, c) for i, c in self.ligadas.items())):
            if erro:
                out["erros"][i] = erro
                continue
            out["saldos"][i] = c["saldo"]
            out["posicoes"] += [{k: v for k, v in p.items() if k not in ("saidas", "qtd_mercado")} for p in c["posicoes"]]
            for o in c["ordens"]:
                if o.get("tipo") not in SO_FECHAM:
                    e = next((e for e in self.d["espera"] if e["id"] == o["id"]), {})
                    out["ordens"].append({**o, "alav": o["alav"] or e.get("alav"), "stop": e.get("stop"), "alvo": e.get("alvo")})
            out["ordens"] += [{k: v for k, v in o.items() if k != "qtd_mercado" and v is not None} for o in self.fechos(i, c)]
        return web.json_response(out)

    # ---------- Ordens que só fecham: as limite e os stops parciais ----------
    def fechos(self, i, conta):
        """Das ordens de fecho de uma corretora, devolve as que ainda têm posição. Uma que ficou sem ela (a posição saiu no stop
        ou no alvo, foi liquidada, ou fechada no site da corretora) não pode ficar à espera: mais tarde reduzia uma posição
        nova. Não se mostra à app, e cancela-se depois de a ver assim durante uns segundos seguidos, para uma leitura atrasada
        da corretora não deitar fora uma ordem boa. Aqui contam as ordens limite de fecho e os stops parciais; no stop e no alvo da posição
        toda ninguém mexe."""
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
        except (Erro, aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("a cancelar uma ordem de fecho de %s na %s: %s", o["moeda"], i, e)
        except Exception:
            log.exception("a cancelar uma ordem de fecho de %s na %s", o["moeda"], i)
        finally:
            self.a_tirar.pop((i, o["id"]), None)
            self.orfas.pop((i, o["id"]), None)  # se não deu, a contagem recomeça e tenta-se outra vez daí a pouco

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
                except (Erro, aiohttp.ClientError, asyncio.TimeoutError) as e:
                    if self.avisos.get(i) != str(e):  # uma corretora em baixo não enche o registo com a mesma linha
                        log.warning("a ver as ordens de fecho na %s: %s", i, e)
                    self.avisos[i] = str(e)
                except Exception:
                    log.exception("a ver as ordens de fecho na %s", i)

    async def abrir(self, req):
        j = await self.corpo(req)
        c = self.qual(j.get("corretora"))
        o = {"moeda": str(j.get("moeda", "")), "lado": j.get("lado"), "tipo": j.get("tipo"), "valor": self.num(j, "valor"), "alav": int(self.num(j, "alav", 0.99, 100)),
             "stop": self.num(j, "stop", opcional=True), "alvo": self.num(j, "alvo", opcional=True), "preco": self.num(j, "preco", opcional=True), "pedido": str(j.get("pedido"))}
        if o["lado"] not in ("long", "short") or o["tipo"] not in ("mercado", "limite") or (o["tipo"] == "limite" and not o["preco"]):
            raise Erro("A ordem não está completa.")
        if o["valor"] > self.d["limites"]["ordem"] * 1.0001:
            raise Erro(f"O servidor só aceita ordens até {self.d['limites']['ordem']:g} $. Podes mudar isso em Conta.")

        async def fazer():
            async with self.trincos[c.id]:
                log.info("abrir %s %s %s %.2f$ %sx %s", c.id, o["moeda"], o["lado"], o["valor"], o["alav"], o["tipo"])
                r = await c.abrir(o)
                if r.get("ordem") and (o["stop"] or o["alvo"]) and c.id != "hyperliquid":
                    self.d["espera"].append({"id": r["ordem"], "corretora": c.id, "moeda": o["moeda"], "lado": o["lado"], "stop": o["stop"], "alvo": o["alvo"], "alav": o["alav"], "qtd": r["antes"], "sumiu": 0})
                    self.dados.gravar()
                    self.acorda.set()
                return {k: v for k, v in r.items() if k not in ("posicao", "antes")}
        return web.json_response(await self.uma_vez(j.get("pedido"), fazer))

    async def fechar(self, req):
        j = await self.corpo(req)
        c, moeda, fracao = self.qual(j.get("corretora")), str(j.get("moeda", "")), self.num(j, "fracao", 0, 1)

        async def fazer():
            async with self.trincos[c.id]:
                log.info("fechar %s %s %.0f%%", c.id, moeda, fracao * 100)
                return await c.fechar(moeda, fracao)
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
            await c.ajustar(moeda, stop, alvo)
        return web.json_response({"feito": True})

    async def cancelar(self, req):
        j = await self.corpo(req)
        c = self.qual(j.get("corretora"))
        async with self.trincos[c.id]:
            log.info("cancelar %s %s", c.id, j.get("id"))
            await c.cancelar(str(j.get("moeda", "")), str(j.get("id", "")))
        # O pedido à espera sai sozinho daí a pouco (ver tratar): se a ordem já tinha executado em parte, ainda faz falta
        return web.json_response({"feito": True})

    # ---------- Stops das ordens limite ----------
    async def vigiar(self):
        """Na Kraken e na Bitstamp não se pode mandar o stop agarrado a uma ordem limite. Ficam aqui à espera e vão para a
        corretora assim que a ordem executa, mesmo que seja só em parte."""
        while True:
            if self.d["espera"]:
                await asyncio.sleep(2)
            else:
                self.acorda.clear()
                await self.acorda.wait()
            for i in {e["corretora"] for e in self.d["espera"]}:
                if i in self.ligadas:
                    try:
                        async with self.trincos[i]:
                            await self.tratar(self.ligadas[i])
                    except (Erro, aiohttp.ClientError, asyncio.TimeoutError) as e:
                        log.warning("à espera de ordens na %s: %s", i, e)
                    except Exception:
                        log.exception("à espera de ordens na %s", i)

    async def tratar(self, c):
        conta = await c.conta()
        abertas, mudou = {o["id"] for o in conta["ordens"]}, False
        for e in [e for e in self.d["espera"] if e["corretora"] == c.id]:
            p = next((p for p in conta["posicoes"] if p["moeda"] == e["moeda"] and p["lado"] == e["lado"]), None)
            if p and p["qtd"] > e["qtd"] * 1.000001:  # a ordem executou mais um bocado
                await c.proteger(e["moeda"], e["stop"] or p.get("stop"), e["alvo"] or p.get("alvo"), p)
                log.info("stop e alvo postos em %s %s", c.id, e["moeda"])
                e["qtd"], mudou = p["qtd"], True
            # A ordem pode desaparecer da lista uns segundos antes de a posição aparecer (e a Bitstamp demora até 10 segundos
            # a mostrar uma ordem nova): só se deixa de vigiar depois de 30 segundos seguidos sem a ver
            if e["id"] in abertas:
                e["sumiu"] = 0
            elif not e["sumiu"]:
                e["sumiu"] = time.time()
            elif time.time() - e["sumiu"] > self.ESPERA:
                self.d["espera"].remove(e)
                mudou = True
        if mudou:
            self.dados.gravar()

    def app(self):
        a = web.Application(middlewares=[self.porteiro], client_max_size=20000)
        a.add_routes([web.get("/api/estado", self.estado), web.get("/api/conta", self.conta), web.put("/api/limites", self.limites),
                      web.put("/api/corretoras/{id}", self.ligar), web.delete("/api/corretoras/{id}", self.desligar),
                      web.post("/api/ordens", self.abrir), web.post("/api/ordens/cancelar", self.cancelar),
                      web.post("/api/posicoes/fechar", self.fechar), web.post("/api/posicoes/fechar-limite", self.fechar_limite), web.post("/api/posicoes/stop-parcial", self.stop_parcial), web.post("/api/posicoes/ajustar", self.ajustar),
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
