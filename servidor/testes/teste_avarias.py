"""O que acontece ao dinheiro quando alguma coisa corre mal a meio de uma ordem: a corretora não responde, recusa o stop, executa só uma parte, ou o
servidor vai abaixo. Contra corretoras a fingir.   python testes/teste_avarias.py [kraken, bitstamp ou hyperliquid]: sem nenhuma vão as três, uma a seguir à outra (treze minutos)"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
import corretoras as C
import servidor as S
from aiohttp.test_utils import TestClient, TestServer
from eth_account import Account
from falsas import BitstampFalsa, HyperliquidFalsa, KrakenFalsa

feitos = falhas = 0


def ver(nome, certo, extra=""):
    global feitos, falhas
    feitos += 1
    if not certo:
        falhas += 1
    print("  ok     " if certo else "  FALHOU ", nome, "" if certo else f"-> {str(extra)[:900]}", flush=True)


async def ate(f, segundos=12):
    """Espera até f() dar verdadeiro, e devolve o que deu no fim"""
    for _ in range(int(segundos * 10)):
        x = await f() if asyncio.iscoroutinefunction(f) else f()
        if x:
            return x
        await asyncio.sleep(0.1)
    return x


async def principal():
    dono, agente = Account.create(), Account.create()
    falsas = {"kraken": KrakenFalsa(), "bitstamp": BitstampFalsa(), "hyperliquid": HyperliquidFalsa(dono.address, agente.address)}
    bases = {}
    for i, f in falsas.items():
        s = TestServer(f.app()); await s.start_server(); bases[i] = str(s.make_url("")).rstrip("/")
    C.Kraken.BASE, C.Bitstamp.BASE, C.Bitstamp.BASE_TESTE, C.Hyperliquid.BASE, C.Hyperliquid.BASE_TESTE = bases["kraken"], bases["bitstamp"], bases["bitstamp"], bases["hyperliquid"], bases["hyperliquid"]
    falsas["bitstamp"].cache, C.Bitstamp.ATRASO, ritmo = 0, 0.3, getattr(C.Hyperliquid, "RITMO", 2)
    S_RONDA = S.Servidor.RONDA; S.Servidor.ESPERA, S.Servidor.ORFA, S.Servidor.RONDA, S.Servidor.DESISTE, S.Servidor.SUMIU = 1.5, 1.5, 0.3, 6, 1; C.Hyperliquid.RITMO = 2
    pasta = tempfile.mkdtemp(); dados = S.Dados(pasta); dados.d["senha"] = S.resumo("senha-certa"); dados.gravar()
    n, atual = 0, {}

    async def ligar_servidor():
        """Um servidor novo com o ficheiro que lá está, como depois de o computador se reiniciar"""
        if atual:
            await atual["cli"].close()
        atual["srv"] = S.Servidor(S.Dados(pasta)); atual["cli"] = TestClient(TestServer(atual["srv"].app())); await atual["cli"].start_server()

    async def p(metodo, rota, corpo=None):
        nonlocal n
        if metodo == "POST" and "pedido" not in corpo:
            n += 1; corpo = {**corpo, "pedido": f"pedido-{n:06d}"}
        r = await atual["cli"].request(metodo, "/api" + rota, json=corpo, headers={"Authorization": "Bearer senha-certa"})
        return r.status, await r.json()

    await ligar_servidor()
    cred = {"kraken": {"chave": KrakenFalsa.CHAVE, "segredo": KrakenFalsa.SEGREDO, "ambiente": "real"}, "bitstamp": {"chave": BitstampFalsa.CHAVE, "segredo": BitstampFalsa.SEGREDO, "ambiente": "teste"},
            "hyperliquid": {"endereco": dono.address, "segredo": agente.key.hex(), "ambiente": "teste"}}
    for i, c in cred.items():
        await p("PUT", f"/corretoras/{i}", c)
    await p("PUT", "/limites", {"ordem": 1000})
    conta = lambda: p("GET", "/conta")
    # Tempos de espera mais curtos, para a prova não demorar
    dormir = asyncio.sleep
    C.asyncio = type("Rapido", (), {**{k: getattr(asyncio, k) for k in ("gather", "to_thread", "TimeoutError")}, "sleep": staticmethod(lambda s: dormir(s * 0.15))})

    for i, f in falsas.items():
        if sys.argv[1:] and i not in sys.argv[1:]:
            continue
        print(f"--- {i} ---", flush=True)
        ordem = {"corretora": i, "moeda": "SOL", "lado": "long", "tipo": "mercado", "valor": 500, "alav": 5, "stop": 95, "alvo": 120, "visto": 100}
        chave = {"kraken": "PF_SOLUSD", "bitstamp": "solusd-perp", "hyperliquid": "SOL"}[i]

        async def pos():
            return next((x for x in (await conta())[1]["posicoes"] if x["corretora"] == i), None)

        def saidas(que):  # os preços dos stops ou dos alvos que estão na corretora
            sel = {"kraken": lambda o: o["stopPrice"] if o["orderType"] == ("stop" if que == "stop" else "take_profit") else None,
                   "bitstamp": lambda o: float(o["stop_price"]) if o["subtype"] == ("STOP_LOSS" if que == "stop" else "TAKE_PROFIT") else None,
                   "hyperliquid": lambda o: float(o["triggerPx"]) if o["isTrigger"] and o["orderType"] == ("Stop Market" if que == "stop" else "Take Profit Market") else None}[i]
            return sorted(x for x in map(sel, f.ordens.values()) if x)

        async def limpo():
            f.corta, f.falhar_stop, f.parcial, f.falhar_cancelar, f.em_baixo, f.PX[chave] = [], 0, 1.0, 0, False, 100.0
            f.pos.clear(); f.ordens.clear()
            atual["srv"].d.update(espera=[], limpar=[], avisos=[], stops={}); await dormir(0.35 if i == "bitstamp" else 0.05)
        qtd = lambda: abs(f.pos[chave]["q"]) if chave in f.pos else 0

        # ---------- Abrir ----------
        f.corta = ["depois"]; e, j = await p("POST", "/ordens", ordem); x = await pos()
        ver(f"{i}: a ordem entrou mas a resposta perdeu-se: vê que entrou e põe o stop e o alvo", e == 200 and "aviso" not in j and x and x["stop"] == 95 and x["alvo"] == 120 and abs(qtd() - 5) < 0.11 and not atual["srv"].d["espera"], (e, j, x))
        await limpo(); f.corta = ["pagina"]; e, j = await p("POST", "/ordens", ordem); x = await pos()
        ver(f"{i}: a ordem entrou, mas no lugar da resposta veio uma página de erro: é o mesmo que se ter perdido", e == 200 and "aviso" not in j and x and x["stop"] == 95 and x["alvo"] == 120 and abs(qtd() - 5) < 0.11 and not atual["srv"].d["espera"], (e, j, x))
        f.corta = ["pagina"]; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}:   e ao fechar também: vê que fechou, e tira os stops", e == 200 and j["resta"] == 0 and not f.pos and not f.ordens, (e, j, f.pos, f.ordens))
        await limpo(); f.corta = [None, "pagina"]; e, j = await p("POST", "/ordens", ordem); await dormir(2.6)
        ver(f"{i}:   e ao pôr o stop: não ficam dois", e == 200 and saidas("stop") == [95] and saidas("alvo") == [120], (j, saidas("stop"), saidas("alvo")))
        await limpo(); f.corta = ["antes"]; e, j = await p("POST", "/ordens", ordem)
        ver(f"{i}: a ordem não chegou a entrar: diz que não a vê, e não inventa uma posição", e == 400 and "não aparece" in j["detail"] and not f.pos, (e, j))
        e, j = await p("POST", "/ordens", {**ordem, "stop": 97, "valor": 200}); await dormir(2.6); x = await pos()
        ver(f"{i}:   abre-se outra vez, com outro stop, e é o novo que conta", e == 200 and abs(qtd() - 2) < 0.11 and saidas("stop") == [97] and saidas("alvo") == [120], (j, saidas("stop"), saidas("alvo")))
        await limpo(); f.corta = ["antes"]; await p("POST", "/ordens", ordem); f.executar(chave, True, 5, 100, False)
        ver(f"{i}: a ordem só entra uns segundos depois de se desistir de esperar: o stop vai na mesma", await ate(lambda: saidas("stop") == [95] and saidas("alvo") == [120]), (f.pos, f.ordens))
        # O stop que não entra
        await limpo(); f.falhar_stop = 7; e, j = await p("POST", "/ordens", ordem); c = (await conta())[1]
        ver(f"{i}: a corretora recusa o stop: a app fica a saber que falta", e == 200 and "ainda não ficou" in j["aviso"] and [y["stop"] for y in c["falta"]] == [95] and c["falta"][0]["erro"], (j, c["falta"]))
        bom = await ate(lambda: saidas("stop") == [95] and saidas("alvo") == [120], 40); await dormir(0.3); c = (await conta())[1]
        ver(f"{i}:   o servidor insiste até ficar, sem repetidos, e conta-o", bom and saidas("stop") == [95] and saidas("alvo") == [120] and not c["falta"] and "já estão na" in c["avisos"][-1]["texto"], (saidas("stop"), saidas("alvo"), c["falta"], c["avisos"]))
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", ordem); f.PX[chave] = 94.0
        ver(f"{i}: o preço passa o stop antes de ele entrar: fecha a posição a mercado", await ate(lambda: not f.pos, 40) and await ate(lambda: any("já tinha passado o stop" in a["texto"] for a in atual["srv"].d["avisos"])), (f.pos, atual["srv"].d["avisos"]))
        await limpo(); f.corta = [None, "depois"]; e, j = await p("POST", "/ordens", ordem); await dormir(2.6)
        ver(f"{i}: a resposta do stop perdeu-se: não ficam dois", e == 200 and saidas("stop") == [95] and saidas("alvo") == [120], (j, saidas("stop"), saidas("alvo")))
        # Enganos
        await limpo(); e, j = await p("POST", "/ordens", {**ordem, "visto": 98}); ver(f"{i}: o preço já não é o que se via: não abre", e == 400 and "já não é o que estavas a ver" in j["detail"] and not f.pos, j)
        e, j = await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 1000, "stop": 95, "alvo": None}); ver(f"{i}: ordem limite com um zero a mais: não segue", e == 400 and "executava já" in j["detail"] and not f.ordens and not f.pos, j)
        # Ordem limite de que não vem resposta
        e, j = await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 96, "stop": 90}) if not f.corta.append("depois") else None; os_ = [o for o in (await conta())[1]["ordens"] if o["corretora"] == i]
        ver(f"{i}: a resposta de uma ordem limite perdeu-se: encontra-a pela identificação", e == 200 and len(os_) == 1 and os_[0]["id"] == j["ordem"] and "pedido" not in os_[0], (e, j, os_))
        f.executar_limite(0.4); cobre = lambda: sum(float(o.get("unfilledSize") or o.get("amount") or 0) for o in f.ordens.values() if o.get("orderType") == "stop" or o.get("subtype") == "STOP_LOSS")
        async def protegida(): return (x := await pos()) and x["stop"] == 90 and x.get("cobre", 1) > 0.99 and x
        ver(f"{i}:   ela executa só uma parte: essa parte já fica com stop", await ate(protegida) and 1.5 < qtd() < 2.5, (await pos(), f.ordens))
        f.executar_limite(); x = await ate(lambda: qtd() > 4.5) and await ate(protegida); ver(f"{i}:   e o resto também", x and (i == "hyperliquid" or abs(cobre() - qtd()) < 1e-6), (await pos(), f.ordens))
        # Um reforço sem stop no bilhete: o que lá está tem de passar a chegar para tudo
        await limpo(); await p("POST", "/ordens", {**ordem, "valor": 300}); e, j = await p("POST", "/ordens", {**ordem, "valor": 200, "stop": None, "alvo": None}); x = await pos()
        ver(f"{i}: reforço sem stop no bilhete: o stop e o alvo que havia passam a chegar para tudo", e == 200 and x["stop"] == 95 and x["alvo"] == 120 and x.get("cobre", 1) > 0.99 and len(saidas("stop")) == 1 and abs(qtd() - 5) < 0.25, (j, x, f.ordens))
        # Fechar tudo com uma ordem de entrada ainda à espera: o stop dela não se pode perder
        e, j = await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 96, "stop": 91, "alvo": None, "valor": 200}); await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}); f.executar_limite()
        async def leva(): return (x := await pos()) and x["stop"] == 91
        ver(f"{i}: fecha-se a posição com outra ordem à espera, que executa logo a seguir: fica com o stop dela", await ate(leva), (await pos(), f.ordens))
        # E o contrário: uma ordem que se cancelou não põe o stop dela numa posição que se quis sem stop
        await limpo(); await p("POST", "/ordens", {**ordem, "stop": None, "alvo": None}); e, j = await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 96, "stop": 91, "alvo": None, "valor": 200}); await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5})
        await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": j["ordem"]}); await dormir(3); x = await pos(); ver(f"{i}: uma ordem cancelada não deixa o stop dela na posição", x and x["stop"] is None and not saidas("stop"), (x, f.ordens))

        # ---------- Fechar ----------
        # Uma ordem de fecho que não levasse a marca de só reduzir podia abrir uma posição ao contrário
        for lado, s_ in (("long", 1), ("short", -1)):
            marcas, boa = [], f.executar; f.executar = lambda s, compra, q, px, reduz: (marcas.append((compra, bool(reduz))), boa(s, compra, q, px, reduz))[1]
            await limpo(); e, j = await p("POST", "/ordens", {**ordem, "lado": lado, "stop": 100 - 5 * s_, "alvo": None}); r = [(await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": x}))[0] for x in (0.5, 1)]; del f.executar
            ver(f"{i}: um {lado} abre-se sem a marca de só reduzir, e fecha-se sempre com ela", e == 200 and r == [200, 200] and marcas == [(s_ > 0, False), (s_ < 0, True), (s_ < 0, True)] and not f.pos, (e, j, r, marcas, f.pos))
        await limpo(); await p("POST", "/ordens", ordem); f.corta = ["depois"]; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechar, e a resposta perde-se: vê que fechou e tira os stops", e == 200 and j["resta"] == 0 and not f.pos and not f.ordens, (e, j, f.pos, f.ordens))
        await limpo(); await p("POST", "/ordens", ordem); f.corta = ["antes"]; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechar, e a ordem não chega: insiste, e fecha", e == 200 and j["resta"] == 0 and not f.pos, (e, j, f.pos))
        await limpo(); await p("POST", "/ordens", ordem); f.parcial = 0.6; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}); sobra = qtd()
        ver(f"{i}: só há quem compre uma parte: insiste, diz quanto ficou e mantém o stop", e == 200 and 0 < sobra < 0.4 and abs(j["resta"] - sobra) < 1e-6 and abs(j["fechou"] - (1 - sobra / 5)) < 0.03 and saidas("stop") == [95], (e, j, sobra, saidas("stop")))
        await limpo(); await p("POST", "/ordens", ordem); f.corta = ["antes"]; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5})
        ver(f"{i}: fechar metade, e a ordem não chega: diz que está na mesma, e não fecha a mais", e == 400 and "está na mesma" in j["detail"] and abs(qtd() - 5) < 0.11 and saidas("stop") == [95], (e, j, qtd()))
        f.corta = ["depois"]; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5}); ver(f"{i}: fechar metade, e perde-se só a resposta: metade, e não mais", e == 200 and abs(qtd() - 2.5) < 0.11 and saidas("stop") == [95], (e, j, qtd()))
        await limpo(); await p("POST", "/ordens", ordem); f.falhar_cancelar = 2; e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechou mas não conseguiu tirar os stops: diz que fechou, e tira-os a seguir", e == 200 and j["resta"] == 0 and await ate(lambda: not f.ordens, 20), (e, j, f.ordens))

        # ---------- Mudar o stop ----------
        await limpo(); await p("POST", "/ordens", ordem); f.falhar_stop = 1; e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 98})
        ver(f"{i}: o stop novo é recusado: diz, e o antigo fica", e == 400 and saidas("stop") == [95], (e, j, saidas("stop")))
        f.corta = ["antes"]; e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 98}); antes = saidas("stop")
        ver(f"{i}: o stop novo não chega: o antigo fica, e o servidor insiste", e == 400 and "vai continuar a tentar" in j["detail"] and antes == [95] and await ate(lambda: saidas("stop") == [98] and saidas("alvo") == [120]), (e, j, antes, saidas("stop")))
        # O que muda por fora da app
        await limpo(); await p("POST", "/ordens", ordem); await conta(); cheio = (await pos()).get("cobre", 1); f.executar(chave, True, 5, 100, False); x = await pos()
        ver(f"{i}: a posição cresce por fora: sabe-se que o stop já não chega para tudo", cheio == 1 and (abs(x["cobre"] - 0.5) < 0.02 if i != "hyperliquid" else "cobre" not in x), (cheio, x))
        f.ordens.clear(); await dormir(0.4); await conta(); await dormir(1.2); x = await pos(); ver(f"{i}: o stop desaparece da corretora: a app fica a saber", x["stop"] is None and x.get("perdeu") == 95, x)

        # ---------- Várias coisas ao mesmo tempo na mesma moeda ----------
        limite, sem = {**ordem, "tipo": "limite", "preco": 96, "stop": 91, "alvo": None}, {**ordem, "stop": None, "alvo": None}
        async def fica(stop, alvo=None):  # o stop chega para tudo, e o alvo é o que se pediu
            async def bem(): return (x := await pos()) and x["stop"] == stop and x["alvo"] == alvo and x.get("cobre", 1) > 0.99 and x
            return await ate(bem)
        await limpo(); await p("POST", "/ordens", limite); await p("POST", "/ordens", {**ordem, "alvo": None}); await dormir(2.6); x = await pos()
        ver(f"{i}: com uma ordem limite à espera, abrir a mercado fica com o stop que se pediu, e não com o dela", x and x["stop"] == 95 and x["alvo"] is None, (x, f.ordens))
        f.executar_limite(); ver(f"{i}:   o dela só vale depois de executar", await fica(91) and qtd() > 9, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", limite); await dormir(2.3); f.corta = ["antes"]; e, j = await p("POST", "/ordens", ordem); f.executar_limite(0.4)
        ver(f"{i}: uma ordem a mercado não chega a entrar, sem resposta, e a limite executa: fica o stop da limite", e == 400 and await fica(91), (e, j, await pos(), f.ordens))
        f.executar(chave, True, 5, 100, False); ver(f"{i}:   e se a outra ainda entrar, passa a ser o dela", await fica(95, 120) and qtd() > 6, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", {**ordem, "valor": 500, "alvo": None}); await p("POST", "/ordens", {**limite, "valor": 240}); await dormir(2.3); await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5}); f.executar_limite()
        ver(f"{i}: fecha-se metade, e a ordem limite executa logo a seguir com o mesmo tamanho: o stop chega para tudo", await fica(91) and qtd() > 4.5, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", ordem); f.PX[chave] = 94.9; f.disparar(chave, 94.9); ficou = saidas("alvo"); await p("POST", "/ordens", {**ordem, "stop": 90, "alvo": None, "visto": 94.9}); x = await pos()
        ver(f"{i}: a posição saiu no stop e deixou lá o alvo: a que se abre a seguir não fica com ele", ficou == [120] and x["stop"] == 90 and x["alvo"] is None and not saidas("alvo"), (ficou, x, f.ordens))
        await limpo(); f.corta = ["antes"]; e, j = await p("POST", "/ordens", ordem); e2, j2 = await p("POST", "/ordens", {**sem, "valor": 300}); await dormir(2.5); x = await pos()
        ver(f"{i}: uma ordem não chega a entrar, sem resposta, e abre-se outra sem stop: não fica com o da primeira", e == 400 and e2 == 200 and x["stop"] is None and x["alvo"] is None and not f.ordens, (j, j2, x, f.ordens))
        f.executar(chave, True, 5, 100, False); ver(f"{i}:   e se a primeira ainda entrar, passa a ser o dela", await fica(95, 120) and qtd() > 7, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", ordem); await p("POST", "/ordens", limite); await dormir(2.3); f.corta = ["antes"]; e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 94})
        f.PX[chave] = 94.9; f.disparar(chave, 94.9); saiu = not f.pos; await dormir(2.3); f.executar_limite()
        ver(f"{i}: o stop novo não chega, e a posição sai no antigo: a que a ordem limite abre a seguir fica com o dela", e == 400 and saiu and await fica(91) and saidas("stop") == [91] and not saidas("alvo"), (j, saiu, await pos(), f.ordens, atual["srv"].d["espera"]))
        # Um stop que ainda se está a tentar pôr não se perde com o que se faz entretanto
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/ordens", {**sem, "valor": 200}); f.falhar_stop = 0; ver(f"{i}: stop por pôr, e reforça-se sem stop: continua a tentar-se, para tudo", await fica(95) and qtd() > 6, (await pos(), f.ordens))
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", {**ordem, "alvo": None}); f.falhar_stop = 0; await p("POST", "/ordens", limite); ver(f"{i}:   e põe-se uma ordem limite: também", await fica(95), (await pos(), f.ordens))
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", {**ordem, "alvo": None}); e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 97}); f.falhar_stop = 0; ver(f"{i}:   e pede-se outro, que é recusado: também", e == 400 and await fica(95), (e, j, await pos()))
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5}); await dormir(6.5); f.falhar_stop = 0; ver(f"{i}:   e fecha-se metade: também, por muito que demore", await fica(95), (await pos(), atual["srv"].d["espera"]))
        await limpo(); f.falhar_stop = 99; await p("POST", "/ordens", {**ordem, "alvo": None}); f.pos.clear(); f.falhar_stop = 0; await p("POST", "/ordens", sem); await dormir(4.5); x = await pos(); ver(f"{i}:   mas se a posição fechou por fora, a que se abre logo a seguir sem stop não fica com ele", x and x["stop"] is None and not saidas("stop"), (x, f.ordens))
        # O mesmo com o stop de uma ordem limite que executou. (Na Hyperliquid ele vai agarrado à ordem, e a corretora trata dele.)
        if i == "hyperliquid":
            await limpo(); f.falhar_stop = 1; e, j = await p("POST", "/ordens", limite); f.falhar_stop = 0; os_ = [o for o in (await conta())[1]["ordens"] if o["corretora"] == i]
            ver(f"{i}: a ordem limite fica, mas o stop agarrado a ela é recusado: diz", e == 200 and "sem o stop" in j.get("aviso", "") and len(os_) == 1, (e, j, os_))
            f.executar_limite(); ver(f"{i}:   e põe-no quando ela executa", await fica(91), (await pos(), f.ordens))
        else:
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.2); f.falhar_stop = 999; f.executar_limite(); await dormir(7); f.falhar_stop = 0
            ver(f"{i}: a ordem limite executa e o stop é recusado durante muito tempo: não se desiste", await fica(91), (await pos(), atual["srv"].d["espera"]))
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.2); f.falhar_stop = 999; f.executar_limite(); await dormir(3); await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5}); f.falhar_stop = 0
            ver(f"{i}:   nem que se feche metade entretanto", await fica(91) and qtd() < 3, (await pos(), atual["srv"].d["espera"]))
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.2); f.falhar_stop = 999; f.executar_limite(0.4); await dormir(3); f.pos.clear(); await dormir(3); x = (await conta())[1]["falta"]; f.falhar_stop = 0; await p("POST", "/ordens", sem); await dormir(4.5); y = await pos()
            ver(f"{i}:   mas se a posição fechou, e o resto da ordem ainda lá está, não falta stop nenhum, e o dela não passa para outra", not x and y["stop"] is None and not saidas("stop"), (x, y, f.ordens))
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.2); f.falhar_stop = 999; f.executar_limite(); await dormir(3); f.falhar_stop = 0; await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 93}); await dormir(5); x = await pos()
            ver(f"{i}:   e se entretanto se pediu outro, é esse que fica", x["stop"] == 93 and saidas("stop") == [93], (x, saidas("stop"), atual["srv"].d["espera"]))
            # Um reforço sem stop no bilhete fica com o da posição. Se o preço chegar ao antigo antes de ele crescer, só fecha a parte antiga: o resto não pode ficar aberto sem ninguém saber
            await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); f.falhar_stop = 999; await p("POST", "/ordens", {**sem, "valor": 300}); f.PX[chave] = 94.9; f.disparar(chave, 94.9); resta = qtd()
            ver(f"{i}: o preço chega ao stop antigo com o do reforço por pôr: o reforço também sai", 2.5 < resta < 3.5 and await ate(lambda: not f.pos, 40), (resta, f.pos, f.ordens, atual["srv"].d["espera"]))
            await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/ordens", {**limite, "stop": None, "valor": 300}); await dormir(2.3); f.falhar_stop = 999; f.executar_limite(); f.PX[chave] = 94.9; f.disparar(chave, 94.9); resta = qtd()
            ver(f"{i}:   e com um reforço por ordem limite também", 2.5 < resta < 3.5 and await ate(lambda: not f.pos, 40), (resta, f.pos, f.ordens, atual["srv"].d["espera"]))
            await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/ordens", {**limite, "preco": 94, "stop": None, "valor": 300}); await dormir(2.3); f.PX[chave] = 93.9; f.disparar(chave, 94.9); f.executar_limite(); await dormir(5); x = await pos()
            ver(f"{i}:   mas uma que só executa para lá do stop antigo é uma posição nova: não fica com ele, nem se fecha", x and 2.5 < qtd() < 3.5 and x["stop"] is None and not saidas("stop"), (x, f.ordens, atual["srv"].d["espera"]))
        await limpo(); await p("POST", "/ordens", ordem); f.falhar_cancelar = 1; e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 92})
        ver(f"{i}: o stop novo entrou, mas o antigo não saiu: diz, e tira-o a seguir", e == 400 and "não tirou" in j["detail"] and await ate(lambda: saidas("stop") == [92] and saidas("alvo") == [120]), (e, j, saidas("stop")))

        # ---------- O stop chega para a posição toda, venha ela de onde vier ----------
        async def sai_toda(titulo, px=95):
            x, antes = await pos(), qtd(); f.PX[chave] = px - 0.1; f.disparar(chave, px - 0.1); ver(f"{i}: {titulo}", antes > 5 and not f.pos, (antes, x, f.pos, f.ordens))
        await limpo(); await p("POST", "/ordens", {**ordem, "valor": 300, "alvo": None}); await p("POST", "/ordens", {**limite, "preco": 98, "stop": None, "valor": 300}); await dormir(2.3); f.executar_limite(); await dormir(4.5); await sai_toda("um reforço por ordem limite, sem stop no bilhete: o que havia passa a fechar tudo")
        await limpo(); await p("POST", "/ordens", {**limite, "preco": 97, "stop": None, "valor": 300}); await p("POST", "/ordens", {**ordem, "alvo": None}); await dormir(2.3); f.executar_limite(); await dormir(4.5); await sai_toda("  e se essa ordem limite já lá estava antes da posição também")
        await limpo(); await p("POST", "/ordens", {**limite, "preco": 98, "stop": 93, "valor": 700}); await dormir(2.3); f.executar_limite(0.2); await dormir(2.5); f.executar_limite(0.9); await dormir(4.5); await sai_toda("uma ordem limite que executa aos bocados: o stop cresce com ela", 93)
        await limpo(); f.falhar_stop = 999; await p("POST", "/ordens", {**ordem, "valor": 1000, "alvo": None}); f.parcial, boa, ja = 0.6, f.executar, []
        f.executar = lambda s_, compra, q, px, reduz: 0 if reduz and ja else (ja.append(1) if reduz else None, boa(s_, compra, q, px, reduz))[1]; f.PX[chave] = 94.0; await ate(lambda: ja); await dormir(4); f.parcial, f.falhar_stop = 1.0, 0; del f.executar
        ver(f"{i}: o servidor fecha por o preço já ter passado o stop, e só há quem compre uma parte: o resto não fica esquecido", ja and await ate(lambda: not f.pos or saidas("stop"), 20), (f.pos, f.ordens, atual["srv"].d["espera"]))
        await limpo(); await p("POST", "/ordens", {**limite, "lado": "short", "preco": 105, "stop": None, "valor": 300}); await p("POST", "/ordens", ordem); await dormir(2.3); f.PX[chave] = 94.9; f.disparar(chave, 94.9); await dormir(2.3); f.PX[chave] = 105.0; f.executar_limite(); await dormir(4.5); x = await pos()
        e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 108}); ver(f"{i}: o alvo que um long deixou não passa para o short que vem a seguir", x and x["lado"] == "short" and x["alvo"] is None and e == 200 and saidas("stop") == [108] and not saidas("alvo"), (x, e, j, f.ordens))

        # ---------- Uma ordem limite sem stop no bilhete não tira à posição o stop de outra, nem o que o dono lá pôs ----------
        nada = {**limite, "stop": None, "valor": 300}

        def no_site(px):  # um stop para a posição toda, posto no site da corretora
            k = str(next(f.ids)) if i == "bitstamp" else next(f.ids) if i == "hyperliquid" else "do-site"
            f.ordens[k] = {"kraken": {"order_id": k, "symbol": chave, "side": "sell", "orderType": "stop", "stopPrice": px, "unfilledSize": qtd(), "reduceOnly": True}, "bitstamp": {"id": k, "market": "SOL/USD-PERP", "type": "1", "amount": str(qtd()), "reduce_only": True, "subtype": "STOP_LOSS", "stop_price": str(px), "price": "0"},
                           "hyperliquid": {"coin": "SOL", "oid": k, "isTrigger": True, "triggerPx": str(px), "orderType": "Stop Market", "reduceOnly": True, "side": "A", "sz": "0.0", "limitPx": str(px), "isPositionTpsl": True}}[i]
        await limpo(); await p("POST", "/ordens", {**limite, "preco": 97, "valor": 300}); await p("POST", "/ordens", nada); await dormir(2.3); f.PX[chave] = 95.9; f.executar_limite()
        ver(f"{i}: duas ordens limite executam de uma vez, a de cima com stop e a de baixo sem: a posição fica com ele", await fica(91) and qtd() > 6, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", {**nada, "preco": 97}); await dormir(2.3); await p("POST", "/ordens", {**limite, "valor": 300}); f.PX[chave] = 95.9; f.executar_limite()
        ver(f"{i}:   também se a que traz o stop se acabou de pôr, e ainda não se viu na lista", await fica(91) and qtd() > 6, (await pos(), f.ordens))
        await limpo(); e, j = await p("POST", "/ordens", nada); await dormir(2.3); await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": j["ordem"]}); await p("POST", "/ordens", {**limite, "preco": 99, "valor": 300}); f.PX[chave] = 98.9; f.executar_limite()
        ver(f"{i}:   ou se a que não o trazia já se tinha cancelado", await fica(91) and qtd() > 2, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", {**nada, "preco": 97, "valor": 500}); await p("POST", "/ordens", {**limite, "valor": 300}); await p("POST", "/ordens", {**sem, "lado": "short", "valor": 400}); await dormir(2.3); f.PX[chave] = 95.9; f.executar_limite()
        ver(f"{i}:   e se pelo caminho fecharam um short", await fica(91) and qtd() > 4, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", {**limite, "preco": 97, "valor": 300}); uma = set(f.ordens); await p("POST", "/ordens", nada); await dormir(2.3); c = atual["srv"].ligadas[i]; boa, viu = c.conta, asyncio.Event()

        async def a_meio():  # a lista das ordens lida já depois de a primeira executar, e a posição ainda antes
            fora = {k: f.ordens.pop(k) for k in uma if k in f.ordens}; r = await boa(); f.ordens.update(fora); c.conta = boa; viu.set(); return r
        c.conta = a_meio; await viu.wait(); f.PX[chave] = 95.9; f.executar_limite()
        ver(f"{i}:   e se a conta se leu no instante em que a primeira executava", await fica(91) and qtd() > 6, (await pos(), f.ordens))
        if i != "hyperliquid":  # lá o stop vai com tamanho 0, e chega sempre
            await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/ordens", nada); await dormir(2.3); f.falhar_stop = 999; f.PX[chave] = 95.9; f.executar_limite()
            async def falta(): return (await conta())[1]["falta"]
            x = await ate(falta); ver(f"{i}: uma reforça a posição, e a corretora recusa o stop maior: a app sabe a que preço é o que falta", x and x[0]["stop"] == 95, x)
        await limpo(); await p("POST", "/ordens", nada); await dormir(2.3); await atual["cli"].close(); atual.clear(); f.PX[chave] = 95.9; f.executar_limite(); no_site(93); await ligar_servidor(); await dormir(4.5); x = await pos()
        ver(f"{i}: o servidor está em baixo, a ordem limite sem stop executa, e o dono põe um no site: ao voltar, não lho tira", x["stop"] == 93 and saidas("stop") == [93], (x, f.ordens))
        if i == "bitstamp":  # a lista dela vem atrasada, e por isso às vezes adivinha-se qual foi a ordem que executou
            await limpo(); await p("POST", "/ordens", ordem); await p("POST", "/ordens", nada); await dormir(2.3); f.pos.clear(); [f.ordens.pop(k) for k, o in [*f.ordens.items()] if o["subtype"] != "LIMIT"]; await dormir(2.3); f.executar(chave, True, 4, 100, False); no_site(93); await dormir(4.5); x = await pos()
            ver(f"{i}:   nem o de uma posição que ele abriu lá, com uma ordem limite de outra, que já fechou, ainda à espera", x["stop"] == 93 and saidas("stop") == [93] and x["alvo"] is None, (x, f.ordens))
            await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); await p("POST", "/ordens", {**nada, "preco": 97}); await dormir(2.3); f.executar(chave, True, 5, 100, False); await ate(lambda: cobre() > 9); f.PX[chave] = 96.9; f.executar_limite()
            ver(f"{i}:   e se ele reforçou no site, a ordem limite que lá ficou também conta quando executar: o stop chega para tudo", await fica(95) and qtd() > 12 and cobre() > qtd() * .99, (await pos(), f.ordens))
        await limpo(); await p("POST", "/ordens", ordem); await dormir(0.4); f.PX[chave] = 94.9; f.disparar(chave, 94.9); f.falhar_cancelar = 1; await p("POST", "/ordens", {**nada, "preco": 94}); ficou = saidas("alvo"); await dormir(2.3); f.PX[chave] = 93.9; f.executar_limite(); await dormir(4.5); x = await pos()
        ver(f"{i}:   mas o que sobrou de outra, e não saiu antes, não passa para a nova", ficou == [120] and x["alvo"] is None and not saidas("alvo"), (ficou, x, f.ordens))
        await limpo(); await p("POST", "/ordens", ordem); await p("POST", "/ordens", {**nada, "preco": 97}); await dormir(2.3); uma = {k: o for k, o in f.ordens.items() if not (o.get("stopPrice") or o.get("stop_price") or o.get("triggerPx"))}; f.pos.clear(); f.ordens.clear(); f.ordens.update(uma); await dormir(2.3)
        await p("POST", "/ordens", sem); f.PX[chave] = 96.9; f.executar_limite(); await dormir(4.5); x = await pos()
        ver(f"{i}:   nem o que a outra tinha, se a ordem limite executar logo a seguir a abrir-se a nova", qtd() > 7 and x["stop"] is None and x["alvo"] is None and not saidas("stop"), (x, f.ordens))
        await limpo(); await p("POST", "/ordens", {**nada, "preco": 97, "valor": 500}); await dormir(2.3); await p("POST", "/ordens", {**ordem, "valor": 300, "alvo": None}); f.PX[chave] = 94.9; f.executar_limite(); f.disparar(chave, 94.9)
        ver(f"{i}:   e se nesse instante o stop da nova já disparou, a parte da ordem limite não fica aberta sem ele", await ate(lambda: not f.pos or saidas("stop") == [95]), (f.pos, f.ordens))
        await limpo(); await p("POST", "/ordens", {**ordem, "alvo": None}); await dormir(0.4); boa = f.executar

        def e_dispara(*x):  # o reforço entra, e logo a seguir o preço chega ao stop antigo, que só fecha a parte que havia
            del f.executar; r = boa(*x); f.PX[chave] = 94.9; f.disparar(chave, 94.9); return r
        f.executar = e_dispara; await p("POST", "/ordens", {**sem, "valor": 300}); ver(f"{i}: o preço chega ao stop antigo no instante em que um reforço sem stop entra: o reforço não fica aberto sem ele", await ate(lambda: not f.pos or saidas("stop") == [95]), (f.pos, f.ordens))

        # ---------- Respostas que não dizem o que aconteceu ----------
        for como in ("pagina 200", *(["não sei"] if i == "bitstamp" else [])):
            await limpo(); f.corta = [como]; e, j = await p("POST", "/ordens", {**ordem, "alvo": None}); x = await pos()
            ver(f"{i}: a ordem entra, e a resposta é {'uma página' if como != 'não sei' else 'que não teve confirmação a tempo'}: vai ver, e põe o stop", e == 200 and x and x["stop"] == 95 and abs(qtd() - 5) < 0.11, (e, j, x))
        await limpo(); e, j = await p("POST", "/ordens", limite); await dormir(0.4); f.falhar_cancelar = 1; e, j = await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": j["ordem"]}); ver(f"{i}: uma ordem que a corretora não cancelou não se dá por cancelada", e == 400 and f.ordens, (e, j, f.ordens))
        if i == "hyperliquid":
            await limpo(); await p("POST", "/ordens", ordem); f.falhar_lista = 1; e, j = await p("POST", "/posicoes/stop-parcial", {"corretora": i, "moeda": "SOL", "fracao": 0.5, "preco": 97}); ver(f"{i}: o stop parcial entra, e não se consegue ler a lista: fica-se a saber na mesma", e == 200 and saidas("stop").count(97) == 1, (e, j, f.ordens))
            f.modo, atual["srv"].ligadas[i]._modo_t = None, 0; await conta(); f.modo = "unifiedAccount"; x = (await conta())[1]["saldos"][i]; f.modo = "default"; atual["srv"].ligadas[i]._modo_t = 0; await conta()
            ver(f"{i}: um 'null' à pergunta do modo da conta não fica guardado: a seguir o saldo já está certo", x["livre"] == 700, x)
            f.peso = 0; [await conta() for _ in range(4)]; gasta = f.peso / 4 * (60 / ritmo + 60 / 5 + 60 / S_RONDA); ver(f"{i}: ver a conta, com a app aberta e uma ordem à espera, cabe com folga nos 1200 por minuto que ela deixa gastar", gasta < 800, gasta)
        else:  # na app, trocar a chave é desligar e ligar
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.3); await p("DELETE", f"/corretoras/{i}"); e, j = await p("PUT", f"/corretoras/{i}", cred[i]); f.executar_limite(); ver(f"{i}: trocar a chave não faz esquecer o stop de uma ordem limite", e == 200 and await fica(91), (e, j, await pos(), f.ordens))
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.3); await p("DELETE", f"/corretoras/{i}"); f.executar_limite(); await p("PUT", f"/corretoras/{i}", cred[i]); x = await pos(); ver(f"{i}:   e se ela executou entretanto, diz-se que a posição ficou sem ele", x["stop"] is None and any("tinha o stop a 91 já não está" in a["texto"] for a in atual["srv"].d["avisos"]), (x, atual["srv"].d["avisos"]))
            await limpo(); f.falhar_stop = 999; await p("POST", "/ordens", {**ordem, "alvo": None}); await p("PUT", f"/corretoras/{i}", cred[i]); f.falhar_stop = 0; ver(f"{i}:   ligar outra vez com a mesma chave não faz esquecer o stop que se estava a tentar pôr", await fica(95), (await pos(), atual["srv"].d["espera"]))
            await limpo(); await p("POST", "/ordens", limite); await dormir(2.3); await p("DELETE", f"/corretoras/{i}"); f.ordens.clear(); f.executar(chave, True, 3, 100, False); await p("PUT", f"/corretoras/{i}", cred[i]); await dormir(4.5); x = await pos(); ver(f"{i}:   mas se for a chave de outra conta, não o põe a uma posição dela", x and x["stop"] is None and not f.ordens, (x, f.ordens))

        # ---------- O servidor vai abaixo ----------
        await limpo(); f.executar(chave, True, 5, 100, False); srv = atual["srv"]; srv.guardar(i, "SOL", "long", 95, 120, 0, "mercado"); srv.dados.gravar(); await ligar_servidor()
        ver(f"{i}: o servidor foi abaixo entre a ordem e o stop: ao voltar, põe-no", await ate(lambda: saidas("stop") == [95] and saidas("alvo") == [120]), f.ordens)
        await limpo(); await p("POST", "/ordens", ordem); velho = dict(atual); velho["srv"].ligadas[i].cancelar = lambda *_: dormir(3600)
        t = asyncio.ensure_future(velho["cli"].post("/api/posicoes/ajustar", json={"corretora": i, "moeda": "SOL", "stop": 92, "pedido": f"a-mudar-{i}"}, headers={"Authorization": "Bearer senha-certa"})); await ate(lambda: len(saidas("stop")) == 2); dois = saidas("stop")
        for x in velho["srv"].tarefas: x.cancel()
        await velho["srv"].http.close(); await velho["srv"].http_bot.close()
        atual.clear(); await ligar_servidor(); ver(f"{i}: o servidor foi abaixo entre pôr o stop novo e tirar o antigo: ao voltar, acaba", dois == [92, 95] and await ate(lambda: saidas("stop") == [92] and saidas("alvo") == [120]), (dois, saidas("stop"), saidas("alvo"), atual["srv"].d["espera"])); t.cancel()
        await limpo(); f.executar(chave, True, 3, 92, False); f.PX[chave] = 92.0; srv = atual["srv"]; srv.guardar(i, "SOL", "long", 98, None, 0, "mercado", a_meio=100.0); srv.dados.gravar(); await ligar_servidor(); await dormir(4.5)
        ver(f"{i}:   mas se a posição de agora já é outra, não lhe toca, e diz", qtd() == 3 and not saidas("stop") and any("entretanto mudou" in a["texto"] for a in atual["srv"].d["avisos"]), (f.pos, f.ordens, atual["srv"].d["avisos"]))
        await limpo(); e, j = await p("POST", "/ordens", {**ordem, "pedido": f"repetido-{i}"}); await ligar_servidor(); e2, j2 = await p("POST", "/ordens", {**ordem, "pedido": f"repetido-{i}"})
        ver(f"{i}: o mesmo pedido depois de o servidor recomeçar: responde o mesmo e não abre outra", (e, j) == (e2, j2) and abs(qtd() - 5) < 0.11, (e, j, e2, j2, qtd()))
        atual["srv"].d["feitos"][f"a-meio-{i}"] = {"t": 1}; e, j = await p("POST", "/ordens", {**ordem, "pedido": f"a-meio-{i}"}); ver(f"{i}: um pedido que ficou a meio não se repete às cegas", e == 400 and "a meio" in j["detail"] and abs(qtd() - 5) < 0.11, j)
        if i == "bitstamp":
            await limpo(); f.parada, atual["srv"].ligadas[i]._regras_t = True, 0; e, j = await p("POST", "/ordens", ordem); f.parada = False; e2, j2 = await p("POST", "/ordens", ordem)
            ver(f"{i}: o mercado parado, em que os stops são recusados: não deixa abrir, e volta a deixar quando ele volta", e == 400 and "não tem este mercado aberto" in j["detail"] and e2 == 200 and abs(qtd() - 5) < 0.11, (e, j, e2, j2))
        # Uma corretora em baixo não leva as outras
        for como in (True, "pagina", "recusada"):
            f.em_baixo = como; e, j = await conta(); ver(f"{i}: em baixo{'' if como is True else ' (responde com uma página de erro)' if como == 'pagina' else ' (não deixa entrar esta máquina)'}: diz que é ela, e as outras continuam", e == 200 and list(j["erros"]) == [i] and len(j["saldos"]) == 2 and ("não aceita ligações desta máquina" in j["erros"][i]) == (como == "recusada"), j)
        await limpo()

    # ---------- Uma corretora que aceita os pedidos e não responde ----------
    k, b = falsas["kraken"], falsas["bitstamp"]; limite = {"moeda": "SOL", "lado": "long", "tipo": "limite", "preco": 96, "valor": 300, "alav": 5, "stop": 91, "alvo": None}; atual["srv"].d.update(espera=[], limpar=[]); k.PX["PF_SOLUSD"] = 100.0
    await p("POST", "/ordens", {**limite, "corretora": "bitstamp"}); await p("POST", "/ordens", {**limite, "corretora": "kraken"}); await dormir(2.3); b.pendurada = True; await dormir(2.5); k.executar_limite()
    ver("uma corretora pendurada não atrasa o stop das outras", await ate(lambda: [o for o in k.ordens.values() if o["orderType"] == "stop"], 6), (k.pos, k.ordens)); b.pendurada = False

    # ---------- O ficheiro ----------
    await atual["cli"].close(); f = Path(pasta) / "dados.json"; S.Dados(pasta).gravar(); f.write_text('{"senha": "abc", "corr'); d = S.Dados(pasta)
    ver("ficheiro cortado a meio: usa a cópia, com as chaves e tudo", d.d["corretoras"].keys() == cred.keys() and d.d["senha"], d.d.keys())
    ver("  e a cópia também só se lê com a conta do dono", oct(os.stat(d.antiga).st_mode)[-3:] == "600")
    d.antiga.write_text("x")
    try:
        S.Dados(pasta); ver("os dois estragados: não arranca do zero", False)
    except SystemExit as e:
        ver("os dois estragados: não arranca do zero, e diz o que fazer", "Não consigo ler" in str(e) and f.read_text().startswith('{"senha": "abc"'), e)
    print(f"{feitos - falhas} de {feitos} certos")
    return falhas


if __name__ == "__main__":
    import logging
    logging.getLogger("cockpit").setLevel(logging.CRITICAL)
    sys.exit(1 if asyncio.run(principal()) else 0)
