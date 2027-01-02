"""Corretoras a fingir, para testar o servidor sem contas nem dinheiro. Respondem com o formato da documentação de cada
uma, verificam as assinaturas e guardam posições e ordens em memória."""
import asyncio
import base64
import hashlib
import hmac
import itertools
import json
import time
import uuid
from urllib.parse import parse_qsl

from aiohttp import web

PRECOS = {"BTC": 50000.0, "SOL": 100.0, "PEPE": 0.00001}


class Base:
    def __init__(self):
        self.pos, self.ordens, self.saldo, self.falhar_stop, self.registo = {}, {}, 1000.0, 0, []
        self.esquece_reduz = False  # para experimentar uma corretora que aceitasse a ordem limite sem a pôr a só reduzir
        self.PX = dict(self.PX)  # cada uma com os seus preços, para se poderem mexer
        # Avarias: corta tira a ligação às próximas ordens, antes de as executar ("antes") ou sem dizer que as executou ("depois"); None deixa
        # passar uma. Com "pagina" também executa, mas responde com uma página de erro, com "pagina 200" com uma página que diz que está tudo bem, e com
        # "não sei" com o erro da Bitstamp para quando não teve confirmação a tempo. parcial executa só essa parte de uma ordem a mercado.
        # falhar_cancelar recusa os próximos pedidos de cancelar. em_baixo tira a ligação a tudo, ou responde a tudo com essa página ("pagina") ou com a de quem não deixa entrar ("recusada").
        # pendurada aceita os pedidos e não responde.
        self.corta, self.parcial, self.falhar_cancelar, self.em_baixo, self.pendurada = [], 1.0, 0, False, False

    def cortar(self, req):
        """A avaria marcada para esta ordem. 'antes' fecha logo a ligação."""
        c = self.corta.pop(0) if self.corta else None
        if c == "antes":
            req.transport.close()
        return c

    @staticmethod
    def estragada(req, como, r=None):
        """Em vez da resposta: uma página de erro de quem está à frente da corretora, ou nada"""
        if como == "pagina":
            return web.Response(text="<html><h1>502 Bad Gateway</h1></html>", status=502, content_type="text/html")
        if como == "recusada":
            return web.Response(text="<html><head><META NAME='ROBOTS'></head></html>", status=403, content_type="text/html")
        if como == "pagina 200":
            return web.Response(text="<html><h1>Just a moment...</h1></html>", content_type="text/html")
        if como == "não sei":
            return web.json_response({"status": "error", "reason": "Your request timed out before order confirmation.", "response_code": "500.016"}, status=400)
        if como:
            req.transport.close()
        return r

    def executar(self, s, compra, q, px, reduz):
        """Mexe na posição (positiva = long). Devolve a quantidade executada."""
        p, q = self.pos.get(s, {"q": 0.0, "px": 0.0, "alav": 1}), round(q * self.parcial, 6 if self.parcial == 1 else 2)
        if reduz:
            if p["q"] == 0 or (p["q"] > 0) == compra:
                return 0
            q = min(q, abs(p["q"]))
        novo = p["q"] + (q if compra else -q)
        if not reduz:
            p["px"] = (p["px"] * abs(p["q"]) + px * q) / (abs(p["q"]) + q)
        p["q"] = round(novo, 10)
        self.pos[s] = p
        if p["q"] == 0:
            del self.pos[s]
        return q


class KrakenFalsa(Base):
    CHAVE, SEGREDO = "chave-kraken", base64.b64encode(b"segredo de teste da kraken 123456").decode()
    PASSOS = {"PF_XBTUSD": (1, 4), "PF_SOLUSD": (0.01, 2)}
    PX = {"PF_XBTUSD": 50000.0, "PF_SOLUSD": 100.0}

    def __init__(self):
        super().__init__()
        self.alav = {}

    def auth(self, req, rota):
        dados = req.rel_url.raw_query_string
        r = hashlib.sha256((dados + "/api/v3/" + rota).encode()).digest()
        a = base64.b64encode(hmac.new(base64.b64decode(self.SEGREDO), r, hashlib.sha512).digest()).decode()
        return req.headers.get("APIKey") == self.CHAVE and req.headers.get("Authent") == a

    async def tratar(self, req):
        rota, q = req.match_info["rota"], dict(req.query)
        ok = lambda **x: web.json_response({"result": "success", "serverTime": "2026-12-26T00:00:00Z", **x})
        self.registo.append((req.method, rota, q))
        if (fora := self.estragada(req, self.em_baixo)) is not None:
            return fora
        if rota == "instruments":
            return ok(instruments=[{"symbol": s, "tickSize": t, "contractValueTradePrecision": c, "tradeable": True} for s, (t, c) in self.PASSOS.items()])
        if rota.startswith("tickers/"):
            p = self.PX[rota[8:]]
            return ok(ticker={"symbol": rota[8:], "bid": p * 0.9999, "ask": p * 1.0001, "markPrice": p, "last": p})
        if not self.auth(req, rota):
            return web.json_response({"result": "error", "error": "authenticationError"})
        if rota == "accounts":
            return ok(accounts={"flex": {"type": "multiCollateralMarginAccount", "portfolioValue": self.saldo, "availableMargin": self.saldo * 0.8}})
        if rota == "openpositions":
            return ok(openPositions=[{"side": "long" if p["q"] > 0 else "short", "symbol": s, "price": p["px"], "size": abs(p["q"]), "unrealizedFunding": None, "maxFixedLeverage": self.alav.get(s)} for s, p in self.pos.items()])
        if rota == "openorders":
            return ok(openOrders=list(self.ordens.values()))
        if rota == "leveragepreferences" and req.method == "PUT":
            self.alav[q["symbol"]] = float(q["maxLeverage"])
            return ok()
        if rota == "cancelorder":
            if self.falhar_cancelar:
                self.falhar_cancelar -= 1
                return web.json_response({"result": "error", "error": "Server Error"})
            return ok(cancelStatus={"status": "cancelled" if self.ordens.pop(q["order_id"], None) else "notFound"})
        if rota == "sendorder":
            oid, s, compra, n = str(uuid.uuid4()), q["symbol"], q["side"] == "buy", float(q["size"])
            passo, casas = self.PASSOS[s]
            corte = self.cortar(req)
            if corte == "antes":
                return ok()

            def estado(x, ev=()):
                return self.estragada(req, corte, ok(sendStatus={"status": x, "order_id": oid, "orderEvents": list(ev)}))
            if abs(round(n, casas) - n) > 1e-9 or n <= 0:
                return estado("invalidSize")
            for k in ("stopPrice", "limitPrice"):
                if k in q and abs(float(q[k]) / passo - round(float(q[k]) / passo)) > 1e-6:
                    return estado("invalidPrice")
            if q["orderType"] in ("stp", "take_profit"):
                if self.falhar_stop:
                    self.falhar_stop -= 1
                    return estado("invalidPrice")
                if q.get("reduceOnly") == "true" and s not in self.pos:
                    return estado("wouldNotReducePosition")
                self.ordens[oid] = {"order_id": oid, "symbol": s, "side": q["side"], "orderType": "take_profit" if q["orderType"] == "take_profit" else "stop", "stopPrice": float(q["stopPrice"]), "unfilledSize": n, "reduceOnly": not self.esquece_reduz, "triggerSignal": q["triggerSignal"], "cliOrdId": q.get("cliOrdId"),
                                    "receivedTime": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())}
                return estado("placed", [{"type": "PLACE"}])
            if q["orderType"] == "lmt":
                reduz = q.get("reduceOnly") == "true" and not self.esquece_reduz
                if reduz and (s not in self.pos or (self.pos[s]["q"] > 0) == compra):
                    return estado("wouldNotReducePosition")
                self.ordens[oid] = {"order_id": oid, "cliOrdId": q.get("cliOrdId"), "symbol": s, "side": q["side"], "orderType": "lmt", "limitPrice": float(q["limitPrice"]), "unfilledSize": n, "filledSize": 0, "reduceOnly": reduz,
                                    "receivedTime": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())}
                return estado("placed", [{"type": "PLACE"}])
            if not q.get("reduceOnly") and n * self.PX[s] / self.alav.get(s, 1) > self.saldo:
                return estado("insufficientAvailableFunds")
            if not self.executar(s, compra, n, self.PX[s], q.get("reduceOnly") == "true"):
                return estado("wouldNotReducePosition")
            return estado("placed", [{"type": "EXECUTION", "price": self.PX[s], "amount": n}])
        return web.json_response({"result": "error", "error": "notFound"}, status=404)

    def disparar(self, s, px):
        """O preço chegou a px: os stops que lá estão fecham a parte deles"""
        for oid, o in list(self.ordens.items()):
            if o["symbol"] == s and o["orderType"] == "stop" and (px <= o["stopPrice"] if o["side"] == "sell" else px >= o["stopPrice"]):
                self.executar(s, o["side"] == "buy", o["unfilledSize"], px, o["reduceOnly"])
                del self.ordens[oid]

    def executar_limite(self, parte=1.0):
        """A ordem limite encontra do outro lado quem a queira (toda ou em parte)."""
        for oid, o in list(self.ordens.items()):
            if o["orderType"] == "lmt":
                q = round(o["unfilledSize"] * parte, self.PASSOS[o["symbol"]][1])
                self.executar(o["symbol"], o["side"] == "buy", q, o["limitPrice"], o["reduceOnly"])
                o["unfilledSize"] -= q
                if o["unfilledSize"] < 1e-9:
                    del self.ordens[oid]

    def app(self):
        a = web.Application()
        a.router.add_route("*", "/derivatives/api/v3/{rota:.*}", self.tratar)
        return a


class BitstampFalsa(Base):
    CHAVE, SEGREDO = "chave-bitstamp", "segredo-bitstamp"
    PX = {"btcusd-perp": 50000.0, "solusd-perp": 100.0}
    NOMES = {"btcusd-perp": "BTC/USD-PERP", "solusd-perp": "SOL/USD-PERP"}

    def __init__(self):
        super().__init__()
        self.parada = False  # o mercado aceita ordens limite, mas nada executa
        self.alav, self.nonces, self.lista, self.lista_t, self.cache, self.diz_reduz = {}, set(), [], 0, 10, False
        self.ids = itertools.count(1453282316578816)

    async def auth(self, req):
        h, corpo = req.headers, await req.text()
        msg = f"BITSTAMP {self.CHAVE}{req.method}{req.host}{req.path}{req.headers.get('Content-Type', '') if corpo else ''}{h.get('X-Auth-Nonce')}{h.get('X-Auth-Timestamp')}v2{corpo}"
        bom = hmac.new(self.SEGREDO.encode(), msg.encode(), hashlib.sha256).hexdigest()
        if h.get("X-Auth") != f"BITSTAMP {self.CHAVE}" or h.get("X-Auth-Signature") != bom:
            return "API0005"
        if not corpo and "Content-Type" in h:
            return "API0020"
        if h["X-Auth-Nonce"] in self.nonces or len(h["X-Auth-Nonce"]) != 36:
            return "API0014"
        self.nonces.add(h["X-Auth-Nonce"])
        return ""

    def abertas(self):
        # Como a verdadeira: a lista fica guardada 10 segundos
        if time.time() - self.lista_t > self.cache:
            self.lista, self.lista_t = [dict(o) for o in self.ordens.values()], time.time()
        return self.lista

    async def tratar(self, req):
        rota = req.match_info["rota"].strip("/")
        J = web.json_response
        if self.pendurada:
            await asyncio.sleep(30)
        if (fora := self.estragada(req, self.em_baixo)) is not None:
            return fora
        if rota == "markets":
            return J([{"name": n, "market_symbol": s, "market_type": "PERPETUAL", "trading": "Enabled", "matching": "Disabled" if self.parada else "Enabled", "counter_decimals": 0 if "btc" in s else 2, "base_decimals": 5 if "btc" in s else 1, "minimum_order_value": "10", "minimum_order_amount": "0.00001" if "btc" in s else "0.1"} for s, n in self.NOMES.items()])
        if rota.startswith("ticker/"):
            p = self.PX[rota[7:]]
            return J({"bid": str(p * 0.9999), "ask": str(p * 1.0001), "last": str(p), "mark_price": str(p)})
        erro = await self.auth(req)
        if erro:
            return J({"status": "error", "reason": "Authentication failed", "code": erro}, status=403)
        corpo = await req.text()
        q = json.loads(corpo) if req.content_type == "application/json" and corpo else dict(parse_qsl(corpo))
        self.registo.append((req.method, rota, q))
        if rota == "margin_info":
            return J({"account_margin": str(self.saldo), "account_margin_available": str(self.saldo * 0.7), "account_margin_currency": "USD"})
        if rota == "open_positions":
            return J([{"id": "9", "market": self.NOMES[s], "margin_mode": "ISOLATED", "entry_price": str(p["px"]), "leverage": str(self.alav.get(s, 1)), "size": str(abs(p["q"])), "side": "LONG" if p["q"] > 0 else "SHORT",
                       "collateral_reserved": str(abs(p["q"]) * p["px"] / self.alav.get(s, 1)), "estimated_liquidation_price": "35000", "mark_price": str(self.PX[s])} for s, p in self.pos.items()])
        if rota == "open_orders":
            return J(self.abertas())
        if rota.startswith("open_orders/"):
            return J([o for o in self.abertas() if o["market"] == self.NOMES[rota[12:]]])
        if rota == "leverage_settings":
            s = next(k for k, n in self.NOMES.items() if n == q["market"])
            self.alav[s] = float(q["leverage"])
            return J({"market": q["market"], "leverage_current": q["leverage"]}, status=201)
        if rota == "cancel_order":
            if self.falhar_cancelar:
                self.falhar_cancelar -= 1
                return J({"error": "Order cancellation failed due to internal error. Please try again."})  # com o estado 200, como diz a documentação dela
            if not self.ordens.pop(q["id"], None):
                return J({"status": "error", "reason": "Order not found"}, status=400)
            return J({"id": int(q["id"]), "status": "Canceled"})
        lado, *resto = rota.split("/")
        if lado in ("buy", "sell"):
            s, compra, n, oid = resto[-1], lado == "buy", float(q["amount"]), str(next(self.ids))
            corte = self.cortar(req)
            if corte == "antes":
                return J({})
            assert q["margin_mode"] == "ISOLATED" and q["leverage"]
            base = {"id": oid, "market": self.NOMES[s], "type": "0" if compra else "1", "amount": q["amount"], "leverage": q["leverage"], "reduce_only": q.get("reduce_only") == "true", "client_order_id": q.get("client_order_id")}
            if q.get("subtype") in ("STOP_LOSS", "TAKE_PROFIT"):
                if self.falhar_stop:
                    self.falhar_stop -= 1
                    return J({"status": "error", "reason": {"stop_price": ["Invalid stop price."]}}, status=400)
                self.ordens[oid] = {**base, "reduce_only": base["reduce_only"] and not self.esquece_reduz, "subtype": q["subtype"], "stop_price": q["stop_price"], "trigger": q["trigger"], "price": "0", "datetime": time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())}
            elif resto[0] == "market":
                if not self.executar(s, compra, n, self.PX[s], base["reduce_only"]):
                    return J({"status": "error", "reason": "Reduce only order would increase position"}, status=400)
            else:
                base["reduce_only"] = base["reduce_only"] and not self.esquece_reduz
                if base["reduce_only"] and (s not in self.pos or (self.pos[s]["q"] > 0) == compra):
                    return J({"status": "error", "reason": "Reduce only order would increase position"}, status=400)
                self.ordens[oid] = {**base, "subtype": "LIMIT", "price": q["price"], "datetime": time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())}
            return self.estragada(req, corte, J({"id": oid, "market": self.NOMES[s], "amount": q["amount"], **({"reduce_only": base["reduce_only"]} if self.diz_reduz else {})}))
        return J({"status": "error", "reason": "Not found"}, status=404)

    def disparar(self, s, px):
        for oid, o in list(self.ordens.items()):
            if o["market"] == self.NOMES[s] and o["subtype"] == "STOP_LOSS" and (px <= float(o["stop_price"]) if o["type"] == "1" else px >= float(o["stop_price"])):
                self.executar(s, o["type"] == "0", float(o["amount"]), px, o["reduce_only"])
                del self.ordens[oid]

    def executar_limite(self, parte=1.0):
        for oid, o in list(self.ordens.items()):
            if o["subtype"] == "LIMIT":
                s, q = next(k for k, n in self.NOMES.items() if n == o["market"]), round(float(o["amount"]) * parte, 1 if "SOL" in o["market"] else 5)
                self.executar(s, o["type"] == "0", q, float(o["price"]), o["reduce_only"])
                o["amount"] = str(round(float(o["amount"]) - q, 6))
                if float(o["amount"]) <= 0:
                    del self.ordens[oid]

    def app(self):
        a = web.Application()
        a.router.add_route("*", "/api/v2/{rota:.*}", self.tratar)
        return a


class HyperliquidFalsa(Base):
    """Aceita só ações assinadas pela API wallet certa (recupera o endereço a partir da assinatura)."""
    MOEDAS = [("BTC", 5), ("SOL", 2), ("kPEPE", 0)]
    PX = {"BTC": 50000.0, "SOL": 100.0, "kPEPE": 0.01}

    def __init__(self, dono, agente, modo="default"):
        super().__init__()
        self.dono, self.agente, self.modo, self.alav, self.ids, self.leituras = dono, agente, modo, {}, itertools.count(1000), 0
        self.peso = self.falhar_lista = 0  # o que se gastou a ler, e quantas vezes não deixa ler a lista das ordens depois de um stop entrar

    async def info(self, req):
        q = await req.json()
        t, J = q["type"], web.json_response
        self.leituras += 1
        self.peso += 2 if t in ("clearinghouseState", "spotClearinghouseState", "allMids", "l2Book", "orderStatus") else 60 if t == "userRole" else 20  # só deixa gastar 1200 por minuto
        if t == "frontendOpenOrders" and self.falhar_lista and any(o["isTrigger"] and o.get("cloid") for o in self.ordens.values()):
            self.falhar_lista -= 1
            return J(None, status=429)
        if (fora := self.estragada(req, self.em_baixo)) is not None:
            return fora
        if t == "meta":
            return J({"universe": [{"name": n, "szDecimals": d, "maxLeverage": 40} for n, d in self.MOEDAS]})
        if t == "allMids":
            return J({k: str(v) for k, v in self.PX.items()})
        if t == "extraAgents":
            return J([])
        if t == "userRole":
            return J({"role": "agent", "data": {"user": self.dono}} if q["user"].lower() == self.agente.lower() else {"role": "missing"})
        if t == "userAbstraction":
            return J(self.modo)
        if t == "spotClearinghouseState":
            return J({"balances": [{"coin": "USDC", "total": "777", "hold": "77"}] if self.modo == "unifiedAccount" else []})
        if t == "clearinghouseState":
            assert q["user"] == self.dono
            return J({"marginSummary": {"accountValue": str(self.saldo)}, "withdrawable": str(self.saldo * 0.6), "assetPositions": [
                {"type": "oneWay", "position": {"coin": s, "szi": str(p["q"]), "entryPx": str(p["px"]), "leverage": {"type": "isolated", "value": self.alav.get(s, 1)}, "positionValue": str(abs(p["q"]) * self.PX[s]),
                                                "marginUsed": str(abs(p["q"]) * p["px"] / self.alav.get(s, 1)), "liquidationPx": str(p["px"] * 0.7), "unrealizedPnl": "1.5"}} for s, p in self.pos.items()]})
        if t == "frontendOpenOrders":
            return J([o for o in self.ordens.values() if not o.get("filha")])
        return J({"erro": t}, status=422)

    async def exchange(self, req):
        from hyperliquid.utils.signing import recover_agent_or_user_from_l1_action
        q = await req.json()
        a = q["action"]
        quem = recover_agent_or_user_from_l1_action(a, q["signature"], q["vaultAddress"], q["nonce"], q["expiresAfter"], False)
        self.registo.append(a)
        if quem.lower() != self.agente.lower():
            return web.json_response({"status": "err", "response": f"User or API Wallet {quem} does not exist."})
        ok = lambda tipo, est=None: web.json_response({"status": "ok", "response": {"type": tipo, **({"data": {"statuses": est}} if est is not None else {})}})
        nome = lambda i: self.MOEDAS[i][0]
        if a["type"] == "updateLeverage":
            assert a["isCross"] is False
            self.alav[nome(a["asset"])] = a["leverage"]
            return ok("default")
        if a["type"] == "cancel":
            if self.falhar_cancelar:
                self.falhar_cancelar -= 1
                return web.json_response({"status": "err", "response": "Internal error"})
            def tirar(oid):
                o = self.ordens.pop(oid, None)
                if o and not o["isTrigger"]:  # o stop e o alvo que ainda vinham agarrados a ela vão atrás
                    self.ordens = {k: x for k, x in self.ordens.items() if not (x.get("filha") and x["coin"] == o["coin"])}
                return o
            return ok("cancel", ["success" if tirar(c["o"]) else {"error": "Order was never placed, already canceled, or filled. asset=0"} for c in a["cancels"]])
        assert a["type"] == "order" and "builder" not in a
        est, corte = [], self.cortar(req)
        if corte == "antes":
            return ok("order", [])
        for i, o in enumerate(a["orders"]):
            s, oid, px, n = nome(o["a"]), next(self.ids), float(o["p"]), float(o["s"])
            algs = len(o["p"].replace(".", "").lstrip("0"))
            if algs > 5 and "." in o["p"]:
                est.append({"error": "Order has invalid price."})
            elif "trigger" in o["t"]:
                if self.falhar_stop:
                    self.falhar_stop -= 1
                    est.append({"error": "Invalid TP/SL price. asset=0"})
                    continue
                self.ordens[oid] = {"coin": s, "oid": oid, "isTrigger": True, "triggerPx": o["t"]["trigger"]["triggerPx"], "orderType": "Take Profit Market" if o["t"]["trigger"]["tpsl"] == "tp" else "Stop Market",
                                    "reduceOnly": o["r"] and not self.esquece_reduz, "side": "B" if o["b"] else "A", "sz": o["s"], "limitPx": o["p"], "filha": a["grouping"] == "normalTpsl", "isPositionTpsl": a["grouping"] == "positionTpsl", "cloid": o.get("c"), "timestamp": int(time.time() * 1000)}
                est.append("waitingForFill" if a["grouping"] == "normalTpsl" else "waitingForTrigger")
            elif o["t"]["limit"]["tif"] == "Ioc" and (px < self.PX[s] if o["b"] else px > self.PX[s]):  # o pior preço que se aceita fica aquém do que há
                est.append({"error": "Order could not immediately match against any resting orders. asset=0"})
            elif o["t"]["limit"]["tif"] == "Ioc":
                f = self.executar(s, o["b"], n, self.PX[s], o["r"])
                est.append({"filled": {"totalSz": str(f), "avgPx": str(self.PX[s]), "oid": oid}} if f else {"error": "Reduce only order would increase position. asset=0"})
            elif o["r"] and not self.esquece_reduz and (s not in self.pos or (self.pos[s]["q"] > 0) == o["b"]):
                est.append({"error": "Reduce only order would increase position. asset=0"})
            else:
                self.ordens[oid] = {"coin": s, "oid": oid, "isTrigger": False, "reduceOnly": o["r"] and not self.esquece_reduz, "side": "B" if o["b"] else "A", "sz": o["s"], "limitPx": o["p"], "orderType": "Limit", "cloid": o.get("c"), "timestamp": int(time.time() * 1000)}
                est.append({"resting": {"oid": oid}})
        return self.estragada(req, corte, ok("order", est))

    def disparar(self, s, px):
        for oid, o in list(self.ordens.items()):
            if o["coin"] == s and o["orderType"] == "Stop Market" and (px <= float(o["triggerPx"]) if o["side"] == "A" else px >= float(o["triggerPx"])):
                self.executar(s, o["side"] == "B", float(o["sz"]) or abs(self.pos.get(s, {"q": 0})["q"]), px, o["reduceOnly"])  # tamanho 0: a posição toda
                del self.ordens[oid]

    def executar_limite(self, parte=1.0):
        for oid, o in list(self.ordens.items()):
            if not o["isTrigger"]:
                q = round(float(o["sz"]) * parte, 2)
                self.executar(o["coin"], o["side"] == "B", q, float(o["limitPx"]), o["reduceOnly"])
                o["sz"] = str(round(float(o["sz"]) - q, 6))
                if float(o["sz"]) <= 0:
                    del self.ordens[oid]
                    for x in self.ordens.values():  # o stop e o alvo que vinham agarrados só agora é que se ativam
                        x["filha"] = x.get("filha") and x["coin"] != o["coin"]

    def app(self):
        a = web.Application()
        a.router.add_post("/info", self.info)
        a.router.add_post("/exchange", self.exchange)
        return a
