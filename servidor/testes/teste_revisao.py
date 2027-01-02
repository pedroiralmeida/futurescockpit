"""O que duas revisões encontraram no servidor em janeiro de 2027: o que acontece a um stop quando a corretora o recusa uns segundos, quando executam duas ordens de seguida, quando o dono mexe no site
dela, ou quando a máquina vai abaixo nesse instante. Contra corretoras a fingir. Todas falhavam no servidor 2.6.
  python testes/teste_revisao.py [kraken, bitstamp ou hyperliquid]        sem nenhuma, vão as três"""
import asyncio
import json
import logging
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
import corretoras as C
import falsas
import servidor as S
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from eth_account import Account
from falsas import BitstampFalsa, HyperliquidFalsa, KrakenFalsa

CHAVE = {"kraken": "PF_SOLUSD", "bitstamp": "solusd-perp", "hyperliquid": "SOL"}
VERDADEIROS = dict(ESPERA=30, ORFA=10, RONDA=15, DESISTE=90, SUMIU=20, DUVIDA=14)  # os tempos do servidor a sério
dormir, feitos, falhas = asyncio.sleep, 0, 0


class Palco:
    def __init__(self, tempos=None, depressa=0.15):
        self.n, self.cli, self.srv, self.maus = 0, None, None, 0
        S.Servidor.ESPERA, S.Servidor.ORFA, S.Servidor.RONDA, S.Servidor.DESISTE, S.Servidor.SUMIU = 1.5, 1.5, 0.3, 6, 1
        for k, v in (tempos or {}).items():
            setattr(S.Servidor, k, v)
        if hasattr(C.Hyperliquid, "RITMO"):
            C.Hyperliquid.RITMO = 2
        C.Bitstamp.ATRASO = 0.3
        C.asyncio = type("Rapido", (), {**{k: getattr(asyncio, k) for k in ("gather", "to_thread", "TimeoutError", "wait_for") if hasattr(asyncio, k)}, "sleep": staticmethod(lambda s: dormir(s * depressa))})
        self.pasta = tempfile.mkdtemp()

    async def abrir(self, *quais):
        self.dono, self.agente = Account.create(), Account.create()
        self.f = {"kraken": KrakenFalsa(), "bitstamp": BitstampFalsa(), "hyperliquid": HyperliquidFalsa(self.dono.address, self.agente.address)}  # noqa
        self.sitios = []
        for i, f in self.f.items():
            s = TestServer(f.app()); await s.start_server(); self.sitios.append(s); b = str(s.make_url("")).rstrip("/")
            K = {"kraken": C.Kraken, "bitstamp": C.Bitstamp, "hyperliquid": C.Hyperliquid}[i]
            K.BASE = b
            if hasattr(K, "BASE_TESTE"): K.BASE_TESTE = b
        self.f["bitstamp"].cache = 0
        d = S.Dados(self.pasta); d.d["senha"] = S.resumo("senha-certa"); d.d["limites"]["ordem"] = 1000; d.gravar()
        await self.ligar_servidor()
        self.cred = {"kraken": {"chave": KrakenFalsa.CHAVE, "segredo": KrakenFalsa.SEGREDO, "ambiente": "real"}, "bitstamp": {"chave": BitstampFalsa.CHAVE, "segredo": BitstampFalsa.SEGREDO, "ambiente": "teste"},
                     "hyperliquid": {"endereco": self.dono.address, "segredo": self.agente.key.hex(), "ambiente": "teste"}}
        for i in quais or self.cred:
            e, j = await self.p("PUT", f"/corretoras/{i}", self.cred[i]); assert e == 200, j
        return self

    async def ligar_servidor(self):
        if self.cli:
            await self.cli.close()
        self.srv = S.Servidor(S.Dados(self.pasta)); self.cli = TestClient(TestServer(self.srv.app())); await self.cli.start_server()

    async def matar(self):
        """Sem despedidas, como numa falha de luz: o que não está no ficheiro perdeu-se"""
        self.srv.dados.gravar = lambda: None
        for x in self.srv.tarefas: x.cancel()
        await self.srv.http.close(); await self.srv.http_bot.close()
        try: await self.cli._session.close()
        except Exception: pass
        self.cli = None

    async def p(self, metodo, rota, corpo=None):
        if metodo == "POST" and "pedido" not in corpo:
            self.n += 1; corpo = {**corpo, "pedido": f"pedido-{self.n:06d}"}
        r = await self.cli.request(metodo, "/api" + rota, json=corpo, headers={"Authorization": "Bearer senha-certa"})
        return r.status, await r.json()

    async def conta(self):
        return (await self.p("GET", "/conta"))[1]

    async def pos(self, i):
        return next((x for x in (await self.conta())["posicoes"] if x["corretora"] == i), None)

    def qtd(self, i):
        return self.f[i].pos.get(CHAVE[i], {"q": 0.0})["q"]

    def saidas(self, i, que):
        sel = {"kraken": lambda o: o["stopPrice"] if o["orderType"] == ("stop" if que == "stop" else "take_profit") else None,
               "bitstamp": lambda o: float(o["stop_price"]) if o["subtype"] == ("STOP_LOSS" if que == "stop" else "TAKE_PROFIT") else None,
               "hyperliquid": lambda o: float(o["triggerPx"]) if o["isTrigger"] and not o.get("filha") and o["orderType"] == ("Stop Market" if que == "stop" else "Take Profit Market") else None}[i]
        return sorted(x for x in map(sel, self.f[i].ordens.values()) if x)

    def cobertura(self, i):
        """Quantas moedas é que os stops da corretora fecham"""
        t = 0
        for o in self.f[i].ordens.values():
            if o.get("orderType") in ("stop", "Stop Market") or o.get("subtype") == "STOP_LOSS":
                if o.get("filha"): continue
                q = float(o.get("unfilledSize") or o.get("amount") or o.get("sz") or 0)
                t += q or abs(self.qtd(i))
        return t

    async def limpo(self, i):
        f = self.f[i]
        f.corta, f.falhar_stop, f.parcial, f.falhar_cancelar, f.em_baixo, f.pendurada, f.PX[CHAVE[i]] = [], 0, 1.0, 0, False, False, 100.0
        f.pos.clear(); f.ordens.clear()
        self.srv.d.update(espera=[], limpar=[], avisos=[], stops={}); await dormir(0.35 if i == "bitstamp" else 0.05)

    def ver(self, nome, certo, extra=""):
        global feitos, falhas
        feitos += 1
        falhas += not certo
        print(f"  {'ok    ' if certo else 'FALHOU'} {nome}" + ("" if certo else f"\n           -> {str(extra)[:1500]}"), flush=True)
        return certo

    async def fechar(self):
        if self.cli: await self.cli.close()
        for s in self.sitios: await s.close()


def ordem(i, **mais):
    return {"corretora": i, "moeda": "SOL", "lado": "long", "tipo": "mercado", "valor": 500, "alav": 5, "stop": 95, "alvo": 120, "visto": 100, **mais}


def ordens_limite(P, i):
    """[(número, ordem)] das ordens limite de entrada que lá estão, da mais alta para a mais baixa"""
    f = P.f[i]
    if i == "kraken": x = [(k, o) for k, o in f.ordens.items() if o["orderType"] == "lmt" and not o["reduceOnly"]]; px = lambda o: o["limitPrice"]
    elif i == "bitstamp": x = [(k, o) for k, o in f.ordens.items() if o["subtype"] == "LIMIT" and not o["reduce_only"]]; px = lambda o: float(o["price"])
    else: x = [(k, o) for k, o in f.ordens.items() if not o["isTrigger"] and not o["reduceOnly"]]; px = lambda o: float(o["limitPx"])
    return sorted(x, key=lambda x: -px(x[1]))


def executa(P, i, oid, q=None):
    """A ordem limite com este número executa (toda, ou só q moedas), ao preço dela"""
    f, o = P.f[i], P.f[i].ordens[oid]
    if i == "kraken":
        n = o["unfilledSize"] if q is None else q; f.executar(o["symbol"], o["side"] == "buy", n, o["limitPrice"], o["reduceOnly"]); o["unfilledSize"] = round(o["unfilledSize"] - n, 6); acabou = o["unfilledSize"] < 1e-9
    elif i == "bitstamp":
        s = next(k for k, n in f.NOMES.items() if n == o["market"]); n = float(o["amount"]) if q is None else q
        f.executar(s, o["type"] == "0", n, float(o["price"]), o["reduce_only"]); o["amount"] = str(round(float(o["amount"]) - n, 6)); acabou = float(o["amount"]) < 1e-9
    else:
        n = float(o["sz"]) if q is None else q; f.executar(o["coin"], o["side"] == "B", n, float(o["limitPx"]), o["reduceOnly"]); o["sz"] = str(round(float(o["sz"]) - n, 6)); acabou = float(o["sz"]) < 1e-9
    if acabou:
        del f.ordens[oid]
        if i == "hyperliquid":  # o stop e o alvo que iam agarrados a esta passam a valer: são os que entraram logo a seguir a ela
            for k in range(oid + 1, oid + 3):
                if f.ordens.get(k, {}).get("filha"): f.ordens[k]["filha"] = False
                else: break
    return n


def no_site(P, i, px, que="stop", q=None):
    """O dono põe um stop (ou um alvo) no site da corretora, para a posição toda ou só para q moedas"""
    f, ch = P.f[i], CHAVE[i]; longo = P.qtd(i) > 0; n = abs(P.qtd(i)) if q is None else q
    k = str(next(f.ids)) if i == "bitstamp" else next(f.ids) if i == "hyperliquid" else f"do-site-{px}-{que}"
    f.ordens[k] = {"kraken": {"order_id": k, "symbol": ch, "side": "sell" if longo else "buy", "orderType": "stop" if que == "stop" else "take_profit", "stopPrice": px, "unfilledSize": n, "reduceOnly": True},
                   "bitstamp": {"id": k, "market": "SOL/USD-PERP", "type": "1" if longo else "0", "amount": str(n), "reduce_only": True, "subtype": "STOP_LOSS" if que == "stop" else "TAKE_PROFIT", "stop_price": str(px), "price": "0"},
                   "hyperliquid": {"coin": "SOL", "oid": k, "isTrigger": True, "triggerPx": str(px), "orderType": "Stop Market" if que == "stop" else "Take Profit Market", "reduceOnly": True, "side": "A" if longo else "B", "sz": "0.0" if q is None else str(q), "limitPx": str(px), "isPositionTpsl": q is None}}[i]
    return k


async def como(P, i):
    """O que a app vê"""
    c = await P.conta(); x = next((x for x in c["posicoes"] if x["corretora"] == i and x["moeda"] == "SOL"), None)
    return dict(posicao=P.qtd(i), stop=x and x["stop"], alvo=x and x["alvo"], cobre=x and x.get("cobre"), perdeu=x and x.get("perdeu"), stops=P.saidas(i, "stop"), alvos=P.saidas(i, "alvo"), falta=[y for y in c["falta"] if y["corretora"] == i], avisos=[a["texto"] for a in c["avisos"]], erros=c["erros"], espera=[{k: v for k, v in e.items() if k not in ("t", "pedido", "corretora")} for e in P.srv.d["espera"] if e["corretora"] == i])


def quais(P):
    """As corretoras a provar: as que se escreverem a seguir ao nome da prova, ou todas"""
    return [(i, f) for i, f in P.f.items() if not sys.argv[1:] or i in sys.argv[1:]]


async def o_stop_falha_uma_vez():
    """Duas ordens limite entre duas voltas: a de cima (97) traz só o stop (91), a de baixo (96) só o alvo (120). A de baixo ainda só executou em parte. A corretora recusa o stop uma vez
(ou a ligação falha um instante). À segunda tentativa tudo responde bem. A posição tem de ficar com o stop que se pediu, ou alguém tem de dizer que falta."""
    P = await Palco().abrir()
    for i, f in quais(P):
        for titulo, falha in (("sem falhas", 0), ("o stop falha uma vez", 1), ("o stop falha durante um minuto", 999)):
            await P.limpo(i); ch = CHAVE[i]
            e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97, valor=300, stop=91, alvo=None)); assert e == 200, j
            e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, valor=500, stop=None, alvo=120)); assert e == 200, j
            await dormir(2.6); (cima, _), (baixo, _) = ordens_limite(P, i)
            f.falhar_stop = falha; f.PX[ch] = 96.0; executa(P, i, cima); executa(P, i, baixo, 2.0)
            if falha > 9: await dormir(9); f.falhar_stop = 0
            await dormir(9); x = await como(P, i)
            P.ver(f"{i}: {titulo}: a posição de {P.qtd(i):g} fica com o stop a 91 e o alvo a 120", x["stop"] == 91 and x["alvo"] == 120, x)
    await P.fechar()


async def outra_executa_entretanto():
    """O stop de uma ordem que já entrou está a ser recusado há uns segundos (a corretora em baixo, pedidos a mais). Entretanto executa uma ordem limite com outro stop. Quando a corretora volta a
aceitar, a posição tem de ficar com o stop da última que executou, e não com o da primeira.
  1. a primeira é uma ordem limite (97, stop 91); a segunda também (96, stop 95)          2. a primeira é a mercado (100, stop 91), a segunda limite (96, stop 95)
  3. a primeira é a mercado, com stop 91; a segunda é limite, sem stop mas com alvo 120     4. a primeira é limite com stop 91; a segunda limite, sem stop, com alvo 120
  5. a primeira é a mercado, só com alvo (120), que é o que está a ser recusado; a segunda é limite (96), com stop a 91: se não ficar com ele, fica sem nenhum"""
    P = await Palco().abrir()
    for i, f in quais(P):
        for caso in (5, 1, 2, 3, 4):
            await P.limpo(i); ch = CHAVE[i]; segunda = dict(stop=95, alvo=None) if caso < 3 else dict(stop=91, alvo=None) if caso == 5 else dict(stop=None, alvo=120)
            e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, valor=500, **segunda)); assert e == 200, j
            if caso in (1, 4):
                e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97, valor=300, stop=91, alvo=None)); assert e == 200, j
                await dormir(2.6); f.falhar_stop = 999
                if i == "hyperliquid": [f.ordens.pop(k) for k, o in list(f.ordens.items()) if o["isTrigger"]]   # como se ela tivesse recusado o que ia agarrado
                f.PX[ch] = 96.9; executa(P, i, ordens_limite(P, i)[0][0])
            else:
                await dormir(2.6); f.falhar_stop = 999
                if i == "hyperliquid": [f.ordens.pop(k) for k, o in list(f.ordens.items()) if o["isTrigger"]]
                e, j = await P.p("POST", "/ordens", ordem(i, valor=300, stop=None if caso == 5 else 91, alvo=120 if caso == 5 else None)); assert e == 200, j
            await dormir(3); f.PX[ch] = 95.9; executa(P, i, ordens_limite(P, i)[-1][0]); await dormir(3); f.falhar_stop = 0
            await dormir(9); x = await como(P, i); quer = (95, None) if caso < 3 else (91, 120)
            P.ver(f"{i}: caso {caso}: a posição de {P.qtd(i):g} fica com o stop a {quer[0]} e o alvo a {quer[1]}", (x["stop"], x["alvo"]) == quer and not x["falta"], x)
    await P.fechar()


async def desligar_com_um_stop_por_por():
    """A corretora está a recusar o stop de uma posição (a chave perdeu a permissão, por exemplo), e a app mostra que ele falta. O dono faz o que a app lhe diz para fazer com uma chave estragada:
desliga a corretora e liga-a outra vez, com a chave nova da mesma conta. A posição tem de acabar com o stop, ou a app tem de continuar a dizer que ele falta.
  1. o stop era de uma ordem a mercado     2. era de uma ordem limite que executou toda     3. era um stop que se estava a mudar (ajustar)"""
    P = await Palco().abrir()
    for i, f in quais(P):
        for caso in (1, 2, 3):
            await P.limpo(i); ch = CHAVE[i]
            if caso == 1:
                f.falhar_stop = 999; e, j = await P.p("POST", "/ordens", ordem(i, alvo=None)); assert e == 200, j
            elif caso == 2:
                e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, stop=95, alvo=None)); assert e == 200, j
                await dormir(2.6); f.falhar_stop = 999
                if i == "hyperliquid": [f.ordens.pop(k) for k, o in list(f.ordens.items()) if o["isTrigger"]]
                f.PX[ch] = 95.9; executa(P, i, ordens_limite(P, i)[0][0]); await dormir(4)
            else:
                e, j = await P.p("POST", "/ordens", ordem(i, stop=None, alvo=None)); assert e == 200, j
                f.corta = ["antes"] * 9; e, j = await P.p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 95}); assert e == 400 and "vai continuar a tentar" in j["detail"], j
            antes = (await como(P, i))["falta"]
            await P.p("DELETE", f"/corretoras/{i}"); f.falhar_stop, f.corta = 0, []; e, j = await P.p("PUT", f"/corretoras/{i}", P.cred[i]); assert e == 200, j
            await dormir(6); x = await como(P, i)
            P.ver(f"{i}: caso {caso}: depois de trocar a chave, a posição fica com o stop a 95, ou diz-se que falta", x["stop"] == 95 or x["falta"] or x["avisos"] or x["perdeu"], dict(faltava_antes=antes, depois=x))
    await P.fechar()


async def o_alvo_chega_para_tudo():
    """Uma posição de 3 moedas com stop a 95 e alvo a 120. Reforça-se com mais 5, e a corretora recusa o stop e o alvo novos à primeira (uns segundos). O servidor insiste e diz que já estão lá: têm de
chegar para as 8, os dois. Quando o preço chega ao alvo, a posição tem de sair toda.      1. reforço a mercado      2. reforço por ordem limite"""
    P = await Palco().abrir()
    for i, f in quais(P):
        for caso in (1, 2):
            await P.limpo(i); ch = CHAVE[i]
            e, j = await P.p("POST", "/ordens", ordem(i, valor=300)); assert e == 200, j
            if caso == 1:
                f.falhar_stop = 4; e, j = await P.p("POST", "/ordens", ordem(i, stop=None, alvo=None)); assert e == 200, j
            else:
                e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=98, stop=None, alvo=None)); assert e == 200, j
                await dormir(2.6); f.falhar_stop = 2; f.PX[ch] = 97.9; executa(P, i, ordens_limite(P, i)[0][0])
            await dormir(8); x = await como(P, i); tem = P.qtd(i)
            f.PX[ch] = 120.5   # o preço chega ao alvo: cada ordem de alvo fecha o tamanho dela
            for k, o in list(f.ordens.items()):
                if o.get("orderType") in ("take_profit", "Take Profit Market") or o.get("subtype") == "TAKE_PROFIT":
                    f.executar(ch, False, float(o.get("unfilledSize") or o.get("amount") or o.get("sz") or 0) or abs(P.qtd(i)), 120.5, True); del f.ordens[k]
            P.ver(f"{i}: {'reforço a mercado' if caso == 1 else 'reforço por ordem limite'}: no alvo sai a posição toda ({tem:g})", P.qtd(i) == 0, dict(ficou_aberto=P.qtd(i), antes=x))
    await P.fechar()


async def fechar_tudo_so_fecha_uma_parte():
    """Uma ordem limite (97, stop 91) acaba de executar, e o servidor ainda não lhe pôs o stop. O dono vê a posição e carrega em fechar tudo, mas só há quem compre uma parte (moeda com pouca gente).
O que sobra continua aberto: tem de ficar com o stop que se pediu, ou a app tem de dizer que falta."""
    P = await Palco().abrir()
    for i, f in quais(P):
        await P.limpo(i); ch = CHAVE[i]
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97, valor=900, stop=91, alvo=None)); assert e == 200, j
        await dormir(2.6)
        if i == "hyperliquid": [f.ordens.pop(k) for k, o in list(f.ordens.items()) if o["isTrigger"]]   # como se ela tivesse recusado o que ia agarrado
        f.PX[ch] = 96.9; executa(P, i, ordens_limite(P, i)[0][0]); f.parcial = 0.2; e, j = await P.p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}); f.parcial = 1.0
        await dormir(9); x = await como(P, i)
        P.ver(f"{i}: o que sobrou ({P.qtd(i):g} de 9,2) fica com o stop a 91, ou diz-se que falta", x["stop"] == 91 or x["falta"], dict(resposta=j, depois=x))
    await P.fechar()


BTC = {"kraken": "PF_XBTUSD", "bitstamp": "btcusd-perp", "hyperliquid": "BTC"}


async def outra_posicao_do_mesmo_tamanho():
    """BTC, com o limite por ordem com que o servidor vem (50 $): duas compras com preços próximos dão a mesma quantidade, porque o passo da Kraken é grande (0,0001 BTC). Uma posição de 0,001 com stop a
49 000, e uma ordem limite a 48 900 com stop a 47 000. Entre duas voltas (ou com o servidor em baixo), a posição sai no stop dela e a ordem limite executa: a posição tem o mesmo tamanho de antes, mas é
outra, e tem de ficar com o stop que se pediu para ela.      1. entre duas voltas      2. com o servidor em baixo"""
    P = await Palco().abrir()
    for i, f in quais(P):
        for caso in (1, 2):
            await P.limpo(i); ch = BTC[i]; f.PX[ch] = 50000.0; c0 = {**ordem(i), "moeda": "BTC", "visto": 50000}
            casas = {"kraken": 4, "bitstamp": 5, "hyperliquid": 5}[i]; v1, v2 = 0.001 * 50010, 0.001 * 48900 * 1.0001
            e, j = await P.p("POST", "/ordens", {**c0, "valor": v1, "stop": 49000, "alvo": None}); assert e == 200, j
            e, j = await P.p("POST", "/ordens", {**c0, "tipo": "limite", "preco": 48900, "valor": v2, "stop": 47000, "alvo": None}); assert e == 200, j
            await dormir(2.6); antes = f.pos[ch]["q"]
            if i == "hyperliquid": [f.ordens.pop(k) for k, o in list(f.ordens.items()) if o.get("filha")]   # como se ela tivesse recusado o que ia agarrado
            if caso == 2: await P.matar()
            f.PX[ch] = 48899.0; f.disparar(ch, 48899.0); assert ch not in f.pos; executa(P, i, ordens_limite(P, i)[0][0]); agora = f.pos[ch]["q"]
            if caso == 2: await P.ligar_servidor()
            await dormir(9); c = await P.conta(); x = next(p for p in c["posicoes"] if p["moeda"] == "BTC")
            P.ver(f"{i}: {'com o servidor em baixo' if caso == 2 else 'entre duas voltas'}: a posição nova ({agora:g}, a de antes tinha {antes:g}) fica com o stop a 47 000", x["stop"] == 47000, dict(stop=x["stop"], entrada=x["entrada"], falta=c["falta"], avisos=c["avisos"], perdeu=x.get("perdeu"), espera=P.srv.d["espera"]))
            f.PX[ch] = 50000.0
    await P.fechar()


async def bitstamp_duas_seguidas():
    """Bitstamp, com a lista das ordens como ela é: fica guardada 10 segundos. Duas ordens limite, a de cima (97) e a de baixo (96, stop 93). A de cima executa; uns segundos depois, executa a de
baixo. O stop da posição é o da última, 93. A de cima: 1. sem stop     2. com stop a 91        (Aqui os tempos são os verdadeiros.)"""
    P = await Palco(tempos=VERDADEIROS, depressa=1).abrir("bitstamp"); i = "bitstamp"; f = P.f[i]; ch = CHAVE[i]
    f.cache, C.Bitstamp.ATRASO = 10, 12
    for entre, primeiro in [(float(x), s) for x in (3, 9) for s in (None, 91)]:
        await P.limpo(i); f.lista_t = 0
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97, valor=300, stop=primeiro, alvo=None)); assert e == 200, j
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, valor=300, stop=93, alvo=None)); assert e == 200, j
        await dormir(13); (cima, _), (baixo, _) = ordens_limite(P, i)
        f.PX[ch] = 97.0; executa(P, i, cima); await dormir(entre); meio = P.saidas(i, "stop")
        f.PX[ch] = 96.0; executa(P, i, baixo); await dormir(26); x = await como(P, i)
        P.ver(f"bitstamp: a de cima {'com stop a 91' if primeiro else 'sem stop'}, {entre:g} s entre as duas: a posição de {P.qtd(i):g} fica com o stop da última, 93", x["stop"] == 93 and x["cobre"] > .99, dict(stop_depois_da_primeira=meio, fim=x))
    await P.fechar()


async def bitstamp_uma_escada():
    """Bitstamp, com a lista das ordens guardada 10 segundos, como a dela. Uma escada: a de cima (97, stop 96,2) executa e sai no stop dela; uns segundos depois executa a de baixo (96, stop 93). A de
baixo tem de continuar aberta, com o stop a 93: o servidor não a pode fechar."""
    P = await Palco(tempos=VERDADEIROS, depressa=1).abrir("bitstamp"); i = "bitstamp"; f = P.f[i]; ch = CHAVE[i]
    f.cache, C.Bitstamp.ATRASO = 10, 12
    for entre in [float(x) for x in (9,)]:
        await P.limpo(i); f.lista_t = 0
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97, valor=300, stop=96.2, alvo=None)); assert e == 200, j
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, valor=300, stop=93, alvo=None)); assert e == 200, j
        await dormir(13); (cima, _), (baixo, _) = ordens_limite(P, i)
        f.PX[ch] = 97.0; executa(P, i, cima); await dormir(entre); meio = P.saidas(i, "stop")
        f.PX[ch] = 96.1; f.disparar(ch, 96.1); saiu = not f.pos; f.PX[ch] = 96.0; n = executa(P, i, baixo)
        fechos = []; boa = f.executar; f.executar = lambda s, c, q, px, r: (fechos.append((q, px)) if r else None, boa(s, c, q, px, r))[1]
        for _ in range(26):   # a corretora: um stop que já foi passado dispara logo
            f.disparar(ch, f.PX[ch]); await dormir(1)
        x = await como(P, i); f.__dict__.pop("executar", None)
        P.ver(f"bitstamp: {entre:g} s entre as duas: a segunda posição ({n:g}) continua aberta, com o stop a 93", abs(P.qtd(i) - n) < 1e-9 and x["stop"] == 93, dict(stop_da_primeira=meio, saiu=saiu, fechou=fechos, fim=x))
    await P.fechar()


def recusa(f, i, qual):
    """Só recusa uma das duas saídas, e sempre"""
    if i == "kraken":
        boa = falsas.KrakenFalsa.tratar
        async def t(req):
            q = dict(req.query); f.falhar_stop = 1 if q.get("orderType") == ("take_profit" if qual == "alvo" else "stp") else 0
            return await boa(f, req)
    elif i == "bitstamp":
        boa = falsas.BitstampFalsa.tratar
        async def t(req):
            f.falhar_stop = 1 if ("TAKE_PROFIT" if qual == "alvo" else "STOP_LOSS") in await req.text() else 0
            return await boa(f, req)
    else:
        boa = falsas.HyperliquidFalsa.exchange
        async def t(req):
            f.falhar_stop = 1 if f'"tpsl": "{"tp" if qual == "alvo" else "sl"}"' in (await req.text()).replace('":"', '": "') else 0
            return await boa(f, req)
    return t


class Porta:
    """As rotas da corretora a fingir ficam presas ao método na altura em que ela abre: passa-se por aqui, para o poder trocar"""
    def __init__(self, f, nome):
        self.agora = getattr(f, nome)

    async def __call__(self, req):
        return await self.agora(req)


async def o_stop_que_o_dono_pos():
    """Abre-se a mercado só com alvo, e a corretora recusa o alvo (longe de mais do preço, por exemplo). A app diz que falta o alvo e que o servidor continua a tentar. O dono, para não ficar sem nada, põe
um stop a 93:      1. no site da corretora      2. na app (que responde com a recusa do alvo, e o stop entra na mesma)      3. o mesmo que o 1, com um alvo posto no site e o stop a ser recusado
O servidor não pode tirar esse stop."""
    eram = [(K, K.app) for K in (KrakenFalsa, BitstampFalsa, HyperliquidFalsa)]
    for K, nome in ((falsas.KrakenFalsa, "tratar"), (falsas.BitstampFalsa, "tratar"), (falsas.HyperliquidFalsa, "exchange")):
        antes = K.app
        def app(self, antes=antes, nome=nome):
            self.porta = Porta(self, nome); setattr(self, nome, self.porta.__call__); a = antes(self); delattr(self, nome); return a
        K.app = app
    P = await Palco().abrir()
    for i, f in quais(P):
        for caso in (1, 2, 3):
            await P.limpo(i); boa = f.porta.agora; f.porta.agora = recusa(f, i, "stop" if caso == 3 else "alvo")
            e, j = await P.p("POST", "/ordens", ordem(i, stop=95 if caso == 3 else None, alvo=None if caso == 3 else 120)); assert e == 200 and j.get("aviso"), j
            await dormir(3)
            if caso == 1: no_site(P, i, 93); r = None
            elif caso == 2: r = await P.p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 93})
            else: no_site(P, i, 110, "alvo"); r = None
            logo = (P.saidas(i, "stop"), P.saidas(i, "alvo")); await dormir(9); x = await como(P, i); f.porta.agora = boa; f.falhar_stop = 0
            if caso < 3: P.ver(f"{i}: caso {caso}: o stop a 93 que o dono pôs {'na app' if caso == 2 else 'no site'} continua lá", x["stops"] == [93], dict(resposta=r, logo_a_seguir=logo, depois=x))
            else: P.ver(f"{i}: caso 3: o alvo a 110 que o dono pôs no site continua lá", x["alvos"] == [110], dict(logo_a_seguir=logo, depois=x))
    for K, app in eram:
        K.app = app
    await P.fechar()


async def o_da_outra_sai():
    """Na Kraken e na Bitstamp, quando uma posição sai no alvo fica lá o stop dela, e ao contrário também. Uma ordem limite executa antes de o servidor olhar, e abre uma posição nova: o stop e o alvo são
os que se pediram para ela, e não os que a outra deixou.
  1. com o servidor em baixo: a posição de 5 (stop 95, alvo 105) sai no alvo; o preço volta, e a ordem limite a 99 (3 moedas, stop 97) executa
  2. entre duas voltas, numa queda: a posição de 5 (stop 95, alvo 120) sai no stop, e a ordem limite a 94,5 (3 moedas, alvo 99, sem stop) executa"""
    P = await Palco().abrir()
    for i, f in quais(P):
        if i == "hyperliquid": continue   # essa, ao fechar a posição, tira o que era dela
        for caso in (1, 2):
            await P.limpo(i); ch = CHAVE[i]; e, j = await P.p("POST", "/ordens", ordem(i, alvo=105 if caso == 1 else 120)); assert e == 200, j
            e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=99, valor=300, stop=97, alvo=None) if caso == 1 else ordem(i, tipo="limite", preco=94.5, valor=300, stop=None, alvo=99)); assert e == 200, j
            await dormir(2.6)
            if caso == 1:
                await P.matar(); f.PX[ch] = 105.0; f.pos.clear()
                for k, o in list(f.ordens.items()):
                    if o.get("orderType") == "take_profit" or o.get("subtype") == "TAKE_PROFIT": del f.ordens[k]
                f.PX[ch] = 99.0; executa(P, i, ordens_limite(P, i)[0][0]); await P.ligar_servidor()
            else:
                f.PX[ch] = 94.5; f.disparar(ch, 94.5); assert not f.pos; executa(P, i, ordens_limite(P, i)[0][0])
            ficou = (P.saidas(i, "stop"), P.saidas(i, "alvo")); await dormir(9); x = await como(P, i); quer = (97, None) if caso == 1 else (None, 99)
            P.ver(f"{i}: {'com o servidor em baixo' if caso == 1 else 'entre duas voltas'}: a posição nova ({P.qtd(i):g}) fica com o stop a {quer[0]} e o alvo a {quer[1]}", (x["stop"], x["alvo"]) == quer, dict(o_que_a_outra_deixou=ficou, fim=x))
    await P.fechar()


async def ficheiro_do_2_5_a_meio():
    """A máquina vai abaixo com o servidor 2.5 a meio de mudar um stop (já pôs o novo, a 92, e ainda não tirou o antigo, a 95). Volta já com o servidor novo. A posição é a mesma: acaba-se o que se
estava a fazer, e não fica lá o antigo. O 2.5 escrevia a_meio: true; o 2.6 escreve o preço de entrada."""
    P = await Palco().abrir()
    for i, f in quais(P):
        await P.limpo(i); ch = CHAVE[i]; f.executar(ch, True, 5, 100, False); no_site(P, i, 95); no_site(P, i, 92)
        P.srv.guardar(i, "SOL", "long", 92, None, 0, "mercado", a_meio=True); P.srv.dados.gravar(); await P.ligar_servidor(); await dormir(7); x = await como(P, i)
        P.ver(f"{i}: fica só o stop novo, a 92", x["stops"] == [92], x)
    await P.fechar()


async def hyperliquid_o_da_ordem_fica():
    """Hyperliquid, com o stop agarrado à ordem limite, como ela o aceita. Abre-se a mercado só com alvo, e o alvo é recusado durante uns segundos. Entretanto executa a ordem limite (96, stop 91): o stop
dela passa a valer, já está na Hyperliquid. O servidor não o pode tirar."""
    P = await Palco().abrir("hyperliquid"); i = "hyperliquid"; f = P.f[i]; ch = CHAVE[i]; await P.limpo(i)
    e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=96, valor=500, stop=91, alvo=None)); assert e == 200, j
    await dormir(2.6); f.falhar_stop = 999; e, j = await P.p("POST", "/ordens", ordem(i, valor=300, stop=None, alvo=120)); assert e == 200, j
    await dormir(2.2); f.PX[ch] = 95.9; executa(P, i, ordens_limite(P, i)[0][0]); logo = P.saidas(i, "stop"); await dormir(6); meio = P.saidas(i, "stop"); f.falhar_stop = 0; await dormir(8); x = await como(P, i)
    P.ver(f"hyperliquid: a posição de {P.qtd(i):g} continua com o stop a 91", x["stop"] == 91, dict(logo_a_seguir=logo, uns_segundos_depois=meio, no_fim=x))
    await P.fechar()


async def o_do_site_nao_se_desfaz():
    """Uma posição de 5 com stop a 95. Uma ordem limite sem stop no bilhete reforça-a, e a corretora recusa durante uns segundos o stop maior. A app diz que falta o stop a 95. O dono vai ao site, tira o
antigo e põe um a 96,5 para a posição toda. Quando a corretora volta a aceitar, o servidor não pode voltar a pôr o de 95 e tirar o dele."""
    P = await Palco().abrir()
    for i, f in quais(P):
        await P.limpo(i); ch = CHAVE[i]; e, j = await P.p("POST", "/ordens", ordem(i, alvo=None)); assert e == 200, j
        e, j = await P.p("POST", "/ordens", ordem(i, tipo="limite", preco=97.5, valor=300, stop=None, alvo=None)); assert e == 200, j
        await dormir(2.6)
        if i == "hyperliquid":   # lá o stop vai com tamanho 0 e não precisa de mudar: faz-se com que não esteja
            f.ordens = {k: o for k, o in f.ordens.items() if not o["isTrigger"]}
        f.falhar_stop = 999; f.PX[ch] = 97.4; executa(P, i, ordens_limite(P, i)[0][0]); await dormir(3.5); faltava = (await como(P, i))["falta"]
        for k, o in list(f.ordens.items()):
            if o.get("orderType") in ("stop", "Stop Market") or o.get("subtype") == "STOP_LOSS": del f.ordens[k]
        no_site(P, i, 96.5); await dormir(2.5); f.falhar_stop = 0; await dormir(9); x = await como(P, i)
        P.ver(f"{i}: o stop a 96,5 que o dono pôs no site continua lá, e é o único", x["stops"] == [96.5], dict(faltava=faltava, fim=x))
    await P.fechar()


async def recusado_e_vai_abaixo():
    """O stop de uma posição (95) está a ser recusado, e o servidor insiste. Pede-se outro na app (97), que também é recusado: o de 95 continua a tentar-se. Logo a seguir o servidor vai abaixo (uma
atualização, uma falha de luz). Ao voltar, o de 95 não se pode ter perdido."""
    P = await Palco().abrir()
    for i, f in quais(P):
        await P.limpo(i); f.falhar_stop = 999; e, j = await P.p("POST", "/ordens", ordem(i, alvo=None)); assert e == 200, j
        e, j = await P.p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 97}); assert e == 400, j
        await P.matar(); f.falhar_stop = 0; await P.ligar_servidor(); await dormir(8); x = await como(P, i)
        P.ver(f"{i}: ao voltar, o stop a 95 entra, ou diz-se que falta", x["stop"] == 95 or x["falta"] or x["avisos"], x)
    await P.fechar()


async def presa(self, req, boa=HyperliquidFalsa.exchange):
    """A SOL não deixa pôr nem fechar nada, e o stop da BTC falha à primeira"""
    a = (await req.json())["action"]
    if a["type"] == "order":
        o = a["orders"][0]; moeda = self.MOEDAS[o["a"]][0]
        if moeda == "SOL" and ("trigger" in o["t"] or o["r"]): return web.json_response({"status": "ok", "response": {"type": "order", "data": {"statuses": [{"error": "Order could not immediately match against any resting orders. asset=1"}]}}})
        if moeda == "BTC" and "trigger" in o["t"] and self.btc_falha > 0: self.btc_falha -= 1; return web.json_response({"status": "ok", "response": {"type": "order", "data": {"statuses": [{"error": "Internal error"}]}}})
    return await boa(self, req)


async def hyperliquid_uma_moeda_presa():
    """Hyperliquid (volta de 5 em 5 segundos, a verdadeira). A SOL está sem o stop, o preço já o passou, e a ordem de a fechar é recusada de cada vez (o livro fugiu mais de 1 %). Um quarto de minuto depois abre-se a BTC, e o
stop dela falhou à primeira. Já a BTC responde bem: o stop dela tem de entrar, mesmo que a SOL continue presa."""
    HyperliquidFalsa.exchange, era = presa, HyperliquidFalsa.exchange
    P = await Palco(tempos=VERDADEIROS, depressa=1).abrir("hyperliquid"); i = "hyperliquid"; f = P.f[i]; C.Hyperliquid.RITMO = 5; await P.limpo(i)
    f.btc_falha = 2
    e, j = await P.p("POST", "/ordens", ordem(i, alvo=None)); assert e == 200, j
    f.PX["SOL"] = 94.0; await dormir(16); e, j = await P.p("POST", "/ordens", {**ordem(i, valor=900, stop=47000, alvo=None), "moeda": "BTC", "visto": 50000}); assert e == 200, j
    await dormir(45); c = await P.conta(); x = next(p for p in c["posicoes"] if p["moeda"] == "BTC")
    P.ver("hyperliquid: ao fim de 45 segundos, a BTC tem o stop a 47 000", x["stop"] == 47000, dict(stop=x["stop"], falta=[(y["moeda"], y["stop"]) for y in c["falta"]], registo=P.srv.avisos.get(i)))
    HyperliquidFalsa.exchange = era; await P.fechar()


SO_DE = {bitstamp_duas_seguidas: "bitstamp", bitstamp_uma_escada: "bitstamp", hyperliquid_o_da_ordem_fica: "hyperliquid", hyperliquid_uma_moeda_presa: "hyperliquid"}


async def principal():
    for prova in (o_stop_falha_uma_vez, outra_executa_entretanto, desligar_com_um_stop_por_por, o_alvo_chega_para_tudo, fechar_tudo_so_fecha_uma_parte, outra_posicao_do_mesmo_tamanho, bitstamp_duas_seguidas, bitstamp_uma_escada, o_stop_que_o_dono_pos, o_da_outra_sai, ficheiro_do_2_5_a_meio, hyperliquid_o_da_ordem_fica, o_do_site_nao_se_desfaz, recusado_e_vai_abaixo, hyperliquid_uma_moeda_presa):
        if sys.argv[1:] and SO_DE.get(prova, sys.argv[1]) not in sys.argv[1:]:
            continue
        print(f"--- {prova.__doc__.split('.')[0].split(':')[0][:150]}", flush=True)
        await prova()
    print(f"{feitos - falhas} de {feitos} certos")


if __name__ == "__main__":
    logging.getLogger("cockpit").setLevel(logging.CRITICAL)
    asyncio.run(principal())
    sys.exit(1 if falhas else 0)
